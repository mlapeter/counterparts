/**
 * DIR1 ARRIVAL (2026-12-20): someone who clicks Connect in Claude's directory signs up inside the OAuth sign-in and
 * lands back in claude.ai. Through the real doors (createApp on a socket, cookie jars, the real OAuth sign-in and
 * Allow, the real `/mcp` calls, the real welcome composer, the real funnel over the control files; mail in memory; a
 * temp root per test):
 *   - the page after Allow: for a claude.ai connect whose account hasn't finished setup, steps 2 and 3 in view (the
 *     account page's own words), no refresh, and "Connect and go back to Claude" finishes the connect; closing it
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
import { DIRECTORY_SETUP_URL, DIRECTORY_WORDS } from "../src/directory-arrival.js";
import { WELCOME_CONNECTING, connectingWelcomeMail, welcomeMail } from "../src/email.js";
import { ARRIVAL_COUNT, LINK_POT } from "../src/link-counts.js";
import { arrivalPageEnv, hooksEnv } from "../src/main.js";
import { ARRIVAL_ONCE_SCRIPT, ARRIVAL_WORDS, arrivalOn } from "../src/oauth.js";
import { CLAUDE_INSTRUCTIONS_ARRIVAL_STEP, CLAUDE_PERMISSIONS_STEP, SETUP_DONE_WORDS, SETUP_INSTRUCTIONS, TURN_ON_MESSAGE } from "../src/pages.js";
import { escapeHtml } from "../src/web.js";
import { pressLink, refreshTarget, rpc, tempRoot } from "./helpers.js";
import { Browser, CALLBACK, CLAUDE_CODE_CIMD, CLAUDE_CODE_CIMD_URL, arrivalTarget, bearer, connect, csrfOf, firstCall, firstToolCall, insecure, rig } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

const CLAUDE_AI_ID = "https://claude.ai/oauth/mcp-oauth-client-metadata";
const CLAUDE_AI_DOC = { client_id: CLAUDE_AI_ID, client_name: "Claude", redirect_uris: [CALLBACK], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] };
const ON: Partial<AppOptions> = { arrivalPage: true };
const BACK1_LINE = "<p>After you click <strong>Allow</strong>, go back to the Counterparts page you came from for the next steps.</p>";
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
    const r = await open(ON);
    const b = new Browser(r.origin);
    const p = await signUpInsideConnect(r, b, "wren@example.com", null);
    const answer = await pressAllow(b, p);
    assert.equal(answer.status, 200);
    const html = await answer.text();
    assert.equal(refreshTarget(html), null, "no refresh: the person reads it first");
    assert.ok(html.includes(`<h1>${escapeHtml(ARRIVAL_WORDS.heading)}</h1>`));
    // TURN ON: the message to copy, and no link to a Claude chat here (Claude isn't connected until this page's own button);
    // the paste block with its Copy button is /account's own, in its fold; and Always allow.
    assert.ok(html.includes(`id="cp-turn-on" tabindex="0" aria-label="message for Claude">${escapeHtml(TURN_ON_MESSAGE)}</pre>`) && html.includes('data-copy="cp-turn-on"'));
    assert.ok(!html.includes("claude.ai/new"));
    assert.ok(html.includes(CLAUDE_INSTRUCTIONS_ARRIVAL_STEP.body) && html.includes(CLAUDE_PERMISSIONS_STEP.body));
    assert.ok(html.includes(escapeHtml(SETUP_INSTRUCTIONS)) && html.includes('data-copy="cp-instructions"'));
    assert.ok(html.includes("<strong>Always allow</strong>"));
    // The walk (12-20): a directory connect is listed as "Counterparts Memory" under Your plugins.
    assert.ok(html.includes("Under <strong>Your plugins</strong>, click <strong>Counterparts Memory</strong>"));
    assert.match(html, /<script nonce="[^"]+">document\.querySelectorAll\("button\[data-copy\]"\)/, "the Copy button works");
    assert.ok(answer.headers.get("content-security-policy")?.includes("form-action 'self'"));
    const to = arrivalTarget(html);
    assert.ok(to !== null && to.startsWith(`${r.origin}/oauth/authorize/`), `the button goes to the library's resume: ${String(to)}`);
    assert.ok(html.indexOf(ARRIVAL_WORDS.button) > html.indexOf(CLAUDE_PERMISSIONS_STEP.body), "the button comes after the steps");
    assert.ok(html.includes(`<div class="cp-arrival-bar"><p>${escapeHtml(ARRIVAL_WORDS.oneLeft)}</p>`), "in the bar that stays in view");
    // Nothing works until the button: the grant has no token.
    const personId = r.app.accounts.personByIdentity("email", "wren@example.com")!;
    assert.equal((await r.app.oauth.connections.list(personId)).filter((c) => c.active).length, 0);
    const totals = (): Record<string, number> => Object.fromEntries(r.app.accounts.dayCounts.since(LINK_POT, "2000-01-01").filter((c) => c.name.startsWith("after-allow")).map((c) => [c.name, c.n]));
    assert.deepEqual(totals(), { [ARRIVAL_COUNT.shown]: 1 }, "shown, not finished");
    const access = await finish(r, b, p, to!);
    assert.deepEqual(totals(), { [ARRIVAL_COUNT.shown]: 1, [ARRIVAL_COUNT.finished]: 1 });
    assert.equal((await rpc(`${r.origin}/mcp`, "tools/list", {}, bearer(access))).status, 200);
    assert.equal((await r.app.oauth.connections.list(personId)).filter((c) => c.active).length, 1);
    // /account, first visit: the steps unfolded, opened after Allow (FIN1's page), with the Done form.
    const account = await (await b.go("/account")).text();
    assert.match(account, /<h1>Finish setting up<\/h1>/);
    assert.ok(account.includes('<section class="cp-wiz" id="setup" data-from="1">'));
    assert.ok(account.includes(escapeHtml(SETUP_DONE_WORDS.button)));
  });

  test("closed without the button: nothing is left half-connected (the account page has the setup steps from the start)", async () => {
    const r = await open(ON);
    const b = new Browser(r.origin);
    const p = await signUpInsideConnect(r, b, "closed@example.com", null);
    assert.ok(arrivalTarget(await (await pressAllow(b, p)).text()) !== null);
    const account = await (await b.go("/account")).text();
    assert.match(account, /<h1>Connect your AI<\/h1>/);
    assert.doesNotMatch(account, /Finish setting up/);
  });

  test("a site sign-up gets the two steps too (12-28), and its button finishes the connect; with the switch off, BACK1's line and the usual hand-back", async () => {
    const r = await open(ON);
    const b = new Browser(r.origin);
    const p = await signUpInsideConnect(r, b, "site@example.com", "/claude-ai/");
    const allow = await (await b.go(p.allowPath)).text();
    assert.ok(allow.includes(escapeHtml(ARRIVAL_WORDS.next)) && !allow.includes(BACK1_LINE));
    const html = await (await b.form(p.allowPath, { csrf: csrfOf(allow), decision: "allow" })).text();
    assert.ok(html.includes(CLAUDE_INSTRUCTIONS_ARRIVAL_STEP.body) && html.includes(CLAUDE_PERMISSIONS_STEP.body));
    const to = arrivalTarget(html);
    assert.ok(to !== null, "the button, not the usual refresh");
    const access = await finish(r, b, p, to!);
    assert.equal((await rpc(`${r.origin}/mcp`, "tools/list", {}, bearer(access))).status, 200);

    const off = await open();
    const c = new Browser(off.origin);
    const q = await signUpInsideConnect(off, c, "site-off@example.com", "/claude-ai/");
    const before = await (await c.go(q.allowPath)).text();
    assert.ok(before.includes(BACK1_LINE) && !before.includes(ARRIVAL_WORDS.next));
    const back = await (await c.form(q.allowPath, { csrf: csrfOf(before), decision: "allow" })).text();
    assert.equal(arrivalTarget(back), null);
    assert.ok(refreshTarget(back) !== null, "the usual refresh");
  });

  test("the switch off (the default): a directory sign-up gets today's Allow page (DIR3's pointer), the usual hand-back, and the nudge settled at Allow", async () => {
    const r = await open();
    const b = new Browser(r.origin);
    const p = await signUpInsideConnect(r, b, "off@example.com", null);
    const allow = await (await b.go(p.allowPath)).text();
    assert.ok(allow.includes(DIRECTORY_SETUP_URL) && !allow.includes(ARRIVAL_WORDS.next));
    const html = await (await b.form(p.allowPath, { csrf: csrfOf(allow), decision: "allow" })).text();
    assert.equal(arrivalTarget(html), null);
    assert.ok(refreshTarget(html) !== null, "the usual refresh");
    assert.ok(!html.includes(ARRIVAL_WORDS.heading));
    assert.equal(r.app.accounts.onboardMail(r.app.accounts.personByIdentity("email", "off@example.com")!), "done", "settled at Allow, as before");
    await finish(r, b, p, refreshTarget(html)!);
  });

  test("the switch on: the Allow page says the steps come next, in place of DIR3's pointer", async () => {
    const r = await open(ON);
    const b = new Browser(r.origin);
    const p = await signUpInsideConnect(r, b, "next@example.com", null);
    const allow = await (await b.go(p.allowPath)).text();
    assert.ok(allow.includes(`<p>${escapeHtml(ARRIVAL_WORDS.next)}</p>\n<button type="submit" name="decision" value="allow">Allow</button>`), allow);
    assert.ok(!allow.includes(DIRECTORY_SETUP_URL));
  });

  test("the button goes through once: a second click is ignored (aria-disabled, preventDefault)", () => {
    let handler: ((e: { preventDefault(): void }) => void) | null = null;
    const attrs = new Map<string, string>();
    const a = {
      addEventListener: (type: string, fn: (e: { preventDefault(): void }) => void) => {
        if (type === "click") handler = fn;
      },
      getAttribute: (k: string) => attrs.get(k) ?? null,
      setAttribute: (k: string, v: string) => void attrs.set(k, v),
    };
    const document = { querySelector: (q: string) => (q === "a.cp-arrival-done" ? a : null) };
    new Function("document", ARRIVAL_ONCE_SCRIPT)(document);
    let prevented = 0;
    const click = { preventDefault: () => void (prevented += 1) };
    handler!(click);
    assert.equal(prevented, 0, "the first click goes through");
    assert.equal(attrs.get("aria-disabled"), "true");
    handler!(click);
    handler!(click);
    assert.equal(prevented, 2, "later clicks do nothing");
  });

  test("Allow pressed twice, then the button: one working claude.ai row on /account", async () => {
    const r = await open(ON);
    const b = new Browser(r.origin);
    const p = await signUpInsideConnect(r, b, "twice@example.com", null);
    const allow = await (await b.go(p.allowPath)).text();
    await b.form(p.allowPath, { csrf: csrfOf(allow), decision: "allow" });
    const second = await b.form(p.allowPath, { csrf: csrfOf(allow), decision: "allow" });
    const to = arrivalTarget(await second.text()) ?? refreshTarget(await second.clone().text());
    assert.ok(to !== null, `the second answer: ${String(second.status)}`);
    await finish(r, b, p, to);
    const personId = r.app.accounts.personByIdentity("email", "twice@example.com")!;
    const rows = await r.app.oauth.connections.list(personId);
    assert.deepEqual(rows.map((c) => [c.client, c.active]), [["claude.ai", true]]);
    assert.doesNotMatch(await (await b.go("/account")).text(), /<p class="cp-dead">/);
  });

  test("the clean-up's edges: only this person's never-used claude.ai grant goes; their unused ChatGPT grant, another person's unused claude.ai grant, and one holding a code not yet exchanged stay", async () => {
    const r = await open(ON);
    const b = new Browser(r.origin);
    const p = await signUpInsideConnect(r, b, "edges@example.com", null);
    const pid = r.app.accounts.personByIdentity("email", "edges@example.com")!;
    await signUpInsideConnect(r, new Browser(r.origin), "edges2@example.com", null);
    const pid2 = r.app.accounts.personByIdentity("email", "edges2@example.com")!;
    const P = r.app.oauth.provider;
    const grantFor = async (accountId: string, clientId: string): Promise<string> => {
      const g = new P.Grant({ accountId, clientId });
      g.addOIDCScope("memory");
      return g.save();
    };
    const gptUnused = await grantFor(pid, CHATGPT.client_id);
    const otherPersonUnused = await grantFor(pid2, CLAUDE_AI_ID);
    const codeHolder = await grantFor(pid, CLAUDE_AI_ID);
    const client = await P.Client.find(CLAUDE_AI_ID);
    await new P.AuthorizationCode({ accountId: pid, grantId: codeHolder, client, redirectUri: CALLBACK, scope: "memory", codeChallenge: "x".repeat(43), codeChallengeMethod: "S256" } as never).save();
    const plainUnused = await grantFor(pid, CLAUDE_AI_ID);
    await pressAllow(b, p);
    const mine = new Set(r.app.oauth.store.grantsOf(pid).map((g) => g.id));
    assert.ok(mine.has(gptUnused), "their unused ChatGPT grant stays");
    assert.ok(mine.has(codeHolder), "a code given out and not yet exchanged keeps its grant");
    assert.ok(!mine.has(plainUnused), "their plain never-used claude.ai grant goes");
    assert.equal(mine.size, 3, "the ChatGPT one, the code holder, and the one this Allow made");
    assert.ok(r.app.oauth.store.grantsOf(pid2).some((g) => g.id === otherPersonUnused), "another person's grant stays");
  });

  test("the page closed, then connecting again: one working claude.ai row; a connection that worked is never removed", async () => {
    const r = await open(ON);
    const first = new Browser(r.origin);
    const p1 = await signUpInsideConnect(r, first, "again@example.com", null);
    assert.ok(arrivalTarget(await (await pressAllow(first, p1)).text()) !== null, "closed here");
    const b = new Browser(r.origin);
    const p2 = await signUpInsideConnect(r, b, "again@example.com", null);
    await finish(r, b, p2, arrivalTarget(await (await pressAllow(b, p2)).text())!);
    const personId = r.app.accounts.personByIdentity("email", "again@example.com")!;
    assert.deepEqual((await r.app.oauth.connections.list(personId)).map((c) => [c.client, c.active]), [["claude.ai", true]]);
    assert.doesNotMatch(await (await b.go("/account")).text(), /<p class="cp-dead">/);
    // A third connect (setup still open): the working one stays beside the new one.
    const c = new Browser(r.origin);
    const p3 = await signUpInsideConnect(r, c, "again@example.com", null);
    await finish(r, c, p3, arrivalTarget(await (await pressAllow(c, p3)).text())!);
    assert.deepEqual((await r.app.oauth.connections.list(personId)).map((x) => x.active), [true, true]);
  });

  test("the usual hand-back: an account whose setup is done, ChatGPT, and Claude Code", async () => {
    const r = await open(ON);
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
    const r = await open({ arrivalPage: true, now: () => clock.t });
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

  test("an account made before the server first started with DIR1: FIN1's rule, the first tool call folds them", async () => {
    // The server's clock: the app starts (and records the rule's start, `setup.remember-since`) at `t`; the account is
    // then made a minute earlier, as an account made before the deploy is.
    const clock = { t: Date.now() };
    const r = await open({ now: () => clock.t });
    const since = r.app.accounts.setupRuleSince()!;
    clock.t -= 60_000;
    const c = await connect(r, { clientId: CLAUDE_AI_ID, email: "older@example.com", invite: r.app.accounts.createInvite().code });
    clock.t += 60_000;
    const personId = r.app.accounts.personByIdentity("email", "older@example.com")!;
    assert.ok(r.app.accounts.person(personId)!.createdAt < since, "made before the rule's start");
    assert.match(await (await c.browser.go("/account")).text(), /<h1>Finish setting up<\/h1>/, "no call yet");
    await firstToolCall(r, c);
    assert.match(await (await c.browser.go("/account")).text(), /<h1>Your account<\/h1>/, "a status call, nothing kept, folds them");
    assert.equal(r.app.accounts.setupDone(personId), false);
  });

  test("an older account's \"I've done these\" folds the steps too (before any call)", async () => {
    const clock = { t: Date.now() };
    const r = await open({ now: () => clock.t });
    clock.t -= 60_000;
    const c = await connect(r, { clientId: CLAUDE_AI_ID, email: "older-done@example.com", invite: r.app.accounts.createInvite().code });
    clock.t += 60_000;
    const personId = r.app.accounts.personByIdentity("email", "older-done@example.com")!;
    assert.ok(r.app.accounts.person(personId)!.createdAt < r.app.accounts.setupRuleSince()!, "made before the rule's start");
    const html = await (await c.browser.go("/account")).text();
    assert.match(html, /<h1>Finish setting up<\/h1>/);
    assert.ok(html.includes(escapeHtml(SETUP_DONE_WORDS.lead)));
    const form = /<form method="post" action="\/account\/setup-done"[\s\S]*?<\/form>/.exec(html)![0];
    assert.equal((await c.browser.form("/account/setup-done", { csrf: csrfOf(form) })).status, 303);
    assert.match(await (await c.browser.go("/account")).text(), /<h1>Your account<\/h1>/);
    assert.equal(r.app.accounts.lastSeenOn(personId), null, "no call: the button alone folded them");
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
    const lead = setup.indexOf('<a href="https://claude.ai/directory/counterparts-memory" target="_blank" rel="noopener">Counterparts Memory in Claude&rsquo;s directory</a> and click <strong>Add</strong>');
    const fallback = setup.indexOf("Add custom connector");
    assert.ok(lead > 0 && fallback > lead, "directory first, custom connector after");
    assert.ok(setup.indexOf("<summary>Can’t connect from the directory? Add it by address</summary>") < fallback, "the custom connector sits in the fold");
    assert.equal(setup.split("connect from the directory?").length - 1, 1, "the fold's words once");
    assert.doesNotMatch(setup, /search for/);
    assert.ok(setup.includes("Already connected it from the directory? Skip to step 2."));
  });
});

describe("DIR1: the funnel counts sign-ups by source", () => {
  test("site, directory (claude.ai connect-first), another AI connect-first, and none: counts only", async () => {
    const r = await open(ON);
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

describe("DIR1: the welcome for someone already connecting (its own switch)", () => {
  const WELCOME = "Welcome to Counterparts";
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 5; i++) await new Promise((res) => setTimeout(res, 10));
  };
  const stopOf = (text: string): string => /Stop them: (\S+)/.exec(text)![1]!;
  const PLUGIN_ON = hooksEnv({ HOSTED_HOOKS_DOOR: "1", HOSTED_HOOKS_PLUGIN_DOWNLOAD: "1" }).options;

  test("on: a sign-up inside a claude.ai connect, from the directory or the site, gets the two things left in the page's order, never 'connect'", async () => {
    const r = await open({ welcomeConnecting: true, ...PLUGIN_ON });
    await signUpInsideConnect(r, new Browser(r.origin), "dir-mail@example.com", null);
    await signUpInsideConnect(r, new Browser(r.origin), "site-mail@example.com", "/claude-ai/");
    await settle();
    for (const to of ["dir-mail@example.com", "site-mail@example.com"]) {
      const m = r.mail.sent.filter((x) => x.subject === WELCOME && x.to === to);
      assert.equal(m.length, 1, `one welcome to ${to}`);
      const got = m[0]!;
      // The real composer's output, byte for byte.
      assert.deepEqual({ text: got.text, html: got.html }, (({ text, html }) => ({ text, html }))(connectingWelcomeMail(r.origin, stopOf(got.text), { plugin: true })));
      assert.ok(got.text.indexOf("paste the instructions") >= 0 || got.text.indexOf("Paste the instructions") >= 0);
      assert.ok(got.text.indexOf("Paste the instructions") < got.text.indexOf("Permissions tab"), "the page's order: the instructions, then Always allow");
      assert.doesNotMatch(got.text + got.html!, /one thing left|Connect your AI|Add custom connector|takes a few short steps|First,|Last,/);
      assert.ok(!got.text.includes(DIRECTORY_SETUP_URL));
      assert.ok(got.text.includes(`\n\n${DIRECTORY_WORDS.plugin} ${r.origin}/account#plugin\n\n`));
      assert.ok(got.text.includes(WELCOME_CONNECTING.lead));
      assert.ok(got.text.includes("click Counterparts Memory under Your plugins"), "the name a directory connect is listed by");
    }
  });

  test("off (the default): the welcome as before (DIR3's for a directory sign-up, the plain one for the site's)", async () => {
    const r = await open(PLUGIN_ON);
    await signUpInsideConnect(r, new Browser(r.origin), "dir-off@example.com", null);
    await signUpInsideConnect(r, new Browser(r.origin), "site-off@example.com", "/claude-ai/");
    await settle();
    const of = (to: string) => r.mail.sent.find((x) => x.subject === WELCOME && x.to === to)!;
    const dir = of("dir-off@example.com");
    assert.equal(dir.text, welcomeMail(r.origin, stopOf(dir.text), { plugin: true }).text);
    assert.ok(dir.text.includes(DIRECTORY_SETUP_URL));
    const site = of("site-off@example.com");
    assert.equal(site.text, welcomeMail(r.origin, stopOf(site.text)).text);
  });
});

describe("DIR1: the page after Allow's scope (HOSTED_ARRIVAL_PAGE)", () => {
  test("the setting's three values: off (unset, empty, off), all, a list of email globs", () => {
    assert.deepEqual(arrivalPageEnv(undefined), { options: {}, warnings: [] });
    assert.deepEqual(arrivalPageEnv(""), { options: {}, warnings: [] });
    assert.deepEqual(arrivalPageEnv("off"), { options: {}, warnings: [] });
    assert.deepEqual(arrivalPageEnv("all"), { options: { arrivalPage: true }, warnings: [] });
    assert.deepEqual(arrivalPageEnv(" *gauntlet3* , walker@example.com ,"), { options: { arrivalPage: ["*gauntlet3*", "walker@example.com"] }, warnings: [] });
    // "1" (the old way to say on) is a glob that matches nobody: kept, and said at boot, with no address in the words.
    const one = arrivalPageEnv("1");
    assert.deepEqual(one.options, { arrivalPage: ["1"] });
    assert.equal(one.warnings.length, 1);
    assert.match(one.warnings[0]!, /neither "@" nor "\*"/);
    assert.equal(arrivalOn(one.options.arrivalPage, "someone@example.com"), false);
    assert.equal(arrivalOn(undefined, "a@example.com"), false);
    assert.equal(arrivalOn(true, "a@example.com"), true);
    assert.equal(arrivalOn(["*gauntlet3*"], "Walk+Gauntlet3@Example.com"), true, "any case, anywhere in the address");
    assert.equal(arrivalOn(["*gauntlet3*"], "someone@example.com"), false);
    assert.equal(arrivalOn(["walker@example.com"], "walker@example.com"), true);
    assert.equal(arrivalOn(["walker@example.com"], "xwalker@example.com"), false, "the whole address");
    assert.equal(arrivalOn(["a.b@example.com"], "aXb@example.com"), false, "a dot is a dot");
    assert.equal(arrivalOn(["*"], null), false);
  });

  test("a list: the walk account gets the page, everyone else today's hand-back", async () => {
    const r = await open({ arrivalPage: ["*gauntlet3*"] });
    const walk = new Browser(r.origin);
    const p1 = await signUpInsideConnect(r, walk, "walk+gauntlet3@example.com", null);
    const html1 = await (await pressAllow(walk, p1)).text();
    assert.ok(arrivalTarget(html1) !== null, "the walk account");
    await finish(r, walk, p1, arrivalTarget(html1)!);
    const other = new Browser(r.origin);
    const p2 = await signUpInsideConnect(r, other, "someone@example.com", null);
    const allow = await (await other.go(p2.allowPath)).text();
    assert.ok(allow.includes(DIRECTORY_SETUP_URL) && !allow.includes(ARRIVAL_WORDS.next), "today's Allow page");
    const html2 = await (await other.form(p2.allowPath, { csrf: csrfOf(allow), decision: "allow" })).text();
    assert.equal(arrivalTarget(html2), null);
    await finish(r, other, p2, refreshTarget(html2)!);
  });
});
