/**
 * TURN ON (2027-01-01): claude.ai's step 3 on GET /account, as a browser gets it: the button that opens a Claude chat
 * with the message written, the copy button beside it, and the pasted text below as the fallback.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";

import { TURN_ON_MESSAGE } from "../src/pages.js";
import { COPY_SCRIPT } from "../src/web.js";
import { tempRoot } from "./helpers.js";
import { Browser, rig, signInByLink } from "./oauth-rig.js";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("turnon");
});
afterEach(async () => {
  for (const c of closers.splice(0).reverse()) await c();
  tmp.remove();
});

const unescape = (s: string): string => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");

describe("TURN ON: claude.ai's step 3 on /account", () => {
  test("the button opens a new Claude chat with the whole message, the copy button copies the same text, and the pasted text is below; the other AIs' steps have none of it", async () => {
    const r = await rig(tmp.root);
    closers.push(() => r.close());
    const b = new Browser(r.origin);
    await signInByLink(r, b, "turnon@example.com", r.app.accounts.createInvite().code, "/account");
    const res = await b.go("/account");
    const html = await res.text();
    const chatgptAt = html.indexOf('<section class="cp-wiz" id="chatgpt">');
    const claude = html.slice(html.indexOf('<section class="cp-wiz" id="setup">'), chatgptAt);

    const link = /<a class="cp-button" href="([^"]+)" target="_blank" rel="noopener">Turn on memory in Claude<\/a>/.exec(claude);
    assert.ok(link !== null, "the button, in a new tab");
    const url = new URL(unescape(link[1]!));
    assert.equal(url.origin + url.pathname, "https://claude.ai/new");
    assert.deepEqual([...url.searchParams], [["q", TURN_ON_MESSAGE]], "the whole message, and nothing else");

    // The copy button names one element on the page, holding the same words.
    assert.ok(claude.includes('<button type="button" data-copy="cp-turn-on">Or copy the message</button>'));
    const held = [...html.matchAll(/id="cp-turn-on">([^<]*)</g)];
    assert.deepEqual(held.map((m) => unescape(m[1]!)), [TURN_ON_MESSAGE]);
    assert.ok(html.includes(COPY_SCRIPT));

    // Both halves: the wake sentence alone brought no saves.
    assert.match(TURN_ON_MESSAGE, /wake tool once/);
    assert.match(TURN_ON_MESSAGE, /save it with the Counterparts remember tool/);

    // What it needs and how to undo it, then the pasted text, after the permissions step.
    const order = ["Let Claude use it without asking</h3>", "Tell Claude to use it</h3>", link[0], "Generate memory from chats", "To undo this", "Paste instructions instead</summary>", 'id="cp-instructions"', "Say hi</h3>"].map((s) => claude.indexOf(s));
    assert.ok(order.every((i) => i >= 0), String(order));
    assert.deepEqual([...order].sort((x, y) => x - y), order);

    const others = html.slice(chatgptAt, html.indexOf('<details id="your-account">'));
    assert.ok(!others.includes("Turn on memory") && !others.includes("cp-turn-on"));
    assert.match(res.headers.get("content-security-policy") ?? "", /^default-src 'none'; .*script-src 'nonce-[^']+'; .*form-action 'self'/);
  });

  test("copying refused: the fold holding the message opens, so it can be selected", async () => {
    let click: (() => void) | null = null;
    const word = { nodeValue: "Or copy the message" };
    const button = { firstChild: word, getAttribute: () => "cp-turn-on", addEventListener: (_: string, f: () => void) => void (click = f) };
    const fold = { open: false };
    const text = { textContent: TURN_ON_MESSAGE, closest: () => fold };
    const asked: string[] = [];
    const navigator = { clipboard: { writeText: (t: string) => (asked.push(t), Promise.reject(new Error("no"))) } };
    new Function("document", "navigator", "setTimeout", COPY_SCRIPT)({ querySelectorAll: () => [button], getElementById: () => text }, navigator, () => 0);
    click!();
    await new Promise((done) => setImmediate(done));
    assert.deepEqual(asked, [TURN_ON_MESSAGE]);
    assert.equal(fold.open, true);
    assert.equal(word.nodeValue, "Select it and copy");
  });
});
