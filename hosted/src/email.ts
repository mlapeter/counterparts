/**
 * THE HOSTED SERVER'S EMAILS AS HTML (OB1, 2026-12-01; WARM1, 2026-12-02): in counterparts.ai's Paper look
 * (counterparts-site app/_components/paper.css): the cream page, a white card with a soft rule, the ink and
 * the fox orange, headings heavy and tight. Table layout, inline CSS, no images, no web fonts fetched, light
 * scheme. Two shapes:
 *   - the sign-in email: (until CALM1, 12-18, the dusk strip on top: the site's bg_dusk.png sky as solid colour bands, below), an
 *     eyebrow and a heading, one orange pill button;
 *   - a note (the welcome and the nudge, WARM1): words, like a letter; since WALK4 (12-03) the account page is its
 *     one pill button and the stop line links the words "Stop them".
 * WARM2 (2026-12-03): every email shorter; the sign-in email has the button and the code (the raw link stays in
 * the plain text); the welcome and the nudge are signed by Mike (`SIGN`, board #27) while the sender's display
 * name stays Counterparts.
 * Every email keeps its plain text beside this. Pure: it builds a string and sends nothing (egress stays in
 * `egress.ts`). Everything put into HTML goes through `escapeHtml`.
 */
import { DIRECTORY_SETUP_URL, DIRECTORY_WORDS, pluginStepUrl } from "./directory-arrival.js";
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

/**
 * The sign-in (or sign-up) email (WARM2, Mike 12-03: shorter, one link, no repeats): the link as the one button,
 * then the code. The plain text says the same, with the link as its address. NX1's "Next: connect…" line and the
 * raw-link fallback under the button went with WARM2 (the plain text part still carries the link as text).
 * CALM1 (2026-12-18): Gmail put it in spam ("similar to messages identified as spam") with SPF, DKIM and DMARC all
 * passing, so the words, not the sending: a link, a code and "don't give this to anyone" is the phishing shape.
 * Now it reads as a plain note: who it's from and why it came first ("Counterparts", what was asked for), the
 * link, the code, and "If you didn't ask for this, you can ignore this email. The link signs in whoever opens it, so
 * keep it to yourself." (the #860 review's point, said calmly: the link is a key). No alarm lines; the subject names
 * what it is. The expiry is still said once, true to `LINK_MS` (the caller's `minutes`). The dusk strip (WARM1) is
 * off it again: the mail Gmail put in Primary (hosted 697a96f1, 12-02) had none, so the HTML is back to that shape.
 * `connecting` (12-26): asked for while connecting an AI, which finishes only where it started (`pages.ts#
 * CONNECT_ELSEWHERE_WORDS`), and an email app often opens the link somewhere else. So the code comes first and the link
 * second; the rest is the same note, and any other sign-in's email is unchanged.
 */
export function signInMail(opts: { readonly signUp: boolean; readonly link: string; readonly code: string; readonly minutes: string; readonly note?: string; readonly connecting?: boolean }): { subject: string; text: string; html: string } {
  const { signUp, link, code, minutes } = opts;
  const subject = signUp ? "Finish signing up for Counterparts" : "Your Counterparts sign-in link";
  const why = signUp ? "You asked to sign up for Counterparts, the memory for your AI." : "You asked to sign in to Counterparts, the memory for your AI.";
  // DEMO D2: a line after the lead when the caller has one (a link tied to the demo's "Keep this one").
  const lead = `${signUp ? "To finish signing up" : "To sign in"}, open this link on the device you want to use. It works once, for ${minutes} minutes.${opts.note === undefined ? "" : ` ${opts.note}`}`;
  const codeLine = "Or type this code on the page where you asked, in that same browser:";
  const foot = "If you didn't ask for this, you can ignore this email. The link signs in whoever opens it, so keep it to yourself.";
  if (opts.connecting === true) {
    const codeFirst = "To finish connecting your AI, type this code in the app or window where you started:";
    const linkNext = `Or open this link in that same app or window. The code and the link work once, for ${minutes} minutes.${opts.note === undefined ? "" : ` ${opts.note}`}`;
    const keep = "If you didn't ask for this, you can ignore this email. The code and the link can sign someone in as you, so keep them to yourself.";
    return {
      subject,
      text: `Counterparts\n\n${why}\n\n${codeFirst} ${code}\n\n${linkNext}\n\n${link}\n\n${keep}\n`,
      html: layout({
        preheader: why,
        label: signUp ? "Sign up" : "Sign in",
        title: signUp ? "Finish signing up" : "Your sign-in code",
        body: [esc(why), esc(codeFirst), exact(code), esc(linkNext)],
        button: { text: signUp ? "Finish signing up" : "Sign in to Counterparts", href: link },
        footer: [esc(keep)],
      }),
    };
  }
  const text = `Counterparts\n\n${why}\n\n${lead}\n\n${link}\n\n${codeLine} ${code}\n\n${foot}\n`;
  const html = layout({
    preheader: why,
    label: signUp ? "Sign up" : "Sign in",
    title: signUp ? "Finish signing up" : "Your sign-in link",
    body: [esc(why), esc(lead)],
    button: { text: signUp ? "Finish signing up" : "Sign in to Counterparts", href: link },
    after: [esc(codeLine), exact(code)],
    footer: [esc(foot)],
  });
  return { subject, text, html };
}

// ── A NEW ACCOUNT'S TWO EMAILS (EM1, Mike 2026-12-02; WARM1 the same day) ────
// EM1's words were the distribution seat's (`~/distribution/walks/2026-12-02/emails.md`): the steps, numbered
// as on /account. WARM1 (distribution, 12-02 19:51, and the warm walk's finding 4) makes each a short personal
// note: mostly words, ONE link in the body (the account page, which asks which AI and holds each AI's steps),
// no tracking, sent as Counterparts (WALK4, 12-03: that link is the HTML's one button).
// Neither leads with claude.ai: the account page asks which AI.
// "Just reply": replies go to support@counterparts.ai (`SUPPORT_REPLY_TO`). The nudge still says "two days ago"
// (it goes at 48 hours, `accounts.ts#NUDGE_AFTER_MS`) and "the only reminder". The EM2 stop line comes last in
// both, in the text and the HTML's footer, with its headers (`onboarding.ts`), unchanged.
// Both parts are built from ONE list of paragraphs, so the text and the HTML can't say different things.

/** Where a reply to the welcome or the nudge goes (it forwards to a person): so they can say "just reply". */
export const SUPPORT_REPLY_TO = "support@counterparts.ai";
/** The site's support page (EM1's emails linked it; WARM1's notes keep to one link, the account page). */
export const SUPPORT_URL = "https://counterparts.ai/support/";

/**
 * A paragraph: words and links, in order. A link is shown as its own address in the text, and in the HTML too
 * unless it is the note's button (`button`, WALK4 2: a paragraph that is that one link alone).
 */
type Para = readonly (string | { readonly link: string; readonly button?: string })[];

function paraText(p: Para): string {
  return p.map((s) => (typeof s === "string" ? s : s.link)).join("");
}

function paraHtml(p: Para): string {
  return p.map((s) => (typeof s === "string" ? esc(s) : rawLink(s.link))).join("");
}

/**
 * EM2: the one line that stops these emails (`unsubscribe.ts`), last in the text and in the HTML's footer. WALK4 (2,
 * the 12-03 walk5): in the HTML the words "Stop them" are the link (its address is about 150 characters); the text
 * keeps the address.
 */
function unsubscribeLine(url: string): { text: string; html: string } {
  return { text: `Don't want these emails? Stop them: ${url}`, html: `${esc("Don't want these emails? ")}${a(url, "Stop them")}.` };
}

/**
 * A note (WARM1): the words, the sign-off as the last paragraph, and the stop line under the card. WALK4 (2): a
 * paragraph that is one link with `button` is the HTML's pill button (as in the sign-in email); the text keeps it
 * as its address on its own line.
 */
function note(opts: { subject: string; preheader: string; label: string; body: readonly Para[]; sign: string; unsubscribe: string }): { subject: string; text: string; html: string } {
  const stop = unsubscribeLine(opts.unsubscribe);
  const text = `${[...opts.body.map(paraText), opts.sign, stop.text].join("\n\n")}\n`;
  const at = opts.body.findIndex((p) => p.length === 1 && typeof p[0] !== "string" && p[0]?.button !== undefined);
  const only = at < 0 ? undefined : opts.body[at]![0];
  const html =
    only === undefined || typeof only === "string" || only.button === undefined
      ? layout({ preheader: opts.preheader, label: opts.label, body: [...opts.body.map(paraHtml), esc(opts.sign)], footer: [stop.html] })
      : layout({
          preheader: opts.preheader,
          label: opts.label,
          body: opts.body.slice(0, at).map(paraHtml),
          button: { text: only.button, href: only.link },
          after: [...opts.body.slice(at + 1).map(paraHtml), esc(opts.sign)],
          footer: [stop.html],
        });
  return { subject: opts.subject, text, html };
}

/** Board #27 (Mike, 12-03): the welcome and the reminder are signed by him. The sender's name stays Counterparts. */
export const SIGN = "Mike, Counterparts founder";

/** The account page, from the server's own origin (`https://app.counterparts.ai` in production). */
function accountOf(origin: string): string {
  return `${origin.replace(/\/+$/, "")}/account`;
}

/**
 * The welcome: once, right after the sign-up's first sign-in (never with the sign-in link). `unsubscribe` is this
 * person's "stop these emails" link (`unsubscribe.ts#UnsubscribeTokens.url`), required: the welcome needs it most,
 * since the one reminder is the only other email.
 */
/**
 * ONB 5: the welcome's claude.ai steps, one paragraph each, after the button (a site or plain sign-up's welcome only).
 * Mike approved step 1's words (12-28): the directory, like the account page, since adding it both ways doubles every tool.
 */
/** DIR1 (12-20): claude.ai's steps 2 and 3 in the welcome's words, shared by both welcomes (no forked wording). */
const WELCOME_PERMISSIONS_OF = (name: string): string => `click ${name} under Your plugins, open its Permissions tab, set the tools to Always allow, leaving Delete a memory on Needs approval.`;
/** Both welcomes add it from Claude's directory (the plain one since 12-28, as the account page does), which lists it as "Counterparts Memory" (DIR1 walk). */
const WELCOME_PERMISSIONS = WELCOME_PERMISSIONS_OF("Counterparts Memory");
const WELCOME_INSTRUCTIONS = "paste the instructions from your account page into Settings > Your Claude and click Save changes: one paste, about 30 seconds.";
export const WELCOME_CLAUDE_STEPS = [
  "On claude.ai, it comes down to three things:",
  "First, add Counterparts Memory from Claude's directory: step 1 on your account page has the link. Click Add, sign in with this email address, and click Allow.",
  `Then, at claude.ai/plugins, ${WELCOME_PERMISSIONS}`,
  `Last, ${WELCOME_INSTRUCTIONS}`,
] as const;

/**
 * ChatGPT's line, in the plain welcome and the day-two email, right after the button ("that page" is the account page).
 * Mike's words (12-23): it changes only with him.
 */
export const CHATGPT_LINE =
  "Using ChatGPT? Do this on a computer, and pick the ChatGPT tab on that page. ChatGPT will show a warning about adding a server yourself. If it won't let you, reply and tell me which plan you're on.";

export function welcomeMail(origin: string, unsubscribe: string, directory?: { readonly plugin: boolean }): { subject: string; text: string; html: string } {
  // DIR3 (12-15): a sign-up that didn't come through the site (`directory-arrival.ts`) also gets where the
  // instructions block is and, when it's offered to them, the plugin: one line each, after the button. That breaks
  // WARM1's one-link note for them only; a site sign-up's welcome is as it was, byte for byte.
  const pointer: Para[] =
    directory === undefined
      ? []
      : [
          [`${DIRECTORY_WORDS.instructions} `, { link: DIRECTORY_SETUP_URL }],
          ...(directory.plugin ? [[`${DIRECTORY_WORDS.plugin} `, { link: pluginStepUrl(origin) }] as Para] : []),
        ];
  // ONB 5 (12-16, walk7 #8, walk8 #13; Mike's call): claude.ai's three steps in plain words under the button, for a
  // sign-up that hasn't connected yet. No link and no numbers (the account page stays the note's one link, WARM1),
  // and not the instruction block itself (it lives on the account page). A directory sign-up (`directory`) has
  // already added the connector inside claude.ai, so its welcome keeps DIR3's two lines instead, as it was.
  const steps: Para[] = directory === undefined ? WELCOME_CLAUDE_STEPS.map((line) => [line]) : [];
  return note({
    subject: "Welcome to Counterparts",
    preheader: "A few short steps to connect it to the AI you use.",
    label: "Welcome to Counterparts",
    body: [
      ["Hi,"],
      ["Thanks for signing up for Counterparts. Your memory is ready. Connecting it to the AI you use takes a few short steps, and your account page walks you through each one, for claude.ai, ChatGPT or Gemini (beta):"],
      [{ link: accountOf(origin), button: "Connect your AI" }],
      ...(directory === undefined ? [[CHATGPT_LINE] as Para] : []),
      ...steps,
      ...pointer,
      ["If anything gets stuck, just reply to this email."],
    ],
    sign: SIGN,
    unsubscribe,
  });
}

/**
 * DIR1 (12-20): THE WELCOME FOR SOMEONE ALREADY CONNECTING, behind its own switch (`AppOptions.welcomeConnecting`,
 * `HOSTED_WELCOME_CONNECTING=1`), off until Mike approves the words (his signed email). For a sign-up made inside a
 * claude.ai connect (Claude's directory, or a connector added before the account): it never says to connect, since
 * they're doing it; it gives the two things left, in the page after Allow's order (the instructions, then Always
 * allow), in the same sentences as the plain welcome, and the account page, which shows them unfolded.
 */
export const WELCOME_CONNECTING = {
  preheader: "Two quick things so Claude uses your memory well.",
  lead: "Thanks for signing up for Counterparts. Your memory is ready, and you're connecting it from claude.ai. Two quick things are left so Claude uses it well:",
  steps: [`${WELCOME_INSTRUCTIONS.charAt(0).toUpperCase()}${WELCOME_INSTRUCTIONS.slice(1)}`, `Then, back in claude.ai, ${WELCOME_PERMISSIONS_OF("Counterparts Memory")}`],
  button: "Open your account page",
} as const;

export function connectingWelcomeMail(origin: string, unsubscribe: string, opts: { readonly plugin: boolean }): { subject: string; text: string; html: string } {
  return note({
    subject: "Welcome to Counterparts",
    preheader: WELCOME_CONNECTING.preheader,
    label: "Welcome to Counterparts",
    body: [
      ["Hi,"],
      [WELCOME_CONNECTING.lead],
      ...WELCOME_CONNECTING.steps.map((line): Para => [line]),
      [{ link: accountOf(origin), button: WELCOME_CONNECTING.button }],
      ...(opts.plugin ? [[`${DIRECTORY_WORDS.plugin} `, { link: pluginStepUrl(origin) }] as Para] : []),
      ["If anything gets stuck, just reply to this email."],
    ],
    sign: SIGN,
    unsubscribe,
  });
}

/** The day-two nudge: once, 48 hours after sign-up, only while nothing has connected. With the person's stop link, as the welcome. */
export function nudgeMail(origin: string, unsubscribe: string): { subject: string; text: string; html: string } {
  return note({
    subject: "Your Counterparts memory is still empty",
    preheader: "Nothing has connected to it yet.",
    label: "Your Counterparts memory is still empty",
    body: [
      ["Hi,"],
      ["You signed up for Counterparts two days ago, and nothing has connected to it yet, so your AI has no memory to read. Your account page has the steps for claude.ai, ChatGPT and Gemini (beta):"],
      [{ link: accountOf(origin), button: "Connect your AI" }],
      [CHATGPT_LINE],
      ["Stuck? Just reply and tell me where. This is the only reminder I'll send."],
    ],
    sign: SIGN,
    unsubscribe,
  });
}
