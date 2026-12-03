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
import { SUPPORT_REPLY_TO, nudgeMail, welcomeMail } from "../src/email.js";
import { eventLine } from "../src/main.js";
import { formFields, pressLink, tempRoot } from "./helpers.js";
import { Browser, connect, csrfOf, rig, signInByLink } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

const CLAUDE_AI_ID = "https://claude.ai/oauth/mcp-oauth-client-metadata";
const CLAUDE_AI_DOC = { client_id: CLAUDE_AI_ID, client_name: "Claude", redirect_uris: ["https://claude.ai/api/mcp/auth_callback"], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] };
const WELCOME = "Counterparts: four steps left, about five minutes";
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

function partsAgree(m: { text: string; html?: string }): void {
  assert.ok(m.html !== undefined, "an HTML part");
  const html = words(m.html);
  for (const para of m.text.split("\n\n").map((p) => p.trim().replace(/\s+/g, " ")).filter((p) => p.length > 0)) {
    // A link is its own address in both parts, so the words match exactly, link included.
    assert.ok(html.includes(para), `the HTML says: ${para}`);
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
    // The server's own origin in its links; the words as approved.
    assert.ok(welcome[0]!.text.includes(`paste this address and finish adding it: ${r.origin}/mcp`));
    assert.ok(welcome[0]!.text.includes(`Copy it from your account page: ${r.origin}/account#setup`));
    assert.ok(welcome[0]!.text.includes(`Using ChatGPT? Start a message with @Counterparts to use it. Steps on your account page (it works on ChatGPT's free plan, on the web): ${r.origin}/account#chatgpt`));
    // Numbered as /account numbers them (step 1, the account, is done); the site's #connect, no "pictures".
    assert.ok(welcome[0]!.text.includes("\n\n2. Open https://claude.ai/plugins") && welcome[0]!.text.includes("\n\n5. Start a new chat"));
    assert.ok(welcome[0]!.text.includes("Steps 3 and 4 matter most."));
    assert.ok(welcome[0]!.text.includes("The same steps on counterparts.ai: https://counterparts.ai/claude-ai/#connect"));
    assert.doesNotMatch(welcome[0]!.text, /pictures|\n\n1\. /);
    assert.ok(welcome[0]!.text.includes("just reply to this email"));
    assert.doesNotMatch(welcome[0]!.text, /Free plan|Pro plan|Max plan|Team plan/, "no plan claim for claude.ai");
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
    assert.ok(nudge[0]!.text.startsWith("You signed up for Counterparts two days ago"));
    assert.ok(nudge[0]!.text.includes("This is the only reminder we'll send."));
    assert.ok(nudge[0]!.text.includes(`${r.origin}/account#chatgpt`));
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
    assert.match(await (await browser.go("/account")).text(), /One thing left/, "disconnected: nothing connected now");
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
    assert.ok(account.includes('<h2 id="chatgpt">Setting it up in ChatGPT</h2>'));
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
      assert.ok(m.text.includes("https://app.counterparts.ai/mcp") && m.text.includes("https://app.counterparts.ai/account#setup"));
      assert.ok(!m.text.includes("counterparts.ai//"));
    }
  });
});
