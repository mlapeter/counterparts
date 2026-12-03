/**
 * THE HOSTED SERVER'S EMAILS AS HTML (OB1, 2026-12-01), in the look of the
 * list's and the AI Phone's own emails (counterparts-site `waitlist/lib/email-layout.ts`,
 * itself a copy of the phone's `lib/emails.ts`; copied again here because the
 * repos share nothing): the warm desk, the device card, the dark display with
 * amber type, one orange key, a small grey footer. Table layout, inline CSS, no
 * images, no web fonts fetched, light scheme. Every email keeps its plain text
 * beside this. Pure: it builds a string and sends nothing (egress stays in
 * `egress.ts`). Everything put into HTML goes through `escapeHtml`.
 */
import { escapeHtml as esc } from "./web.js";

const C = {
  desk: "#e9e6df",
  card: "#f7f5f0",
  edge: "#d6d2c8",
  display: "#161616",
  dim: "#8a8a8a",
  amber: "#ffb224",
  ink: "#1a1a1a",
  grey: "#57534e",
  key: "#ff6b1a",
  keyEdge: "#b8410e",
  link: "#b8410e",
};
const SANS = "'Inter Tight', 'Helvetica Neue', Helvetica, Arial, sans-serif";
const MONO = "'JetBrains Mono', SFMono-Regular, Menlo, Consolas, 'Courier New', monospace";
const LCD = "VT323, 'Courier New', Courier, monospace";

/** A link, both parts escaped. */
export function a(href: string, text: string, style = `color:${C.link}; text-decoration:underline;`): string {
  return `<a href="${esc(href)}" target="_blank" style="${style}">${esc(text)}</a>`;
}

/** Something to read and type exactly, such as a code: as written, on its own line. */
export function exact(text: string): string {
  return `<div style="font-family:${MONO}; font-size:17px; line-height:24px; font-weight:bold; word-break:break-all; color:${C.ink}; background-color:${C.desk}; border:1px solid ${C.edge}; border-radius:8px; padding:10px 14px;">${esc(text)}</div>`;
}

/** A long link to copy when the button doesn't work: small, and broken anywhere so it never widens the card. */
export function rawLink(href: string): string {
  return a(href, href, `color:${C.link}; text-decoration:underline; word-break:break-all;`);
}

/** The display's big line, sized to fit the narrowest phone (about 260px inside the display) on one line when it can. */
function titleSize(text: string): number {
  const fit = (260 / (text.length + 1) - 2) / 0.6;
  return Math.max(22, Math.min(44, Math.floor(fit)));
}

export interface Layout {
  /** Plain text, shown by mail apps beside the subject. */
  readonly preheader: string;
  /** Plain text, the display's small top line. */
  readonly label: string;
  /** Plain text, the display's big line (shown upper case, with a cursor). */
  readonly title: string;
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

export function layout(l: Layout): string {
  const size = titleSize(l.title);
  const para = (html: string, first: boolean): string =>
    `<tr><td bgcolor="${C.card}" style="background-color:${C.card}; padding:${first ? 24 : 12}px 0 0 0; font-family:${SANS}; font-size:${first ? 17 : 16}px; line-height:${first ? 25 : 24}px; color:${C.ink};">${html}</td></tr>`;
  const button = l.button
    ? `<tr><td bgcolor="${C.card}" style="background-color:${C.card}; padding:24px 0 0 0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td align="center" bgcolor="${C.key}" style="background-color:${C.key}; border-radius:14px; border-bottom:4px solid ${C.keyEdge};">
${a(l.button.href, l.button.text, `display:block; padding:16px 24px; font-family:${SANS}; font-size:17px; line-height:22px; font-weight:bold; color:${C.ink}; text-decoration:none; border-radius:14px;`)}
</td></tr></table></td></tr>`
    : "";
  const aside = l.aside
    ? `<tr><td bgcolor="${C.card}" style="background-color:${C.card}; padding:16px 0 0 0; font-family:${SANS}; font-size:14px; line-height:20px; color:${C.grey};">${l.aside}</td></tr>`
    : "";
  const after = (l.after ?? []).map((p) => para(p, false)).join("\n");
  const footer = l.footer
    .map((html, i) => `<tr><td bgcolor="${C.desk}" style="background-color:${C.desk}; padding:${i ? 8 : 20}px 28px 0 28px; font-family:${SANS}; font-size:13px; line-height:19px; color:${C.grey};">${html}</td></tr>`)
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
<body bgcolor="${C.desk}" style="margin:0; padding:0; background-color:${C.desk}; -webkit-text-size-adjust:100%;">
<div style="display:none; max-height:0; overflow:hidden; mso-hide:all; font-size:1px; line-height:1px; color:${C.desk};">${esc(l.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.desk}" style="background-color:${C.desk};">
<tr><td align="center" bgcolor="${C.desk}" style="background-color:${C.desk}; padding:32px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%; max-width:560px;">
<tr><td bgcolor="${C.card}" style="background-color:${C.card}; border:1px solid ${C.edge}; border-radius:28px; padding:28px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr><td bgcolor="${C.card}" style="background-color:${C.card}; padding:0 0 16px 0; font-family:${MONO}; font-size:12px; line-height:16px; letter-spacing:1px; text-transform:uppercase; color:${C.grey};">Counterparts</td></tr>
<tr><td bgcolor="${C.display}" style="background-color:${C.display}; border-radius:14px; padding:16px 22px;">
<div style="font-family:${LCD}; font-size:16px; line-height:20px; letter-spacing:1px; color:${C.dim};">${esc(l.label.toUpperCase())}</div>
<div style="font-family:${LCD}; font-size:${String(size)}px; line-height:${String(size + 4)}px; font-weight:bold; letter-spacing:2px; word-break:break-word; color:${C.amber};">${esc(l.title.toUpperCase())}_</div>
</td></tr>
${l.body.map((p, i) => para(p, i === 0)).join("\n")}
${button}
${aside}
${after}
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
    body: [esc(`Open this link on the device you want to sign in on. It works once, for ${minutes} minutes, and signs in whichever device opens it.`)],
    button: { text: signUp ? "Finish signing up" : "Sign in to Counterparts", href: link },
    aside: `${esc("If the button doesn't work, copy this link into your browser:")}<br>${rawLink(link)}`,
    after: [esc("Or type this code on the page where you asked, in that same browser:"), exact(code), ...(nextStep ? [`${esc(NEXT_WORDS)} ${a(CONNECT_URL, CONNECT_URL)}`] : [])],
    footer: [esc("If you didn't ask, ignore this email: nobody can sign in without it. Don't give this code or link to anyone, a person or an AI.")],
  });
  return { subject, text, html };
}

// ── A NEW ACCOUNT'S TWO EMAILS (EM1, Mike 2026-12-02) ────────────────────────
// The words are the distribution seat's (`~/distribution/walks/2026-12-02/emails.md`, reviewed 12-02), with
// the roadmap's notes: no plan claim for claude.ai; ChatGPT named as working on its free plan, on the web (the
// 12-01 run); a ChatGPT line pointing at the account page's steps; "just reply", since replies go to
// support@counterparts.ai (`SUPPORT_REPLY_TO`), which reaches a person; the nudge says "two days ago" (it goes
// at 48 hours, `accounts.ts#NUDGE_AFTER_MS`). Step 2's words follow the account page's ("paste this address").
// The steps are numbered 2 to 5 as on /account (step 1, the account, is done), so "four steps left".
// Both parts are built from ONE list of paragraphs, so the text and the HTML can't say different things.

/** Where a reply to the welcome or the nudge goes (it forwards to a person): so they can say "just reply". */
export const SUPPORT_REPLY_TO = "support@counterparts.ai";
/** The site's support page the two emails link (and `CONNECT_URL`, the site's steps). */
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

function build(opts: { subject: string; preheader: string; label: string; title: string; body: readonly Para[]; sign: string; unsubscribe: string }): { subject: string; text: string; html: string } {
  const stop = unsubscribePara(opts.unsubscribe);
  const text = `${[...opts.body.map(paraText), opts.sign, paraText(stop)].join("\n\n")}\n`;
  const html = layout({ preheader: opts.preheader, label: opts.label, title: opts.title, body: opts.body.map(paraHtml), footer: [esc(opts.sign), paraHtml(stop)] });
  return { subject: opts.subject, text, html };
}

const SIGN = "The makers of Counterparts";

/** The account page's addresses, from the server's own origin (`https://app.counterparts.ai` in production). */
function pagesOf(origin: string): { account: string; setup: string; chatgpt: string; mcp: string } {
  const o = origin.replace(/\/+$/, "");
  return { account: `${o}/account`, setup: `${o}/account#setup`, chatgpt: `${o}/account#chatgpt`, mcp: `${o}/mcp` };
}

/**
 * The welcome: once, right after the sign-up's first sign-in (never with the sign-in link). `unsubscribe` is this
 * person's "stop these emails" link (`unsubscribe.ts#UnsubscribeTokens.url`), required: the welcome needs it most,
 * since the one reminder is the only other email.
 */
export function welcomeMail(origin: string, unsubscribe: string): { subject: string; text: string; html: string } {
  const u = pagesOf(origin);
  return build({
    subject: "Counterparts: four steps left, about five minutes",
    preheader: "Connect it on claude.ai in about five minutes, once.",
    label: "Welcome",
    title: "Four steps left",
    body: [
      ["You have a Counterparts account. Claude can't use your memory until you connect it on claude.ai. It takes about five minutes, once."],
      ["2. Open ", { link: "https://claude.ai/plugins" }, ', click Add at the top right and choose "Add custom connector". Name it exactly Counterparts, paste this address and finish adding it: ', { link: u.mcp }],
      ["If it asks you to sign in, use this email address, then click Allow."],
      ['3. Open the Counterparts connector you just added and go to its Permissions tab. Set every item in the list to "Always allow", except "Delete a memory", which stays on "Needs approval".'],
      ["4. In Settings > Your Claude, paste our short note into Instructions. The note tells Claude to read its memory at the start of each chat. Copy it from your account page: ", { link: u.setup }],
      ["5. Start a new chat and say hi. The first time, Claude suggests a short first meeting. That's how you know it worked."],
      ["Steps 3 and 4 matter most. Skip either and Claude often won't read its memory."],
      ["The same steps on counterparts.ai: ", { link: CONNECT_URL }],
      ["Using ChatGPT? Start a message with @Counterparts to use it. Steps on your account page (it works on ChatGPT's free plan, on the web): ", { link: u.chatgpt }],
      ["If something doesn't work, just reply to this email. The support page has the common problems: ", { link: SUPPORT_URL }],
      ["Keep this email so you can find your account page again: ", { link: u.account }],
    ],
    sign: SIGN,
    unsubscribe,
  });
}

/** The day-two nudge: once, 48 hours after sign-up, only while nothing has connected. With the person's stop link, as the welcome. */
export function nudgeMail(origin: string, unsubscribe: string): { subject: string; text: string; html: string } {
  const u = pagesOf(origin);
  return build({
    subject: "Your Counterparts memory is still empty",
    preheader: "Connecting takes about five minutes on claude.ai.",
    label: "Still empty",
    title: "Nothing connected yet",
    body: [
      ["You signed up for Counterparts two days ago, and nothing has connected to it yet, so Claude has no memory to read."],
      ["Connecting takes about five minutes on claude.ai (step 1, your account, is done):"],
      ["2. Open ", { link: "https://claude.ai/plugins" }, ', click Add, choose "Add custom connector", name it exactly Counterparts and paste this address: ', { link: u.mcp }],
      ["Sign in with this email address if it asks, then click Allow."],
      ['3. On the connector\'s Permissions tab, set every item to "Always allow", except "Delete a memory", which stays on "Needs approval".'],
      ["4. Copy the note from your account page and paste it into Settings > Your Claude > Instructions: ", { link: u.setup }],
      ["5. Start a new chat and say hi. Claude suggests a short first meeting."],
      ["Steps 3 and 4 matter most. Skip either and Claude often won't read its memory."],
      ["Using ChatGPT? Start a message with @Counterparts to use it. Steps on your account page (it works on ChatGPT's free plan, on the web): ", { link: u.chatgpt }],
      ["If you got stuck, just reply to this email and tell us where. The support page has the common problems: ", { link: SUPPORT_URL }],
      ["This is the only reminder we'll send. If you'd rather delete your account, you can do that on the same account page."],
    ],
    sign: SIGN,
    unsubscribe,
  });
}
