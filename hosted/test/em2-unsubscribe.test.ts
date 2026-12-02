/**
 * EM2 (2026-12-02): "stop these emails" for the welcome and the day-two nudge, through the real doors: a sign-up
 * by link, the welcome as the memory mailer got it, its link followed (GET: a page, nothing changed), the page's
 * button (POST), the app's own sweep; a mail provider's one-click POST (RFC 8058); tokens tampered with, signed
 * for another purpose, or a sign-in link's; a restart and a key rotation.
 *
 * Hermetic: a temp data root per test, removed after it. No network, no live store.
 */
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, test } from "node:test";

import { NUDGE_AFTER_MS } from "../src/accounts.js";
import type { AppOptions } from "../src/app.js";
import type { Mail } from "../src/egress.js";
import { RESEND_ENDPOINT, resendMailer } from "../src/egress.js";
import { csrfKey, unsubKey } from "../src/keys.js";
import { pressLink, tempRoot } from "./helpers.js";
import { Browser, signInByLink } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";
import { rig } from "./oauth-rig.js";

const WELCOME = "Counterparts: four steps left, about five minutes";
const NUDGE = "Your Counterparts memory is still empty";
const HOUR = 60 * 60 * 1000;
const KEY_A = "a".repeat(40);
const KEY_B = "b".repeat(40);

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("em2");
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

const clock = { t: Math.floor(Date.now() / HOUR) * HOUR + 60_000 };

async function open(extra: Partial<AppOptions> = {}): Promise<Rig> {
  const r = await rig(tmp.root, { onboardingMail: true, now: () => clock.t, cookieKeys: [KEY_A], ...extra });
  closers.push(() => r.close());
  return r;
}

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((res) => setTimeout(res, 10));
}

async function signUp(r: Rig, email: string): Promise<string> {
  await signInByLink(r, new Browser(r.origin), email, r.app.accounts.createInvite().code, "/account");
  await settle();
  const id = r.app.accounts.personByIdentity("email", email);
  assert.ok(id !== null);
  return id;
}

const ofSubject = (r: Rig, subject: string): Mail[] => r.mail.sent.filter((m) => m.subject === subject);
const LINE = /Don't want these emails\? Stop them: (\S+)/;

/** The stop link, as a reader of the plain text sees it. */
function stopLink(m: Mail): string {
  const hit = LINE.exec(m.text);
  assert.ok(hit !== null, `"${m.subject}" has the stop line in its text`);
  return hit[1]!;
}

const mailActions = (r: Rig, id: string): string[] => r.app.accounts.auditOf(id).map((a) => a.action).filter((a) => a.startsWith("mail."));

function tokenOf(link: string): string {
  return new URL(link).searchParams.get("t")!;
}

/** A provider's one-click POST: its own body (multipart here), no cookie, no CSRF, a foreign Origin. */
async function oneClick(link: string): Promise<Response> {
  const body = new FormData();
  body.set("List-Unsubscribe", "One-Click");
  return fetch(link, { method: "POST", body, headers: { origin: "https://mail.example.net" }, redirect: "manual" });
}

describe("EM2: the link in both emails", () => {
  test("in the text and the HTML of the welcome and the nudge, with the one-click headers; not in the sign-in email", async () => {
    clock.t = Math.floor(Date.now() / HOUR) * HOUR + 60_000;
    const r = await open();
    const id = await signUp(r, "both@example.com");
    clock.t += NUDGE_AFTER_MS + HOUR;
    assert.equal(await r.app.sendDueNudges(), 1);
    for (const m of [...ofSubject(r, WELCOME), ...ofSubject(r, NUDGE)]) {
      const link = stopLink(m);
      assert.ok(link.startsWith(`${r.origin}/unsubscribe?t=u1.`));
      assert.ok(m.html!.includes(`href="${link}"`), "the HTML part links the same address");
      assert.ok(m.html!.includes("Don&#39;t want these emails? Stop them:"));
      assert.deepEqual(m.headers, { "List-Unsubscribe": `<${link}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" });
      assert.ok(!link.includes("example.com") && !decodeURIComponent(link).includes("both@"), "no address in the link");
    }
    assert.equal(ofSubject(r, WELCOME).length + ofSubject(r, NUDGE).length, 2);
    // The sign-up's own email is transactional: no link, no headers.
    const signIn = r.mail.sent.find((m) => m.subject === "Finish signing up for Counterparts")!;
    assert.ok(!signIn.text.includes("/unsubscribe") && signIn.headers === undefined);
    assert.equal(r.app.accounts.mailOptedOut(id), false);
  });

  test("Resend is sent the headers; a mail without them sends none", async () => {
    const bodies: Record<string, unknown>[] = [];
    const m = resendMailer({ apiKey: "re_test_generated", from: "Counterparts <memory@counterparts.ai>", fetchFn: (async (url: string, init: RequestInit) => (assert.equal(url, RESEND_ENDPOINT), bodies.push(JSON.parse(String(init.body)) as Record<string, unknown>), new Response("{}", { status: 200 }))) as unknown as typeof fetch });
    await m.send({ to: "a@example.com", subject: "s", text: "t", headers: { "List-Unsubscribe": "<https://x/unsubscribe?t=1>", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } });
    await m.send({ to: "a@example.com", subject: "s", text: "t" });
    assert.deepEqual(bodies[0]!["headers"], { "List-Unsubscribe": "<https://x/unsubscribe?t=1>", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" });
    assert.ok(!("headers" in bodies[1]!));
  });
});

describe("EM2: following the link", () => {
  test("GET shows a page and changes nothing; its button stops them; the sweep then skips the person", async () => {
    clock.t = Math.floor(Date.now() / HOUR) * HOUR + 60_000;
    const r = await open();
    const id = await signUp(r, "stop@example.com");
    const link = stopLink(ofSubject(r, WELCOME)[0]!);

    // A mail scanner, then the person: GETs, twice. Nothing written.
    const browser = new Browser(r.origin);
    for (let i = 0; i < 2; i++) {
      const got = await browser.go(link);
      assert.equal(got.status, 200);
      const html = await got.text();
      assert.ok(html.includes("Stop these emails?"));
      assert.equal(got.headers.get("set-cookie"), null, "the page sets no cookie");
      assert.equal(r.app.accounts.mailOptedOut(id), false);
      assert.equal(r.app.accounts.onboardMail(id), "welcomed");
      assert.deepEqual(mailActions(r, id), ["mail.welcome"]);
    }
    const head = await fetch(link, { method: "HEAD" });
    assert.equal(head.status, 200);
    assert.equal(r.app.accounts.mailOptedOut(id), false);

    // The button.
    const page = await (await browser.go(link)).text();
    const action = /<form method="post" action="([^"]+)">/.exec(page)![1]!.replaceAll("&amp;", "&");
    assert.equal(action, `/unsubscribe?t=${tokenOf(link)}`);
    const done = await browser.go(action, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "" });
    assert.equal(done.status, 200);
    assert.ok((await done.text()).includes("We won't send you these emails again"));
    assert.equal(r.app.accounts.mailOptedOut(id), true);
    assert.equal(r.app.accounts.onboardMail(id), "done");
    assert.deepEqual(mailActions(r, id), ["mail.welcome", "mail.unsubscribed"]);

    // Opened again: already done, no button.
    const again = await (await browser.go(link)).text();
    assert.ok(again.includes("You're unsubscribed") && !again.includes("<form"));

    // Day two: no nudge.
    clock.t += NUDGE_AFTER_MS + HOUR;
    assert.equal(await r.app.sendDueNudges(), 0);
    assert.equal(ofSubject(r, NUDGE).length, 0);
    assert.deepEqual(mailActions(r, id), ["mail.welcome", "mail.unsubscribed"]);
  });

  test("the sweep skips an opted-out person even if their nudge were still marked to come", async () => {
    clock.t = Math.floor(Date.now() / HOUR) * HOUR + 60_000;
    const r = await open();
    const id = await signUp(r, "marked@example.com");
    assert.equal(r.app.accounts.unsubscribe(id), true);
    assert.equal(r.app.accounts.unsubscribe(id), false, "once");
    // Whatever set the mark back (a restore from before, a hand edit), the flag alone keeps the nudge away.
    (r.app.accounts as unknown as { db: { run(sql: string, ...a: unknown[]): void } }).db.run("UPDATE people SET onboard_mail = 'welcomed' WHERE id = ?", id);
    clock.t += NUDGE_AFTER_MS + HOUR;
    assert.equal(await r.app.sendDueNudges(), 0);
    assert.equal(ofSubject(r, NUDGE).length, 0);
  });

  test("one click: a provider's POST to the header's address stops them, multipart, no cookie, a foreign Origin; again is harmless", async () => {
    clock.t = Math.floor(Date.now() / HOUR) * HOUR + 60_000;
    const r = await open();
    const id = await signUp(r, "oneclick@example.com");
    const header = ofSubject(r, WELCOME)[0]!.headers!["List-Unsubscribe"]!;
    const link = /^<(.+)>$/.exec(header)![1]!;
    const res = await oneClick(link);
    assert.equal(res.status, 200);
    assert.equal(r.app.accounts.mailOptedOut(id), true);
    assert.equal((await oneClick(link)).status, 200, "a retry");
    assert.deepEqual(mailActions(r, id), ["mail.welcome", "mail.unsubscribed"], "audited once");
  });

  test("unsubscribing after the nudge went still records it", async () => {
    clock.t = Math.floor(Date.now() / HOUR) * HOUR + 60_000;
    const r = await open();
    const id = await signUp(r, "after@example.com");
    clock.t += NUDGE_AFTER_MS + HOUR;
    assert.equal(await r.app.sendDueNudges(), 1);
    assert.equal(r.app.accounts.onboardMail(id), "done");
    assert.equal((await oneClick(stopLink(ofSubject(r, NUDGE)[0]!))).status, 200);
    assert.equal(r.app.accounts.mailOptedOut(id), true);
  });

  test("a link survives a restart and a key rotation ([new, old]); dropping the old key ends it", async () => {
    clock.t = Math.floor(Date.now() / HOUR) * HOUR + 60_000;
    const first = await open();
    const id = await signUp(first, "rotate@example.com");
    const link = stopLink(ofSubject(first, WELCOME)[0]!);
    await first.close();
    closers.splice(0);

    const rotated = await open({ cookieKeys: [KEY_B, KEY_A] });
    const moved = link.replace(/^http:\/\/127\.0\.0\.1:\d+/, rotated.origin);
    assert.equal((await fetch(moved)).status, 200, "the old key still opens it");
    await rotated.close();
    closers.splice(0);

    const dropped = await open({ cookieKeys: [KEY_B] });
    const moved2 = link.replace(/^http:\/\/127\.0\.0\.1:\d+/, dropped.origin);
    assert.equal((await fetch(moved2, { method: "POST" })).status, 400);
    assert.equal(dropped.app.accounts.mailOptedOut(id), false);
    // Reopened under the key that signed it: the POST works.
    await dropped.close();
    closers.splice(0);
    const back = await open({ cookieKeys: [KEY_B, KEY_A] });
    assert.equal((await fetch(link.replace(/^http:\/\/127\.0\.0\.1:\d+/, back.origin), { method: "POST" })).status, 200);
    assert.equal(back.app.accounts.mailOptedOut(id), true);
  });

  test("a deleted account: the link does nothing and says nothing different; the tombstone keeps no flag", async () => {
    clock.t = Math.floor(Date.now() / HOUR) * HOUR + 60_000;
    const r = await open();
    const browser = new Browser(r.origin);
    await signInByLink(r, browser, "gone@example.com", r.app.accounts.createInvite().code, "/account");
    await settle();
    const id = r.app.accounts.personByIdentity("email", "gone@example.com")!;
    const link = stopLink(ofSubject(r, WELCOME)[0]!);
    assert.equal(r.app.accounts.unsubscribe(id), true);
    // Delete from the account page (its email goes), then finish it.
    const page = await (await browser.go("/account")).text();
    assert.ok((await browser.form("/account/delete", { csrf: /name="csrf" value="([^"]+)"/.exec(page)![1]!, when: "later", confirm: "gone@example.com" })).status < 400);
    await settle();
    await r.app.deleteAccount(id);
    assert.equal(r.app.accounts.mailOptedOut(id), false, "cleared with the rest of the row");
    assert.equal((await oneClick(link)).status, 200);
    assert.equal(r.app.accounts.mailOptedOut(id), false);
    // The delete's own emails carry no stop link (and there is one to check).
    const others = r.mail.sent.filter((x) => x.subject !== WELCOME && x.to === "gone@example.com" && !/sign/i.test(x.subject));
    assert.ok(others.length >= 1, "a delete email was sent");
    for (const m of r.mail.sent.filter((x) => x.subject !== WELCOME)) assert.ok(!m.text.includes("/unsubscribe") && m.headers === undefined, m.subject);
  });
});

describe("EM2: tokens that aren't one", () => {
  test("tampered, signed for another purpose or with the form key, a sign-in link's, or none: refused, nothing changes", async () => {
    clock.t = Math.floor(Date.now() / HOUR) * HOUR + 60_000;
    const r = await open();
    const browser = new Browser(r.origin);
    const id = await signUp(r, "tamper@example.com");
    const link = stopLink(ofSubject(r, WELCOME)[0]!);
    const token = tokenOf(link);
    const [, idPart] = token.split(".");
    const forged = (key: Buffer, msg: string): string => `u1.${idPart!}.${createHmac("sha256", key).update(msg, "utf8").digest("base64url")}`;
    const other = await signUp(r, "other@example.com");
    const otherToken = tokenOf(stopLink(ofSubject(r, WELCOME).find((m) => m.to === "other@example.com")!));

    // A fresh sign-in link for this person, its `cpl_` token straight from the email.
    const asker = new Browser(r.origin);
    const loginForm = await (await asker.go("/login?next=/account")).text();
    await asker.form("/login", { csrf: /name="csrf" value="([^"]+)"/.exec(loginForm)![1]!, email: "tamper@example.com", tz: "UTC", next: "/account" });
    await settle();
    const signInMail = r.mail.sent.filter((m) => m.to === "tamper@example.com" && /sign/i.test(m.subject)).at(-1)!;
    const signInToken = new URL(/https?:\/\/\S+/.exec(signInMail.text)![0]).searchParams.get("token")!;
    assert.ok(signInToken.startsWith("cpl_"));

    // The MAC's last character carries 4 bits: flip a data bit, and (the same MAC once decoded) a spare one.
    const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    const lastAt = B64.indexOf(token.at(-1)!);
    const bad = [
      token.slice(0, -1) + B64[lastAt ^ 4]!,
      token.slice(0, -1) + B64[lastAt ^ 1]!, // decodes to the very same MAC: refused as not canonical
      `u1.${Buffer.from(other, "utf8").toString("base64url")}.${token.split(".")[2]!}`, // another person's id under this MAC
      `u1.${otherToken.split(".")[1]!}.${token.split(".")[2]!}`,
      forged(unsubKey(KEY_A), `signin\0u1\0${id}`), // the right key, another purpose
      forged(csrfKey(KEY_A), `unsub\0u1\0${id}`), // the forms' key family
      forged(unsubKey(KEY_B), `unsub\0u1\0${id}`), // a key the server doesn't hold
      `u2.${token.slice(3)}`,
      `${token}=`,
      signInToken,
      "",
    ];
    for (const t of bad) {
      const target = `/unsubscribe?t=${encodeURIComponent(t)}`;
      const got = await browser.go(target);
      assert.equal(got.status, 400, `GET ${t}`);
      assert.ok(!(await got.text()).includes("<form"));
      assert.equal((await browser.go(target, { method: "POST" })).status, 400, `POST ${t}`);
    }
    assert.equal((await browser.go("/unsubscribe", { method: "POST" })).status, 400, "no token at all");
    assert.equal(r.app.accounts.mailOptedOut(id), false);
    assert.equal(r.app.accounts.mailOptedOut(other), false);
    assert.ok(!mailActions(r, id).includes("mail.unsubscribed"));
    // And the sign-in link still works: the route spent nothing.
    const pressed = await pressLink(new Browser(r.origin), signInMail.text.match(/https?:\/\/\S+/)![0]);
    assert.equal(pressed.status, 303);
  });

  test("an unsubscribe token can't sign anyone in, by the link's page or its button", async () => {
    clock.t = Math.floor(Date.now() / HOUR) * HOUR + 60_000;
    const r = await open();
    await signUp(r, "nosignin@example.com");
    const token = tokenOf(stopLink(ofSubject(r, WELCOME)[0]!));
    const browser = new Browser(r.origin);
    const opened = await browser.go(`/login/link?token=${encodeURIComponent(token)}`);
    assert.equal(opened.status, 400);
    // The button, posted by hand with this browser's own CSRF token.
    const form = await (await browser.go("/login?next=/account")).text();
    const csrf = /name="csrf" value="([^"]+)"/.exec(form)![1]!;
    const pressed = await browser.form("/login/link", { csrf, token, next: "/account" });
    assert.notEqual(pressed.status, 303);
    const account = await browser.go("/account");
    assert.equal(account.status, 303, "still signed out");
    assert.match(account.headers.get("location") ?? "", /\/login/);
  });

  test("other methods: 405", async () => {
    const r = await open();
    const res = await fetch(`${r.origin}/unsubscribe?t=x`, { method: "PUT" });
    assert.equal(res.status, 405);
  });
});
