/**
 * LP1, then WARM1 (2026-12-02): the pages' one look (web.ts#PAGE_STYLE, the site's Paper) and the fox
 * (fox.ts). The fox and its sky ride in the page's nonce'd script and draw on one canvas, so the CSP stays
 * exactly #762's and a page still loads nothing from anywhere. Through the real app: /login (the fox waving
 * in the morning meadow), an emailed link's error page, a refusal, and an account with nothing connected (the
 * fox asleep under the night sky).
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { after, describe, test } from "node:test";

import { createApp } from "../src/app.js";
import { memoryMailer } from "../src/egress.js";
import { foxHtml, sceneHtml } from "../src/fox.js";
import type { Scene } from "../src/fox.js";
import { PAGE_STYLE } from "../src/web.js";
import { formFields, listen, pressLink, tempRoot } from "./helpers.js";

const CSP = (nonce: string): string =>
  `default-src 'none'; img-src 'self'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`;

const tmp = tempRoot("lp1");
const mail = memoryMailer();
const app = createApp({ dataRoot: join(tmp.root, "data"), publicOrigin: "http://127.0.0.1", mailer: mail, embedder: null, spawner: () => ({ pid: 1 }) });
const served = listen(app.server);
after(async () => {
  await (await served).close();
  await app.close();
  tmp.remove();
});
const get = async (path: string): Promise<{ csp: string; html: string }> => {
  const res = await fetch(`${(await served).base}${path}`);
  return { csp: res.headers.get("content-security-policy") ?? "", html: await res.text() };
};

/** Run the fox's script (the plain fox, or a scene) against a stand-in canvas; returns what it drew: opaque pixels and a checksum per frame. */
function runFox(opts: { reduced: boolean; ticks: number; scene?: Scene }): { opaque: number; sum: number }[] {
  const script = /<script nonce="n">([\s\S]*)<\/script>/.exec(opts.scene === undefined ? foxHtml("n") : sceneHtml("n", opts.scene))![1]!;
  const drawn: { opaque: number; sum: number }[] = [];
  const timers: (() => void)[] = [];
  const ctx = {
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: (d: { data: Uint8ClampedArray }) => {
      let opaque = 0;
      let sum = 0;
      for (let i = 0; i < d.data.length; i++) sum = (sum * 31 + d.data[i]!) % 1_000_000_007;
      for (let i = 3; i < d.data.length; i += 4) if (d.data[i] === 255) opaque++;
      drawn.push({ opaque, sum });
    },
  };
  const canvas = { getContext: () => ctx, addEventListener: () => undefined };
  const document = { getElementById: (id: string) => (id === "cp-fox" ? canvas : null) };
  const window = { matchMedia: () => ({ matches: opts.reduced }) };
  const setTimeout = (fn: () => void): number => timers.push(fn);
  new Function("document", "window", "setTimeout", "clearTimeout", script)(document, window, setTimeout, () => undefined);
  for (let i = 0; i < opts.ticks && timers.length > 0; i++) timers.shift()!();
  return drawn;
}

describe("the pages' look (LP1, WARM1)", () => {
  test("/login: one canvas, the fox in its morning sky, the CSP unchanged, nothing loaded from anywhere, every script nonce'd", async () => {
    const { csp, html } = await get("/login");
    const nonce = /style-src 'nonce-([^']+)'/.exec(csp)![1]!;
    assert.equal(csp, CSP(nonce));
    assert.match(html, /<body>/);
    assert.deepEqual(html.match(/<style\b[^>]*>/g), [`<style nonce="${nonce}">`]);
    assert.equal(html.match(/<canvas\b/g)?.length, 1);
    assert.match(html, /<canvas class="cp-scene" id="cp-fox" width="232" height="120" role="img" aria-label="A small pixel fox waving hello in a sunny meadow\.[^"]*">/);
    const scripts = html.match(/<script\b[^>]*>/g) ?? [];
    assert.ok(scripts.length >= 2);
    for (const s of scripts) assert.equal(s, `<script nonce="${nonce}">`);
    // The three same-origin icon links (card 221) are not a load of anything else; favicon.test.ts checks them.
    const bare = html.replace(/<link rel="(?:icon|apple-touch-icon)"[^>]*>\n?/g, "");
    for (const banned of [/<link\b/i, /<img\b/i, /\ssrc=/i, /\sstyle=/i, /url\(/i, /@import/i, /\son[a-z]+=/i]) assert.doesNotMatch(bare, banned);
    // WARM2 (01b): the heading, one line, the email box and the button; the invite field only at ?invite=1.
    assert.match(html, /<h1>Sign up or sign in<\/h1>\n<p class="muted">Memory for the AI you already use\. Your email is all it takes\.<\/p>/);
    assert.match(html, /<button type="submit">Email me a link<\/button>/);
    assert.doesNotMatch(html, /invite|cp-eyebrow|Next: connect/i);
  });

  test("the heading (11-25, leak 5): 'Sign up or sign in' with no session cookie or with the site's where-from fields; 'Sign in' for a stale session alone", async () => {
    const base = (await served).base;
    const h1 = async (path: string, cookie?: string): Promise<string> => {
      const html = await (await fetch(`${base}${path}`, cookie === undefined ? {} : { headers: { cookie } })).text();
      return /<h1>([^<]*)<\/h1>/.exec(html)![1]!;
    };
    assert.equal(await h1("/login"), "Sign up or sign in");
    assert.equal(await h1("/login?r=reddit&land=/claude-ai/"), "Sign up or sign in");
    // A session cookie that signs nobody in (expired, or signed out elsewhere): someone who had an account here.
    assert.equal(await h1("/login", "cp_session=cps_stale_and_gone_000000000000"), "Sign in to Counterparts");
    assert.equal(await h1("/login?land=/claude-ai/", "cp_session=cps_stale_and_gone_000000000000"), "Sign up or sign in");
    // Never a full line (WARM2: sign-up never closes; no spots are set here).
    const html = await (await fetch(`${base}/login`)).text();
    assert.doesNotMatch(html, /full|waiting list/i);
  });

  test("an emailed link's error page: the same look, without the fox; the CSP the same", async () => {
    const { csp, html } = await get("/login/link?token=aaaaaaaaaaaaaaaaaaaaaaaa");
    const nonce = /style-src 'nonce-([^']+)'/.exec(csp)![1]!;
    assert.equal(csp, CSP(nonce));
    assert.ok(html.includes(`<style nonce="${nonce}">${PAGE_STYLE}</style>`));
    assert.match(html, /<h1>That link can&#39;t be used<\/h1>/);
    assert.doesNotMatch(html, /<canvas/);
  });

  test("every page has the one look (WARM1): a refusal too, in the site's Paper tokens, light and dark", async () => {
    const res = await fetch(`${(await served).base}/logout`, { method: "POST" });
    const html = await res.text();
    assert.match(html, /<h1>Start again<\/h1>/);
    const nonce = /style-src 'nonce-([^']+)'/.exec(res.headers.get("content-security-policy") ?? "")![1]!;
    assert.ok(html.includes(`<style nonce="${nonce}">${PAGE_STYLE}</style>`));
    assert.doesNotMatch(html, /<canvas/);
    // The site's tokens (counterparts-site app/_components/paper.css), and nothing of the old faces left.
    for (const token of ["--bg:#f7f5f0", "--panel:#ffffff", "--accent:#c4491b", "--link:#b03f15", "--bg:#211813", "--panel:#2c211b", "--accent:#ff7a3d", "--accent-ink:#211813"]) assert.ok(PAGE_STYLE.includes(token), token);
    assert.match(PAGE_STYLE, /@media \(prefers-color-scheme:dark\)/);
    assert.match(PAGE_STYLE, /@media \(prefers-reduced-motion:reduce\)/);
    assert.doesNotMatch(PAGE_STYLE, /--serif|#00e5ff|#16708c|url\(|@import/);
  });

  test("the OAuth library's own error page (WARM1): the pages' frame, look and CSP, not its bare page", async () => {
    const { csp, html } = await get("/oauth/authorize?client_id=nope&response_type=code&redirect_uri=https://x.example/cb&scope=memory");
    const nonce = /style-src 'nonce-([^']+)'/.exec(csp)![1]!;
    // It has no form, so it posts nowhere: form-action 'none' (review nit, 12-02).
    assert.equal(csp, CSP(nonce).replace("form-action 'self'", "form-action 'none'"));
    assert.ok(html.includes(`<style nonce="${nonce}">${PAGE_STYLE}</style>`));
    // WARM2 (16): the fox, a heading, the human words first, one button; the code second, small, with Copy.
    assert.match(html, /<canvas class="cp-fox"/);
    assert.match(html, /<h1>That connection didn&#39;t work<\/h1>|<h1>That connection didn't work<\/h1>/);
    assert.match(html, /<p>Your AI&#39;s connection to Counterparts is out of date\. Remove Counterparts from your AI and add it again\.<\/p>/);
    assert.match(html, /<a class="cp-button" href="\/account#setup">See the setup steps<\/a>/);
    assert.match(html, /<p class="cp-err">Error: <span id="cp-err">invalid_client: [^<]*<\/span><\/p>/);
    assert.match(html, /<button type="button" class="cp-copy" data-copy="cp-err">Copy the error<\/button>/);
    for (const s of html.match(/<script\b[^>]*>/g) ?? []) assert.equal(s, `<script nonce="${nonce}">`);
    assert.doesNotMatch(html, /\sstyle=|\son[a-z]+=/);
  });

  test("an account with nothing connected: the fox asleep under the night sky, above the page's own heading", async () => {
    const base = (await served).base;
    const jar = new Map<string, string>();
    const go = async (path: string, init: RequestInit = {}): Promise<Response> => {
      const headers = new Headers(init.headers);
      if (jar.size > 0) headers.set("cookie", [...jar].map(([k, v]) => `${k}=${v}`).join("; "));
      const r = await fetch(`${base}${path}`, { ...init, headers, redirect: "manual" });
      for (const raw of r.headers.getSetCookie()) {
        const [kv] = raw.split(";");
        const i = kv!.indexOf("=");
        jar.set(kv!.slice(0, i), kv!.slice(i + 1));
      }
      return r;
    };
    const form = formFields(await (await go("/login")).text(), "/login")!;
    await go("/login", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ ...form, email: "napping@example.com", invite: app.accounts.createInvite().code }).toString() });
    const link = /https?:\/\/\S+/.exec(mail.sent.at(-1)!.text)![0].replace(/^https?:\/\/[^/]+/, "");
    assert.equal((await pressLink({ go }, link)).status, 303);
    const html = await (await go("/account")).text();
    assert.equal(html.match(/<canvas\b/g)?.length, 1);
    assert.match(html, /<canvas class="cp-scene" id="cp-fox" width="232" height="120" role="img" aria-label="A small pixel fox asleep in a meadow under the night sky\.">/);
    assert.ok(html.indexOf("cp-scene") < html.indexOf("<h1>Connect your AI</h1>"), "the nap, then the page's words");
  });

  test("the fox draws idle at once; reduced motion stops there", () => {
    const still = runFox({ reduced: true, ticks: 100 });
    assert.equal(still.length, 1);
    assert.ok(still[0]!.opaque > 2500, `idle has its pixels (${String(still[0]!.opaque)})`);
  });

  test("the scenes (WARM1): a whole sky under the fox, every pixel drawn; reduced motion, one still", () => {
    for (const scene of ["hello", "nap"] as const) {
      const still = runFox({ reduced: true, ticks: 100, scene });
      assert.equal(still.length, 1, `${scene}: one still`);
      assert.equal(still[0]!.opaque, 232 * 120, `${scene}: the sky fills the canvas`);
    }
    // The sign-up's fox waves first: its first frames are the wave's two, then the story.
    const hello = runFox({ reduced: false, ticks: 12, scene: "hello" });
    assert.equal(new Set(hello.slice(0, 6).map((d) => d.sum)).size, 2, "the wave, back and forth");
    assert.ok(new Set(hello.map((d) => d.sum)).size > 2, "then the rest of the story");
    // The nap: the z's come and go, two frames, nothing else.
    const nap = runFox({ reduced: false, ticks: 20, scene: "nap" });
    assert.equal(new Set(nap.map((d) => d.sum)).size, 2);
    for (const d of [...hello, ...nap]) assert.equal(d.opaque, 232 * 120);
  });

  test("moving, it goes through its frames, each a whole fox", () => {
    const drawn = runFox({ reduced: false, ticks: 200 });
    assert.ok(drawn.length > 20);
    for (const { opaque } of drawn) assert.ok(opaque > 2500 && opaque < 76 * 81, `a whole frame (${String(opaque)} opaque pixels)`);
    assert.ok(new Set(drawn.map((d) => d.sum)).size === 10, "the story's ten frames, each its own (the wave's two come on a point or a tap)");
  });
});
