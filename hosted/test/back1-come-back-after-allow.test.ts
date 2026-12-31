/**
 * BACK1 (12-11, Mike's own claude.ai walk): after the sign-in and Allow the person lands back in the AI and nothing said
 * the last steps are on the account page. Through the real doors (createApp on a socket, cookie jars, mail in memory, a
 * temp root per test):
 *   - /account: the links in the connect steps that leave for the AI open in a new tab, and the step that sends the
 *     person to Allow says to keep this page open (claude.ai, ChatGPT, Gemini), and the reconnect lines open a new tab too;
 *   - the Allow page: on a first connect from claude.ai, ChatGPT or Gemini, one line just above the Allow button says to go back
 *     to the page they came from (no link); none for Claude Code, an unknown app, or someone with a live connection.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, test } from "node:test";

import * as oauth from "oauth4webapi";

import { ARRIVAL_WORDS } from "../src/oauth.js";
import { RECONNECT_CLAUDE_HTML } from "../src/pages.js";
import { pressLink, tempRoot } from "./helpers.js";
import { Browser, CALLBACK, CLAUDE_CODE_CIMD, CLAUDE_CODE_CIMD_URL, connect, csrfOf, insecure, rig, signInByLink } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

const CLAUDE_AI_ID = "https://claude.ai/oauth/mcp-oauth-client-metadata";
const CLAUDE_AI_DOC = { client_id: CLAUDE_AI_ID, client_name: "Claude", redirect_uris: [CALLBACK], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] };
const CHATGPT = JSON.parse(readFileSync(new URL("./fixtures/chatgpt-client.json", import.meta.url), "utf8")) as Record<string, unknown> & { client_id: string; redirect_uris: string[] };

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("back1");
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
  return r;
}

const KEEP_OPEN = "<p><strong>Keep this page open:</strong> after you click <strong>Allow</strong>, come back here for the next steps.</p>";
/** claude.ai's: one more press finishes the connect, on the page after Allow. Its button's own name, so the two can't drift. */
const KEEP_OPEN_CLAUDE = `<p><strong>Keep this page open:</strong> after you click <strong>Allow</strong>, if you see <strong>${ARRIVAL_WORDS.button}</strong>, press it to finish. Then come back here for the next steps.</p>`;
const section = (html: string, id: string): string => {
  const from = html.indexOf(`<section class="cp-wiz" id="${id}">`);
  assert.ok(from >= 0, id);
  return html.slice(from, html.indexOf("</section>", from));
};

describe("BACK1: come back after Allow", () => {
  test("/account: external links open in a new tab and the Allow step says to keep the page open, for each AI", async () => {
    const r = await open();
    const b = new Browser(r.origin);
    await signInByLink(r, b, "back1@example.com", r.app.accounts.createInvite().code, "/account");
    const html = await (await b.go("/account")).text();

    const claude = section(html, "setup");
    assert.ok(claude.includes('<a href="https://claude.ai/plugins" target="_blank" rel="noopener">claude.ai/plugins</a>, click <strong>Add</strong>'));
    // ONB (12-16): step 1 ends by naming where Counterparts is after Allow.
    assert.ok(claude.includes(`<p>Sign in with your email if it asks, then click <strong>Allow</strong>. Then click <strong>Counterparts Memory</strong> under <strong>Your plugins</strong>.</p>\n${KEEP_OPEN_CLAUDE}`));
    assert.ok(claude.indexOf(KEEP_OPEN_CLAUDE) < claude.indexOf("Let Claude use it without asking"), "under step 1");
    // The phone line follows the keep-open paragraph, muted, still under step 1; no Free-plan limit, no phone-app claim.
    const PHONE = '<p class="muted">On a phone? Add the connector from a computer, in claude.ai in a browser. On a Team or Enterprise plan, an owner adds it first; then you click <strong>Connect</strong>.</p>';
    assert.ok(claude.includes(`${KEEP_OPEN_CLAUDE}\n${PHONE}`));
    assert.ok(claude.indexOf(PHONE) < claude.indexOf("Let Claude use it without asking"), "phone line under step 1");
    assert.equal(html.split("On a phone?").length - 1, 1, "claude.ai step 1 only");
    assert.equal(claude.split("Team or Enterprise").length - 1, 1, "the Team/Enterprise point once on the step");
    assert.ok(claude.includes('<a href="https://claude.ai/plugins" target="_blank" rel="noopener">claude.ai/plugins</a>, click <strong>Reconnect</strong>'));

    const gpt = section(html, "chatgpt");
    assert.ok(gpt.includes('<a href="https://chatgpt.com/plugins" target="_blank" rel="noopener">chatgpt.com/plugins</a>'));
    assert.ok(gpt.includes(KEEP_OPEN));
    assert.ok(gpt.indexOf(KEEP_OPEN) < gpt.indexOf("Tell ChatGPT to use it"), "under step 1");

    const gem = section(html, "gemini");
    assert.ok(gem.includes('<a href="https://gemini.google.com/" target="_blank" rel="noopener">Gemini</a>, open'));
    assert.ok(gem.includes(`then click <strong>Allow</strong>.</p>\n${KEEP_OPEN}`), "under the Allow step");
    assert.ok(gem.includes('<a href="https://gemini.google.com/customize/connectors" target="_blank" rel="noopener">'));

    // Nothing else in the three sections leaves for another site without a new tab (the final "say hi" buttons end the steps).
    for (const [name, sec] of [["claude", claude], ["chatgpt", gpt], ["gemini", gem]] as const) {
      for (const m of sec.matchAll(/<a href="(https:[^"]+)"([^>]*)>/g)) {
        if (m[0].includes('class="cp-button"')) continue;
        assert.match(m[2]!, /target="_blank" rel="noopener"/, `${name}: ${m[1]!}`);
      }
    }
    assert.ok(RECONNECT_CLAUDE_HTML.includes('target="_blank" rel="noopener"'));
  });

  test("/account claude.ai steps follow what claude.ai shows (Mike's walk 12-11): the name is filled in, group dropdowns, Save changes", async () => {
    const r = await open();
    const b = new Browser(r.origin);
    await signInByLink(r, b, "walk@example.com", r.app.accounts.createInvite().code, "/account");
    const claude = section(await (await b.go("/account")).text(), "setup");
    // Step 1 (DIR1, 12-20; the walk: its button is Add): Claude's directory listing first (Add), then Allow; adding it by address is the fold's
    // fallback: paste, Continue, the name filled in, Add. No "Name it" for claude.ai; the Reconnect text still names the connector.
    assert.ok(claude.includes('<p>Open <a href="https://claude.ai/directory/counterparts-memory" target="_blank" rel="noopener">Counterparts Memory in Claude&rsquo;s directory</a> and click <strong>Add</strong>.</p>'));
    assert.ok(claude.indexOf("Counterparts Memory") < claude.indexOf("then click <strong>Allow</strong>"));
    assert.ok(claude.indexOf("then click <strong>Allow</strong>") < claude.indexOf("Can’t connect from the directory?"), "the custom connector is the fallback, after");
    assert.ok(claude.includes("then <strong>Add custom connector</strong>. Paste this address, then click <strong>Continue</strong>:</p>"));
    assert.ok(claude.includes("claude.ai fills in the name <strong>Counterparts</strong> itself, and lists it under <strong>Your plugins</strong> by that name. Click <strong>Add</strong>."));
    assert.doesNotMatch(claude, /Name it/);
    assert.ok(claude.indexOf("Continue") < claude.indexOf("fills in the name"));
    assert.ok(claude.includes("click <strong>Reconnect</strong> beside Counterparts"));
    // Step 2: everything starts at Needs approval; both group dropdowns to Always allow, then Delete a memory back.
    assert.ok(claude.includes("every tool starts at <strong>Needs approval</strong>. Set both group dropdowns, <strong>Read-only tools</strong> and <strong>Write/delete tools</strong>, to <strong>Always allow</strong>. Then set <strong>Delete a memory</strong> back to <strong>Needs approval</strong>."));
    assert.doesNotMatch(claude, /set every tool to/);
    // Step 3: Save changes, after the paste box.
    const box = claude.indexOf('id="cp-instructions"');
    assert.ok(box > 0 && claude.indexOf("<p>Then click <strong>Save changes</strong>. The button only appears once you have pasted.</p>") > box);
  });

  test("the page's CSP and scripts leave a target=_blank link alone", async () => {
    const r = await open();
    const b = new Browser(r.origin);
    await signInByLink(r, b, "csp@example.com", r.app.accounts.createInvite().code, "/account");
    const res = await b.go("/account");
    const csp = res.headers.get("content-security-policy") ?? "";
    assert.doesNotMatch(csp, /navigate-to/);
    const html = await res.text();
    // The one click handler on links is the AI tabs', which acts on the in-page `#` links of `.cp-tabs` only.
    assert.match(html, /t\.addEventListener\("click"/);
    assert.ok(html.includes('<nav class="cp-tabs"'));
  });

  /** `signInByLink`, with the site's `land` on the form when one is given (SA1). */
  async function signUpVia(r: Rig, b: Browser, email: string, invite: string, next: string, land: string | null): Promise<void> {
    if (land === null) {
      await signInByLink(r, b, email, invite, next);
      return;
    }
    const form = await (await b.go(`/login?next=${encodeURIComponent(next)}&land=${encodeURIComponent(land)}`)).text();
    const before = r.mail.sent.length;
    await b.form("/login", { csrf: csrfOf(form), email, invite, tz: "America/Denver", next, land });
    assert.equal(r.mail.sent.length, before + 1, "a link was mailed");
    await pressLink(b, /https?:\/\/\S+/.exec(r.mail.sent.at(-1)!.text)![0]);
  }

  /** An app starts a sign-in in `b` (signed in as `email` by the way); the Allow page's HTML, the browser at its door. */
  async function allowHtml(r: Rig, b: Browser, o: { clientId?: string; redirectUri: string; email: string; invite?: string; land?: string | null }): Promise<string> {
    let clientId = o.clientId;
    if (clientId === undefined) {
      const reg = await fetch(`${r.origin}/oauth/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ redirect_uris: [o.redirectUri], client_name: "Claude" }) });
      assert.equal(reg.status, 201);
      clientId = String(((await reg.json()) as Record<string, unknown>)["client_id"]);
    }
    const issuer = new URL(r.origin);
    const as = await oauth.processDiscoveryResponse(issuer, await oauth.discoveryRequest(issuer, { algorithm: "oauth2", ...insecure }));
    const authz = new URL(as.authorization_endpoint!);
    authz.search = new URLSearchParams({
      client_id: clientId,
      redirect_uri: o.redirectUri,
      response_type: "code",
      scope: "memory",
      resource: `${r.origin}/mcp`,
      code_challenge: await oauth.calculatePKCECodeChallenge(oauth.generateRandomCodeVerifier()),
      code_challenge_method: "S256",
      state: "s",
    }).toString();
    const res = await b.go(authz.toString());
    assert.equal(res.status, 303);
    const allowPath = new URL(res.headers.get("location")!, r.origin).pathname;
    const first = await b.go(allowPath);
    // A site sign-up by default (the site's links to /login carry `land`); DIR3's directory arrival passes land: null.
    if (first.status === 303) await signUpVia(r, b, o.email, o.invite ?? "", allowPath, o.land === undefined ? "/claude-ai/" : o.land);
    const page = await b.go(allowPath);
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.ok(csrfOf(html) !== "");
    return html;
  }

  const LINE = "<p>After you click <strong>Allow</strong>, go back to the Counterparts page you came from for the next steps.</p>";

  test("the Allow page, first connect from claude.ai: one line just above Allow, pointing at the page they came from, no link", async () => {
    const r = await open();
    r.cimd.set(CLAUDE_AI_ID, CLAUDE_AI_DOC);
    const b = new Browser(r.origin);
    const html = await allowHtml(r, b, { clientId: CLAUDE_AI_ID, redirectUri: CALLBACK, email: "allow@example.com", invite: r.app.accounts.createInvite().code });
    assert.ok(html.includes(`</p>\n${LINE}\n<button type="submit" name="decision" value="allow">Allow</button>`), html);
    // Inside the form (read before pressing Allow), and no link to /account (it would show the connected view, no steps).
    assert.ok(html.indexOf("<form") < html.indexOf(LINE) && html.indexOf(LINE) < html.indexOf('value="allow"'));
    assert.doesNotMatch(html.slice(html.indexOf("<form")), /href="[^"]*\/account/);
  });

  test("the Allow page, first connect from ChatGPT: the line", async () => {
    const r = await open();
    r.cimd.set(CHATGPT.client_id, CHATGPT);
    // No site sign-up (`land`): a ChatGPT connect keeps the line all the same (DIR3 changes claude.ai's only).
    const html = await allowHtml(r, new Browser(r.origin), { clientId: CHATGPT.client_id, redirectUri: CHATGPT.redirect_uris[0]!, email: "gpt@example.com", invite: r.app.accounts.createInvite().code, land: null });
    assert.ok(html.includes(LINE));
  });

  test("the Allow page, no line: Claude Code, an app we don't know, and a Reconnect by someone with a live connection", async () => {
    const r = await open();
    r.cimd.set(CLAUDE_CODE_CIMD_URL, CLAUDE_CODE_CIMD);
    r.cimd.set(CLAUDE_AI_ID, CLAUDE_AI_DOC);
    // Claude Code (connectionKind says "claude", but it has no steps page): a first connect, no line.
    const code = await allowHtml(r, new Browser(r.origin), { clientId: CLAUDE_CODE_CIMD_URL, redirectUri: "http://localhost/callback", email: "cc@example.com", invite: r.app.accounts.createInvite().code });
    assert.ok(code.includes("send you back to an app on this computer"), "the Claude Code (loopback) Allow page");
    assert.ok(!code.includes("go back to the Counterparts page"));
    // A registered app that no check knows (DCR, named "Claude" by itself): no line.
    const dcr = await allowHtml(r, new Browser(r.origin), { redirectUri: CALLBACK, email: "dcr@example.com", invite: r.app.accounts.createInvite().code });
    assert.ok(!dcr.includes("go back to the Counterparts page"));
    // Someone with a live connection adding a second AI (the same shape as a Reconnect: /account is then the connected view,
    // with no steps): no line, though ChatGPT is a known AI.
    r.cimd.set(CHATGPT.client_id, CHATGPT);
    const done = await connect(r, { clientId: CLAUDE_AI_ID, email: "live@example.com", invite: r.app.accounts.createInvite().code });
    const again = await allowHtml(r, done.browser, { clientId: CHATGPT.client_id, redirectUri: CHATGPT.redirect_uris[0]!, email: "live@example.com" });
    assert.match(again, /<h1>Connect chatgpt.com/);
    assert.ok(!again.includes("go back to the Counterparts page"));
  });
});
