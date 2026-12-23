/**
 * TRY6-D (2026-12-17): "Continue on another device", the /try/ demo's share link, through its real doors (HTTP
 * `/demo/share`, `/demo/adopt`, `/demo/turn`, `/demo/state`, `/demo/erase`) with a scripted model.
 *
 *   - Off by default: the doors answer as an unknown path does, and `/demo/state` is as before. The setting survives
 *     the other switches; an unreadable row reads as off.
 *   - A link carries the visitor to a second browser, with a cookie of its own; both browsers go on working. Only the
 *     token's hash is kept. Asked again, the link rotates (the old one dies; a joined browser stays).
 *   - A browser with its own counterpart is asked first, and joins only with `replace`; its own is left as it is.
 *   - "Clear this counterpart" (the erase) kills the link and unlinks every browser.
 *   - The limits: an unknown and a malformed token answer alike, the token is never read from the query, wrong
 *     tokens block no one (no global back-off), the per-address cap (a refused try isn't counted), the cap on joined
 *     browsers.
 *   - `demo share off` is a kill switch for joined browsers; `joined: true` tells a joined browser it's a shared chat,
 *     `devicesJoined: true` tells every browser of the visitor (round 2);
 *     a switch with `replace` ends this browser's earlier join; no link while the visitor is busy.
 *   - One visitor on two browsers keeps one visitor's guards: busy (one concurrent turn), the per-visitor message
 *     limit, and spend.
 *   - The token is in no file under the data root (databases and WALs), no event, error, email, stderr line or
 *     debug field.
 *
 * Hermetic: a temp root per test, removed after; every word is invented.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { openDb } from "../../src/core/store/db.js";
import { createApp } from "../src/app.js";
import type { App, AppOptions } from "../src/app.js";
import { Accounts } from "../src/accounts.js";
import { DEMO_WORDS, dropDemoShares, solveProof } from "../src/demo.js";
import type { DemoOptions } from "../src/demo.js";
import { memoryMailer } from "../src/egress.js";
import { ScriptedModel } from "../src/model.js";
import type { ModelRequest } from "../src/model.js";
import { listen, tempRoot } from "./helpers.js";

const SITE = "https://counterparts.ai";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("try6d");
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
  mail: ReturnType<typeof memoryMailer>;
  events: string[];
  errors: string[];
}

async function rig(o: { demo?: Partial<DemoOptions>; model?: ScriptedModel; app?: Partial<AppOptions>; share?: boolean } = {}): Promise<Rig> {
  const clock = { at: Date.UTC(2026, 11, 17, 12) };
  const model = o.model ?? new ScriptedModel();
  const mail = memoryMailer();
  const events: string[] = [];
  const errors: string[] = [];
  const app = createApp({
    dataRoot: join(tmp.root, "data"),
    publicOrigin: "http://127.0.0.1:1",
    mailer: mail,
    embedder: null,
    spawner: () => ({ pid: 4242 }),
    now: () => clock.at,
    storeClock: () => clock.at,
    alerts: { to: "ops@example.test", volume: () => ({ total: 1e12, used: 1 }) },
    demo: { model, minSolveMs: 0, safetyModel: null, ...o.demo },
    onEvent: (name, store, detail) => events.push(`${name} ${store} ${detail ?? ""}`),
    onError: (where, store, err) => errors.push(`${where} ${String(store)} ${err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : String(err)}`),
    ...o.app,
  });
  closers.push(() => app.close());
  await app.start();
  const { base, close } = await listen(app.server);
  closers.push(close);
  if (o.share !== false) app.accounts.setDemoSwitch({ share: true });
  return { app, base, model, clock, mail, events, errors };
}

/** A browser on the site: keeps the demo cookie, sends the site's Origin. */
class Browser {
  cookie: string | null = null;
  /** The chat the page shows (`chat`, TRY-CHAT-ID), sent with every write as the page does. */
  private chat: string | null = null;
  private readonly r: Rig;
  constructor(r: Rig) {
    this.r = r;
  }

  async go(path: string, body?: Record<string, unknown>): Promise<{ status: number; body: Record<string, unknown>; setCookie: string | null }> {
    const headers: Record<string, string> = { origin: SITE };
    if (this.cookie !== null) headers["cookie"] = this.cookie;
    if (body !== undefined) headers["content-type"] = "application/json";
    const res = await fetch(`${this.r.base}${path}`, { method: body === undefined ? "GET" : "POST", headers, ...(body === undefined ? {} : { body: JSON.stringify(this.chat === null ? body : { chat: this.chat, ...body }) }), signal: AbortSignal.timeout(20_000) });
    const set = res.headers.get("set-cookie");
    if (set !== null) {
      const m = /^(cp_demo)=([^;]*)/.exec(set);
      if (m !== null) this.cookie = m[2] === "" ? null : `${m[1]!}=${m[2]!}`;
    }
    const text = await res.text();
    const answer = text.length === 0 ? {} : (JSON.parse(text) as Record<string, unknown>);
    if (typeof answer["chat"] === "string") this.chat = answer["chat"];
    else if (answer["visitor"] === false || answer["erased"] !== undefined) this.chat = null;
    return { status: res.status, body: answer, setCookie: set };
  }

  async say(text: string): Promise<{ status: number; body: Record<string, unknown> }> {
    let proof: Record<string, unknown> = {};
    if (this.cookie === null) {
      const c = await this.go("/demo/challenge");
      const token = c.body["token"] as string;
      proof = { proof: { token, nonce: solveProof(token, c.body["bits"] as number) } };
    }
    return this.go("/demo/turn", { text, ...proof });
  }

  state(): Promise<{ status: number; body: Record<string, unknown> }> {
    return this.go("/demo/state");
  }

  /** `/demo/share`'s token, taken from its link. */
  async shareToken(): Promise<string> {
    const a = await this.go("/demo/share", {});
    assert.equal(a.status, 200, JSON.stringify(a.body));
    const m = /^https:\/\/counterparts\.ai\/try\/#k=([A-Za-z0-9_-]{43})$/.exec(a.body["url"] as string);
    assert.ok(m !== null, `the link: ${String(a.body["url"])}`);
    return m[1]!;
  }
}

const sha = (s: string): string => createHash("sha256").update(s, "utf8").digest("hex");
const demoDb = (): string => join(tmp.root, "data", "demo", "demo.sqlite");
const rows = (sql: string): Record<string, unknown>[] => {
  const db = openDb(demoDb());
  try {
    return db.all<Record<string, unknown>>(sql);
  } finally {
    db.close();
  }
};
const userLines = (b: Record<string, unknown>): string[] => (b["lines"] as { role: string; text: string }[]).filter((l) => l.role === "user").map((l) => l.text);

/** Every file under `dir`, byte for byte. */
function filesUnder(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...filesUnder(p));
    else out.push(p);
  }
  return out;
}

describe("the share link (TRY6-D)", () => {
  test("off by default: both doors answer as an unknown path, the state is as before; the setting survives the other switches", async () => {
    const r = await rig({ share: false });
    const a = new Browser(r);
    assert.equal((await a.say("My sister is visiting this weekend.")).status, 200);
    const unknown = await a.go("/demo/nope", {});
    for (const path of ["/demo/share", "/demo/adopt"]) {
      const answer = await a.go(path, { k: "x".repeat(43) });
      assert.equal(answer.status, 404, path);
      assert.deepEqual(answer.body, unknown.body, `${path} answers as an unknown path`);
    }
    const state = await a.state();
    assert.equal("share" in state.body, false);
    assert.equal("shared" in state.body, false);
    assert.equal("share" in (await new Browser(r).state()).body, false);
    assert.equal(rows("SELECT * FROM share_links").length, 0);

    // On, then the other switches keep it; off again; an unreadable row reads as off.
    r.app.accounts.setDemoSwitch({ share: true });
    r.app.accounts.setDemoSwitch({ capCents: 700 });
    r.app.accounts.setDemoSwitch({ on: true });
    assert.deepEqual(r.app.accounts.demoSwitch(), { on: true, capCents: 700, share: true });
    assert.equal((await a.state()).body["share"], true);
    r.app.accounts.setDemoSwitch({ share: false });
    assert.equal(r.app.accounts.demoSwitch().share, false);
    assert.equal((await a.go("/demo/share", {})).status, 404);
    // With the demo itself off, the link is off too.
    r.app.accounts.setDemoSwitch({ share: true, on: false });
    assert.equal((await a.go("/demo/share", {})).status, 404);
    const control = new Accounts({ path: join(tmp.root, "data", "control", "accounts.sqlite") });
    try {
      // Writing the row by hand, as a broken write would leave it.
      (control as unknown as { db: { run: (sql: string, ...a: unknown[]) => void } }).db.run("UPDATE settings SET value = '{not json' WHERE key = 'demo'");
      assert.deepEqual(control.demoSwitch().share, false);
    } finally {
      control.close();
    }
  });

  test("a link carries the visitor to a second browser with a cookie of its own; both go on; only the hash is kept; asked again it rotates", async () => {
    const r = await rig();
    const a = new Browser(r);
    r.model.push(
      () => ({ tool: { name: "remember", input: { text: "Their sister Odile is visiting from Lyon this weekend.", about: "owner" } } }),
      () => ({ text: "Lovely. What are you planning?" }),
    );
    assert.equal((await a.say("My sister Odile is visiting from Lyon.")).status, 200);
    const s0 = await a.state();
    assert.equal(s0.body["share"], true);
    assert.equal(s0.body["shared"], false, "no link yet: made at the first ask, not with the visitor");
    assert.equal(rows("SELECT * FROM share_links").length, 0);

    const k = await a.shareToken();
    const stored = rows("SELECT * FROM share_links");
    assert.equal(stored.length, 1);
    assert.equal(stored[0]!["token_hash"], sha(k), "only the token's SHA-256");
    assert.equal((await a.state()).body["shared"], true);
    assert.equal((await a.state()).body["devicesJoined"], false, "round 2: a link made, nobody joined yet");

    const b = new Browser(r);
    const adopted = await b.go("/demo/adopt", { k });
    assert.equal(adopted.status, 200, JSON.stringify(adopted.body));
    assert.equal(adopted.body["adopted"], true);
    assert.ok(b.cookie !== null && b.cookie !== a.cookie, "a new cookie of its own, not the first browser's");
    assert.match(adopted.setCookie ?? "", /HttpOnly; SameSite=Lax; Max-Age=1209600/);
    const sb = await b.state();
    assert.equal(sb.body["visitor"], true);
    assert.equal(sb.body["joined"], true, "a joined browser is told it's a shared chat");
    assert.equal("joined" in (await a.state()).body, false, "the first browser isn't");
    // Round 2: every browser of the visitor is told a second one has joined, the first one too.
    assert.equal(sb.body["devicesJoined"], true);
    assert.equal((await a.state()).body["devicesJoined"], true, "the sender's browser knows it's shared now");
    assert.deepEqual(userLines(sb.body), ["My sister Odile is visiting from Lyon."]);
    assert.deepEqual(
      (sb.body["kept"] as { text: string }[]).map((x) => x.text),
      ["Their sister Odile is visiting from Lyon this weekend."],
    );
    // B talks, and A sees it; A talks too, and is still the same visitor.
    assert.equal((await b.say("We're going to the market on Saturday.")).status, 200);
    assert.equal((await a.say("And a picnic on Sunday.")).status, 200);
    assert.deepEqual(userLines((await b.state()).body), ["My sister Odile is visiting from Lyon.", "We're going to the market on Saturday.", "And a picnic on Sunday."]);
    assert.equal(r.app.accounts.peopleOfKind("demo").length, 1, "one visitor, two browsers");
    assert.equal(rows("SELECT * FROM devices").length, 1);

    // The token is read only from the body: a query carrying it is no link.
    const c = new Browser(r);
    const byQuery = await c.go(`/demo/adopt?k=${k}`, {});
    assert.equal(byQuery.status, 404);
    assert.equal(byQuery.body["error"], "no-link");

    // Asked again, the link rotates: the old token is no link; the new one works; B stays joined.
    const k2 = await a.shareToken();
    assert.notEqual(k2, k);
    const old = await c.go("/demo/adopt", { k });
    assert.equal(old.status, 404);
    assert.equal(old.body["reply"], DEMO_WORDS.noLink);
    assert.equal(c.cookie, null, "no cookie for a dead link");
    assert.equal((await b.state()).body["visitor"], true, "a joined browser stays joined after a new link");
    assert.equal((await c.go("/demo/adopt", { k: k2 })).status, 200);
    assert.equal((await c.state()).body["visitor"], true);

    // A opening its own link (or B again): nothing changes, no new cookie.
    const same = await a.go("/demo/adopt", { k: k2 });
    assert.equal(same.status, 200);
    assert.equal(same.body["same"], true);
    assert.equal(same.setCookie, null);
    assert.equal(rows("SELECT * FROM devices").length, 2);
    assert.equal(r.app.accounts.dayCounts.get("demo", "2026-12-17", "share-links"), 2);
    assert.equal(r.app.accounts.dayCounts.get("demo", "2026-12-17", "adopted"), 2);
  });

  test("a browser with its own counterpart is asked first, joins only with replace, and its own is left to the 14-day erase", async () => {
    const r = await rig();
    const a = new Browser(r);
    assert.equal((await a.say("Work has been a lot this week.")).status, 200);
    const k = await a.shareToken();
    const d = new Browser(r);
    assert.equal((await d.say("I'm trying to get back into running.")).status, 200);
    const ownCookie = d.cookie;

    const asked = await d.go("/demo/adopt", { k });
    assert.equal(asked.status, 409);
    assert.equal(asked.body["error"], "own-visitor");
    assert.equal(asked.body["ask"], DEMO_WORDS.adoptAsk);
    assert.equal(d.cookie, ownCookie, "nothing changed without a yes");
    assert.deepEqual(userLines((await d.state()).body), ["I'm trying to get back into running."]);

    const yes = await d.go("/demo/adopt", { k, replace: true });
    assert.equal(yes.status, 200);
    assert.notEqual(d.cookie, ownCookie);
    assert.deepEqual(userLines((await d.state()).body), ["Work has been a lot this week."]);
    // Its own visitor is still there (unreachable from this browser), for the sweep's 14 days.
    assert.equal(r.app.accounts.peopleOfKind("demo").filter((p) => p.state === "active").length, 2);
    r.clock.at += 15 * 24 * 60 * 60 * 1000;
    await r.app.demo!.sweep();
    assert.equal(r.app.accounts.peopleOfKind("demo").length, 0, "both erased 14 days after their last message");
    assert.equal(rows("SELECT * FROM share_links").length + rows("SELECT * FROM devices").length, 0, "the link and the joined browser with them");
  });

  test("Clear this counterpart (the erase) kills the link and unlinks every browser, from either browser", async () => {
    const r = await rig();
    const a = new Browser(r);
    assert.equal((await a.say("Work has been a lot this week.")).status, 200);
    const k = await a.shareToken();
    const b = new Browser(r);
    assert.equal((await b.go("/demo/adopt", { k })).status, 200);
    // B clears it.
    const erased = await b.go("/demo/erase", {});
    assert.equal(erased.status, 200);
    assert.equal(erased.body["erased"], true);
    assert.equal((await a.state()).body["visitor"], false, "the first browser's counterpart is gone too");
    const c = new Browser(r);
    const dead = await c.go("/demo/adopt", { k });
    assert.equal(dead.status, 404);
    assert.equal(dead.body["error"], "no-link");
    assert.equal(rows("SELECT * FROM share_links").length, 0);
    assert.equal(rows("SELECT * FROM devices").length, 0);
    assert.equal(r.app.accounts.peopleOfKind("demo").length, 0);
  });

  test("the limits: wrong tokens answer alike and block no one, the per-address cap counts only tries it reads, the cap on joined browsers", async () => {
    const r = await rig({ demo: { caps: { adoptsPerIp: 5, devicesPerVisitor: 1 } } });
    const a = new Browser(r);
    assert.equal((await a.say("Work has been a lot this week.")).status, 200);
    const k = await a.shareToken();
    const x = new Browser(r);
    const unknown = await x.go("/demo/adopt", { k: "A".repeat(43) });
    const malformed = await x.go("/demo/adopt", { k: "not a token" });
    assert.equal(unknown.status, 404);
    assert.deepEqual(malformed, unknown, "an unknown token and a malformed one answer alike");
    assert.deepEqual(unknown.body, { error: "no-link", reply: DEMO_WORDS.noLink });
    assert.equal((await x.go("/demo/adopt", {})).status, 404);
    // Wrong tokens trip no global back-off: the right one works at once.
    assert.equal((await x.go("/demo/adopt", { k })).status, 200, "no back-off after wrong tokens");
    // One joined browser is this visitor's cap (the fifth try from this address).
    const y = new Browser(r);
    const full = await y.go("/demo/adopt", { k });
    assert.equal(full.status, 429);
    assert.equal(full.body["error"], "devices");
    // The sixth and seventh are refused before the token is read, and a refusal isn't counted: a day after the five
    // tries that were read, the address may try again (and the try is read: the device cap answers, not the address's).
    for (let i = 0; i < 2; i++) {
      const capped = await y.go("/demo/adopt", { k });
      assert.equal(capped.status, 429);
      assert.deepEqual(capped.body, { error: "slow-down", reply: DEMO_WORDS.adoptLimit });
    }
    r.clock.at += 24 * 60 * 60 * 1000 + 1;
    const read = await y.go("/demo/adopt", { k });
    assert.equal(read.body["error"], "devices", "read again a day later: the refusals added nothing");
    assert.equal(r.app.accounts.dayCounts.get("demo", "2026-12-17", "adopt-failed"), 3);
  });

  test("share off ends every link and join (server and CLI), on again revives nothing; a switch with replace ends this browser's earlier join", async () => {
    const r = await rig();
    const a = new Browser(r);
    assert.equal((await a.say("Work has been a lot this week.")).status, 200);
    const k = await a.shareToken();
    const b = new Browser(r);
    assert.equal((await b.go("/demo/adopt", { k })).status, 200);
    assert.equal((await b.state()).body["visitor"], true);
    // Off, written any way at all: the server's next request deletes every link and every joined browser.
    r.app.accounts.setDemoSwitch({ share: false });
    const off = await b.state();
    assert.equal(off.body["visitor"], false, "a joined cookie stops at once");
    assert.equal("joined" in off.body, false);
    assert.equal(rows("SELECT * FROM share_links").length + rows("SELECT * FROM devices").length, 0, "every link and join deleted");
    assert.equal((await b.go("/demo/turn", { text: "Still here?" })).status, 403, "no turn: it's a stranger again, with no proof");
    assert.equal((await a.state()).body["visitor"], true, "the first browser goes on");
    assert.equal((await a.say("Still here.")).status, 200);
    r.app.accounts.setDemoSwitch({ share: true });
    assert.equal((await b.state()).body["visitor"], false, "on again revives nothing");
    assert.equal((await new Browser(r).go("/demo/adopt", { k })).body["error"], "no-link", "nor the old link");

    // Off from the CLI (`main.ts demo share off`: `dropDemoShares`), on again with no request between: still nothing.
    const k1 = await a.shareToken();
    const b2 = new Browser(r);
    assert.equal((await b2.go("/demo/adopt", { k: k1 })).status, 200);
    r.app.accounts.setDemoSwitch({ share: false });
    assert.equal(dropDemoShares(join(tmp.root, "data")), 2, "the link and the join");
    r.app.accounts.setDemoSwitch({ share: true });
    assert.equal((await b2.state()).body["visitor"], false, "the joined browser stays out");
    assert.equal((await new Browser(r).go("/demo/adopt", { k: k1 })).body["error"], "no-link");
    const k3 = await a.shareToken();
    assert.equal((await b.go("/demo/adopt", { k: k3 })).status, 200, "a new link, a new join");

    // B switches to another visitor's link: its join to A's ends (its devices row goes), the new one is its only one.
    const c = new Browser(r);
    assert.equal((await c.say("I'm trying to get back into running.")).status, 200);
    const k2 = await c.shareToken();
    assert.equal((await b.state()).body["visitor"], true, "B joined to A again, while sharing is on");
    assert.equal((await b.go("/demo/adopt", { k: k2 })).status, 409);
    assert.equal((await b.go("/demo/adopt", { k: k2, replace: true })).status, 200);
    assert.equal(rows("SELECT person_id FROM devices").length, 1, "B's earlier join to A ended; only the new one is left");
    assert.deepEqual(userLines((await b.state()).body), ["I'm trying to get back into running."]);
    // Off again: the joined browser can't clear the shared counterpart either.
    r.app.accounts.setDemoSwitch({ share: false });
    assert.equal((await b.go("/demo/erase", {})).body["error"], "chat-changed", "TRY-CHAT-ID: it names a chat this browser no longer has");
    assert.equal((await c.state()).body["visitor"], true);
  });

  test("one visitor on two browsers keeps one visitor's guards: busy, the per-visitor limit, spend", async () => {
    let gate: () => void = () => undefined;
    let reached: () => void = () => undefined;
    const out = new Promise<void>((res) => {
      reached = res;
    });
    let n = 0;
    let holding = false;
    const model = {
      name: "gated",
      async create(_req: ModelRequest) {
        n += 1;
        if (holding) {
          holding = false;
          reached();
          await new Promise<void>((res) => {
            gate = res;
          });
        }
        return { content: [{ type: "text", text: "Mm.", citations: null }] as never, stopReason: "end_turn", usage: { input: 100, output: 20, cacheRead: 0, cacheWrite: 0, calls: 1 } };
      },
    } as unknown as ScriptedModel;
    const r = await rig({ model, demo: { caps: { messagesPerDay: 4 } } });
    const a = new Browser(r);
    assert.equal((await a.say("Hello.")).status, 200);
    const k = await a.shareToken();
    const b = new Browser(r);
    assert.equal((await b.go("/demo/adopt", { k })).status, 200);

    // A's turn is out; B's at the same time is refused as busy, then A's lands.
    holding = true;
    const turn = a.say("Still there?");
    await out;
    const refused = await b.say("Me too.");
    assert.equal(refused.status, 429);
    assert.equal(refused.body["reply"], DEMO_WORDS.busy);
    const noLink = await b.go("/demo/share", {});
    assert.equal(noLink.status, 409, "no new link while a turn answers (or an erase runs)");
    assert.equal(noLink.body["error"], "busy");
    gate();
    assert.equal((await turn).status, 200);

    // The visitor's four messages a day count both browsers: A sent two, B two more, then B is at the limit.
    assert.equal((await b.say("Three.")).status, 200);
    assert.equal((await b.say("Four.")).status, 200);
    const limit = await b.say("Five.");
    assert.equal(limit.status, 429);
    assert.equal(limit.body["reply"], DEMO_WORDS.limitVisitor);
    assert.equal((await a.say("Six.")).status, 429, "and A too");

    // Spend: the day's cap reached, B's turn rests as anyone's does.
    r.app.accounts.setDemoSwitch({ capCents: 0 });
    r.clock.at += 24 * 60 * 60 * 1000;
    const resting = await b.say("A new day.");
    assert.equal(resting.status, 503);
    assert.equal(resting.body["state"], "resting");
    assert.ok(n >= 4);
  });

  test("the token is in no file under the data root, no event, error, email, stderr line or debug field", async () => {
    const said: string[] = [];
    const write = process.stderr.write.bind(process.stderr);
    const consoleWas = { log: console.log, error: console.error, warn: console.warn, info: console.info };
    process.stderr.write = ((chunk: unknown, ...rest: unknown[]) => {
      said.push(String(chunk));
      return (write as (...a: unknown[]) => boolean)(chunk, ...rest);
    }) as typeof process.stderr.write;
    for (const m of ["log", "error", "warn", "info"] as const) console[m] = (...a: unknown[]) => void said.push(a.map(String).join(" "));
    try {
      const r = await rig();
      const a = new Browser(r);
      r.model.push(
        () => ({ tool: { name: "remember", input: { text: "They are learning the cello.", about: "owner" } } }),
        () => ({ text: "The cello! How long?" }),
      );
      assert.equal((await a.say("I'm learning the cello.")).status, 200);
      const k = await a.shareToken();
      const b = new Browser(r);
      assert.equal((await b.go("/demo/adopt", { k })).status, 200);
      // A wrong one (a near miss), an own-visitor ask, a turn and state with debug, a keep, then a rotation.
      await new Browser(r).go("/demo/adopt", { k: `${k.slice(0, 42)}${k.endsWith("A") ? "B" : "A"}` });
      const d = new Browser(r);
      assert.equal((await d.say("Hello.")).status, 200);
      assert.equal((await d.go("/demo/adopt", { k })).status, 409);
      assert.equal((await b.go("/demo/turn", { text: "Two years now.", debug: true })).status, 200);
      const debug = await b.go("/demo/state?debug=1");
      assert.equal(debug.status, 200);
      assert.equal(JSON.stringify(debug.body).includes(k), false, "not in a debug field");
      assert.equal((await b.go("/demo/keep", {})).status, 200, "round 2: a joined browser can start a keep (its cookie's hash, never the link's, beside it)");
      assert.equal((await a.go("/demo/keep", {})).status, 200);
      const k2 = await a.shareToken();
      await r.app.close();
      const looked: string[] = [];
      for (const file of filesUnder(tmp.root)) {
        const bytes = readFileSync(file);
        looked.push(file);
        for (const t of [k, k2]) assert.equal(bytes.includes(Buffer.from(t, "utf8")), false, `the token is in ${file}`);
      }
      assert.ok(looked.some((f) => f.endsWith("demo.sqlite")) && looked.some((f) => f.endsWith("accounts.sqlite")));
      const everything = [...r.events, ...r.errors, ...said, ...r.mail.sent.map((m) => JSON.stringify(m))].join("\n");
      for (const t of [k, k2]) assert.equal(everything.includes(t), false, "not in an event, error, stderr line or email");
    } finally {
      process.stderr.write = write as typeof process.stderr.write;
      Object.assign(console, consoleWas);
    }
  });
});
