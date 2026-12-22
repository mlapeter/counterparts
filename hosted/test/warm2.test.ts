/**
 * WARM2 (Mike's feedback on the warm app, 2026-12-03: "most people can't or won't read much"), through the real
 * doors (createApp, a socket, cookie jars; mail in memory; a temp root per test):
 *   - 3c/03b: an emailed link opened in the browser that asked for it goes on by itself (the page posts its own
 *     form, under the page's nonce); a mail scanner (no cookie) and another browser get the button, as before; the
 *     link is still spent once, by the POST only;
 *   - 06: a sign-in with an AI connected lands on the dashboard, which says what to do next in one line (a meta
 *     tag the page's script draws); with nothing connected, the setup wizard;
 *   - 10: the pending page's one line and Keep, the rest folded;
 *   - 13: the unsubscribe page's sad fox (the sidebar's art), drawn under the nonce;
 *   - 16: the OAuth error page in human words, the code second, with Copy.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";

import { OAUTH_ERROR_UNKNOWN_WORDS, OAUTH_ERROR_WORDS, oauthErrorBody } from "../src/oauth.js";
import { aiFor, helloFor } from "../src/dashboard.js";
import { AUTO_CONTINUE_SCRIPT } from "../src/pages.js";
import { formFields, tempRoot } from "./helpers.js";
import { Browser, connect, csrfOf, firstCall, rig, signInByLink } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

const CLAUDE_AI_ID = "https://claude.ai/oauth/mcp-oauth-client-metadata";
const CLAUDE_AI_DOC = { client_id: CLAUDE_AI_ID, client_name: "Claude", redirect_uris: ["https://claude.ai/api/mcp/auth_callback"], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] };
const CSP = (nonce: string): string => `default-src 'none'; img-src 'self'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`;

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("warm2");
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

async function open(extra: Parameters<typeof rig>[1] = {}): Promise<Rig> {
  const r = await rig(tmp.root, extra);
  closers.push(() => r.close());
  r.cimd.set(CLAUDE_AI_ID, CLAUDE_AI_DOC);
  return r;
}

/** Ask for a link as `browser`; the link (a full URL) from the email. */
async function ask(r: Rig, browser: Browser, email: string, next = "/account"): Promise<string> {
  const form = await (await browser.go(`/login?next=${encodeURIComponent(next)}`)).text();
  await browser.form("/login", { csrf: csrfOf(form), email, tz: "UTC", next });
  return /https?:\/\/\S+/.exec(r.mail.sent.at(-1)!.text)![0];
}

const nonceOf = (res: Response): string => /script-src 'nonce-([^']+)'/.exec(res.headers.get("content-security-policy") ?? "")![1]!;

describe("3c/03b: the emailed link goes on by itself in the browser that asked, and only there", () => {
  test("same browser: the page posts its own form under its nonce (CSP unchanged); the POST spends the link once", async () => {
    const r = await open();
    const me = new Browser(r.origin);
    const link = await ask(r, me, "auto@example.com");
    const opened = await me.go(link);
    assert.equal(opened.status, 200);
    const html = await opened.text();
    const nonce = nonceOf(opened);
    assert.equal(opened.headers.get("content-security-policy"), CSP(nonce), "the CSP is the pages' own, unchanged");
    assert.match(html, /<h1>Finishing your sign-up&hellip;<\/h1>/);
    // The script, under the page's nonce, and nothing inline otherwise.
    assert.ok(html.includes(`<script nonce="${nonce}">${AUTO_CONTINUE_SCRIPT}</script>`));
    for (const s of html.match(/<script\b[^>]*>/g) ?? []) assert.equal(s, `<script nonce="${nonce}">`);
    assert.doesNotMatch(html, /\son[a-z]+=|\sstyle=/);
    // What it posts: the page's one form, CSRF-bound to this browser; its button stays for no script.
    assert.equal(html.match(/<form\b/g)?.length, 1);
    assert.match(html, /<form method="post" action="\/login\/link">[\s\S]*<button type="submit">Finish signing up<\/button>\n<\/form>/);
    assert.match(AUTO_CONTINUE_SCRIPT, /querySelector\('form\[action="\/login\/link"\]'\)/);
    assert.match(AUTO_CONTINUE_SCRIPT, /\.submit\(\)/);
    // Opening spent nothing.
    assert.equal(r.app.accounts.spots().people, 0);
    // The script's POST, as a browser sends it.
    const fields = formFields(html, "/login/link")!;
    const pressed = await me.form("/login/link", fields);
    assert.equal(pressed.status, 303);
    assert.equal(pressed.headers.get("location"), "/account");
    assert.equal(r.app.accounts.spots().people, 1);
    // Once: the same POST again, and a fresh open of the link, sign no one in. Here, signed in as its person, they
    // go on to the page (a preview or a racing press); anywhere else they are refused.
    assert.equal((await me.form("/login/link", fields)).headers.get("location"), "/account");
    assert.equal((await me.go(link)).headers.get("location"), "/account");
    const stranger = new Browser(r.origin);
    assert.equal((await stranger.go(link)).status, 400);
    // A returning person, same browser: the same, with "Signing you in".
    const back = new Browser(r.origin);
    const again = await (await back.go(await ask(r, back, "auto@example.com"))).text();
    assert.match(again, /<h1>Signing you in&hellip;<\/h1>/);
    assert.ok(again.includes(AUTO_CONTINUE_SCRIPT));
  });

  test("a mail scanner (no cookie): the button page and its question, no script, nothing spent; the asker's own open still goes on", async () => {
    const r = await open();
    const me = new Browser(r.origin);
    const link = await ask(r, me, "scanned@example.com");
    for (let i = 0; i < 2; i++) {
      const scanner = await fetch(link, { redirect: "manual" });
      assert.equal(scanner.status, 200);
      const html = await scanner.text();
      assert.match(html, /<h1>Sign in on this browser as scanned@example\.com\?<\/h1>/);
      assert.match(html, /<button type="submit">Finish signing up on this browser<\/button>/);
      assert.ok(!html.includes(AUTO_CONTINUE_SCRIPT) && !html.includes(".submit()"), "no script presses for a scanner");
      assert.equal(scanner.headers.getSetCookie().some((c) => /session=/.test(c)), false, "a GET signs nobody in");
    }
    assert.equal(r.app.accounts.spots().people, 0, "nothing spent");
    const mine = await (await me.go(link)).text();
    assert.ok(mine.includes(AUTO_CONTINUE_SCRIPT), "the asking browser still goes on");
  });

  test("another browser: 'Sign in on this browser as …?' and its button, no script; signed in here as someone else: the click stays", async () => {
    const r = await open();
    const asker = new Browser(r.origin);
    const link = await ask(r, asker, "elsewhere@example.com");
    const other = new Browser(r.origin);
    await other.go("/login"); // a browser with its own cookie
    const html = await (await other.go(link)).text();
    assert.match(html, /<h1>Sign in on this browser as elsewhere@example\.com\?<\/h1>/);
    assert.match(html, /This link was asked for in another browser\. Sign in here only if you asked for it\./);
    assert.ok(!html.includes(AUTO_CONTINUE_SCRIPT));
    assert.equal(r.app.accounts.spots().people, 0);

    // The asking browser, signed in meanwhile as someone else: told so, and it waits for the press.
    const mine = new Browser(r.origin);
    const second = await ask(r, mine, "second@example.com");
    const first = await ask(r, mine, "first@example.com");
    assert.equal((await mine.form("/login/link", formFields(await (await mine.go(first)).text(), "/login/link")!)).status, 303);
    const switching = await (await mine.go(second)).text();
    assert.match(switching, /You&rsquo;re signed in here as first@example\.com; this signs you in as second@example\.com instead\./);
    assert.ok(!switching.includes(AUTO_CONTINUE_SCRIPT));
    assert.match(switching, /<h1>One more click<\/h1>/);
  });
});

describe("06: landing on the dashboard, and its welcome line", () => {
  test("nothing connected: sign-in lands on the setup wizard; the dashboard says 'none' every time, and sets no cookie", async () => {
    const r = await open();
    const me = new Browser(r.origin);
    const res = await signInByLink(r, me, "wizard@example.com", "", "/account");
    assert.equal(res.headers.get("location"), "/account");
    assert.match(await (await me.go("/account")).text(), /<h1>Connect your AI<\/h1>/);
    for (let i = 0; i < 2; i++) {
      const dash = await me.go("/dashboard/");
      assert.equal(dash.status, 200);
      // WARM3: the AI by name, `none` here (the home's button is "Connect your AI"); no hello.
      const html = await dash.text();
      // MV1: and nothing was ever connected, so a count's line would ask for a first connect, not "again".
      assert.match(html, /<meta name="counterparts-ai" content="none">\n<meta name="counterparts-connect" content="first">\n<\/head>/);
      assert.doesNotMatch(html, /counterparts-welcome/);
      assert.equal(dash.headers.getSetCookie().some((c) => c.startsWith("cp_welcomed=")), false);
    }
  });

  test("connected: sign-in (link, the bare address, /login) lands on the dashboard; its first visit says hello once; a section of /account and an Allow page still go where asked", async () => {
    const r = await open();
    const me = new Browser(r.origin);
    await signInByLink(r, me, "landing@example.com", "", "/account");
    await firstCall(r, await connect(r, { browser: me, clientId: CLAUDE_AI_ID, signIn: async () => assert.fail("already signed in") }));
    const back = new Browser(r.origin);
    const pressed = await signInByLink(r, back, "landing@example.com", "", "/account");
    assert.equal(pressed.headers.get("location"), "/dashboard/");
    assert.equal((await back.go("/")).headers.get("location"), "/dashboard/");
    assert.equal((await back.go("/login")).headers.get("location"), "/dashboard/?from=signed-in");
    assert.equal((await back.go("/login?next=%2Faccount%23your-account")).headers.get("location"), "/account?from=signed-in#your-account");
    // The account page is still there, as the dashboard's settings.
    assert.match(await (await back.go("/account")).text(), /<nav class="cp-nav" aria-label="Your pages"><a href="\/dashboard\/">Home<\/a><a href="\/account" aria-current="page">Settings<\/a><\/nav>/);
    // The first look says hello (claude.ai: it was Claude that connected), and sets the cookie; the next says nothing.
    const first = await back.go("/dashboard/");
    // (GAUNTLET-R1: it has made its first call, so the called tag follows.)
    assert.match(await first.text(), /<meta name="counterparts-ai" content="claude">\n<meta name="counterparts-welcome" content="hello">\n<meta name="counterparts-called" content="yes">\n<\/head>/);
    assert.ok(first.headers.getSetCookie().some((c) => /^cp_welcomed=1; Path=\/; HttpOnly; SameSite=Lax; Max-Age=\d+$/.test(c)));
    const second = await back.go("/dashboard/");
    const secondHtml = await second.text();
    assert.doesNotMatch(secondHtml, /counterparts-welcome/);
    assert.match(secondHtml, /<meta name="counterparts-ai" content="claude">/, "the AI is named on every visit (WARM3)");
    // The dashboard's own CSP is untouched by it.
    assert.match(second.headers.get("content-security-policy") ?? "", /script-src 'self'/);
    // Elsewhere, an Allow page's `next` is not redirected: a sign-in mid-connect goes back to it.
    const mid = new Browser(r.origin);
    const midPress = await signInByLink(r, mid, "landing@example.com", "", "/oauth/allow/abc");
    assert.equal(midPress.headers.get("location"), "/oauth/allow/abc");
  });

  test("the page's script draws its words from fixed strings: the tags carry only which AI and a hello (WARM3: start.js)", async () => {
    const { readFileSync } = await import("node:fs");
    const js = readFileSync(new URL("../../src/adapters/dashboard/web/pages/home/sections/start.js", import.meta.url), "utf8");
    assert.ok(js.includes('meta("counterparts-ai")') && js.includes('meta("counterparts-welcome") === "hello"'));
    assert.doesNotMatch(js, /innerHTML/, "the block is built with text nodes");
    const app = readFileSync(new URL("../../src/adapters/dashboard/web/app.js", import.meta.url), "utf8");
    assert.ok(app.includes('note.textContent = "Only you see this page'));
  });
});

describe("10: the pending page", () => {
  test("one line with the erase time and Keep; the details and delete-now in a fold", async () => {
    const r = await open();
    const me = new Browser(r.origin);
    await signInByLink(r, me, "pending@example.com", "", "/account");
    const account = await (await me.go("/account")).text();
    assert.equal((await me.form("/account/delete", { csrf: csrfOf(account), when: "later", confirm: "pending@example.com" })).status, 200);
    const back = new Browser(r.origin);
    await signInByLink(r, back, "pending@example.com", "", "/account");
    const html = await (await back.go("/account")).text();
    assert.match(html, /<h1>Your account is set to be deleted<\/h1>\n<p>Your memory will be erased on <strong>[A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d{2} [AP]M [A-Z]+<\/strong>\. Changed your mind\? Keep it\.<\/p>/);
    const keep = html.indexOf('<form method="post" action="/account/keep">');
    const fold = html.indexOf('<details class="cp-why"><summary>Details</summary>');
    assert.ok(keep > 0 && fold > keep && html.indexOf('<form method="post" action="/account/delete">') > fold, "Keep, then the fold with delete-now in it");
  });
});

describe("13: the unsubscribe page's sad fox", () => {
  test("the sidebar's sad fox, ears down, over the question; drawn under the page's nonce", async () => {
    const r = await open({ onboardingMail: true, cookieKeys: ["k".repeat(40)] });
    const me = new Browser(r.origin);
    await signInByLink(r, me, "sad@example.com", "", "/account");
    let welcome: { text: string } | undefined;
    for (let i = 0; i < 50 && welcome === undefined; i++) {
      welcome = r.mail.sent.find((m) => m.subject === "Welcome to Counterparts");
      if (welcome === undefined) await new Promise((res) => setTimeout(res, 10));
    }
    const stop = /Stop them: (\S+)/.exec(welcome!.text)![1]!;
    const res = await fetch(stop);
    const html = await res.text();
    const nonce = nonceOf(res);
    assert.match(html, /<canvas class="cp-fox" id="cp-fox" width="76" height="81" role="img" aria-label="A small pixel fox with its ears down, a little sad to see you go\.">/);
    assert.ok(html.indexOf("cp-fox") < html.indexOf("<h1>Stop these emails?</h1>"));
    assert.ok(html.includes(`<script nonce="${nonce}">`) && html.includes('draw("sad")'));
    assert.match(html, /"sad":\["",/);
  });
});

describe("16: the OAuth error page in words", () => {
  test("each code the authorization endpoint can show gets a human line; an unknown one the general line; the code second, escaped, with Copy", () => {
    for (const [code, words] of Object.entries(OAUTH_ERROR_WORDS)) {
      const body = oauthErrorBody("n", { error: code, error_description: "detail" });
      assert.ok(body.includes(`<p>${words.replace(/'/g, "&#39;")}</p>`), code);
      assert.ok(body.includes(`<span id="cp-err">${code}: detail</span>`));
    }
    const odd = oauthErrorBody("n", { error: "made_up", error_description: '<b>"x"</b>' });
    assert.ok(odd.includes(OAUTH_ERROR_UNKNOWN_WORDS.replace(/'/g, "&#39;")));
    assert.ok(odd.includes("made_up: &lt;b&gt;&quot;x&quot;&lt;/b&gt;"));
    assert.match(odd, /<button type="button" class="cp-copy" data-copy="cp-err">Copy the error<\/button>\n<script nonce="n">/);
    assert.match(odd, /<a class="cp-button" href="\/account#setup">See the setup steps<\/a>/);
    // An inherited name is not a code.
    assert.ok(oauthErrorBody("n", { error: "constructor" }).includes(OAUTH_ERROR_UNKNOWN_WORDS.replace(/'/g, "&#39;")));
  });
});

describe("WARM2 review of #916", () => {
  test("F2: a link a preview spent: the tap, signed in here as its person, goes on to their page; signed out or as someone else, still refused", async () => {
    const r = await open();
    const me = new Browser(r.origin);
    const link = await ask(r, me, "peek@example.com");
    // The preview (iOS long-press, a browser's peek) runs the page in this browser's own cookie jar: it presses.
    const peek = await (await me.go(link)).text();
    assert.equal((await me.form("/login/link", formFields(peek, "/login/link")!)).status, 303);
    // The real tap, a moment later: the link is spent; this browser is signed in as its person: on to the page.
    const tap = await me.go(link);
    assert.equal(tap.status, 303);
    assert.equal(tap.headers.get("location"), "/account");
    assert.equal(tap.headers.getSetCookie().length, 0, "nothing new is set: no session, nothing spent");
    // Signed in as someone else: refused, and not switched.
    const other = new Browser(r.origin);
    await signInByLink(r, other, "someone@example.com", "", "/account");
    assert.equal((await other.go(link)).status, 400);
    // Signed out: refused.
    assert.equal((await new Browser(r.origin).go(link)).status, 400);
  });

  test("F2, the POST: a press that worked, then a second POST from the same signed-in browser: 303 to the landing, no Set-Cookie", async () => {
    const r = await open();
    const me = new Browser(r.origin);
    const link = await ask(r, me, "twice@example.com");
    const fields = formFields(await (await me.go(link)).text(), "/login/link")!;
    const first = await me.form("/login/link", fields);
    assert.equal(first.status, 303);
    assert.ok(first.headers.getSetCookie().some((c) => /session=/.test(c)), "the first press signs in");
    const second = await me.form("/login/link", fields);
    assert.equal(second.status, 303);
    assert.equal(second.headers.get("location"), "/account");
    assert.equal(second.headers.getSetCookie().length, 0, "no new session, nothing spent");
    assert.equal(r.app.accounts.spots().people, 1);
  });

  test("F2: the press script keeps the button hidden; Back from the cache, or 15 s, brings it back", () => {
    // Back after 15 s if the submit hangs (a second press after one that worked goes on, F2), not after 4 s.
    assert.match(AUTO_CONTINUE_SCRIPT, /setTimeout\(function\(\)\{b\.hidden=false\},15000\)/);
    assert.match(AUTO_CONTINUE_SCRIPT, /addEventListener\("pageshow",function\(e\)\{if\(e\.persisted&&b\)b\.hidden=false\}\)/);
  });

  test("F3: mid-connect (`next` an /oauth/ page) the sign-in page shows the code's box in view, below the email's own button; plain /login doesn't; ?invite=1 does", async () => {
    const r = await open();
    const b = new Browser(r.origin);
    const mid = await (await b.go("/login?next=%2Foauth%2Fallow%2Fabc")).text();
    // In this order: the email, its button, then the box with its own button; nothing folded, nothing required but the email.
    const shown = /<label>Email<br><input type="email" name="email" required autocomplete="email"><\/label><br>\n<button type="submit">Email me a link<\/button>\n<div class="cp-code">\n<label>Password or invite code <span class="muted">\(only if someone gave you one\)<\/span><br><input type="text" name="invite" autocomplete="off"><\/label>\n<button type="submit">Continue<\/button>\n<\/div>\n<\/form>/;
    assert.match(mid, shown);
    assert.doesNotMatch(mid, /<details/);
    const plain = await (await b.go("/login")).text();
    assert.match(plain, /<button type="submit">Email me a link<\/button>\n<\/form>/);
    assert.doesNotMatch(plain, /invite code|>Continue</);
    assert.match(await (await b.go("/login?invite=1")).text(), shown);
    // Mid-connect with the box left empty, as most people do, and with a mistyped email: the link is sent; the box stays.
    const post = (email: string): Promise<Response> => b.form("/login", { csrf: csrfOf(mid), email, invite: "", tz: "UTC", next: "/oauth/allow/abc" });
    assert.match(await (await post("new@example.com")).text(), /<h1>Check your email<\/h1>/);
    const bad = await post("new@");
    assert.equal(bad.status, 400);
    const again = await bad.text();
    assert.match(again, /That doesn&#39;t look like an email address/);
    assert.match(again, /<label>Password or invite code/);
  });

  test("(6): the OAuth error's 'See the setup steps' lands, for a connected person, in a closed 'Connect another AI' fold holding them", async () => {
    const r = await open();
    const me = new Browser(r.origin);
    await signInByLink(r, me, "another@example.com", "", "/account");
    await firstCall(r, await connect(r, { browser: me, clientId: CLAUDE_AI_ID, signIn: async () => assert.fail("already signed in") }));
    const html = await (await me.go("/account#setup")).text();
    const fold = html.slice(html.indexOf('<details id="connect-another">'), html.indexOf("</details>\n<h2>Your day</h2>"));
    assert.ok(fold.startsWith('<details id="connect-another"><summary>Connect another AI</summary>'), "closed");
    assert.ok(fold.includes('<section class="cp-wiz" id="setup">') && fold.includes('<section class="cp-wiz" id="chatgpt">'));
    // The page's script opens the fold a fragment points into, under its nonce.
    assert.ok(html.includes('closest("details")') && html.includes("f.open=true"));
    assert.ok(oauthErrorBody("n", { error: "invalid_client" }).includes('href="/account#setup"'));
  });

  test("F1/(5): the AI is named by the known client, never the label (WARM3: aiFor)", () => {
    const at = { id: "g", createdAt: 0, lastUsedAt: null, active: true };
    assert.equal(aiFor([{ ...at, client: "ChatGPT" }]), "other", "a label alone says nothing");
    assert.equal(aiFor([{ ...at, client: "openai.example (calls itself “ChatGPT”)" }]), "other");
    assert.equal(aiFor([{ ...at, client: "ChatGPT", kind: "chatgpt" }]), "chatgpt");
    assert.equal(aiFor([{ ...at, client: "Gemini", kind: "gemini" }]), "gemini");
    // Several: the one used most recently; one never used counts from when it connected.
    assert.equal(aiFor([{ ...at, client: "Gemini", kind: "gemini", lastUsedAt: 5 }, { ...at, client: "claude.ai", kind: "claude", lastUsedAt: 9 }]), "claude");
    assert.equal(aiFor([{ ...at, client: "Gemini", kind: "gemini", lastUsedAt: 50 }, { ...at, client: "claude.ai", kind: "claude", createdAt: 9 }]), "gemini");
    // A signed-out connection (OB1) can't reach the memory: connect again.
    assert.equal(aiFor([{ ...at, client: "claude.ai", kind: "claude", active: false }]), "none");
    assert.equal(aiFor([]), "none");
    assert.equal(helloFor("chatgpt", false), true);
    assert.equal(helloFor("chatgpt", true), false);
    assert.equal(helloFor("none", false), false);
  });
});
