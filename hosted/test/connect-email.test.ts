/**
 * The email sent while connecting an AI puts the code first (12-26); every other sign-in's is what it was, byte for
 * byte. Through the real routes, a temp root per test, invented people.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { afterEach, beforeEach, test } from "node:test";

import type { Mail } from "../src/egress.js";
import { pressLink, refreshTarget, tempRoot } from "./helpers.js";
import { Browser, CALLBACK, csrfOf, rig } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

let tmp: { root: string; remove: () => void };
let r: Rig;
beforeEach(async () => {
  tmp = tempRoot("connect-email");
  r = await rig(tmp.root);
});
afterEach(async () => {
  await r.close();
  tmp.remove();
});

const linkOf = (m: Mail): string => /https?:\/\/\S+/.exec(m.text)![0];
const codeOf = (m: Mail): string => /: (\d{6})\n/.exec(m.text)![1]!;
/** The email with its own link and code taken out, so it can be compared whole. */
const plain = (m: Mail): { subject: string; text: string; html: string } => ({
  subject: m.subject,
  text: m.text.replaceAll(linkOf(m), "LINK").replaceAll(codeOf(m), "CODE"),
  html: m.html!.replaceAll(linkOf(m).replaceAll("&", "&amp;"), "LINK").replaceAll(`>${codeOf(m)}<`, ">CODE<"),
});
/** Ask for an email from the form at `next`, or from "Send again" on the page after it. */
async function ask(b: Browser, email: string, next: string, again = false): Promise<Mail> {
  const form = await (await b.go(`/login?next=${encodeURIComponent(next)}`)).text();
  await b.form("/login", { csrf: csrfOf(form), email, next, ...(again ? { again: "1" } : {}) });
  const mail = r.mail.sent.at(-1)!;
  assert.equal(mail.to, email);
  return mail;
}
async function connecting(b: Browser): Promise<string> {
  const reg = await fetch(`${r.origin}/oauth/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ redirect_uris: [CALLBACK] }) });
  const id = ((await reg.json()) as { client_id: string }).client_id;
  const q = new URLSearchParams({ client_id: id, redirect_uri: CALLBACK, response_type: "code", scope: "memory", code_challenge: "a".repeat(43), code_challenge_method: "S256" });
  return (await b.go(`/oauth/authorize?${q.toString()}`)).headers.get("location")!;
}
test("Check your email: while connecting, the code first; any other sign-in keeps its line", async () => {
  const b = new Browser(r.origin);
  const pageAt = async (next: string): Promise<string> => (await b.form("/login", { csrf: csrfOf(await (await b.go(`/login?next=${encodeURIComponent(next)}`)).text()), email: "page@example.com", next })).text();
  const connect = "<p>Type the 6-digit code from the email we sent to <strong>page@example.com</strong>, or open its link in this same app or window.</p>";
  const ordinary = "<p>Click the link in the email we sent to <strong>page@example.com</strong>, or type its 6-digit code here.</p>";
  const during = await pageAt(await connecting(b));
  assert.ok(during.includes(connect) && !during.includes(ordinary));
  const other = await pageAt("/account");
  assert.ok(other.includes(ordinary) && !other.includes(connect));
});
test("the busy hour while connecting: words that fit whether or not the page has a code box; an ordinary ask as before", async () => {
  r.app.accounts.setSpots(50);
  r.app.accounts.setEmailsPerHour(1);
  const b = new Browser(r.origin);
  const at = async (next: string, again: boolean): Promise<string> =>
    (await b.form("/login", { csrf: csrfOf(await (await b.go(`/login?next=${encodeURIComponent(next)}`)).text()), email: "busy@example.com", next, ...(again ? { again: "1" } : {}) })).text();
  const allow = await connecting(b);
  await at(allow, false);
  const first = await at(allow, false);
  assert.ok(first.includes("Lots of people are signing up") && first.includes('name="code"') && first.includes("come back here and type the code") && !first.includes("whichever device"));
  const again = await at(allow, true);
  assert.ok(again.includes("Lots of people are signing up") && !again.includes('name="code"') && again.includes("Open the link in this same app or window."));
  assert.ok(!/type the code|whichever device|any device/.test(again));
  const ordinary = await at("/account", true);
  assert.ok(!ordinary.includes('name="code"') && ordinary.includes("signs in whichever device opens it.") && ordinary.includes("The link works on any device."));
});
const sha = (s: string): string => createHash("sha256").update(s).digest("hex");
const FOOT = "If you didn't ask for this, you can ignore this email. The link signs in whoever opens it, so keep it to yourself.\n";

test("an ordinary sign-up and sign-in: the email as it was before this change (a5acb0645), text and HTML, byte for byte", async () => {
  const b = new Browser(r.origin);
  for (const next of ["/account", "/dashboard/"]) {
    const up = await ask(b, `up${String(next.length)}@example.com`, next);
    assert.equal(plain(up).subject, "Finish signing up for Counterparts");
    assert.equal(plain(up).text, `Counterparts\n\nYou asked to sign up for Counterparts, the memory for your AI.\n\nTo finish signing up, open this link on the device you want to use. It works once, for 15 minutes.\n\nLINK\n\nOr type this code on the page where you asked, in that same browser: CODE\n\n${FOOT}`);
    assert.equal(sha(plain(up).html), "343880eb8094495600cd3c3e8cc5ebd310cbe214d4a28da9793734ba93d39af7");
  }
  const mail = await ask(b, "in@example.com", "/account");
  await pressLink(b, linkOf(mail));
  const again = await ask(new Browser(r.origin), "in@example.com", "/account");
  assert.equal(plain(again).subject, "Your Counterparts sign-in link");
  assert.equal(plain(again).text, `Counterparts\n\nYou asked to sign in to Counterparts, the memory for your AI.\n\nTo sign in, open this link on the device you want to use. It works once, for 15 minutes.\n\nLINK\n\nOr type this code on the page where you asked, in that same browser: CODE\n\n${FOOT}`);
  assert.equal(sha(plain(again).html), "4345b0c5aa1871464c507e66a323b9f0263af9c688d1ce99d77809dd66de9a3b");
});

test("while connecting an AI: the code first, the link second, a sign-up and a sign-in and Send again; the link opened there goes on to the connect", async () => {
  for (const [signUp, resend] of [[true, false], [false, true]] as const) {
    const b = new Browser(r.origin);
    const allow = await connecting(b);
    if (resend) await ask(b, "connect@example.com", allow);
    const mail = await ask(b, "connect@example.com", allow, resend);
    const { subject, text, html } = plain(mail);
    assert.equal(subject, signUp ? "Finish signing up for Counterparts" : "Your Counterparts sign-in link");
    assert.equal(
      text,
      `Counterparts\n\nYou asked to ${signUp ? "sign up for" : "sign in to"} Counterparts, the memory for your AI.\n\nTo finish connecting your AI, type this code in the app or window where you started: CODE\n\nOr open this link in that same app or window. The code and the link work once, for 15 minutes.\n\nLINK\n\nIf you didn't ask for this, you can ignore this email. The code and the link can sign someone in as you, so keep them to yourself.\n`,
    );
    assert.ok(html.includes("The code and the link can sign someone in as you, so keep them to yourself.") && !html.includes("The link signs in whoever"));
    // The HTML says the same in the same order: one link, no image or script.
    const at = [">You asked to", ">To finish connecting your AI, type this code", ">CODE<", ">Or open this link in that same app", 'href="LINK"', ">If you didn&#39;t ask for this"].map((w) => html.indexOf(w));
    assert.ok(at.every((n) => n > 0), at.join());
    assert.deepEqual([...at].sort((x, y) => x - y), at);
    assert.equal([...html.matchAll(/<a /g)].length, 1);
    assert.doesNotMatch(html, /<img|<script|<link /i);
    // The link still carries the connect: opened in the browser that asked, it goes on to Allow and finishes.
    assert.equal(new URL(linkOf(mail)).searchParams.get("next"), allow);
    assert.equal((await pressLink(b, linkOf(mail))).headers.get("location"), allow);
    const done = await b.form(allow, { csrf: csrfOf(await (await b.go(allow)).text()), decision: "allow" });
    assert.match((await b.go(refreshTarget(await done.text())!)).headers.get("location")!, /^https:\/\/claude\.ai\/.*[?&]code=/);
  }
});
