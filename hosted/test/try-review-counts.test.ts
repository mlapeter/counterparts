/**
 * TRY-REVIEW parts 3 and 4 (2026-12-17), through the real doors with a scripted model:
 *
 *   - The source label: the site's tag on the first /demo/turn is kept on the visitor row, allowlisted (junk, too
 *     long, not a string, "none": no source, and the visitor is made all the same); a later turn can't change it;
 *     gone with the visitor.
 *   - The day counts, counted when each thing happens: visitors by source, messages reached 1/2/5/10, the chain
 *     (save offer shown -> keep pressed -> sign-up finished -> first connect), turn time; read back by `/ops/counts`'
 *     `demo` block (token-gated) and the digest. No visitor words anywhere in them.
 *   - Each turn's codes (ROADMAP's ask): `ms`, `outcome`, `verdict` on the answered turn's assistant line, and
 *     `turn_status` for a turn that wrote no line (timeout, error, rest, limit), codes and numbers only, erased with the
 *     visitor.
 *   - An old demo file gains the new columns at start, lifetime messages back-filled from its lines.
 *
 * Hermetic: a temp root per test, removed after; no network; every word is invented.
 */
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import Anthropic from "@anthropic-ai/sdk";

import { openDb } from "../../src/core/store/db.js";
import { DEMO_SOURCES, TURN_MS_OVER, demoDay, demoDigestCommand, demoDigestText } from "../src/demo-counts.js";
import { solveProof } from "../src/demo.js";
import type { DemoOptions } from "../src/demo.js";
import { ScriptedModel } from "../src/model.js";
import type { ModelRequest } from "../src/model.js";
import { formFields, tempRoot } from "./helpers.js";
import { Browser, connect, firstCall, firstToolCall, rig } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

const SITE = "https://counterparts.ai";
const TOKEN = "counts-token-for-the-try-review-test-0123456789";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("tryreview");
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

async function started(model: ScriptedModel, demo: Partial<DemoOptions> = {}): Promise<Rig> {
  const r = await rig(tmp.root, { demo: { model, minSolveMs: 0, safetyModel: null, ...demo }, countsToken: TOKEN });
  closers.push(r.close);
  return r;
}

const demoFile = (): string => join(tmp.root, "data", "demo", "demo.sqlite");
const accountsFile = (): string => join(tmp.root, "data", "control", "accounts.sqlite");

/** Read the demo's own file (a second handle, as an operator's read would be). */
function demoRows<T>(sql: string, ...params: (string | number)[]): T[] {
  const db = openDb(demoFile(), { wal: true });
  try {
    // Plain objects (node:sqlite's rows have no prototype, which deepEqual tells apart).
    return db.all<T>(sql, ...params).map((r) => ({ ...r }) as T);
  } finally {
    db.close();
  }
}

/** The site's page talking to `/demo/*`: the site's Origin, the one cookie jar. */
async function demo(b: Browser, path: string, body?: Record<string, unknown>): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await b.go(path, body === undefined ? { headers: { origin: SITE } } : { method: "POST", headers: { origin: SITE, "content-type": "application/json" }, body: JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text.length === 0 ? {} : (JSON.parse(text) as Record<string, unknown>) };
}

const hasVisitor = (b: Browser): boolean => [...b.jar.keys()].some((k) => k.startsWith("cp_demo|"));

/** A message, with a solved puzzle (and the source, as the site sends it) when the browser has no visitor yet. */
async function say(b: Browser, text: string, source?: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
  if (hasVisitor(b)) return demo(b, "/demo/turn", { text, ...(source === undefined ? {} : { source }) });
  const c = await demo(b, "/demo/challenge");
  const token = c.body["token"] as string;
  return demo(b, "/demo/turn", { text, proof: { token, nonce: solveProof(token, c.body["bits"] as number) }, ...(source === undefined ? {} : { source }) });
}

const keepThen = (memory: string, reply: string) => [() => ({ tool: { name: "remember", input: { text: memory, about: "owner" } } }), () => ({ text: reply })];

const countsBody = async (r: Rig, token = TOKEN): Promise<{ status: number; text: string }> => {
  const res = await fetch(`${r.origin}/ops/counts`, { headers: { authorization: `Bearer ${token}` } });
  return { status: res.status, text: await res.text() };
};

/** Every word of 5+ letters in these texts: none may appear in a count's output. */
const wordsOf = (...texts: string[]): string[] => [...new Set(texts.flatMap((t) => t.toLowerCase().match(/[a-z]{5,}/g) ?? []))];

const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** A count's name: `source:` and a fixed-list name, or fixed words with a number or a model id after a colon. */
const SOURCE_NAMES = new Set([...DEMO_SOURCES, "other", "none"].map((x) => `source:${x}`));
const nameOk = (n: string): boolean => (n.startsWith("source:") ? SOURCE_NAMES.has(n) : /^[a-z0-9]+(-[a-z0-9]+)*(:[a-z0-9.-]+)?$/.test(n));

describe("TRY-REVIEW part 3: the visitor's source label", () => {
  test("a good tag is kept on the visitor row and counted; junk, too long, a number and 'none' are dropped and the visitor is made all the same; a later turn can't change it; gone with the visitor", async () => {
    const model = new ScriptedModel([], "Noted.");
    const r = await started(model);
    const cases: { sent: unknown; kept: string | null }[] = [
      { sent: "bsky", kept: "bsky" },
      { sent: "Reddit", kept: "reddit" },
      { sent: "a post on bluesky!", kept: null },
      { sent: "x".repeat(41), kept: null },
      { sent: 42, kept: null },
      { sent: "none", kept: null },
      { sent: "-dash", kept: null },
      // A name-like tag: kept on the row (erased with it), counted only as `other`.
      { sent: "john.smith", kept: "john.smith" },
      // An inherited object key must not leak through the alias lookup: counted as `other`.
      { sent: "constructor", kept: "constructor" },
    ];
    const browsers: Browser[] = [];
    for (const c of cases) {
      const b = new Browser(r.origin);
      const t = await say(b, "Hello there.", c.sent);
      assert.equal(t.status, 200, JSON.stringify(t.body));
      browsers.push(b);
    }
    const rows = demoRows<{ source: string | null }>("SELECT source FROM visitors ORDER BY created_at, rowid");
    assert.deepEqual(
      rows.map((x) => x.source),
      cases.map((c) => c.kept),
    );
    // A later message carrying another tag: the row keeps the first.
    assert.equal((await say(browsers[0]!, "Again.", "x")).status, 200);
    assert.deepEqual(demoRows<{ n: number }>("SELECT count(*) AS n FROM visitors WHERE source = 'bsky'"), [{ n: 1 }]);
    assert.deepEqual(demoRows<{ n: number }>("SELECT count(*) AS n FROM visitors WHERE source = 'x'"), [{ n: 0 }]);
    // Counted by source at creation, by fixed-list name only: bsky 1, reddit 1, none 5, and the name-like tag as other.
    // The later message's tag counts nothing.
    const raw = (await countsBody(r)).text;
    const block = JSON.parse(raw) as { demo: { bySource: Record<string, number>; days: { visitors: number }[] } };
    assert.deepEqual(block.demo.bySource, { bsky: 1, none: 5, other: 2, reddit: 1 });
    assert.equal(block.demo.days[0]!.visitors, 9);
    // No count name, and nothing in /ops/counts or the digest, carries the visitor-chosen tag.
    const control = openDb(accountsFile(), { wal: true });
    const names = control.all<{ name: string }>("SELECT name FROM day_counts WHERE pot = 'demo'").map((x) => x.name);
    control.close();
    for (const n of names) assert.ok(nameOk(n), `count name ${n}`);
    assert.deepEqual(names.filter((n) => n.startsWith("source:")).sort(), ["source:bsky", "source:none", "source:other", "source:reddit"]);
    const digest = demoDigestCommand(accountsFile(), new Date().toISOString().slice(0, 10));
    assert.ok("text" in digest);
    for (const text of [raw, digest.text, names.join(" ")]) assert.ok(!/john|smith|function|native/.test(text), "the tag's words appear nowhere in the counts");
    // Erased with the visitor.
    assert.equal((await demo(browsers[0]!, "/demo/erase", {})).status, 200);
    assert.deepEqual(demoRows<{ n: number }>("SELECT count(*) AS n FROM visitors WHERE source = 'bsky'"), [{ n: 0 }]);
  });
});

describe("TRY-REVIEW part 4: the demo's day counts, no words", () => {
  test("thresholds, the save chain to a first connect, turn time and spend: in /ops/counts (token only) and the digest, with no visitor words", async () => {
    const said = [
      "Tomorrow I'm repotting the marjoram with my neighbour Ysolde.",
      "Ysolde grows quince behind the bakery.",
      "We argued about the trellis.",
      "The trellis lost.",
      "Ysolde baked damson tarts afterwards.",
    ];
    const memory = "They are repotting marjoram with their neighbour Ysolde tomorrow.";
    const replies = ["Marjoram with Ysolde, lovely.", "Quince behind a bakery sounds wonderful.", "Trellis politics, always.", "Poor trellis.", "Damson tarts make up for everything."];
    const model = new ScriptedModel();
    model.push(...keepThen(memory, replies[0]!));
    model.push(() => ({ tool: { name: "offer_save", input: {} } }), () => ({ text: replies[1]! }));
    for (const reply of replies.slice(2)) model.push(() => ({ text: reply }));
    const r = await started(model);
    const day = new Date().toISOString().slice(0, 10);
    const b = new Browser(r.origin);

    const first = await say(b, said[0]!, "bsky");
    assert.equal(first.status, 200, JSON.stringify(first.body));
    const second = await say(b, said[1]!);
    assert.equal(second.body["offerSave"], true, "the save button shown");
    for (const s of said.slice(2)) assert.equal((await say(b, s)).status, 200);

    // Keep this one, then the app's own sign-up page, finished by the typed code in the same browser.
    const kept = await demo(b, "/demo/keep", {});
    assert.equal(kept.status, 200, JSON.stringify(kept.body));
    const url = new URL(kept.body["url"] as string);
    const page = await (await b.go(`${url.pathname}${url.search}`)).text();
    const before = r.mail.sent.length;
    const sent = await b.form("/login", { ...formFields(page, "/login")!, email: "quince@example.com", tz: "America/Denver" });
    assert.equal(sent.status, 200);
    assert.equal(r.mail.sent.length, before + 1);
    const code = /in that same browser: (\d{6})/.exec(r.mail.sent.at(-1)!.text)![1]!;
    const done = await b.form("/login/code", { ...formFields(await sent.text(), "/login/code")!, code });
    assert.equal(done.status, 303);
    assert.match(done.headers.get("location") ?? "", /from=demo-moved/);

    // Connected, then two tool calls: the first ever counts the first connect, the second nothing more.
    const c = await connect(r, { browser: b });
    await firstCall(r, c);
    await firstToolCall(r, c);

    // Without the token, or a wrong one: 401, nothing shown.
    assert.equal((await fetch(`${r.origin}/ops/counts`)).status, 401);
    assert.equal((await countsBody(r, `${TOKEN}x`)).status, 401);
    const body = await countsBody(r);
    assert.equal(body.status, 200);
    const all = JSON.parse(body.text) as { demo: { from: string; to: string; days: Record<string, unknown>[]; bySource: Record<string, number> } };
    assert.equal(all.demo.to, day);
    assert.equal(all.demo.days.length, 1);
    const d = all.demo.days[0] as Record<string, unknown> & { turnMs: { n: number; p50: number | null; p95: number | null } };
    assert.equal(d["day"], day);
    assert.equal(d["visitors"], 1);
    assert.deepEqual(d["bySource"], { bsky: 1 });
    assert.deepEqual(d["reached"], { "1": 1, "2": 1, "5": 1, "10": 0 });
    assert.equal(d["messages"], 5);
    assert.deepEqual([d["offerShown"], d["keepPressed"], d["signupFromKeep"], d["moved"], d["firstConnect"]], [1, 1, 1, 1, 1], "the chain, each step once");
    assert.equal(d.turnMs.n, 5, "every answered turn timed");
    assert.ok(d.turnMs.p50 !== null && d.turnMs.p95 !== null && d.turnMs.p50 <= d.turnMs.p95);
    assert.ok((d["spentMicros"] as number) > 0 && (d["calls"] as number) >= 6);

    // STRUCTURALLY no words: every key a fixed name, a source slug or a threshold; every leaf a whole number, null,
    // or a UTC day.
    const walk = (v: unknown, path: string): void => {
      if (v === null || typeof v === "number") return assert.ok(v === null || Number.isInteger(v), `${path} is a whole number`);
      if (typeof v === "string") return assert.match(v, DATE, `${path} is a day`);
      if (Array.isArray(v)) return v.forEach((x, i) => walk(x, `${path}[${String(i)}]`));
      for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
        assert.match(k, /^([a-zA-Z0-9]+|[a-z0-9][a-z0-9._-]{0,39})$/, `${path}.${k} is a name`);
        walk(x, `${path}.${k}`);
      }
    };
    walk(all.demo, "demo");

    // AND no visitor's words, or the counterpart's, or the kept memory's, in the counts, the digest or day_counts.
    const digest = demoDigestCommand(accountsFile(), day);
    assert.ok("text" in digest, JSON.stringify(digest));
    assert.match(digest.text, /visitors: 1 \(by source: bsky 1\)/);
    assert.match(digest.text, /1 -> 1 -> 1 -> 1/);
    const control = openDb(accountsFile(), { wal: true });
    const names = control.all<{ name: string }>("SELECT name FROM day_counts WHERE pot = 'demo'").map((x) => x.name);
    control.close();
    for (const n of names) assert.ok(nameOk(n), `count name ${n}`);
    const words = wordsOf(...said, memory, ...replies);
    assert.ok(words.includes("ysolde") && words.includes("marjoram"));
    for (const [what, text] of [
      ["/ops/counts", body.text.toLowerCase()],
      ["the digest", digest.text.toLowerCase()],
      ["day_counts", names.join(" ").toLowerCase()],
    ] as const) {
      for (const w of words) assert.ok(!text.includes(w), `"${w}" appears in ${what}`);
    }
    assert.ok(!body.text.includes("quince@"), "no address");
  });

  test("a demo read that throws is `demo: null`, and the rest of /ops/counts still answers", async () => {
    const r = await started(new ScriptedModel([], "Noted."));
    assert.equal((await say(new Browser(r.origin), "Hello.")).status, 200);
    // The demo's table gone from under the running server: its read throws.
    const control = openDb(accountsFile(), { wal: true });
    control.exec("DROP TABLE day_counts");
    control.close();
    const res = await countsBody(r);
    assert.equal(res.status, 200, res.text);
    const body = JSON.parse(res.text) as Record<string, unknown>;
    assert.equal(body["demo"], null);
    assert.equal(typeof body["accounts"], "number");
  });

  test("a turn time past the last bound reads as >480s in the digest", () => {
    const text = demoDigestText(demoDay("2026-12-17", [{ name: TURN_MS_OVER, n: 1 }], { spent: 0, calls: 0 }));
    assert.match(text, /turn time: p50 >480s, p95 >480s, over 10s 1 of 1/);
  });

  test("the digest refuses a bad day and reads a day with nothing as zeros", async () => {
    const r = await started(new ScriptedModel());
    assert.ok(r.origin.length > 0);
    assert.deepEqual(demoDigestCommand(accountsFile(), "yesterday"), { refusal: "usage: demo-digest [--day YYYY-MM-DD]" });
    const out = demoDigestCommand(accountsFile(), "2020-01-01");
    assert.ok("text" in out);
    assert.match(out.text, /visitors: 0\n/);
  });
});

describe("TRY-REVIEW: each turn's codes, no words, erased with the visitor", () => {
  test("ok, refusal, risk, timeout, error, limit and rest each record their code; ms is a whole number; all of it goes with the visitor", async () => {
    const model = new ScriptedModel();
    const r = await started(model, { safetyModel: "claude-haiku-5-5", caps: { messagesPerDay: 5 } });
    const b = new Browser(r.origin);
    const isCheck = (req: ModelRequest): boolean => req.maxTokens === 16;
    // Each turn: the crisis check's call first (it starts before the turn's ask), then the turn's.
    const turn = (verdict: string, then: () => { text?: string; stopReason?: string }) => [
      (req: ModelRequest) => {
        assert.ok(isCheck(req), "the check's call comes first");
        return { text: verdict };
      },
      (req: ModelRequest) => {
        assert.ok(!isCheck(req));
        return then();
      },
    ];
    model.push(...turn("no", () => ({ text: "Fine words about porridge." })));
    model.push(...turn("no", () => ({ stopReason: "refusal" })));
    model.push(...turn("risk", () => ({ text: "I'm here with you." })));
    // The SDK's own timeout, as `AnthropicModel` lets it through (no retries: thrown as is).
    const timeout = new Anthropic.APIConnectionTimeoutError();
    model.push(
      ...turn("unsure", () => {
        throw timeout;
      }),
    );
    model.push(
      ...turn("no", () => {
        throw new Error("overloaded");
      }),
    );

    assert.equal((await say(b, "Porridge with cardamom this morning.")).status, 200);
    assert.equal((await say(b, "Something the model refuses.")).status, 200);
    const risk = await say(b, "A heavy week, honestly.");
    assert.ok(risk.body["help"] !== null, "the help lines");
    assert.equal((await say(b, "Will this one time out?")).status, 500);
    assert.equal((await say(b, "And this one fails.")).status, 500);
    // Three answered, so the visitor's cap of 5 isn't reached by the two failures (they write no line, count no message).
    model.push(...turn("no", () => ({ text: "Four." })), ...turn("no", () => ({ text: "Five." })));
    assert.equal((await say(b, "Four.")).status, 200);
    assert.equal((await say(b, "Five.")).status, 200);
    // At the cap: every request counted, one row a day for this visitor (a script at its cap can't grow the file).
    for (let i = 0; i < 20; i++) assert.equal((await say(b, "Six, over the cap.")).status, 429);
    // The day's cap at nothing: resting, for this known visitor.
    r.app.accounts.setDemoSwitch({ capCents: 0 });
    assert.equal((await say(b, "Resting now?")).status, 503);

    const lines = demoRows<{ role: string; ms: number | null; outcome: string | null; verdict: string | null }>("SELECT role, ms, outcome, verdict FROM lines ORDER BY conversation, n");
    const answered = lines.filter((l) => l.role === "assistant");
    assert.deepEqual(
      answered.map((l) => [l.outcome, l.verdict]),
      [
        ["ok", "none"],
        ["refusal", "none"],
        ["ok", "risk"],
        ["ok", "none"],
        ["ok", "none"],
      ],
    );
    for (const l of answered) assert.ok(Number.isInteger(l.ms) && l.ms! >= 0, "ms, a whole number");
    for (const l of lines.filter((x) => x.role === "user")) assert.deepEqual([l.ms, l.outcome, l.verdict], [null, null, null], "codes ride the assistant line only");

    const status = demoRows<{ outcome: string; ms: number | null; verdict: string | null; conversation: number; at: number }>("SELECT outcome, ms, verdict, conversation, at FROM turn_status ORDER BY rowid");
    assert.deepEqual(
      status.map((s) => [s.outcome, s.verdict]),
      [
        ["timeout", "unsure"],
        ["error", "none"],
        ["limit", null],
        ["rest", null],
      ],
    );
    assert.ok(Number.isInteger(status[0]!.ms) && Number.isInteger(status[1]!.ms), "a failed turn's time");
    // No words in these fields: every value is a code from a fixed set, a whole number, or null.
    const CODES = new Set(["ok", "refusal", "empty", "timeout", "error", "rest", "off", "limit", "limit-address", "risk", "unsure", "none"]);
    for (const row of [...answered, ...status]) {
      for (const [k, v] of Object.entries(row)) {
        if (k === "role") continue;
        assert.ok(v === null || Number.isInteger(v) || CODES.has(v as string), `${k}=${String(v)} is a code or a number`);
      }
    }
    // The day's copies, which outlive the visitor.
    const day = new Date().toISOString().slice(0, 10);
    const d = (JSON.parse((await countsBody(r)).text) as { demo: { days: Record<string, number>[] } }).demo.days.find((x) => (x as unknown as { day: string }).day === day)!;
    assert.deepEqual([d["refusals"], d["timeouts"], d["errors"], d["limit"], d["safetyRisk"], d["safetyUnsure"]], [1, 1, 1, 20, 1, 1]);
    assert.ok(d["rest"]! >= 1);
    assert.equal((d as unknown as { turnMs: { n: number } }).turnMs.n, 7, "five answered and two failed turns timed");

    // Erased with the visitor: lines (with their codes) and every turn_status row.
    r.app.accounts.setDemoSwitch({ capCents: 500 });
    assert.equal((await demo(b, "/demo/erase", {})).status, 200);
    assert.deepEqual(demoRows<{ n: number }>("SELECT (SELECT count(*) FROM lines) + (SELECT count(*) FROM turn_status) + (SELECT count(*) FROM visitors) AS n"), [{ n: 0 }]);
    // The counts stay.
    const after = (JSON.parse((await countsBody(r)).text) as { demo: { days: Record<string, number>[] } }).demo.days[0]!;
    assert.equal(after["timeouts"], 1);
  });
});

describe("TRY-REVIEW: errors after the model, and the cap mid-turn", () => {
  test("a 500 after the model answered is an error turn: counted, noted with its time; a turn cut off by the cap is noted once a day", async () => {
    const model = new ScriptedModel([], "Noted.");
    const r = await started(model);
    const b = new Browser(r.origin);
    assert.equal((await say(b, "First, fine.")).status, 200);
    // The store work after the model fails: a table the answer needs, gone from under the running server.
    const dropped = openDb(demoFile(), { wal: true });
    dropped.exec("DROP TABLE step_log");
    dropped.close();
    const calls = model.requests.length;
    assert.equal((await say(b, "Second, after the model.")).status, 500);
    assert.ok(model.requests.length > calls, "the model answered before it failed");
    const status = demoRows<{ outcome: string; ms: number | null }>("SELECT outcome, ms FROM turn_status");
    assert.deepEqual(
      status.map((x) => x.outcome),
      ["error"],
    );
    assert.ok(Number.isInteger(status[0]!.ms));
    const day = (JSON.parse((await countsBody(r)).text) as { demo: { days: Record<string, unknown>[] } }).demo.days[0]!;
    assert.equal(day["errors"], 1);
    assert.equal((day["turnMs"] as { n: number }).n, 2);
  });

  test("OverCap mid-turn: rest noted once per visitor a day, however often they send", async () => {
    const r = await started(new ScriptedModel([], "Noted."));
    const b = new Browser(r.origin);
    assert.equal((await say(b, "Hello.")).status, 200);
    // A cap above what's spent (so the demo is on) but below any call's worst case: each turn's first call is refused.
    r.app.accounts.setDemoSwitch({ capCents: 1 });
    for (let i = 0; i < 3; i++) assert.equal((await say(b, "Again.")).status, 503);
    const rows = demoRows<{ outcome: string; ms: number | null }>("SELECT outcome, ms FROM turn_status");
    assert.deepEqual(
      rows.map((x) => x.outcome),
      ["rest"],
    );
    assert.ok(Number.isInteger(rows[0]!.ms), "a turn that started: its time");
  });
});

describe("TRY-REVIEW: an old demo file", () => {
  test("gains source, lifetime messages (back-filled from its lines) and the turn codes at start", async () => {
    mkdirSync(join(tmp.root, "data", "demo"), { recursive: true });
    const old = openDb(demoFile(), { wal: true });
    old.exec(`
      CREATE TABLE visitors (person_id TEXT PRIMARY KEY, store_id TEXT NOT NULL, created_at INTEGER NOT NULL, last_at INTEGER NOT NULL, conversation INTEGER NOT NULL DEFAULT 1, session TEXT, wake TEXT, session_at INTEGER, day TEXT NOT NULL, day_messages INTEGER NOT NULL DEFAULT 0, day_news INTEGER NOT NULL DEFAULT 0, moment INTEGER NOT NULL DEFAULT 0, returned_on TEXT);
      CREATE TABLE lines (person_id TEXT NOT NULL, conversation INTEGER NOT NULL, n INTEGER NOT NULL, role TEXT NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (person_id, conversation, n));
    `);
    old.run("INSERT INTO visitors (person_id, store_id, created_at, last_at, day) VALUES ('p1', 's1', 1, 1, '2026-12-16')");
    for (let n = 1; n <= 6; n++) old.run("INSERT INTO lines (person_id, conversation, n, role, text, at) VALUES ('p1', 1, ?, ?, 'invented', 1)", n, n % 2 === 1 ? "user" : "assistant");
    old.close();
    await started(new ScriptedModel());
    const cols = (t: string): string[] => demoRows<{ name: string }>(`PRAGMA table_info(${t})`).map((c) => c.name);
    assert.ok(["source", "messages"].every((c) => cols("visitors").includes(c)));
    assert.ok(["ms", "outcome", "verdict"].every((c) => cols("lines").includes(c)));
    assert.ok(cols("turn_status").includes("outcome"));
    assert.deepEqual(demoRows<{ messages: number; source: string | null }>("SELECT messages, source FROM visitors"), [{ messages: 3, source: null }]);
  });
});
