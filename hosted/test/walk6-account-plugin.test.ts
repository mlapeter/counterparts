/**
 * WALK6 (the stranger's walk of 12-11, items 3 and 5; ROADMAP's call on the plugin): through the real doors, with a
 * signed-in browser on a real `createApp` in a temp dir.
 *   - the unconnected /account has the plugin as an OPTIONAL step after the four claude.ai steps (inside the claude.ai
 *     section, so only that tab shows it), with ROADMAP's wording and only the Download button;
 *   - "Make a key" and the keys stay in the closed "Your account" fold, under "Plugin keys", whose lead points back,
 *     and the five-key limit is said where keys are made;
 *   - the step names the welcome email says are the ones the page shows;
 *   - the download's page script reloads the list after the file comes (run here against a stand-in browser).
 * Hermetic: a temp data root per test, removed after it.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";

import { hooksEnv } from "../src/main.js";
import { welcomeMail } from "../src/email.js";
import { CLAUDE_STEP_TITLES, HOOKS_KEYS_WORDS, PLUGIN_SCRIPT, PLUGIN_ZIP_COOKIE } from "../src/pages.js";
import { HOOKS_KEYS_MAX } from "../src/hooks-keys.js";
import { escapeHtml } from "../src/web.js";
import { tempRoot } from "./helpers.js";
import { Browser, csrfOf, rig, signInByLink } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

let tmp: { root: string; remove: () => void };
const closers: (() => Promise<void>)[] = [];
beforeEach(() => {
  tmp = tempRoot("walk6");
});
afterEach(async () => {
  for (const c of closers.splice(0).reverse()) await c().catch(() => undefined);
  tmp.remove();
});

const EVERYONE = { HOSTED_HOOKS_DOOR: "1", HOSTED_HOOKS_PLUGIN_DOWNLOAD: "1" };

async function unconnected(env: Record<string, string> = EVERYONE): Promise<{ r: Rig; browser: Browser; html: string }> {
  const r = await rig(tmp.root, { ...hooksEnv(env).options });
  closers.push(r.close);
  const browser = new Browser(r.origin);
  await signInByLink(r, browser, "walker@example.com", r.app.accounts.createInvite().code, "/account");
  return { r, browser, html: await (await browser.go("/account")).text() };
}

/** The claude.ai section, from its opening tag to the ChatGPT section's. */
const claudeSection = (html: string): string => html.slice(html.indexOf('<section class="cp-wiz" id="setup">'), html.indexOf('<section class="cp-wiz" id="chatgpt">'));

describe("WALK6: the plugin as an optional step after the four claude.ai steps", () => {
  test("unconnected /account: four steps, then the optional plugin (ROADMAP's words, Download only); keys and Make a key in the fold, which points back", async () => {
    const { html } = await unconnected();
    const claude = claudeSection(html);
    // The four steps are as they were.
    CLAUDE_STEP_TITLES.forEach((t, i) => assert.ok(claude.includes(`<span class="cp-num">${String(i + 1)}</span> ${t}</h3>`), `step ${String(i + 1)}: ${t}`));
    assert.ok(!claude.includes('<span class="cp-num">5</span>'), "the plugin is not a numbered fifth step");
    // The optional step: after step 4, inside the claude.ai section (so only its tab shows it).
    const sayHi = claude.indexOf('<span class="cp-num">4</span>');
    const optional = claude.indexOf('<div class="cp-optional">');
    assert.ok(sayHi > 0 && optional > sayHi, "after the fourth step");
    assert.ok(claude.indexOf("</ol>", sayHi) < optional, "after the whole list");
    const block = claude.slice(optional);
    assert.ok(block.includes(`<h3 id="plugin">${escapeHtml(HOOKS_KEYS_WORDS.heading)}</h3>`));
    // ROADMAP's wording, word for word (the apostrophe is escaped in the page).
    assert.ok(block.includes(escapeHtml("Optional, web only: add the Counterparts plugin so your memory is already there on your first message, without Claude having to fetch it. It doesn't replace the connector or the instructions: Claude still uses those to save and look things up.")));
    assert.ok(block.includes(`<form method="post" action="/account/hooks-plugin">`));
    assert.ok(block.includes(`>${escapeHtml(HOOKS_KEYS_WORDS.button)}</button>`));
    assert.ok(block.includes(`You can have up to ${String(HOOKS_KEYS_MAX)} keys.`));
    // Only Download there: no key-making form, no key list.
    assert.ok(!block.includes('action="/account/hooks-key"') && !block.includes(`>${HOOKS_KEYS_WORDS.make}</button>`) && !block.includes(HOOKS_KEYS_WORDS.none));
    // The plugin's download is named once on the page.
    assert.equal(html.split(`<form method="post" action="/account/hooks-plugin">`).length - 1, 1);
    assert.ok(!html.includes('id="hooks-keys">Counterparts in claude.ai chats'), "the old fold heading is gone");
    // The fold: closed, after Sign out, with the keys, Make a key, the limit, and the way back to the step.
    const fold = html.slice(html.indexOf('<details id="your-account">'));
    assert.ok(fold.indexOf("Sign out") < fold.indexOf(`<h2 id="hooks-keys">${HOOKS_KEYS_WORDS.keysHeading}</h2>`));
    assert.ok(fold.includes(`The plugin&#39;s download is in the <a href="#setup">${HOOKS_KEYS_WORDS.keysBackLink}</a>. Each download makes a key, listed here.`), "the lead points back, as a link to the claude.ai steps");
    assert.ok(html.includes(`<strong>Downloaded. Its key is listed under <a href="#hooks-keys">Plugin keys</a>, in Your account.</strong>`));
    assert.ok(fold.includes(`action="/account/hooks-key"`) && fold.includes(`>${HOOKS_KEYS_WORDS.make}</button>`));
    assert.ok(fold.includes(`You can have up to ${String(HOOKS_KEYS_MAX)} keys.`));
    assert.ok(fold.includes(HOOKS_KEYS_WORDS.none));
    assert.ok(!fold.includes(`<form method="post" action="/account/hooks-plugin">`));
    // With the script the optional step waits for the last step; with none it always shows (the CSS, the script).
    assert.ok(html.includes(".cp-js .cp-optional{display:none}.cp-js.cp-reached .cp-optional{display:block}"));
    assert.ok(html.includes('w.classList.toggle("cp-reached",far>=s.length-1)'));
    // No "(test)", and the step's words don't claim more than ROADMAP's.
    assert.ok(!html.includes("(test)"));
  });

  test("the download makes a key the list then shows; the five-key limit is the page's own number", async () => {
    const { browser, html, r } = await unconnected();
    assert.ok(html.includes(HOOKS_KEYS_WORDS.none), "the list starts empty");
    const res = await browser.form("/account/hooks-plugin", { csrf: csrfOf(html) });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "application/zip");
    // The page can tell the file began: a short cookie the page's script reads, holding nothing.
    const mark = res.headers.get("set-cookie") ?? "";
    assert.match(mark, new RegExp(`^${PLUGIN_ZIP_COOKIE}=1; Path=/account; SameSite=Lax; Max-Age=60`));
    assert.doesNotMatch(mark, /HttpOnly/);
    await res.arrayBuffer();
    const after = await (await browser.go("/account")).text();
    assert.ok(!after.includes(HOOKS_KEYS_WORDS.none), "a reload lists the key the download made");
    assert.ok(after.includes("plugin download"));
    assert.equal(r.app.accounts.hooksKeys.list(r.app.accounts.sessionPerson(browser.jar.get("cp_session|/")!.v)!).length, 1);
  });

  test("the download off: no optional step, and the fold's lead doesn't point to one", async () => {
    const { html } = await unconnected({ HOSTED_HOOKS_DOOR: "1" });
    assert.ok(!html.includes("cp-optional\">"));
    assert.ok(!html.includes(`id="plugin"`));
    assert.ok(!html.includes(HOOKS_KEYS_WORDS.keysBackLink));
    assert.ok(html.includes(`<h2 id="hooks-keys">${HOOKS_KEYS_WORDS.keysHeading}</h2>`));
  });

  test("the welcome is AI-neutral: a few short steps, for claude.ai, ChatGPT or Gemini (beta), in both parts; no step names", () => {
    const m = welcomeMail("https://app.example.test", "https://app.example.test/unsub/x");
    const line = "Connecting it to the AI you use takes a few short steps, and your account page walks you through each one, for claude.ai, ChatGPT or Gemini (beta):";
    assert.ok(m.text.includes(line));
    assert.ok(m.html.includes(escapeHtml(line)));
    assert.ok(m.html.includes("A few short steps to connect it to the AI you use."), "the preheader");
    assert.ok(!/one thing left|four short steps|Add the connector/i.test(m.text + m.html + m.subject));
  });
});

describe("WALK6: the download's page script", () => {
  /** The script against a stand-in browser: one form, a session store, a cookie jar, a clock, timers and a reload counter. */
  function run(store: Map<string, string>, clock: { t: number }, jar: { v: string }) {
    let onSubmit: () => void = () => undefined;
    const said = { hidden: true };
    const reloads: number[] = [];
    const timers: { fn: () => void; ms: number; live: boolean }[] = [];
    const doc = {
      querySelector: (q: string) => (q === 'form[action="/account/hooks-plugin"]' ? { addEventListener: (_: string, f: () => void) => (onSubmit = f) } : null),
      getElementById: (id: string) => (id === "cp-plugin-said" ? said : null),
      get cookie(): string {
        return jar.v;
      },
      set cookie(c: string) {
        jar.v = /Max-Age=0/.test(c) ? "" : c.split(";")[0]!;
      },
    };
    const session = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
    const tm = (fn: () => void, ms: number): number => timers.push({ fn, ms, live: true }) - 1;
    const clear = (i: number): void => void (timers[i]!.live = false);
    new Function("document", "sessionStorage", "Date", "setInterval", "clearInterval", "location", PLUGIN_SCRIPT)(doc, session, { now: () => clock.t }, tm, clear, { reload: () => reloads.push(1) });
    const tick = (): void => timers.filter((x) => x.live).forEach((x) => x.fn());
    return { submit: () => onSubmit(), said, reloads, tick, timers };
  }

  test("pressing Download polls for the answer's mark; with it the page reloads and says the file came, once; before it, nothing", () => {
    const store = new Map<string, string>();
    const jar = { v: "" };
    const clock = { t: 1_000_000 };
    const first = run(store, clock, jar);
    assert.equal(first.said.hidden, true, "nothing said before a download");
    first.submit();
    first.tick();
    first.tick();
    assert.equal(first.reloads.length, 0, "no reload before the file's answer: a reload could cut it off");
    jar.v = `${PLUGIN_ZIP_COOKIE}=1`; // the zip's answer arrives
    first.tick();
    assert.equal(first.reloads.length, 1);
    assert.equal(jar.v, "", "the mark is cleared");
    first.tick();
    assert.equal(first.reloads.length, 1, "and the poll ended");
    clock.t += 4000;
    const second = run(store, clock, jar);
    assert.equal(second.said.hidden, false, "the reloaded page says it");
    assert.equal(run(store, clock, jar).said.hidden, true, "only once");
  });

  test("no answer in thirty seconds: the poll gives up and the page stays as it was; a stale leftover mark says nothing", () => {
    const jar = { v: "" };
    const clock = { t: 1_000_000 };
    const a = run(new Map(), clock, jar);
    a.submit();
    for (let i = 0; i < 120; i++) a.tick();
    assert.equal(a.reloads.length, 0);
    assert.ok(a.timers.every((x) => !x.live), "the poll ended");
    const store = new Map<string, string>([["cp-plugin-dl", "1000000"]]);
    clock.t += 5 * 60_000;
    assert.equal(run(store, clock, jar).said.hidden, true);
  });
});
