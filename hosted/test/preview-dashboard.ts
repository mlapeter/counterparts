/**
 * Screenshots of the hosted dashboard's home, for a look before a deploy (WARM3, 2026-12-03; WARM3b the same day).
 * Not a test: run it by hand.
 *
 *   bun hosted/test/preview-dashboard.ts <out-dir>
 *
 * The dashboard can't be saved as a file (it fetches its views), so this stands up the real app on a temp data
 * root (removed at the end), makes four people through the real doors (sign-up by emailed link, a connect over
 * OAuth, memories written through the tenant's own queue and one update through `/mcp`'s remember), and drives
 * playwright's chromium over each one's dashboard: light and dark, phone (390) and desktop (1440) width.
 *
 *   ann   signed up, nothing connected;
 *   ben   claude.ai connected, never chatted (no store yet); then his first chat happens with the page open;
 *   cat   claude.ai connected, a few memories (and the starter notes a store is born with), one of them updated
 *         by a newer one (the old stays live, faded: the home lists the thread once);
 *   dan   connected by a client we don't know ("Your AI": no button, so no hint either).
 *
 * For cat, the Memories and Self tabs too (they are a click from Home and wear the same look), a memory's card,
 * and More opened. Hermetic: an in-memory mailer, a fake spawner, no network but the local socket.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { chromium } from "playwright";

import { tempRoot, tool } from "./helpers.js";
import { Browser, bearer, connect, rig, signInByLink } from "./oauth-rig.js";

const out = process.argv[2];
if (out === undefined) {
  console.error("usage: bun hosted/test/preview-dashboard.ts <out-dir>");
  process.exit(2);
}
const dir = resolve(out);
mkdirSync(dir, { recursive: true });

const CLAUDE_AI_ID = "https://claude.ai/oauth/mcp-oauth-client-metadata";
const CLAUDE_AI_DOC = { client_id: CLAUDE_AI_ID, client_name: "Claude", redirect_uris: ["https://claude.ai/api/mcp/auth_callback"], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] };

const MEMORIES = [
  "Sam is planning a camping trip to the Bob Marshall in June, with her brother.",
  "Anna's 40th birthday is on the 14th; Sam wants to get her a pottery class.",
  "Sam works nights at the hospital three days a week and sleeps until noon after.",
  "Sam is learning to make sourdough; the second loaf came out flat.",
  "Sam's dog Juniper is afraid of the vacuum cleaner.",
];
const UPDATE = "Sam's dog Juniper is not afraid of the vacuum cleaner any more; she sleeps through it now.";

const tmp = tempRoot("preview-dashboard");
const r = await rig(tmp.root);
r.cimd.set(CLAUDE_AI_ID, CLAUDE_AI_DOC);

function storeOf(b: Browser): string {
  const personId = r.app.accounts.sessionPerson(b.jar.get("cp_session|/")?.v ?? null)!;
  return r.app.accounts.person(personId)!.storeId!;
}

/** Memories written as a chat would (the tenant's own queue), a few ms apart so "newest" has an order. */
async function write(b: Browser, bodies: readonly string[], felt = 0): Promise<string[]> {
  const ids: string[] = [];
  await r.app.tenants.withTenant(storeOf(b), { timeZone: "America/Denver" }, (t, server) =>
    t.serial(async () => {
      const store = server.counterpart.store;
      const day = store.livedDay();
      for (const [i, body] of bodies.entries()) {
        const id = store.put({ type: "memory", kind: "fact", body, salience: { relevance: 0.6, emotional: 0.4, predictive: 0.6 }, physics: { birthDay: day, lastUsedDay: day } });
        // A few carry feelings, so the home's "How it feels" appears (WARM3: a panel shows once it has something).
        if (i < felt) store.addFeelings(id, [{ whose: "owner", emotion: ["happy", "warm", "uneasy"][i]! }, { whose: "self", emotion: "curious" }]);
        ids.push(id);
        await new Promise((res) => setTimeout(res, 5));
      }
    }),
  );
  return ids;
}

async function person(email: string, how: "none" | "connected" | "memories" | "other"): Promise<Browser> {
  const b = new Browser(r.origin);
  await signInByLink(r, b, email, "", "/account");
  if (how === "none") return b;
  // An unknown client registers itself (DCR): its kind is nobody we know, "Your AI".
  const c = await connect(r, { browser: b, ...(how === "other" ? {} : { clientId: CLAUDE_AI_ID }), signIn: async () => { throw new Error("already signed in"); } });
  if (how === "other") await write(b, MEMORIES.slice(0, 3));
  if (how === "memories") {
    const ids = await write(b, MEMORIES, 3);
    // One memory updated by a newer one, through the real remember door: the old stays live (changed, faded).
    const url = `${r.origin}/mcp`;
    const session = String((await tool(url, "wake", {}, bearer(c.access)))["session"]);
    const res = await tool(url, "remember", { session, text: UPDATE, updates: ids[ids.length - 1] }, bearer(c.access));
    if (res["stored"] !== true) throw new Error(`the update didn't land: ${JSON.stringify(res)}`);
  }
  return b;
}

const people: Record<string, Browser> = {
  "1-not-connected": await person("ann@example.com", "none"),
  "2-connected-empty": await person("ben@example.com", "connected"),
  "3-connected-memories": await person("cat@example.com", "memories"),
  "4-unknown-ai": await person("dan@example.com", "other"),
};

const SIZES = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } } as const;
const shots: string[] = [];
const notes: string[] = [];
const browser = await chromium.launch();

async function pageFor(b: Browser, viewport: { width: number; height: number }, scheme: "light" | "dark", phone: boolean) {
  const ctx = await browser.newContext({ viewport, colorScheme: scheme, deviceScaleFactor: phone ? 2 : 1 });
  await ctx.addCookies([...b.jar].map(([k, c]) => ({ name: k.split("|")[0]!, value: c.v, url: r.origin + c.path })));
  return { ctx, page: await ctx.newPage() };
}

try {
  for (const [name, b] of Object.entries(people)) {
    const tabs = name.startsWith("3-") ? ["home", "memories", "self"] : ["home"];
    for (const scheme of ["light", "dark"] as const) {
      for (const [size, viewport] of Object.entries(SIZES)) {
        for (const tab of tabs) {
          if (tab !== "home" && size === "phone") continue;
          const { ctx, page } = await pageFor(b, viewport, scheme, size === "phone");
          // WALK3: what the console would show a person (a failed call is logged in red): said here, per page.
          page.on("console", (m) => {
            if (m.type() === "error") console.log(`  console error (${name} ${tab}): ${m.text()}`);
          });
          page.on("response", (res) => {
            if (res.status() >= 400) console.log(`  ${String(res.status())} (${name} ${tab}): ${new URL(res.url()).pathname}`);
          });
          await page.goto(`${r.origin}/dashboard/${tab === "home" ? "" : `#${tab}`}`);
          await page.waitForFunction(() => document.documentElement.dataset["loaded"] === "1", null, { timeout: 15000 });
          await page.waitForTimeout(400);
          const file = `${name}-${tab}-${scheme}-${size}.png`;
          await page.screenshot({ path: join(dir, file), fullPage: true });
          shots.push(file);
          if (tab === "home" && scheme === "light" && size === "desktop") {
            const nav = await page.evaluate(() =>
              [...document.querySelectorAll("#nav > a, #nav > details > summary, #nav-more .nav-more-list a")]
                // Shown: on the strip, or in More's (closed) list while More itself is shown.
                .filter((el) => ((el.closest("details") ?? el) as HTMLElement).offsetParent !== null)
                .map((el) => (el.closest(".nav-more-list") ? `More/${el.textContent ?? ""}` : el.textContent ?? "")),
            );
            const hint = await page.locator("#ws-hint").evaluate((el) => ((el as HTMLElement).hidden ? null : el.textContent));
            const button = await page.locator("#ws-go").evaluate((el) => ((el as HTMLElement).hidden ? null : el.textContent));
            notes.push(`${name}: nav = ${JSON.stringify(nav)}; button = ${JSON.stringify(button)}; hint = ${JSON.stringify(hint)}`);
          }
          // WARM3: a memory's card, opened from the home's list, and the nav's More, opened.
          if (tab === "home" && (await page.locator(".ws-memory").count()) > 0 && name.startsWith("3-")) {
            if (scheme === "light" && size === "desktop") notes.push(`${name}: newest listed = ${JSON.stringify(await page.locator(".ws-memory").allTextContents())}`);
            await page.locator(".ws-memory").first().click();
            await page.waitForTimeout(500);
            const card = `${name}-home-card-${scheme}-${size}.png`;
            await page.screenshot({ path: join(dir, card) });
            shots.push(card);
            await page.keyboard.press("Escape");
            await page.waitForTimeout(200);
          }
          if (tab === "home" && (await page.locator("#nav-more summary").count()) > 0 && name.startsWith("3-")) {
            await page.locator("#nav-more summary").click();
            await page.waitForTimeout(150);
            const more = `${name}-home-more-open-${scheme}-${size}.png`;
            await page.screenshot({ path: join(dir, more) });
            shots.push(more);
          }
          await ctx.close();
        }
      }
    }
  }

  // WARM3b: ben's first chat happens while his "first chat" page is open; the page re-checks when it gets focus
  // again (and on a slow timer) and moves to the home once the memory exists.
  {
    const b = people["2-connected-empty"]!;
    const { ctx, page } = await pageFor(b, SIZES.phone, "light", true);
    await page.goto(`${r.origin}/dashboard/`);
    await page.waitForFunction(() => document.documentElement.dataset["loaded"] === "1", null, { timeout: 15000 });
    await write(b, ["Ben's first chat: he is training for a half marathon in April."]);
    // Away and back, as a person switching from their chat to this tab would.
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    let moved = false;
    try {
      await page.waitForFunction(() => /remembers 1 thing/.test(document.getElementById("ws-head")?.textContent ?? ""), null, { timeout: 8000 });
      moved = true;
    } catch {
      moved = false;
    }
    notes.push(`2-connected-empty: after the first chat, the open page ${moved ? "moved to the home" : "stayed on the first-chat page"}`);
    const file = "2-connected-empty-after-first-chat-light-phone.png";
    await page.screenshot({ path: join(dir, file), fullPage: true });
    shots.push(file);
    await ctx.close();
  }

  // WARM3b: one pulse on a store that hasn't moved re-reads nothing heavy (the home's overview is asked once, at
  // load); and a page hosted doesn't show yet, reached from More, at phone width.
  {
    const b = people["3-connected-memories"]!;
    const { ctx, page } = await pageFor(b, SIZES.phone, "light", true);
    let overviews = 0;
    page.on("request", (q) => {
      if (q.url().includes("/api/overview")) overviews += 1;
    });
    await page.goto(`${r.origin}/dashboard/`);
    await page.waitForFunction(() => document.documentElement.dataset["loaded"] === "1", null, { timeout: 15000 });
    await page.waitForTimeout(300);
    const atLoad = overviews;
    // The pulse runs when the tab comes back into view, as it does each 60 s.
    await page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
    await page.waitForTimeout(1500);
    notes.push(`3-connected-memories: /api/overview asked ${String(atLoad)} time(s) at load, ${String(overviews - atLoad)} more after one pulse on an unmoved store`);
    await page.goto(`${r.origin}/dashboard/#flow`);
    await page.reload();
    await page.waitForFunction(() => document.documentElement.dataset["loaded"] === "1", null, { timeout: 15000 });
    await page.waitForTimeout(300);
    const file = "3-connected-memories-flow-stub-light-phone.png";
    await page.screenshot({ path: join(dir, file), fullPage: true });
    shots.push(file);
    await ctx.close();
  }
} finally {
  await browser.close();
  await r.close();
  tmp.remove();
}

writeFileSync(
  join(dir, "index.html"),
  `<!doctype html><meta charset="utf-8"><title>Dashboard home preview</title><style>body{font:15px/1.5 system-ui,sans-serif;margin:2rem;background:#888}figure{display:inline-block;vertical-align:top;margin:0 16px 24px 0}img{max-width:640px;border:1px solid #444}figcaption{font-weight:600}</style><h1>Dashboard home preview</h1><ul>${notes
    .map((n) => `<li>${n.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</li>`)
    .join("")}</ul>${shots
    .map((s) => `<figure><figcaption>${s}</figcaption><a href="${s}"><img src="${s}" loading="lazy"></a></figure>`)
    .join("")}`,
);
for (const n of notes) console.log(n);
console.log(`wrote ${String(shots.length)} screenshots to ${dir}`);
