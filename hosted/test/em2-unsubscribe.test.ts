/**
 * EM2 (2026-12-02): "stop these emails" for the welcome and the day-two nudge, through the real doors: a sign-up
 * by link, the welcome as the memory mailer got it, its link followed (GET: a page, nothing changed), the page's
 * button (POST), the app's own sweep; a mail provider's one-click POST (RFC 8058); tokens tampered with, signed
 * for another purpose, or a sign-in link's; a restart and a key rotation.
 *
 * Hermetic: a temp data root per test, removed after it. No network, no live store.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createCipheriv, randomBytes } from "node:crypto";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, test } from "node:test";

import { NUDGE_AFTER_MS } from "../src/accounts.js";
import { scriptArgs } from "../../src/adapters/runtime.js";
import { createApp } from "../src/app.js";
import type { AppOptions } from "../src/app.js";
import type { Mail } from "../src/egress.js";
import { RESEND_ENDPOINT, memoryMailer, resendMailer } from "../src/egress.js";
import { csrfKey, unsubKey } from "../src/keys.js";
import { UNSUB_AAD } from "../src/unsubscribe.js";
import { pressLink, tempRoot } from "./helpers.js";
import { Browser, signInByLink } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";
import { rig } from "./oauth-rig.js";

const WELCOME = "Welcome to Counterparts"; // WARM1: the welcome is a short note now
const NUDGE = "Your Counterparts memory is still empty";
const HOUR = 60 * 60 * 1000;
const KEY_A = "a".repeat(40);
const KEY_B = "b".repeat(40);
const MAIN = fileURLToPath(new URL("../src/main.ts", import.meta.url));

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
      assert.ok(link.startsWith(`${r.origin}/unsubscribe?t=u2.`));
      assert.ok(m.html!.includes(`href="${link}"`), "the HTML part links the same address");
      // WALK4 (2): the words are the link in the HTML; the text keeps the address.
      assert.ok(m.html!.includes(`Don&#39;t want these emails? <a href="${link}"`) && m.html!.includes(">Stop them</a>."));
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
    assert.equal(r.app.accounts.unsubscribe("Marked@Example.com"), true);
    assert.equal(r.app.accounts.unsubscribe("marked@example.com"), false, "once, whatever the case");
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

  test("unsubscribe, delete, sign up again: no welcome and no nudge for that address", async () => {
    clock.t = Math.floor(Date.now() / HOUR) * HOUR + 60_000;
    const r = await open();
    const browser = new Browser(r.origin);
    await signInByLink(r, browser, "gone@example.com", r.app.accounts.createInvite().code, "/account");
    await settle();
    const id = r.app.accounts.personByIdentity("email", "gone@example.com")!;
    assert.equal((await oneClick(stopLink(ofSubject(r, WELCOME)[0]!))).status, 200);
    // Delete from the account page (its email goes), then finish it.
    const page = await (await browser.go("/account")).text();
    assert.ok((await browser.form("/account/delete", { csrf: /name="csrf" value="([^"]+)"/.exec(page)![1]!, when: "later", confirm: "gone@example.com" })).status < 400);
    await settle();
    await r.app.deleteAccount(id);
    assert.equal(r.app.accounts.personByIdentity("email", "gone@example.com"), null, "the account is gone");
    assert.equal(r.app.accounts.emailOptedOut("gone@example.com"), true, "the address stays stopped");
    // The delete's own emails carry no stop link (and there is one to check).
    assert.ok(r.mail.sent.some((x) => x.to === "gone@example.com" && x.subject !== WELCOME && !/sign/i.test(x.subject)), "a delete email was sent");
    for (const m of r.mail.sent.filter((x) => x.subject !== WELCOME)) assert.ok(!m.text.includes("/unsubscribe") && m.headers === undefined, m.subject);

    // Signing up again with the same address: a new account, and neither email.
    const again = await signUp(r, "gone@example.com");
    assert.notEqual(again, id);
    assert.equal(ofSubject(r, WELCOME).length, 1, "no second welcome");
    assert.equal(r.app.accounts.mailOptedOut(again), true);
    clock.t += NUDGE_AFTER_MS + HOUR;
    assert.equal(await r.app.sendDueNudges(), 0);
    assert.equal(ofSubject(r, NUDGE).length, 0);
    assert.ok(!mailActions(r, again).includes("mail.welcome"));
  });

  test("an old link on a deleted account still records its address", async () => {
    clock.t = Math.floor(Date.now() / HOUR) * HOUR + 60_000;
    const r = await open();
    const id = await signUp(r, "later-stop@example.com");
    const link = stopLink(ofSubject(r, WELCOME)[0]!);
    await r.app.deleteAccount(id);
    assert.equal(r.app.accounts.emailOptedOut("later-stop@example.com"), false);
    const page = await (await fetch(link)).text();
    assert.ok(page.includes("Stop these emails?"), "the page still offers it");
    assert.equal((await oneClick(link)).status, 200);
    assert.equal(r.app.accounts.emailOptedOut("later-stop@example.com"), true);
    const again = await signUp(r, "later-stop@example.com");
    assert.equal(ofSubject(r, WELCOME).length, 1, "no welcome for the new account");
    assert.equal(r.app.accounts.mailOptedOut(again), true);
  });

  test("the operator's `unsubscribe <email>`: the address stops, with or without an account; bad input refused", async () => {
    clock.t = Math.floor(Date.now() / HOUR) * HOUR + 60_000;
    const r = await open();
    const id = await signUp(r, "replied@example.com");
    const env = { PATH: process.env["PATH"] ?? "/usr/bin:/bin", HOME: tmp.root, COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1", HOSTED_DATA_ROOT: join(tmp.root, "data"), MAIL: "log", BACKUPS: "off", PUBLIC_ORIGIN: r.origin };
    const run = (...args: string[]) => spawnSync(process.execPath, [...scriptArgs(MAIN), "unsubscribe", ...args], { env, encoding: "utf8", timeout: 30_000 });
    const one = run("Replied@Example.com");
    assert.equal(one.status, 0, one.stderr);
    assert.equal(one.stdout, "unsubscribed: done; an account has this address\n");
    assert.equal(run("replied@example.com").stdout, "unsubscribed: already; an account has this address\n");
    assert.equal(run("nobody-yet@example.com").stdout, "unsubscribed: done; no account has this address now (kept for a sign-up later)\n");
    assert.equal(run("not an address").status, 1);
    assert.equal(run().status, 1);
    // The running server sees it at once: no nudge for the account.
    assert.equal(r.app.accounts.mailOptedOut(id), true);
    assert.deepEqual(mailActions(r, id), ["mail.welcome", "mail.unsubscribed"]);
    clock.t += NUDGE_AFTER_MS + HOUR;
    assert.equal(await r.app.sendDueNudges(), 0);
  });

  test("createApp refuses onboarding mail without a cookie key", () => {
    assert.throws(() => createApp({ dataRoot: join(tmp.root, "nokeys"), publicOrigin: "http://127.0.0.1:1", mailer: memoryMailer(), embedder: null, onboardingMail: true }), /COOKIE_KEYS/);
    assert.throws(() => createApp({ dataRoot: join(tmp.root, "nokeys"), publicOrigin: "http://127.0.0.1:1", mailer: memoryMailer(), embedder: null, onboardingMail: true, cookieKeys: [] }), /COOKIE_KEYS/);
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
    // Sealed as ours is, but with another key or purpose.
    const seal = (key: Buffer, aad: string, plain: string): string => {
      const nonce = randomBytes(12);
      const c = createCipheriv("aes-256-gcm", key, nonce);
      c.setAAD(Buffer.from(aad, "utf8"));
      const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
      return `u2.${Buffer.concat([nonce, ct, c.getAuthTag()]).toString("base64url")}`;
    };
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

    const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    const flip = (t: string, at: number, bit: number): string => t.slice(0, at) + B64[B64.indexOf(t[at]!) ^ bit]! + t.slice(at + 1);
    const plain = `${id}\0tamper@example.com`;
    const bad = [
      flip(token, token.length - 1, 4), // the tag
      flip(token, 10, 1), // the nonce
      flip(token, 40, 2), // the sealed text
      `${token.slice(0, 3)}${otherToken.slice(3, 20)}${token.slice(20)}`, // spliced with another person's
      seal(unsubKey(KEY_A), "counterparts signin v2", plain), // the right key, another purpose
      seal(csrfKey(KEY_A), UNSUB_AAD, plain), // the forms' key family
      seal(unsubKey(KEY_B), UNSUB_AAD, plain), // a key the server doesn't hold
      `u1.${token.slice(3)}`,
      `${token}=`,
      signInToken,
      "",
    ];
    // A spare bit of the last character, when it has one: it decodes to the same bytes, and is refused as not canonical.
    const rawLen = Buffer.from(token.slice(3), "base64url").length;
    if (rawLen % 3 !== 0) bad.push(flip(token, token.length - 1, 1));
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
    assert.equal(r.app.accounts.emailOptedOut("tamper@example.com"), false);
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
