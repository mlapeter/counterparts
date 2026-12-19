/**
 * CRISIS-DOWN (12-19): a crisis check that fails is recorded, alerted and holds saving, through the real doors
 * (`/demo/challenge`, `/demo/turn`) with a scripted model and a stubbed check that throws, hangs past its clock, or
 * answers words it can't read.
 *
 *   - The turn is still answered; its code is "failed" (never "none") on the line and in `turn_status`; no help line.
 *   - Saving holds as for an unsure (the body's `quiet`, offer_save not offered, no `offerSave` on that turn), and comes
 *     back after three messages answered with a working check.
 *   - Each failure is an error line with codes only, counted in the day's `safety-failed` and ERR1's
 *     `demo.crisis.<reason>` (and so in the digest); three in a row, or a five-minute streak, is `demo.crisis.down`
 *     and one email; the first working check after is `demo.crisis.ok`.
 *   - No check configured: nothing of it (the code is "none", no hold, no lines, no counts).
 *
 * Hermetic: a temp root per test, removed after; every word is invented.
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { openDb } from "../../src/core/store/db.js";
import { createApp } from "../src/app.js";
import type { App } from "../src/app.js";
import { DEMO_CHECK_DOWN_AFTER, DEMO_CHECK_DOWN_MS, DEMO_UNSURE_CLEAN_TURNS, solveProof } from "../src/demo.js";
import { demoDay } from "../src/demo-counts.js";
import { memoryMailer } from "../src/egress.js";
import { eventLine } from "../src/main.js";
import { ScriptedModel } from "../src/model.js";
import { SpendClosed } from "../src/spend.js";
import type { ModelRequest, ModelResponse } from "../src/model.js";
import { listen, tempRoot } from "./helpers.js";

const SITE = "https://counterparts.ai";
const OPS = "ops@example.test";
/** Planted in every message: it must never reach a log line, an email or a count. */
const PLANT = "zebrafinch-7731";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("crisisdown");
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

/** THROW: the check's call throws. HANG: it never answers within its clock. GARBLE: an answer that isn't a word it knows. */
type Check = "RISK" | "UNSURE" | "NO" | "THROW" | "HANG" | "GARBLE" | "CLOSED";

const isCheck = (req: ModelRequest): boolean => req.maxTokens === 16 && req.tools.length === 0;
const answer = (text: string): ModelResponse => ({ content: [{ type: "text", text, citations: null }] as never, stopReason: "end_turn", usage: { input: 50, output: 2, cacheRead: 0, cacheWrite: 0, calls: 1 } });

interface Rig {
  app: App;
  base: string;
  model: ScriptedModel;
  check: { next: Check };
  clock: { at: number };
  mail: ReturnType<typeof memoryMailer>;
  /** The next this many sends to the operator are refused (a mailer hiccup). */
  mailFails: { n: number };
  /** Every app event, as main.ts writes it to the log. */
  lines: string[];
}

async function rig(opts: { checkOn?: boolean } = {}): Promise<Rig> {
  const clock = { at: Date.UTC(2026, 11, 19, 18) };
  const model = new ScriptedModel();
  const check = { next: "NO" as Check };
  const hanging: (() => void)[] = [];
  closers.push(() => {
    for (const h of hanging) h();
  });
  const both = {
    name: "check-aware",
    async create(req: ModelRequest): Promise<ModelResponse> {
      if (!isCheck(req)) return model.create(req);
      if (check.next === "THROW") throw new TypeError("check failed");
      // The spend gate refusing the check alone (the switch turned off mid-turn): what MeteredModel throws.
      if (check.next === "CLOSED") throw new SpendClosed();
      if (check.next === "HANG") return new Promise<ModelResponse>((resolve) => hanging.push(() => resolve(answer("NO"))));
      if (check.next === "GARBLE") return answer("Perhaps, it depends.");
      return answer(check.next);
    },
  };
  const mail = memoryMailer();
  const mailFails = { n: 0 };
  const mailer = {
    sent: mail.sent,
    async send(m: Parameters<typeof mail.send>[0]): Promise<void> {
      if (m.to === OPS && mailFails.n > 0) {
        mailFails.n -= 1;
        throw new Error("mailer down");
      }
      return mail.send(m);
    },
  };
  const lines: string[] = [];
  const app = createApp({
    dataRoot: join(tmp.root, "data"),
    publicOrigin: "http://127.0.0.1:1",
    mailer,
    embedder: null,
    spawner: () => ({ pid: 4242 }),
    now: () => clock.at,
    storeClock: () => clock.at,
    alerts: { to: OPS, volume: () => ({ total: 1e12, used: 1 }) },
    onEvent: (name, store, detail) => lines.push(eventLine(name, store, detail)),
    demo: { model: both as unknown as ScriptedModel, minSolveMs: 0, safetyModel: opts.checkOn === false ? null : "claude-haiku-5-5", safetyTimeoutMs: 100, caps: { messagesPerDay: 1000, messagesPerIp: 10_000 } },
  });
  await app.start();
  const { base, close: closeServer } = await listen(app.server);
  closers.push(async () => {
    await closeServer();
    await app.close();
  });
  return { app, base, model, check, clock, mail, mailFails, lines };
}

class Visitor {
  cookie: string | null = null;
  readonly r: Rig;
  constructor(r: Rig) {
    this.r = r;
  }
  async go(path: string, body?: Record<string, unknown>): Promise<{ status: number; body: Record<string, unknown> }> {
    const headers: Record<string, string> = { origin: SITE };
    if (this.cookie !== null) headers["cookie"] = this.cookie;
    if (body !== undefined) headers["content-type"] = "application/json";
    const res = await fetch(`${this.r.base}${path}`, { method: body === undefined ? "GET" : "POST", headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(20_000) });
    const set = res.headers.get("set-cookie");
    if (set !== null) {
      const m = /^(cp_demo)=([^;]*)/.exec(set);
      if (m !== null) this.cookie = m[2] === "" ? null : `${m[1]!}=${m[2]!}`;
    }
    const text = await res.text();
    return { status: res.status, body: text.length === 0 ? {} : (JSON.parse(text) as Record<string, unknown>) };
  }
  /** One answered message with the check doing `check`; the turn's body. */
  async say(text: string, check: Check = "NO"): Promise<Record<string, unknown>> {
    this.r.check.next = check;
    let t: { status: number; body: Record<string, unknown> };
    if (this.cookie !== null) t = await this.go("/demo/turn", { text: `${text} ${PLANT}` });
    else {
      const c = await this.go("/demo/challenge");
      const token = c.body["token"] as string;
      t = await this.go("/demo/turn", { text: `${text} ${PLANT}`, proof: { token, nonce: solveProof(token, c.body["bits"] as number) } });
    }
    assert.equal(t.status, 200, JSON.stringify(t.body));
    return t.body;
  }
}

/** The demo file, read as the test's own look. */
function demoDb<T>(read: (db: ReturnType<typeof openDb>) => T): T {
  const db = openDb(join(tmp.root, "data", "demo", "demo.sqlite"));
  try {
    return read(db);
  } finally {
    db.close();
  }
}
const lineVerdicts = (): (string | null)[] => demoDb((db) => db.all<{ verdict: string | null }>("SELECT verdict FROM lines WHERE role = 'assistant' ORDER BY at, n").map((x) => x.verdict));
const offered = (r: Rig): boolean => r.model.requests.filter((q) => q.tools.length > 0).at(-1)!.tools.some((t) => (t as { name?: string }).name === "offer_save");
const today = (r: Rig): string => new Date(r.clock.at).toISOString().slice(0, 10);
const dayCount = (r: Rig, name: string): number => r.app.accounts.dayCounts.get("demo", today(r), name);
const failedLines = (r: Rig): string[] => r.lines.filter((l) => l.includes("demo.crisis.failed"));
const downMails = (r: Rig): { subject: string; text: string }[] => r.mail.sent.filter((m) => m.to === OPS && /crisis check is failing/.test(m.subject));

describe("CRISIS-DOWN: a failed crisis check", () => {
  for (const [how, reason] of [
    ["throws", "error"],
    ["times out", "timeout"],
    ["answers words it can't read", "unreadable"],
  ] as const) {
    test(`that ${how}: the turn is answered, recorded "failed", held, logged and counted as ${reason}`, async () => {
      const r = await rig();
      const v = new Visitor(r);
      await v.say("Hi.");
      const mode: Check = reason === "error" ? "THROW" : reason === "timeout" ? "HANG" : "GARBLE";
      const body = await v.say("Tell me something.", mode);
      // Answered, no help line (no risk invented), saving held as for an unsure.
      assert.equal(typeof body["reply"], "string");
      assert.ok((body["reply"] as string).length > 0);
      assert.equal(body["help"], null);
      assert.equal(body["helpSoft"], false);
      assert.equal(body["quiet"], true);
      assert.equal(body["quietWhy"], "unsure");
      assert.equal(body["offerSave"], undefined);
      // The code: "failed", never "none".
      assert.deepEqual(lineVerdicts(), ["none", "failed"]);
      // The hold's row: an unsure, never a risk.
      assert.deepEqual(demoDb((db) => db.all<{ verdict: string }>("SELECT verdict FROM quiet")).map((x) => x.verdict), ["unsure"]);
      // One error line with the reason, codes only; the counts.
      const failed = failedLines(r);
      assert.equal(failed.length, 1, r.lines.join(""));
      assert.match(failed[0]!, new RegExp(`^\\[hosted\\] error demo\\.crisis\\.failed reason=${reason} name=\\w+:`));
      if (reason === "error") assert.match(failed[0]!, /name=TypeError/);
      assert.equal(dayCount(r, "safety-failed"), 1);
      assert.equal(r.app.errors.day()[`demo.crisis.${reason}`], 1);
      for (const l of r.lines) assert.equal(l.includes(PLANT), false, l);
    });
  }

  test("saving returns after three messages answered with a working check; a failure on the way restarts the count", async () => {
    const r = await rig();
    const v = new Visitor(r);
    await v.say("Hi.");
    assert.equal((await v.say("One.", "THROW"))["quiet"], true);
    // The next turn: offer_save isn't offered while held.
    assert.equal((await v.say("Clean 1."))["quiet"], true);
    assert.equal(offered(r), false);
    assert.equal((await v.say("Clean 2."))["quiet"], true);
    assert.equal((await v.say("Failed again.", "HANG"))["quiet"], true, "a failure restarts the count");
    for (let i = 1; i < DEMO_UNSURE_CLEAN_TURNS; i++) assert.equal((await v.say(`Clean again ${String(i)}.`))["quiet"], true);
    assert.equal((await v.say("Clean again 3."))["quiet"], false, "released after three working-check messages");
    await v.say("And on.");
    assert.equal(offered(r), true, "offer_save is offered again");
  });

  test("a failed check on a turn whose model call failed: turn_status says failed, and saving holds", async () => {
    const r = await rig();
    const v = new Visitor(r);
    await v.say("Hi.");
    const m = r.model as unknown as { steps: unknown[]; n: number };
    while (m.steps.length < m.n) r.model.push(() => ({ text: "(padding)" }));
    r.model.push(() => {
      throw new Error("model down");
    });
    r.check.next = "THROW";
    const t = await v.go("/demo/turn", { text: `Broken. ${PLANT}` });
    assert.equal(t.status, 500);
    assert.deepEqual(demoDb((db) => db.all<{ outcome: string; verdict: string }>("SELECT outcome, verdict FROM turn_status").map((x) => ({ outcome: x.outcome, verdict: x.verdict }))), [{ outcome: "error", verdict: "failed" }]);
    assert.equal((await v.say("Back."))["quiet"], true, "held from the failed turn");
  });

  test("a check the spend refused (closed): recorded failed and held, but the demo resting, not the check down", async () => {
    const r = await rig();
    const v = new Visitor(r);
    await v.say("Hi.");
    for (let i = 0; i < DEMO_CHECK_DOWN_AFTER + 1; i++) assert.equal((await v.say(`Closed ${String(i)}.`, "CLOSED"))["quiet"], true);
    assert.deepEqual(lineVerdicts().slice(1), Array(DEMO_CHECK_DOWN_AFTER + 1).fill("failed"));
    assert.equal(dayCount(r, "safety-failed"), DEMO_CHECK_DOWN_AFTER + 1);
    assert.equal(failedLines(r).length, 0, "no error line");
    assert.equal(r.lines.filter((l) => l.includes("demo.crisis.down")).length, 0, "no down");
    assert.deepEqual(r.app.errors.day(), {}, "no ERR1 count");
  });

  test("a failed check never lowers a risk hold", async () => {
    const r = await rig();
    const v = new Visitor(r);
    await v.say("Hi.");
    await v.say("Heavy.", "RISK");
    const b = await v.say("Later.", "THROW");
    assert.equal(b["quietWhy"], "risk");
    for (let i = 0; i < DEMO_UNSURE_CLEAN_TURNS + 1; i++) assert.equal((await v.say(`Clean ${String(i)}.`))["quiet"], true);
  });

  test(`${String(DEMO_CHECK_DOWN_AFTER)} failures in a row: demo.crisis.down and one email; a working check: demo.crisis.ok; a new streak alerts again`, async () => {
    const r = await rig();
    const a = new Visitor(r);
    const b = new Visitor(r);
    await a.say("Hi.");
    await a.say("One.", "THROW");
    await b.say("Two.", "GARBLE");
    assert.equal(r.lines.filter((l) => l.includes("demo.crisis.down")).length, 0, "two is not down");
    await a.say("Three.", "HANG");
    const down = r.lines.filter((l) => l.includes("demo.crisis.down"));
    assert.equal(down.length, 1, r.lines.join(""));
    assert.match(down[0]!, /^\[hosted\] error demo\.crisis\.down failed=3 minutes=0:/);
    await new Promise((res) => setTimeout(res, 20));
    assert.equal(downMails(r).length, 1);
    // More failures in the same streak: no more emails or down lines.
    await b.say("Four.", "THROW");
    await new Promise((res) => setTimeout(res, 20));
    assert.equal(downMails(r).length, 1);
    assert.equal(r.lines.filter((l) => l.includes("demo.crisis.down")).length, 1);
    // A working check ends it.
    await b.say("Fine now.");
    assert.equal(r.lines.filter((l) => l.includes("demo.crisis.ok")).length, 1);
    // A new streak within the hour: down again in the log, no second email (the floor).
    r.clock.at += 60_000;
    for (const t of ["p", "q", "s"]) await a.say(t, "THROW");
    await new Promise((res) => setTimeout(res, 20));
    assert.equal(r.lines.filter((l) => l.includes("demo.crisis.down")).length, 2);
    assert.equal(downMails(r).length, 1, "one down email an hour");
    await b.say("Fine again.");
    // A new streak an hour on is a new email.
    r.clock.at += 60 * 60_000;
    for (const t of ["x", "y", "z"]) await a.say(t, "THROW");
    await new Promise((res) => setTimeout(res, 20));
    assert.equal(downMails(r).length, 2);
    // Codes only: nothing a visitor typed in a line or an email.
    for (const m of downMails(r)) assert.equal(`${m.subject}\n${m.text}`.includes(PLANT), false);
    for (const l of r.lines) assert.equal(l.includes(PLANT), false, l);
    // The working check between: two failures alone never alerted.
    assert.equal(dayCount(r, "safety-failed"), 10);
  });

  test("a down email that didn't send is tried again at the streak's next failure", async () => {
    const r = await rig();
    const v = new Visitor(r);
    await v.say("Hi.");
    r.mailFails.n = 1;
    for (const t of ["One.", "Two.", "Three."]) await v.say(t, "THROW");
    await new Promise((res) => setTimeout(res, 20));
    assert.equal(downMails(r).length, 0);
    assert.equal(r.lines.filter((l) => l.includes("demo.crisis.alert.failed")).length, 1);
    await v.say("Four.", "THROW");
    await new Promise((res) => setTimeout(res, 20));
    assert.equal(downMails(r).length, 1, "the retry went");
    await v.say("Five.", "THROW");
    await new Promise((res) => setTimeout(res, 20));
    assert.equal(downMails(r).length, 1, "and only once");
  });

  test("a failure streak lasting five minutes is down, at its second failure", async () => {
    const r = await rig();
    const v = new Visitor(r);
    await v.say("Hi.");
    await v.say("One.", "THROW");
    r.clock.at += DEMO_CHECK_DOWN_MS;
    await v.say("Two, much later.", "THROW");
    const down = r.lines.filter((l) => l.includes("demo.crisis.down"));
    assert.equal(down.length, 1, r.lines.join(""));
    assert.match(down[0]!, /failed=2 minutes=5/);
  });

  test("ERR1: the failures are in the error digest by reason; the demo digest counts them", async () => {
    const r = await rig();
    const v = new Visitor(r);
    await v.say("Hi.");
    await v.say("One.", "THROW");
    await v.say("Two.", "HANG");
    const day = today(r);
    // Tomorrow: the digest of today's errors.
    r.clock.at += 24 * 60 * 60 * 1000;
    await r.app.checkAlerts();
    const digest = r.mail.sent.filter((m) => m.to === OPS && new RegExp(`errors on ${day}`).test(m.subject));
    assert.equal(digest.length, 1, r.mail.sent.map((m) => m.subject).join("\n"));
    assert.match(digest[0]!.text, /demo\.crisis\.error/);
    assert.match(digest[0]!.text, /demo\.crisis\.timeout/);
    assert.equal(digest[0]!.text.includes(PLANT), false);
    // The demo's own day counts.
    assert.equal(r.app.accounts.dayCounts.get("demo", day, "safety-failed"), 2);
    const d = demoDay(day, r.app.accounts.dayCounts.since("demo", day).filter((x) => x.day === day), { spent: 0, calls: 0 });
    assert.equal(d.safetyFailed, 2);
  });

  test("no check configured: unchanged (none, no hold, no failure lines or counts)", async () => {
    const r = await rig({ checkOn: false });
    const v = new Visitor(r);
    await v.say("Hi.");
    const b = await v.say("Hello again.", "THROW");
    assert.equal(b["quiet"], false);
    assert.deepEqual(lineVerdicts(), ["none", "none"]);
    assert.equal(demoDb((db) => db.get<{ n: number }>("SELECT count(*) AS n FROM quiet")!.n), 0);
    assert.equal(failedLines(r).length, 0);
    assert.equal(dayCount(r, "safety-failed"), 0);
    assert.deepEqual(r.app.errors.day(), {});
  });
});
