/**
 * "STOP THESE EMAILS" (EM2, 2026-12-02): the link in a new account's welcome and its day-two nudge, and their
 * RFC 8058 one-click headers. The site's /privacy/ says you can unsubscribe from our emails any time.
 *
 *   GET  /unsubscribe?t=<token>   a small page with one button; changes NOTHING (mail scanners fetch links)
 *   POST /unsubscribe?t=<token>   stops them: the button, and a mail provider's one-click POST
 *                                 (`List-Unsubscribe=One-Click`, urlencoded or multipart: the body is not read)
 *
 * THE TOKEN is the whole authority: `u2.<base64url(nonce ‖ ciphertext ‖ tag)>`, AES-256-GCM over
 * `<person id>\0<address>` with the AAD `counterparts unsub v2`, under `keys.ts#unsubKey` of a cookie key
 * (COOKIE_KEYS). Sealed, not just signed: it carries the address it was sent to, so an old link still stops that
 * ADDRESS after the account is deleted (the review of #912), yet the URL shows no address, nor a hash anyone could
 * check a guess against. Sealed with the current key, opened with any key in COOKIE_KEYS (a rotation keeps old
 * links until the old key is dropped). No expiry. It can never sign anyone in: a sign-in link is a random `cpl_`
 * secret looked up by its hash (`Accounts#useLink`), and this route reads no cookie and sets none. So the POST
 * needs no CSRF token or Origin check: a forged POST needs the token, and the token only ever does this one thing,
 * for the one address it holds. `createApp` refuses onboarding mail without COOKIE_KEYS (a per-process key would
 * end every link at a restart).
 *
 * What a stop does: `Accounts#unsubscribe` (the address's hash in `mail_opt_outs`, which outlives a delete; the
 * nudge settled unsent; audited `mail.unsubscribed` once). Sign-in and delete emails are transactional: no link.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

import type { Accounts } from "./accounts.js";
import { unsubKey } from "./keys.js";
import type { Route } from "./server.js";
import { escapeHtml, page } from "./web.js";

export const UNSUBSCRIBE_PATH = "/unsubscribe";
/** The AAD: binds a sealed token to this purpose and version. */
export const UNSUB_AAD = "counterparts unsub v2";

/** What a token holds. */
export interface Unsubscriber {
  readonly personId: string;
  readonly email: string;
}

export class UnsubscribeTokens {
  private readonly keys: readonly Buffer[];

  /** `cookieKeys` newest first, as COOKIE_KEYS; none: one random key for this process (`createApp` sends no link then). */
  constructor(cookieKeys?: readonly string[]) {
    this.keys = cookieKeys !== undefined && cookieKeys.length > 0 ? cookieKeys.map(unsubKey) : [randomBytes(32)];
  }

  make(personId: string, email: string): string {
    const nonce = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", this.keys[0]!, nonce);
    c.setAAD(Buffer.from(UNSUB_AAD, "utf8"));
    const ct = Buffer.concat([c.update(`${personId}\0${email}`, "utf8"), c.final()]);
    return `u2.${Buffer.concat([nonce, ct, c.getAuthTag()]).toString("base64url")}`;
  }

  /** The person and address a token holds, or null for anything that isn't one of ours, untouched. */
  open(token: string | null): Unsubscriber | null {
    if (token === null || token.length > 1024) return null;
    const m = /^u2\.([A-Za-z0-9_-]{40,1000})$/.exec(token);
    if (m === null) return null;
    const raw = Buffer.from(m[1]!, "base64url");
    // base64url decoding is lenient (a last character's spare bits are ignored): only the canonical spelling counts.
    if (raw.toString("base64url") !== m[1] || raw.length < 12 + 16 + 3) return null;
    const nonce = raw.subarray(0, 12);
    const tag = raw.subarray(raw.length - 16);
    const ct = raw.subarray(12, raw.length - 16);
    for (const key of this.keys) {
      let plain: string;
      try {
        const d = createDecipheriv("aes-256-gcm", key, nonce);
        d.setAAD(Buffer.from(UNSUB_AAD, "utf8"));
        d.setAuthTag(tag);
        plain = Buffer.concat([d.update(ct), d.final()]).toString("utf8");
      } catch {
        continue; // not this key
      }
      const at = plain.indexOf("\0");
      if (at <= 0 || at === plain.length - 1) return null;
      return { personId: plain.slice(0, at), email: plain.slice(at + 1) };
    }
    return null;
  }

  /** The link for this person at this address, on the server's own origin. */
  url(publicOrigin: string, personId: string, email: string): string {
    return `${publicOrigin.replace(/\/+$/, "")}${UNSUBSCRIBE_PATH}?t=${this.make(personId, email)}`;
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
    const who = opts.tokens.open(token);
    const headers = { "Referrer-Policy": "no-referrer" };
    if (req.method === "GET" || req.method === "HEAD") {
      if (who === null) {
        page(res, 400, { title: "Stop these emails", body: NOT_A_LINK, headers });
        return true;
      }
      const already = opts.accounts.emailOptedOut(who.email);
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
      if (who === null) {
        page(res, 400, { title: "Stop these emails", body: NOT_A_LINK, headers });
        return true;
      }
      opts.accounts.unsubscribe(who.email, who.personId);
      page(res, 200, { title: "Stop these emails", headers, body: `<h1>Done</h1>\n<p>We won't send you these emails again. Emails you ask for, like a sign-in link, still come.</p>` });
      return true;
    }
    res.writeHead(405, { Allow: "GET, HEAD, POST", "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
    res.end("method not allowed\n");
    return true;
  };
}
