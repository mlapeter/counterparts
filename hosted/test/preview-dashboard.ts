/**
 * Screenshots of the hosted dashboard's home, for a look before a deploy (WARM3, 2026-12-03). Not a test: run it
 * by hand.
 *
 *   bun hosted/test/preview-dashboard.ts <out-dir>
 *
 * The dashboard can't be saved as a file (it fetches its views), so this stands up the real app on a temp data
 * root (removed at the end), makes three people through the real doors (sign-up by emailed link, claude.ai's
 * connect over OAuth, memories written through the tenant's own queue), and drives playwright's chromium over
 * each one's dashboard: light and dark, desktop and phone width.
 *
 *   ann   signed up, nothing connected;
 *   ben   claude.ai connected, never chatted (no store yet);
 *   cat   claude.ai connected, a few memories (and the starter notes a store is born with).
 *
 * For cat, the Memories and Self tabs too (they are a click from Home and wear the same look). Hermetic: an
 * in-memory mailer, a fake spawner, no network but the local socket.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { chromium } from "playwright";

import { tempRoot } from "./helpers.js";
import { Browser, connect, rig, signInByLink } from "./oauth-rig.js";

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

const tmp = tempRoot("preview-dashboard");
const r = await rig(tmp.root);
r.cimd.set(CLAUDE_AI_ID, CLAUDE_AI_DOC);

async function person(email: string, how: "none" | "connected" | "memories"): Promise<Browser> {
  const b = new Browser(r.origin);
  await signInByLink(r, b, email, "", "/account");
  if (how === "none") return b;
  await connect(r, { browser: b, clientId: CLAUDE_AI_ID, signIn: async () => { throw new Error("already signed in"); } });
  if (how === "memories") {
    const personId = r.app.accounts.sessionPerson(b.jar.get("cp_session|/")?.v ?? null)!;
    const storeId = r.app.accounts.person(personId)!.storeId!;
    await r.app.tenants.withTenant(storeId, { timeZone: "America/Denver" }, (t, server) =>
      t.serial(async () => {
        const store = server.counterpart.store;
        const day = store.livedDay();
        for (const [i, body] of MEMORIES.entries()) {
          const id = store.put({ type: "memory", kind: "fact", body, salience: { relevance: 0.6, emotional: 0.4, predictive: 0.6 }, physics: { birthDay: day, lastUsedDay: day } });
          // A few carry feelings, so the home's "How it feels" appears (WARM3: a panel shows once it has something).
          if (i < 3) store.addFeelings(id, [{ whose: "owner", emotion: ["happy", "warm", "uneasy"][i]! }, { whose: "self", emotion: "curious" }]);
          await new Promise((res) => setTimeout(res, 5));
        }
      }),
    );
  }
  return b;
}

const people: Record<string, Browser> = {
  "1-not-connected": await person("ann@example.com", "none"),
  "2-connected-empty": await person("ben@example.com", "connected"),
  "3-connected-memories": await person("cat@example.com", "memories"),
};

const SIZES = { desktop: { width: 1280, height: 900 }, phone: { width: 390, height: 844 } } as const;
const shots: string[] = [];
const browser = await chromium.launch();
try {
  for (const [name, b] of Object.entries(people)) {
    const tabs = name.startsWith("3-") ? ["home", "memories", "self"] : ["home"];
    for (const scheme of ["light", "dark"] as const) {
      for (const [size, viewport] of Object.entries(SIZES)) {
        for (const tab of tabs) {
          if (tab !== "home" && size === "phone") continue;
          const ctx = await browser.newContext({ viewport, colorScheme: scheme, deviceScaleFactor: size === "phone" ? 2 : 1 });
          await ctx.addCookies([...b.jar].map(([k, c]) => ({ name: k.split("|")[0]!, value: c.v, url: r.origin + c.path })));
          const page = await ctx.newPage();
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
          // WARM3: a memory's card, opened from the home's list, and the nav's More, opened.
          if (tab === "home" && (await page.locator(".ws-memory").count()) > 0) {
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
} finally {
  await browser.close();
  await r.close();
  tmp.remove();
}

writeFileSync(
  join(dir, "index.html"),
  `<!doctype html><meta charset="utf-8"><title>Dashboard home preview</title><style>body{font:15px/1.5 system-ui,sans-serif;margin:2rem;background:#888}figure{display:inline-block;vertical-align:top;margin:0 16px 24px 0}img{max-width:640px;border:1px solid #444}figcaption{font-weight:600}</style><h1>Dashboard home preview</h1>${shots
    .map((s) => `<figure><figcaption>${s}</figcaption><a href="${s}"><img src="${s}" loading="lazy"></a></figure>`)
    .join("")}`,
);
console.log(`wrote ${String(shots.length)} screenshots to ${dir}`);
