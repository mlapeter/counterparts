/**
 * DIR1 ARRIVAL (2026-12-20): someone who clicks Connect in Claude's directory signs up inside the OAuth sign-in and
 * lands back in claude.ai. Through the real doors (createApp on a socket, cookie jars, the real OAuth sign-in and
 * Allow, the real `/mcp` calls, the real welcome composer, the real funnel over the control files; mail in memory; a
 * temp root per test):
 *   - the page after Allow: for a claude.ai connect whose account hasn't finished setup, steps 2 and 3 in view (the
 *     account page's own words), no refresh, and "Done, take me back to Claude" finishes the connect; closing it
 *     leaves nothing working; finished accounts, ChatGPT and Claude Code get the usual hand-back;
 *   - /account keeps the steps through a wake and folds them at the first remember that lands, or at "Done";
 *   - the funnel counts sign-ups by where they came from, as counts.
 * Every name and address is invented.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import * as oauth from "oauth4webapi";

import { NUDGE_AFTER_MS } from "../src/accounts.js";
import type { AppOptions } from "../src/app.js";
import { funnelCommand } from "../src/funnel.js";
import { ARRIVAL_WORDS } from "../src/oauth.js";
import { CLAUDE_INSTRUCTIONS_STEP, CLAUDE_PERMISSIONS_STEP, SETUP_DONE_WORDS, SETUP_INSTRUCTIONS } from "../src/pages.js";
import { escapeHtml } from "../src/web.js";
import { pressLink, refreshTarget, rpc, tempRoot } from "./helpers.js";
import { Browser, CALLBACK, CLAUDE_CODE_CIMD, CLAUDE_CODE_CIMD_URL, arrivalTarget, bearer, connect, csrfOf, firstCall, insecure, rig } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

const CLAUDE_AI_ID = "https://claude.ai/oauth/mcp-oauth-client-metadata";
const CLAUDE_AI_DOC = { client_id: CLAUDE_AI_ID, client_name: "Claude", redirect_uris: [CALLBACK], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] };
const CHATGPT = JSON.parse(readFileSync(new URL("./fixtures/chatgpt-client.json", import.meta.url), "utf8")) as Record<string, unknown> & { client_id: string; redirect_uris: string[] };

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("dir1-arrival");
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

async function open(extra: Partial<AppOptions> = {}): Promise<Rig> {
  const r = await rig(tmp.root, { onboardingMail: true, cookieKeys: ["k".repeat(40)], ...extra });
  closers.push(() => r.close());
  r.cimd.set(CLAUDE_AI_ID, CLAUDE_AI_DOC);
  r.cimd.set(CHATGPT.client_id, CHATGPT);
  r.cimd.set(CLAUDE_CODE_CIMD_URL, CLAUDE_CODE_CIMD);
  return r;
}

interface Pending {
  as: oauth.AuthorizationServer;
  verifier: string;
  allowPath: string;
}

/** claude.ai starts a sign-in; the person, signed out, signs up by the emailed link (with the site's `land`, or none: the directory). */
async function signUpInsideConnect(r: Rig, b: Browser, email: string, land: string | null): Promise<Pending> {
  const issuer = new URL(r.origin);
  const as = await oauth.processDiscoveryResponse(issuer, await oauth.discoveryRequest(issuer, { algorithm: "oauth2", ...insecure }));
  const verifier = oauth.generateRandomCodeVerifier();
  const authz = new URL(as.authorization_endpoint!);
  authz.search = new URLSearchParams({
    client_id: CLAUDE_AI_ID,
    redirect_uri: CALLBACK,
    response_type: "code",
    scope: "memory",
    resource: `${r.origin}/mcp`,
    code_challenge: await oauth.calculatePKCECodeChallenge(verifier),
    code_challenge_method: "S256",
    state: "s",
  }).toString();
  const res = await b.go(authz.toString());
  assert.equal(res.status, 303);
  const allowPath = new URL(res.headers.get("location")!, r.origin).pathname;
  assert.equal((await b.go(allowPath)).status, 303, "signed out: to the sign-in");
  const query = `next=${encodeURIComponent(allowPath)}${land === null ? "" : `&land=${encodeURIComponent(land)}`}`;
  const form = await (await b.go(`/login?${query}`)).text();
  const before = r.mail.sent.length;
  await b.form("/login", { csrf: csrfOf(form), email, invite: r.app.accounts.createInvite().code, tz: "UTC", next: allowPath, ...(land === null ? {} : { land }) });
  assert.equal(r.mail.sent.length, before + 1, "a link was mailed");
  await pressLink(b, /https?:\/\/\S+/.exec(r.mail.sent.at(-1)!.text)![0]);
  return { as, verifier, allowPath };
}

/** Press Allow on the pending sign-in's page; the answer as it came. */
async function pressAllow(b: Browser, p: Pending): Promise<Response> {
  const page = await b.go(p.allowPath);
  assert.equal(page.status, 200);
  return b.form(p.allowPath, { csrf: csrfOf(await page.text()), decision: "allow" });
}

/** From the library's resume on to claude.ai's callback, and the code exchanged: the connect finished. */
async function finish(r: Rig, b: Browser, p: Pending, resume: string): Promise<string> {
  let res = await b.go(resume);
  let loc = new URL(r.origin);
  for (let i = 0; i < 5 && res.status === 303; i++) {
    loc = new URL(res.headers.get("location")!, r.origin);
    if (loc.origin === new URL(CALLBACK).origin) break;
    res = await b.go(loc.toString());
  }
  assert.equal(loc.origin + loc.pathname, CALLBACK, `ended at ${loc.toString()}`);
  const client: oauth.Client = { client_id: CLAUDE_AI_ID, token_endpoint_auth_method: "none" };
  const params = oauth.validateAuthResponse(p.as, client, loc, "s");
  const tokens = await oauth.processAuthorizationCodeResponse(
    p.as,
    client,
    await oauth.authorizationCodeGrantRequest(p.as, client, oauth.None(), params, CALLBACK, p.verifier, { additionalParameters: { resource: `${r.origin}/mcp` }, ...insecure }),
  );
  return tokens.access_token;
}

describe("DIR1: the page after Allow", () => {
  test("a directory sign-up: steps 2 and 3 in view, the account page's words, no refresh; its button finishes the connect", async () => {
    const r = await open();
    const b = new Browser(r.origin);
    const p = await signUpInsideConnect(r, b, "wren@example.com", null);
    const answer = await pressAllow(b, p);
    assert.equal(answer.status, 200);
    const html = await answer.text();
    assert.equal(refreshTarget(html), null, "no refresh: the person reads it first");
    assert.ok(html.includes(`<h1>${escapeHtml(ARRIVAL_WORDS.heading)}</h1>`));
    // The very same step text as /account's wizard (no fork): the paste block with its Copy button, and Always allow.
    assert.ok(html.includes(CLAUDE_INSTRUCTIONS_STEP.body) && html.includes(CLAUDE_PERMISSIONS_STEP.body));
    assert.ok(html.includes(escapeHtml(SETUP_INSTRUCTIONS)) && html.includes('data-copy="cp-instructions"'));
    assert.ok(html.includes("<strong>Always allow</strong>"));
    assert.match(html, /<script nonce="[^"]+">document\.querySelectorAll\("button\[data-copy\]"\)/, "the Copy button works");
    assert.ok(answer.headers.get("content-security-policy")?.includes("form-action 'self'"));
    const to = arrivalTarget(html);
    assert.ok(to !== null && to.startsWith(`${r.origin}/oauth/authorize/`), `the button goes to the library's resume: ${String(to)}`);
    assert.ok(html.indexOf(ARRIVAL_WORDS.button) > html.indexOf(CLAUDE_PERMISSIONS_STEP.body), "the button comes after the steps");
    // Nothing works until the button: the grant has no token.
    const personId = r.app.accounts.personByIdentity("email", "wren@example.com")!;
    assert.equal((await r.app.oauth.connections.list(personId)).filter((c) => c.active).length, 0);
    const access = await finish(r, b, p, to!);
    assert.equal((await rpc(`${r.origin}/mcp`, "tools/list", {}, bearer(access))).status, 200);
    assert.equal((await r.app.oauth.connections.list(personId)).filter((c) => c.active).length, 1);
    // /account, first visit: the steps unfolded, opened after Allow (FIN1's page), with the Done form.
    const account = await (await b.go("/account")).text();
    assert.match(account, /<h1>Finish setting up<\/h1>/);
    assert.ok(account.includes('<section class="cp-wiz" id="setup" data-from="1">'));
    assert.ok(account.includes(escapeHtml(SETUP_DONE_WORDS.button)));
  });

  test("closed without the button: nothing is left half-connected (the account page has the setup steps from the start)", async () => {
    const r = await open();
    const b = new Browser(r.origin);
    const p = await signUpInsideConnect(r, b, "closed@example.com", null);
    assert.ok(arrivalTarget(await (await pressAllow(b, p)).text()) !== null);
    const account = await (await b.go("/account")).text();
    assert.match(account, /<h1>Connect your AI<\/h1>/);
    assert.doesNotMatch(account, /Finish setting up/);
  });

  test("a site sign-up inside a claude.ai connect gets the page too (setup isn't finished)", async () => {
    const r = await open();
    const b = new Browser(r.origin);
    const p = await signUpInsideConnect(r, b, "site@example.com", "/claude-ai/");
    assert.ok(arrivalTarget(await (await pressAllow(b, p)).text()) !== null);
  });

  test("the usual hand-back: an account whose setup is done, ChatGPT, and Claude Code", async () => {
    const r = await open();
    // Done: connect once (through the page), remember once, then connect claude.ai again.
    const c = await connect(r, { clientId: CLAUDE_AI_ID, email: "done@example.com", invite: r.app.accounts.createInvite().code });
    await firstCall(r, c);
    const again = new Browser(r.origin);
    const p = await signUpInsideConnect(r, again, "done@example.com", null);
    const html = await (await pressAllow(again, p)).text();
    assert.equal(arrivalTarget(html), null);
    assert.ok(refreshTarget(html) !== null, "the usual refresh");
    // ChatGPT and Claude Code connect end to end with the usual hand-back (the rig follows a refresh or this page).
    for (const [clientId, redirectUri, email] of [
      [CHATGPT.client_id, CHATGPT.redirect_uris[0]!, "gpt@example.com"],
      [CLAUDE_CODE_CIMD_URL, "http://127.0.0.1/callback", "code@example.com"],
    ] as const) {
      const b = new Browser(r.origin);
      let saw = "";
      const orig = b.form.bind(b);
      b.form = async (target, fields) => {
        const res = await orig(target, fields);
        if (fields["decision"] === "allow") saw = await res.clone().text();
        return res;
      };
      await connect(r, { clientId, redirectUri, browser: b, email, invite: r.app.accounts.createInvite().code });
      assert.equal(arrivalTarget(saw), null, `${email}: no arrival page`);
    }
  });
});

describe("DIR1: the day-two nudge and the page after Allow", () => {
  const NUDGE = "Your Counterparts memory is still empty";
  const HOUR = 60 * 60 * 1000;
  test("closed without the button: the nudge still comes; finished through it: settled, as any connect", async () => {
    const clock = { t: Math.floor(Date.now() / HOUR) * HOUR + 60_000 };
    const r = await open({ now: () => clock.t });
    const closed = new Browser(r.origin);
    const p1 = await signUpInsideConnect(r, closed, "left@example.com", null);
    assert.ok(arrivalTarget(await (await pressAllow(closed, p1)).text()) !== null);
    const done = new Browser(r.origin);
    const p2 = await signUpInsideConnect(r, done, "back@example.com", null);
    await finish(r, done, p2, arrivalTarget(await (await pressAllow(done, p2)).text())!);
    assert.equal(r.app.accounts.onboardMail(r.app.accounts.personByIdentity("email", "back@example.com")!), "done", "settled at the code");
    clock.t += NUDGE_AFTER_MS + HOUR;
    await r.app.sendDueNudges();
    assert.deepEqual(r.mail.sent.filter((m) => m.subject === NUDGE).map((m) => m.to), ["left@example.com"]);
  });
});

describe("DIR1: /account keeps the steps until the first remember, or Done", () => {
  test("a wake alone keeps them; the first remember through /mcp folds them", async () => {
    const r = await open();
    const c = await connect(r, { clientId: CLAUDE_AI_ID, email: "kept@example.com", invite: r.app.accounts.createInvite().code });
    const woke = await rpc(`${r.origin}/mcp`, "tools/call", { name: "wake", arguments: {} }, bearer(c.access));
    assert.equal(woke.status, 200);
    assert.match(await (await c.browser.go("/account")).text(), /<h1>Finish setting up<\/h1>/, "a wake, nothing kept");
    await firstCall(r, c);
    assert.match(await (await c.browser.go("/account")).text(), /<h1>Your account<\/h1>/);
    assert.equal(r.app.accounts.setupDone(r.app.accounts.personByIdentity("email", "kept@example.com")!), true);
  });

  test("Done folds them for good; without its form's token it does nothing", async () => {
    const r = await open();
    const c = await connect(r, { clientId: CLAUDE_AI_ID, email: "press@example.com", invite: r.app.accounts.createInvite().code });
    const html = await (await c.browser.go("/account")).text();
    const form = /<form method="post" action="\/account\/setup-done"[\s\S]*?<\/form>/.exec(html)![0];
    const forged = await c.browser.form("/account/setup-done", { csrf: "nope" });
    assert.equal(forged.status, 403);
    assert.match(await (await c.browser.go("/account")).text(), /<h1>Finish setting up<\/h1>/);
    const done = await c.browser.form("/account/setup-done", { csrf: csrfOf(form) });
    assert.equal(done.status, 303);
    assert.equal(done.headers.get("location"), "/dashboard/");
    assert.match(await (await c.browser.go("/account")).text(), /<h1>Your account<\/h1>/);
    assert.doesNotMatch(await (await c.browser.go("/dashboard/")).text(), /counterparts-setup/);
  });

  test("step 1 leads with the directory; adding by address is the fallback in the fold", async () => {
    const r = await open();
    const b = new Browser(r.origin);
    const p = await signUpInsideConnect(r, b, "plain@example.com", "/claude-ai/");
    void p;
    const html = await (await b.go("/account")).text();
    const setup = html.slice(html.indexOf('<section class="cp-wiz" id="setup">'));
    const lead = setup.indexOf("search for <strong>Counterparts Memory</strong>");
    const fallback = setup.indexOf("Add custom connector");
    assert.ok(lead > 0 && fallback > lead, "directory first, custom connector after");
    assert.ok(setup.indexOf("<summary>Not in your search?</summary>") < fallback, "the custom connector sits in the fold");
    assert.ok(setup.includes("Already connected it from the directory? Skip to step 2."));
  });
});

describe("DIR1: the funnel counts sign-ups by source", () => {
  test("site, directory (claude.ai connect-first), another AI connect-first, and none: counts only", async () => {
    const r = await open();
    // A directory arrival, finished through the page's button.
    const b1 = new Browser(r.origin);
    const p1 = await signUpInsideConnect(r, b1, "dir@example.com", null);
    await finish(r, b1, p1, arrivalTarget(await (await pressAllow(b1, p1)).text())!);
    // A site sign-up connecting from claude.ai.
    const b2 = new Browser(r.origin);
    const p2 = await signUpInsideConnect(r, b2, "site@example.com", "/claude-ai/");
    await finish(r, b2, p2, arrivalTarget(await (await pressAllow(b2, p2)).text())!);
    // ChatGPT connect-first.
    await connect(r, { clientId: CHATGPT.client_id, redirectUri: CHATGPT.redirect_uris[0]!, email: "gpt@example.com", invite: r.app.accounts.createInvite().code });
    // A plain sign-up that never connects.
    const b4 = new Browser(r.origin);
    const form = await (await b4.go("/login?next=%2Faccount")).text();
    await b4.form("/login", { csrf: csrfOf(form), email: "plain@example.com", invite: r.app.accounts.createInvite().code, tz: "UTC", next: "/account" });
    await pressLink(b4, /https?:\/\/\S+/.exec(r.mail.sent.at(-1)!.text)![0]);

    const control = join(tmp.root, "data", "control");
    const f = funnelCommand({ accounts: join(control, "accounts.sqlite"), oauth: join(control, "oauth.sqlite") }, { includeOurs: true });
    assert.ok("text" in f, JSON.stringify(f));
    const line = (label: string): number[] => {
      const l = f.text.split("\n").find((x) => x.startsWith(`  ${label.padEnd(12)}`) && /\d/.test(x));
      assert.ok(l !== undefined, `${label} in:\n${f.text}`);
      return l.slice(14).trim().split(/\s+/).slice(0, 4).map(Number);
    };
    assert.match(f.text, /where each sign-up came from/);
    assert.deepEqual(line("site"), [1, 1, 0, 0]);
    assert.deepEqual(line("conn claude"), [1, 1, 0, 0]);
    assert.deepEqual(line("conn other"), [1, 1, 0, 0]);
    assert.deepEqual(line("none"), [1, 0, 0, 0]);
    for (const email of ["dir@", "site@", "gpt@", "plain@", "example.com"]) assert.ok(!f.text.includes(email), "no address");
  });
});
