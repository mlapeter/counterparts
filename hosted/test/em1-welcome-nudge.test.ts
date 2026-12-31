/**
 * EM1 (Mike, 2026-12-02): a new account's welcome email and one day-two nudge, through the real doors: sign-up
 * by POST /login and the link's press, the memory mailer, an injected clock standing in for the 48 hours, and
 * the app's own sweep (and once its timer). New sign-ups only; each email at most once, across restarts; the
 * nudge only while nothing has connected; reply-to support; the text and HTML parts say the same.
 *
 * Hermetic: a temp data root per test, removed after it. No network, no live store.
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { NUDGE_AFTER_MS } from "../src/accounts.js";
import { openDb } from "../../src/core/store/db.js";
import type { AppOptions } from "../src/app.js";
import type { Mail } from "../src/egress.js";
import { RESEND_ENDPOINT, memoryMailer, resendMailer } from "../src/egress.js";
import { SUPPORT_REPLY_TO, WELCOME_CLAUDE_STEPS, nudgeMail, welcomeMail } from "../src/email.js";
import { eventLine } from "../src/main.js";
import { formFields, pressLink, tempRoot } from "./helpers.js";
import { Browser, connect, csrfOf, rig, signInByLink } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

// Mike's words (12-23), copied here by hand: importing the constant would let a changed word through.
const CHATGPT_WORDS =
  "Using ChatGPT? Do this on a computer, and pick the ChatGPT tab on that page. ChatGPT will show a warning about adding a server yourself. If it won't let you, reply and tell me which plan you're on.";
const CLAUDE_AI_ID = "https://claude.ai/oauth/mcp-oauth-client-metadata";
const CLAUDE_AI_DOC = { client_id: CLAUDE_AI_ID, client_name: "Claude", redirect_uris: ["https://claude.ai/api/mcp/auth_callback"], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] };
const WELCOME = "Welcome to Counterparts"; // WARM1: the welcome is a short note now
const NUDGE = "Your Counterparts memory is still empty";
const HOUR = 60 * 60 * 1000;

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("em1");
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

/** The fake clock: a start on a whole hour, so the hourly cap's hour is predictable. */
const clock = { t: Math.floor(Date.now() / HOUR) * HOUR + 60_000 };

async function open(extra: Partial<AppOptions> = {}): Promise<Rig> {
  // EM2: onboarding mail needs a cookie key (its stop links are sealed under it).
  const r = await rig(tmp.root, { onboardingMail: true, now: () => clock.t, cookieKeys: ["k".repeat(40)], ...extra });
  closers.push(() => r.close());
  r.cimd.set(CLAUDE_AI_ID, CLAUDE_AI_DOC);
  return r;
}

const ofSubject = (r: Rig, subject: string): Mail[] => r.mail.sent.filter((m) => m.subject === subject);

/** The welcome isn't awaited by the page: wait for the mailer to have it (or for nothing more to come). */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((res) => setTimeout(res, 10));
}

async function signUp(r: Rig, email: string): Promise<string> {
  await signInByLink(r, new Browser(r.origin), email, r.app.accounts.createInvite().code, "/account");
  await settle();
  const id = r.app.accounts.personByIdentity("email", email);
  assert.ok(id !== null, "the sign-up made a person");
  return id;
}

/** HTML down to its words: tags dropped, the entities `escapeHtml` makes undone, whitespace folded. */
function words(html: string): string {
  return html
    .replace(/<[^>]+>/g, "")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
}

/** WARM1: the links a note's text holds before its stop line (the stop line itself is checked by EM2's tests). */
function oneLinkAndStop(text: string): string[] {
  const at = text.indexOf("Don't want these emails? Stop them: ");
  assert.ok(at > 0, "the stop line");
  assert.equal((text.slice(at).match(/https?:\/\/\S+/g) ?? []).length, 1, "the stop line has its one link");
  return text.slice(0, at).match(/https?:\/\/\S+/g) ?? [];
}

function partsAgree(m: { text: string; html?: string }): void {
  assert.ok(m.html !== undefined, "an HTML part");
  const html = words(m.html);
  const hrefs = [...m.html.matchAll(/href="([^"]+)"/g)].map((x) => x[1]!.replace(/&amp;/g, "&"));
  for (const para of m.text.split("\n\n").map((p) => p.trim().replace(/\s+/g, " ")).filter((p) => p.length > 0)) {
    // WALK4 (2): the account page is the HTML's button, and the stop line links the words "Stop them"; the text
    // keeps both addresses. Any other paragraph says the same words in both parts, a link as its address.
    const stop = /^Don't want these emails\? Stop them: (\S+)$/.exec(para);
    if (/^https?:\/\/\S+$/.test(para)) assert.ok(hrefs.includes(para), `the HTML links ${para}`);
    else if (stop !== null) assert.ok(html.includes("Don't want these emails? Stop them.") && hrefs.includes(stop[1]!), "the stop line, as a word link");
    else assert.ok(html.includes(para), `the HTML says: ${para}`);
  }
  for (const href of [...m.html.matchAll(/href="([^"]+)"/g)].map((x) => x[1]!)) assert.ok(m.text.includes(href), `the text has ${href}`);
}

describe("EM1: the welcome", () => {
  test("a sign-up gets the welcome once, after the press (not with the link), reply-to support; a later sign-in gets none", async () => {
    clock.t = Math.floor(Date.now() / HOUR) * HOUR + 60_000;
    const r = await open();
    const browser = new Browser(r.origin);
    const form = await (await browser.go("/login?next=/account")).text();
    const csrf = /name="csrf" value="([^"]+)"/.exec(form)![1]!;
    await browser.form("/login", { csrf, email: "new@example.com", invite: r.app.accounts.createInvite().code, tz: "UTC", next: "/account" });
    await settle();
    // Only the sign-in link so far: the welcome waits for the account to exist.
    assert.deepEqual(
      r.mail.sent.map((m) => m.subject),
      ["Finish signing up for Counterparts"],
    );
    const link = /https?:\/\/\S+/.exec(r.mail.sent[0]!.text)![0];
    await pressLink(browser, link);
    await settle();
    const welcome = ofSubject(r, WELCOME);
    assert.equal(welcome.length, 1);
    assert.equal(welcome[0]!.to, "new@example.com");
    assert.equal(welcome[0]!.replyTo, SUPPORT_REPLY_TO);
    // WARM1: a short note. ONE link in the body, the server's own account page (which asks which AI); the stop
    // line after the sign-off; no plan claim (and, since ONB 5, claude.ai's steps in words, below).
    const w = welcome[0]!.text;
    assert.ok(w.startsWith("Hi,\n\nThanks for signing up for Counterparts."));
    assert.ok(w.includes(`\n\n${r.origin}/account\n\n`));
    // WALK6: it says there are a few short steps, AI-neutral (it goes to ChatGPT and Gemini people too, WARM1); no longer "the one thing left".
    assert.ok(w.includes("Connecting it to the AI you use takes a few short steps, and your account page walks you through each one, for claude.ai, ChatGPT or Gemini (beta):"));
    assert.doesNotMatch(w, /one thing left|four short steps|Add the connector/);
    assert.ok(w.includes("just reply to this email"));
    // Board #27 (Mike, 12-03): signed by him; the sender's name stays Counterparts.
    assert.ok(w.includes("\n\nMike, Counterparts founder\n\nDon't want these emails? Stop them: "));
    assert.doesNotMatch(w, /about five minutes|Keep this email/, "WARM2: shorter");
    assert.deepEqual(oneLinkAndStop(w), [`${r.origin}/account`]);
    assert.doesNotMatch(w, /\n\n[0-9]\. |Free plan|Pro plan|Max plan|Team plan|@Counterparts/, "no numbered steps, no plan claim");
    // ONB 5 (12-16, Mike's call; it overrides WARM1's "no steps"): claude.ai's three steps in words, right under the
    // button, one paragraph each; still no link of their own (oneLinkAndStop above) and not the instruction block.
    assert.ok(w.includes(`\n\n${r.origin}/account\n\n${CHATGPT_WORDS}\n\n${WELCOME_CLAUDE_STEPS.join("\n\n")}\n\nIf anything gets stuck`), w);
    // The same way in as the account page's step 1 (the directory), and the name the directory lists it under.
    assert.ok(w.includes("First, add Counterparts Memory from Claude's directory: step 1 on your account page has the link. Click Add, sign in with this email address, and click Allow."), w);
    assert.ok(!w.includes("custom connector"), w);
    assert.ok(w.includes("claude.ai/plugins") && w.includes("Permissions tab") && w.includes("Always allow") && w.includes("Delete a memory on Needs approval") && w.includes("Settings > Your Claude"));
    // The fresh review (12-16): each step can be done from the email: where the link is, Allow, the route to the tab, Save changes.
    assert.ok(w.includes("Then, at claude.ai/plugins, click Counterparts Memory under Your plugins") && w.includes("click Save changes: one paste, about 30 seconds"));
    assert.ok(!w.includes("call its wake tool"), "the block stays on the account page");
    partsAgree(welcome[0]!);
    const id = r.app.accounts.personByIdentity("email", "new@example.com")!;
    assert.deepEqual(r.app.accounts.auditOf(id).filter((a) => a.action.startsWith("mail.")).map((a) => a.action), ["mail.welcome"]);

    // Signing in again, by link: no second welcome.
    await signInByLink(r, new Browser(r.origin), "new@example.com", "", "/account");
    await settle();
    assert.equal(ofSubject(r, WELCOME).length, 1);
  });

  test("off (the default for createApp): no welcome, no nudge, and the account is never marked", async () => {
    clock.t = Math.floor(Date.now() / HOUR) * HOUR + 60_000;
    const r = await open({ onboardingMail: false });
    const id = await signUp(r, "quiet@example.com");
    assert.equal(r.app.accounts.onboardMail(id), null);
    clock.t += NUDGE_AFTER_MS + HOUR;
    assert.equal(await r.app.sendDueNudges(), 0);
    assert.equal(ofSubject(r, WELCOME).length + ofSubject(r, NUDGE).length, 0);
  });
});

describe("EM1: the day-two nudge", () => {
  test("once, at 48 hours, only while unconnected; never twice, across a restart", async () => {
    clock.t = Math.floor(Date.now() / HOUR) * HOUR + 60_000;
    const r = await open();
    const id = await signUp(r, "later@example.com");
    clock.t += NUDGE_AFTER_MS - HOUR;
    assert.equal(await r.app.sendDueNudges(), 0, "not before 48 hours");
    clock.t += 2 * HOUR;
    assert.equal(await r.app.sendDueNudges(), 1);
    const nudge = ofSubject(r, NUDGE);
    assert.equal(nudge.length, 1);
    assert.equal(nudge[0]!.to, "later@example.com");
    assert.equal(nudge[0]!.replyTo, SUPPORT_REPLY_TO);
    // WARM1: the same treatment as the welcome: a note, the account page its one link.
    assert.ok(nudge[0]!.text.startsWith("Hi,\n\nYou signed up for Counterparts two days ago"));
    assert.ok(nudge[0]!.text.includes("This is the only reminder I'll send."));
    assert.ok(nudge[0]!.text.includes(`\n\n${r.origin}/account\n\n${CHATGPT_WORDS}\n\nStuck?`), nudge[0]!.text);
    assert.ok(nudge[0]!.text.includes("the steps for claude.ai, ChatGPT and Gemini (beta):"));
    assert.ok(nudge[0]!.text.includes("\n\nMike, Counterparts founder\n\n"));
    assert.doesNotMatch(nudge[0]!.text, /about five minutes/);
    assert.deepEqual(oneLinkAndStop(nudge[0]!.text), [`${r.origin}/account`]);
    partsAgree(nudge[0]!);
    assert.equal(r.app.accounts.onboardMail(id), "done");
    assert.equal(await r.app.sendDueNudges(), 0, "not twice");

    // A restart on the same volume: still once.
    await r.close();
    closers.splice(0);
    const again = await open();
    clock.t += 24 * HOUR;
    assert.equal(await again.app.sendDueNudges(), 0);
    assert.equal(ofSubject(again, NUDGE).length, 0);
    assert.deepEqual(again.app.accounts.auditOf(id).filter((a) => a.action.startsWith("mail.")).map((a) => a.action), ["mail.welcome", "mail.nudge"]);
  });

  test("never for a connected account (a grant, or a tool call), a suspended one, a delete pending, or a reviewer", async () => {
    clock.t = Math.floor(Date.now() / HOUR) * HOUR + 60_000;
    const r = await open();
    // Connected as claude.ai (a grant), never called a tool.
    const browser = new Browser(r.origin);
    await signInByLink(r, browser, "granted@example.com", r.app.accounts.createInvite().code, "/account");
    await connect(r, { browser, clientId: CLAUDE_AI_ID, signIn: async () => assert.fail("already signed in") });
    const granted = r.app.accounts.personByIdentity("email", "granted@example.com")!;
    // A tool call on record, no grant left.
    const seen = await signUp(r, "seen@example.com");
    r.app.accounts.noteSeen(seen);
    const suspended = await signUp(r, "suspended@example.com");
    r.app.accounts.setState(suspended, "suspended");
    const pending = await signUp(r, "pending@example.com");
    assert.ok((await r.app.scheduleDelete(pending)) !== null);
    const reviewer = r.app.accounts.createReviewer({ email: "reviewer@example.com", days: 30 });
    assert.ok(!("refusal" in reviewer));
    assert.equal(ofSubject(r, WELCOME).length, 4, "a welcome each for the four sign-ups, none for the reviewer");

    clock.t += NUDGE_AFTER_MS + HOUR;
    assert.equal(await r.app.sendDueNudges(), 0);
    assert.equal(ofSubject(r, NUDGE).length, 0);
    // The connected one is settled for good, even if it disconnects later.
    assert.equal(r.app.accounts.onboardMail(granted), "done");
    assert.equal(r.app.accounts.onboardMail(reviewer.personId), null);
  });

  test("accounts from before (made while it was off) never get either, once it's on", async () => {
    clock.t = Math.floor(Date.now() / HOUR) * HOUR + 60_000;
    const before = await open({ onboardingMail: false });
    const old = await signUp(before, "old@example.com");
    await before.close();
    closers.splice(0);
    const r = await open();
    clock.t += NUDGE_AFTER_MS + HOUR;
    assert.equal(await r.app.sendDueNudges(), 0);
    // Signing in again after it's on: still no welcome (it is for a sign-up's account).
    await signInByLink(r, new Browser(r.origin), "old@example.com", "", "/account");
    await settle();
    assert.equal(ofSubject(r, WELCOME).length + ofSubject(r, NUDGE).length, 0);
    assert.equal(r.app.accounts.onboardMail(old), null);
  });

  test("within the hourly email cap: past it, the rest wait for the next hour", async () => {
    clock.t = Math.floor(Date.now() / HOUR) * HOUR + 60_000;
    const r = await open();
    await signUp(r, "one@example.com");
    await signUp(r, "two@example.com");
    await signUp(r, "three@example.com");
    r.app.accounts.setEmailsPerHour(2);
    clock.t += NUDGE_AFTER_MS + HOUR;
    assert.equal(await r.app.sendDueNudges(), 2);
    assert.equal(await r.app.sendDueNudges(), 0, "the hour's two are used");
    clock.t += HOUR;
    assert.equal(await r.app.sendDueNudges(), 1);
    assert.deepEqual(ofSubject(r, NUDGE).map((m) => m.to).sort(), ["one@example.com", "three@example.com", "two@example.com"]);
    // A cap of 0 sends none.
    r.app.accounts.setEmailsPerHour(0);
    await signUp(r, "four@example.com");
    clock.t += NUDGE_AFTER_MS + HOUR;
    assert.equal(await r.app.sendDueNudges(), 0);
  });

  test("a welcome that fails to send: audited and logged by tag, the sign-up lands on /account, the nudge still goes", async () => {
    clock.t = Math.floor(Date.now() / HOUR) * HOUR + 60_000;
    const mem = memoryMailer();
    const events: string[] = [];
    const r = await open({
      mailer: {
        async send(m: Mail): Promise<void> {
          if (m.subject === WELCOME) throw new Error("provider down");
          await mem.send(m);
        },
      },
      onEvent: (name, store) => events.push(eventLine(name, store)),
    });
    (r as { mail: { sent: Mail[] } }).mail = mem;
    const pressed = await signInByLink(r, new Browser(r.origin), "first@example.com", r.app.accounts.createInvite().code, "/account");
    assert.equal(pressed.headers.get("location"), "/account");
    await settle();
    const id = r.app.accounts.personByIdentity("email", "first@example.com")!;
    assert.deepEqual(r.app.accounts.auditOf(id).filter((a) => a.action.startsWith("mail.")).map((a) => a.action), ["mail.welcome", "mail.welcome.failed"]);
    assert.ok(events.some((e) => /mail\.welcome\.failed storeTag=[0-9a-f]+/.test(e)));
    assert.ok(!events.some((e) => e.includes("first@")), "never the address");
    clock.t += NUDGE_AFTER_MS + HOUR;
    assert.equal(await r.app.sendDueNudges(), 1);
    assert.equal(ofSubject(r, NUDGE).length, 1);
  });

  test("a deleted account's row keeps no mark", async () => {
    clock.t = Math.floor(Date.now() / HOUR) * HOUR + 60_000;
    const r = await open();
    const id = await signUp(r, "gone@example.com");
    assert.equal(r.app.accounts.onboardMail(id), "welcomed");
    await r.app.deleteAccount(id);
    assert.equal(r.app.accounts.onboardMail(id), null);
    clock.t += NUDGE_AFTER_MS + HOUR;
    assert.equal(await r.app.sendDueNudges(), 0);
  });

  test("a failed send is audited and logged by tag, and not tried again", async () => {
    clock.t = Math.floor(Date.now() / HOUR) * HOUR + 60_000;
    const mem = memoryMailer();
    const events: string[] = [];
    const r = await open({
      mailer: {
        async send(m: Mail): Promise<void> {
          if (m.subject === NUDGE) throw new Error("provider down");
          await mem.send(m);
        },
      },
      onEvent: (name, store) => events.push(eventLine(name, store)),
    });
    // The rig's own memory mailer isn't the one in use: read `mem`.
    (r as { mail: { sent: Mail[] } }).mail = mem;
    const id = await signUp(r, "unlucky@example.com");
    clock.t += NUDGE_AFTER_MS + HOUR;
    assert.equal(await r.app.sendDueNudges(), 0);
    assert.equal(await r.app.sendDueNudges(), 0);
    assert.deepEqual(r.app.accounts.auditOf(id).filter((a) => a.action.startsWith("mail.")).map((a) => a.action), ["mail.welcome", "mail.nudge", "mail.nudge.failed"]);
    const line = events.find((e) => e.includes("mail.nudge.failed"));
    assert.ok(line !== undefined && /storeTag=[0-9a-f]+/.test(line));
    assert.ok(!events.some((e) => e.includes("unlucky")), "never the address");
  });

  test("the app's own timer sends it", async () => {
    clock.t = Math.floor(Date.now() / HOUR) * HOUR + 60_000;
    const r = await open({ finishEveryMs: 20 });
    await r.app.start();
    await signUp(r, "timer@example.com");
    clock.t += NUDGE_AFTER_MS + HOUR;
    for (let i = 0; i < 100 && ofSubject(r, NUDGE).length === 0; i++) await new Promise((res) => setTimeout(res, 20));
    assert.equal(ofSubject(r, NUDGE).length, 1);
    await new Promise((res) => setTimeout(res, 100));
    assert.equal(ofSubject(r, NUDGE).length, 1, "still one after more ticks");
  });
});

describe("EM1: review round (12-02)", () => {
  test("a sign-up by the emailed CODE (POST /login/code) gets the welcome once too", async () => {
    clock.t = Math.floor(Date.now() / HOUR) * HOUR + 60_000;
    const r = await open();
    const browser = new Browser(r.origin);
    const form = await (await browser.go("/login?next=/account")).text();
    const sent = await (await browser.form("/login", { csrf: csrfOf(form), email: "coded@example.com", invite: r.app.accounts.createInvite().code, tz: "UTC", next: "/account" })).text();
    const code = /in that same browser: (\d{6})/.exec(r.mail.sent.at(-1)!.text)![1]!;
    const res = await browser.form("/login/code", { ...formFields(sent, "/login/code")!, code });
    assert.equal(res.headers.get("location"), "/account");
    await settle();
    assert.deepEqual(ofSubject(r, WELCOME).map((m) => m.to), ["coded@example.com"]);
  });

  test("the first grant settles it: connect, then disconnect inside 48 hours, and no nudge", async () => {
    clock.t = Math.floor(Date.now() / HOUR) * HOUR + 60_000;
    const r = await open();
    const browser = new Browser(r.origin);
    await signInByLink(r, browser, "flaky@example.com", r.app.accounts.createInvite().code, "/account");
    const id = r.app.accounts.personByIdentity("email", "flaky@example.com")!;
    assert.equal(r.app.accounts.onboardMail(id), "welcomed");
    await connect(r, { browser, clientId: CLAUDE_AI_ID, signIn: async () => assert.fail("already signed in") });
    assert.equal(r.app.accounts.onboardMail(id), "done", "settled at the grant, before any sweep");
    const account = await (await browser.go("/account")).text();
    await browser.form("/account/disconnect", formFields(account, "/account/disconnect")!);
    assert.match(await (await browser.go("/account")).text(), /<h1>Connect your AI<\/h1>/, "disconnected: nothing connected now");
    clock.t += NUDGE_AFTER_MS + HOUR;
    assert.equal(await r.app.sendDueNudges(), 0);
    assert.equal(ofSubject(r, NUDGE).length, 0);
  });

  test("never late: suspended through the window, reactivated on day 10, no nudge (settled unsent)", async () => {
    clock.t = Math.floor(Date.now() / HOUR) * HOUR + 60_000;
    const r = await open();
    const id = await signUp(r, "paused@example.com");
    r.app.accounts.setState(id, "suspended");
    clock.t += NUDGE_AFTER_MS + HOUR;
    assert.equal(await r.app.sendDueNudges(), 0);
    clock.t += 8 * 24 * HOUR;
    r.app.accounts.setState(id, "active");
    assert.equal(await r.app.sendDueNudges(), 0);
    assert.equal(r.app.accounts.onboardMail(id), "done");
    assert.equal(ofSubject(r, NUDGE).length, 0);
  });

  test("a real accounts database from before the column: the ALTER adds it, its accounts get neither email", async () => {
    clock.t = Math.floor(Date.now() / HOUR) * HOUR + 60_000;
    const before = await open({ onboardingMail: false });
    const old = await signUp(before, "veteran@example.com");
    await before.close();
    closers.splice(0);
    // The file as an older build left it: no onboard_mail column at all.
    const path = join(tmp.root, "data", "control", "accounts.sqlite");
    const db = openDb(path);
    db.exec("ALTER TABLE people DROP COLUMN onboard_mail");
    assert.ok(!db.all<{ name: string }>("PRAGMA table_info(people)").some((c) => c.name === "onboard_mail"));
    db.close();
    const r = await open();
    assert.equal(r.app.accounts.onboardMail(old), null);
    await signInByLink(r, new Browser(r.origin), "veteran@example.com", "", "/account");
    clock.t += NUDGE_AFTER_MS + HOUR;
    assert.equal(await r.app.sendDueNudges(), 0);
    await settle();
    assert.equal(ofSubject(r, WELCOME).length + ofSubject(r, NUDGE).length, 0);
    // A sign-up on the upgraded file is marked as any.
    const fresh = await signUp(r, "newcomer@example.com");
    assert.equal(r.app.accounts.onboardMail(fresh), "welcomed");
  });

  test("an emailed /account#chatgpt survives sign-in, and the page has the ChatGPT steps under that id, not folded (SU3)", async () => {
    clock.t = Math.floor(Date.now() / HOUR) * HOUR + 60_000;
    const { safeNext } = await import("../src/web.js");
    assert.equal(safeNext("/account#chatgpt"), "/account#chatgpt");
    assert.equal(safeNext("/account#setup"), "/account#setup");
    assert.equal(safeNext("/account#x\"><script>"), "/account");
    assert.equal(safeNext("/oauth/allow/abc#chatgpt"), "/oauth/allow/abc");
    const r = await open();
    const login = await (await new Browser(r.origin).go("/login?next=/account")).text();
    assert.ok(login.includes("n.value+=h"), "the login page carries the hash into next");
    const browser = new Browser(r.origin);
    const res = await signInByLink(r, browser, "hash@example.com", r.app.accounts.createInvite().code, "/account#chatgpt");
    assert.equal(res.headers.get("location"), "/account#chatgpt");
    const account = await (await browser.go("/account")).text();
    assert.ok(account.includes('<section class="cp-wiz" id="chatgpt">\n<h2>In ChatGPT</h2>'));
    assert.doesNotMatch(account, /<details id="chatgpt"/);
  });
});

describe("EM1: the mail itself", () => {
  test("Resend is sent reply_to when a mail has one, and nothing extra when not", async () => {
    const bodies: Record<string, unknown>[] = [];
    const m = resendMailer({ apiKey: "re_test_generated", from: "Counterparts <memory@counterparts.ai>", fetchFn: (async (url: string, init: RequestInit) => (assert.equal(url, RESEND_ENDPOINT), bodies.push(JSON.parse(String(init.body)) as Record<string, unknown>), new Response("{}", { status: 200 }))) as unknown as typeof fetch });
    await m.send({ to: "a@example.com", ...welcomeMail("https://app.counterparts.ai", "https://app.counterparts.ai/unsubscribe?t=x"), replyTo: SUPPORT_REPLY_TO });
    await m.send({ to: "a@example.com", subject: "s", text: "t" });
    assert.equal(bodies[0]!["reply_to"], "support@counterparts.ai");
    assert.ok(typeof bodies[0]!["html"] === "string");
    assert.ok(!("reply_to" in bodies[1]!));
  });

  test("both emails: the text and HTML say the same, with production's addresses", () => {
    for (const m of [welcomeMail("https://app.counterparts.ai", "https://app.counterparts.ai/unsubscribe?t=x"), nudgeMail("https://app.counterparts.ai/", "https://app.counterparts.ai/unsubscribe?t=x")]) {
      partsAgree(m);
      // WARM1: one link in the body, production's account page; the stop link after it. WALK4 (2): in the HTML that
      // link is the one pill button, and the stop line's link is the words "Stop them", not its long address.
      assert.deepEqual(oneLinkAndStop(m.text), ["https://app.counterparts.ai/account"]);
      const links = [...m.html.matchAll(/<a href="([^"]+)"[^>]*>([^<]*)<\/a>/g)].map((x) => ({ href: x[1]!, words: x[2]!, pill: x[0].includes("border-radius:999px") }));
      assert.deepEqual(links, [
        { href: "https://app.counterparts.ai/account", words: "Connect your AI", pill: true },
        { href: "https://app.counterparts.ai/unsubscribe?t=x", words: "Stop them", pill: false },
      ]);
      assert.doesNotMatch(m.html, /<img\b/i, "no image, nothing to track");
      assert.ok(!m.text.includes("counterparts.ai//"));
    }
  });
});
