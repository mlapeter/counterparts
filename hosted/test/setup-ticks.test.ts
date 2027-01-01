/**
 * The setup steps tick no Allow that nobody saw (12-27). Through the real page and route (a temp root per test), and the
 * page's own two scripts run against a small stand-in for its steps (no browser in this suite):
 *   - "Done, next" on the step with the Allow, nothing connected: the message, no tick; "Go on anyway" goes on, unticked;
 *   - a check that fails or never answers lets the person go on; a fast second press asks nothing twice and passes nothing;
 *   - the message is on the setup page only, and the last step says what a working first chat looks like, which is what
 *     each AI's first wake really offers.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, test } from "node:test";

import { CONNECTED_CHECK_SCRIPT, FIRST_REPLY_WORDS, wizardScript } from "../src/pages.js";
import { firstCall, Browser, bearer, connect, rig, signInByLink } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";
import { rpc, tempRoot } from "./helpers.js";

const CHATGPT = JSON.parse(readFileSync(new URL("./fixtures/chatgpt-client.json", import.meta.url), "utf8")) as { client_id: string; redirect_uris: string[] };
const GEMINI_RELAY = "https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-1234567890abcdef-counterparts_ai";

let tmp: { root: string; remove: () => void };
let r: Rig;
beforeEach(async () => {
  tmp = tempRoot("setup-ticks");
  r = await rig(tmp.root);
  r.cimd.set(CHATGPT.client_id, CHATGPT);
});
afterEach(async () => {
  await r.close();
  tmp.remove();
});
const section = (html: string, id: string): string => {
  const from = html.indexOf(`<section class="cp-wiz" id="${id}"`);
  assert.ok(from >= 0, id);
  return html.slice(from, html.indexOf("</section>", from));
};
const steps = (html: string, id: string): string[] => section(html, id).split('<li class="cp-step">').slice(1);

describe("setup ticks: the page", () => {
  test("nothing connected: the step with the Allow holds the message, hidden, for each AI by name; the last says what a reply looks like", async () => {
    const b = new Browser(r.origin);
    await signInByLink(r, b, "ticks@example.com", r.app.accounts.createInvite().code, "/account");
    const html = await (await b.go("/account")).text();
    for (const [id, name, at] of [["setup", "claude.ai", 0], ["chatgpt", "ChatGPT", 0], ["gemini", "Gemini", 3]] as const) {
      const all = steps(html, id);
      assert.deepEqual(all.flatMap((s, i) => (s.includes("cp-notyet") ? [i] : [])), [at], id);
      assert.ok(all[at]!.includes("click <strong>Allow</strong>"), "the step that says Allow");
      assert.ok(all[at]!.includes(`<div class="cp-notyet" hidden><p tabindex="-1"><strong>We don&rsquo;t see ${name} connected yet. Did you click Allow?</strong></p>\n<button type="button" class="cp-anyway">Go on anyway</button></div>\n<button type="button" class="cp-next">`));
      assert.deepEqual(all.flatMap((s, i) => (s.includes(FIRST_REPLY_WORDS) ? [i] : [])), [all.length - 1]);
    }
    assert.ok(steps(html, "chatgpt")[0]!.includes('<a href="https://counterparts.ai/chatgpt/#setup" target="_blank" rel="noopener">See what this looks like</a>'));
  });

  test("something connected: no step asks; the last step's sentence is on the open steps, not in the Connect another AI fold", async () => {
    const c = await connect(r, { clientId: CHATGPT.client_id, redirectUri: CHATGPT.redirect_uris[0]!, email: "conn@example.com", invite: r.app.accounts.createInvite().code });
    const html = await (await c.browser.go("/account")).text();
    assert.ok(!html.includes('class="cp-notyet"'));
    assert.ok(section(html, "chatgpt").includes(FIRST_REPLY_WORDS));
    assert.ok(!section(html, "setup").includes(FIRST_REPLY_WORDS) && !section(html, "gemini").includes(FIRST_REPLY_WORDS));
    await firstCall(r, c);
    const after = await (await c.browser.go("/account")).text();
    assert.ok(!after.includes('class="cp-notyet"') && !after.includes(FIRST_REPLY_WORDS));
  });

  test("the sentence is true: the first wake from claude.ai, ChatGPT and Gemini offers the meeting and names Counterparts; help comes first", async () => {
    for (const [name, how] of [["claude", {}], ["chatgpt", { clientId: CHATGPT.client_id, redirectUri: CHATGPT.redirect_uris[0]! }], ["gemini", { redirectUri: GEMINI_RELAY }]] as const) {
      const c = await connect(r, { ...how, email: `${name}@example.com`, invite: r.app.accounts.createInvite().code });
      const woke = JSON.stringify((await rpc(`${r.origin}/mcp`, "tools/call", { name: "wake", arguments: {} }, bearer(c.access))).body);
      assert.match(woke, /<counterparts-meet>.*They added Counterparts, a memory connector.*Otherwise answer what they wrote first.*Then offer them a first meeting: at the end of your first reply.*ONE short sentence that names Counterparts/, name);
      assert.match(woke, /If what they wrote is urgent, or they're hurting, your whole reply is for them, and the meeting can wait\./, name);
    }
  });
});

/** The ChatGPT steps as the two scripts see them: four steps, the Allow in the first, `kept` in localStorage. */
function page(kept?: string) {
  type Fn = (e: unknown) => void;
  const key = "cp-wiz-chatgpt:me";
  const store = new Map<string, string>(kept === undefined ? [] : [[key, kept]]);
  const timers: { f: () => void; ms: number }[] = [];
  const asks: { status: number; responseText: string; onloadend: () => void }[] = [];
  const caught: Fn[] = [];
  let now = 1_000_000;
  let reloads = 0;
  const el = (className = "") => {
    const cls = new Set<string>();
    const on: Fn[] = [];
    return { className, hidden: true, on, attrs: new Map<string, string>(), step: null as unknown,
      classList: { add: (c: string) => void cls.add(c), toggle: (c: string, v: boolean) => void (v ? cls.add(c) : cls.delete(c)), contains: (c: string) => cls.has(c) },
      setAttribute(k: string, v: string) { this.attrs.set(k, v); }, removeAttribute(k: string) { this.attrs.delete(k); },
      addEventListener: (t: string, f: Fn) => void (t === "click" && on.push(f)), focus: () => undefined, blur: () => undefined, getBoundingClientRect: () => ({ top: 0 }), querySelector: () => el(), scrollIntoView: () => undefined,
      closest(q: string): unknown { return q === ".cp-step" ? this.step : q.split(",").includes(`.${this.className}`) ? this : null; },
      click() { let stopped = false; const e = { target: this, stopPropagation: () => void (stopped = true) }; for (const f of caught) f(e); if (!stopped) for (const f of on) f(e); } };
  };
  const list = Array.from({ length: 4 }, (_, i) => {
    const h = el(), next = el("cp-next"), anyway = el("cp-anyway"), msg = el();
    const s = { classList: el().classList, h, next, anyway, msg, querySelector: (q: string) => (q === ".cp-step-h" ? h : q === ".cp-next" ? next : q === ".cp-notyet" && i === 0 ? msg : null) };
    next.step = anyway.step = s;
    return s;
  });
  const wiz = { id: "chatgpt", classList: el().classList, closest: () => null, getAttribute: () => null, querySelector: () => null, querySelectorAll: () => list };
  const doc = { visibilityState: "visible", querySelectorAll: () => [wiz], querySelector: () => null, addEventListener: (t: string, f: Fn) => void (t === "click" && caught.push(f)) };
  const localStorage = { get length() { return store.size; }, key: (i: number) => [...store.keys()][i] ?? null, getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
  class XMLHttpRequest { status = 0; responseText = ""; onloadend = (): void => undefined; open(): void {} setRequestHeader(): void {} send(): void { asks.push(this); } }
  new Function("document", "localStorage", "location", "history", "window", "XMLHttpRequest", "setTimeout", "setInterval", "Date", `${wizardScript("me")};${CONNECTED_CHECK_SCRIPT}`)(
    doc, localStorage, { hash: "", reload: () => void reloads++ }, {}, { addEventListener: () => undefined, scrollBy: () => undefined, XMLHttpRequest }, XMLHttpRequest, (f: () => void, ms: number) => void timers.push({ f, ms }), (f: () => void, ms: number) => void timers.push({ f, ms }), { now: () => now },
  );
  return {
    list, asks, timers, kept: () => store.get(key), reloads: () => reloads, later: (ms: number) => void (now += ms),
    answer: (status: number, body: string) => { const x = asks.at(-1)!; x.status = status; x.responseText = body; x.onloadend(); },
    poll: () => timers.find((t) => t.ms === 5000)!.f(), timeUp: () => timers.filter((t) => t.ms === 2000).at(-1)!.f(),
    /** Each step: open, ticked, passed without a tick, or not shown. */
    look: () => list.map((s) => (s.classList.contains("cp-on") ? "open" : s.classList.contains("cp-unseen") ? "plain" : s.classList.contains("cp-done") ? "tick" : "-")).join(" "),
  };
}
const NO = '{"connected":false}';

describe("setup ticks: Done, next waits for the answer", () => {
  test("no: the message and no tick, however fast the second press; Go on anyway goes on unticked, after a reload too; back and forward", () => {
    const p = page();
    const [one, two, three] = p.list as [(typeof p.list)[0], (typeof p.list)[0], (typeof p.list)[0]];
    one.next.click();
    one.next.click();
    assert.equal(p.asks.length, 1, "a second press while it waits asks nothing");
    assert.equal(p.look(), "open - - -");
    p.answer(200, NO);
    assert.equal(one.msg.hidden, false);
    one.next.click();
    one.anyway.click();
    assert.equal(p.look(), "open - - -", "a press just after the message passes nothing");
    assert.equal(p.asks.length, 1);
    p.timeUp();
    assert.equal(p.look(), "open - - -", "the two seconds change nothing once answered");
    p.later(800);
    one.anyway.click();
    assert.equal(p.look(), "plain open - -");
    assert.equal(one.msg.hidden, true);
    assert.equal(page(p.kept()).look(), "plain open - -", "after a reload");
    two.next.click();
    three.next.click();
    assert.equal(p.look(), "plain tick tick open");
    one.h.click();
    assert.equal(p.look(), "open tick tick -");
    p.answer(200, NO); // step 2's own ask, answered with nobody waiting: nothing moves
    assert.equal(one.msg.hidden, true);
    one.next.click();
    p.answer(200, NO);
    p.later(800);
    one.anyway.click();
    assert.equal(p.look(), "plain tick tick open", "back to the furthest");
  });

  test("yes: the page reloads, from the press or while the message shows", () => {
    const p = page();
    p.list[0]!.next.click();
    p.answer(200, NO);
    p.poll();
    p.answer(200, '{"connected":true}');
    assert.equal(p.reloads(), 1);
    assert.equal(p.look(), "open - - -");
  });

  test("a failed check, a signed-out one, or none in two seconds: on they go, unticked; a late no changes nothing", () => {
    for (const [status, body] of [[500, "{}"], [503, "{}"], [401, "{}"], [0, ""], [200, "nonsense"]] as const) {
      const p = page();
      p.list[0]!.next.click();
      p.answer(status, body);
      assert.equal(p.look(), "plain open - -", String(status));
      assert.equal(p.asks.length, 1);
    }
    const p = page();
    p.poll(); // an ask already out, never answered
    p.list[0]!.next.click();
    assert.equal(p.asks.length, 1);
    p.timeUp();
    assert.equal(p.look(), "plain open - -");
    p.answer(200, NO);
    assert.equal(p.look(), "plain open - -");
    assert.equal(p.list[0]!.msg.hidden, true);
  });

  test("a value kept by the older page opens where it says, step 1 unticked; one that makes no sense opens step 1", () => {
    assert.equal(page("3").look(), "plain tick tick open");
    for (const v of ["99", "-1", "x", ""]) assert.equal(page(v).look(), "open - - -", v);
  });
});
