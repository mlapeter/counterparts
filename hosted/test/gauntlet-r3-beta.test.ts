/**
 * GAUNTLET-R3 item 1 (2026-12-20, after round 2 of the sign-up gauntlet: a fresh ChatGPT sign-up, connect and first
 * chat went through cleanly): ChatGPT loses its "beta" label; Gemini, not yet tested that way, keeps it. Through the
 * real doors (createApp on a socket, a real OAuth connect with ChatGPT's own CIMD document; a temp root per test).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, test } from "node:test";

import { SIGN_UP_NEXT } from "../src/pages.js";
import { tempRoot } from "./helpers.js";
import { Browser, connect, rig, signInByLink } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

const CHATGPT = JSON.parse(readFileSync(new URL("./fixtures/chatgpt-client.json", import.meta.url), "utf8")) as Record<string, unknown> & { client_id: string; redirect_uris: string[] };
const text = (html: string): string => html.replace(/<(script|style)[\s\S]*?<\/\1>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("gauntlet-r3-beta");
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
  r.cimd.set(CHATGPT.client_id, CHATGPT);
  return r;
}

test("the sign-up page names ChatGPT with no beta label", async () => {
  const r = await open();
  const page = text(await (await fetch(`${r.origin}/login`)).text());
  assert.ok(page.includes("connect Counterparts to claude.ai or ChatGPT, with the steps shown next."));
  assert.doesNotMatch(page, /ChatGPT \(beta\)/);
  assert.doesNotMatch(SIGN_UP_NEXT, /beta\)/);
});

test("/account, before any AI: the ChatGPT tab is untagged; Gemini's keeps its beta tag", async () => {
  const r = await open();
  const b = new Browser(r.origin);
  await signInByLink(r, b, "robin@example.com", r.app.accounts.createInvite().code, "/account");
  const html = await (await b.go("/account")).text();
  const tabs = /<nav class="cp-tabs"[\s\S]*?<\/nav>/.exec(html)![0];
  assert.ok(tabs.includes(`<a href="#chatgpt">ChatGPT</a>`), "the ChatGPT tab, untagged");
  assert.ok(tabs.includes(`<a href="#gemini">Gemini <span class="cp-beta">beta</span></a>`), "Gemini keeps its tag");
});

test("/account, ChatGPT connected: its steps carry no beta label", async () => {
  const r = await open();
  const c = await connect(r, { clientId: CHATGPT.client_id, redirectUri: CHATGPT.redirect_uris[0]!, email: "robin@example.com" });
  const html = await (await c.browser.go("/account")).text();
  const gpt = html.slice(html.indexOf('<section class="cp-wiz" id="chatgpt"'));
  const steps = text(gpt.slice(0, gpt.indexOf("</section>")));
  assert.ok(steps.includes("Add the connector"));
  assert.doesNotMatch(steps, /\bbeta\b/i);
});
