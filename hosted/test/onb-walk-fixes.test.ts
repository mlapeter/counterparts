/**
 * ONB (12-16, walks 7-10; the ROADMAP seat's brief, Mike's calls): the account page's claude.ai steps, through the real
 * doors (createApp on a socket, cookie jars, mail in memory, a temp root per test):
 *   - 2: step 1 ends where Counterparts is after Allow, and step 2 leads with the way to its Permissions tab (the site's
 *     /claude-ai/ says the same words);
 *   - 3 (option a): step 3 says it takes about 30 seconds; the block itself is unchanged;
 *   - 4: the wizard's kept step is per account: a second account in the same browser opens at step 1, the same account
 *     keeps its place over a reload, and the old per-browser key goes. The page's own script runs against a stand-in
 *     DOM and one localStorage shared by both accounts' pages.
 * The welcome's steps (5) are in em1-welcome-nudge.test.ts, the demo's "Free" (6a) in try2-steps.test.ts.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";

import { CLAUDE_STEP_TITLES, SETUP_INSTRUCTIONS, wizardKey, wizardScript } from "../src/pages.js";
import { tempRoot } from "./helpers.js";
import { Browser, rig, signInByLink } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("onb");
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
  return r;
}

const section = (html: string, id: string): string => {
  const from = html.indexOf(`<section class="cp-wiz" id="${id}">`);
  assert.ok(from >= 0, id);
  return html.slice(from, html.indexOf("</section>", from));
};

async function accountPage(r: Rig, email: string): Promise<string> {
  const b = new Browser(r.origin);
  await signInByLink(r, b, email, r.app.accounts.createInvite().code, "/account");
  return (await b.go("/account")).text();
}

/** A stand-in for the page the wizard script runs on: one wizard of `n` steps, no tabs, nothing connected. */
function runWizard(script: string, store: Map<string, string>, n = CLAUDE_STEP_TITLES.length) {
  const cls = () => {
    const set = new Set<string>();
    return { add: (c: string) => void set.add(c), toggle: (c: string, on: boolean) => void (on ? set.add(c) : set.delete(c)), contains: (c: string) => set.has(c), set };
  };
  const el = () => {
    const on: Record<string, ((e: unknown) => void)[]> = {};
    return { attrs: new Map<string, string>(), on, setAttribute(k: string, v: string) { this.attrs.set(k, v); }, removeAttribute(k: string) { this.attrs.delete(k); }, addEventListener: (t: string, f: (e: unknown) => void) => void (on[t] ??= []).push(f), focus: () => undefined };
  };
  const steps = Array.from({ length: n }, () => {
    const h = el();
    const next = el();
    return { classList: cls(), h, next, querySelector: (q: string) => (q === ".cp-step-h" ? h : q === ".cp-next" ? next : null) };
  });
  const wiz = { id: "setup", classList: cls(), closest: () => null, getAttribute: () => null, querySelector: () => null, querySelectorAll: (q: string) => (q === ".cp-step" ? steps : []) };
  const doc = { querySelectorAll: (q: string) => (q === ".cp-wiz" ? [wiz] : []), querySelector: () => null };
  const localStorage = {
    get length() {
      return store.size;
    },
    key: (i: number) => [...store.keys()][i] ?? null,
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
  new Function("document", "localStorage", "location", "history", "window", script)(doc, localStorage, { hash: "" }, {}, { addEventListener: () => undefined });
  return {
    open: () => steps.findIndex((s) => s.classList.contains("cp-on")),
    done: () => steps.map((s) => s.classList.contains("cp-done")),
    next: () => steps[steps.findIndex((s) => s.classList.contains("cp-on"))]!.next.on["click"]!.forEach((f) => f({})),
  };
}

describe("ONB: the claude.ai steps on /account", () => {
  test("step 1 names Your plugins, step 2 leads with the way to the Permissions tab, step 3 says about 30 seconds; the block is as it was", async () => {
    const r = await open();
    const claude = section(await accountPage(r, "onb-steps@example.com"), "setup");
    assert.ok(claude.includes("then click <strong>Allow</strong>. Then click <strong>Counterparts Memory</strong> under <strong>Your plugins</strong>.</p>"));
    const lead = `<p>Back in claude.ai, open <a href="https://claude.ai/plugins" target="_blank" rel="noopener">claude.ai/plugins</a>. Under <strong>Your plugins</strong>, click <strong>Counterparts Memory</strong>, then open its <strong>Permissions</strong> tab.</p>\n<p>There, every tool starts at <strong>Needs approval</strong>.`;
    assert.ok(claude.includes(lead));
    assert.ok(claude.indexOf(CLAUDE_STEP_TITLES[1]) < claude.indexOf(lead) && claude.indexOf(lead) < claude.indexOf(CLAUDE_STEP_TITLES[2]), "in step 2");
    const thirty = "<p>One paste; it takes about 30 seconds.</p>\n<p>In <strong>Settings &gt; Your Claude</strong>, paste this into <strong>Instructions</strong>:</p>";
    assert.ok(claude.includes(thirty));
    assert.ok(claude.indexOf(CLAUDE_STEP_TITLES[2]) < claude.indexOf(thirty) && claude.indexOf(thirty) < claude.indexOf(CLAUDE_STEP_TITLES[3]), "in step 3");
    assert.ok(claude.includes(SETUP_INSTRUCTIONS.replace(/"/g, "&quot;").replace(/'/g, "&#39;")) || claude.includes(SETUP_INSTRUCTIONS), "the block, unchanged");
  });
});

describe("ONB 4: the kept step is per account", () => {
  test("each account's page carries its own key; a second account in the same browser opens at step 1, and the first keeps its place", async () => {
    const r = await open();
    const a = await accountPage(r, "onb-a@example.com");
    const b = await accountPage(r, "onb-b@example.com");
    const whoOf = (html: string): string => /var who="([0-9a-f]{12})"/.exec(html)![1]!;
    const [wa, wb] = [whoOf(a), whoOf(b)];
    assert.notEqual(wa, wb);
    const ida = r.app.accounts.personByIdentity("email", "onb-a@example.com")!;
    assert.equal(wa, wizardKey(ida));
    assert.ok(!a.includes(ida), "the page names the hash, not the id");
    assert.ok(a.includes(wizardScript(wa)) && b.includes(wizardScript(wb)));

    const store = new Map<string, string>([["cp-wiz-setup", "3"]]); // left by the old per-browser key
    const first = runWizard(wizardScript(wa), store);
    assert.equal(first.open(), 0, "the old browser-wide key opens nothing");
    assert.ok(!store.has("cp-wiz-setup"), "and is gone");
    first.next();
    first.next();
    assert.equal(first.open(), 2);
    assert.equal(store.get(`cp-wiz-setup:${wa}`), "2");

    // Signed out, account B in the same browser: step 1, nothing ticked; A's place is dropped.
    const second = runWizard(wizardScript(wb), store);
    assert.equal(second.open(), 0);
    assert.deepEqual(second.done(), [false, false, false, false]);
    assert.ok(!store.has(`cp-wiz-setup:${wa}`));
    second.next();

    // B reloads: its own place.
    assert.equal(runWizard(wizardScript(wb), store).open(), 1);
  });
});
