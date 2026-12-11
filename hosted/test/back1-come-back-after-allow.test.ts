/**
 * BACK1 (12-11, Mike's own claude.ai walk): after the sign-in and Allow the person lands back in the AI and nothing said
 * the last steps are on the account page. Through the real doors (createApp on a socket, cookie jars, mail in memory, a
 * temp root per test):
 *   - /account: the links in the connect steps that leave for the AI open in a new tab, and the step that sends the
 *     person to Allow says to keep this page open (claude.ai, ChatGPT, Gemini), and the reconnect lines open a new tab too;
 *   - the Allow page: one line just above the Allow button says to go back to the account page after Allow, with its link.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";

import * as oauth from "oauth4webapi";

import { RECONNECT_CLAUDE_HTML } from "../src/pages.js";
import { tempRoot } from "./helpers.js";
import { Browser, CALLBACK, csrfOf, insecure, rig, signInByLink } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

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
    assert.ok(claude.includes(`<p>Sign in with your email if it asks, then click <strong>Allow</strong>.</p>\n${KEEP_OPEN}`));
    assert.ok(claude.indexOf(KEEP_OPEN) < claude.indexOf("Let Claude use it without asking"), "under step 1");
    // The phone line follows the keep-open paragraph, muted, still under step 1; no Free-plan limit, no phone-app claim.
    const PHONE = '<p class="muted">On a phone? Add the connector from a computer, in claude.ai in a browser. On a Team or Enterprise plan, an owner adds it first; then you click <strong>Connect</strong>.</p>';
    assert.ok(claude.includes(`${KEEP_OPEN}\n${PHONE}`));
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

  test("the Allow page: one line just above Allow sends the person back to the account page", async () => {
    const r = await open();
    const reg = await fetch(`${r.origin}/oauth/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ redirect_uris: [CALLBACK], client_name: "Claude" }) });
    assert.equal(reg.status, 201);
    const clientId = String(((await reg.json()) as Record<string, unknown>)["client_id"]);
    const issuer = new URL(r.origin);
    const as = await oauth.processDiscoveryResponse(issuer, await oauth.discoveryRequest(issuer, { algorithm: "oauth2", ...insecure }));
    const authz = new URL(as.authorization_endpoint!);
    authz.search = new URLSearchParams({
      client_id: clientId,
      redirect_uri: CALLBACK,
      response_type: "code",
      scope: "memory",
      resource: `${r.origin}/mcp`,
      code_challenge: await oauth.calculatePKCECodeChallenge(oauth.generateRandomCodeVerifier()),
      code_challenge_method: "S256",
      state: "s",
    }).toString();
    const b = new Browser(r.origin);
    const res = await b.go(authz.toString());
    assert.equal(res.status, 303);
    const allowPath = new URL(res.headers.get("location")!, r.origin).pathname;
    await signInByLink(r, b, "allow@example.com", r.app.accounts.createInvite().code, allowPath);
    const page = await b.go(allowPath);
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.ok(csrfOf(html) !== "");
    const host = r.origin.replace(/^https?:\/\//, "");
    const line = `<p>After you click <strong>Allow</strong>, go back to your Counterparts account page (<a href="${r.origin}/account" target="_blank" rel="noopener">${host}/account</a>) for the last steps.</p>`;
    assert.ok(html.includes(`</p>\n${line}\n<button type="submit" name="decision" value="allow">Allow</button>`), html);
    // Inside the form (so it is read before pressing Allow), and the form still posts to this sign-in only.
    assert.ok(html.indexOf("<form") < html.indexOf(line) && html.indexOf(line) < html.indexOf('value="allow"'));
  });
});
