/**
 * TRY-CHAT-ID (2026-12-23): a write from the /try/ page names the chat it is for, and the server refuses it when this
 * browser's cookie names another one. Every tab of a browser shares one cookie, and opening a share link in one tab
 * moves it under the others: what was typed, saved or erased in the older tab then reached the other person's chat.
 * Through the real doors (HTTP), with a scripted model; "tabs" here are two pages over one cookie jar.
 *
 *   - The id: the same on every door and in both browsers of a shared chat, across a new conversation and a restart;
 *     absent with no visitor; not the person id, nor any cookie's or token's hash.
 *   - Refused, with every row of the demo's and the accounts' databases as it was, no model call and no cookie: a tab
 *     behind a join (message, new, erase, keep, share), the reverse (the old cookie back), an id that isn't a string.
 *   - The chat gone (expired, erased elsewhere, sharing turned off): no refusal; the page starts again, as before.
 *   - No id (a page from before the check): as before, until the chat is shared.
 *   - The late answer: one still out when the browser joins sets no cookie, neither the old one nor the erase's clearing.
 *
 * Hermetic: a temp root per test, removed after; every word is invented.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { openDb } from "../../src/core/store/db.js";
import { createApp } from "../src/app.js";
import type { App } from "../src/app.js";
import { DEMO_REPLACED_COOKIE_MS, DEMO_WORDS, solveProof } from "../src/demo.js";
import type { DemoOptions } from "../src/demo.js";
import { memoryMailer } from "../src/egress.js";
import type { ModelRequest, ScriptedModel } from "../src/model.js";
import { listen, tempRoot } from "./helpers.js";

const SITE = "https://counterparts.ai";
const WRITES = ["/demo/turn", "/demo/new", "/demo/erase", "/demo/keep", "/demo/share"] as const;

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("try-chat-id");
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

/** A gate a test shuts: `reached` resolves when something waits at it, `open` lets it go on. */
class Gate {
  private waiting: (() => void) | null = null;
  private arrived: (() => void) | null = null;
  shut(): Promise<void> {
    return new Promise((res) => {
      this.arrived = res;
    });
  }
  async pass(): Promise<void> {
    const arrived = this.arrived;
    if (arrived === null) return;
    this.arrived = null;
    const held = new Promise<void>((res) => {
      this.waiting = res;
    });
    arrived();
    await held;
  }
  open(): void {
    this.waiting?.();
    this.waiting = null;
  }
}

interface Rig {
  app: App;
  base: string;
  clock: { at: number };
  calls: { n: number };
  gate: Gate;
  stop: () => Promise<void>;
}

async function rig(o: { demo?: Partial<DemoOptions>; clock?: { at: number } } = {}): Promise<Rig> {
  const clock = o.clock ?? { at: Date.UTC(2026, 11, 23, 12) };
  const calls = { n: 0 };
  const gate = new Gate();
  const model = {
    name: "gated",
    async create(_req: ModelRequest) {
      calls.n += 1;
      await gate.pass();
      return { content: [{ type: "text", text: "Mm.", citations: null }] as never, stopReason: "end_turn", usage: { input: 100, output: 20, cacheRead: 0, cacheWrite: 0, calls: 1 } };
    },
  } as unknown as ScriptedModel;
  const app = createApp({
    dataRoot: join(tmp.root, "data"),
    publicOrigin: "http://127.0.0.1:1",
    mailer: memoryMailer(),
    embedder: null,
    spawner: () => ({ pid: 4242 }),
    now: () => clock.at,
    storeClock: () => clock.at,
    alerts: { to: "ops@example.test", volume: () => ({ total: 1e12, used: 1 }) },
    demo: { model, minSolveMs: 0, safetyModel: null, ...o.demo },
  });
  await app.start();
  const { base, close } = await listen(app.server);
  app.accounts.setDemoSwitch({ share: true });
  let stopped = false;
  const stop = async (): Promise<void> => {
    if (stopped) return;
    stopped = true;
    gate.open();
    await close();
    await app.close();
  };
  closers.push(stop);
  return { app, base, clock, calls, gate, stop };
}

interface Answer {
  status: number;
  body: Record<string, unknown>;
  setCookie: string | null;
}

/** One browser's cookie jar. Its tabs share it. */
class Jar {
  cookie: string | null = null;
}

/** One tab of the page: the jar's cookie, and the chat it was last told it shows. */
class Tab {
  chat: string | null = null;
  readonly r: Rig;
  readonly jar: Jar;
  constructor(r: Rig, jar: Jar = new Jar()) {
    this.r = r;
    this.jar = jar;
  }

  async raw(path: string, body?: Record<string, unknown>): Promise<Answer> {
    const headers: Record<string, string> = { origin: SITE };
    if (this.jar.cookie !== null) headers["cookie"] = this.jar.cookie;
    if (body !== undefined) headers["content-type"] = "application/json";
    const res = await fetch(`${this.r.base}${path}`, { method: body === undefined ? "GET" : "POST", headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(20_000) });
    const set = res.headers.get("set-cookie");
    const m = set === null ? null : /^(cp_demo)=([^;]*)/.exec(set);
    if (m !== null) this.jar.cookie = m[2] === "" ? null : `${m[1]!}=${m[2]!}`;
    return { status: res.status, body: JSON.parse(await res.text()) as Record<string, unknown>, setCookie: set };
  }

  /** A write as the page sends it: with the chat this tab shows, when it shows one. */
  async write(path: string, body: Record<string, unknown> = {}): Promise<Answer> {
    const a = await this.raw(path, { ...(path === "/demo/turn" ? { text: "The kettle is on." } : {}), ...(this.chat === null ? {} : { chat: this.chat }), ...body });
    if (a.status === 200 && typeof a.body["chat"] === "string") this.chat = a.body["chat"];
    return a;
  }

  async proof(): Promise<Record<string, unknown>> {
    const c = await this.raw("/demo/challenge");
    const token = c.body["token"] as string;
    return { proof: { token, nonce: solveProof(token, c.body["bits"] as number) } };
  }

  /** A first message: makes this browser's own visitor. */
  async start(text: string): Promise<void> {
    const a = await this.write("/demo/turn", { text, ...(await this.proof()) });
    assert.equal(a.status, 200, JSON.stringify(a.body));
    assert.ok(this.chat !== null);
  }

  /** A reload: the tab shows whatever chat the cookie names. */
  async load(): Promise<Record<string, unknown>> {
    const s = await this.raw("/demo/state");
    this.chat = typeof s.body["chat"] === "string" ? s.body["chat"] : null;
    return s.body;
  }

  async link(): Promise<string> {
    const a = await this.write("/demo/share");
    assert.equal(a.status, 200, JSON.stringify(a.body));
    return /#k=([A-Za-z0-9_-]{43})$/.exec(a.body["url"] as string)![1]!;
  }

  async join(k: string): Promise<Answer> {
    const a = await this.write("/demo/adopt", { k, replace: true });
    assert.equal(a.status, 200, JSON.stringify(a.body));
    return a;
  }
}

const sha = (s: string): string => createHash("sha256").update(s, "utf8").digest("hex");

/** Every row of the demo's database and the accounts' one: lines, limits, spend, counts, keeps, links, joins. */
function everything(): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const file of ["demo/demo.sqlite", "control/accounts.sqlite"]) {
    const db = openDb(join(tmp.root, "data", file));
    try {
      for (const { name } of db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")) out[`${file}:${name}`] = db.all(`SELECT * FROM "${name}"`);
    } finally {
      db.close();
    }
  }
  return out;
}

const demoRows = (sql: string): Record<string, unknown>[] => {
  const db = openDb(join(tmp.root, "data", "demo", "demo.sqlite"));
  try {
    return db.all<Record<string, unknown>>(sql);
  } finally {
    db.close();
  }
};

const said = (s: Record<string, unknown>): string[] => (s["lines"] as { role: string; text: string }[]).filter((l) => l.role === "user").map((l) => l.text);

/** Each write in `paths` is refused as `chat-changed`, and nothing at all is different after it. */
async function refusedUntouched(t: Tab, paths: readonly string[] = WRITES, body: Record<string, unknown> = {}): Promise<void> {
  for (const path of paths) {
    const before = everything();
    const calls = t.r.calls.n;
    const cookie = t.jar.cookie;
    const a = await t.write(path, body);
    assert.equal(a.status, 409, `${path} ${JSON.stringify(a.body)}`);
    assert.deepEqual(a.body, { error: "chat-changed", reply: DEMO_WORDS.chatChanged }, path);
    assert.equal(a.setCookie, null, `${path}: no cookie, neither a new one nor a clearing one`);
    assert.equal(t.jar.cookie, cookie, path);
    assert.equal(t.r.calls.n, calls, `${path}: no model call`);
    assert.deepEqual(everything(), before, `${path}: every row as it was`);
  }
}

/** A host with a shared chat, and a browser with its own chat, two tabs on it, whose second tab then joins the host's. */
async function behindAJoin(r: Rig): Promise<{ host: Tab; k: string; stale: Tab; fresh: Tab; ownCookie: string }> {
  const host = new Tab(r);
  await host.start("Odile is visiting from Lyon.");
  const k = await host.link();
  const stale = new Tab(r);
  await stale.start("I'm learning the cello.");
  const fresh = new Tab(r, stale.jar);
  await fresh.load();
  assert.equal(fresh.chat, stale.chat, "two tabs, one chat");
  const ownCookie = stale.jar.cookie!;
  await fresh.join(k);
  assert.notEqual(stale.jar.cookie, ownCookie);
  return { host, k, stale, fresh, ownCookie };
}

describe("a write names its chat (TRY-CHAT-ID)", () => {
  test("the id: on every door, the same in both browsers, through a new conversation and a restart; none with no visitor", async () => {
    const r = await rig();
    const host = new Tab(r);
    assert.equal("chat" in (await host.raw("/demo/state")).body, false, "no visitor, no id");
    const first = await host.raw("/demo/turn", { text: "Odile is visiting from Lyon.", ...(await host.proof()) });
    const id = first.body["chat"];
    assert.match(String(id), /^[0-9a-f]{32}$/);
    assert.equal((await host.load())["chat"], id);
    const k = await host.link();
    const guest = new Tab(r);
    assert.equal((await guest.join(k)).body["chat"], id, "the join says which chat it joined");
    assert.equal((await guest.load())["chat"], id, "both browsers of a shared chat");
    assert.deepEqual((await host.raw("/demo/adopt", { k })).body, { adopted: true, same: true, chat: id });
    assert.equal((await guest.write("/demo/new")).body["chat"], id, "the visitor's, not the conversation's");
    assert.equal((await host.write("/demo/turn")).body["chat"], id);
    const other = new Tab(r);
    await other.start("I'm learning the cello.");
    assert.notEqual(other.chat, id);

    // Not the person id, and nothing that opens a chat (a cookie, a link) or its stored hash.
    const people = r.app.accounts.peopleOfKind("demo").map((p) => p.personId);
    assert.equal(people.length, 2);
    const secrets = [k, ...[host, guest, other].map((t) => t.jar.cookie!.split("=")[1]!)];
    for (const s of [...people, ...secrets, ...secrets.map(sha), ...people.map(sha)]) assert.equal(s.includes(String(id)), false);
    // Sent as a cookie or as a link's token, it is neither.
    const thief = new Tab(r);
    thief.jar.cookie = `cp_demo=${String(id)}`;
    assert.equal((await thief.raw("/demo/state")).body["visitor"], false);
    assert.equal((await thief.raw("/demo/adopt", { k: id })).status, 404);

    await r.stop();
    const again = await rig({ clock: r.clock });
    const back = new Tab(again, host.jar);
    assert.equal((await back.load())["chat"], id, "an open page still matches after a deploy");
    assert.equal((await back.write("/demo/turn")).status, 200);
  });

  test("a tab behind a join: message, new, erase, keep and share are refused and touch neither chat; reloaded, it goes on", async () => {
    const r = await rig({ demo: { caps: { messagesPerIp: 5 } } });
    const { host, stale, fresh } = await behindAJoin(r);
    // A keep pending in the shared chat: a message or a new conversation there would call it off.
    assert.equal((await host.write("/demo/keep")).status, 200);
    await refusedUntouched(stale);
    // The address's message limit (kept in memory) wasn't spent either: two were sent, three are left.
    for (let i = 0; i < 4; i++) await refusedUntouched(stale, ["/demo/turn"]);
    assert.deepEqual(said(await host.load()), ["Odile is visiting from Lyon."]);
    assert.equal((await host.load())["keeping"], true);
    for (const t of [fresh, host]) assert.equal((await t.write("/demo/turn")).status, 200, "the tabs that show the shared chat go on");
    await stale.load();
    assert.equal(stale.chat, fresh.chat);
    assert.equal((await stale.write("/demo/turn")).status, 200);
    assert.equal((await stale.write("/demo/turn")).status, 429, "the fifth was the last");
  });

  test("the reverse: a tab showing the shared chat, the browser's old cookie back, writes to neither", async () => {
    const r = await rig();
    const { host, stale, fresh, ownCookie } = await behindAJoin(r);
    fresh.jar.cookie = ownCookie;
    await refusedUntouched(fresh);
    assert.equal((await stale.write("/demo/turn")).status, 200, "the tab that shows the chat the cookie names");
    assert.deepEqual(said(await host.load()), ["Odile is visiting from Lyon."]);
  });

  test("no id, a page from before the check: as before while the chat is one browser's or sharing is off; refused once it's shared", async () => {
    const r = await rig();
    const host = new Tab(r);
    await host.start("Odile is visiting from Lyon.");
    const none = { chat: undefined };
    for (const path of ["/demo/turn", "/demo/new", "/demo/keep"]) assert.equal((await host.write(path, none)).status, 200, path);
    assert.equal((await host.write("/demo/share", none)).status, 200, "the first link: nothing is shared yet");
    await refusedUntouched(host, WRITES, none);
    const guest = new Tab(r);
    const k = await host.link();
    await guest.join(k);
    for (const t of [host, guest]) await refusedUntouched(t, WRITES, none);

    // Sharing off: the links and joins go, and the page without an id is served as before, the erase too.
    r.app.accounts.setDemoSwitch({ share: false });
    for (const path of ["/demo/turn", "/demo/new", "/demo/keep"]) assert.equal((await host.write(path, none)).status, 200, path);
    assert.equal((await host.write("/demo/share", none)).status, 404);
    const erased = await host.write("/demo/erase", none);
    assert.deepEqual(erased.body, { erased: true });
    assert.equal(host.jar.cookie, null);
    assert.equal((await host.write("/demo/erase", none)).body["erased"], false, "and with no visitor");
  });

  test("an id with no live chat behind the cookie (expired, erased elsewhere, sharing turned off): every door answers as with no id, and a message starts again", async () => {
    const r = await rig();
    /** The doors as a page meets them once its chat is gone, its id still sent: never `chat-changed`. */
    const startsAgain = async (t: Tab, why: string): Promise<void> => {
      const old = t.chat!;
      const cookie = t.jar.cookie;
      const first = await t.write("/demo/turn");
      assert.equal(first.status, 403, why);
      assert.equal(first.body["error"], "proof", `${why}: the page's own way to start again`);
      for (const path of ["/demo/new", "/demo/keep"]) assert.equal((await t.write(path)).body["error"], "no-visitor", `${why} ${path}`);
      assert.deepEqual((await t.write("/demo/erase")).body, { erased: false }, why);
      assert.equal(t.jar.cookie, null, `${why}: a cookie that opens nothing is cleared, as before`);
      t.jar.cookie = cookie;
      assert.equal((await t.write("/demo/turn", { text: "A new start.", ...(await t.proof()) })).status, 200, why);
      assert.notEqual(t.chat, old, `${why}: a chat of its own`);
      assert.deepEqual(said(await t.load()), ["A new start."], why);
    };

    // Someone who never shares: 14 days later, the page still open.
    const alone = new Tab(r);
    await alone.start("I'm learning the cello.");
    r.clock.at += 15 * 24 * 60 * 60 * 1000;
    await r.app.demo!.sweep();
    assert.equal(r.app.accounts.peopleOfKind("demo").length, 0);
    await startsAgain(alone, "expired");

    const host = new Tab(r);
    await host.start("Odile is visiting from Lyon.");
    const guest = new Tab(r);
    await guest.join(await host.link());
    assert.equal((await host.write("/demo/erase")).body["erased"], true);
    await startsAgain(guest, "erased elsewhere");

    const second = new Tab(r);
    await second.join(await guest.link());
    r.app.accounts.setDemoSwitch({ share: false });
    await startsAgain(second, "sharing turned off");
    assert.deepEqual(said(await guest.load()), ["A new start."], "nothing of it reached the chat it had joined");
  });

  test("an id that isn't one is a no, not a missing one", async () => {
    const r = await rig();
    const t = new Tab(r);
    await t.start("I'm learning the cello.");
    for (const chat of [null, 7, true, "", [t.chat], { id: t.chat }, t.chat!.toUpperCase() + " ", t.chat!.slice(0, 31)]) await refusedUntouched(t, WRITES, { chat });
  });

  test("the demo off or at its cap: a write for another chat is refused before the refusal is noted for that chat", async () => {
    const r = await rig();
    const { stale, fresh, ownCookie } = await behindAJoin(r);
    r.app.accounts.setDemoSwitch({ capCents: 0 });
    await refusedUntouched(stale);
    assert.equal((await fresh.write("/demo/turn")).body["state"], "resting", "the right tab hears why");
    // Off, a joined cookie opens nothing: that browser hears the demo is off, as before.
    r.app.accounts.setDemoSwitch({ on: false });
    assert.equal((await fresh.write("/demo/turn")).body["state"], "off");
    // The old cookie back under the tab that shows the shared chat: the browser's own chat gets no note of it.
    fresh.jar.cookie = ownCookie;
    await refusedUntouched(fresh, ["/demo/turn", "/demo/new", "/demo/erase", "/demo/keep"]);
  });
});

describe("a late answer never undoes a join (TRY-CHAT-ID)", () => {
  /** `path` sent from one tab and held inside the server while another tab joins the host's chat; then let go. */
  async function heldThroughAJoin(r: Rig, path: "/demo/turn" | "/demo/new" | "/demo/erase"): Promise<{ late: Answer; joined: Tab; host: Tab }> {
    const host = new Tab(r);
    await host.start("Odile is visiting from Lyon.");
    const k = await host.link();
    const a = new Tab(r);
    await a.start("I'm learning the cello.");
    if (path === "/demo/erase") {
      const deps = (r.app.demo as unknown as { deps: { deleteAccount: (id: string) => Promise<unknown> } }).deps;
      const real = deps.deleteAccount;
      deps.deleteAccount = async (id) => {
        await r.gate.pass();
        return real(id);
      };
    }
    const inside = r.gate.shut();
    const out = a.write(path);
    await inside;
    const joined = new Tab(r, a.jar);
    await joined.join(k);
    const cookie = a.jar.cookie;
    r.gate.open();
    const late = await out;
    assert.equal(late.status, 200, JSON.stringify(late.body));
    assert.equal(late.setCookie, null, `${path}: the late answer sets no cookie`);
    assert.equal(a.jar.cookie, cookie);
    return { late, joined, host };
  }

  for (const path of ["/demo/turn", "/demo/new", "/demo/erase"] as const) {
    test(`${path} still out when another tab joins: no Set-Cookie, and the browser is still in the joined chat`, async () => {
      const r = await rig();
      const { late, joined, host } = await heldThroughAJoin(r, path);
      if (path !== "/demo/erase") assert.notEqual(late.body["chat"], joined.chat, "it says which chat it answers for");
      assert.equal((await joined.raw("/demo/state")).body["chat"], host.chat);
      assert.equal((await joined.write("/demo/turn", { text: "Bring the good cups." })).status, 200);
      assert.deepEqual(said(await host.load()), ["Odile is visiting from Lyon.", "Bring the good cups."], "only what was written for it");
    });
  }

  test("an ordinary message renews the cookie; a replaced one is remembered past the longest turn, then forgotten", async () => {
    const r = await rig();
    const { stale, ownCookie, fresh } = await behindAJoin(r);
    assert.match((await fresh.write("/demo/turn")).setCookie ?? "", /Max-Age=1209600/, "the joined cookie renews");
    const late = new Tab(r);
    late.chat = stale.chat;
    late.jar.cookie = ownCookie;
    assert.ok(DEMO_REPLACED_COOKIE_MS > 8 * 60_000);
    r.clock.at += DEMO_REPLACED_COOKIE_MS - 1;
    const still = await late.write("/demo/turn");
    assert.equal(still.status, 200, "the old chat itself is as it was");
    assert.equal(still.setCookie, null);
    r.clock.at += 1;
    assert.match((await late.write("/demo/turn")).setCookie ?? "", /Max-Age=1209600/);
  });

  test("no id from a cookie a join replaced and ended: refused, not a stranger's first message", async () => {
    const r = await rig();
    const { fresh } = await behindAJoin(r);
    const joinedCookie = fresh.jar.cookie!;
    const other = new Tab(r);
    await other.start("The garden gate needs paint.");
    await fresh.join(await other.link());
    assert.equal(demoRows("SELECT * FROM devices").length, 1, "the earlier join ended");
    const late = new Tab(r);
    late.jar.cookie = joinedCookie;
    await refusedUntouched(late, WRITES, await late.proof());
  });

  test("an expired chat's page starting again when its browser joins: the new chat's cookie doesn't land over the join", async () => {
    const r = await rig();
    const a = new Tab(r);
    await a.start("I'm learning the cello.");
    r.clock.at += 15 * 24 * 60 * 60 * 1000;
    await r.app.demo!.sweep();
    const host = new Tab(r);
    await host.start("Odile is visiting from Lyon.");
    const k = await host.link();
    const proof = await a.proof();
    const inside = r.gate.shut();
    const out = a.write("/demo/turn", { text: "The cello again.", ...proof });
    await inside;
    const joined = new Tab(r, a.jar);
    await joined.join(k);
    r.gate.open();
    const late = await out;
    assert.equal(late.status, 200);
    assert.equal(late.setCookie, null);
    assert.equal((await joined.write("/demo/turn", { text: "Bring the good cups." })).status, 200);
    assert.deepEqual(said(await host.load()), ["Odile is visiting from Lyon.", "Bring the good cups."]);
    await refusedUntouched(a);
  });

  test("a join whose answer never arrived: the next read of the state shows the browser still has its old cookie, and it can start again", async () => {
    const r = await rig();
    const first = new Tab(r);
    await first.start("Odile is visiting from Lyon.");
    const second = new Tab(r);
    await second.start("The garden gate needs paint.");
    const guest = new Tab(r);
    await guest.join(await first.link());
    const had = guest.jar.cookie;
    await guest.join(await second.link());
    guest.jar.cookie = had; // the answer lost: the browser never got the new cookie, and the first join has ended
    assert.equal((await guest.load())["visitor"], false);
    const again = await guest.write("/demo/turn", { text: "Hello?", ...(await guest.proof()) });
    assert.equal(again.status, 200, JSON.stringify(again.body));
    assert.ok(again.setCookie !== null, "with a cookie of its own");
    assert.deepEqual(said(await guest.load()), ["Hello?"]);
  });

  test("the demo off: an erase from a joined browser finds no chat, and leaves the cookie that opens it once the demo is on", async () => {
    const r = await rig();
    const { host, fresh } = await behindAJoin(r);
    r.app.accounts.setDemoSwitch({ on: false });
    const a = await fresh.write("/demo/erase");
    assert.deepEqual(a.body, { erased: false });
    assert.equal(a.setCookie, null);
    r.app.accounts.setDemoSwitch({ on: true });
    assert.equal((await fresh.load())["chat"], host.chat);
  });

  test("the case the server can't see: a FIRST message still out when its browser joins puts its own cookie in; the joined tab is then refused, not misheard", async () => {
    const r = await rig();
    const host = new Tab(r);
    await host.start("Odile is visiting from Lyon.");
    const k = await host.link();
    const a = new Tab(r);
    const proof = await a.proof();
    const inside = r.gate.shut();
    const out = a.write("/demo/turn", { text: "I'm learning the cello.", ...proof });
    await inside;
    const joined = new Tab(r, a.jar);
    await joined.join(k);
    r.gate.open();
    assert.ok((await out).setCookie !== null);
    await refusedUntouched(joined);
    assert.deepEqual(said(await host.load()), ["Odile is visiting from Lyon."]);
  });
});
