/**
 * "STOP THESE EMAILS" (EM2, 2026-12-02): the link in a new account's welcome and its day-two nudge, and their
 * RFC 8058 one-click headers. The site's /privacy/ says you can unsubscribe from our emails any time.
 *
 *   GET  /unsubscribe?t=<token>   a small page with one button; changes NOTHING (mail scanners fetch links)
 *   POST /unsubscribe?t=<token>   stops them: the button, and a mail provider's one-click POST
 *                                 (`List-Unsubscribe=One-Click`, urlencoded or multipart: the body is not read)
 *
 * THE TOKEN is the whole authority: `u1.<person id, base64url>.<HMAC-SHA256, base64url>`, the MAC over
 * `unsub\0u1\0<person id>` under `keys.ts#unsubKey` of a cookie key (COOKIE_KEYS). Signed with the current key,
 * checked against every key in COOKIE_KEYS (a rotation keeps old links until the old key is dropped). No email
 * address in it, and no expiry: an email kept for a year still stops the emails. It can never sign anyone in: a
 * sign-in link is a random `cpl_` secret looked up by its hash (`Accounts#useLink`), never a MAC, and this route
 * reads no cookie and sets none. So the POST needs no CSRF token or Origin check: a forged POST needs the token,
 * and the token only ever does this one thing, to the one person it names. With no COOKIE_KEYS the key is
 * random per process and links die at a restart (`main.ts` sends no onboarding email then).
 *
 * What a stop does: `Accounts#unsubscribe` (the durable `people.mail_opt_out`, the nudge settled unsent, audited
 * `mail.unsubscribed` once). Sign-in and delete emails are transactional and carry no link.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import type { Accounts } from "./accounts.js";
import { unsubKey } from "./keys.js";
import type { Route } from "./server.js";
import { escapeHtml, page } from "./web.js";

export const UNSUBSCRIBE_PATH = "/unsubscribe";
const VERSION = "u1";

export class UnsubscribeTokens {
  private readonly keys: readonly Buffer[];

  /** `cookieKeys` newest first, as COOKIE_KEYS; none: one random key for this process. */
  constructor(cookieKeys?: readonly string[]) {
    this.keys = cookieKeys !== undefined && cookieKeys.length > 0 ? cookieKeys.map(unsubKey) : [randomBytes(32)];
  }

  private mac(key: Buffer, personId: string): Buffer {
    return createHmac("sha256", key).update(`unsub\0${VERSION}\0${personId}`, "utf8").digest();
  }

  make(personId: string): string {
    return `${VERSION}.${Buffer.from(personId, "utf8").toString("base64url")}.${this.mac(this.keys[0]!, personId).toString("base64url")}`;
  }

  /** The person a token names, or null for anything that isn't one of ours, untouched. */
  open(token: string | null): string | null {
    if (token === null || token.length > 512) return null;
    const m = /^u1\.([A-Za-z0-9_-]{1,200})\.([A-Za-z0-9_-]{43})$/.exec(token);
    if (m === null) return null;
    const personId = Buffer.from(m[1]!, "base64url").toString("utf8");
    // base64url decoding is lenient: only the canonical spelling of the id counts.
    if (personId.length === 0 || Buffer.from(personId, "utf8").toString("base64url") !== m[1]) return null;
    const got = Buffer.from(m[2]!, "base64url");
    // The same for the MAC: its last character carries 4 bits, and the decoder ignores the other 2.
    if (got.toString("base64url") !== m[2]) return null;
    let ok = false;
    for (const key of this.keys) {
      const want = this.mac(key, personId);
      if (got.length === want.length && timingSafeEqual(got, want)) ok = true;
    }
    return ok ? personId : null;
  }

  /** The link for this person, on the server's own origin. */
  url(publicOrigin: string, personId: string): string {
    return `${publicOrigin.replace(/\/+$/, "")}${UNSUBSCRIBE_PATH}?t=${this.make(personId)}`;
  }
}

/** RFC 2369 / RFC 8058: the headers a mail app's own "Unsubscribe" button uses, posting to the same link. */
export function unsubscribeHeaders(url: string): Record<string, string> {
  return { "List-Unsubscribe": `<${url}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" };
}

const NOT_A_LINK = `<h1>This link doesn't work</h1>
<p>It may have been cut short when it was copied. Open it again from the email, or just reply to the email and we'll stop them for you.</p>`;

export function unsubscribeRoute(opts: { accounts: Accounts; tokens: UnsubscribeTokens }): Route {
  return async (req, res, url) => {
    if (url.pathname !== UNSUBSCRIBE_PATH) return false;
    // Never a body read: a one-click POST may be multipart, and nothing in it matters.
    req.resume();
    const token = url.searchParams.get("t");
    const personId = opts.tokens.open(token);
    const headers = { "Referrer-Policy": "no-referrer" };
    if (req.method === "GET" || req.method === "HEAD") {
      if (personId === null) {
        page(res, 400, { title: "Stop these emails", body: NOT_A_LINK, headers });
        return true;
      }
      const already = opts.accounts.mailOptedOut(personId);
      page(res, 200, {
        title: "Stop these emails",
        headers,
        body: already
          ? `<h1>You're unsubscribed</h1>\n<p>We won't send you these emails again. Emails you ask for, like a sign-in link, still come.</p>`
          : `<h1>Stop these emails?</h1>
<p>You'll get no more emails about getting started with Counterparts. Emails you ask for, like a sign-in link, still come.</p>
<form method="post" action="${escapeHtml(`${UNSUBSCRIBE_PATH}?t=${token ?? ""}`)}"><button type="submit">Stop these emails</button></form>`,
      });
      return true;
    }
    if (req.method === "POST") {
      if (personId === null) {
        page(res, 400, { title: "Stop these emails", body: NOT_A_LINK, headers });
        return true;
      }
      opts.accounts.unsubscribe(personId);
      page(res, 200, { title: "Stop these emails", headers, body: `<h1>Done</h1>\n<p>We won't send you these emails again. Emails you ask for, like a sign-in link, still come.</p>` });
      return true;
    }
    res.writeHead(405, { Allow: "GET, HEAD, POST", "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
    res.end("method not allowed\n");
    return true;
  };
}
