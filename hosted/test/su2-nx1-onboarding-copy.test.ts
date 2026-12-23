/**
 * SU2 + NX1 (the 12-02 stranger walk: 8 of 16 hosted accounts never connected an AI), as WARM2 (Mike 12-03:
 * "most people can't or won't read much") left them, through the real doors:
 *   - GET /account with nothing connected is the setup wizard: the claude.ai steps on the Plugins path (all tools
 *     Always allow except Delete a memory; the older menu in Details), the ChatGPT steps (CG3: its instructions
 *     block, with @Counterparts only as the fold's fallback); connected, sign-in lands on the dashboard and /account is its settings page;
 *   - NX1's "Next: connect…" line is gone from the sign-up page, "Check your email" and the sign-up email (the setup
 *     steps are the page after the sign-in); the sign-up page still links the privacy page.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";

import { CHATGPT_INSTRUCTIONS, SETUP_INSTRUCTIONS } from "../src/pages.js";
import { tempRoot } from "./helpers.js";
import { Browser, connect, csrfOf, firstCall, rig, signInByLink } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

const CLAUDE_AI_ID = "https://claude.ai/oauth/mcp-oauth-client-metadata";
const CLAUDE_AI_DOC = { client_id: CLAUDE_AI_ID, client_name: "Claude", redirect_uris: ["https://claude.ai/api/mcp/auth_callback"], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] };
const CONNECT = "https://counterparts.ai/claude-ai/#connect";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("su2");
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
  r.cimd.set(CLAUDE_AI_ID, CLAUDE_AI_DOC);
  return r;
}

const at = (html: string, s: string): number => {
  const i = html.indexOf(s);
  assert.ok(i >= 0, `the page has ${s}`);
  return i;
};

describe("SU2: the account page with nothing connected", () => {
  test("the wizard's facts (Plugins path, Always allow but Delete, ChatGPT's instructions block); connected, sign-in lands on the dashboard and /account is its settings", async () => {
    const r = await open();
    const browser = new Browser(r.origin);
    await signInByLink(r, browser, "new@example.com", r.app.accounts.createInvite().code, "/account");
    const html = await (await browser.go("/account")).text();
    const order = [
      at(html, "<h1>Connect your AI</h1>"),
      at(html, '<section class="cp-wiz" id="setup">'),
      // DIR1 (12-20): the directory listing first, then the custom connector in its fold.
      at(html, 'Open <a href="https://claude.ai/directory/counterparts-memory" target="_blank" rel="noopener">Counterparts Memory in Claude&rsquo;s directory</a>'),
      at(html, 'On <a href="https://claude.ai/plugins" target="_blank" rel="noopener">claude.ai/plugins</a>'),
      at(html, "If your claude.ai has <strong>Customize &gt; Connectors</strong> instead"),
      at(html, "Then set <strong>Delete a memory</strong> back to <strong>Needs approval</strong>."),
      at(html, "stays on <strong>Needs approval</strong>"),
      at(html, '<section class="cp-wiz" id="chatgpt">'),
      at(html, '<details id="your-account">'),
      at(html, "<h2>Your day</h2>"),
      at(html, "<h2>Take your memory with you</h2>"),
      at(html, "<h2>Delete your account</h2>"),
    ];
    assert.deepEqual([...order].sort((x, y) => x - y), order);
    assert.doesNotMatch(html, /go to <strong>Customize &gt; Connectors<\/strong>/);
    // Words that hold for a returning person who disconnected their last AI too.
    assert.doesNotMatch(html, /Your account is ready|starts keeping memories|it&rsquo;s empty/);
    // Signed in mid-connect in another browser (?from=elsewhere): the reason, then the same steps.
    const elsewhere = await (await browser.go("/account?from=elsewhere")).text();
    assert.ok(elsewhere.includes("go back to the browser where you started"));
    // The paste-in block is the site's v2 claude.ai block, word for word (EXP1; counterparts-site
    // features/claude-ai/content.ts INSTRUCTIONS at 101968c), escaped, in its scrolling box; TRY3 (12-16) changed
    // point 3 here first (how I seem to feel, a word with a level), the site's copy to follow.
    assert.equal(
      SETUP_INSTRUCTIONS,
      [
      "I use Counterparts (the counterparts connector) as my long-term memory, and as yours: it lets you carry who you are and what we've done from one chat to the next.",
      "1. Before your first reply in a conversation, call its wake tool, even if my first message is a question. Keep the session id it returns and pass it on later Counterparts calls.",
      "2. If wake brings something for me (something due today, something left open between us, a question about last night), tell me briefly early on.",
      "3. When something worth keeping comes up (about me, a decision, how I like to work, a plan or promise with its date, how the conversation felt), save it with remember, with how I seem to feel about it as a feeling word and a level, like \"nervous (mild)\" or \"proud (strong)\". You don't need to ask me each time.",
      "4. When we're wrapping up, write a short chapter of the conversation with the chapter tool.",
      "5. Use your built-in memory too. When I say \"my memory\" or ask what you remember, check Counterparts (recall) as well, and say which one an answer came from.",
    ].join("\n"),
    );
    assert.ok(SETUP_INSTRUCTIONS.endsWith('\n5. Use your built-in memory too. When I say "my memory" or ask what you remember, check Counterparts (recall) as well, and say which one an answer came from.'));
    assert.doesNotMatch(SETUP_INSTRUCTIONS, /tool notices/, "no line keeps tool notices back: it could swallow the night's question");
    const escClaude = SETUP_INSTRUCTIONS.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    assert.ok(html.includes(`id="cp-instructions" tabindex="0" aria-label="instructions for Claude">${escClaude}</pre>`));
    // ChatGPT: the same address, Add custom MCP server, its instructions block (CG3), and @Counterparts as the fallback.
    const gpt = html.slice(at(html, '<section class="cp-wiz" id="chatgpt">'), at(html, '<details id="your-account">'));
    assert.ok(gpt.includes(`<pre class="cp-paste cp-addr" id="cp-mcp-chatgpt">${r.origin}/mcp</pre>`));
    // GPT1 (12-23): on a computer, and what to do when a plan won't allow it, both before the fold.
    const step1 = gpt.slice(0, at(gpt, "<details"));
    assert.ok(step1.includes("<strong>Do this on a computer</strong>, at chatgpt.com, not in the mobile app."));
    assert.ok(step1.includes(`<strong>${new URL(r.origin).host}/account#chatgpt</strong> on your computer`));
    assert.ok(step1.includes("It worked on both Free and Plus when we tested it in December 2026."));
    assert.ok(step1.includes('href="mailto:support@counterparts.ai"') && step1.includes('href="https://counterparts.ai/try/"'));
    assert.doesNotMatch(gpt, /\bPro\b|developer mode|upgrade/i);
    assert.equal(gpt.match(/\bPlus\b/g)?.length, 1, "Plus only ever beside Free: nobody needs to pay");
    // GAUNTLET-R1: ChatGPT's own button ("Add"), the risk box in one calm sentence, and the "Continue to Counterparts" popup.
    assert.ok(gpt.includes('On <a href="https://chatgpt.com/plugins" target="_blank" rel="noopener">chatgpt.com/plugins</a>, click <strong>Add</strong> at the top right (not a <strong>+</strong> beside another plugin), then <strong>Add custom MCP server</strong>. Name it <strong>Counterparts</strong> and paste this address:'));
    assert.ok(gpt.includes("&ldquo;Custom MCP servers introduce risk&rdquo;: it says that about every server you add yourself"));
    assert.ok(gpt.includes("Tick <strong>I understand and want to continue</strong> to accept the warning, then click <strong>Create as a plugin</strong>"));
    assert.ok(gpt.includes("click <strong>Continue to Counterparts</strong>, sign in with your email if it asks, then click <strong>Allow</strong>."));
    // CG3 (board #87): the block tested 12-05, word for word (escaped), in its own scrolling box, after the connector.
    const esc = CHATGPT_INSTRUCTIONS.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    assert.ok(gpt.includes(`<pre class="cp-paste cp-scroll" id="cp-instructions-chatgpt" tabindex="0" aria-label="instructions for ChatGPT">${esc}</pre>`));
    assert.match(CHATGPT_INSTRUCTIONS, /^I use Counterparts \(the Counterparts connector\)/);
    // TRY3 (12-16): both blocks ask for how I seem to feel, a word with a level, in point 3.
    for (const block of [SETUP_INSTRUCTIONS, CHATGPT_INSTRUCTIONS]) assert.ok(block.includes('\n3. When something worth keeping comes up') && block.includes('save it with remember, with how I seem to feel about it as a feeling word and a level, like "nervous (mild)" or "proud (strong)".'));
    // GAUNTLET-R2 (item 3): ChatGPT's point 3 asks for quiet saves too; claude.ai's is as it was.
    assert.ok(SETUP_INSTRUCTIONS.includes("You don't need to ask me each time.\n4."));
    // GAUNTLET-R3 (item 4): and says it outright.
    assert.ok(CHATGPT_INSTRUCTIONS.includes("Save quietly: don't ask me first, and don't mention saving unless I ask.\n4."));
    assert.match(CHATGPT_INSTRUCTIONS, /\n5\. When I say "my memory" or ask what you remember, check Counterparts \(recall\) as well as ChatGPT's memory, and say which one an answer came from\.$/);
    assert.equal(html.split('id="cp-instructions-chatgpt"').length, 2, "one box with that id on the page");
    assert.equal(html.split('data-copy="cp-instructions-chatgpt"').length, 2, "one Copy button for it");
    assert.ok(at(gpt, "<strong>Settings &gt; Personalization</strong>. Scroll down to <strong>Custom instructions</strong> and click the <strong>Edit</strong> next to <strong>ChatGPT</strong> (not the one next to Codex).") > at(gpt, 'id="cp-mcp-chatgpt"'));
    // GAUNTLET-R3 (item 3): an older Counterparts block is replaced; the person's own words stay.
    assert.ok(gpt.includes("Paste this into <strong>Custom instructions</strong>. If an older Counterparts block is there, replace it with this one. Keep anything else you&rsquo;ve written there and add this below it."));
    // GAUNTLET-R1 (item 5): the line above the block names who it is written for; claude.ai's block has none.
    assert.ok(at(gpt, "This is written for ChatGPT, not for you: copy it and paste it in.") < at(gpt, 'id="cp-instructions-chatgpt"'));
    assert.ok(!html.slice(at(html, '<section class="cp-wiz" id="setup"'), at(html, '<section class="cp-wiz" id="chatgpt">')).includes("This is written for"));
    assert.ok(at(gpt, '<span class="cp-num">2</span> Tell ChatGPT to use it</h3>') < at(gpt, '<span class="cp-num">3</span> Let ChatGPT use it without asking</h3>'));
    assert.ok(at(gpt, '<span class="cp-num">3</span> Let ChatGPT use it without asking</h3>') < at(gpt, '<span class="cp-num">4</span> Say hi</h3>'));
    assert.ok(gpt.includes("Without these instructions, ChatGPT uses Counterparts only when you name it"));
    assert.doesNotMatch(gpt, /Name it when you want it|Start a message with <strong>@Counterparts<\/strong>/);
    // ACC1: Gemini is a third tab, labelled beta, after ChatGPT (walk4.test.ts reads its steps).
    assert.ok(at(html, '<section class="cp-wiz" id="gemini">') > at(html, '<section class="cp-wiz" id="chatgpt">'));

    // Connected (WARM2, 06): /account is the dashboard's settings page: the way back, one heading, who, the AIs, settings.
    await firstCall(r, await connect(r, { browser, clientId: CLAUDE_AI_ID, signIn: async () => assert.fail("already signed in") }));
    const connected = await (await browser.go("/account")).text();
    const order2 = [at(connected, '<a href="/dashboard/">Home</a>'), at(connected, "<h1>Your account</h1>"), at(connected, "Signed in as"), at(connected, "<h2>Connected AIs</h2>"), at(connected, "<h2>Your day</h2>"), at(connected, '<h2 id="privacy">')];
    assert.deepEqual([...order2].sort((x, y) => x - y), order2);
    assert.doesNotMatch(connected, /<h1>Connect your AI|<details id="your-account">/);
    assert.match(connected, /<details id="connect-another"><summary>Connect another AI<\/summary>/, "the steps, folded (review of #916)");
    // And a sign-in now lands on the dashboard; a section of /account still lands there.
    const again = new Browser(r.origin);
    const login = await (await again.go("/login")).text();
    await again.form("/login", { csrf: csrfOf(login), email: "new@example.com", invite: "", tz: "UTC", next: "/account" });
    const link = /https?:\/\/\S+/.exec(r.mail.sent.at(-1)!.text)![0];
    const opened = await (await again.go(link)).text();
    const pressed = await again.form("/login/link", { csrf: csrfOf(opened), token: new URL(link).searchParams.get("token")!, next: "/account" });
    assert.equal(pressed.headers.get("location"), "/dashboard/");
    assert.equal((await again.go("/")).headers.get("location"), "/dashboard/", "the bare address too");
    assert.equal((await again.go("/login")).headers.get("location"), "/dashboard/?from=signed-in", "and /login while signed in");
  });
});

describe("NX1 after WARM2: no 'Next: connect' line before the account page", () => {
  test("the sign-up page (privacy link kept), 'Check your email', and both emails carry no next-step line or #connect link, mid-connect or not", async () => {
    const r = await open();
    for (const next of ["/account", "/oauth/allow/abc"]) {
      const browser = new Browser(r.origin);
      const login = await (await browser.go(`/login?next=${encodeURIComponent(next)}`)).text();
      assert.ok(!login.includes("Next: connect"));
      assert.ok(login.includes('<a href="https://counterparts.ai/privacy/#hosted">Privacy: what we keep</a>'));
      const sent = await (await browser.form("/login", { csrf: csrfOf(login), email: `fresh${String(next.length)}@example.com`, invite: "", tz: "UTC", next })).text();
      assert.match(sent, /<h1>Check your email<\/h1>/);
      assert.ok(!sent.includes("Next: connect"));
      const mail = r.mail.sent.at(-1)!;
      assert.equal(mail.subject, "Finish signing up for Counterparts");
      assert.ok(!mail.text.includes("Next: connect") && !mail.html!.includes("Next: connect") && !mail.text.includes(CONNECT) && !mail.html!.includes(CONNECT));
      // One link in the email: the sign-in link, the button in the HTML.
      assert.equal(mail.html!.match(/<a href=/g)?.length, 1);
      assert.ok(/https?:\/\/\S+/.exec(mail.text)![0].startsWith(`${r.origin}/login/link?token=`));
    }
  });
});
