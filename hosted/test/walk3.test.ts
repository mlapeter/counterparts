/**
 * WALK3 (the 12-03 stranger's walk, ROADMAP's brief), through the real doors (createApp on a socket, cookie jars,
 * mail in memory, a temp root per test):
 *   1. "Check your email" names the address and has Send again (the same POST /login, so its
 *      limits apply; plainly said when they do) and Wrong address?;
 *   2. home: /account until an AI is connected, the dashboard after; each page's way to the other; the not-connected
 *      dashboard's first call answers "no store yet" without a failure;
 *   3. a person's 404 is a page in the app's look; /mcp, /.well-known and API clients keep the plain line;
 *   4. the setup wizard keeps its step for a reload (here, the served script; a reload was checked by hand in
 *      chromium on the saved page, see the PR);
 *   5. "Counterparts" at the top links to the site;
 *   6. the connector address is one unbroken line.
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { DOOR_WORDS } from "../src/server.js";
import { tempRoot } from "./helpers.js";
import { Browser, connect, csrfOf, firstCall, rig, signInByLink } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

const CLAUDE_AI_ID = "https://claude.ai/oauth/mcp-oauth-client-metadata";
const CLAUDE_AI_DOC = { client_id: CLAUDE_AI_ID, client_name: "Claude", redirect_uris: ["https://claude.ai/api/mcp/auth_callback"], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] };
const HTML = { accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8" };
const WORDMARK = '<a class="cp-mark" href="https://counterparts.ai">Counterparts</a>';

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("walk3");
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
  r.cimd.set(CLAUDE_AI_ID, CLAUDE_AI_DOC);
  return r;
}

/** The hidden fields of the Send again form, as served, or null when the page has none. */
function againFields(html: string): Record<string, string> | null {
  const at = html.indexOf('<form method="post" action="/login" class="cp-again">');
  if (at < 0) return null;
  const body = html.slice(at, html.indexOf("</form>", at));
  const out: Record<string, string> = {};
  for (const m of body.matchAll(/<input type="hidden" name="([^"]+)"(?: id="[^"]+")? value="([^"]*)">/g)) out[m[1]!] = m[2]!.replace(/&amp;/g, "&");
  return out;
}

const personOf = (r: Rig, b: Browser): string | null => r.app.accounts.sessionPerson(b.jar.get("cp_session|/")?.v ?? null);

describe("WALK3 1: Check your email", () => {
  test("names the address, no next-step line (WARM2's one line a page), and Send again sends a second email, keeping where they came from", async () => {
    const r = await open();
    const me = new Browser(r.origin);
    const form = await (await me.go("/login?next=%2Faccount&r=reddit&land=%2Fget-started%2F")).text();
    const sent = await (await me.form("/login", { csrf: csrfOf(form), email: "  Typo@Example.com ", tz: "America/Denver", next: "/account", r: "reddit", land: "/get-started/" })).text();
    assert.equal(r.mail.sent.length, 1);
    // The lead, the code box, the next step, Send again and Wrong address, in that order.
    const at = (s: string): number => {
      const i = sent.indexOf(s);
      assert.ok(i >= 0, `the page has ${s}`);
      return i;
    };
    const order = [
      at("<h1>Check your email</h1>"),
      at("<p>Click the link in the email we sent to <strong>typo@example.com</strong>, or type its 6-digit code here.</p>"),
      at('<form method="post" action="/login/code">'),
      at('<form method="post" action="/login" class="cp-again">'),
      at('<button type="submit">Send again</button>'),
      // Back to the form with where they came from, so a mistyped sign-up keeps its source.
      at('<a href="/login?next=%2Faccount&amp;r=reddit&amp;land=%2Fget-started%2F">Wrong address?</a>'),
      at("<summary>Details</summary>"),
    ];
    assert.deepEqual([...order].sort((x, y) => x - y), order);
    assert.ok(!sent.includes("Next: connect"), "the product lead, 12-03: Mike's one line a page wins");
    // The time zone is filled by a script under the page's nonce; no inline handler anywhere.
    assert.match(sent, /<script nonce="[^"]+">try\{document\.getElementById\("tz-again"\)/);
    assert.doesNotMatch(sent, /\son[a-z]+=/i);

    const fields = againFields(sent)!;
    assert.equal(fields["email"], "typo@example.com");
    assert.equal(fields["next"], "/account");
    assert.equal(fields["again"], "1");
    assert.equal(fields["r"], "reddit");
    assert.equal(fields["land"], "/get-started/");
    const again = await me.form("/login", { ...fields, tz: "America/Denver" });
    assert.equal(again.status, 200);
    const againHtml = await again.text();
    assert.equal(r.mail.sent.length, 2, "a second email");
    assert.match(againHtml, /<p>We sent a new email to <strong>typo@example\.com<\/strong>\. Use the newest one: click its link, or type its code here\.<\/p>/);
    // The second email's link signs up with the first ask's where-from and time zone.
    const link = /https?:\/\/\S+/.exec(r.mail.sent.at(-1)!.text)![0];
    const opened = await (await me.go(link)).text();
    const press = /<form method="post" action="\/login\/link">([\s\S]*?)<\/form>/.exec(opened)![1]!;
    const pressFields = Object.fromEntries([...press.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map((m) => [m[1]!, m[2]!.replace(/&amp;/g, "&")]));
    assert.equal((await me.form("/login/link", pressFields)).status, 303);
    const person = personOf(r, me)!;
    assert.equal(r.app.accounts.attributionOf(person).source, "reddit");
    assert.equal(r.app.accounts.person(person)!.timeZone, "America/Denver");
  });

  test("Send again past the address's hourly limit: said plainly on the same page, the code box kept, no Send again", async () => {
    const r = await open();
    const me = new Browser(r.origin);
    const form = await (await me.go("/login")).text();
    let html = await (await me.form("/login", { csrf: csrfOf(form), email: "many@example.com", tz: "UTC", next: "/account" })).text();
    // Five asks an hour per address (the existing limit); the sixth is refused.
    for (let i = 0; i < 4; i++) html = await (await me.form("/login", { ...againFields(html)!, tz: "UTC" })).text();
    assert.equal(r.mail.sent.length, 5);
    const refused = await me.form("/login", { ...againFields(html)!, tz: "UTC" });
    assert.equal(refused.status, 429);
    const words = await refused.text();
    assert.equal(r.mail.sent.length, 5, "nothing more sent");
    assert.match(words, /<h1>Check your email<\/h1>/);
    assert.match(words, /Too many emails were asked for in the last hour, so we didn&rsquo;t send one to <strong>many@example\.com<\/strong> just now\. Use the newest one you have, or try again in an hour\./);
    assert.match(words, /<form method="post" action="\/login\/code">/);
    assert.equal(againFields(words), null, "no Send again while refused");
    assert.match(words, /<a href="\/login\?next=%2Faccount">Wrong address\?<\/a>/);
  });

  test("a first ask past the per-IP limit isn't told to use an email it never got (review of #923)", async () => {
    const r = await open();
    const me = new Browser(r.origin);
    const form = await (await me.go("/login")).text();
    // Twenty asks an hour per IP, each to a fresh address; the 21st is refused before anything is sent.
    for (let i = 0; i < 20; i++) await me.form("/login", { csrf: csrfOf(form), email: `ip${String(i)}@example.com`, tz: "UTC", next: "/account" });
    const refused = await me.form("/login", { csrf: csrfOf(form), email: "first@example.com", tz: "UTC", next: "/account" });
    assert.equal(refused.status, 429);
    const html = await refused.text();
    assert.match(html, /so we didn&rsquo;t send one to <strong>first@example\.com<\/strong> just now\. Try again in an hour\./);
    assert.ok(!html.includes("Use the newest one"));
  });

  test("a Send again while the hourly cap is full: no code box, the first email's link instead, the same for a member and a newcomer (re-review of #923)", async () => {
    const r = await open();
    // A member, signed up earlier; the cap then fills (each ask so far counted).
    await signInByLink(r, new Browser(r.origin), "member@example.com", "", "/account");
    r.app.accounts.setEmailsPerHour(2);
    const resend = async (email: string): Promise<{ me: Browser; html: string }> => {
      const me = new Browser(r.origin);
      const form = await (await me.go("/login")).text();
      const sent = await (await me.form("/login", { csrf: csrfOf(form), email, tz: "UTC", next: "/account" })).text();
      const again = await me.form("/login", { ...againFields(sent)!, tz: "UTC" });
      assert.equal(again.status, 200);
      return { me, html: await again.text() };
    };
    const newcomer = await resend("capped@example.com");
    assert.equal(r.mail.sent.filter((m) => m.to === "capped@example.com").length, 1, "the first ask took the cap's last count; the resend was refused");
    const member = await resend("member@example.com");
    for (const { html } of [newcomer, member]) {
      assert.match(html, /<p>If a new link to <strong>[^<]+<\/strong> is on its way, use it\. Your first email&rsquo;s link still works too\.<\/p>/);
      assert.ok(!html.includes('<form method="post" action="/login/code">'), "no code box");
    }
    const words = (h: string): string => h.replace(/<strong>[^<]+<\/strong>/g, "A").replace(/nonce="[^"]+"/g, "").replace(/name="(csrf|email)" value="[^"]*"/g, "");
    assert.equal(words(newcomer.html), words(member.html), "word for word the same");
    // The newcomer's first email's link still signs them up.
    const link = /https?:\/\/\S+/.exec(r.mail.sent.find((m) => m.to === "capped@example.com")!.text)![0];
    const opened = await (await newcomer.me.go(link)).text();
    const press = /<form method="post" action="\/login\/link">([\s\S]*?)<\/form>/.exec(opened)![1]!;
    const pressFields = Object.fromEntries([...press.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map((m) => [m[1]!, m[2]!.replace(/&amp;/g, "&")]));
    assert.equal((await newcomer.me.form("/login/link", pressFields)).status, 303);
    assert.ok(personOf(r, newcomer.me) !== null);
  });

  test("no oracle: your own code after asking for someone else's address fails alike, member or newcomer (re-review of #923)", async () => {
    const probe = async (target: "member" | "newcomer"): Promise<{ status: number; body: string }> => {
      const r = await rig(join(tmp.root, target));
      closers.push(() => r.close());
      await signInByLink(r, new Browser(r.origin), "attacker@example.com", "", "/account");
      await signInByLink(r, new Browser(r.origin), "victim@example.com", "", "/account");
      r.app.accounts.setEmailsPerHour(1); // the hour's cap already full
      const me = new Browser(r.origin);
      const form = await (await me.go("/login")).text();
      await me.form("/login", { csrf: csrfOf(form), email: "attacker@example.com", tz: "UTC", next: "/account" });
      const code = /\b(\d{6})\b/.exec(r.mail.sent.at(-1)!.text)![1]!;
      const page = await (await me.form("/login", { csrf: csrfOf(form), email: target === "member" ? "victim@example.com" : "stranger@example.com", tz: "UTC", next: "/account" })).text();
      const box = /<form method="post" action="\/login\/code">([\s\S]*?)<\/form>/.exec(page)![1]!;
      const csrf = /name="csrf" value="([^"]*)"/.exec(box)![1]!;
      const res = await me.form("/login/code", { csrf, email: "attacker@example.com", next: "/account", code });
      return { status: res.status, body: (await res.text()).replace(/nonce="[^"]+"/g, "").replace(/name="csrf" value="[^"]*"/g, "") };
    };
    const member = await probe("member");
    const newcomer = await probe("newcomer");
    assert.equal(member.status, 400);
    assert.equal(newcomer.status, member.status);
    assert.equal(newcomer.body, member.body);
  });

  test("Send again carries the invite code; Wrong address? opens the invite field (review of #923)", async () => {
    const r = await open();
    const { id: inviteId, code: invite } = r.app.accounts.createInvite();
    const me = new Browser(r.origin);
    const form = await (await me.go("/login?invite=1")).text();
    const sent = await (await me.form("/login", { csrf: csrfOf(form), email: "invited@example.com", invite, tz: "UTC", next: "/account" })).text();
    const fields = againFields(sent)!;
    assert.equal(fields["invite"], invite);
    assert.match(sent, /<a href="\/login\?next=%2Faccount&amp;invite=1">Wrong address\?<\/a>/);
    await me.form("/login", { ...fields, tz: "UTC" });
    assert.equal(r.mail.sent.length, 2);
    // The second email's link signs up under the invite.
    const link = /https?:\/\/\S+/.exec(r.mail.sent.at(-1)!.text)![0];
    const opened = await (await me.go(link)).text();
    const press = /<form method="post" action="\/login\/link">([\s\S]*?)<\/form>/.exec(opened)![1]!;
    const pressFields = Object.fromEntries([...press.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map((m) => [m[1]!, m[2]!.replace(/&amp;/g, "&")]));
    assert.equal((await me.form("/login/link", pressFields)).status, 303);
    const person = personOf(r, me)!;
    assert.ok(r.app.accounts.auditOf(person).some((a) => a.action === "signup" && a.detail === inviteId));
  });

  test("a code that didn't match: one line, the same for every address and every kind of miss, and it is never written back (12-22)", async () => {
    const r = await open();
    const reviewer = r.app.accounts.createReviewer({ email: "reviewer@example.com", days: 30 });
    assert.ok(!("refusal" in reviewer));
    const { code: spent } = r.app.accounts.createInvite({ maxUses: 1 });
    await signInByLink(r, new Browser(r.origin), "member@example.com", spent, "/account");
    const { code: live } = r.app.accounts.createInvite({ maxUses: 5 });
    const allow = "/oauth/allow/abc";
    const ask = async (email: string, invite: string): Promise<string> => {
      const b = new Browser(r.origin);
      const form = await (await b.go(`/login?next=${encodeURIComponent(allow)}`)).text();
      const res = await b.form("/login", { csrf: csrfOf(form), email, invite, tz: "UTC", next: allow });
      assert.equal(res.status, 200, `${email} ${invite}`);
      return res.text();
    };
    const line = `<p>If you were given a password, it didn't match. <a href="/login?next=${encodeURIComponent(allow)}&amp;invite=1">Go back</a> and check it.</p>`;
    const same = (h: string): string => h.replace(/nonce="[^"]+"/g, "").replace(/name="(csrf|email)" value="[^"]*"/g, "").replace(/<strong>[^<@]+@[^<]+<\/strong>/g, "ADDRESS");
    // A mistyped password for a reviewer, a member and a stranger; the reviewer's real code beside another address; a
    // used-up invite; a password of their own with markup in it.
    const misses: [string, string][] = [["reviewer@example.com", "cpr_mistyped"], ["member@example.com", "cpr_mistyped"], ["stranger@example.com", "cpr_mistyped"], ["stranger@example.com", reviewer.code], ["stranger2@example.com", spent], ["stranger2@example.com", 'my"own<b>password']];
    let first: string | null = null;
    for (const [email, code] of misses) {
      const html = await ask(email, code);
      assert.equal(html.split(line).length, 2, `${email} ${code}: the line, once`);
      assert.ok(!html.includes(code) && !html.includes("own&lt;b&gt;password"), `${code} isn't written back`);
      const fields = againFields(html)!;
      assert.equal(fields["invite"], undefined);
      first ??= same(html);
      assert.equal(same(html), first, `${email} ${code}: the same page`);
    }
    // No line for a live invite (which rides on Send again), nor for an empty or blank box.
    const invited = await ask("invited@example.com", ` ${live} `);
    assert.doesNotMatch(invited, /given a password/);
    assert.equal(againFields(invited)!["invite"], live);
    for (const blank of ["", "  "]) assert.doesNotMatch(await ask("plain@example.com", blank), /given a password/);
    // Go back opens the form with the code's box; the right code then signs in, with no email.
    const b = new Browser(r.origin);
    const form = await (await b.go(`/login?next=${encodeURIComponent(allow)}&invite=1`)).text();
    assert.match(form, /name="invite"/);
    const mails = r.mail.sent.length;
    const right = await b.form("/login", { csrf: csrfOf(form), email: "reviewer@example.com", invite: reviewer.code, tz: "UTC", next: allow });
    assert.equal(right.headers.get("location"), allow);
    assert.equal(r.mail.sent.length, mails);
  });

  test("mid-connect (next is an Allow page): Wrong address keeps the Allow page", async () => {
    const r = await open();
    const me = new Browser(r.origin);
    const form = await (await me.go("/login?next=%2Foauth%2Fallow%2Fabc")).text();
    const sent = await (await me.form("/login", { csrf: csrfOf(form), email: "mid@example.com", tz: "UTC", next: "/oauth/allow/abc" })).text();
    assert.ok(!sent.includes("Next: connect"));
    assert.match(sent, /<a href="\/login\?next=%2Foauth%2Fallow%2Fabc">Wrong address\?<\/a>/);
  });
});

describe("WALK3 2: which page is home", () => {
  test("not connected: every door lands on /account, which links Home; the dashboard's first call says no store yet (200)", async () => {
    const r = await open();
    const me = new Browser(r.origin);
    const landed = await signInByLink(r, me, "new@example.com", "", "/account");
    assert.equal(landed.headers.get("location"), "/account");
    assert.equal((await me.go("/")).headers.get("location"), "/account");
    assert.equal((await me.go("/login")).headers.get("location"), "/account?from=signed-in");
    const account = await (await me.go("/account")).text();
    assert.match(account, /<h1>Connect your AI<\/h1>/);
    assert.ok(account.includes(`<header class="cp-top">${WORDMARK}<nav class="cp-nav" aria-label="Your pages"><a href="/dashboard/">Home</a><a href="/account" aria-current="page">Set up</a></nav></header>`), "WALK4 (1): Set up until an AI is connected");
    const home = await me.go("/dashboard/");
    assert.equal(home.status, 200);
    assert.match(await home.text(), /<meta name="counterparts-ai" content="none">/);
    const meta = await me.go("/dashboard/api/meta");
    assert.equal(meta.status, 200, "no failed call in the console");
    assert.equal(((await meta.json()) as { empty: boolean }).empty, true);
  });

  test("connected: sign-in, / and /login land on the dashboard; /account (Settings) links Home", async () => {
    const r = await open();
    const me = new Browser(r.origin);
    await signInByLink(r, me, "back@example.com", "", "/account");
    await firstCall(r, await connect(r, { browser: me, clientId: CLAUDE_AI_ID, signIn: async () => assert.fail("already signed in") }));
    assert.equal((await me.go("/")).headers.get("location"), "/dashboard/");
    assert.equal((await me.go("/login")).headers.get("location"), "/dashboard/?from=signed-in");
    // A fresh browser signing in by link lands on the dashboard too.
    const other = new Browser(r.origin);
    assert.equal((await signInByLink(r, other, "back@example.com", "", "/account")).headers.get("location"), "/dashboard/");
    const account = await (await me.go("/account")).text();
    assert.match(account, /<h1>Your account<\/h1>/);
    assert.ok(account.includes('<a href="/dashboard/">Home</a><a href="/account" aria-current="page">Settings</a>'));
  });
});

describe("WALK3 3: the 404", () => {
  test("a browser's unknown address: the app's look, one way home, nothing of the address said back, the CSP intact", async () => {
    const r = await open();
    const res = await fetch(`${r.origin}/nope/<b>x</b>`, { headers: HTML });
    assert.equal(res.status, 404);
    assert.match(res.headers.get("content-type")!, /^text\/html/);
    const csp = res.headers.get("content-security-policy")!;
    assert.match(csp, /^default-src 'none'; img-src 'self'; style-src 'nonce-[^']+'; script-src 'nonce-[^']+';/);
    const html = await res.text();
    assert.match(html, /<h1>We can&rsquo;t find that page<\/h1>/);
    assert.match(html, /<a class="cp-button" href="\/">Take me home<\/a>/);
    assert.ok(html.includes(WORDMARK));
    assert.doesNotMatch(html, /nope|<b>x/);
    assert.doesNotMatch(html, /\son[a-z]+=/i);
    // HEAD: the same status, no body.
    const head = await fetch(`${r.origin}/nope`, { method: "HEAD", headers: HTML });
    assert.equal(head.status, 404);
    assert.equal(await head.text(), "");
  });

  test("the MCP door, /.well-known, a POST and any client that didn't ask for HTML keep the plain line", async () => {
    const r = await open();
    const plain = async (path: string, init: RequestInit): Promise<void> => {
      const res = await fetch(`${r.origin}${path}`, init);
      assert.equal(res.status, 404, path);
      assert.match(res.headers.get("content-type")!, /^text\/plain/, path);
      assert.equal(await res.text(), DOOR_WORDS.notFound, path);
    };
    await plain("/nope", {});
    await plain("/nope", { headers: { accept: "*/*" } });
    await plain("/nope", { headers: { accept: "application/json" } });
    await plain("/mcp/nope", { headers: HTML });
    await plain("/.well-known/nope", { headers: HTML });
    await plain("/nope", { method: "POST", headers: HTML, body: "x" });
  });

  test("a signed-in person's unknown dashboard address is the warm page; a file fetch stays JSON", async () => {
    const r = await open();
    const me = new Browser(r.origin);
    // Signed out, a browser's dashboard address goes to sign in; an API call is still a 401.
    assert.equal((await me.go("/dashboard/nope", { headers: HTML })).headers.get("location"), "/login?next=%2Fdashboard%2F");
    assert.equal((await me.go("/dashboard/api/meta", { headers: HTML })).status, 401);
    await signInByLink(r, me, "dash@example.com", "", "/account");
    const page = await me.go("/dashboard/nope", { headers: HTML });
    assert.equal(page.status, 404);
    assert.match(await page.text(), /We can&rsquo;t find that page/);
    const file = await me.go("/dashboard/nope.js", { headers: { accept: "*/*" } });
    assert.equal(file.status, 404);
    assert.match(file.headers.get("content-type")!, /^application\/json/);
  });
});

describe("WALK3 4, 5, 6: the setup page's details", () => {
  test("the wizard keeps its step (localStorage, setup page only); the wordmark links to the site on signed-out pages too; the address is one line", async () => {
    const r = await open();
    const me = new Browser(r.origin);
    const login = await (await me.go("/login")).text();
    assert.ok(login.includes(`<header class="cp-top">${WORDMARK}</header>`), "signed out: the wordmark, no nav");
    await signInByLink(r, me, "steps@example.com", "", "/account");
    const html = await (await me.go("/account")).text();
    // 4: kept per wizard, outside the connected page's "Connect another AI" fold; restored clamped to the steps.
    // ONB 4 (12-16): the key also names the account (`:who`, onb-walk-fixes.test.ts).
    assert.match(html, /var b="cp-wiz-"\+w\.id,k=b\+":"\+who,keep=!w\.closest\("#connect-another"\)&&!document\.querySelector\("\.cp-dead"\),far=0/);
    assert.match(html, /localStorage\.setItem\(k,String\(far\)\)/, "WALK4 (3): the furthest step is kept");
    assert.match(html, /if\(!\(far>=0&&far<s\.length\)\)far=0/);
    // 6: both addresses in one-line boxes; the instructions box still wraps.
    assert.ok(html.includes(`<div class="cp-box cp-box-addr"><pre class="cp-paste cp-addr" id="cp-mcp">${r.origin}/mcp</pre>`));
    assert.ok(html.includes(`<pre class="cp-paste cp-addr" id="cp-mcp-chatgpt">${r.origin}/mcp</pre>`));
    assert.match(html, /<div class="cp-box"><pre class="cp-paste cp-scroll" id="cp-instructions"/);
    assert.match(html, /\.cp-addr\{white-space:pre;overflow-wrap:normal;overflow-x:auto\}/);
  });
});
