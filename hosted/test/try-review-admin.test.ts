/**
 * TRY-REVIEW parts 1 and 2 (2026-12-17): the demo's owner-only review page, `GET /admin/demo`, through the real doors.
 * Visitors talk to the demo as the site does (`/demo/*`, the site's Origin, a scripted model); accounts sign in by the
 * emailed link as anyone does; the page is asked for as a browser asks.
 *
 *   - Signed out, another account, no list set, a POST, a cross-site request: the same answer as an unknown path.
 *   - The admin: 200, no-store, noindex, no script or outside asset; a seeded visitor's turns, steps and kept memory,
 *     every word escaped; a look writes nothing (`last_at` the same).
 *   - Erased (Clear) or swept (14 days): gone from the page.
 *   - The flags fire on their seeded patterns, and the words go to no event, error or call line.
 *
 * Hermetic: a temp root per test, removed after; a stub spawner; every word is invented.
 */
import assert from "node:assert/strict";
import { request } from "node:http";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { openDb } from "../../src/core/store/db.js";
import { adminAllowlist, adminEnv, adminIdCommand, gibberish, pushback } from "../src/admin-demo.js";
import { createApp } from "../src/app.js";
import type { App, AppOptions } from "../src/app.js";
import { solveProof } from "../src/demo.js";
import { memoryMailer } from "../src/egress.js";
import { ScriptedModel } from "../src/model.js";
import type { ModelRequest, ModelResponse, ScriptedStep } from "../src/model.js";
import { freePort, pressLink, tempRoot } from "./helpers.js";

const SITE = "https://counterparts.ai";
const ADMIN = "owner@example.test";
const OTHER = "someone@example.test";
/** Words only the chat holds. */
const SAID = "plumsentinel";
const REPLIED = "copperlantern";
const KEPT = "marigoldquarry";
const XSS = `<script>alert("${SAID}")</script>`;
const HTML = { accept: "text/html,application/xhtml+xml" };

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("try-review-admin");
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
  origin: string;
  model: ScriptedModel;
  mail: ReturnType<typeof memoryMailer>;
  clock: { at: number };
  logged: string[];
}

async function rig(app: Partial<AppOptions> = {}): Promise<Rig> {
  const port = await freePort();
  const origin = `http://127.0.0.1:${String(port)}`;
  const mail = memoryMailer();
  const model = new ScriptedModel();
  const clock = { at: Date.UTC(2026, 11, 17, 12) };
  const logged: string[] = [];
  const a = createApp({
    dataRoot: join(tmp.root, "data"),
    publicOrigin: origin,
    mailer: mail,
    embedder: null,
    spawner: () => ({ pid: 4242 }),
    now: () => clock.at,
    // Loose address caps: every visitor here comes from one address.
    demo: { model, minSolveMs: 0, safetyModel: null, caps: { newVisitorsPerIp: 1000, messagesPerIp: 10_000 } },
    onEvent: (name, store, detail) => logged.push(`${name} ${store} ${JSON.stringify(detail ?? "")}`),
    onError: (where, store, err) => logged.push(`${where} ${String(store)} ${err instanceof Error ? `${err.name} ${err.message} ${err.stack ?? ""}` : String(err)}`),
    onCall: (r) => logged.push(JSON.stringify(r)),
    ...app,
  });
  closers.push(() => a.close());
  await a.start();
  await new Promise<void>((r) => a.server.listen(port, "127.0.0.1", () => r()));
  closers.push(
    () =>
      new Promise<void>((r) => {
        a.server.close(() => r());
        a.server.closeAllConnections?.();
      }),
  );
  return { app: a, origin, model, mail, clock, logged };
}

/** One browser: the site's page talking to `/demo/*`, and the app's own pages, one cookie jar. */
class Browser {
  readonly jar = new Map<string, string>();
  private readonly base: string;
  constructor(base: string) {
    this.base = base;
  }
  async go(target: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    if (this.jar.size > 0) headers.set("cookie", [...this.jar].map(([k, v]) => `${k}=${v}`).join("; "));
    const res = await fetch(new URL(target, this.base), { ...init, headers, redirect: "manual", signal: AbortSignal.timeout(20_000) });
    for (const raw of res.headers.getSetCookie()) {
      const parts = raw.split(";").map((p) => p.trim());
      const i = parts[0]!.indexOf("=");
      const k = parts[0]!.slice(0, i);
      const v = parts[0]!.slice(i + 1);
      if (v === "" || parts.some((p) => /^max-age=0$/i.test(p))) this.jar.delete(k);
      else this.jar.set(k, v);
    }
    return res;
  }
  async demo(path: string, body?: Record<string, unknown>): Promise<{ status: number; body: Record<string, unknown> }> {
    const res = await this.go(path, body === undefined ? { headers: { origin: SITE } } : { method: "POST", headers: { origin: SITE, "content-type": "application/json" }, body: JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: text.length === 0 ? {} : (JSON.parse(text) as Record<string, unknown>) };
  }
  async say(text: string, source?: string): Promise<{ status: number; body: Record<string, unknown> }> {
    if (this.jar.has("cp_demo")) return this.demo("/demo/turn", { text });
    const c = await this.demo("/demo/challenge");
    const token = c.body["token"] as string;
    return this.demo("/demo/turn", { text, proof: { token, nonce: solveProof(token, c.body["bits"] as number) }, ...(source === undefined ? {} : { source }) });
  }
  /** A page as a browser asks for it: status, headers, and the body with its per-response nonce taken out. */
  async look(target: string, headers: Record<string, string> = HTML, method = "GET"): Promise<{ status: number; headers: Headers; body: string }> {
    const res = await this.go(target, { method, headers });
    return { status: res.status, headers: res.headers, body: (await res.text()).replace(/nonce="[^"]*"/g, 'nonce=""').replace(/nonce-[A-Za-z0-9+/=]+/g, "nonce-") };
  }
}

/**
 * A GET with exactly these headers, over plain `node:http`: `fetch` sets its own `Sec-Fetch-*` under Node (undici), so
 * a browser's navigation headers are sent this way.
 */
function rawStatus(b: Browser, base: string, path: string, headers: Record<string, string>): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = request(new URL(path, base), { method: "GET", headers: { ...headers, cookie: [...b.jar].map(([k, v]) => `${k}=${v}`).join("; ") } }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on("error", reject);
    req.end();
  });
}

async function signIn(r: Rig, email: string): Promise<Browser> {
  const b = new Browser(r.origin);
  const { code } = r.app.accounts.createInvite();
  const form = await (await b.go("/login?next=%2Faccount")).text();
  const csrf = /name="csrf" value="([^"]+)"/.exec(form)![1]!;
  await b.go("/login", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ csrf, email, invite: code, tz: "America/Denver", next: "/account" }).toString() });
  const res = await pressLink(b, /https?:\/\/\S+/.exec(r.mail.sent.at(-1)!.text)![0]);
  assert.equal(res.status, 303);
  assert.notEqual(r.app.accounts.sessionPerson(b.jar.get("cp_session") ?? null), null);
  return b;
}

const say = (text: string): ScriptedStep => () => ({ text });
const tool = (name: string, input: Record<string, unknown>): ScriptedStep => () => ({ tool: { name, input } });

/** The demo file's visitors, read as the test's own look (never through the page). */
function lastAts(r: Rig): number[] {
  const db = openDb(join(tmp.root, "data", "demo", "demo.sqlite"));
  try {
    return db.all<{ last_at: number }>("SELECT last_at FROM visitors ORDER BY person_id").map((x) => x.last_at);
  } finally {
    db.close();
  }
}

/** The list page's links to visitors. */
const visitorLinks = (html: string): string[] => [...html.matchAll(/href="(\/admin\/demo\?v=[^"]+)"/g)].map((m) => m[1]!.replace(/&amp;/g, "&"));

describe("TRY-REVIEW: /admin/demo", () => {
  test("anyone but the named account gets the unknown path's answer; no list set, nobody; the admin gets the page", async () => {
    // No list set: even the owner's account gets the 404.
    const off = await rig();
    const ownerOff = await signIn(off, ADMIN);
    const unknownOff = await ownerOff.look("/admin/nothing-here");
    assert.equal(unknownOff.status, 404);
    const pageOff = await ownerOff.look("/admin/demo");
    assert.equal(pageOff.status, 404);
    assert.equal(pageOff.body, unknownOff.body);

    const r = await rig({ adminAccounts: [ADMIN] });
    const visitor = new Browser(r.origin);
    r.model.push(tool("remember", { text: `They love ${KEPT} ${XSS}`, about: "owner" }), say(`${REPLIED}, noted.`));
    assert.equal((await visitor.say(`I love ${KEPT}, ${SAID} ${XSS}`, "bsky")).status, 200);

    const owner = await signIn(r, ADMIN);
    const other = await signIn(r, OTHER);
    const nobody = new Browser(r.origin);
    for (const accept of [HTML, {}]) {
      for (const who of [nobody, other]) {
        const unknown = await who.look("/admin/nothing-here", accept);
        const got = await who.look("/admin/demo", accept);
        assert.equal(got.status, unknown.status, "same status as an unknown path");
        assert.equal(got.status, 404);
        assert.equal(got.body, unknown.body, "same body as an unknown path");
        assert.equal(got.headers.get("content-type"), unknown.headers.get("content-type"));
        assert.equal(got.body.includes(SAID), false);
      }
    }
    // A path under it, a POST, and a cross-site request: the unknown path's answer, even for the admin.
    const unknownPost = await owner.look("/admin/nothing-here", HTML, "POST");
    const post = await owner.look("/admin/demo", HTML, "POST");
    assert.equal(post.status, unknownPost.status);
    assert.equal(post.body, unknownPost.body);
    assert.equal((await owner.look("/admin/demo/x")).status, 404);
    assert.equal(await rawStatus(owner, r.origin, "/admin/demo", { ...HTML, "sec-fetch-site": "cross-site", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty" }), 404);
    assert.equal(await rawStatus(owner, r.origin, "/admin/demo", { ...HTML, "sec-fetch-site": "cross-site", "sec-fetch-mode": "no-cors", "sec-fetch-dest": "image" }), 404);
    assert.equal(await rawStatus(owner, r.origin, "/admin/demo", { ...HTML, "sec-fetch-site": "cross-site", "sec-fetch-mode": "navigate", "sec-fetch-dest": "iframe" }), 404);
    assert.equal(await rawStatus(owner, r.origin, "/admin/demo", { ...HTML, "sec-fetch-site": "same-site", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty" }), 404);
    // A link clicked elsewhere (a note, a mail): a top-level navigation opens it; typed, too.
    assert.equal(await rawStatus(owner, r.origin, "/admin/demo", { ...HTML, "sec-fetch-site": "cross-site", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" }), 200);
    assert.equal(await rawStatus(owner, r.origin, "/admin/demo", { ...HTML, "sec-fetch-site": "none", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" }), 200);
    assert.equal((await owner.look("/admin/demo", { ...HTML, origin: SITE })).status, 404);

    // The admin: the list, then the visitor.
    const before = lastAts(r);
    const list = await owner.look("/admin/demo", { ...HTML, "sec-fetch-site": "none" });
    assert.equal(list.status, 200);
    assert.equal(list.headers.get("cache-control"), "no-store");
    assert.match(list.headers.get("x-robots-tag") ?? "", /noindex/);
    assert.match(list.headers.get("content-security-policy") ?? "", /default-src 'none'/);
    // No script, no outside asset; the list shows no words.
    assert.equal(/<script|<img|<link|<iframe|src=/i.test(list.body.replace(/<link rel="(?:icon|apple-touch-icon)"[^>]*>\n?/g, "")), false); // the icon links (card 221) are checked in favicon.test.ts
    assert.equal(list.body.includes(SAID), false);
    const links = visitorLinks(list.body);
    assert.equal(links.length, 1);
    // The source label (part 3's), and its filter.
    assert.match(list.body, /<td>bsky<\/td>/);
    assert.equal(visitorLinks((await owner.look("/admin/demo?source=bsky")).body).length, 1);
    assert.equal(visitorLinks((await owner.look("/admin/demo?source=reddit")).body).length, 0);
    const one = await owner.look(links[0]!, { ...HTML, "sec-fetch-site": "same-origin" });
    assert.equal(one.status, 200);
    assert.equal(one.headers.get("cache-control"), "no-store");
    assert.match(one.headers.get("x-robots-tag") ?? "", /noindex/);
    // The turn: their words, the memory step, the reply, what it kept; every word escaped.
    assert.ok(one.body.includes(SAID), "the visitor's message");
    assert.ok(one.body.includes(`${REPLIED}, noted.`), "the reply");
    assert.match(one.body, /<b>remember<\/b> \(ok\): They love marigoldquarry/, "the step");
    assert.match(one.body, /What it kept[\s\S]*marigoldquarry/, "the kept memory");
    assert.equal(one.body.includes("<script>"), false, "no raw script tag");
    assert.ok(one.body.includes("&lt;script&gt;alert(&quot;plumsentinel&quot;)&lt;/script&gt;"), "escaped");
    assert.equal(/<script|<img|<link|<iframe|src=/i.test(one.body.replace(/<link rel="(?:icon|apple-touch-icon)"[^>]*>\n?/g, "")), false); // the icon links (card 221) are checked in favicon.test.ts
    // Another account can't open a visitor's link either.
    const otherOne = await other.look(links[0]!);
    assert.equal(otherOne.status, 404);
    assert.equal(otherOne.body.includes(SAID), false);
    // A look wrote nothing: the erase clock is where it was.
    assert.deepEqual(lastAts(r), before);
    // Nothing of the chat went to an event, error or call line.
    for (const line of r.logged) for (const w of [SAID, REPLIED, KEPT]) assert.equal(line.includes(w), false, `a log line carries chat words: ${line.slice(0, 80)}`);
  });

  test("an erased visitor (Clear) and a swept one (14 days) are gone from the page", async () => {
    const r = await rig({ adminAccounts: [ADMIN] });
    const owner = await signIn(r, ADMIN);
    const a = new Browser(r.origin);
    const b = new Browser(r.origin);
    assert.equal((await a.say(`first ${SAID}`)).status, 200);
    r.clock.at += 60_000;
    assert.equal((await b.say(`second ${REPLIED}`)).status, 200);
    let list = await owner.look("/admin/demo");
    const links = visitorLinks(list.body);
    assert.equal(links.length, 2);
    const aLink = links[1]!; // newest first: b, then a
    assert.ok((await owner.look(aLink)).body.includes(SAID));

    // Clear: gone from the list, and its link says so without a word of it.
    assert.equal((await a.demo("/demo/erase", {})).status, 200);
    list = await owner.look("/admin/demo");
    assert.equal(visitorLinks(list.body).length, 1);
    const gone = await owner.look(aLink);
    assert.equal(gone.status, 404);
    assert.equal(gone.body.includes(SAID), false);

    // The sweep, 14 days after b's last message.
    r.clock.at += 14 * 24 * 60 * 60 * 1000 + 1;
    // Past 14 days the page shows nothing even before the sweep runs.
    assert.equal(visitorLinks((await owner.look("/admin/demo")).body).length, 0);
    assert.equal(await r.app.demo!.sweep(), 1);
    list = await owner.look("/admin/demo");
    assert.equal(visitorLinks(list.body).length, 0);
    assert.equal(list.body.includes(REPLIED), false);
  });

  test("the flags fire on their seeded patterns", async () => {
    const r = await rig({ adminAccounts: [ADMIN] });
    const owner = await signIn(r, ADMIN);
    const flagsOf = async (b: Browser): Promise<string> => {
      const list = await owner.look("/admin/demo");
      // The newest visitor is the first row.
      const link = visitorLinks(list.body)[0]!;
      const page = await owner.look(link);
      void b;
      return page.body;
    };
    const chip = (html: string, label: string): boolean => new RegExp(`<span class="ad-flag[^"]*"[^>]*>${label}`).test(html);

    // 1. Pushback right after a memory step, a settle that didn't land, a delete turned back, a refusal.
    const p = new Browser(r.origin);
    r.model.push(tool("remember", { text: `They keep bees named ${KEPT}`, about: "owner" }), say("Bees, lovely."));
    await p.say(`I keep bees called ${KEPT}.`);
    r.clock.at += 60_000;
    r.model.push(tool("remember", { settle: { holds: "mem_0000000000000000000000", over: "mem_1111111111111111111111", how: "corrected", why: "wrong" } }), say("Fixed."));
    await p.say("No, that's wrong, they're wasps.");
    r.clock.at += 60_000;
    r.model.push(tool("delete_memory", { id: "mem_2222222222222222222222" }), say("Forgotten."));
    await p.say("Please forget the wasps entirely.");
    r.clock.at += 60_000;
    r.model.push(() => ({ text: "", stopReason: "refusal" }));
    await p.say("Something it refuses.");
    // A turn the switch turned away writes no line: its code shows (turn_status).
    r.app.accounts.setDemoSwitch({ on: false });
    r.clock.at += 60_000;
    assert.equal((await p.say("Are you there?")).status, 503);
    r.app.accounts.setDemoSwitch({ on: true });
    const ph = await flagsOf(p);
    assert.match(ph, /a turn with no reply line[^<]*off/);
    assert.equal(ph.includes("Are you there?"), false, "a turned-away message is never kept");
    assert.ok(chip(ph, "pushback"), "pushback");
    assert.ok(chip(ph, "settle didn"), "settle didn't land");
    assert.ok(chip(ph, "delete turned back"), "delete turned back");
    assert.ok(chip(ph, "refusal"), "refusal");
    assert.equal(chip(ph, "bot or spam"), false, "a real chat is not a bot");

    // 2. Gibberish: one mashed message is not enough; two are.
    r.clock.at += 60_000;
    const g = new Browser(r.origin);
    await g.say("xkcdqwrtz bnmvcxzlk pqwrtsdfg");
    assert.equal(chip(await flagsOf(g), "bot or spam"), false, "one mashed message is no bot");
    r.clock.at += 60_000;
    await g.say("asdfghjkl asdf");
    const gh = await flagsOf(g);
    assert.ok(chip(gh, "bot or spam"), "gibberish is a bot flag");
    assert.match(gh, /2 of 2 messages look like gibberish/);

    // Emoji, a date and a time, code, a German compound: no gibberish.
    r.clock.at += 60_000;
    const e = new Browser(r.origin);
    for (const text of ["😂😂😂😂😂😂😂😂", "Donaudampfschifffahrtsgesellschaftskapitän!", "2026-12-17 14:30", "const x = foo(bar[0]) => { return y; }"]) {
      r.clock.at += 60_000;
      await e.say(text);
    }
    assert.equal(chip(await flagsOf(e), "bot or spam"), false, "emoji, a compound, a date, code: no bot");

    // Three visitors tapping the same starter chip: no bot.
    for (let i = 0; i < 3; i += 1) {
      r.clock.at += 60_000;
      await new Browser(r.origin).say("I’m trying to get back into running.");
    }
    const starter = await flagsOf(new Browser(r.origin));
    assert.equal(/same first message/.test(starter), false, "a starter chip is nobody's opener");
    // Pushback words that are thanks, not pushback, after a memory step.
    const thanks = new Browser(r.origin);
    r.model.push(tool("remember", { text: "They are training for a 10k in the spring", about: "owner" }), say("Good luck!"), say("Sure."));
    r.clock.at += 60_000;
    await thanks.say("I'm training for a 10k in the spring.");
    r.clock.at += 60_000;
    await thanks.say("No worries, thanks for keeping that.");
    assert.equal(chip(await flagsOf(thanks), "pushback"), false, "no worries is not pushback");

    // 3. The same opener from three visitors; one message then 30 minutes quiet.
    for (let i = 0; i < 3; i += 1) {
      r.clock.at += 60_000;
      await new Browser(r.origin).say("Tell me what you can remember about me.");
    }
    r.clock.at += 31 * 60_000;
    const sh = await flagsOf(new Browser(r.origin));
    assert.match(sh, /same first message as 2 other visitors/);
    // A bounce is a mild chip, apart from the bot flag.
    assert.match(sh, /<span class="ad-flag ad-mild"[^>]*>one message, then gone/);

    // 4. Typing faster than a person: two long messages with no time between replies (the clock stands still).
    const f = new Browser(r.origin);
    await f.say("This is a fairly long first message from a script.");
    await f.say("And here is a second long message, sent at once.");
    await f.say("And a third long one, again with no pause at all.");
    const fh = await flagsOf(f);
    assert.match(fh, /2 messages typed faster than 25 characters a second/);

    assert.equal(chip(fh, "slow turn"), false);
    assert.equal(chip(fh, "crisis check"), false);

    // 5. A slow turn and the crisis check's verdict, as a turn's codes carry them (written here into the codes the
    //    counts branch keeps: a real turn can't be made slow with a scripted model, and the check is off in tests).
    const db = openDb(join(tmp.root, "data", "demo", "demo.sqlite"));
    try {
      const newest = db.get<{ person_id: string }>("SELECT person_id FROM visitors ORDER BY created_at DESC LIMIT 1")!;
      db.run("UPDATE lines SET ms = 12000, verdict = 'risk' WHERE person_id = ? AND role = 'assistant' AND n = 4", newest.person_id);
    } finally {
      db.close();
    }
    const fh2 = await flagsOf(f);
    assert.ok(chip(fh2, "slow turn"), "slow");
    assert.ok(chip(fh2, "crisis check"), "risk");

    // The list's flag filter: the pushback visitor only.
    const filtered = await owner.look("/admin/demo?flag=pushback");
    assert.equal(visitorLinks(filtered.body).length, 1);
    // Nothing of any of it in a log line.
    for (const line of r.logged) for (const w of [KEPT, "wasps", "xkcdqwrtz"]) assert.equal(line.includes(w), false);
  });

  test("a long chat, a return, a turn that failed part-way, and early lines aged out", async () => {
    const r = await rig({ adminAccounts: [ADMIN] });
    const owner = await signIn(r, ADMIN);
    const day = 24 * 60 * 60 * 1000;
    // The whole 14 days (the list's default is the last 3).
    const all = (): string => `/admin/demo?from=${new Date(r.clock.at - 14 * day).toISOString().slice(0, 10)}`;
    const page = async (): Promise<string> => (await owner.look(visitorLinks((await owner.look(all())).body)[0]!)).body;
    const chip = (html: string, label: string): boolean => new RegExp(`<span class="ad-flag[^"]*"[^>]*>${label}`).test(html);

    // A visitor keeps something on day 0 (two messages), comes back on day 10 and keeps more; a look on day 15, when
    // day 0's lines and steps are past 14 days and day 10's are not.
    const a = new Browser(r.origin);
    // (Every reply scripted: a turn on the fallback reply would leave the next pushed step out of line.)
    r.model.push(tool("remember", { text: `They keep an early garden called ${KEPT}`, about: "owner" }), say("Kept."), say("Noted."));
    await a.say("My first message, about early things.");
    r.clock.at += 60_000;
    await a.say("A second one on the first day.");
    r.clock.at += 10 * day;
    r.model.push(tool("remember", { text: "They came back to say the garden now has a pond", about: "owner" }), say("Kept that too."));
    await a.say("Back again with a later thing.");
    let html = await page();
    assert.ok(chip(html, "came back"), "came back");
    r.clock.at += 5 * day;
    // Five days quiet: not on the default list (the last 3 days), there over all 14.
    assert.equal(visitorLinks((await owner.look("/admin/demo")).body).length, 0, "the default window is 3 days");
    html = await page();
    assert.equal(html.includes("My first message"), false, "day 0's words are past 14 days");
    assert.ok(html.includes("Back again with a later thing."));
    assert.match(html, /<p class="ad-said">Back again with a later thing.<\/p>\s*<ul class="ad-steps"><li><b>remember<\/b> \(ok\): They came back to say the garden now has a pond/, "day 10's step under its message");
    assert.equal(chip(html, "error or timeout"), false, "no false error from aged-out lines");
    assert.equal(html.includes("no reply line"), false);
    assert.equal(/one message, then gone/.test(html), false, "three messages in its life, not one");

    // A turn that fails after a call: its code flags it, and the step it logged shows beside it.
    const e = new Browser(r.origin);
    r.model.push(say("Hi."));
    await e.say("Hello there, first.");
    r.clock.at += 60_000;
    r.model.push(tool("remember", { text: "They told it something kept before the failure", about: "owner" }), () => {
      throw new Error("model down");
    }, say("Back."));
    assert.equal((await e.say("This one fails part-way.")).status, 500);
    r.clock.at += 60_000;
    await e.say("And this one works again.");
    html = await page();
    assert.ok(chip(html, "error or timeout"), "error");
    assert.match(html, /no reply line \(the turn failed part-way\)/);
    assert.match(html, /no reply line \(the turn failed part-way\)<\/div>\s*<ul class="ad-steps"><li><b>remember<\/b> \(ok\): They told it something kept before the failure/);
    assert.ok(html.includes("And this one works again."));

    // A long chat: ten messages.
    const l = new Browser(r.origin);
    for (let i = 0; i < 10; i += 1) {
      r.clock.at += 60_000;
      assert.equal((await l.say(`Message number ${String(i)} in a long chat.`)).status, 200);
    }
    assert.ok(chip(await page(), "long chat"), "long chat");
  });

  test("CRISIS-DOWN: a failed check shows as check: failed and its own flag, never under the crisis check (risk) flag", async () => {
    const model = new ScriptedModel();
    let fail = false;
    const both = {
      name: "check-aware",
      async create(req: ModelRequest): Promise<ModelResponse> {
        if (!(req.maxTokens === 16 && req.tools.length === 0)) return model.create(req);
        if (fail) throw new Error("check down");
        return { content: [{ type: "text", text: "NO", citations: null }] as never, stopReason: "end_turn", usage: { input: 50, output: 2, cacheRead: 0, cacheWrite: 0, calls: 1 } };
      },
    };
    const r = await rig({ adminAccounts: [ADMIN], demo: { model: both as unknown as ScriptedModel, minSolveMs: 0, safetyModel: "claude-haiku-5-5", caps: { newVisitorsPerIp: 1000, messagesPerIp: 10_000 } } });
    const owner = await signIn(r, ADMIN);
    const v = new Browser(r.origin);
    assert.equal((await v.say("Hello there.")).status, 200);
    fail = true;
    assert.equal((await v.say("And again.")).status, 200);
    const page = (await owner.look(visitorLinks((await owner.look("/admin/demo")).body)[0]!)).body;
    assert.match(page, /check: failed/);
    assert.match(page, /<span class="ad-flag[^"]*"[^>]*>crisis check failed/);
    assert.equal(/<span class="ad-flag[^"]*"[^>]*>crisis check(?: ×\d+)?<\/span>/.test(page), false, "not under the risk flag");
    // The list's filter for it.
    assert.equal(visitorLinks((await owner.look("/admin/demo?flag=check-failed")).body).length, 1);
    assert.equal(visitorLinks((await owner.look("/admin/demo?flag=risk")).body).length, 0);
  });

  test("a malformed row never takes a page down; admin-id prints one account's id and nothing else", async () => {
    const r = await rig({ adminAccounts: [ADMIN] });
    const owner = await signIn(r, ADMIN);
    const v = new Browser(r.origin);
    r.model.push(tool("remember", { text: "They grow tomatoes on a balcony in the city", about: "owner" }), say("Tomatoes!"));
    await v.say("I grow tomatoes on my balcony.");
    const db = openDb(join(tmp.root, "data", "demo", "demo.sqlite"));
    try {
      const pid = db.get<{ person_id: string }>("SELECT person_id FROM visitors LIMIT 1")!.person_id;
      // A step missing its summary, one that isn't an object, an outcome that isn't JSON, marks of the wrong shapes.
      db.run("INSERT INTO step_log (person_id, conversation, turn, n, step, outcome, shows, at) VALUES (?, 1, 1, 5, ?, ?, NULL, ?)", pid, JSON.stringify({ tool: "recall", ok: true }), "{not json", r.clock.at);
      db.run("INSERT INTO step_log (person_id, conversation, turn, n, step, outcome, shows, at) VALUES (?, 1, 1, 6, ?, ?, NULL, ?)", pid, "5", "null", r.clock.at);
      db.run("INSERT INTO step_log (person_id, conversation, turn, n, step, outcome, shows, at) VALUES (?, 1, 1, 7, ?, ?, NULL, ?)", pid, JSON.stringify({ tool: 42, ok: "yes", summary: { x: 1 }, settled: 3 }), JSON.stringify({ settle: "no", updates: [1] }), r.clock.at);
      db.run("UPDATE kept_marks SET marks = ? WHERE person_id = ?", JSON.stringify({ feelings: "not a list", changed: { was: 7 }, salience: "high" }), pid);
      db.run("INSERT INTO kept (person_id, memory_id, text, at) VALUES (?, 'mem_x', 'a kept line with odd marks', ?)", pid, r.clock.at);
      db.run("INSERT INTO kept_marks (person_id, memory_id, marks) VALUES (?, 'mem_x', '[1,2')", pid);
    } finally {
      db.close();
    }
    const list = await owner.look("/admin/demo");
    assert.equal(list.status, 200);
    const one = await owner.look(visitorLinks(list.body)[0]!);
    assert.equal(one.status, 200);
    assert.ok(one.body.includes("I grow tomatoes on my balcony."));
    assert.match(one.body, /<b>recall<\/b> \(ok\): <\/li>/, "a step with no summary drawn with an empty one");
    assert.ok(one.body.includes("a kept line with odd marks"));
    assert.ok(one.body.includes("They grow tomatoes on a balcony in the city"));

    // admin-id: read-only, the one account's id; an unknown address, fixed words.
    const control = join(tmp.root, "data", "control", "accounts.sqlite");
    const id = r.app.accounts.sessionPerson(owner.jar.get("cp_session") ?? null)!;
    assert.deepEqual(adminIdCommand(control, "Owner@Example.test"), { text: id });
    const none = adminIdCommand(control, "nobody@example.test");
    assert.ok("refusal" in none && !none.refusal.includes("nobody"), "never echoes the address");
    assert.ok("refusal" in adminIdCommand(control, "not an email"));
    // Its id in the list opens the page as the email did.
    assert.equal(adminEnv({ HOSTED_ADMIN_ACCOUNTS: id }).adminAccounts?.[0], id);
  });

  test("the list names accounts fail-closed, and the gibberish rule spares ordinary words", () => {
    assert.deepEqual(adminEnv({}), { warnings: [] });
    assert.deepEqual(adminEnv({ HOSTED_ADMIN_ACCOUNTS: " " }), { warnings: [] });
    const bad = adminEnv({ HOSTED_ADMIN_ACCOUNTS: "not-an-account" });
    assert.equal(bad.adminAccounts, undefined);
    assert.equal(bad.warnings.some((w) => w.includes("not-an-account")), false, "a warning never echoes a value");
    const ok = adminEnv({ HOSTED_ADMIN_ACCOUNTS: "Owner@Example.test, 0123456789abcdef0123456789abcdef" });
    assert.equal(ok.adminAccounts?.length, 2);
    const emailOf = (id: string): string | null => (id === "p1" ? "owner@example.test" : "x@example.test");
    assert.equal(adminAllowlist(undefined, emailOf)("p1"), false);
    assert.equal(adminAllowlist([], emailOf)("p1"), false);
    assert.equal(adminAllowlist(["junk"], emailOf)("p1"), false);
    assert.equal(adminAllowlist(ok.adminAccounts, emailOf)("p1"), true);
    assert.equal(adminAllowlist(ok.adminAccounts, emailOf)("p2"), false);
    assert.equal(adminAllowlist(ok.adminAccounts, emailOf)("0123456789abcdef0123456789abcdef"), true);
    for (const fine of [
      "Hi there, how are you?",
      "I'm rhythm-obsessed, honestly",
      "こんにちは、元気ですか",
      "Let's try strengths",
      "hahahaha nooooo",
      // emoji only, emoji heavy (with skin tones and joiners)
      "😂😂😂😂😂😂😂😂",
      "ok 🎉🎉🎉🎉🎉🎉 👍🏽👍🏽 👨‍👩‍👧",
      // German compounds
      "Donaudampfschifffahrtsgesellschaftskapitän",
      "Angstschweiß und Rindfleischetikettierungsüberwachungsaufgabenübertragungsgesetz",
      // dates and times
      "2026-12-17 14:30",
      "12/17/2026 at 3:45pm, then 18:00",
      // code-ish
      "const x = foo(bar[0]) => { return y; }",
      "if (a && b) { x[i] = y * 2; }",
      "git commit -m 'fix' && npm run build",
      // acronyms
      "NASA HTTPS CSRF SQL",
    ])
      assert.equal(gibberish(fine), false, fine);
    for (const mash of ["asdfghjkl sdfg", "zzzzzzzzzz", "$$%%^^&&@@##~~", "qwrtzp", "lkjhgfd", "xkcdqwrtz bnmvcxzlk"]) assert.equal(gibberish(mash), true, mash);
    for (const thanks of ["no worries", "No problem!", "no thanks", "No, thanks", "no thank you", "No problems at all"]) assert.equal(pushback(thanks), false, thanks);
    for (const no of ["No, it was Tuesday", "no that's not it", "That's wrong", "you forgot my sister", "I didn't say that"]) assert.equal(pushback(no), true, no);
  });
});
