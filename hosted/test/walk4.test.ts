/**
 * ACC1 (#37, 12-03) and the WALK4 items (the 12-03 stranger's walk5), through the real doors (createApp on a socket,
 * cookie jars, mail in memory, a temp root per test):
 *   - /account with nothing connected, with one signed-out connection, and with two connections of one name: the
 *     "No AI is connected right now" line, the rows told apart, "Not working: connect again" with its step, and
 *     Disconnect (with CSRF) that stops one connection and keeps the memory;
 *   - the connect steps for each AI (claude.ai, ChatGPT, Gemini beta), with no id served twice;
 *   - WALK4 1: "Set up" in the header until an AI is connected;
 *   - WALK4 5: a wrong code's page names the address and reads byte for byte the same for a member and a newcomer.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, test } from "node:test";

import { DISCONNECT_WORDS, NONE_CONNECTED_WORDS, RECONNECT_CHATGPT_HTML, RECONNECT_CLAUDE_HTML, SAME_NAME_WORDS } from "../src/pages.js";
import { formFields, tempRoot } from "./helpers.js";
import { Browser, connect, csrfOf, firstCall, rig, signInByLink } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

const CLAUDE_AI_ID = "https://claude.ai/oauth/mcp-oauth-client-metadata";
const CLAUDE_AI_DOC = { client_id: CLAUDE_AI_ID, client_name: "Claude", redirect_uris: ["https://claude.ai/api/mcp/auth_callback"], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] };
const CHATGPT = JSON.parse(readFileSync(new URL("./fixtures/chatgpt-client.json", import.meta.url), "utf8")) as Record<string, unknown> & { client_id: string; redirect_uris: string[] };
const esc = (s: string): string => s.replace(/'/g, "&#39;");

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("walk4");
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
  r.cimd.set(CHATGPT.client_id, CHATGPT);
  return r;
}

/** Signs a grant out (as OB1's tests do): its tokens expire, so nothing can use it until it is connected again. */
function signOut(r: Rig, grantId: string, daysAgo = 0): void {
  const db = r.app.oauth.store.db;
  if (daysAgo > 0) db.run("UPDATE oidc SET payload = json_set(payload, '$.iat', ?) WHERE model = 'Grant' AND key = ?", Math.floor(Date.now() / 1000) - daysAgo * 24 * 3600, grantId);
  db.run("UPDATE oidc SET expires_at = ? WHERE grant_id = ? AND model IN ('AccessToken', 'RefreshToken')", Date.now() - 1000, grantId);
}

const rowsOf = (html: string): { name: string; facts: string }[] => [...html.matchAll(/<li><strong>([^<]+)<\/strong> <span class="muted">— ([^<]+)<\/span>/g)].map((m) => ({ name: m[1]!, facts: m[2]! }));
const navOf = (html: string): string => /<nav class="cp-nav"[^>]*>([\s\S]*?)<\/nav>/.exec(html)![1]!;
const at = (html: string, s: string): number => {
  const i = html.indexOf(s);
  assert.ok(i >= 0, `missing: ${s}`);
  return i;
};

function noIdTwice(html: string): void {
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]!);
  assert.deepEqual(
    ids.filter((x, i) => ids.indexOf(x) !== i),
    [],
    "no id served twice",
  );
}

describe("ACC1: the account page's connections", () => {
  test("nothing connected: the line, Set up, the three AIs' steps (Gemini labelled beta), no rows", async () => {
    const r = await open();
    const me = new Browser(r.origin);
    await signInByLink(r, me, "zero@example.com", "", "/account");
    const html = await (await me.go("/account")).text();
    assert.ok(html.includes(`<h1>Connect your AI</h1>\n<p><strong>${NONE_CONNECTED_WORDS}</strong> Your memory is ready. Which AI do you use?</p>`));
    assert.equal(navOf(html), '<a href="/dashboard/">Home</a><a href="/account" aria-current="page">Set up</a>');
    // Each AI's choice: a tab, and its steps under the tab's id (the script shows one; with none, all show).
    assert.ok(html.includes('<nav class="cp-tabs" id="connect" aria-label="Which AI do you use?"><a href="#setup">claude.ai</a><a href="#chatgpt">ChatGPT</a><a href="#gemini">Gemini <span class="cp-beta">beta</span></a></nav>'));
    const order = [at(html, '<section class="cp-wiz" id="setup">'), at(html, '<section class="cp-wiz" id="chatgpt">'), at(html, '<section class="cp-wiz" id="gemini">'), at(html, '<details id="your-account">')];
    assert.deepEqual([...order].sort((x, y) => x - y), order);
    for (const box of ["cp-mcp", "cp-mcp-chatgpt", "cp-mcp-gemini"]) assert.ok(html.includes(`<pre class="cp-paste cp-addr" id="${box}">${r.origin}/mcp</pre>`), box);
    // Gemini's six steps, in order, from its own section (EXP1 added the permissions step).
    const gem = html.slice(at(html, '<section class="cp-wiz" id="gemini">'), at(html, '<details id="your-account">'));
    assert.ok(gem.includes("<h2>In Gemini (beta)</h2>"));
    const steps = [...gem.matchAll(/<span class="cp-num">(\d)<\/span> ([^<]+)<\/h3>/g)].map((m) => `${m[1]!} ${m[2]!}`);
    assert.deepEqual(steps, ["1 Open Connectors", "2 Paste the address", `3 Accept Google${"&#39;"}s warning`, "4 Sign in and allow", "5 Let Gemini use it without asking", "6 Say hi"]);
    const said = [
      at(gem, "open <strong>Settings &gt; Personal Intelligence &gt; Connected Apps &gt; Connectors</strong>, then click <strong>+ Custom</strong>."),
      at(gem, `<button type="button" class="cp-copy" data-copy="cp-mcp-gemini">Copy`),
      at(gem, "Tick the box that says you understand the risk"),
      at(gem, "Sign in with your email if it asks, then click <strong>Allow</strong>."),
      at(gem, '<a href="https://gemini.google.com/customize/connectors" target="_blank" rel="noopener">gemini.google.com/customize/connectors</a>'),
      at(gem, "with <strong>@Counterparts</strong> in your message"),
      at(gem, '<a class="cp-button" href="https://gemini.google.com/">Open Gemini and say hi</a>'),
    ];
    assert.deepEqual([...said].sort((x, y) => x - y), said);
    // EXP1: the permissions step, word for word once its tags are gone; no instructions block for Gemini.
    const text = gem.replace(/<[^>]+>/g, "");
    assert.ok(
      text.includes("Open gemini.google.com/customize/connectors, scroll to Counterparts at the bottom, and under App actions set each tool to Always allow, except Delete a memory."),
      text,
    );
    assert.doesNotMatch(gem, /pick <strong>Always allow<\/strong>|cp-instructions-gemini/);
    // Without the server's own address: its port is random, and one that ends in 18 is no age claim.
    assert.doesNotMatch(gem.replaceAll(r.origin, ""), /\bPro\b|Ultra|\bUS\b|United States|18\b/, "no plan, region or age claim");
    assert.doesNotMatch(html, /<h2>Your connections<\/h2>|Not working/);
    noIdTwice(html);
  });

  test("one connection, signed out: the line, the steps, the row with Not working and its step; sign-in lands here, not the dashboard", async () => {
    const r = await open();
    const c = await connect(r, { clientId: CLAUDE_AI_ID, email: "dead@example.com" });
    const personId = r.app.accounts.personByIdentity("email", "dead@example.com")!;
    signOut(r, (await r.app.oauth.connections.list(personId))[0]!.id);
    const html = await (await c.browser.go("/account")).text();
    assert.ok(html.includes(`<strong>${NONE_CONNECTED_WORDS}</strong>`));
    assert.equal(navOf(html), '<a href="/dashboard/">Home</a><a href="/account" aria-current="page">Set up</a>');
    // The steps first, then the row under them, then the account fold.
    const order = [at(html, '<section class="cp-wiz" id="setup">'), at(html, "<h2>Your connections</h2>"), at(html, '<details id="your-account">')];
    assert.deepEqual([...order].sort((x, y) => x - y), order);
    assert.deepEqual(
      rowsOf(html).map((x) => x.name),
      ["claude.ai"],
    );
    assert.match(rowsOf(html)[0]!.facts, /^connected \d{4}-\d\d-\d\d \d\d:\d\d; last used never$/);
    assert.ok(html.includes(`<p class="cp-dead">Not working: <a href="#setup">connect again</a>. ${RECONNECT_CLAUDE_HTML}</p>`));
    assert.ok(html.includes(`<p class="muted">${esc(DISCONNECT_WORDS)}</p>`));
    noIdTwice(html);
    // Where a sign-in lands agrees (and the dashboard's welcome says none, as `aiFor` reads `active`).
    assert.equal((await c.browser.go("/login")).headers.get("location"), "/account?from=signed-in");
    assert.equal((await c.browser.go("/")).headers.get("location"), "/account");
    assert.match(await (await c.browser.go("/dashboard/")).text(), /<meta name="counterparts-ai" content="none">/);
  });

  test("two claude.ai connections and a signed-out ChatGPT: live first, (older) on the older, the same-name line, Settings", async () => {
    const r = await open();
    const email = "two@example.com";
    const first = await connect(r, { clientId: CLAUDE_AI_ID, email });
    await connect(r, { clientId: CLAUDE_AI_ID, signIn: (b, next) => signInByLink(r, b, email, "", next) });
    await connect(r, { clientId: CHATGPT.client_id, redirectUri: CHATGPT.redirect_uris[0]!, signIn: (b, next) => signInByLink(r, b, email, "", next) });
    const personId = r.app.accounts.personByIdentity("email", email)!;
    // Already in use (FIN1: a person with no tool call yet has the steps); noted directly so no connection's "last used" moves.
    r.app.accounts.noteSeen(personId);
    r.app.accounts.noteSetupDone(personId, "remember");
    const grants = await r.app.oauth.connections.list(personId);
    signOut(r, grants.find((g) => g.client === "ChatGPT")!.id);
    // The first claude.ai one was made two days earlier.
    const firstId = grants.filter((g) => g.client === "claude.ai").sort((a, b) => a.createdAt - b.createdAt)[0]!.id;
    r.app.oauth.store.db.run("UPDATE oidc SET payload = json_set(payload, '$.iat', ?) WHERE model = 'Grant' AND key = ?", Math.floor(Date.now() / 1000) - 2 * 24 * 3600, firstId);

    const html = await (await first.browser.go("/account")).text();
    assert.doesNotMatch(html, new RegExp(NONE_CONNECTED_WORDS));
    assert.equal(navOf(html), '<a href="/dashboard/">Home</a><a href="/account" aria-current="page">Settings</a>');
    assert.deepEqual(
      rowsOf(html).map((x) => x.name),
      ["claude.ai", "claude.ai (older)", "ChatGPT"],
    );
    assert.equal([...html.matchAll(/<p class="cp-dead">/g)].length, 1);
    assert.ok(html.includes(`<p class="cp-dead">Not working: <a href="#chatgpt">connect again</a>. ${RECONNECT_CHATGPT_HTML}</p>`));
    assert.ok(html.includes(`<p class="muted">${esc(DISCONNECT_WORDS)} ${esc(SAME_NAME_WORDS)}</p>`));
    assert.equal([...html.matchAll(/action="\/account\/disconnect"/g)].length, 3);
    // The steps "connect again" points to are on this page, in the closed "Connect another AI" fold.
    assert.ok(at(html, '<details id="connect-another">') < at(html, '<section class="cp-wiz" id="chatgpt">'));
    noIdTwice(html);
  });

  test("Disconnect: with the page's CSRF token it stops that one connection (a signed-out one too); without it, nothing changes", async () => {
    const r = await open();
    const email = "cut@example.com";
    const c = await connect(r, { clientId: CLAUDE_AI_ID, email });
    await connect(r, { clientId: CLAUDE_AI_ID, signIn: (b, next) => signInByLink(r, b, email, "", next) });
    const personId = r.app.accounts.personByIdentity("email", email)!;
    const before = await r.app.oauth.connections.list(personId);
    assert.equal(before.length, 2);
    const dead = before[0]!.id;
    signOut(r, dead, 1);
    const html = await (await c.browser.go("/account")).text();
    const csrf = csrfOf(html);

    // A forged form: the wrong token.
    const bad = await c.browser.form("/account/disconnect", { csrf: "not-the-token", id: dead });
    assert.equal(bad.status, 403);
    assert.equal((await r.app.oauth.connections.list(personId)).length, 2, "nothing stopped");

    const good = await c.browser.form("/account/disconnect", { csrf, id: dead });
    assert.equal(good.status, 303);
    assert.equal(good.headers.get("location"), "/account");
    const after = await r.app.oauth.connections.list(personId);
    assert.deepEqual(
      after.map((g) => g.id),
      before.filter((g) => g.id !== dead).map((g) => g.id),
      "only that one",
    );
    const page = await (await c.browser.go("/account")).text();
    assert.deepEqual(
      rowsOf(page).map((x) => x.name),
      ["claude.ai"],
    );
    assert.doesNotMatch(page, /\(older\)|Not working/);
    assert.ok(page.includes(`<p class="muted">${esc(DISCONNECT_WORDS)}</p>`));
  });
});

describe("WALK4 5: a wrong code reads the same for a member and a newcomer", () => {
  /** Ask for an email as `email` in a fresh browser, then type a wrong code: the 400, with what varies by request blanked. */
  async function wrongCode(r: Rig, email: string, ask: boolean): Promise<{ status: number; headers: [string, string][]; cookies: string[]; body: string }> {
    const b = new Browser(r.origin);
    const login = await (await b.go("/login?next=%2Faccount")).text();
    let page = login;
    let code = "000000";
    if (ask) {
      const before = r.mail.sent.length;
      page = await (await b.form("/login", { csrf: csrfOf(login), email, invite: "", tz: "UTC", next: "/account" })).text();
      assert.equal(r.mail.sent.length, before + 1, "an email either way (sign-in or sign-up)");
      const sent = /in that same browser: (\d{6})/.exec(r.mail.sent.at(-1)!.text)![1]!;
      code = String((Number(sent) + 1) % 1_000_000).padStart(6, "0");
    }
    const fields = ask ? formFields(page, "/login/code")! : { csrf: csrfOf(login), email, next: "/account" };
    const csrf = fields["csrf"]!;
    const res = await b.form("/login/code", { ...fields, code });
    const raw = await res.text();
    const nonce = /nonce="([^"]+)"/.exec(raw)![1]!;
    const blank = (s: string): string => s.split(nonce).join("NONCE").split(csrf).join("CSRF").split(email).join("EMAIL");
    return {
      status: res.status,
      headers: [...res.headers].filter(([k]) => k !== "date" && k !== "set-cookie").map(([k, v]) => [k, blank(v)]),
      cookies: res.headers.getSetCookie().map((c) => c.replace(/=[^;]*/, "=VALUE")),
      body: blank(raw),
    };
  }

  test("a member and a newcomer (same-length addresses), asked or not: status, headers, cookies and bytes match; the address is named", async () => {
    const r = await open();
    // The member: signed up earlier, from a browser of their own.
    await signInByLink(r, new Browser(r.origin), "memb@example.com", "", "/account");
    assert.notEqual(r.app.accounts.personByIdentity("email", "memb@example.com"), null);
    assert.equal(r.app.accounts.personByIdentity("email", "newb@example.com"), null);
    for (const ask of [true, false]) {
      const member = await wrongCode(r, "memb@example.com", ask);
      const newcomer = await wrongCode(r, "newb@example.com", ask);
      assert.equal(member.status, 400);
      assert.deepEqual(member, newcomer, `asked: ${String(ask)}`);
      assert.ok(member.body.includes("<p>That code didn&#39;t work. Check it against the newest email to <strong>EMAIL</strong>, or open its link instead.</p>"));
    }
    assert.equal(r.app.accounts.personByIdentity("email", "newb@example.com"), null, "nobody made");
  });
});
