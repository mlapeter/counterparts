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
import { Browser, connect, csrfOf, rig, signInByLink } from "./oauth-rig.js";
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
  test("a choice of AI first, each AI's steps its own section, the settings in a closed fold, Sign out last", async () => {
    const r = await open();
    const browser = new Browser(r.origin);
    await signInByLink(r, browser, "choice@example.com", r.app.accounts.createInvite().code, "/account");
    const html = await (await browser.go("/account")).text();

    const order = [
      at(html, "<h1>One thing left: connect Counterparts to your AI</h1>"),
      // B: the choice, plain links (no JavaScript needed), before any step.
      at(html, '<p id="connect">Which AI do you use: <a href="#setup">claude.ai</a> or <a href="#chatgpt">ChatGPT</a>?</p>'),
      at(html, '<h2 id="setup">Setting it up in claude.ai</h2>'),
      at(html, "<h3>5. Say hi</h3>"),
      at(html, '<h2 id="chatgpt">Setting it up in ChatGPT</h2>'),
      at(html, "Start a message with <strong>@Counterparts</strong>"),
      at(html, '<a href="/dashboard/">your dashboard</a>'),
      at(html, "<h2>Connected AIs</h2>"),
      // H: the fold, closed, holding the settings and the beta note.
      // The beta note stays in view (Mike, 11-25): above the fold, not in it.
      at(html, '<h2 id="privacy">What we keep, and your choices</h2>'),
      at(html, "Hosted Counterparts is a free beta."),
      at(html, `<a href="mailto:${SUPPORT}">${SUPPORT}</a>`),
      at(html, '<details id="your-account"><summary>Your account: time zone, download, delete</summary>'),
      at(html, "<h2>Your day</h2>"),
      at(html, "<h2>Take your memory with you</h2>"),
      at(html, "<h2>Delete your account</h2>"),
      at(html, "</details>"),
      // C: who's signed in and Sign out at the foot, outside the fold.
      at(html, "Signed in as <strong>choice@example.com</strong>"),
      at(html, '<form method="post" action="/logout">'),
    ];
    assert.deepEqual([...order].sort((x, y) => x - y), order);

    // The fold is closed, and delete, download and the time zone are only inside it.
    const body = html.slice(at(html, "<h1>")); // the page, not its style sheet
    assert.doesNotMatch(html, /<details[^>]* open/);
    const fold = html.slice(at(html, '<details id="your-account">'), at(html, "</details>"));
    for (const inside of ['action="/account/delete"', 'action="/account/export"', 'action="/account/timezone"', "Delete everything now"]) {
      assert.ok(fold.includes(inside), `${inside} is in the fold`);
      assert.equal(body.split(inside).length - 1, fold.split(inside).length - 1, `${inside} only in the fold`);
    }
    assert.ok(!fold.includes("Hosted Counterparts is a free beta.") && !fold.includes('id="privacy"'), "the beta note is not folded");
    // Nothing before the steps but the heading and the choice: no button, no form.
    const lead = html.slice(0, at(html, '<h2 id="setup">'));
    assert.doesNotMatch(lead, /<form|<button|Sign out/);
    assert.equal(html.match(/Sign out/g)?.length, 1);
    // The ChatGPT steps are not folded: no <details> around them, and the old toggle script is gone.
    assert.doesNotMatch(html, /<details id="chatgpt"|Using ChatGPT instead\?|d\.open=true/);
    // One id each for the anchors the emails and the page use.
    for (const id of ["connect", "setup", "chatgpt", "privacy", "your-account"]) assert.equal(html.split(`id="${id}"`).length - 1, 1, id);
    // A link to an id inside the fold opens it, for a browser that doesn't by itself.
    // At load and on a later hash change on the page, under the page's nonce.
    assert.ok(html.includes('closest("details")') && html.includes("f.open=true") && html.includes('window.addEventListener("hashchange",o)'));
    const nonce = /<script nonce="([^"]+)">[^<]*hashchange/.exec(html)?.[1];
    assert.ok(nonce !== undefined && /<style nonce="([^"]+)">/.exec(html)?.[1] === nonce, "the fold's script runs under the page's nonce");
    // The fold's label reads as a section: the headings' face and size, for this fold only.
    assert.ok(html.includes("#your-account>summary{font:800 1.2rem/1.25 var(--sans)")); // WARM1: the headings are the sans now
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
    // The fragment's target is the section's heading, open to read with no script.
    const gpt = html.slice(at(html, '<h2 id="chatgpt">'), at(html, "Once an AI is connected"));
    assert.ok(gpt.includes(`<pre class="cp-paste" id="cp-mcp-chatgpt">${r.origin}/mcp</pre>`));
    assert.ok(gpt.includes("<strong>Add custom MCP server</strong>"));
    assert.doesNotMatch(gpt, /claude\.ai\/plugins/);
  });

  test("connected: the page as it was (who and Sign out on top, the dashboard button, settings open, no fold)", async () => {
    const r = await open();
    const browser = new Browser(r.origin);
    await signInByLink(r, browser, "done@example.com", r.app.accounts.createInvite().code, "/account");
    await connect(r, { browser, clientId: CLAUDE_AI_ID, signIn: async () => assert.fail("already signed in") });
    const html = await (await browser.go("/account")).text();
    const order = [
      at(html, "<h1>Your Counterparts account</h1>"),
      at(html, "Signed in as <strong>done@example.com</strong>"),
      at(html, '<form method="post" action="/logout">'),
      at(html, '<a class="cp-button" href="/dashboard/">Open your dashboard</a>'),
      at(html, "<h2>Connected AIs</h2>"),
      at(html, "<h2>Your day</h2>"),
      at(html, "<h2>Take your memory with you</h2>"),
      at(html, "<h2>Delete your account</h2>"),
      at(html, '<h2 id="privacy">What we keep, and your choices</h2>'),
    ];
    assert.deepEqual([...order].sort((x, y) => x - y), order);
    assert.doesNotMatch(html, /<details|One thing left|id="connect"|id="chatgpt"|class="cp-paste"/);
  });
});

describe("SU3 B: the sign-up page names no single AI", () => {
  test("GET /login: no 'for claude.ai'; it names the AIs as the next-step line does", async () => {
    const r = await open();
    r.app.accounts.setSpots(10);
    const html = await (await new Browser(r.origin).go("/login")).text();
    assert.doesNotMatch(html, /for claude\.ai/);
    assert.ok(html.includes('<p class="cp-eyebrow">Counterparts, memory for your AI</p>'));
    assert.ok(html.includes("This is the free hosted beta, for the AI you already use (claude.ai, ChatGPT…). New here?"));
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
    await connect(r, { browser, clientId: CLAUDE_AI_ID, signIn: async () => assert.fail("already signed in") });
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
