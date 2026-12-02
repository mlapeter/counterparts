/**
 * SU2 + NX1 (the 12-02 stranger walk: 8 of 16 hosted accounts never connected an AI), through the real doors:
 *   - GET /account with nothing connected leads with "One thing left: connect Counterparts to your AI", the claude.ai steps
 *     on the Plugins path (all tools Always allow except Delete a memory), the ChatGPT steps (which say it needs
 *     @Counterparts), a quiet dashboard link, and the settings below; connected, the page is as it was;
 *   - the sign-up page and "Check your email" say what comes next, the same for every address; the sign-up page
 *     links the privacy page;
 *   - POST /login: a sign-up's email (text and HTML) carries the next step and the site's #connect link; a sign-in's
 *     doesn't.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";

import { SETUP_INSTRUCTIONS } from "../src/pages.js";
import { tempRoot } from "./helpers.js";
import { Browser, connect, csrfOf, rig, signInByLink } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

const CLAUDE_AI_ID = "https://claude.ai/oauth/mcp-oauth-client-metadata";
const CLAUDE_AI_DOC = { client_id: CLAUDE_AI_ID, client_name: "Claude", redirect_uris: ["https://claude.ai/api/mcp/auth_callback"], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] };
const CONNECT = "https://counterparts.ai/claude-ai/#connect";
const NEXT = "Next: connect Counterparts to your AI (claude.ai, ChatGPT…). Your setup steps are on your account page.";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("su2");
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

describe("SU2: the account page with nothing connected", () => {
  test("leads with the one thing left and the steps; the dashboard is a quiet link; settings below; connected, today's layout", async () => {
    const r = await open();
    const browser = new Browser(r.origin);
    await signInByLink(r, browser, "new@example.com", r.app.accounts.createInvite().code, "/account");
    const html = await (await browser.go("/account")).text();

    const order = [
      at(html, "<h1>One thing left: connect Counterparts to your AI</h1>"),
      at(html, "<p>Connect an AI to use your memory.</p>"),
      at(html, "Signed in as <strong>new@example.com</strong>"),
      at(html, '<h2 id="setup">Setting it up in claude.ai</h2>'),
      at(html, "<h3>2. Add the connector</h3>"),
      at(html, 'open <a href="https://claude.ai/plugins">claude.ai/plugins</a>'),
      at(html, "<strong>Always allow</strong> except <strong>Delete a memory</strong>, which stays on <strong>Needs approval</strong>"),
      at(html, "<h3>5. Say hi</h3>"),
      at(html, '<details id="chatgpt"><summary>Using ChatGPT instead?</summary>'),
      at(html, '<a href="/dashboard/">your dashboard</a>'),
      at(html, "<h2>Connected AIs</h2>"),
      at(html, "<h2>Your day</h2>"),
      at(html, "<h2>Take your memory with you</h2>"),
      at(html, "<h2>Delete your account</h2>"),
      at(html, '<h2 id="privacy">What we keep, and your choices</h2>'),
    ];
    assert.deepEqual([...order].sort((x, y) => x - y), order);
    // The old path is only the fallback now, after the Plugins one; "every tool" no longer stands alone.
    assert.ok(at(html, "If your claude.ai has <strong>Customize &gt; Connectors</strong> instead") > at(html, "claude.ai/plugins"));
    assert.doesNotMatch(html, /go to <strong>Customize &gt; Connectors<\/strong>/);
    assert.doesNotMatch(html, /set every Counterparts tool to <strong>Always allow<\/strong>\./);
    // No primary dashboard button until something is connected.
    assert.doesNotMatch(html, /class="cp-button"|Open your dashboard/);
    assert.ok(html.includes('Once an AI is connected, <a href="/dashboard/">your dashboard</a> shows your memory as it keeps it.'));
    // Words that hold for a returning person who disconnected their last AI too.
    assert.doesNotMatch(html, /Your account is ready|starts keeping memories|it&rsquo;s empty/);
    // Signed in mid-connect in another browser (?from=elsewhere): no "one thing left", the reason instead.
    const elsewhere = await (await browser.go("/account?from=elsewhere")).text();
    assert.ok(elsewhere.includes("<h1>Your Counterparts account</h1>") && elsewhere.includes("go back to the browser where you started"));
    assert.doesNotMatch(elsewhere, /One thing left/);
    // The paste-in block is the current one, unchanged.
    assert.ok(html.includes(`<pre class="cp-paste" id="cp-instructions">${SETUP_INSTRUCTIONS.replace(/'/g, "&#39;")}</pre>`));
    assert.match(SETUP_INSTRUCTIONS, /^Always, in every conversation: I use Counterparts/);
    // ChatGPT: the same address, Add custom MCP server, and plainly that it needs @Counterparts.
    const gpt = html.slice(at(html, '<details id="chatgpt">'), at(html, "</details>"));
    assert.ok(gpt.includes(`<pre class="cp-paste" id="cp-mcp-chatgpt">${r.origin}/mcp</pre>`));
    assert.ok(gpt.includes("<p class=\"muted\">Works on ChatGPT&rsquo;s free plan, on the web.</p>"));
    assert.doesNotMatch(gpt, /\bPro\b|Plus|developer mode/i);
    assert.ok(gpt.includes("On the web (chatgpt.com), not the mobile app: open <a href=\"https://chatgpt.com/plugins\">chatgpt.com/plugins</a>, click <strong>+</strong> and choose <strong>Add custom MCP server</strong>. Name it exactly <strong>Counterparts</strong> and paste the same address:")); assert.ok(gpt.includes("If it asks how to sign in, choose <strong>OAuth</strong>. Accept the warning about custom servers, then click <strong>Create as a plugin</strong>."));
    assert.ok(gpt.includes("<strong>ChatGPT uses your memory only when you name it.</strong> Start a message with <strong>@Counterparts</strong>"));
    assert.doesNotMatch(html, /Gemini/);

    // Connected: today's layout, no steps, the dashboard button back.
    await connect(r, { browser, clientId: CLAUDE_AI_ID, signIn: async () => assert.fail("already signed in") });
    const connected = await (await browser.go("/account")).text();
    const order2 = [at(connected, "<h1>Your Counterparts account</h1>"), at(connected, "Signed in as"), at(connected, '<a class="cp-button" href="/dashboard/">Open your dashboard</a>'), at(connected, "<h2>Connected AIs</h2>"), at(connected, "<h2>Your day</h2>")];
    assert.deepEqual([...order2].sort((x, y) => x - y), order2);
    assert.doesNotMatch(connected, /One thing left|id="chatgpt"|class="cp-paste"/);
  });
});

describe("NX1: what comes next, before the account page", () => {
  test("the sign-up page says the next step and links privacy; 'Check your email' says the next step, the same for every address", async () => {
    const r = await open();
    // While full, the page says so instead (the line would be for nobody new); spots are public, so this leaks nothing.
    const full = await (await new Browser(r.origin).go("/login")).text();
    assert.match(full, /Hosted is full for now/);
    assert.ok(!full.includes(NEXT));
    r.app.accounts.setSpots(10);
    const browser = new Browser(r.origin);
    const login = await (await browser.go("/login")).text();
    assert.ok(login.includes(`<p class="muted">${NEXT}</p>`));
    assert.ok(login.includes('<a href="https://counterparts.ai/privacy/#hosted">Privacy: what we keep</a>'));
    const sentNew = await (await browser.form("/login", { csrf: csrfOf(login), email: "brand-new@example.com", invite: "", tz: "UTC", next: "/account" })).text();
    assert.match(sentNew, /<h1>Check your email<\/h1>/);
    assert.ok(sentNew.includes(`<p class="muted">${NEXT}</p>`));
    // A second address, with an account already: the same line (the page says nothing of who has one).
    await signInByLink(r, new Browser(r.origin), "member@example.com", r.app.accounts.createInvite().code, "/account");
    const other = new Browser(r.origin);
    const login2 = await (await other.go("/login")).text();
    const sentMember = await (await other.form("/login", { csrf: csrfOf(login2), email: "member@example.com", invite: "", tz: "UTC", next: "/account" })).text();
    assert.ok(sentMember.includes(`<p class="muted">${NEXT}</p>`));
  });

  test("while full, POST /login with a new address and no invite: 'Hosted is full', and no next-step line", async () => {
    const r = await open();
    assert.equal(r.app.accounts.spots().left, 0, "the rig starts full");
    const browser = new Browser(r.origin);
    const login = await (await browser.go("/login")).text();
    const sent = await (await browser.form("/login", { csrf: csrfOf(login), email: "stranger@example.com", invite: "", tz: "UTC", next: "/account" })).text();
    assert.match(sent, /<h1>Check your email<\/h1>/);
    assert.match(sent, /Hosted is full for now/);
    assert.ok(!sent.includes(NEXT) && !sent.includes("Next: connect"));
  });

  test("mid-connect (next is an Allow page): no next-step line on the sign-up page, 'Check your email' or the sign-up email", async () => {
    const r = await open();
    r.app.accounts.setSpots(10);
    const browser = new Browser(r.origin);
    const next = "/oauth/allow/abc";
    const login = await (await browser.go(`/login?next=${encodeURIComponent(next)}`)).text();
    assert.ok(!login.includes("Next: connect"));
    assert.ok(login.includes("https://counterparts.ai/privacy/#hosted"), "the privacy link stays");
    const sent = await (await browser.form("/login", { csrf: csrfOf(login), email: "connecting@example.com", invite: "", tz: "UTC", next })).text();
    assert.match(sent, /<h1>Check your email<\/h1>/);
    assert.ok(!sent.includes("Next: connect"));
    const mail = r.mail.sent.at(-1)!;
    assert.equal(mail.subject, "Finish signing up for Counterparts");
    assert.ok(!mail.text.includes("Next: connect") && !mail.html!.includes("Next: connect") && !mail.text.includes(CONNECT));
  });

  test("POST /login: a sign-up's email, text and HTML, says what comes next and links #connect; a sign-in's doesn't", async () => {
    const r = await open();
    r.app.accounts.setSpots(10);
    const ask = async (email: string, invite: string) => {
      const browser = new Browser(r.origin);
      const form = await (await browser.go("/login")).text();
      await browser.form("/login", { csrf: csrfOf(form), email, invite, tz: "UTC", next: "/account" });
      return { browser, mail: r.mail.sent.at(-1)! };
    };
    const { browser, mail } = await ask("fresh@example.com", r.app.accounts.createInvite().code);
    assert.equal(mail.subject, "Finish signing up for Counterparts");
    const words = "Next: connect Counterparts to your AI (claude.ai, ChatGPT...). Your setup steps are on your account page once you're in, and here:";
    // Text: after the code, before the warning; the sign-in link is still the first URL.
    assert.ok(mail.text.includes(`${words} ${CONNECT}\n\nIf you didn't ask`));
    assert.ok(mail.text.indexOf("in that same browser:") < mail.text.indexOf(words));
    assert.ok(/https?:\/\/\S+/.exec(mail.text)![0].startsWith(`${r.origin}/login/link?token=`));
    // HTML: the same words and the link, exactly.
    assert.ok(mail.html!.includes(`Next: connect Counterparts to your AI (claude.ai, ChatGPT...). Your setup steps are on your account page once you&#39;re in, and here: <a href="${CONNECT}" target="_blank"`));
    assert.ok(mail.html!.includes(`>${CONNECT}</a>`));
    // Signing up through it still works and lands on the account page.
    const link = /https?:\/\/\S+/.exec(mail.text)![0];
    const opened = await (await browser.go(link)).text();
    const pressed = await browser.form("/login/link", { csrf: csrfOf(opened), token: new URL(link).searchParams.get("token")!, next: "/account" });
    assert.equal(pressed.headers.get("location"), "/account");

    const back = await ask("fresh@example.com", "");
    assert.equal(back.mail.subject, "Your Counterparts sign-in link");
    assert.ok(!back.mail.text.includes("Next: connect") && !back.mail.html!.includes("Next: connect"));
    assert.ok(!back.mail.text.includes(CONNECT) && !back.mail.html!.includes(CONNECT));
  });
});
