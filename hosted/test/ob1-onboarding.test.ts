/**
 * OB1 (2026-12-01), hosted onboarding polish, through the real doors:
 *   - the sign-in email, as POST /login sends it to the mailer: styled HTML with a
 *     button and the raw link, its plain text unchanged beside it, and the link in
 *     the HTML the same one that signs in; Resend gets both parts;
 *   - the account page with two claude.ai connections and one ChatGPT connection:
 *     three rows a person can tell apart.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, test } from "node:test";

import { resendMailer } from "../src/egress.js";
import { connectionName } from "../src/oauth.js";
import { signInMail } from "../src/email.js";
import { connectionTimes } from "../src/pages.js";
import { formFields, rpc, tempRoot } from "./helpers.js";
import { Browser, bearer, connect, csrfOf, rig, signInByLink } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

const CLAUDE_AI_ID = "https://claude.ai/oauth/mcp-oauth-client-metadata";
const CLAUDE_AI_DOC = { client_id: CLAUDE_AI_ID, client_name: "Claude", redirect_uris: ["https://claude.ai/api/mcp/auth_callback"], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] };
const CHATGPT = JSON.parse(readFileSync(new URL("./fixtures/chatgpt-client.json", import.meta.url), "utf8")) as Record<string, unknown> & { client_id: string; redirect_uris: string[] };

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];

beforeEach(() => {
  tmp = tempRoot("ob1");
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

const unescape = (s: string): string => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

describe("the sign-in email (OB1)", () => {
  test("CALM1: a plain text part with the link and the code, both kinds; a plain subject; no alarm lines", () => {
    const link = "https://app.counterparts.ai/login/link?token=cpl_example&next=%2Faccount";
    for (const signUp of [true, false]) {
      const mail = signInMail({ signUp, link, code: "482913", minutes: "15" });
      assert.equal(mail.subject, signUp ? "Finish signing up for Counterparts" : "Your Counterparts sign-in link");
      assert.ok(mail.text.length > 0 && !mail.text.includes("<"), "a real text/plain part, not HTML");
      assert.ok(mail.text.startsWith("Counterparts\n\n"), "who it's from, first");
      assert.ok(mail.text.includes(`\n${link}\n`), "the link on its own line");
      assert.ok(mail.text.includes("482913"), "the code");
      assert.match(mail.text, /works once, for 15 minutes/);
      assert.doesNotMatch(mail.text + mail.html, /anyone|never share|don't give/i);
    }
  });


  test("POST /login mails styled HTML (button + raw link + code) beside the same plain text; the button's link signs in", async () => {
    const r = await open();
    for (const signUp of [true, false]) {
      const browser = new Browser(r.origin);
      const form = await (await browser.go("/login?next=%2Faccount")).text();
      const before = r.mail.sent.length;
      await browser.form("/login", { csrf: csrfOf(form), email: "mail@example.com", invite: signUp ? r.app.accounts.createInvite().code : "", tz: "America/Denver", next: "/account" });
      assert.equal(r.mail.sent.length, before + 1, "one email");
      const mail = r.mail.sent.at(-1)!;
      assert.equal(mail.subject, signUp ? "Finish signing up for Counterparts" : "Your Counterparts sign-in link");

      // The plain text (WARM2: shorter; CALM1: who and why first, no warning): the long link on its own line, the code.
      const link = /https?:\/\/\S+/.exec(mail.text)![0];
      const code = /in that same browser: (\S+)/.exec(mail.text)![1]!;
      assert.ok(mail.text.startsWith(`Counterparts\n\nYou asked to ${signUp ? "sign up for" : "sign in to"} Counterparts, the memory for your AI.\n\n${signUp ? "To finish signing up" : "To sign in"}, open this link on the device you want to use. It works once, for 15 minutes.\n\n${link}\n\n`));
      assert.match(mail.text, /\n\nIf you didn't ask for this, you can ignore this email\. The link signs in whoever opens it, so keep it to yourself\.\n$/);
      assert.doesNotMatch(mail.text + mail.html!, /anyone|never share/i, "no alarm lines (CALM1)");
      assert.ok(link.startsWith(`${r.origin}/login/link?token=`));

      // The HTML (WARM2: one link): the button; the code; the ignore line.
      const html = mail.html!;
      assert.ok(html.startsWith("<!doctype html>"));
      const hrefs = [...html.matchAll(/<a href="([^"]+)"/g)].map((m) => unescape(m[1]!));
      assert.deepEqual(hrefs, [link], "the button, nothing else");
      assert.match(html, new RegExp(`>${signUp ? "Finish signing up" : "Sign in to Counterparts"}</a>`));
      assert.ok(html.includes(`>${code}</div>`), "the code, exactly");
      assert.match(html, /It works once, for 15 minutes/);
      assert.match(html, /If you didn&#39;t ask for this, you can ignore this email\./);
      assert.doesNotMatch(html, /<script|<img|<link /i, "no scripts, images or fetched stylesheets");

      // The button's link is the one that signs in.
      const opened = await browser.go(hrefs[0]!);
      const fields = formFields(await opened.text(), "/login/link")!;
      const pressed = await browser.go("/login/link", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields).toString() });
      assert.equal(pressed.status, 303);
      assert.equal(pressed.headers.get("location"), "/account");
    }
  });

  test("Resend gets the HTML and the plain text together; a mail with no HTML sends none", async () => {
    const bodies: Record<string, unknown>[] = [];
    const mailer = resendMailer({ apiKey: "re_test_generated", from: "Counterparts <memory@counterparts.ai>", fetchFn: (async (_url: string, init: RequestInit) => (bodies.push(JSON.parse(String(init.body)) as Record<string, unknown>), new Response("{}", { status: 200 }))) as unknown as typeof fetch });
    await mailer.send({ to: "a@example.com", subject: "s", text: "t", html: "<p>h</p>" });
    await mailer.send({ to: "a@example.com", subject: "s", text: "t" });
    assert.equal(bodies[0]!["text"], "t");
    assert.equal(bodies[0]!["html"], "<p>h</p>");
    assert.equal(bodies[1]!["text"], "t");
    assert.ok(!("html" in bodies[1]!));
  });
});

describe("the account page's connections (OB1)", () => {
  test("two claude.ai connections and one ChatGPT: three rows told apart by name, times, use and whether they're still signed in", async () => {
    const r = await open();
    const email = "three@example.com";
    const first = await connect(r, { clientId: CLAUDE_AI_ID, email, invite: r.app.accounts.createInvite().code });
    // Each later connection from a browser of its own, signed in to the same account.
    const second = await connect(r, { clientId: CLAUDE_AI_ID, signIn: (b, next) => signInByLink(r, b, email, "", next) });
    const gpt = await connect(r, { clientId: CHATGPT.client_id, redirectUri: CHATGPT.redirect_uris[0]!, signIn: (b, next) => signInByLink(r, b, email, "", next) });
    const personId = r.app.accounts.personByIdentity("email", email)!;

    // The first is used; the second was made days earlier and its tokens have lapsed (as Mike's 10-29 one may have).
    assert.equal((await rpc(`${r.origin}/mcp`, "tools/list", undefined, bearer(first.access))).status, 200);
    const grants = await r.app.oauth.connections.list(personId);
    assert.equal(grants.length, 3);
    const claudeGrants = grants.filter((g) => g.client === "claude.ai");
    assert.equal(claudeGrants.length, 2);
    const unusedId = claudeGrants.find((g) => g.lastUsedAt === null)!.id;
    const db = r.app.oauth.store.db;
    const threeDaysAgo = Math.floor(Date.now() / 1000) - 3 * 24 * 3600;
    db.run("UPDATE oidc SET payload = json_set(payload, '$.iat', ?) WHERE model = 'Grant' AND key = ?", threeDaysAgo, unusedId);
    db.run("UPDATE oidc SET expires_at = ? WHERE grant_id = ? AND model IN ('AccessToken', 'RefreshToken')", Date.now() - 1000, unusedId);
    void second;
    void gpt;

    const html = await (await first.browser.go("/account")).text();
    const rows = [...html.matchAll(/<li><strong>([^<]+)<\/strong> <span class="muted">— ([^<]+)<\/span>/g)].map((m) => ({ name: m[1]!, facts: m[2]! }));
    assert.equal(rows.length, 3, html);
    // ACC1: live first, the most recently used first; the older of two claude.ai rows says so.
    assert.deepEqual(
      rows.map((x) => x.name),
      ["claude.ai", "ChatGPT", "claude.ai (older)"],
    );
    assert.equal(new Set(rows.map((x) => `${x.name} ${x.facts}`)).size, 3, "no two rows read the same");
    const used = rows[0]!;
    const lapsed = rows[2]!;
    assert.match(used.facts, /^connected \d{4}-\d\d-\d\d \d\d:\d\d; last used \d{4}-\d\d-\d\d \d\d:\d\d$/);
    assert.match(lapsed.facts, /^connected \d{4}-\d\d-\d\d \d\d:\d\d; last used never$/);
    assert.match(rows[1]!.facts, /^connected \d{4}-\d\d-\d\d \d\d:\d\d; last used never$/);
    assert.equal([...html.matchAll(/Not working: <a href="#setup">connect again<\/a>/g)].length, 1, "only the lapsed row");
    // In the person's own zone (signed up with America/Denver), and the page says so.
    assert.match(html, /Times are in your time zone \(America\/Denver\)\./);
    assert.ok(used.facts.includes(connectionTimes("America/Denver").when(grants.find((g) => g.id !== unusedId && g.client === "claude.ai")!.createdAt)));
    // Disconnect works as before: one form per row.
    assert.equal([...html.matchAll(/action="\/account\/disconnect"/g)].length, 3);
  });

  test("a rotated refresh token: active while the newer one is unspent; signed out once its only refresh token is consumed and no access token lives", async () => {
    const r = await open();
    const c = await connect(r, { clientId: CLAUDE_AI_ID, email: "rotate@example.com", invite: r.app.accounts.createInvite().code });
    const personId = r.app.accounts.personByIdentity("email", "rotate@example.com")!;
    const [conn] = await r.app.oauth.connections.list(personId);
    const store = r.app.oauth.store;
    const db = store.db;
    // A real refresh: the old refresh token is consumed, a newer unconsumed one is issued.
    const res = await fetch(`${r.origin}/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" }, body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: c.refresh, client_id: CLAUDE_AI_ID }).toString() });
    assert.equal(res.status, 200, await res.clone().text());
    const refreshRows = (): { consumed_at: number | null }[] => db.all("SELECT consumed_at FROM oidc WHERE model = 'RefreshToken' AND grant_id = ?", conn!.id);
    assert.ok(refreshRows().some((x) => x.consumed_at !== null), "the old refresh token is consumed");
    assert.ok(refreshRows().some((x) => x.consumed_at === null), "a newer one is unspent");
    // No access token alive: the newer unconsumed refresh token alone keeps it active.
    db.run("UPDATE oidc SET expires_at = ? WHERE grant_id = ? AND model = 'AccessToken'", Date.now() - 1000, conn!.id);
    assert.equal(store.grantActive(conn!.id), true);
    // Every refresh token consumed (its only one spent, none newer): signed out.
    db.run("UPDATE oidc SET consumed_at = ? WHERE grant_id = ? AND model = 'RefreshToken'", Math.floor(Date.now() / 1000), conn!.id);
    assert.equal(store.grantActive(conn!.id), false);
    assert.match(await (await c.browser.go("/account")).text(), /Not working: <a href="#setup">connect again<\/a>/);
  });

  test("names: known CIMD ids by product, by exact id only; anything else keeps clientLabel's host", () => {
    assert.equal(connectionName("https://claude.ai/oauth/mcp-oauth-client-metadata", []), "claude.ai");
    assert.equal(connectionName("https://claude.ai/oauth/claude-code-client-metadata", []), "Claude Code");
    assert.equal(connectionName("https://chatgpt.com/oauth/client.json", []), "ChatGPT");
    assert.equal(connectionName("https://chatgpt.com/oauth/other.json", []), "chatgpt.com");
    assert.equal(connectionName("abc", ["https://claude.ai/api/mcp/auth_callback"], "ChatGPT"), "claude.ai (calls itself “ChatGPT”)");
    assert.equal(connectionName("toString", []), "an app");
  });

  test("times: the person's zone, or UTC for none or an unknown one", () => {
    const t = Date.UTC(2026, 10, 4, 21, 5);
    assert.equal(connectionTimes("America/Denver").when(t), "2026-11-04 14:05");
    assert.equal(connectionTimes(null).when(t), "2026-11-04 21:05");
    assert.equal(connectionTimes("Not/AZone").zoneName, "in UTC");
  });
});
