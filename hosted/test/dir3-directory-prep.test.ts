/**
 * DIR3 (2026-12-15; ROADMAP, Mike's go): the hosted connector, prepared for Claude's connectors directory. Through
 * the real doors (createApp on a socket, cookie jars, mail in memory, a temp root per test):
 *   - what a reviewer reads: claude.ai's tools/list over /mcp (no "Do NOT" line, destructiveHint on self_page, scope
 *     and reflect, at or under its dated size), a dream launch's `how`, initialize's `instructions`, the 500 text;
 *   - someone who signed up without the site (`directory-arrival.ts`): the Allow page and the welcome email say where
 *     the instructions block is and, when it's offered to them, the plugin; a site sign-up sees what it saw before.
 * Hermetic: a temp data root per test, removed after it. No network, no live store.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";

import * as oauth from "oauth4webapi";

import { CLAUDE_AI_DREAM_LAUNCH_HOW, CLAUDE_AI_INSTRUCTIONS, CLAUDE_AI_REFLECT_LAUNCH_HOW, claudeAiNightLine } from "../../src/adapters/mcp/server-words.js";
import type { AppOptions } from "../src/app.js";
import { DIRECTORY_SETUP_URL, DIRECTORY_WORDS } from "../src/directory-arrival.js";
import { welcomeMail } from "../src/email.js";
import { hooksEnv } from "../src/main.js";
import { SETUP_URL } from "../src/pages.js";
import { DOOR_WORDS } from "../src/server.js";
import { escapeHtml } from "../src/web.js";
import { pressLink, rpc, tempRoot } from "./helpers.js";
import { Browser, CALLBACK, bearer, connect, csrfOf, insecure, rig, signInByLink } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

const CLAUDE_AI_ID = "https://claude.ai/oauth/mcp-oauth-client-metadata";
const CLAUDE_AI_DOC = { client_id: CLAUDE_AI_ID, client_name: "Claude", redirect_uris: [CALLBACK], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] };
const PLUGIN_ON = hooksEnv({ HOSTED_HOOKS_DOOR: "1", HOSTED_HOOKS_PLUGIN_DOWNLOAD: "1" }).options;
const WELCOME = "Welcome to Counterparts";
const BACK1_LINE = "<p>After you click <strong>Allow</strong>, go back to the Counterparts page you came from for the next steps.</p>";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("dir3");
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

async function open(extra: Partial<AppOptions> = {}): Promise<Rig> {
  // Onboarding mail needs a cookie key (EM2: its stop links are sealed under it).
  const r = await rig(tmp.root, { onboardingMail: true, cookieKeys: ["k".repeat(40)], ...extra });
  closers.push(() => r.close());
  r.cimd.set(CLAUDE_AI_ID, CLAUDE_AI_DOC);
  return r;
}

/** The welcome isn't awaited by the page: give the mailer a moment. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((res) => setTimeout(res, 10));
}

/**
 * claude.ai starts a sign-in in `b`; the person, signed out, signs up by the emailed link — with the site's `land`
 * on the form, or (null) as someone from the directory, who never saw the site. Returns the Allow page's HTML.
 */
async function allowPage(r: Rig, b: Browser, email: string, land: string | null): Promise<string> {
  const issuer = new URL(r.origin);
  const as = await oauth.processDiscoveryResponse(issuer, await oauth.discoveryRequest(issuer, { algorithm: "oauth2", ...insecure }));
  const authz = new URL(as.authorization_endpoint!);
  authz.search = new URLSearchParams({
    client_id: CLAUDE_AI_ID,
    redirect_uri: CALLBACK,
    response_type: "code",
    scope: "memory",
    resource: `${r.origin}/mcp`,
    code_challenge: await oauth.calculatePKCECodeChallenge(oauth.generateRandomCodeVerifier()),
    code_challenge_method: "S256",
    state: "s",
  }).toString();
  const res = await b.go(authz.toString());
  assert.equal(res.status, 303);
  const allowPath = new URL(res.headers.get("location")!, r.origin).pathname;
  assert.equal((await b.go(allowPath)).status, 303, "signed out: to the sign-in");
  const query = `next=${encodeURIComponent(allowPath)}${land === null ? "" : `&land=${encodeURIComponent(land)}`}`;
  const form = await (await b.go(`/login?${query}`)).text();
  const before = r.mail.sent.length;
  await b.form("/login", { csrf: csrfOf(form), email, invite: r.app.accounts.createInvite().code, tz: "UTC", next: allowPath, ...(land === null ? {} : { land }) });
  assert.equal(r.mail.sent.length, before + 1, "a link was mailed");
  await pressLink(b, /https?:\/\/\S+/.exec(r.mail.sent.at(-1)!.text)![0]);
  const page = await b.go(allowPath);
  assert.equal(page.status, 200);
  return page.text();
}

const instructionsHtml = `<p>${escapeHtml(DIRECTORY_WORDS.instructions)} <a href="${DIRECTORY_SETUP_URL}" target="_blank" rel="noopener">${escapeHtml(DIRECTORY_WORDS.instructionsLink)}</a></p>`;
const pluginHtml = (origin: string): string =>
  `<p class="muted">${escapeHtml(DIRECTORY_WORDS.plugin)} <a href="${origin}/account#plugin" target="_blank" rel="noopener">${escapeHtml(DIRECTORY_WORDS.pluginLink)}</a></p>`;

describe("DIR3 B1: someone who arrives from the directory", () => {
  test("the site's setup address is the account page's", () => {
    assert.equal(DIRECTORY_SETUP_URL, SETUP_URL);
  });

  test("Allow page, no site sign-up: where the instructions are (a new tab), in place of BACK1's line; no plugin line while it isn't offered", async () => {
    const r = await open();
    const html = await allowPage(r, new Browser(r.origin), "dir@example.com", null);
    assert.ok(html.includes(`${instructionsHtml}\n<button type="submit" name="decision" value="allow">Allow</button>`), html);
    assert.ok(!html.includes(BACK1_LINE), "no page to go back to");
    assert.ok(!html.includes(DIRECTORY_WORDS.plugin), "no plugin: the download isn't on");
  });

  test("Allow page, no site sign-up, the plugin offered: its line too, to the account page's plugin step", async () => {
    const r = await open(PLUGIN_ON);
    const html = await allowPage(r, new Browser(r.origin), "dir-plugin@example.com", null);
    assert.ok(html.includes(`${instructionsHtml}\n${pluginHtml(r.origin)}\n<button type="submit" name="decision" value="allow">Allow</button>`), html);
  });

  test("Allow page, a site sign-up: BACK1's line as it was, no pointer", async () => {
    const r = await open(PLUGIN_ON);
    const html = await allowPage(r, new Browser(r.origin), "site@example.com", "/claude-ai/");
    assert.ok(html.includes(`${BACK1_LINE}\n<button type="submit" name="decision" value="allow">Allow</button>`));
    assert.ok(!html.includes(DIRECTORY_WORDS.instructions) && !html.includes(DIRECTORY_WORDS.plugin));
  });

  test("welcome: a directory sign-up (inside the OAuth sign-in) gets the instructions' and the plugin's lines; a site sign-up's is the plain welcome, byte for byte", async () => {
    const r = await open(PLUGIN_ON);
    await allowPage(r, new Browser(r.origin), "dir-mail@example.com", null);
    await allowPage(r, new Browser(r.origin), "site-mail@example.com", "/claude-ai/");
    await settle();
    const of = (to: string) => {
      const m = r.mail.sent.filter((x) => x.subject === WELCOME && x.to === to);
      assert.equal(m.length, 1, `one welcome to ${to}`);
      return m[0]!;
    };
    const stopOf = (text: string): string => /Stop them: (\S+)/.exec(text)![1]!;

    const dir = of("dir-mail@example.com");
    assert.ok(dir.text.includes(`\n\n${DIRECTORY_WORDS.instructions} ${DIRECTORY_SETUP_URL}\n\n`), dir.text);
    assert.ok(dir.text.includes(`\n\n${DIRECTORY_WORDS.plugin} ${r.origin}/account#plugin\n\n`), dir.text);
    // After the button, before "just reply".
    assert.ok(dir.text.indexOf(`${r.origin}/account\n`) < dir.text.indexOf(DIRECTORY_SETUP_URL) && dir.text.indexOf(DIRECTORY_SETUP_URL) < dir.text.indexOf("just reply"));
    assert.ok(dir.html!.includes(`href="${DIRECTORY_SETUP_URL}"`) && dir.html!.includes(`href="${r.origin}/account#plugin"`));
    assert.deepEqual({ text: dir.text, html: dir.html }, (({ text, html }) => ({ text, html }))(welcomeMail(r.origin, stopOf(dir.text), { plugin: true })));
    assert.ok(!dir.text.includes("Using ChatGPT?"), "signed up from inside claude.ai: no ChatGPT line");
    // ONB 5: the claude.ai steps are for a sign-up that hasn't added the connector; a directory sign-up has.
    assert.ok(!dir.text.includes("Add custom connector") && !dir.text.includes("Permissions tab"));

    const site = of("site-mail@example.com");
    const before = welcomeMail(r.origin, stopOf(site.text));
    assert.equal(site.text, before.text);
    assert.equal(site.html, before.html);
    assert.ok(!site.text.includes(DIRECTORY_SETUP_URL) && !site.text.includes("#plugin"));
  });

  test("a plain sign-up outside a claude.ai connect (no site, no connect): the plain welcome (claude.ai's steps since ONB 5, no directory lines)", async () => {
    const r = await open(PLUGIN_ON);
    await signInByLink(r, new Browser(r.origin), "plain@example.com", r.app.accounts.createInvite().code, "/account");
    await settle();
    const m = r.mail.sent.find((x) => x.subject === WELCOME)!;
    const before = welcomeMail(r.origin, /Stop them: (\S+)/.exec(m.text)![1]!);
    assert.equal(m.text, before.text);
    assert.equal(m.html, before.html);
  });

  test("the plugin line's target: the unconnected account page has the plugin step's anchor when the download is on", async () => {
    const r = await open(PLUGIN_ON);
    const b = new Browser(r.origin);
    await allowPage(r, b, "anchor@example.com", null);
    assert.ok((await (await b.go("/account")).text()).includes(`id="plugin"`));
  });

  test("welcome without the plugin on: the instructions' line only", async () => {
    const r = await open();
    await allowPage(r, new Browser(r.origin), "dir-noplug@example.com", null);
    await settle();
    const m = r.mail.sent.find((x) => x.subject === WELCOME)!;
    assert.ok(m.text.includes(DIRECTORY_SETUP_URL));
    assert.ok(!m.text.includes(DIRECTORY_WORDS.plugin) && !m.text.includes("#plugin"));
  });
});

describe("DIR3 A: what a reviewer reads, through /mcp as claude.ai", () => {
  test("initialize's instructions, tools/list (no Do NOT, the destructive five, the size), a launch's how, the night line, the 500", async () => {
    const r = await open();
    const c = await connect(r, { clientId: CLAUDE_AI_ID, email: "reader@example.com", invite: r.app.accounts.createInvite().code });
    const url = `${r.origin}/mcp`;

    // B2: claude.ai is sent instructions (the server's `desktop` is any chat host), descriptive, no "call it first".
    const init = await rpc(url, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "claude-ai", version: "0.1.0" } }, bearer(c.access));
    const instructions = String((init.body["result"] as { instructions?: unknown }).instructions);
    assert.equal(instructions, CLAUDE_AI_INSTRUCTIONS);
    assert.doesNotMatch(instructions, /call (this|it|its wake tool) first|do not/i);

    const tools = (((await rpc(url, "tools/list", undefined, bearer(c.access))).body["result"] as { tools: { name: string; description: string; annotations: { destructiveHint: boolean } }[] }).tools);
    for (const t of tools) assert.doesNotMatch(t.description, /\bdo not\b/i, t.name);
    const destructive = tools.filter((t) => t.annotations.destructiveHint).map((t) => t.name).sort();
    assert.deepEqual(destructive, ["delete_memory", "dream", "reflect", "scope", "self_page"]);
    // The dated ceiling (`test/claude-ai-surface.test.ts`): 31,591 B on master before DIR3; 30,839 B after MW1; 30,859 B after TRY3's feelings ask.
    // 30,808 B since 2026-12-23: remember's `updates` says leaving feelings out carries them (claude-ai-surface.test.ts's ceiling);
    // 30,870 B with `onRequest` on a set-down line (#1160).
    assert.ok(Buffer.byteLength(JSON.stringify({ tools }), "utf8") <= 31_250); // 31,250 B: `people` on remember and a session_end entry (#1201), and one name beside kind person as a card fact (#1204)

    // A dream launch's `how`: what `prompt` is and what the hand-back carries, not "Follow `prompt` yourself".
    const session = String(((await rpc(url, "tools/call", { name: "wake", arguments: {} }, bearer(c.access))).body["result"] as { structuredContent: Record<string, unknown> }).structuredContent["session"]);
    await rpc(url, "tools/call", { name: "remember", arguments: { session, text: "The cold frame lid sticks in the morning damp." } }, bearer(c.access));
    const launched = ((await rpc(url, "tools/call", { name: "dream", arguments: { phase: "launch", session } }, bearer(c.access))).body["result"] as { structuredContent: Record<string, unknown> }).structuredContent;
    assert.equal(launched["how"], CLAUDE_AI_DREAM_LAUNCH_HOW);
    assert.doesNotMatch(String(launched["how"]), /follow|step by step/i);
    // Every fact the night needs is kept: same session, the dream's line as it came back, a telling, phase "told".
    for (const kept of ["runs here, in order.", "exactly as it came back", "as a telling", 'phase "told"']) assert.ok(String(launched["how"]).includes(kept), kept);

    // The night line (both settings): no "follow … yourself, step by step", no "without narrating the steps"; still night first.
    for (const setting of ["auto", "ask"] as const) {
      const line = claudeAiNightLine({ session: "s1", setting, reflects: null, who: "the person" });
      assert.doesNotMatch(line, /follow the prompt|step by step|without narrating/i);
      assert.ok(line.includes("it returns the night's procedure (day's end, the dream, the reflection) as text"));
    }
    assert.ok(claudeAiNightLine({ session: "s1", setting: "auto", reflects: null, who: "the person" }).includes(", now, before you reply: "));
    // Help first (2026-12-23): whose reply it is comes before what is asked, on both settings, a cut-off reflection's too.
    for (const setting of ["auto", "ask"] as const) {
      for (const reflects of [null, "drm_1"]) {
        const line = claudeAiNightLine({ setting, reflects, who: "the person" });
        const help = line.indexOf("If what the person wrote is urgent, or they're hurting, your whole reply is for them, and ");
        assert.ok(help > 0 && help < line.indexOf("to a later conversation by itself. Otherwise"), line);
        assert.ok(line.indexOf("Otherwise") < line.indexOf(setting === "auto" ? "before you reply: call the" : "ask once"), line);
      }
    }
    // Every call, in order, said as a fact; the ask branch runs the procedure once the person says yes.
    assert.ok(claudeAiNightLine({ session: "s1", setting: "auto", reflects: null, who: "the person" }).includes("every call it names runs here, in order. The prompt"));
    assert.ok(claudeAiNightLine({ session: "s1", setting: "ask", reflects: null, who: "the person" }).includes("in order; run it then."));
    // The reflect variant (a reflection cut off): the same shape, for the reflect tool.
    for (const setting of ["auto", "ask"] as const) {
      const line = claudeAiNightLine({ session: "s1", setting, reflects: "drm_1", who: "the person" });
      assert.doesNotMatch(line, /follow the prompt|step by step|without narrating/i);
      assert.ok(line.includes('call the reflect tool with phase "launch", dream: drm_1; it returns the reflection\'s procedure as text, and every call it names runs here, in order'), line);
      assert.doesNotMatch(line, /session/, "GAUNTLET-R4: the night line names no session");
    }
    // The reflect launch's `how`: the procedure as text, every call here in order, the told step a call.
    const reflected = ((await rpc(url, "tools/call", { name: "reflect", arguments: { phase: "launch", session } }, bearer(c.access))).body["result"] as { structuredContent: Record<string, unknown> }).structuredContent;
    assert.equal(reflected["how"], CLAUDE_AI_REFLECT_LAUNCH_HOW);
    assert.doesNotMatch(String(reflected["how"]), /follow|step by step/i);
    for (const kept of ["every call it names runs here, in order.", 'a share once told is marked with this tool\'s phase "told" (a call)']) assert.ok(String(reflected["how"]).includes(kept), kept);
    assert.ok(String(launched["how"]).includes('a share once told is marked with the reflect tool\'s phase "told" (a call)'));

    // The 500 points at support, not GitHub issues.
    assert.ok(DOOR_WORDS.failed.includes("support@counterparts.ai"));
    assert.doesNotMatch(DOOR_WORDS.failed, /github/i);
  });
});
