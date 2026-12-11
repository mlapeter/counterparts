/**
 * SU3 (the second 12-02 stranger walk, `walks/2026-12-02/part-two-walk2.md`), through the real doors:
 *   - E: no personal address on any page or in any email; the contact line is support@counterparts.ai;
 *   - B: the unconnected /account offers a choice first, claude.ai or ChatGPT, as plain links to two sections
 *     (#setup, #chatgpt) that work with no JavaScript; the sign-up page names no single AI;
 *   - C: the steps come first, who's signed in and Sign out at the foot;
 *   - H: time zone, download, delete and the beta note in a closed "Your account" fold below the steps;
 *   - connected: the page as it was.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { tempRoot } from "./helpers.js";
import { Browser, connect, csrfOf, firstCall, rig, signInByLink } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

const CLAUDE_AI_ID = "https://claude.ai/oauth/mcp-oauth-client-metadata";
const CLAUDE_AI_DOC = { client_id: CLAUDE_AI_ID, client_name: "Claude", redirect_uris: ["https://claude.ai/api/mcp/auth_callback"], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] };
const SUPPORT = "support@counterparts.ai";
/** Every address a page or email may show: ours, and the test's own people (example.com). */
const allowed = (a: string): boolean => a === SUPPORT || /@example\.(com|org)$/.test(a);
const ADDRESS = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const strangers = (text: string): string[] => [...text.matchAll(ADDRESS)].map((m) => m[0]).filter((a) => !allowed(a));

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("su3");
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

const at = (html: string, s: string): number => {
  const i = html.indexOf(s);
  assert.ok(i >= 0, `the page has ${s}`);
  return i;
};

describe("SU3 B, C, H: the account page with nothing connected", () => {
  test("a choice of AI first, each AI's steps its own section, the account (settings, beta note, Sign out) in a closed fold at the foot (WARM2)", async () => {
    const r = await open();
    const browser = new Browser(r.origin);
    await signInByLink(r, browser, "choice@example.com", r.app.accounts.createInvite().code, "/account");
    const html = await (await browser.go("/account")).text();

    const order = [
      at(html, "<h1>Connect your AI</h1>"),
      // B: the choice, plain links (no JavaScript needed), before any step.
      at(html, '<nav class="cp-tabs" id="connect" aria-label="Which AI do you use?"><a href="#setup">claude.ai</a><a href="#chatgpt">ChatGPT</a><a href="#gemini">Gemini <span class="cp-beta">beta</span></a></nav>'),
      at(html, '<section class="cp-wiz" id="setup">'),
      at(html, '<span class="cp-num">4</span> Say hi'),
      at(html, '<section class="cp-wiz" id="chatgpt">'),
      at(html, 'id="cp-instructions-chatgpt"'),
      // H: the fold, closed, holding the settings, the beta note (WARM2) and who's signed in.
      at(html, '<details id="your-account"><summary>Your account</summary>'),
      at(html, "Signed in as <strong>choice@example.com</strong>"),
      at(html, '<form method="post" action="/logout">'),
      at(html, "<h2>Your day</h2>"),
      at(html, "<h2>Take your memory with you</h2>"),
      at(html, "<h2>Delete your account</h2>"),
      at(html, '<h2 id="privacy">What we keep, and your choices</h2>'),
      at(html, "Hosted Counterparts is a free beta."),
      html.lastIndexOf(`<a href="mailto:${SUPPORT}">${SUPPORT}</a>`), // the beta note's (Gemini's steps name it too)
      at(html, "</details>\n<script"),
    ];
    assert.deepEqual([...order].sort((x, y) => x - y), order);

    // The fold is closed, and delete, download and the time zone are only inside it.
    const body = html.slice(at(html, "<h1>")); // the page, not its style sheet
    assert.doesNotMatch(html, /<details id="your-account"[^>]* open/);
    const fold = html.slice(at(html, '<details id="your-account">'), at(html, "</details>\n<script"));
    for (const inside of ['action="/account/delete"', 'action="/account/export"', 'action="/account/timezone"', "Delete everything now", "Sign out"]) {
      assert.ok(fold.includes(inside), `${inside} is in the fold`);
      assert.equal(body.split(inside).length - 1, fold.split(inside).length - 1, `${inside} only in the fold`);
    }
    // Nothing before the steps but the heading, the line and the choice: no button, no form.
    const lead = html.slice(at(html, "<h1>"), at(html, '<section class="cp-wiz" id="setup">'));
    assert.doesNotMatch(lead, /<form|<button|Sign out/);
    // One id each for the anchors the emails and the page use.
    for (const id of ["setup", "chatgpt", "gemini", "connect", "privacy", "your-account"]) assert.equal(html.split(`id="${id}"`).length - 1, 1, id);
    // A link to an id inside the fold opens it, for a browser that doesn't by itself; the wizard and the tabs.
    // At load and on a later hash change on the page, under the page's nonce.
    assert.ok(html.includes('closest("details")') && html.includes("f.open=true") && html.includes('window.addEventListener("hashchange",o)'));
    assert.ok(html.includes('classList.add("cp-js")') && html.includes('pick(at()||ids[0])'), "ACC1: any wizard's id in the hash picks its tab");
    const nonce = /<script nonce="([^"]+)">(?:(?!<\/script>)[\s\S])*hashchange/.exec(html)?.[1];
    assert.ok(nonce !== undefined && /<style nonce="([^"]+)">/.exec(html)?.[1] === nonce, "the page's script runs under the page's nonce");
    assert.ok(html.includes("#your-account>summary{font:800 1.2rem/1.25 var(--sans)"));
  });

  test("/account#your-account survives sign-in (safeNext keeps a hyphenated section), and the login page carries it", async () => {
    const { safeNext } = await import("../src/web.js");
    assert.equal(safeNext("/account#your-account"), "/account#your-account");
    assert.equal(safeNext("/account#-x"), "/account", "starts with a letter");
    assert.equal(safeNext("/account#Your-Account"), "/account", "lowercase only");
    assert.equal(safeNext("/account#a-very-long-section-name-here"), "/account", "20 at most");
    assert.equal(safeNext("/dashboard/#your-account"), "/dashboard/", "the account page's sections only");
    const r = await open();
    const login = await (await new Browser(r.origin).go("/login?next=/account")).text();
    assert.ok(login.includes("/^#[a-z][a-z-]{0,19}$/.test(h)"), "the login page's hash-into-next takes a hyphen too");
    const browser = new Browser(r.origin);
    const res = await signInByLink(r, browser, "fold@example.com", r.app.accounts.createInvite().code, "/account#your-account");
    assert.equal(res.headers.get("location"), "/account#your-account");
    const html = await (await browser.go("/account")).text();
    assert.ok(html.includes('<details id="your-account">'));
  });

  test("/account#chatgpt from an email: through sign-in, onto the ChatGPT section itself", async () => {
    const r = await open();
    const browser = new Browser(r.origin);
    const res = await signInByLink(r, browser, "gpt@example.com", r.app.accounts.createInvite().code, "/account#chatgpt");
    assert.equal(res.headers.get("location"), "/account#chatgpt");
    const html = await (await browser.go("/account")).text();
    // The fragment's target is the ChatGPT wizard, open to read with no script (the tabs pick it with one).
    const gpt = html.slice(at(html, '<section class="cp-wiz" id="chatgpt">'), at(html, '<details id="your-account">'));
    assert.ok(gpt.includes(`<pre class="cp-paste cp-addr" id="cp-mcp-chatgpt">${r.origin}/mcp</pre>`));
    assert.ok(gpt.includes("<strong>Add custom MCP server</strong>"));
    assert.doesNotMatch(gpt, /claude\.ai\/plugins/);
  });

  test("connected (WARM2, 06): the dashboard's settings page: the way back, who and Sign out, the AIs, settings open, no fold", async () => {
    const r = await open();
    const browser = new Browser(r.origin);
    await signInByLink(r, browser, "done@example.com", r.app.accounts.createInvite().code, "/account");
    await firstCall(r, await connect(r, { browser, clientId: CLAUDE_AI_ID, signIn: async () => assert.fail("already signed in") }));
    const html = await (await browser.go("/account")).text();
    const order = [
      at(html, '<a href="/dashboard/">Home</a>'),
      at(html, "<h1>Your account</h1>"),
      at(html, "Signed in as <strong>done@example.com</strong>"),
      at(html, '<form method="post" action="/logout">'),
      at(html, "<h2>Connected AIs</h2>"),
      at(html, "<h2>Your day</h2>"),
      at(html, "<h2>Take your memory with you</h2>"),
      at(html, "<h2>Delete your account</h2>"),
      at(html, '<h2 id="privacy">What we keep, and your choices</h2>'),
    ];
    assert.deepEqual([...order].sort((x, y) => x - y), order);
    assert.doesNotMatch(html, /<details id="your-account"|<h1>Connect your AI/);
    // The steps sit in one closed fold, "Connect another AI", where the OAuth error's /account#setup lands (review of #916).
    assert.match(html, /<details id="connect-another"><summary>Connect another AI<\/summary>\n<nav class="cp-tabs"[^>]*>[\s\S]*<section class="cp-wiz" id="setup">[\s\S]*<section class="cp-wiz" id="chatgpt">[\s\S]*<\/details>\n<h2>Your day<\/h2>/);
    for (const id of ["setup", "chatgpt"]) assert.equal(html.split(`id="${id}"`).length - 1, 1, id);
  });
});

describe("SU3 B: the sign-up page names no single AI", () => {
  test("GET /login: no 'for claude.ai'; one line for any AI (WARM2)", async () => {
    const r = await open();
    const html = await (await new Browser(r.origin).go("/login")).text();
    assert.doesNotMatch(html, /for claude\.ai/);
    assert.ok(html.includes('<p class="muted">Memory for the AI you already use. Your email is all it takes.</p>'));
  });
});

describe("SU3 E: no personal address faces a user", () => {
  test("every page walked and every email sent names only support@counterparts.ai (or the person's own address)", async () => {
    const r = await open();
    r.app.accounts.setSpots(10);
    const seen: string[] = [];
    const browser = new Browser(r.origin);
    const login = await (await browser.go("/login")).text();
    seen.push(login);
    seen.push(await (await browser.form("/login", { csrf: csrfOf(login), email: "walker@example.com", invite: "", tz: "UTC", next: "/account" })).text());
    const mail = r.mail.sent.at(-1)!;
    const link = /https?:\/\/\S+/.exec(mail.text)![0];
    const opened = await (await browser.go(link)).text();
    seen.push(opened);
    await browser.form("/login/link", { csrf: csrfOf(opened), token: new URL(link).searchParams.get("token")!, next: "/account" });
    const unconnected = await (await browser.go("/account")).text();
    seen.push(unconnected);
    assert.ok(unconnected.includes(`mailto:${SUPPORT}`), "the contact line names support@");
    await firstCall(r, await connect(r, { browser, clientId: CLAUDE_AI_ID, signIn: async () => assert.fail("already signed in") }));
    seen.push(await (await browser.go("/account")).text());
    // The delete emails and the pending page.
    const acct = seen.at(-1)!;
    const deleted = await browser.form("/account/delete", { csrf: csrfOf(acct), confirm: "walker@example.com", when: "later" });
    seen.push(await deleted.text());
    seen.push(await (await browser.go("/account")).text());
    for (const m of r.mail.sent) seen.push(m.subject, m.text, m.html ?? "");
    assert.ok(r.mail.sent.length >= 2, "the sign-in email and the delete email at least");
    for (const text of seen) assert.deepEqual(strangers(text), []);
    assert.ok(!seen.join("\n").includes("resonant"));
  });

  test("hosted/src: every address in a string a user could see is support@ (comments aside)", () => {
    // The CLI's help page is the owner's approved screen (docs/new-user-findings.md) and keeps its address until he says.
    const dirs = [join(import.meta.dirname, "..", "src")];
    let files = 0;
    for (const dir of dirs) {
      for (const f of readdirSync(dir, { recursive: true }).map(String).filter((n) => n.endsWith(".ts"))) {
        files++;
        const code = readFileSync(join(dir, f), "utf8")
          .split("\n")
          .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
          .join("\n");
        assert.deepEqual(strangers(code), [], join(dir, f));
      }
    }
    assert.ok(files > 20, "hosted/src was read");
  });
});
