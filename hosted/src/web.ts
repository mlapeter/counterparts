/**
 * THE SMALL WEB TOOLKIT THE PAGES SHARE (OL2 step 3): cookies, forms, CSRF,
 * HTML escaping, the page frame and its headers, client IPs, rate limits.
 * No framework, no dependency.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

import { ICON_LINKS } from "./favicon.js";
import { foxHtml } from "./fox.js";

export const MAX_FORM_BYTES = 8 * 1024;

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export function parseCookies(req: IncomingMessage): Map<string, string> {
  const out = new Map<string, string>();
  const raw = req.headers["cookie"];
  if (typeof raw !== "string") return out;
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i <= 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k.length > 0 && !out.has(k)) out.set(k, v);
  }
  return out;
}

export interface CookieNames {
  readonly browser: string;
  readonly session: string;
  readonly secure: boolean;
}

/** `__Host-` names (Secure, Path=/, no Domain) on https; plain names for local http. */
export function cookieNames(publicOrigin: string): CookieNames {
  const secure = publicOrigin.startsWith("https://");
  return secure ? { browser: "__Host-cp_browser", session: "__Host-cp_session", secure } : { browser: "cp_browser", session: "cp_session", secure };
}

export function cookie(name: string, value: string, opts: { secure: boolean; maxAgeS: number }): string {
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${String(opts.maxAgeS)}${opts.secure ? "; Secure" : ""}`;
}

/**
 * A whole body of at most `max` bytes: `too-big` past it, `gone` when the caller hung up before it was whole
 * (nothing to answer). For the hooks door and the sync door.
 */
export async function readWhole(req: IncomingMessage, max: number): Promise<Buffer | "too-big" | "gone"> {
  const chunks: Buffer[] = [];
  let size = 0;
  // Read to the end, keeping at most the cap: leaving the loop early destroys the request, and under bun
  // the answer then never arrives (an empty 200). The server's request timeout bounds a long body.
  let ended = false;
  const onEnd = (): void => {
    ended = true;
  };
  req.once("end", onEnd);
  const whole = (async (): Promise<boolean> => {
    try {
      for await (const chunk of req as AsyncIterable<Buffer>) {
        size += chunk.length;
        if (size <= max) chunks.push(chunk);
      }
      return true;
    } catch {
      // Node ends the loop with an error when the caller hangs up mid-body.
      return false;
    }
  })();
  // And a runtime that only closes the request without ending the loop (the review of 12-03 asked this of
  // bun): a close before the body's end settles it too, so the in-flight place can't leak.
  const socket = req.socket as IncomingMessage["socket"] | null | undefined;
  let gone: () => void = () => undefined;
  const closed = new Promise<boolean>((done) => {
    gone = (): void => {
      if (!ended) done(false);
    };
    req.once("close", gone);
    req.once("aborted", gone);
    socket?.once("close", gone);
  });
  const ok = await Promise.race([whole, closed]);
  req.off("end", onEnd);
  req.off("close", gone);
  req.off("aborted", gone);
  socket?.off("close", gone);
  if (!ok) return "gone";
  return size > max ? "too-big" : Buffer.concat(chunks);
}

/** Read an urlencoded form body, bounded. Null when too large or not a form. */
export async function readForm(req: IncomingMessage, max = MAX_FORM_BYTES): Promise<URLSearchParams | null> {
  const type = req.headers["content-type"];
  if (typeof type !== "string" || !/^application\/x-www-form-urlencoded\s*(;|$)/i.test(type)) {
    req.resume();
    return null;
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > max) return null;
    chunks.push(chunk);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
}

/**
 * CSRF: a token bound to this browser's cookie under a server key, and on a page
 * shown to someone signed in, to them too. So a page opened as Ann does nothing
 * once the same browser is signed in as Ben: her button would act on his account.
 *
 * THE KEY OUTLIVES A RESTART (H1, 2026-10-29): `app.ts` passes `keys.ts#csrfKey`
 * of the current cookie key (COOKIE_KEYS' first), so a deploy no longer expires
 * every open form, and it rotates when the cookie keys do. With no key
 * (COOKIE_KEYS unset) it is random per process, as before: forms expire on restart.
 */
export class Csrf {
  private readonly key: Buffer;
  constructor(key?: Buffer) {
    this.key = key ?? randomBytes(32);
  }
  /** `person`: whoever the page is shown to, or null where nobody is signed in (the sign-in pages). */
  token(browser: string, person: string | null = null): string {
    return createHmac("sha256", this.key).update(person === null ? `csrf:${browser}` : `csrf-of:${JSON.stringify([person, browser])}`).digest("base64url");
  }
  /** `person`: whoever is signed in as the answer arrives. */
  check(browser: string | undefined, presented: string | null, person: string | null = null): boolean {
    if (browser === undefined || presented === null) return false;
    const want = Buffer.from(this.token(browser, person));
    const got = Buffer.from(presented);
    return want.length === got.length && timingSafeEqual(want, got);
  }
}

/** A signed-in form that is refused: too old, from elsewhere, or a page of another person's (`Csrf`). */
export const FORM_REFUSED_WORDS = "This page has expired, or it was opened for a different account than the one signed in now. Nothing was changed.";

/** A POST from a page of ours: the Origin, when the browser sends one, is ours. */
export function sameOrigin(req: IncomingMessage, publicOrigin: string): boolean {
  const o = req.headers["origin"];
  return o === undefined || o === publicOrigin;
}

/**
 * A local path to return to after login: one of ours, never another host.
 * `//evil.example`, `/\evil`, schemes and anything outside the allowed prefixes
 * fall back to `/account`. The allow-list is checked on the path AFTER the URL
 * parser has resolved dot-segments and dropped tabs and newlines, because that
 * resolved path is what goes out in `Location`: `/oauth/..//evil.example`
 * resolves to `//evil.example`, another host (review of #644).
 */
export function safeNext(raw: unknown): string {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 512) return "/account";
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return "/account";
  let u: URL;
  try {
    u = new URL(raw, "https://x.invalid");
  } catch {
    return "/account";
  }
  if (u.origin !== "https://x.invalid") return "/account";
  const path = u.pathname;
  if (path.startsWith("//") || path.includes("\\")) return "/account";
  // `/dashboard/` (HD2): the page a signed-out visitor to the dashboard was sent from.
  // ACC2: of /oauth/, only an Allow page (`oauth.ts`'s route, its uid's characters), and bare: no query, no fragment.
  // The one way back into a connect is the pending sign-in's own page, which checks the library's interaction cookie;
  // never `/oauth/authorize?…`, whose query names a client and where its answer goes.
  if (/^\/oauth\/allow\/[A-Za-z0-9_-]{1,64}$/.test(path)) return path;
  if (!(path === "/account" || path === "/dashboard/")) return "/account";
  // EM1: the account page's own sections (`#setup`, `#chatgpt`, the emails' links; SU3's `#your-account`) survive a
  // sign-in; nothing else. Lowercase letters and hyphens, starting with a letter.
  const hash = path === "/account" && /^#[a-z][a-z-]{0,19}$/.test(u.hash) ? u.hash : "";
  return path + u.search + hash;
}

/**
 * THE ONE STYLESHEET (WARM1, 2026-12-02; before it gate S, 2026-11-06, and LP1's warm sign-in look): every
 * page in counterparts.ai's Paper look (counterparts-site app/_components/paper.css, site main 2f15f1c), inline
 * under the nonce. Light is the journal's Paper; dark, when the browser asks for it, is its lamplit espresso.
 * The tokens are the site's, by the names the pages' rules already used: --bg the page, --panel the card,
 * --ink, --ink-2 (the site's soft), --line (its rule), --accent (fills: white on it is 4.9:1), --link (its
 * accent-text, for small orange text: 5.5:1 light), --accent-ink (on-accent), --code, --tint. Paper has no
 * danger or field colour, so these two are ours: --danger holds 7:1 and more on the card in both schemes, and
 * --field, the input and secondary-button border, holds 3:1 against the card (WCAG 1.4.11). Type: the system
 * sans (the site's own stack; the CSP loads no font), headings 800 and tight; mono only for code. Shapes:
 * cards 22px, buttons pills, the primary solid accent and the rest outlined.
 * Buttons take their weight from the markup they already have: Allow, the sign-in buttons, keep and the
 * dashboard link are primary, the delete buttons are red, the rest are quiet (pinned against the real pages
 * in test/delete.test.ts). No url(), no @import: with `default-src 'none'` neither could load anyway. The fox
 * and its sky are drawn on a canvas (fox.ts): `.cp-fox` the plain fox at 2 px per art pixel, `.cp-scene` the
 * fox in its sky, as wide as the card.
 */
export const PAGE_STYLE = [
  ":root{color-scheme:light dark;--bg:#f7f5f0;--panel:#ffffff;--ink:#1d1b18;--ink-2:#625c53;--line:#e4dfd5;--field:#8c8579;--accent:#c4491b;--link:#b03f15;--accent-ink:#ffffff;--code:#efebe3;--tint:#f1ebe0;--danger:#a8261b;",
  "--sans:-apple-system,BlinkMacSystemFont,\"SF Pro Text\",\"Segoe UI\",Inter,system-ui,sans-serif;--mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}",
  "@media (prefers-color-scheme:dark){:root{--bg:#211813;--panel:#2c211b;--ink:#f2ede4;--ink-2:#b8aa9a;--line:#3b2e26;--field:#8f7f70;--accent:#ff7a3d;--link:#ff9a66;--accent-ink:#211813;--code:#1a120e;--tint:#281d17;--danger:#ff8f80}}",
  "*,*::before,*::after{box-sizing:border-box}",
  "html{background:var(--bg);-webkit-text-size-adjust:100%}",
  "body{margin:0;min-height:100vh;background:var(--bg);color:var(--ink);font:16px/1.55 var(--sans);-webkit-font-smoothing:antialiased;overflow-wrap:break-word}",
  ".cp-top{display:flex;align-items:center;padding:20px clamp(16px,4vw,40px) 4px}",
  ".cp-mark{font:800 18px/1 var(--sans);letter-spacing:-.02em;color:var(--ink);text-decoration:none}a.cp-mark:hover{color:var(--link);text-decoration:none}",
  // WALK3 (2026-12-03): a signed-in page's way to the other one, at the header's right (the dashboard's nav says the same).
  // WALK4 (1): the same pills as the dashboard's warm nav (utilities.css): outlined, the current one filled with ink.
  ".cp-nav{display:flex;gap:6px;margin-left:auto}.cp-nav a{display:inline-flex;align-items:center;min-height:38px;padding:0 16px;border:1px solid var(--line);border-radius:999px;font:600 14px/1 var(--sans);color:var(--ink);text-decoration:none}.cp-nav a:hover{border-color:var(--field);text-decoration:none}.cp-nav a[aria-current=page]{color:var(--panel);background:var(--ink);border-color:var(--ink)}",
  ".cp-main{width:min(34rem,100% - 32px);margin:clamp(12px,4vw,36px) auto 48px;padding:clamp(20px,5vw,32px);background:var(--panel);border:1px solid var(--line);border-radius:22px}",
  "h1,h2,h3{font-family:var(--sans);color:var(--ink);text-wrap:balance}",
  "h1{font-size:clamp(1.6rem,5.5vw,2rem);font-weight:800;line-height:1.15;letter-spacing:-.03em;margin:0 0 .85rem}",
  "h2{font-size:1.2rem;font-weight:800;line-height:1.25;letter-spacing:-.02em;margin:1.75rem 0 .6rem;padding-top:1.5rem;border-top:1px solid var(--line)}",
  "h3{font-size:1rem;font-weight:700;letter-spacing:-.01em;margin:1.25rem 0 .4rem}",
  "p{margin:0 0 1rem;text-wrap:pretty}",
  "strong{font-weight:700}",
  "a{color:var(--link);text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:3px}",
  "a:hover{text-decoration-thickness:2px}",
  ".muted{color:var(--ink-2);font-size:.92em}",
  "code{font:.85em var(--mono);background:var(--code);border-radius:6px;padding:.1em .4em;overflow-wrap:anywhere}",
  "ul{list-style:none;margin:0 0 1rem;padding:0}",
  "li{padding:.5rem 0}li+li{border-top:1px solid var(--line);padding-top:.75rem}li form{margin:.5rem 0 0}",
  "button+p{margin-top:.6rem}",
  "form{margin:0 0 1rem}form>br,label>br{display:none}",
  "label{display:block;margin:0 0 1rem;font:600 14px/1.4 var(--sans);color:var(--ink)}",
  "label .muted{font-weight:400;font-size:1em;color:var(--ink-2)}",
  "details{margin:0 0 1rem}summary{cursor:pointer;font:500 14px/1.4 var(--sans);color:var(--ink-2)}details label{margin:.6rem 0 0}",
  "input[type=email],input[type=text]{display:block;width:100%;min-height:46px;margin-top:.4rem;padding:0 16px;font:16px var(--sans);color:var(--ink);background:var(--bg);border:1px solid var(--field);border-radius:12px}",
  "input[type=email]:hover,input[type=text]:hover{border-color:var(--accent)}",
  "input[type=email]:focus,input[type=text]:focus{border-color:var(--accent);outline:3px solid var(--accent);outline-offset:1px}",
  "button{display:inline-flex;align-items:center;justify-content:center;min-height:46px;margin:.25rem .5rem .25rem 0;padding:0 22px;font:700 15px/1.2 var(--sans);color:var(--ink);background:transparent;border:1px solid var(--field);border-radius:999px;cursor:pointer;text-align:center}",
  "button:hover{border-color:var(--accent);color:var(--link)}",
  "button:active{transform:scale(.98)}",
  "button[value=allow],form[action=\"/login\"] button,form[action=\"/login/link\"] button,form[action=\"/login/code\"] button,form[action=\"/account/keep\"] button{background:var(--accent);border-color:var(--accent);color:var(--accent-ink)}",
  "button[value=allow]:hover,form[action=\"/login\"] button:hover,form[action=\"/login/link\"] button:hover,form[action=\"/login/code\"] button:hover,form[action=\"/account/keep\"] button:hover{color:var(--accent-ink);filter:brightness(1.08)}",
  // The sign-in pages' one button fills the card's width (LP1).
  "form[action=\"/login\"] button,form[action=\"/login/link\"] button,form[action=\"/login/code\"] button{width:100%;margin:.5rem 0 0}",
  // The code's box while connecting an AI (12-22): under a line, below the email's button, which stays the page's one primary.
  ".cp-code{margin-top:1.5rem;padding-top:1.25rem;border-top:1px solid var(--line)}.cp-code label{margin-bottom:.25rem}form[action=\"/login\"] .cp-code button{background:transparent;border-color:var(--field);color:var(--ink)}form[action=\"/login\"] .cp-code button:hover{border-color:var(--accent);color:var(--link);filter:none}",
  // WALK3 (1): check-your-email's "Send again" is quiet (the code's button is the page's one primary), "Wrong address?" beside it.
  "form.cp-again{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem 1rem}form.cp-again[action=\"/login\"] button{width:auto;margin:0;background:transparent;border-color:var(--field);color:var(--ink)}form.cp-again[action=\"/login\"] button:hover{border-color:var(--accent);color:var(--link);filter:none}",
  "form[action=\"/account/delete\"] button{color:var(--danger);border-color:var(--danger)}",
  "form[action=\"/account/delete\"] button:hover{color:var(--danger);background:color-mix(in srgb,var(--danger) 10%,transparent)}",
  // SU3: the account page's "Your account" fold reads as a section, its label in the headings' face and size.
  "#your-account{margin:1.75rem 0 1rem;padding-top:1.5rem;border-top:1px solid var(--line)}#your-account>summary{font:800 1.2rem/1.25 var(--sans);letter-spacing:-.02em;color:var(--ink)}",
  // WARM2 review of #916: the connected settings page's "Connect another AI" fold (the OAuth error's /account#setup lands in it).
  "#connect-another{margin:1.25rem 0}#connect-another>summary{font:700 1rem/1.4 var(--sans);color:var(--ink)}",
  // The account page's setup steps (11-25): a box of text to paste, its Copy button under it, a label for screen readers.
  ".cp-paste{margin:0 0 .25rem;padding:12px 14px;font:13px/1.5 var(--mono);color:var(--ink);background:var(--code);border:1px solid var(--line);border-radius:12px;white-space:pre-wrap;overflow-wrap:anywhere;user-select:all}",
  // The account page's head (11-25): who's signed in beside Sign out, and the dashboard as a primary button-styled link.
  ".cp-who{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:0 1rem;margin:0 0 1rem}.cp-who p,.cp-who form{margin:0}",
  // ACC2: the Allow page's "Use a different email", a form's button that reads as a link (it signs out, so it posts).
  "button[value=switch]{display:inline;min-height:0;margin:0;padding:0;border:0;border-radius:0;background:none;font:inherit;color:var(--link);text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:3px}button[value=switch]:hover{color:var(--link);text-decoration-thickness:2px}",
  "a.cp-button{display:inline-flex;align-items:center;justify-content:center;min-height:46px;padding:0 22px;font:700 15px/1.2 var(--sans);text-decoration:none;border:1px solid var(--accent);border-radius:999px;background:var(--accent);color:var(--accent-ink)}",
  "a.cp-button:hover{text-decoration:none;color:var(--accent-ink);filter:brightness(1.08)}",
  ".cp-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}",
  // The sign-up page's head (LP1; WARM2 dropped the eyebrow): the heading and one line, centred under the scene.
  ".cp-hero{text-align:center;margin:0 0 1.25rem}.cp-hero h1{margin:0 0 .4rem}.cp-hero p{margin:0}",
    ".cp-fox{display:block;width:152px;height:162px;margin:-4px auto 14px;image-rendering:pixelated;image-rendering:crisp-edges;cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent}",
  ".cp-scene{display:block;cursor:pointer;width:100%;height:auto;aspect-ratio:232/120;margin:0 0 1.25rem;border-radius:16px;background:var(--tint);image-rendering:pixelated;image-rendering:crisp-edges;touch-action:manipulation;-webkit-tap-highlight-color:transparent}",
  // WARM2 (2026-12-03, Mike: "most people can't or won't read much"): `hidden` always wins (buttons are inline-flex).
  "[hidden]{display:none!important}",
  // A "Why?" / "Details" fold: the reasons and edge cases, closed, small, under what they explain.
  ".cp-why{margin:.25rem 0 1rem}.cp-why>summary{display:inline-flex;align-items:center;gap:.35rem;font:600 13px/1.4 var(--sans);color:var(--ink-2);list-style:none}.cp-why>summary::-webkit-details-marker{display:none}",
  ".cp-why>summary::before{content:\"i\";flex:none;display:inline-flex;align-items:center;justify-content:center;width:1.15rem;height:1.15rem;border:1px solid var(--field);border-radius:999px;font:700 11px/1 var(--sans)}",
  ".cp-why[open]>summary{margin-bottom:.5rem}.cp-why p{font-size:.9em}",
  // TURN ON: claude.ai's message, the button and its quiet copy button in one row.
  ".cp-turn-on{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem .75rem}.cp-turn-on button{margin:0}",
  // A box to copy from with its Copy button on it (WARM2): the connector address, and the instructions as a short scroll.
  ".cp-box{position:relative;margin:0 0 1rem}.cp-box .cp-paste{padding-right:92px;margin:0}",
  ".cp-box .cp-copy{position:absolute;top:6px;right:6px;min-height:34px;margin:0;padding:0 14px;font-size:13px;background:var(--panel)}",
  // WALK3 (6): an address is one line, never broken mid-word ("…counterparts.a / i/mcp" on a phone); on a narrow
  // screen its Copy button moves under it so the whole address fits, and narrower still the line scrolls sideways.
  ".cp-addr{white-space:pre;overflow-wrap:normal;overflow-x:auto}",
  "@media (max-width:560px){.cp-box-addr .cp-paste{padding-right:14px}.cp-box-addr .cp-copy{position:static;margin:.5rem 0 0}}",
  ".cp-scroll{max-height:calc(6 * 1.5 * 13px + 26px);overflow:auto;user-select:text}",
  // The setup wizard (WARM2, 3a): with no script every step shows; with it, one at a time, a done step one line with a tick.
  ".cp-tabs{display:flex;flex-wrap:wrap;gap:.5rem;margin:0 0 1rem}.cp-tabs a{display:inline-flex;align-items:center;min-height:40px;padding:0 18px;border:1px solid var(--field);border-radius:999px;font:700 14px/1 var(--sans);color:var(--ink);text-decoration:none}",
  ".cp-tabs a[aria-current=page]{background:var(--ink);border-color:var(--ink);color:var(--panel)}",
  ".cp-beta{margin-left:.35em;font-size:.8em;font-weight:600;opacity:.75}",
  // ACC1: a connection that signed out says so in its row.
  ".cp-conns{padding-left:1.2rem}.cp-conns>li{margin:.6rem 0}.cp-dead{margin:.2rem 0 .4rem;color:var(--danger);font-weight:600}",
  ".cp-tabbed .cp-tabs~.cp-wiz>h2{display:none}",
  // DIR1's page after Allow: its one button stays in view at the bottom of the window while the steps scroll above it.
  ".cp-arrival-bar{position:sticky;bottom:0;margin:1rem 0 0;padding:.75rem 0;background:var(--panel);border-top:1px solid var(--line)}.cp-arrival-bar p{margin:0 0 .5rem;font-weight:700}",
  // So a link reached by Tab scrolls clear of the bar, not behind it.
  "html:has(.cp-arrival-bar){scroll-padding-bottom:9rem}",
  ".cp-steps{list-style:none;margin:0 0 1rem;padding:0}.cp-steps>li{padding:.6rem 0}",
  ".cp-step-h{display:flex;align-items:center;gap:.6rem;margin:0 0 .6rem;font-size:1.05rem}",
  ".cp-num{flex:none;display:inline-flex;align-items:center;justify-content:center;width:1.7rem;height:1.7rem;border-radius:999px;background:var(--tint);border:1px solid var(--line);font:800 13px/1 var(--sans)}",
  ".cp-next{display:none}.cp-js .cp-next{display:inline-flex}",
  ".cp-notyet{margin:0 0 .75rem;scroll-margin:1rem}.cp-notyet p{margin:0 0 .4rem}",
  ".cp-js .cp-step{display:none}.cp-js .cp-step.cp-on,.cp-js .cp-step.cp-done{display:block}",
  ".cp-optional{margin:.5rem 0 1rem;padding-top:.6rem;border-top:1px solid var(--line)}.cp-js .cp-optional{display:none}.cp-js.cp-reached .cp-optional{display:block}",
  ".cp-js .cp-done .cp-step-b{display:none}.cp-js .cp-done .cp-step-h{margin:0;color:var(--ink-2);cursor:pointer}",
  ".cp-js .cp-done .cp-num{background:var(--accent);border-color:var(--accent);color:var(--accent-ink);font-size:0}.cp-js .cp-done .cp-num::before{content:\"\\2713\";font-size:13px}",
  // The Allow passed with no connection seen (12-27): the same folded line, with its number, not the tick.
  ".cp-js .cp-unseen .cp-num{background:var(--tint);border-color:var(--line);color:inherit;font-size:13px}.cp-js .cp-unseen .cp-num::before{content:none}",
  // The OAuth error's code, small, under the human words.
  ".cp-err{font:12px/1.5 var(--mono);color:var(--ink-2);overflow-wrap:anywhere}",
  ":focus-visible{outline:3px solid var(--accent);outline-offset:3px}",
  "button:focus-visible{outline-offset:2px}",
  "@media (prefers-reduced-motion:reduce){button:active{transform:none}}",
].join("");

/**
 * The Copy buttons' few lines (11-25; shared by the account page and the OAuth error page since WARM2): the
 * clipboard is written in the click, from the box's own text; the button says so for two seconds, then its own word. Refused, a closed fold
 * holding the text opens, so there is something to select.
 */
export const COPY_SCRIPT = `document.querySelectorAll("button[data-copy]").forEach(function(b){var w=b.firstChild,o=w.nodeValue;b.addEventListener("click",function(){var t=document.getElementById(b.getAttribute("data-copy"));if(!t)return;var done=function(s){w.nodeValue=s;setTimeout(function(){w.nodeValue=o},2000)},no=function(){var d=t.closest&&t.closest("details");if(d)d.open=true;done("Select it and copy")};try{navigator.clipboard.writeText(t.textContent).then(function(){done("Copied")},no)}catch(e){no()}})})`;

/**
 * The pages' Content-Security-Policy: nothing loads; the one style and any script carry the nonce. `connectSelf`
 * (UP1, the account page's upload alone): its script may send a request to our own origin, nowhere else.
 */
export function pageCsp(nonce: string, connectSelf = false): string {
  return ["default-src 'none'", "img-src 'self'", `style-src 'nonce-${nonce}'`, `script-src 'nonce-${nonce}'`, ...(connectSelf ? ["connect-src 'self'"] : []), "form-action 'self'", "frame-ancestors 'none'", "base-uri 'none'"].join("; ");
}

/** The site's home: the "Counterparts" at the top of every page links there (WALK3, 2026-12-03). */
export const SITE_URL = "https://counterparts.ai";
/** Where a signed-in page sits in the app's two pages (WALK3): the header names both, this one marked. */
export type AppNav = "home" | "settings" | "setup";
function navHtml(at: AppNav | undefined): string {
  if (at === undefined) return "";
  const link = (href: string, words: string, here: boolean): string => `<a href="${href}"${here ? ' aria-current="page"' : ""}>${words}</a>`;
  // WALK4 (1): the account page is "Set up" while no AI is connected (the dashboard's nav says the same, shell/tabs.js).
  return `<nav class="cp-nav" aria-label="Your pages">${link("/dashboard/", "Home", at === "home")}${link("/account", at === "setup" ? "Set up" : "Settings", at === "settings" || at === "setup")}</nav>`;
}

/**
 * A page's HTML. `head` is markup the caller built and escaped, put in `<head>` (the OAuth hand-back's meta refresh).
 * `nav`: a signed-in page's place in the app (the header's Home · Settings); signed-out pages have none.
 */
export function pageHtml(opts: { title: string; body: string; nonce: string; head?: string; nav?: AppNav }): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(opts.title)} · Counterparts</title>\n${ICON_LINKS}${opts.head === undefined ? "" : `\n${opts.head}`}
<style nonce="${opts.nonce}">${PAGE_STYLE}</style>
</head><body>
<header class="cp-top"><a class="cp-mark" href="${SITE_URL}">Counterparts</a>${navHtml(opts.nav)}</header>
<main class="cp-main">
${opts.body}
</main>
</body></html>
`;
}

/** The page frame. `nonce` gates the one inline style and any inline script. */
export function page(res: ServerResponse, status: number, opts: { title: string; body: string; nonce?: string; headers?: Record<string, string | string[]>; head?: string; nav?: AppNav; connectSelf?: boolean }): void {
  const nonce = opts.nonce ?? randomBytes(16).toString("base64");
  res.writeHead(status, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    // same-origin, not no-referrer: under no-referrer a browser sends `Origin: null` on our own
    // form POSTs, and sameOrigin() refuses every one (the first deploy, 2026-10-29). Other sites
    // still get no referrer.
    "Referrer-Policy": "same-origin",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy": pageCsp(nonce, opts.connectSelf === true),
    ...(opts.headers ?? {}),
  });
  res.end(pageHtml({ title: opts.title, body: opts.body, nonce, ...(opts.head === undefined ? {} : { head: opts.head }), ...(opts.nav === undefined ? {} : { nav: opts.nav }) }));
}

/**
 * A PERSON'S 404 (WALK3, 3): a browser asking for a page (GET or HEAD, `Accept` naming text/html, as a browser's
 * navigation does) gets the app's look and one way on. Everything else keeps the plain-text line (server.ts's
 * `DOOR_WORDS.notFound`): the MCP door and anything under `/.well-known/` always, and any client that didn't ask for
 * HTML (an Accept of "anything" alone isn't asking).
 */
export function wantsPage(req: IncomingMessage, pathname: string): boolean {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  if (pathname === "/mcp" || pathname.startsWith("/mcp/") || pathname.startsWith("/.well-known/")) return false;
  const accept = req.headers["accept"];
  return typeof accept === "string" && /(^|,)\s*text\/html\s*(;|,|$)/i.test(accept);
}

/** The warm 404 page: nothing of the address it was asked for, and one button to `/`, which goes where a sign-in lands. */
export function notFoundPage(res: ServerResponse): void {
  const nonce = randomBytes(16).toString("base64");
  page(res, 404, {
    title: "Page not found",
    nonce,
    body: `${foxHtml(nonce)}
<h1>We can&rsquo;t find that page</h1>
<p>The address may have a typo, or the page has moved.</p>
<p><a class="cp-button" href="/">Take me home</a></p>`,
  });
}

/** A route that answers the 404 for people (`wantsPage`), last in the list; anything else falls through to the plain line. */
export function notFoundRoute(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
  if (!wantsPage(req, url.pathname)) return Promise.resolve(false);
  req.resume();
  notFoundPage(res);
  return Promise.resolve(true);
}

export function redirect(res: ServerResponse, location: string, headers: Record<string, string | string[]> = {}): void {
  res.writeHead(303, { Location: location, "Cache-Control": "no-store", ...headers });
  res.end();
}

/**
 * The client's address. Behind `hops` proxies we trust, the X-Forwarded-For
 * entry `hops` from the end: each trusted proxy appends the address it saw, so
 * the entry the outermost one appended is the client. Anything before it is
 * whatever the client sent, and trusting it let anyone name a fresh "address"
 * per request and walk past every per-IP limit (review of #644). Railway's
 * first deploy (2026-10-29) showed two entries for a direct request: the
 * client, then an edge hop (TRUST_PROXY=2). Too few entries for the hops means
 * the header didn't come through the proxies we expect: the socket address,
 * not a guess. With hops 0 the header is never read.
 */
export function clientIp(req: IncomingMessage, hops: number): string {
  if (hops >= 1) {
    const xff = req.headers["x-forwarded-for"];
    const joined = Array.isArray(xff) ? xff.join(",") : xff;
    const parts = joined?.split(",") ?? [];
    const pick = parts.length >= hops ? parts[parts.length - hops]?.trim() : undefined;
    if (pick !== undefined && pick.length > 0 && pick.length < 64) return pick;
  }
  return req.socket.remoteAddress ?? "unknown";
}

/** A fixed-window-ish rate limit in memory: at most `max` hits per `windowMs` per key. One instance only. */
export class RateLimit {
  private readonly hits = new Map<string, number[]>();
  private readonly max: number;
  private readonly windowMs: number;
  private readonly now: () => number;
  constructor(max: number, windowMs: number, now: () => number = () => Date.now()) {
    this.max = max;
    this.windowMs = windowMs;
    this.now = now;
  }
  take(key: string): boolean {
    const t = this.now();
    const list = (this.hits.get(key) ?? []).filter((h) => h > t - this.windowMs);
    if (list.length >= this.max) {
      this.hits.set(key, list);
      return false;
    }
    list.push(t);
    this.hits.set(key, list);
    if (this.hits.size > 50_000) this.sweep(t);
    return true;
  }
  private sweep(t: number): void {
    for (const [k, v] of this.hits) if (!v.some((h) => h > t - this.windowMs)) this.hits.delete(k);
  }
}

/** Controls, direction marks, line and paragraph breaks, and the mark that shows nothing. */
export const NOT_IN_A_NAME = /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g;
/** A computer's name as a page may show it: no controls, no direction marks, 60 characters at most. */
export function computerLabel(raw: unknown): string | null {
  const t = typeof raw === "string" ? [...raw.replace(NOT_IN_A_NAME, "").trim()].slice(0, 60).join("") : "";
  return t === "" ? null : t;
}
