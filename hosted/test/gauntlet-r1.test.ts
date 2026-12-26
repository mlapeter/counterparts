/**
 * GAUNTLET-R1 (2026-12-19, the first sign-up gauntlet: a ChatGPT persona signed up fresh and connected ChatGPT;
 * ~/counterparts-notes/2026-12-19-gauntlet/round1.md). Through the real doors (createApp on a socket, cookie jars, a
 * real OAuth connect with ChatGPT's own CIMD document, real `/mcp` calls; mail in memory; a temp root per test):
 *   - wake names the AI that called it: ChatGPT's token (and its real `clientInfo`, "openai-mcp" 1.0.0, from the live
 *     call log) wakes as `chatgpt`, a claude.ai token on the SAME store as `claude-ai`, an unknown client that says
 *     it is Gemini as `gemini`; the scope stays the one `claude-ai:` place for all of them;
 *   - the setup page drawn BEFORE the Allow (Dana's tab) can tell it is connected now: /account/connected says no, then
 *     yes once ChatGPT holds a token (no call yet), the page carries the script that asks it and may connect to 'self',
 *     and the page it then reloads to is FIN1's, "Connected to ChatGPT ✓" on the step after Allow;
 *   - Home after ChatGPT has called a tool and kept nothing: "ChatGPT is connected", not "say hi";
 *   - a ChatGPT-only account reads ChatGPT where it read Claude (the delete words, hosted's starter note), the Memories
 *     tab says "I'm your counterpart" whatever the AI (one counterpart across every AI) and finds claude.ai's plugin in a closed fold; a claude.ai account reads as before;
 *   - someone already signed in who clicks "Sign up" is told so, on /account or Home; mid-connect goes on as before.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, test } from "node:test";

import { hooksEnv } from "../src/main.js";
import { ALREADY_SIGNED_IN_WORDS, CONNECTED_CHECK_SCRIPT, NONE_CONNECTED_WORDS, PLUGIN_FOLD_WORDS, SETUP_INSTRUCTIONS, SORTING_SENTENCE, SORTING_SENTENCE_WORDS } from "../src/pages.js";
import { toldSet } from "../../src/core/told.js";
import { rpc, tempRoot } from "./helpers.js";
import { Browser, bearer, connect, csrfOf, rig, signInByLink } from "./oauth-rig.js";
import type { Connected, Rig } from "./oauth-rig.js";

const CLAUDE_AI_ID = "https://claude.ai/oauth/mcp-oauth-client-metadata";
const CLAUDE_AI_DOC = { client_id: CLAUDE_AI_ID, client_name: "Claude", redirect_uris: ["https://claude.ai/api/mcp/auth_callback"], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] };
const CHATGPT = JSON.parse(readFileSync(new URL("./fixtures/chatgpt-client.json", import.meta.url), "utf8")) as Record<string, unknown> & { client_id: string; redirect_uris: string[] };
/** What ChatGPT sends at `initialize`, as the live call log showed it on 2026-12-19. */
const CHATGPT_CLIENT_INFO = { name: "openai-mcp", version: "1.0.0" };
const EMAIL = "dana@example.com";

interface StartModule {
  startWords(x: { ai: string | null; hello: boolean; count: number; setup?: boolean; called?: boolean; already?: boolean }): { heading: string; hint: string | null; finish: unknown; eyebrow: string | null };
}
const start = (await import(new URL("../../src/adapters/dashboard/web/pages/home/sections/start.js", import.meta.url).href)) as StartModule;
const text = (html: string): string => html.replace(/<(script|style)[\s\S]*?<\/\1>/g, "").replace(/<[^>]+>/g, " ").replace(/&rsquo;/g, "’").replace(/&#39;/g, "'").replace(/&#10003;/g, "\u2713").replace(/\s+/g, " ");

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("gauntlet-r1");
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

async function open(plugin = false): Promise<Rig> {
  const r = await rig(tmp.root, plugin ? hooksEnv({ HOSTED_HOOKS_DOOR: "1", HOSTED_HOOKS_PLUGIN_DOWNLOAD: "1" }).options : {});
  closers.push(() => r.close());
  r.cimd.set(CLAUDE_AI_ID, CLAUDE_AI_DOC);
  r.cimd.set(CHATGPT.client_id, CHATGPT);
  return r;
}

const connectChatGpt = (r: Rig, browser?: Browser): Promise<Connected> =>
  connect(r, { clientId: CHATGPT.client_id, redirectUri: CHATGPT.redirect_uris[0]!, email: EMAIL, ...(browser === undefined ? {} : { browser }) });

/** `initialize` as `clientInfo` (none: no initialize at all), then `wake`; its structured result. */
/** DIR1: the person's own "I've done these" under the steps, through the real form (its CSRF from the page). */
async function pressDone(b: Browser): Promise<void> {
  const html = await (await b.go("/account")).text();
  const form = /<form method="post" action="\/account\/setup-done"[\s\S]*?<\/form>/.exec(html)?.[0];
  assert.ok(form !== undefined, "the steps have the Done form");
  const res = await b.form("/account/setup-done", { csrf: csrfOf(form) });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get("location"), "/dashboard/");
}

async function wakeAs(r: Rig, access: string, clientInfo: { name: string; version: string } | null): Promise<Record<string, unknown>> {
  let headers = bearer(access);
  if (clientInfo !== null) {
    const init = await rpc(`${r.origin}/mcp`, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo }, headers);
    assert.equal(init.status, 200);
    const sid = init.headers.get("mcp-session-id");
    if (sid !== null) headers = { ...headers, "mcp-session-id": sid };
  }
  const woke = await rpc(`${r.origin}/mcp`, "tools/call", { name: "wake", arguments: {} }, headers);
  assert.equal(woke.status, 200);
  return (woke.body["result"] as { structuredContent: Record<string, unknown> }).structuredContent;
}

describe("GAUNTLET-R1 item 1: wake names the AI that called it", () => {
  test("ChatGPT wakes as chatgpt, claude.ai on the same store as claude-ai; one scope for both", async () => {
    const r = await open();
    const gpt = await connectChatGpt(r);
    const chat = await wakeAs(r, gpt.access, CHATGPT_CLIENT_INFO);
    assert.equal(chat["host"], "chatgpt");
    // GAUNTLET-R2 (item 2): the payload names no scope now (ChatGPT read it out); the place itself is unchanged
    // (gauntlet-r2.test.ts reads a ChatGPT save's `origin_scope` in the store: `claude-ai:`).
    assert.ok(!("scope" in chat));
    // The same person (same browser, so the same account) connects claude.ai too.
    const claude = await connect(r, { clientId: CLAUDE_AI_ID, browser: gpt.browser });
    const ai = await wakeAs(r, claude.access, { name: "Anthropic/ClaudeAI", version: "1.0.0" });
    assert.equal(ai["host"], "claude-ai");
    assert.ok(!("scope" in ai));
    // And ChatGPT again after claude.ai initialized last: still chatgpt.
    assert.equal((await wakeAs(r, gpt.access, null))["host"], "chatgpt");
  });

  test("ChatGPT's token alone says it, with no initialize (a deploy forgot the connection)", async () => {
    const r = await open();
    const gpt = await connectChatGpt(r);
    assert.equal((await wakeAs(r, gpt.access, null))["host"], "chatgpt");
  });

  test("a client we don't know by its sign-in: its connection's name decides (Gemini), else claude-ai as before", async () => {
    const r = await open();
    const dcr = await connect(r, { email: EMAIL });
    assert.equal((await wakeAs(r, dcr.access, { name: "Gemini", version: "1.0" }))["host"], "gemini");
    assert.equal((await wakeAs(r, dcr.access, { name: "some-client", version: "1" }))["host"], "claude-ai");
    assert.equal((await wakeAs(r, dcr.access, null))["host"], "claude-ai");
  });
});

describe("GAUNTLET-R1 item 2: the pages notice the connection", () => {
  test("the setup page drawn before Allow asks /account/connected and reloads to FIN1's page once ChatGPT is allowed", async () => {
    const r = await open();
    const b = new Browser(r.origin);
    // Dana signs up and lands on the setup page; this is the tab she leaves open.
    assert.equal((await signInByLink(r, b, EMAIL, "", "/account")).headers.get("location"), "/account");
    const before = await b.go("/account");
    const html = await before.text();
    assert.ok(text(html).includes(NONE_CONNECTED_WORDS));
    assert.ok(html.includes(CONNECTED_CHECK_SCRIPT), "the setup page carries the check");
    assert.match(String(before.headers.get("content-security-policy")), /connect-src 'self'/);
    assert.deepEqual(await (await b.go("/account/connected")).json(), { connected: false });
    // Someone signed out is told nothing.
    const stranger = await new Browser(r.origin).go("/account/connected");
    assert.equal(stranger.status, 401);
    assert.deepEqual(await stranger.json(), {});
    // ChatGPT's Allow, in another tab of the same browser. No tool call yet.
    const gpt = await connectChatGpt(r, b);
    const asked = await b.go("/account/connected");
    assert.equal(asked.headers.get("cache-control"), "no-store");
    assert.deepEqual(await asked.json(), { connected: true });
    // The reload the script does: FIN1's page, on ChatGPT's step after Allow, and no "No AI is connected".
    const after = await (await b.go("/account")).text();
    assert.match(after, /<h1>Finish setting up<\/h1>/);
    assert.match(text(after), /Connected to ChatGPT ✓/);
    assert.ok(after.includes('<section class="cp-wiz" id="chatgpt" data-from="1">'));
    assert.ok(!text(after).includes(NONE_CONNECTED_WORDS));
    assert.ok(!after.includes(CONNECTED_CHECK_SCRIPT), "only the setup page asks");
    // After the first call, Home says it is connected and nothing is kept yet, not "say hi".
    const dash = async (): Promise<{ heading: string; hint: string | null; finish: unknown }> => {
      const page = await (await b.go("/dashboard/")).text();
      const ai = /<meta name="counterparts-ai" content="([^"]+)">/.exec(page)?.[1] ?? null;
      return start.startWords({ ai, hello: false, count: 0, setup: /counterparts-setup" content="unfinished"/.test(page), called: /<meta name="counterparts-called" content="yes">/.test(page) });
    };
    assert.equal((await dash()).heading, "ChatGPT is ready to remember you", "before any call");
    await wakeAs(r, gpt.access, CHATGPT_CLIENT_INFO);
    const home = await dash();
    assert.equal(home.heading, "ChatGPT is connected");
    assert.equal(home.hint, "Nothing kept yet. Tell it something about you, or say “remember this”.");
    // DIR1 (12-20): a wake alone keeps the steps open, so the finish line stays with these words.
    assert.equal((home.finish as { href: string } | null)?.href, "/account");
    await pressDone(b);
    assert.equal((await dash()).finish, null, "Done folds them");
    // With memories, the count leads as before.
    assert.equal(start.startWords({ ai: "chatgpt", hello: false, count: 2, called: true }).heading, "ChatGPT remembers 2 things about you");
  });
});

describe("GAUNTLET-R1 item 4: a ChatGPT account reads ChatGPT, not Claude", () => {
  test("the account page's delete words name ChatGPT (the beta note stays as written); claude.ai's plugin sits in a closed fold; a claude.ai account is as before", async () => {
    const r = await open(true);
    const gpt = await connectChatGpt(r);
    await wakeAs(r, gpt.access, CHATGPT_CLIENT_INFO);
    await pressDone(gpt.browser);
    const html = await (await gpt.browser.go("/account")).text();
    assert.match(html, /<h1>Your account<\/h1>/);
    // Mike's beta note is the same for every account and names no host (GAUNTLET-R3 item 2); the delete words name ChatGPT.
    assert.ok(text(html).includes("We store what your AI writes through Counterparts"), "the beta note, host-neutral");
    assert.ok(text(html).includes("You can delete a single memory by asking your AI"), "the beta note, host-neutral");
    assert.ok(!text(html).includes("We store what ChatGPT writes"));
    assert.ok(text(html).includes("To delete a single memory, ask ChatGPT"));
    const fold = html.indexOf('<details class="cp-why" id="plugin-fold">');
    assert.ok(fold >= 0 && html.indexOf('<h2 id="plugin">') > fold, "the plugin block is inside the fold");
    assert.ok(html.includes(`<summary>${PLUGIN_FOLD_WORDS}</summary>`));
    // A claude.ai account: the words as Mike wrote them, and the plugin block as FIN1 left it.
    const claude = await connect(r, { clientId: CLAUDE_AI_ID, email: "claude@example.com" });
    await wakeAs(r, claude.access, { name: "Anthropic/ClaudeAI", version: "1.0.0" });
    await pressDone(claude.browser);
    const c = await (await claude.browser.go("/account")).text();
    assert.ok(text(c).includes("We store what your AI writes") && text(c).includes("by asking your AI"));
    assert.ok(!c.includes('id="plugin-fold"') && c.includes('<h2 id="plugin">'));
    // 12-23: the setup text's sorting sentence, for people who pasted an earlier one; claude.ai's accounts only.
    assert.equal(text(c).split(SORTING_SENTENCE_WORDS).length, 2);
    assert.ok(SETUP_INSTRUCTIONS.includes(SORTING_SENTENCE));
    assert.ok(!html.includes("Pasted the setup text"));
  });

  test("the Memories tab's \"I'm …\" names no host, whatever the AI; hosted's starter note names no one AI (new stores)", async () => {
    // The name is one constant now (no host read): a page that names ChatGPT or Gemini gets the same words.
    const { MY_NAME } = (await import(new URL("../../src/adapters/dashboard/web/shared/voice.js", import.meta.url).href)) as { MY_NAME: string };
    assert.equal(MY_NAME, "your counterpart");
    const index = readFileSync(new URL("../../src/adapters/dashboard/web/pages/memories/index.js", import.meta.url), "utf8");
    assert.ok(index.includes(`return "I'm " + MY_NAME + ". This is what I've kept from working with " + ownerOr(owner) + ".";`));
    const differ = (surface: "hosted" | "local" | "demo"): string => toldSet(surface).find((m) => m.title === "Told: how I differ from built-in memory")!.body;
    assert.ok(differ("hosted").includes("the built-in memory of the AI they use (Claude's, ChatGPT's or Gemini's)"));
    assert.equal(differ("demo"), differ("hosted"));
    assert.ok(differ("local").includes("Claude's built-in memory"), "local is Claude Code's, unchanged");
  });
});

describe("GAUNTLET-R1 (site lane, counterparts-site#23): already signed in, then Sign up", () => {
  test("lands on /account or Home with a line saying so; an Allow page's next goes on as before", async () => {
    const r = await open();
    const b = new Browser(r.origin);
    await signInByLink(r, b, EMAIL, "", "/account");
    const went = await b.go("/login");
    assert.equal(went.headers.get("location"), "/account?from=signed-in");
    assert.equal((await b.go("/login?next=%2Faccount%23chatgpt")).headers.get("location"), "/account?from=signed-in#chatgpt");
    const page = text(await (await b.go("/account?from=signed-in")).text());
    assert.ok(page.includes(`${ALREADY_SIGNED_IN_WORDS} Signed in as ${EMAIL} ; to use another email`), page.slice(0, 300));
    assert.ok(!text(await (await b.go("/account")).text()).includes(ALREADY_SIGNED_IN_WORDS), "only on that arrival");
    // Mid-connect: the Allow page, unchanged.
    assert.equal((await b.go("/login?next=%2Foauth%2Fallow%2Fabc123")).headers.get("location"), "/oauth/allow/abc123");
    // Connected and in use: Home, with its own line.
    const gpt = await connectChatGpt(r, b);
    await wakeAs(r, gpt.access, CHATGPT_CLIENT_INFO);
    await pressDone(b);
    assert.equal((await b.go("/login")).headers.get("location"), "/dashboard/?from=signed-in");
    const home = await (await b.go("/dashboard/?from=signed-in")).text();
    assert.match(home, /<meta name="counterparts-arrival" content="signed-in">/);
    assert.doesNotMatch(await (await b.go("/dashboard/")).text(), /counterparts-arrival/);
    assert.equal(start.startWords({ ai: "chatgpt", hello: false, count: 0, called: true, already: true } as never).eyebrow, "You're already signed in, so this is your account.");
  });
});
