/**
 * THE HOSTED SERVER'S EMAILS AS HTML (OB1, 2026-12-01; WARM1, 2026-12-02): in counterparts.ai's Paper look
 * (counterparts-site app/_components/paper.css): the cream page, a white card with a soft rule, the ink and
 * the fox orange, headings heavy and tight. Table layout, inline CSS, no images, no web fonts fetched, light
 * scheme. Two shapes:
 *   - the sign-in email: the dusk strip on top (the site's bg_dusk.png sky as solid colour bands, below), an
 *     eyebrow and a heading, one orange pill button;
 *   - a note (the welcome and the nudge, WARM1): words only, like a letter; links as their own addresses.
 * Every email keeps its plain text beside this. Pure: it builds a string and sends nothing (egress stays in
 * `egress.ts`). Everything put into HTML goes through `escapeHtml`.
 */
import { escapeHtml as esc } from "./web.js";

/** Paper's light tokens (the site's --p-*), as email clients need them: literal colours. */
const C = {
  page: "#f7f5f0",
  card: "#ffffff",
  rule: "#e4dfd5",
  ink: "#1d1b18",
  soft: "#625c53",
  accent: "#c4491b",
  onAccent: "#ffffff",
  link: "#b03f15",
  code: "#efebe3",
};
const SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, 'Helvetica Neue', Helvetica, Arial, sans-serif";
const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Courier New', monospace";

/**
 * THE DUSK STRIP (WARM1; the mockup's "dusk header strip"): the site's sky at dusk (public/sky/bg_dusk.png, site
 * main 2f15f1c), read row by row and kept as its bands of colour, top to bottom, with each band's height in px.
 * Solid cells with a bgcolor, so it shows in every client, needs no image fetch and has nothing to track. The
 * fox isn't in it: a pixel fox would need an image, and the sign-in email stays light (it should keep landing in
 * Primary). On the sign-in email only (distribution, 12-02).
 */
export const DUSK_BANDS: readonly (readonly [string, number])[] = [
  ["#5f5490", 8],
  ["#a8668f", 10],
  ["#e88f7a", 9],
  ["#f8c68a", 4],
  ["#8a6f86", 3],
  ["#2c4337", 3],
  ["#5c7a52", 7],
];

/** A link, both parts escaped. */
export function a(href: string, text: string, style = `color:${C.link}; text-decoration:underline;`): string {
  return `<a href="${esc(href)}" target="_blank" style="${style}">${esc(text)}</a>`;
}

/** Something to read and type exactly, such as a code: as written, on its own line. */
export function exact(text: string): string {
  return `<div style="font-family:${MONO}; font-size:17px; line-height:24px; font-weight:bold; word-break:break-all; color:${C.ink}; background-color:${C.code}; border-radius:10px; padding:10px 14px;">${esc(text)}</div>`;
}

/** A long link to copy when the button doesn't work: small, and broken anywhere so it never widens the card. */
export function rawLink(href: string): string {
  return a(href, href, `color:${C.link}; text-decoration:underline; word-break:break-all;`);
}

export interface Layout {
  /** Plain text, shown by mail apps beside the subject. */
  readonly preheader: string;
  /** Plain text: the small line over the heading, and the HTML's <title>. */
  readonly label: string;
  /** Plain text, the heading. Left out of a note, which is words only. */
  readonly title?: string;
  /** The dusk strip on top of the card (the sign-in email). */
  readonly strip?: boolean;
  /** HTML paragraphs, already escaped. */
  readonly body: readonly string[];
  readonly button?: { readonly text: string; readonly href: string };
  /** HTML, a smaller line under the button. */
  readonly aside?: string;
  /** HTML paragraphs after the button, already escaped. */
  readonly after?: readonly string[];
  /** HTML lines in small grey under the card. */
  readonly footer: readonly string[];
}

function stripHtml(): string {
  const last = DUSK_BANDS.length - 1;
  const rows = DUSK_BANDS.map(([colour, h], i) => {
    const corners = i === 0 ? " border-radius:14px 14px 0 0;" : i === last ? " border-radius:0 0 14px 14px;" : "";
    return `<tr><td height="${String(h)}" bgcolor="${colour}" style="height:${String(h)}px; line-height:${String(h)}px; font-size:0; mso-line-height-rule:exactly; background-color:${colour};${corners}">&nbsp;</td></tr>`;
  }).join("\n");
  return `<tr><td style="padding:0 0 22px 0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;">
${rows}
</table></td></tr>`;
}

export function layout(l: Layout): string {
  const para = (html: string, first: boolean): string =>
    `<tr><td bgcolor="${C.card}" style="background-color:${C.card}; padding:${first ? 0 : 14}px 0 0 0; font-family:${SANS}; font-size:16px; line-height:25px; color:${C.ink};">${html}</td></tr>`;
  const head =
    l.title === undefined
      ? ""
      : `<tr><td bgcolor="${C.card}" style="background-color:${C.card}; padding:0 0 4px 0; font-family:${SANS}; font-size:13px; line-height:18px; font-weight:bold; color:${C.link};">${esc(l.label)}</td></tr>
<tr><td bgcolor="${C.card}" style="background-color:${C.card}; padding:0 0 14px 0; font-family:${SANS}; font-size:26px; line-height:31px; font-weight:800; letter-spacing:-0.5px; color:${C.ink};">${esc(l.title)}</td></tr>`;
  const button = l.button
    ? `<tr><td bgcolor="${C.card}" style="background-color:${C.card}; padding:22px 0 0 0;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td align="center" bgcolor="${C.accent}" style="background-color:${C.accent}; border-radius:999px;">
${a(l.button.href, l.button.text, `display:inline-block; padding:14px 28px; font-family:${SANS}; font-size:16px; line-height:20px; font-weight:bold; color:${C.onAccent}; text-decoration:none; border-radius:999px;`)}
</td></tr></table></td></tr>`
    : "";
  const aside = l.aside
    ? `<tr><td bgcolor="${C.card}" style="background-color:${C.card}; padding:16px 0 0 0; font-family:${SANS}; font-size:14px; line-height:20px; color:${C.soft};">${l.aside}</td></tr>`
    : "";
  const after = (l.after ?? []).map((p) => para(p, false)).join("\n");
  const footer = l.footer
    .map((html, i) => `<tr><td bgcolor="${C.page}" style="background-color:${C.page}; padding:${i ? 8 : 18}px 28px 0 28px; font-family:${SANS}; font-size:13px; line-height:19px; color:${C.soft};">${html}</td></tr>`)
    .join("\n");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${esc(l.label)}</title>
</head>
<body bgcolor="${C.page}" style="margin:0; padding:0; background-color:${C.page}; -webkit-text-size-adjust:100%;">
<div style="display:none; max-height:0; overflow:hidden; mso-hide:all; font-size:1px; line-height:1px; color:${C.page};">${esc(l.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.page}" style="background-color:${C.page};">
<tr><td align="center" bgcolor="${C.page}" style="background-color:${C.page}; padding:28px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%; max-width:560px;">
<tr><td bgcolor="${C.page}" style="background-color:${C.page}; padding:0 28px 14px 28px; font-family:${SANS}; font-size:17px; line-height:20px; font-weight:800; letter-spacing:-0.3px; color:${C.ink};">Counterparts</td></tr>
<tr><td bgcolor="${C.card}" style="background-color:${C.card}; border:1px solid ${C.rule}; border-radius:22px; padding:${l.strip === true ? 14 : 28}px ${l.strip === true ? 14 : 28}px 28px ${l.strip === true ? 14 : 28}px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
${l.strip === true ? stripHtml() : ""}
<tr><td style="padding:0 ${l.strip === true ? 14 : 0}px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
${head}
${l.body.map((p, i) => para(p, i === 0)).join("\n")}
${button}
${aside}
${after}
</table>
</td></tr>
</table>
</td></tr>
${footer}
</table>
</td></tr>
</table>
</body>
</html>
`;
}

/** The site's "Add the connector" step, exactly as the site seat gave it (NX1, 12-02): the sign-up email's next step. */
export const CONNECT_URL = "https://counterparts.ai/claude-ai/#connect";
/** What comes next (NX1): in a sign-up's email only, and not mid-connect (the caller's `nextStep`). */
const NEXT_WORDS = "Next: connect Counterparts to your AI (claude.ai, ChatGPT...). Your setup steps are on your account page once you're in, and here:";

/**
 * The sign-in (or sign-up) email: the same link, code and expiry as its plain
 * text, with the link as a button and again as a raw link to copy.
 */
export function signInMail(opts: { readonly signUp: boolean; readonly link: string; readonly code: string; readonly minutes: string; readonly nextStep?: boolean }): { subject: string; text: string; html: string } {
  const { signUp, link, code, minutes } = opts;
  const nextStep = opts.nextStep ?? false;
  const subject = signUp ? "Finish signing up for Counterparts" : "Your Counterparts sign-in link";
  const text = `Open this link on the device you want to sign in on. It works once, for ${minutes} minutes, and signs in whichever device opens it:\n\n${link}\n\nOr type this code on the page where you asked, in that same browser: ${code}\n\n${nextStep ? `${NEXT_WORDS} ${CONNECT_URL}\n\n` : ""}If you didn't ask, ignore this email: nobody can sign in without it. Don't give this code or link to anyone, a person or an AI.\n`;
  const html = layout({
    preheader: `Your link works once, for ${minutes} minutes, on the device that opens it.`,
    label: signUp ? "Sign up" : "Sign in",
    title: signUp ? "Finish signing up" : "Your sign-in link",
    strip: true,
    body: [esc(`Open this link on the device you want to sign in on. It works once, for ${minutes} minutes, and signs in whichever device opens it.`)],
    button: { text: signUp ? "Finish signing up" : "Sign in to Counterparts", href: link },
    aside: `${esc("If the button doesn't work, copy this link into your browser:")}<br>${rawLink(link)}`,
    after: [esc("Or type this code on the page where you asked, in that same browser:"), exact(code), ...(nextStep ? [`${esc(NEXT_WORDS)} ${a(CONNECT_URL, CONNECT_URL)}`] : [])],
    footer: [esc("If you didn't ask, ignore this email: nobody can sign in without it. Don't give this code or link to anyone, a person or an AI.")],
  });
  return { subject, text, html };
}

// ── A NEW ACCOUNT'S TWO EMAILS (EM1, Mike 2026-12-02; WARM1 the same day) ────
// EM1's words were the distribution seat's (`~/distribution/walks/2026-12-02/emails.md`): the steps, numbered
// as on /account. WARM1 (distribution, 12-02 19:51, and the warm walk's finding 4) makes each a short personal
// note: mostly words, ONE link in the body (the account page, which asks which AI and holds each AI's steps),
// no button, no tracking, sent as Counterparts. Neither leads with claude.ai: the account page asks which AI.
// "Just reply": replies go to support@counterparts.ai (`SUPPORT_REPLY_TO`). The nudge still says "two days ago"
// (it goes at 48 hours, `accounts.ts#NUDGE_AFTER_MS`) and "the only reminder". The EM2 stop line comes last in
// both, in the text and the HTML's footer, with its headers (`onboarding.ts`), unchanged.
// Both parts are built from ONE list of paragraphs, so the text and the HTML can't say different things.

/** Where a reply to the welcome or the nudge goes (it forwards to a person): so they can say "just reply". */
export const SUPPORT_REPLY_TO = "support@counterparts.ai";
/** The site's support page (EM1's emails linked it; WARM1's notes keep to one link, the account page). */
export const SUPPORT_URL = "https://counterparts.ai/support/";

/** A paragraph: words and links, in order. A link is shown as its own address, in the text and the HTML alike. */
type Para = readonly (string | { readonly link: string })[];

function paraText(p: Para): string {
  return p.map((s) => (typeof s === "string" ? s : s.link)).join("");
}

function paraHtml(p: Para): string {
  return p.map((s) => (typeof s === "string" ? esc(s) : rawLink(s.link))).join("");
}

/** EM2: the one line that stops these emails (`unsubscribe.ts`), last in the text and in the HTML's footer. */
function unsubscribePara(url: string): Para {
  return ["Don't want these emails? Stop them: ", { link: url }];
}

/** A note (WARM1): the words, the sign-off as the last paragraph, and the stop line under the card. */
function note(opts: { subject: string; preheader: string; label: string; body: readonly Para[]; sign: string; unsubscribe: string }): { subject: string; text: string; html: string } {
  const stop = unsubscribePara(opts.unsubscribe);
  const text = `${[...opts.body.map(paraText), opts.sign, paraText(stop)].join("\n\n")}\n`;
  const html = layout({ preheader: opts.preheader, label: opts.label, body: [...opts.body.map(paraHtml), esc(opts.sign)], footer: [paraHtml(stop)] });
  return { subject: opts.subject, text, html };
}

const SIGN = "The makers of Counterparts";

/** The account page, from the server's own origin (`https://app.counterparts.ai` in production). */
function accountOf(origin: string): string {
  return `${origin.replace(/\/+$/, "")}/account`;
}

/**
 * The welcome: once, right after the sign-up's first sign-in (never with the sign-in link). `unsubscribe` is this
 * person's "stop these emails" link (`unsubscribe.ts#UnsubscribeTokens.url`), required: the welcome needs it most,
 * since the one reminder is the only other email.
 */
export function welcomeMail(origin: string, unsubscribe: string): { subject: string; text: string; html: string } {
  return note({
    subject: "Welcome to Counterparts",
    preheader: "Your account is ready. One thing left: connect it to the AI you use.",
    label: "Welcome to Counterparts",
    body: [
      ["Hi,"],
      ["Thanks for signing up for Counterparts. Your account is ready. Your memory stays empty until you connect it to the AI you use, and that's the one thing left."],
      ["Your account page asks which AI you use (claude.ai or ChatGPT) and walks you through it. It takes about five minutes, once:"],
      [{ link: accountOf(origin) }],
      ["Keep this email so you can find that page again. If anything gets stuck, just reply to this email."],
    ],
    sign: SIGN,
    unsubscribe,
  });
}

/** The day-two nudge: once, 48 hours after sign-up, only while nothing has connected. With the person's stop link, as the welcome. */
export function nudgeMail(origin: string, unsubscribe: string): { subject: string; text: string; html: string } {
  return note({
    subject: "Your Counterparts memory is still empty",
    preheader: "Connecting it takes about five minutes, once.",
    label: "Your Counterparts memory is still empty",
    body: [
      ["Hi,"],
      ["You signed up for Counterparts two days ago, and nothing has connected to it yet, so your AI has no memory to read."],
      ["Connecting takes about five minutes, once, on claude.ai or ChatGPT. The steps for each are on your account page:"],
      [{ link: accountOf(origin) }],
      ["If you got stuck, just reply to this email and tell us where."],
      ["This is the only reminder we'll send. If you'd rather delete your account, you can do that on the same page."],
    ],
    sign: SIGN,
    unsubscribe,
  });
}
