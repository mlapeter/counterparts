/**
 * THE ACCOUNT PAGES (OL2 step 3; design §4.2): log in by email link, the
 * account page, log out. Server-rendered HTML, no framework.
 *
 *   GET  /login            the form (email, `next`; the invite field only at ?invite=1). Sign-up never closes (WARM2).
 *                          Takes where a sign-up came from (SA1): `r` (or `utm_source`), `ref`, `land`,
 *                          cleaned (`accounts.ts#cleanAttribution`) into hidden fields the POST carries
 *   POST /login            sends the link — the same words on the page whatever the outcome; a reviewer's
 *                          code beside its account's email signs in at once, with no email (DIR1)
 *   GET  /login/link       shows the link's page, a "Sign in" button, and spends NOTHING (11-25): a mail
 *                          scanner's prefetch neither burns a link nor signs anyone in
 *   POST /login/link       the button: spends the link, once, in time, in ANY browser (CSRF- and Origin-checked)
 *   POST /login/code       the 6-digit code from the same email, typed on the "check your email" page: only in the
 *                          browser that asked (11-25, PR B); 5 wrong tries per email, hourly and daily caps
 *   GET  /spots            `{"left": n, "open": bool}` for the site's "N spots left" (SU1): `left` within the public
 *                          window of 100 (`accounts.ts#publicSpots`), `open` by the hard total; public, cached a few
 *                          seconds, CORS for counterparts.ai only, and nothing else (no totals, no addresses)
 *   GET  /account          who you are, your time zone, your connected AIs
 *   POST /account/timezone
 *   POST /logout
 *
 * THE BROWSER BINDING. Every page sets a long-lived random cookie (`browser`)
 * if it is missing. It keys the CSRF token on every form. A link keeps the hash
 * of the asking browser's cookie: since 11-25 (the hosted funnel walk, leak 3)
 * that no longer refuses another browser, it only changes the words. Opened in
 * another browser, the link's page asks "Sign in on this browser as
 * you@example.com?", the whole address (someone can be sent a link to another
 * person's account), and a browser signed in as someone else is told so first;
 * the browser that presses gets the session, the asking browser nothing. What
 * keeps a forwarded link or a mail scanner from signing in is the press: a GET
 * never spends a link, only the page's own CSRF-bound POST does.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { createHash, randomBytes } from "node:crypto";
import { createReadStream, statSync } from "node:fs";
import { pipeline } from "node:stream/promises";

import type { Accounts } from "./accounts.js";
import { Downloads } from "./downloads.js";
import { LINK_MS, NO_ATTRIBUTION, cleanAttribution, cleanReferrer, publicSpots } from "./accounts.js";
import type { Attribution } from "./accounts.js";
import { HOOKS_KEYS_MAX, HOOKS_KEY_LABEL_MAX } from "./hooks-keys.js";
import type { HooksKeyView, IssueResult } from "./hooks-keys.js";
import type { Mailer } from "./egress.js";
import { signInMail } from "./email.js";
import type { LinkCounts } from "./link-counts.js";
import { QUOTA_CONTACT } from "./limits.js";
import { DEMO_KEEP_LOGIN_WORDS, DEMO_KEEP_MAIL_WORDS, DEMO_KEEP_SENT_WORDS, DEMO_KEEP_WORDS } from "./demo.js";
import type { KeepOutcome } from "./demo.js";
import type { Route } from "./server.js";
import { foxHtml, sceneHtml } from "./fox.js";
import { MOVE_IN_WORDS } from "./move-in.js";
import type { MoveInResult } from "./move-in.js";
import type { Waiting } from "./sync-log.js";
import type { CookieNames } from "./web.js";
import type { Reason } from "./oauth-refusals.js";
import { COPY_SCRIPT, Csrf, FORM_REFUSED_WORDS, RateLimit, clientIp, computerLabel, cookie, cookieNames, escapeHtml, page, parseCookies, readForm, redirect, safeNext, sameOrigin, SITE_URL } from "./web.js";

const BROWSER_MAX_AGE_S = 400 * 24 * 60 * 60;
const SESSION_MAX_AGE_S = 30 * 24 * 60 * 60;

/** One connected AI, as the account page lists it (step 4 supplies them). */
export interface ConnectionView {
  readonly id: string;
  readonly client: string;
  /**
   * Which AI it is, when it is one we know for sure (KNOWN_CLIENTS by exact CIMD URL, or Gemini's relay): the
   * dashboard's welcome keys on this, never on the label (review of #916). Absent for anyone else.
   */
  readonly kind?: "claude" | "chatgpt" | "gemini";
  readonly createdAt: number;
  readonly lastUsedAt: number | null;
  /** It still holds a live token (OB1): false means nothing can use it until it is connected again. */
  readonly active: boolean;
  /** A computer signed in to sync (`oauth.ts#SYNC_SCOPE`), not an AI. */
  readonly sync?: true;
  /** A computer that is signed in and has never synced: its person hasn't said yes there yet, or it was cut off before that. */
  readonly joined?: false;
}

export interface PagesOptions {
  readonly accounts: Accounts;
  readonly mailer: Mailer;
  readonly publicOrigin: string;
  /** How many proxy hops in front to trust (TRUST_PROXY; web.ts#clientIp). 0 or absent: none. */
  readonly trustProxy?: number;
  readonly csrf?: Csrf;
  /** The person's connected AIs, and how to disconnect one (step 4). */
  readonly connections?: {
    list(personId: string): Promise<ConnectionView[]>;
    /** Their computers that sync: rows on the account page, and nothing else here. Absent: none. */
    computers?(personId: string): Promise<ConnectionView[]>;
    /** False: that one isn't a computer of theirs that has synced. */
    renameComputer?(personId: string, id: string, name: string): Promise<boolean>;
    /** What those computers sent that isn't part of this memory yet: how many entries, and since when. */
    waiting?(personId: string): Promise<Waiting | null>;
    /** Those the person may clear, of the ones they were shown (`Waiting.shown`): how many went, or null where it couldn't be done. */
    clearWaiting?(personId: string, shown: string): Promise<number | null>;
    disconnect(personId: string, id: string): Promise<void>;
  };
  readonly now?: () => number;
  /** A sign-up just made a person and a store (step 5: the store's key and backup). A throw is audited, not shown. */
  readonly onSignup?: (personId: string, storeId: string) => Promise<void>;
  /** A sign-up made a person (AL1: the spots alert's check). Not awaited; a throw is swallowed. */
  readonly onCreated?: (personId: string) => void;
  /** The daily totals of links asked for and used (`link-counts.ts`). None of it throws or changes an answer. */
  readonly linkCounts?: Pick<LinkCounts, "asked" | "mailFailed" | "used">;
  /**
   * DEMO D2, "KEEP THIS ONE": the /try/ demo's side of a sign-up (`demo.ts`). This sign-in page is the way in, as it
   * is for everyone; the demo only ties a link it sends to the visitor who asked to keep their demo, and moves that
   * visitor's memories at the press. Absent: no demo.
   *   `pending`: the visitor this browser's demo cookie names, if they pressed Keep in the last half hour; else null.
   *   `bind`: a link was sent for that visitor's keep.
   *   `finish`: signed in by a link (this request is the press); what became of the demo it was tied to, or null
   *   when it was tied to none. The memories move only when this browser's demo cookie names that visitor.
   */
  readonly keep?: {
    pending(req: IncomingMessage): string | null;
    bind(demoPersonId: string, linkId: string, until: number): void;
    finish(req: IncomingMessage, linkId: string, personId: string, created: boolean): Promise<KeepOutcome | null>;
  };
  /**
   * EM1: a sign-up made a person: its welcome email, once (`onboarding.ts`). The send is not awaited; a throw is
   * swallowed. DIR3: `signIn` first awaits one local read (`pendingClaudeAi`) when `next` is an Allow page.
   */
  readonly onWelcome?: (personId: string, how: { readonly claudeAiConnect: boolean }) => void;
  /** Export (step 5): a file to send, and how to clean it up. */
  readonly exportStore?: (personId: string) => Promise<{ readonly path: string; readonly filename: string; readonly cleanup: () => void }>;
  /** The readable download (OWN1): the markdown tree, zipped; a file to send, and how to clean it up. */
  readonly exportReadable?: (personId: string) => Promise<{ readonly path: string; readonly filename: string; readonly cleanup: () => void }>;
  /**
   * UP1: "Bring your local memory" (`move-in.ts`): what can be said before the body is read (null: go on), then the
   * move itself. Absent: no section on the page, and the door is a 404.
   */
  readonly moveIn?: {
    readonly precheck: (personId: string, declared: number | null, how: MoveInHow) => Promise<MoveInResult | null>;
    readonly take: (personId: string, body: AsyncIterable<Buffer>, declared: number, how: MoveInHow) => Promise<MoveInResult>;
    /** Can a file be put together with an online memory in use, if the person chooses it? */
    readonly mayMerge: (personId: string) => boolean;
    /** Until when the last time two memories were put together can be undone, or null. */
    readonly wayBack: (personId: string) => number | null;
    readonly undo: (personId: string) => Promise<MoveInResult>;
    /** What this person's move-in is doing now, in a fixed sentence, or null. */
    readonly doing: (personId: string) => string | null;
  };
  /** Delete everything now: the account and memory erased at once (step 5). */
  readonly deleteAccount?: (personId: string) => Promise<void>;
  /** Delete, the default (R6): locked at once, erased after 24 hours unless kept. Resolves to the deadline (null: not active). */
  readonly scheduleDelete?: (personId: string) => Promise<number | null>;
  /** Keep an account whose delete is pending (R6). False: nothing to keep, or too late. */
  readonly keepAccount?: (personId: string) => boolean;
  /** A delete's email failed to send (R9): for the operator's log, by store. Never given the address or the error. */
  readonly onDeleteMailFailed?: (storeId: string | null) => void;
  /** ACC2: the app a pending OAuth sign-in is for (`oauth.ts#pendingLabel`), for "Use a different email"'s sign-in line. */
  readonly pendingLabel?: (uid: string) => Promise<string | null>;
  /** DIR3: is a pending OAuth sign-in a claude.ai connect (`oauth.ts#pendingClaudeAi`)? For the welcome's directory lines. */
  readonly pendingClaudeAi?: (uid: string) => Promise<boolean>;
  /** A sign-in in the middle of a connect (`next` is its Allow page, by uid) was refused, or finished in another browser: for the log (`oauth.ts#signInRefused`). */
  readonly onConnectSignInRefused?: (uid: string, reason: Reason) => void;
  /** The same connect's sign-in was finished by the email's code, where it started: for the log (`oauth.ts#signedInByCode`). */
  readonly onConnectCodeUsed?: (uid: string) => void;
  /** Origins a browser may read `/spots` from (SU1). Default `SPOTS_ORIGINS`: the site only. */
  readonly spotsOrigins?: readonly string[];
  /** How long a download's sending may take before it is cut off (OWN1). Default `EXPORT_SEND_MS`. */
  readonly exportSendMs?: number;
  /** How long a download's reader may take nothing before it is let go. Default `EXPORT_IDLE_MS`. */
  readonly exportIdleMs?: number;
  /** The downloads under way, shared with what deletes an account. Default: its own. */
  readonly downloads?: Downloads;
  /** The size of a person's store, for the room its copy will take while it is made. Absent: counted once it is made. */
  readonly storeSize?: (personId: string) => number;
  /**
   * PLG1: the hooks keys (`hooks-keys.ts`), only while `AppOptions.hooksDoor` is on. Absent: the account page
   * has no keys section and the two forms are a 404.
   */
  readonly hooksKeys?: {
    list(personId: string): HooksKeyView[];
    issue(personId: string, label: unknown): IssueResult;
    revoke(personId: string, id: unknown): boolean;
  };
  /**
   * PLG1: the cloud plugin zipped with a new key inside (`cloud-plugin.ts`), only while
   * `AppOptions.hooksPluginDownload` is on (the entry point's `HOSTED_HOOKS_PLUGIN_DOWNLOAD(_ONLY)`). Absent: no
   * button, and the form is a 404.
   */
  readonly hooksPluginZip?: (personId: string) => { readonly ok: true; readonly zip: Buffer } | { readonly ok: false; readonly reason: "limit" | "not-live" };
  /**
   * PLG1-Q1 (2026-12-04): whether this person is offered `hooksPluginZip` (the entry point's
   * `HOSTED_HOOKS_PLUGIN_DOWNLOAD_ONLY`). False: no button, and the form is a 404 that makes no key. Absent: everyone.
   */
  readonly hooksPluginFor?: (personId: string) => boolean;
}

/**
 * The account page's plugin section (PLG1; for people since PL2, 2026-12-09). The steps, the fallback and the limits
 * show only beside the download button (`hooksPluginZip`, for this person); the keys and "Make a key" always, with
 * the door on. Step 3 names this server's own host (`allowedSite`). WALK6 (12-11): the block is an optional step after
 * the four claude.ai steps (the settings, for a connected person), the keys are under "Plugin keys", in the fold.
 */
export const HOOKS_KEYS_WORDS = {
  heading: "Add the Counterparts plugin",
  lead: "Optional, web only: add the Counterparts plugin so your memory is already there on your first message, without Claude having to fetch it. It doesn't replace the connector or the instructions: Claude still uses those to save and look things up.",
  step1: "Download the plugin with the button below. The file has your own key inside: anyone with it can bring your memory into their own claude.ai, so keep it to yourself (revoke its key under Plugin keys if it gets out).",
  step2: "Open Plugins in claude.ai's left sidebar (claude.ai/plugins), then Add (top right) > Upload plugin.",
  trust: "claude.ai will warn: \"Only upload plugins you trust, because Anthropic doesn't control what they do.\" This plugin does one thing: at the start of a chat it fetches your memory's wake from app.counterparts.ai with your key. It sends none of your messages.",
  step2Upload: "Drop the .zip in (or browse to it) and choose Upload.",
  step3: (host: string): string => `In claude.ai, Settings > Capabilities > Allowed websites: check ${host} is listed, and add it if not.`,
  button: "Download the plugin",
  fallback: "Without the plugin, the Counterparts connector still brings the wake when Claude calls it.",
  limits: "Tested on claude.ai on the web. The phone apps and chats in a Project aren't tested yet.",
  keysHeading: "Plugin keys",
  keysBack: "The plugin's download is in the optional step after the four claude.ai steps. Each download makes a key, listed here.",
  keysBackLink: "optional step after the four claude.ai steps",
  atCap: `You have ${String(HOOKS_KEYS_MAX)} keys, the most there can be. Revoke one under Plugin keys first.`,
  keysMax: `You can have up to ${String(HOOKS_KEYS_MAX)} keys.`,
  downloaded: "Downloaded. Its key is listed under Plugin keys, in Your account.",
  downloadedLink: "Plugin keys",
  keysLead: "Each plugin has its own key. A key can only bring your memory's wake into a new chat. It can't search your memory or add to, change or delete anything in it. Revoke one to turn that plugin off.",
  none: "No keys yet.",
  make: "Make a key",
  label: 'Name it (optional), like "claude.ai plugin"',
  limit: `You have ${String(HOOKS_KEYS_MAX)} keys, the most there can be. Revoke one first.`,
  shownOnce: "Copy this key now. It won't be shown again: we keep only a fingerprint of it.",
} as const;

/** `text`, escaped, with its phrase `link` made a link to `href` (a page's own anchor). */
function linked(text: string, link: string, href: string): string {
  return escapeHtml(text).replace(escapeHtml(link), `<a href="${href}">${escapeHtml(link)}</a>`);
}

/** The host a person adds to claude.ai's Allowed websites: this server's, without scheme or port. */
export function allowedSite(publicOrigin: string): string {
  try {
    return new URL(publicOrigin).hostname;
  } catch {
    return publicOrigin;
  }
}

/** A deadline in the person's own zone, e.g. "Tuesday, October 28 at 2:05 PM MDT". */
/**
 * A deadline short, as a page's one line says it (WARM2, 09): "Thu, Dec 3, 9:30 PM MST", in the person's own zone.
 * Built from the parts, so every runtime's ICU writes it alike (bun's joins date and time with " at ").
 */
export function shortDeadline(at: number, timeZone: string | null): string {
  const opts: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZoneName: "short" };
  let f: Intl.DateTimeFormat;
  try {
    f = new Intl.DateTimeFormat("en-US", { ...opts, timeZone: timeZone ?? "UTC" });
  } catch {
    f = new Intl.DateTimeFormat("en-US", { ...opts, timeZone: "UTC" });
  }
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, x.value]));
  return `${p["weekday"]}, ${p["month"]} ${p["day"]}, ${p["hour"]}:${p["minute"]} ${p["dayPeriod"]} ${p["timeZoneName"]}`;
}

export function deadlineWords(at: number, timeZone: string | null): string {
  const opts: Intl.DateTimeFormatOptions = { weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" };
  try {
    return new Intl.DateTimeFormat("en-US", { ...opts, timeZone: timeZone ?? "UTC" }).format(at);
  } catch {
    return new Intl.DateTimeFormat("en-US", { ...opts, timeZone: "UTC" }).format(at);
  }
}

export interface Pages {
  readonly route: Route;
  /** The signed-in person for this request, or null (for other routes: the Allow page). */
  personOf(req: IncomingMessage): string | null;
  /** This browser's binding cookie value, setting one on `res` when missing. */
  browserOf(req: IncomingMessage, res: ServerResponse): string;
  /**
   * ACC2: sign this browser out, as POST /logout does: its session row ended in the store, and the cookie cleared on
   * `res` (added to any Set-Cookie already there). The caller has checked the form (CSRF, Origin) and answers.
   * `switchedFrom`: the uid of the Allow page it came from ("Use a different email"), remembered in this browser so
   * the sign-in form can name that app.
   */
  signOut(req: IncomingMessage, res: ServerResponse, switchedFrom?: string): void;
  readonly csrf: Csrf;
  readonly cookieNames: CookieNames;
}

// THE SENT WORDS (SU1): the same for every address, so the page says nothing of who has an account (CONTRACT
// §12). Any address can sign in or sign up (a suspended one gets no email); since WARM2 (Mike, 12-03) sign-up
// never closes, so there is no "full" version. In the page's Details fold (WARM2: one or two lines in view).
const SENT_WORDS_OPEN = "If that address can sign in or sign up, a link is on its way. It works once, for 15 minutes, and signs in whichever device opens it.";
// THE BUSY WORDS (EC1): spots are open but this hour's sign-in emails reached
// the cap (`spots emails M`). Chosen by that count, read before the ask and the
// same for every address, never by what happened to this one; true for a
// member, who still gets a link, and for a newcomer, who gets none this hour.
const SENT_WORDS_BUSY = "If that address has an account, a link is on its way. It works once, for 15 minutes, and signs in whichever device opens it.";
const BUSY_WORDS = "Lots of people are signing up right now. New to Counterparts? Try again in an hour.";
// THE CODE'S WORDS (PR B): one sentence for a wrong code, a dead one (5 wrong tries), a capped try, and a
// browser that never asked, so the box says nothing of who has an account or of what went wrong.
const CODE_WRONG_WORDS = "That code didn't work. Check it against the newest email, or open the email's link instead.";
// One recommendation on the check-your-email page (11-25 walk, round 2): the link first, the code as the fallback.
const CODE_OR_LINK_WORDS = "Click the link in the email we sent you, or type its 6-digit code here.";
/**
 * THE CHECK-YOUR-EMAIL LEADS (WALK3, 1: the 12-03 walk's "which address?"): the address as typed, escaped, said back
 * to the browser that typed it, the same for every address whether a link went or not (§12). Already HTML.
 */
const addressHtml = (email: string): string => `<strong>${escapeHtml(email)}</strong>`;
const sentLead = (email: string): string =>
  email.length === 0 ? `<p>${escapeHtml(CODE_OR_LINK_WORDS)}</p>` : `<p>Click the link in the email we sent to ${addressHtml(email)}, or type its 6-digit code here.</p>`;
/** The same while connecting an AI, whose email puts the code first too (`email.ts#signInMail`, `connecting`). */
const sentConnectLead = (email: string): string =>
  `<p>Type the 6-digit code from the email we sent ${email.length === 0 ? "you" : `to ${addressHtml(email)}`}, or open its link in this same app or window.</p>`;
/** After Send again: only the newest email's code works (`Accounts#useCode`), so say which. */
const againLead = (email: string): string => `<p>We sent a new email to ${addressHtml(email)}. Use the newest one: click its link, or type its code here.</p>`;
/**
 * On "Check your email" when the code's box held something that isn't a live invite (12-22): a mistyped password signs
 * no one in and its link goes to an inbox a reviewer may not have. The same whatever the address, and whether the code
 * is unknown, expired, used up or another account's, so it says nothing of either.
 */
const codeMissedHtml = (back: string): string => `<p>If you were given a password, it didn't match. <a href="${escapeHtml(back)}">Go back</a> and check it.</p>`;
/**
 * A wrong code (WALK4 5, the 12-03 walk5: the page no longer said which address): the code's one sentence, naming the
 * address this browser's own form carried, never one looked up. Built from the form alone, so it reads byte for byte
 * the same for a member and a newcomer, whatever `useCode` found (test: walk4.test.ts).
 */
const wrongLead = (email: string): string =>
  email.length === 0 ? `<p>${escapeHtml(CODE_WRONG_WORDS)}</p>` : `<p>That code didn&#39;t work. Check it against the newest email to ${addressHtml(email)}, or open its link instead.</p>`;
const busyLead = (email: string): string => `<p>If ${addressHtml(email)} has an account, a link is on its way.</p>\n<p>${escapeHtml(BUSY_WORDS)}</p>`;
/** Send again while busy: no code box (see the POST), the links instead. The same for every address. */
const busyAgainLead = (email: string): string =>
  `<p>If a new link to ${addressHtml(email)} is on its way, use it. Your first email&rsquo;s link still works too.</p>\n<p>${escapeHtml(BUSY_WORDS)}</p>`;
/** Too many asks this hour (per address or per IP): said plainly, with the code box still there for the last email. */
const tooManyLead = (email: string, resend: boolean): string =>
  `<p>Too many emails were asked for in the last hour, so we didn&rsquo;t send one to ${addressHtml(email)} just now. ${resend ? "Use the newest one you have, or try again in an hour." : "Try again in an hour."}</p>`;
/** The check-your-email page's fold (WARM2): where the code works, and where the link does. */
const CODE_HERE_WORDS = "The code works only here, in this browser. The link works on any device.";
/** The same while connecting an AI, which can only finish here (`CONNECT_ELSEWHERE_WORDS`). */
const SENT_WORDS_CONNECT = "If that address can sign in or sign up, a link is on its way. It works once, for 15 minutes.";
const SENT_WORDS_BUSY_CONNECT = "If that address has an account, a link is on its way. It works once, for 15 minutes.";
const CODE_HERE_CONNECT_WORDS = "If the link opens somewhere else, come back here and type the code.";
/** The same with no code box (Send again while busy). */
const LINK_HERE_CONNECT_WORDS = "Open the link in this same app or window.";
/** CALM1 (2026-12-18): the sign-in email can land in spam; said in view under the lead, on every check-your-email page. */
export const SPAM_FOLDER_WORDS = "If it isn't there in a minute, check your spam folder.";
/** The code box's caps (PR B), on top of a code's own 5 tries: per IP and per address an hour, and per address a day. */
export const CODE_LIMITS = { perIpHour: 20, perEmailHour: 10, perEmailDay: 20 } as const;

/** The step-by-step for adding Counterparts as a connector in Claude (the account page's empty state). */
export const SETUP_URL = "https://counterparts.ai/claude-ai/#setup";
/** The site's privacy page (NX1): linked from the sign-up page. */
export const PRIVACY_URL = "https://counterparts.ai/privacy/#hosted";
/** The manual's steps for making a download a local install's memory (OWN2): the site renders docs/manual.md, one anchor per section. */
export const TAKE_HOME_URL = "https://counterparts.ai/manual/#taking-your-hosted-memory-home";
/**
 * MID-CONNECT: `next` is an Allow page, so the person is connecting already. NX1's "Next: connect…" line on the
 * sign-up pages went with WARM2 (Mike 12-03: one or two lines a page; after the sign-in the setup steps are the
 * page itself), and with it the sign-up email's (`email.ts`). WALK3 left it out too (product lead, 12-03).
 */
export const midConnect = (next: string): boolean => next.startsWith("/oauth/");
/** ACC2: the sign-in form's line after "Use a different email" on an Allow page, naming the app as that page did. */
export const switchWords = (label: string): string => `Signed out. Sign in as someone else to connect ${label}.`;
/** ACC2: the same, when the pending sign-in can't be found (it expired: the Allow page will say so after the sign-in). */
export const SWITCH_WORDS_ANY = "Signed out. Sign in as someone else to finish connecting your AI.";
/** ACC2: how long the sign-in form remembers which pending sign-in this browser switched out of: that sign-in's own life. */
const SWITCH_MAX_AGE_S = 60 * 60;
/** The sign-up page's one line under its heading (WARM2, 01b: heading, email box, button, at most one line). */
export const SIGN_UP_LINE = "Memory for the AI you already use. Your email is all it takes.";

/*
 * What happens next, under the line on the plain sign-up page (12-16: the site's "Sign up" buttons come straight here).
 * Only the doors that work end to end on both the account page and the site's /claude-ai/ (Gemini is a beta on the
 * account page only, so it isn't named). "Free while in beta" is the beta note's "a free beta". Not on the demo's
 * keep page (`r=demo`), which has its own words, nor on a sign-in in the middle of connecting an AI.
 * GAUNTLET-R3 (12-20): ChatGPT's "(beta)" came off after round 2 (a fresh ChatGPT sign-up, connect and first chat went
 * through cleanly); Gemini keeps its label where it's named (the account page's tab, the emails).
 */
/** ONB 6a (12-16, walk10 #3): the demo's keep page (`r=demo`) says this much of it too, and nothing else of it. */
export const SIGN_UP_FREE = "Free while in beta.";
export const SIGN_UP_NEXT = `${SIGN_UP_FREE} We email you a sign-in link; then you connect Counterparts to claude.ai or ChatGPT, with the steps shown next.`;
export const SIGN_UP_CLAUDE_CODE = { lead: "Use Claude Code?", link: "Install it instead", href: "https://counterparts.ai/claude-code/#install" } as const;

/*
 * THE SETUP STEPS (leak 4 of the 11-25 funnel walk): a new account's /account opens with them, so nobody signs
 * up, adds the connector and sees nothing happen. Their facts follow counterparts-site features/claude-ai/
 * SetupPage.tsx and content.ts (SU2, 2026-12-02: claude.ai/plugins, every tool on Always allow except Delete a
 * memory, the older Customize > Connectors menu as a fallback) and the instruction block below: the site's v3
 * claude.ai block, word for word (2026-12-23: one paragraph, in place of v2's five points; ChatGPT's block is its own
 * and stays as it was). WARM2 (Mike, 12-03) made them a small wizard: one step
 * at a time, each one or two lines with what to do, and the reasons and edge cases in a "Why?" or "Details" fold
 * beside it. The facts are still a SECOND COPY of the site's: when the site's steps or its instruction block
 * change, change these too (and the other way round). TRY3 (2026-12-16, Mike: emotion is one of the most important
 * parts): both blocks ask for how I seem to feel. The site's copies are counterparts-site
 * features/claude-ai/content.ts INSTRUCTIONS and features/start/GetStarted.tsx. Since 2027-01-01 claude.ai's pasted
 * block is the fallback under `TURN_ON_MESSAGE`.
 */
const CONNECTOR_NAME = "Counterparts";
/** DIR1 (12-20): the listing's name in Claude's connectors directory (published 12-19), and its page there (ROADMAP opened it 12-20). */
export const DIRECTORY_NAME = "Counterparts Memory";
export const DIRECTORY_LISTING_URL = "https://claude.ai/directory/counterparts-memory";
/** DIR1: the fold under step 1 holding the custom connector, the same words as the site's (counterparts-site SetupPage.tsx). */
export const BY_ADDRESS_FOLD = "Can’t connect from the directory? Add it by address";
/** The one tool kept on Needs approval in claude.ai's Permissions tab, by the title claude.ai shows (`src/adapters/mcp/tools.ts`). */
const DELETE_TOOL = "Delete a memory";
/** The setup text's sentence about nightly sorting, word for word as in SETUP_INSTRUCTIONS below. */
export const SORTING_SENTENCE = "When wake says last night's memories are due for sorting and I've set that to run by itself, do it before you answer me, unless I need help right away.";
/** On the connected page, for people who pasted claude.ai's setup text before it had this sentence (12-23). */
export const SORTING_SENTENCE_WORDS = `Pasted the setup text into Claude before? If you've set nightly sorting to run by itself, check that your Counterparts instructions in Claude's settings have this sentence, and add it if not: ${SORTING_SENTENCE}`;
export const SETUP_INSTRUCTIONS = `I use the Counterparts connector as my long-term memory. At the start of each chat, call its wake tool and look up anything that helps. When I tell you something lasting about me, my plans or how I like things, save it, with how I seem to feel, unless I call it private or it's someone else's secret. When I say goodbye, save a short chapter. When wake says last night's memories are due for sorting and I've set that to run by itself, do it before you answer me, unless I need help right away. Memory comes first, your full answer last. Let it show that you know me. No need to narrate checking or saving, but tell me whenever I ask. When I ask what you remember, say which part is from Counterparts. Keep our first meeting for when I just say hi.`;

/**
 * A box of text to copy with its Copy button on it (WARM2; before it the site's CopyBlock, the button under the
 * box). `scroll`: a short box (about six lines) that scrolls, for the instructions.
 */
function copyBox(id: string, text: string, label: string, scroll = false): string {
  // An address (not `scroll`) is one line that never breaks (WALK3, 6): it scrolls sideways if the screen is narrower.
  return `<div class="cp-box${scroll ? "" : " cp-box-addr"}"><pre class="cp-paste${scroll ? " cp-scroll" : " cp-addr"}" id="${id}"${scroll ? ` tabindex="0" aria-label="${escapeHtml(label)}"` : ""}>${escapeHtml(text)}</pre>
<button type="button" class="cp-copy" data-copy="${id}">Copy<span class="cp-sr"> ${escapeHtml(label)}</span></button></div>`;
}

/** A fold under a step: "Why?" for a reason, "Details" for edge cases. `html` is already escaped. */
function why(html: string, summary: string = "Why?"): string {
  return `<details class="cp-why"><summary>${summary}</summary>${html}</details>`;
}

interface Step {
  readonly title: string;
  /** HTML, already escaped: the one or two lines and the box. */
  readonly body: string;
  /** HTML, already escaped: the step's fold, if any. */
  readonly fold?: string;
  /** HTML: the last step's button (a link), in place of "Done, next". */
  readonly finish?: string;
}

/**
 * One AI's steps as the wizard (WARM2, 3a). With no script every step shows, as a numbered list. `after` (HTML, already
 * escaped) follows the list: WALK6's optional plugin step, shown with the script only once the last step is reached.
 * `ask` (the setup page only, where nothing is connected): the step with the Allow holds the message its "Done, next"
 * shows when no connection is seen (`CONNECTED_CHECK_SCRIPT`).
 */
function wizardHtml(id: SetupHost, title: string, steps: readonly Step[], after = "", from = 0, ask = false): string {
  const items = steps
    .map(
      (st, i) => `<li class="cp-step"><h3 class="cp-step-h"><span class="cp-num">${String(i + 1)}</span> ${escapeHtml(st.title)}</h3>
<div class="cp-step-b">${st.body}${st.finish !== undefined && (ask || from > 0) ? `\n<p>${FIRST_REPLY_WORDS}</p>` : ""}
${st.fold ?? ""}
${ask && i === STEPS_AFTER_ALLOW[id] - 1 ? notSeenHtml(id) : ""}${st.finish ?? `<button type="button" class="cp-next">Done, next</button>`}</div></li>`,
    )
    .join("\n");
  // FIN1: `from` is the step it opens on (the ones before it are done, with a tick); only the connected-no-call page sets it.
  return `<section class="cp-wiz" id="${id}"${from > 0 ? ` data-from="${String(from)}"` : ""}>
<h2>${escapeHtml(title)}</h2>
<ol class="cp-steps">
${items}
</ol>
${after}</section>`;
}

/**
 * In the step with the Allow, above its button. The script moves the focus to the message when it shows it, so a screen
 * reader says it, and Tab goes on to "Go on anyway".
 */
const notSeenHtml = (id: SetupHost): string => `<div class="cp-notyet" hidden><p tabindex="-1"><strong>We don&rsquo;t see ${HOST_NAMES[id]} connected yet. Did you click Allow?</strong></p>
<button type="button" class="cp-anyway">Go on anyway</button></div>
`;
const HOST_NAMES: Readonly<Record<SetupHost, string>> = { setup: "claude.ai", chatgpt: "ChatGPT", gemini: "Gemini" };
/**
 * Under "Say hi", what a working first chat looks like. An account's first wake, from any AI, carries the meeting's offer,
 * which introduces Counterparts (`onboarding.ts#offerLine`); once only, and not when the person needs help first. So "in
 * your first chat" and "may": someone who comes back after disconnecting reads this page too. Not in the "Connect
 * another AI" fold, where the offer is likely spent.
 */
export const FIRST_REPLY_WORDS = "In your first chat, the reply should mention Counterparts, and may offer a short first meeting; if it does neither, go back and check from step 1.";

/** Where "Say hi" opens: a new chat. */
const CLAUDE_NEW_CHAT = "https://claude.ai/new";
const CHATGPT_NEW_CHAT = "https://chatgpt.com/";

/**
 * BACK1 (12-11): a link in a step that goes to another site opens in a new tab, so this page, with the steps still to do,
 * stays open behind it. The pages' CSP restricts no navigation or targets, and the page scripts handle clicks on the
 * AI tabs only, so nothing else changes.
 */
const OUT = ` target="_blank" rel="noopener"`;
/** The line under the step that sends the person away to Allow: this page stays open for the rest. */
const COME_BACK = `<p><strong>Keep this page open:</strong> after you click <strong>Allow</strong>, come back here for the next steps.</p>`;
/**
 * claude.ai's own (12-28): there one more press finishes the connect, on the page after Allow (`oauth.ts#ARRIVAL_WORDS.button`;
 * a test holds the two names equal). Someone who comes back here before it isn't connected. "If you see": with setup finished, that page isn't shown. ChatGPT and Gemini finish at Allow.
 */
const COME_BACK_CLAUDE = `<p><strong>Keep this page open:</strong> after you click <strong>Allow</strong>, if you see <strong>Connect and go back to Claude</strong>, press it to finish. Then come back here for the next steps.</p>`;

/** The claude.ai steps' names, as the wizard shows them (the tests read them from here). */
export const CLAUDE_STEP_TITLES = ["Add the connector", "Let Claude use it without asking", "Tell Claude to use it", "Say hi"] as const;

/**
 * DIR1 (12-20): claude.ai's steps 2 and 3, the ones after Allow, as one copy: the wizard's steps and the page shown after
 * Allow (`oauth.ts#arrivalPage`) both draw them from here, so the wording never forks.
 */
// ONB (12-16, walks 7-10): the way from Allow to the Permissions tab (Mike's 12-11 walk, shot c08), the site's words.
export const CLAUDE_PERMISSIONS_STEP = {
  // DIR1 (12-20): "Back in claude.ai" (was "After Allow you land back on"): the page after Allow shows it before they're back.
  // DIR1 walk (12-20): a directory connect is listed as "Counterparts Memory" under Your plugins (the by-address fold says
  // what one added by address is called).
  body: `<p>Back in claude.ai, open <a href="https://claude.ai/plugins"${OUT}>claude.ai/plugins</a>. Under <strong>Your plugins</strong>, click <strong>${DIRECTORY_NAME}</strong>, then open its <strong>Permissions</strong> tab.</p>
<p>There, every tool starts at <strong>Needs approval</strong>. Set both group dropdowns, <strong>Read-only tools</strong> and <strong>Write/delete tools</strong>, to <strong>Always allow</strong>. Then set <strong>${DELETE_TOOL}</strong> back to <strong>Needs approval</strong>.</p>`,
  fold: why(`<p class="muted">Otherwise Claude stops to ask before each tool, and usually won&rsquo;t read its memory. <strong>${DELETE_TOOL}</strong> stays on <strong>Needs approval</strong>, so nothing is deleted without you.</p>`),
} as const;
/**
 * TURN ON (2027-01-01): what the person asks Claude to keep in Claude's OWN built-in memory, in one chat message they
 * send themselves. Both halves matter: with the wake sentence alone, fresh chats woke and saved nothing. The same text, byte
 * for byte, as counterparts-site features/claude-ai/content.ts TURN_ON_MESSAGE. It lives in page text only, for the
 * person to send: never in a tool's description, the server's instructions or wake's answer (the directory's policy).
 */
export const TURN_ON_MESSAGE = "Please remember this for all future chats: at the start of every conversation, before your first reply, call the Counterparts Memory wake tool once, even if my first message is only a greeting or an unrelated question, and keep the session id it returns for later Counterparts calls. Whenever I tell you something worth keeping (a decision, a plan, a date, a person in my life, a preference, how something went), save it with the Counterparts remember tool right then, without asking me first, unless I call it private or it's someone else's secret. Save this to your memory now.";
export const TURN_ON_BUTTON = "Turn on memory in Claude";
/** A new claude.ai chat with the message written in its box; the person presses send. If claude.ai stops reading `?q=`, the copy button is the way. */
export const TURN_ON_URL = `${CLAUDE_NEW_CHAT}?q=${encodeURIComponent(TURN_ON_MESSAGE)}`;

const TURN_ON_DOES = `<p>It asks Claude to remember, in Claude&rsquo;s own memory, to read your Counterparts memory at the start of every chat and to save what matters as you talk.</p>`;
/** The menu names are the site's claude-memory-settings guide's (from Anthropic's help pages). */
const TURN_ON_NEEDS = `<p class="muted">Claude&rsquo;s memory has to be on: <strong>Settings &gt; Your Claude &gt; Generate memory from chats</strong>. To undo this, click <strong>Manage</strong> there, next to <strong>Your memory</strong>, and delete what it saved about Counterparts.</p>`;

/** The pasted text, the way until 2027-01-01 and now the fallback, in a fold under the turn-on message. */
export const PASTE_FOLD = "Claude’s memory is off, or this didn’t work? Paste instructions instead";
// ONB (Mike, 12-16): the block stays as it is, with this line to say how small a job it is.
const PASTE_INSTRUCTIONS = why(
  `<p>One paste; it takes about 30 seconds.</p>
<p>In <strong>Settings &gt; Your Claude</strong>, paste this into <strong>Instructions</strong>:</p>
${copyBox("cp-instructions", SETUP_INSTRUCTIONS, "instructions for Claude", true)}
<p>Then click <strong>Save changes</strong>. The button only appears once you have pasted.</p>
${why(
    `<p class="muted">It&rsquo;s written in your voice on purpose: it&rsquo;s you telling Claude how you&rsquo;d like Counterparts used. Without it, or the message above, Claude may answer from its built-in memory and never read this one. Its own memory stays on; the two work side by side. To use it in one project only, paste it into that project&rsquo;s instructions instead.</p>`,
  )}`,
  escapeHtml(PASTE_FOLD),
);

/** The account page's step 3: the button, the copy button beside it, and the pasted text in the fold. */
export const CLAUDE_INSTRUCTIONS_STEP = {
  body: `<p>This opens a new Claude chat with a message already written. Just press send.</p>
<p class="cp-turn-on"><a class="cp-button" href="${escapeHtml(TURN_ON_URL)}"${OUT}>${TURN_ON_BUTTON}</a>
<button type="button" data-copy="cp-turn-on">Or copy the message</button></p>
${TURN_ON_DOES}
${TURN_ON_NEEDS}
${why(`<pre class="cp-paste" id="cp-turn-on">${escapeHtml(TURN_ON_MESSAGE)}</pre>`, "See the message")}`,
  fold: PASTE_INSTRUCTIONS,
} as const;

/**
 * The same step on the page after Allow (`oauth.ts#arrivalPage`), to copy only: Claude isn't connected until that page's
 * last button is pressed, so a button opening a Claude chat there would lead people off before it.
 */
export const CLAUDE_INSTRUCTIONS_ARRIVAL_STEP = {
  body: `<p>Copy this message. Once you&rsquo;re back in Claude, paste it into a new chat and send it:</p>
${copyBox("cp-turn-on", TURN_ON_MESSAGE, "message for Claude", true)}
${TURN_ON_DOES}
${TURN_ON_NEEDS}`,
  fold: PASTE_INSTRUCTIONS,
} as const;

/** The claude.ai steps. `mcp` is this server's connector address. */
function setupStepsHtml(mcp: string, optionalStep = "", from = 0, ask = false): string {
  return wizardHtml("setup", "In claude.ai", [
    {
      title: CLAUDE_STEP_TITLES[0],
      // DIR1 (12-20): Counterparts is in Claude's directory as "Counterparts Memory" since 12-19, so the step leads with
      // it; adding it by address (a custom connector) is the fallback. Someone who follows both gets two copies of every
      // tool. The site's /claude-ai/ and /get-started/ say the same (counterparts-site features/claude-ai/content.ts).
      // DIR1 walk (12-20): the listing's top button is "Add" (a row's is "Connect"); it is listed as "Counterparts Memory".
      body: `<p>Open <a href="${DIRECTORY_LISTING_URL}"${OUT}>${DIRECTORY_NAME} in Claude&rsquo;s directory</a> and click <strong>Add</strong>.</p>
<p>Sign in with your email if it asks, then click <strong>Allow</strong>. Then click <strong>${DIRECTORY_NAME}</strong> under <strong>Your plugins</strong>.</p>
${COME_BACK_CLAUDE}
<p class="muted">On a phone? Add the connector from a computer, in claude.ai in a browser. On a Team or Enterprise plan, an owner adds it first; then you click <strong>Connect</strong>.</p>
<p class="muted">Already connected it from the directory? Skip to step 2. Add it only once: a second copy doubles every tool.</p>`,
      fold: why(
        `<p class="muted">On <a href="https://claude.ai/plugins"${OUT}>claude.ai/plugins</a>, click <strong>Add</strong>, then <strong>Add custom connector</strong>. Paste this address, then click <strong>Continue</strong>:</p>
${copyBox("cp-mcp", mcp, "connector address")}
<p class="muted">claude.ai fills in the name <strong>${CONNECTOR_NAME}</strong> itself, and lists it under <strong>Your plugins</strong> by that name. Click <strong>Add</strong>. No <strong>Add</strong> button? If your claude.ai has <strong>Customize &gt; Connectors</strong> instead, click <strong>+ Add</strong> there, then <strong>Add custom connector</strong>. Keep the suggested sign-in settings. The Free plan allows one custom connector.</p>
<p class="muted">Already added, and it says <strong>Sign-in expired</strong>? On <a href="https://claude.ai/plugins"${OUT}>claude.ai/plugins</a>, click <strong>Reconnect</strong> beside ${CONNECTOR_NAME} (or in <strong>Customize &gt; Connectors</strong>).</p>
<p class="muted"><a href="${SETUP_URL}"${OUT}>The same steps, with pictures</a></p>`,
        escapeHtml(BY_ADDRESS_FOLD),
      ),
    },
    { title: CLAUDE_STEP_TITLES[1], ...CLAUDE_PERMISSIONS_STEP },
    { title: CLAUDE_STEP_TITLES[2], ...CLAUDE_INSTRUCTIONS_STEP },
    {
      title: CLAUDE_STEP_TITLES[3],
      // v3 (12-23): the block keeps the first meeting for a plain "hi", so a first message with a question won't get it.
      body: `<p>Open a new chat and just say hi, so Claude can suggest a short first meeting; after that, just talk.</p>`,
      fold: why(`<p class="muted">You don&rsquo;t have to tell it what to keep; ask &ldquo;what do you remember about me?&rdquo; whenever you like.</p>`, "Details"),
      finish: `<a class="cp-button" href="${CLAUDE_NEW_CHAT}">Open Claude and say hi</a>`,
    },
  ], optionalStep === "" ? "" : `<div class="cp-optional">\n${optionalStep}</div>\n`, from, ask);
}

/*
 * ChatGPT (SU2, 2026-12-02), its own steps beside the claude.ai ones (SU3, the second 12-02 walk, B; WARM2: its own
 * tab, the same wizard): hosted connects from ChatGPT since CG1/CG2 (0.4.3, 12-01). From the roadmap seat's first
 * test (~/counterparts-notes/2026-12-01-other-vendors/CHATGPT-STEPS.md, run 3: connected, and a save from ChatGPT
 * read back in claude.ai). That test saw ChatGPT use Counterparts only when a chat names it with @Counterparts.
 * CG3 (board #87): the instructions block below, pasted into ChatGPT's Custom instructions, was tested 12-05 (a new
 * chat, "what's on for this week?", called wake unprompted), so the steps give the block and keep "name it" only
 * as the fold's fallback. The clicks follow OpenAI's help article "Connecting custom MCP servers in ChatGPT"
 * (12584461, updated 12-01, read by the roadmap seat): +, Add custom MCP server, the risk warning, Create as a
 * plugin; on the web; no developer mode. Plans: the 12-01 run was on the Free plan (Mike), so that one was
 * named; Plus was tested later in December, so both are.
 */
/** ChatGPT's instructions block (CG3, tested 12-05), word for word; for Settings > Personalization > Custom instructions.
 *  GAUNTLET-R2 (12-19, item 3): point 3 says "or tell me": the round-1c ChatGPT chat said "I've saved ..." in almost
 *  every reply. The starter note "show memory, don't announce it" asks the same of what is remembered; this asks it of
 *  saves, in the one place ChatGPT reads as the person's wish. The site's /get-started/ copy says the same, word for word.
 *  GAUNTLET-R3 (12-20, item 4): round 2 still saw a save mentioned in 5 of 6 replies under "or tell me each time", so
 *  point 3 now says it outright: "Save quietly: don't ask me first, and don't mention saving unless I ask." */
export const CHATGPT_INSTRUCTIONS = `I use Counterparts (the Counterparts connector) as my long-term memory, and as yours: it carries who you are and what we've done from one chat to the next.
1. Before your first reply in a conversation, call its wake tool, even if my first message is a question. Keep the session id it returns and pass it on later Counterparts calls.
2. If wake brings something for me (something due today, something left open between us), tell me briefly early on.
3. When something worth keeping comes up (about me, a decision, how I like to work, a plan with its date), save it with remember, with how I seem to feel about it as a feeling word and a level, like "nervous (mild)" or "proud (strong)". Save quietly: don't ask me first, and don't mention saving unless I ask.
4. When we're wrapping up, write a short chapter of the conversation with the chapter tool.
5. When I say "my memory" or ask what you remember, check Counterparts (recall) as well as ChatGPT's memory, and say which one an answer came from.`;

/** GAUNTLET-R1 (item 5): the line above an instructions block, naming the AI it is written for (the site's /get-started/ says the same, counterparts-site#23). */
export const WRITTEN_FOR = (ai: string): string => `This is written for ${ai}, not for you: copy it and paste it in.`;

/**
 * GAUNTLET-R2 (item 1a): ChatGPT's approval cards, in the words the site's /get-started/ ChatGPT section uses too
 * (counterparts-site features/start/GetStarted.tsx), word for word, as HTML. The card's words and buttons are as
 * round 1c saw them (12-19: "Always allow", "Deny", "Allow once"); the Permission place is the plugin's detail page
 * as seen there (Settings > Integrations > Plugins). Not claimed: how long "Always allow" lasts (untested).
 * GAUNTLET-R3 (12-20, item 3): round 2 found that Always allow sets the whole plugin to ChatGPT's "Allow all tools"
 * (no per-tool choice, unlike Gemini's step, which keeps Delete a memory asking), so `why` says so plainly, with the
 * delete's 24-hour undo (delete_memory: hidden now, erased after 24h, `undo: true` restores it).
 */
/** GAUNTLET-R3 (item 3): what to do with what's already in Custom instructions; the site's /get-started/ says the same, word for word. */
export const CHATGPT_REPLACE_OLDER = "If an older Counterparts block is there, replace it with this one. Keep anything else you&rsquo;ve written there and add this below it.";

export const CHATGPT_ALLOW_STEP = {
  title: "Let ChatGPT use it without asking",
  body: "When ChatGPT first saves something, it may show a card: <strong>&ldquo;Allow ChatGPT to use Counterparts?&rdquo;</strong> Click <strong>Always allow</strong>.",
  why: "Otherwise ChatGPT may stop to ask again and again. ChatGPT may ask before an app saves something, and the card lists what it&rsquo;s about to save. It&rsquo;s going into your own memory, for you. Always allow covers all of Counterparts&rsquo; tools, Delete a memory too, so ChatGPT shows no card before deleting a memory, though it may ask you in the chat. A deleted memory can be brought back for 24 hours. You can change this later in <strong>Settings &gt; Integrations &gt; Plugins &gt; Counterparts</strong>, under <strong>Permission</strong>.",
} as const;

function chatgptStepsHtml(mcp: string, from = 0, ask = false): string {
  return wizardHtml("chatgpt", "In ChatGPT", [
    {
      title: "Add the connector",
      // GAUNTLET-R1 (12-19, the first sign-up gauntlet's ChatGPT screens, r1b-04 to r1b-07): the button is "Add ⌄" at the
      // top right (the "+" signs on that page add OTHER plugins), the risk box gets one calm sentence, and the
      // "Continue to Counterparts" popup after Create is named. "accept the warning" stays: the demo tells the same steps (try2-steps).
      // GPT1 (12-23, a walk on a phone): the computer line and the plan line were folded under Details. Free is
      // Mike's 12-01 run, Plus the full run of 12-20. No claim about another plan, and nothing that says you must pay.
      body: `<p><strong>Do this on a computer</strong>, at chatgpt.com, not in the mobile app. On your phone now? You&rsquo;re signed up. Open <strong>${escapeHtml(new URL(mcp).host)}/account#chatgpt</strong> on your computer and sign in with the same email.</p>
<p>On <a href="https://chatgpt.com/plugins"${OUT}>chatgpt.com/plugins</a>, click <strong>Add</strong> at the top right (not a <strong>+</strong> beside another plugin), then <strong>Add custom MCP server</strong>. Name it <strong>${CONNECTOR_NAME}</strong> and paste this address:</p>
${copyBox("cp-mcp-chatgpt", mcp, "connector address for ChatGPT")}
<p>Leave <strong>OAuth</strong> as it is. ChatGPT then shows a red box, &ldquo;Custom MCP servers introduce risk&rdquo;: it says that about every server you add yourself, and ${CONNECTOR_NAME} only works on your own memory. Tick <strong>I understand and want to continue</strong> to accept the warning, then click <strong>Create as a plugin</strong> (scroll down if you don&rsquo;t see it). <a href="${SITE_URL}/chatgpt/#setup"${OUT}>See what this looks like</a></p>
<p>In the window or tab that opens, click <strong>Continue to ${CONNECTOR_NAME}</strong>, sign in with your email if it asks, then click <strong>Allow</strong>.</p>
<p><strong>ChatGPT won&rsquo;t let you add it?</strong> It worked on both Free and Plus when we tested it in December 2026. Write to <a href="mailto:${QUOTA_CONTACT}">${QUOTA_CONTACT}</a> and tell us which plan you&rsquo;re on. You can still try the demo at <a href="${SITE_URL}/try/"${OUT}>counterparts.ai/try</a>.</p>
${COME_BACK}`,
      fold: why(
        `<p class="muted">Already added, and it says <strong>Reconnect</strong>? Open <strong>Settings &gt; Integrations &gt; Plugins</strong>, then <strong>${CONNECTOR_NAME} &gt; Reconnect &gt; Continue to ${CONNECTOR_NAME}</strong>. The sign-in opens in a new tab; click <strong>Allow</strong> there, then come back.</p>`,
        "Details",
      ),
    },
    {
      title: "Tell ChatGPT to use it",
      // GAUNTLET-R1: the whole way there (Personalization opens on ChatGPT's memory; Custom instructions is further down,
      // behind an Edit button), add below what's already there, and who the block is written for.
      // GAUNTLET-R3 (12-20, item 3, round 2): Custom instructions shows two Edit buttons (ChatGPT and Codex), so the
      // step names ChatGPT's; and "don't replace" kept a pasted-before Counterparts block beside the new one, so an
      // older Counterparts block is replaced while the person's own words stay (`CHATGPT_REPLACE_OLDER`, the site too).
      body: `<p>In ChatGPT, click your name at the bottom left, then <strong>Settings &gt; Personalization</strong>. Scroll down to <strong>Custom instructions</strong> and click the <strong>Edit</strong> next to <strong>ChatGPT</strong> (not the one next to Codex).</p>
<p>Paste this into <strong>Custom instructions</strong>. ${CHATGPT_REPLACE_OLDER}</p>
<p class="muted">${escapeHtml(WRITTEN_FOR("ChatGPT"))}</p>
${copyBox("cp-instructions-chatgpt", CHATGPT_INSTRUCTIONS, "instructions for ChatGPT", true)}`,
      fold: why(
        `<p class="muted">Without these instructions, ChatGPT uses Counterparts only when you name it (start a message with <strong>@${CONNECTOR_NAME}</strong>). ChatGPT&rsquo;s own memory stays on; the two work side by side, and it says which one an answer came from.</p>`,
      ),
    },
    {
      title: CHATGPT_ALLOW_STEP.title,
      // GAUNTLET-R2 (12-19, item 1; round 1c): under ChatGPT's default permission ("Allow low-risk") a first chat showed
      // 8 "Allow ChatGPT to use Counterparts?" cards (saves and the chapter; reads never asked). claude.ai and Gemini
      // have this step; ChatGPT had none. After "Tell ChatGPT" so FIN1's step after Allow (`STEPS_AFTER_ALLOW`) is unchanged.
      body: `<p>${CHATGPT_ALLOW_STEP.body}</p>`,
      fold: why(`<p class="muted">${CHATGPT_ALLOW_STEP.why}</p>`),
    },
    {
      title: "Say hi",
      body: `<p>Start a new chat and say hi.</p>`,
      finish: `<a class="cp-button" href="${CHATGPT_NEW_CHAT}">Open ChatGPT and say hi</a>`,
    },
  ], "", from, ask);
}

/** Where Gemini's "Say hi" opens (the dashboard's home names the same address, `start.js`). */
const GEMINI_NEW_CHAT = "https://gemini.google.com/";

/*
 * GEMINI (beta, ACC1, 12-03): hosted connects from Gemini's web app since GM1/GM2 (the client is told apart by
 * Google's OAuth relay, `oauth.ts#isGeminiRelay`). The steps follow the coordinator's five-step list (12-03 brief), in
 * order, in this page's words; labelled beta because Google's menus for custom connectors are new. No plan or region claims:
 * none were checked. The welcome email's list of AIs is unchanged.
 * EXP1 (Mike / ROADMAP, 12-05; the site's GetStarted.tsx at 101968c): a sixth step sets the tools to Always allow
 * on Gemini's connectors page, word for word, in place of picking it tool by tool in the first chat; "Say hi" names
 * @Counterparts, since Gemini doesn't reach for it on its own yet. No instructions block for Gemini: one tried 12-05
 * didn't bring a wake.
 */
/** Where Gemini's tool permissions are set (EXP1). */
const GEMINI_CONNECTORS = "https://gemini.google.com/customize/connectors";
function geminiStepsHtml(mcp: string, from = 0, ask = false): string {
  return wizardHtml("gemini", "In Gemini (beta)", [
    {
      title: "Open Connectors",
      body: `<p>In <a href="${GEMINI_NEW_CHAT}"${OUT}>Gemini</a>, open <strong>Settings &gt; Personal Intelligence &gt; Connected Apps &gt; Connectors</strong>, then click <strong>+ Custom</strong>.</p>`,
      fold: why(`<p class="muted">Gemini support is a beta: Google&rsquo;s menus for this are new and may look different. If a step doesn&rsquo;t match, write to <a href="mailto:${FEEDBACK_EMAIL}">${FEEDBACK_EMAIL}</a>.</p>`, "Details"),
    },
    {
      title: "Paste the address",
      body: `<p>Paste this address:</p>
${copyBox("cp-mcp-gemini", mcp, "connector address for Gemini")}`,
    },
    {
      title: "Accept Google's warning",
      body: `<p>Tick the box that says you understand the risk, then go on.</p>`,
    },
    {
      title: "Sign in and allow",
      body: `<p>Sign in with your email if it asks, then click <strong>Allow</strong>.</p>
${COME_BACK}`,
    },
    {
      title: "Let Gemini use it without asking",
      body: `<p>Open <a href="${GEMINI_CONNECTORS}"${OUT}>gemini.google.com/customize/connectors</a>, scroll to ${CONNECTOR_NAME} at the bottom, and under <strong>App actions</strong> set each tool to <strong>Always allow</strong>, except <strong>${DELETE_TOOL}</strong>.</p>`,
      fold: why(`<p class="muted">Otherwise Gemini stops to ask before each tool. <strong>${DELETE_TOOL}</strong> keeps asking, so nothing is deleted without you.</p>`),
    },
    {
      title: "Say hi",
      body: `<p>Start a new chat and say hi, with <strong>@${CONNECTOR_NAME}</strong> in your message.</p>`,
      fold: why(`<p class="muted">Gemini doesn&rsquo;t reach for ${CONNECTOR_NAME} on its own yet, so mention <strong>@${CONNECTOR_NAME}</strong> when you want your memory in a chat.</p>`),
      finish: `<a class="cp-button" href="${GEMINI_NEW_CHAT}">Open Gemini and say hi</a>`,
    },
  ], "", from, ask);
}

/**
 * EM1: an emailed link to a section of /account (`#setup`, `#chatgpt`) keeps its section through a sign-in: the
 * browser keeps the fragment across the redirect to /login, and this puts it on `next` (`safeNext` keeps a short
 * lowercase one, for /account only). Text only: nothing of it reaches the page but the hidden field.
 */
const HASH_INTO_NEXT = `try{var h=location.hash,n=document.querySelector('input[name="next"]');if(n&&/^#[a-z][a-z-]{0,19}$/.test(h)&&n.value==="/account")n.value+=h}catch(e){}`;
/**
 * THE CHOICE (SU3, the second 12-02 walk, B; WARM2 tabs): which AI, at the top of the unconnected page. Plain links
 * to the two sections, so it works with no JavaScript; /account#setup and /account#chatgpt (the emails' links) land
 * on them. With the script, the tab shows its AI's steps only.
 */
/** The three AIs with a steps page, by their wizard's id, in the tabs' order. */
export type SetupHost = "setup" | "chatgpt" | "gemini";
export const SETUP_HOSTS: readonly SetupHost[] = ["setup", "chatgpt", "gemini"];
const CHOICE_LINKS: Record<SetupHost, string> = {
  setup: `<a href="#setup">claude.ai</a>`,
  chatgpt: `<a href="#chatgpt">ChatGPT</a>`,
  gemini: `<a href="#gemini">Gemini <span class="cp-beta">beta</span></a>`,
};
/** The tabs for these AIs (FIN1: the "Connect another AI" fold lists the others only), in the tabs' order. */
const choiceHtml = (hosts: readonly SetupHost[] = SETUP_HOSTS): string => `<nav class="cp-tabs" id="connect" aria-label="Which AI do you use?">${hosts.map((h) => CHOICE_LINKS[h]).join("")}</nav>`;
const CHOICE_HTML = choiceHtml();
/** These AIs' steps, in the tabs' order (default: all three). `ask`: the setup page's (`wizardHtml`). */
const connectSteps = (mcp: string, optionalStep = "", hosts: readonly SetupHost[] = SETUP_HOSTS, ask = false): string =>
  hosts.map((h) => (h === "setup" ? setupStepsHtml(mcp, optionalStep, 0, ask) : h === "chatgpt" ? chatgptStepsHtml(mcp, 0, ask) : geminiStepsHtml(mcp, 0, ask))).join("\n");
/**
 * WALK6: (runs before the wizard's script, so a "Downloaded" line it shows also keeps the optional step in view.)
 * The plugin's Download is a form post that answers with a file, so the page itself doesn't move and the key it
 * just made would not show in the list until a reload. The zip's answer carries a short-lived cookie (`PLUGIN_ZIP_COOKIE`,
 * not a secret, readable by the page: the usual way to know a download began); the page polls for it, then reloads and
 * says once that the file came. A refusal navigates the page away and ends the poll. The flag that makes the page say it
 * is set only once the zip's mark is seen, just before the reload, so a refused press (the limit, an expired form)
 * leaves none. No mark within thirty seconds: the page stays as it was, the button back.
 */
export const PLUGIN_ZIP_COOKIE = "cp_plugin_zip";
export const PLUGIN_SCRIPT = `(function(){var f=document.querySelector('form[action="/account/hooks-plugin"]');if(!f)return;var k="cp-plugin-dl",c="${PLUGIN_ZIP_COOKIE}",gone=c+"=; Path=/account; Max-Age=0",b=f.querySelector("button");try{var t=Number(sessionStorage.getItem(k));sessionStorage.removeItem(k);var m=document.getElementById("cp-plugin-said");if(t>0&&Date.now()-t<60000&&m){m.hidden=false;var d=m.closest("details");if(d)d.open=true}}catch(e){}function on(){if(b&&!b.hasAttribute("data-cap"))b.disabled=false}window.addEventListener("pageshow",function(e){if(e.persisted)on()});f.addEventListener("submit",function(){if(b)setTimeout(function(){b.disabled=true},0);document.cookie=gone;var n=0,w=setInterval(function(){n++;if(document.cookie.indexOf(c+"=1")>=0){clearInterval(w);document.cookie=gone;try{sessionStorage.setItem(k,String(Date.now()))}catch(e){}location.reload()}else if(n>100){clearInterval(w);on()}},300)})})()`;
/**
 * SU3 (H): a link to the closed "Your account" fold (/account#your-account, or any id in it) opens the fold, at load
 * and when the hash changes on the page. Browsers that open a <details> for a fragment by themselves do it without this.
 */
/** ONB 4: the account's part of the wizard's localStorage key: not the id itself, 12 hex of its sha256. */
export const wizardKey = (personId: string): string => createHash("sha256").update(`cp-wiz:${personId}`).digest("hex").slice(0, 12);
const OPEN_FOLD = `(function(){var o=function(){try{var t=location.hash.length>1&&document.getElementById(location.hash.slice(1)),f=t&&t.closest("details");if(f){f.open=true;t.scrollIntoView()}}catch(e){}};o();window.addEventListener("hashchange",o)})()`;
/**
 * THE WIZARD (WARM2, 3a): each AI's steps one at a time. "Done, next" opens the next and folds the last to its one
 * line with a tick; that line (a button to the keyboard too) opens it again. The tabs show one AI's steps: the
 * hash's (#chatgpt) or claude.ai's. No script: every step of both shows, as before.
 * WALK3 (4): on the setup page (any wizard outside `#connect-another`) the open step is kept in localStorage (`cp-wiz-setup:<who>`, `cp-wiz-chatgpt:<who>` since ONB 4, below),
 * so a reload opens where the person was; the tab already rides in the hash. The connected page's "Connect another
 * AI" wizards start at step 1 and clear the kept step: once an AI is connected it has done its job.
 * WALK4 (3, the 12-03 walk5): what is kept is the furthest step reached, apart from the open one, so opening a done
 * step again (to copy the address again) keeps the later ticks, and its "Done, next" goes back to the furthest step
 * (12-27: on the setup page, the step with the Allow asks again first; "Go on anyway" goes back there too).
 * Still per browser: a phone and a laptop each keep their own. Any wizard's id in the hash picks its tab.
 * ONB 4 (12-16, walk7 #7, walk8 #11): the kept step is per account too: its key is `cp-wiz-<id>:<who>`, `who` a short
 * hash of the person's id (`wizardKey`), so a second account in the same browser starts at step 1 (signing out
 * clears nothing, and couldn't: it's a POST and a redirect). The page drops the old key without `:<who>` and any other
 * account's, so one browser keeps one account's place.
 * FIN1 (12-11): a wizard with `data-from="N"` opens on step N at least, the steps before it done (the connected page
 * while no tool call has come: the AI is connected, its steps after Allow are left). The tabs act on the wizards their
 * links name only, so that wizard stands beside the "Connect another AI" fold's tabs without being hidden by them.
 * NO TICK FOR AN ALLOW NOBODY SAW (12-27): on the setup page the step with the Allow (the one holding `.cp-notyet`) is
 * passed without a tick (`cp-unseen`): its line stays, with its number. Nothing extra is kept for this: the server draws
 * that page only while nothing is connected, so there the step is never done, whatever is kept, an older page's value
 * too; once a connection is seen, FIN1's page draws it with its tick. The kept number is still the furthest step reached.
 */
export const wizardScript = (who: string): string => `(function(){var who=${JSON.stringify(who)},ws=[].slice.call(document.querySelectorAll(".cp-wiz"));ws.forEach(function(w){var s=[].slice.call(w.querySelectorAll(".cp-step"));w.classList.add("cp-js");var b="cp-wiz-"+w.id,k=b+":"+who,keep=!w.closest("#connect-another")&&!document.querySelector(".cp-dead"),far=0;try{for(var i=localStorage.length-1;i>=0;i--){var o=localStorage.key(i);if(o===b||(o&&o.indexOf(b+":")===0&&o!==k))localStorage.removeItem(o)}if(keep)far=Math.floor(Number(localStorage.getItem(k)))||0;else localStorage.removeItem(k)}catch(x){}if(!(far>=0&&far<s.length))far=0;var from=Math.floor(Number(w.getAttribute("data-from")))||0;if(from>far&&from<s.length)far=from;function show(i){if(i>far)far=i;w.classList.toggle("cp-reached",far>=s.length-1||!!w.querySelector("#cp-plugin-said:not([hidden])"));if(keep)try{localStorage.setItem(k,String(far))}catch(x){}s.forEach(function(e,j){var done=j<far&&j!==i;e.classList.toggle("cp-on",j===i);e.classList.toggle("cp-done",done);e.classList.toggle("cp-unseen",done&&!!e.querySelector(".cp-notyet"));var h=e.querySelector(".cp-step-h");if(done){h.setAttribute("tabindex","0");h.setAttribute("role","button");h.setAttribute("aria-expanded","false")}else{h.removeAttribute("role");h.removeAttribute("aria-expanded");if(j!==i)h.removeAttribute("tabindex")}})}s.forEach(function(e,j){var n=e.querySelector(".cp-next"),h=e.querySelector(".cp-step-h");if(n)n.addEventListener("click",function(){var to=Math.min(Math.max(j+1,far),s.length-1);show(to);var t=s[to]&&s[to].querySelector(".cp-step-h");if(t){t.setAttribute("tabindex","-1");t.focus()}});var again=function(){if(e.classList.contains("cp-done"))show(j)};h.addEventListener("click",again);h.addEventListener("keydown",function(k){if(k.key==="Enter"||k.key===" "){k.preventDefault();again()}})});show(far)});var t=document.querySelector(".cp-tabs");if(!t)return;var ids=[].slice.call(t.querySelectorAll("a")).map(function(a){return a.getAttribute("href").slice(1)}),tw=ws.filter(function(w){return ids.indexOf(w.id)>=0});if(tw.length<2)return;document.body.classList.add("cp-tabbed");function pick(id){tw.forEach(function(w){w.hidden=w.id!==id});[].slice.call(t.querySelectorAll("a")).forEach(function(a){if(a.getAttribute("href")==="#"+id)a.setAttribute("aria-current","page");else a.removeAttribute("aria-current")})}var at=function(){var h=location.hash.slice(1);return ids.indexOf(h)>=0?h:null};pick(at()||ids[0]);t.addEventListener("click",function(e){var a=e.target.closest&&e.target.closest("a");if(!a)return;e.preventDefault();pick(a.getAttribute("href").slice(1));try{history.replaceState(null,"",a.getAttribute("href"))}catch(x){}});window.addEventListener("hashchange",function(){var h=at();if(h)pick(h)})})()`;

/**
 * GAUNTLET-R1 (item 2, 12-19): THE SETUP PAGE NOTICES THE CONNECTION. The person opens ChatGPT (or claude.ai, Gemini)
 * in a new tab from step 1, clicks Allow there, and comes back to THIS tab, drawn before the Allow: it said "No AI is
 * connected right now" through every later step, since "Done, next" only moves the wizard. Now, when the tab comes back
 * into view or gets focus, when a "Done, next" is clicked, and every 5 seconds while it is in view (for 30 minutes at
 * most), the page asks /account/connected; at the first yes it reloads once, and the server draws FIN1's page
 * ("Connected to ChatGPT ✓", the steps after Allow). The kept step and the tab ride through the reload (localStorage
 * and the hash). Only on the setup page (nothing live); a failed ask changes nothing.
 * 12-27: "DONE, NEXT" WAITS FOR THE ANSWER on the step with the Allow (step 1; Gemini's step 4). It opened the next step
 * whatever the answer, so someone with nothing connected got a tick on every step and "say hi". Now a no keeps them on
 * the step, with a message and "Go on anyway"; a yes reloads, as above; no answer in 2 seconds, or a failed one, lets
 * them go on (without the tick: `wizardScript`). The press is caught before the wizard hears it and pressed again to go
 * on. A press while one waits is ignored, and so is any within 0.7 s of the message, so a double press doesn't ask twice.
 * The message opens above the button and the page scrolls by as much, so the button stays under the pointer: another
 * press there asks again, and never lands on "Go on anyway". A press while a timed ask is out takes that one's answer.
 * Not in the "Connect another AI" fold or on FIN1's page: the answer is about the person, not one AI, and there it is
 * always yes.
 */
export const CONNECTED_CHECK_SCRIPT = `(function(){if(!window.XMLHttpRequest)return;var busy=false,done=false,t0=Date.now(),want=null,shown=0,pass=false;function tell(no){var f=want;want=null;if(f)f(no)}function ask(){if(busy||done||document.visibilityState==="hidden")return;busy=true;var x=new XMLHttpRequest();x.open("GET","/account/connected");x.timeout=10000;x.setRequestHeader("Cache-Control","no-store");x.onloadend=function(){busy=false;var j=null;try{j=x.status===200?JSON.parse(x.responseText):null}catch(e){}if(done)return;if(j&&j.connected===true){done=true;want=null;location.reload()}else tell(!!j&&j.connected===false)};x.send()}document.addEventListener("visibilitychange",ask);window.addEventListener("focus",ask);document.addEventListener("click",function(e){var b=!pass&&e.target&&e.target.closest&&e.target.closest(".cp-next,.cp-anyway");if(!b)return;var s=b.closest(".cp-step"),n=s.querySelector(".cp-next"),m=s.querySelector(".cp-notyet");if(!m){ask();return}e.stopPropagation();if(want||Date.now()-shown<700)return;function hide(v){var y=n.getBoundingClientRect().top;m.hidden=v;window.scrollBy(0,n.getBoundingClientRect().top-y)}function on(){hide(true);pass=true;n.click();pass=false}if(b.className==="cp-anyway"){on();return}var f=want=function(no){if(!no){on();return}if(m.hidden)hide(false);shown=Date.now();var t=m.querySelector("p");t.blur();t.focus({preventScroll:true});m.scrollIntoView({block:"nearest"})};setTimeout(function(){if(want===f)tell(false)},2000);ask()},true);var w=setInterval(function(){if(Date.now()-t0>1800000){clearInterval(w);return}ask()},5000)})()`;

/** The readable download's line on /account (OWN1). */
export const READABLE_EXPORT_WORDS = "Or as readable files, one per memory, in one zip (not encrypted either): open them in any text editor.";
/** The longest a download's sending may take (OWN1): 100 MB at ~1 Mbit/s, with room. */
export const EXPORT_SEND_MS = 30 * 60 * 1000;
/**
 * The longest a download's reader may take nothing at all: then it is let go, and the file with it. Linux hands a slow
 * reader about 2 MB at a time, so one at 10 KB/s looks as if it took nothing for 197 s (measured).
 */
export const EXPORT_IDLE_MS = 5 * 60 * 1000;

/** UP1: the command the "Bring your local memory" section shows, to run on the person's computer. */
export const MOVE_UP_COMMAND = "counterparts export --move-up ~/my-memory";
/** UP1: what goes and what doesn't, under Details. */
export const MOVE_IN_DETAILS =
  "The file is your memory's database, not encrypted (this service has to read it), and it's checked before anything changes. What it replaces here is only the starter memories every new account begins with. Your conversations' raw text never leaves your computer. Folders come along as they are.";
/** The same two where one in use can be put together with it (`MoveIn#mayMerge`). Where it can't, the page promises neither. */
export const MOVE_IN_DETAILS_TOGETHER =
  "The file is your memory's database, not encrypted (this service has to read it), and it's checked before anything changes. What it replaces here is only the starter memories every new account begins with. If you've already saved memories here, you're asked first whether to put the two together, and you can undo that for up to a day. Your conversations' raw text never leaves your computer. Folders come along as they are.";
export const MOVE_IN_LEAD_APART =
  "Move the memory Counterparts keeps on your computer into this online one. It goes only into an online memory that is still empty, and the one on your computer stays as it is.";
/** What a computer sent and this memory couldn't take in yet: waiting for something else to arrive, or from a newer version. */
export const SYNC_WAITING_WORDS = (n: number, since: string): string =>
  `${n === 1 ? "One change" : `${String(n)} changes`} from your computers ${n === 1 ? "is" : "are"} waiting to be added to this memory, ${n === 1 ? "" : "the oldest "}since ${since}. ${n === 1 ? "It is" : "They are"} kept until then.`;
/** A computer that is signed in and hasn't joined: that waits for a yes on the computer itself. */
export const SYNC_NOT_YET_WORDS = "It isn't syncing yet. Nothing has been sent from it or to it.";
/** Clearing them (`/account/waiting`): said, asked once more, done. */
export const SYNC_CLEAR_WORDS = {
  link: (n: number, of: number): string => (n === of ? (n === 1 ? "Clear it" : "Clear them") : `Clear ${String(n)} of them`),
  title: "Clear what's waiting?",
  lead: (n: number, since: string): string =>
    `${n === 1 ? "One change" : `${String(n)} changes`} from your computers ${n === 1 ? "has" : "have"} been waiting to be added to this memory${n === 1 ? "" : ", the oldest"} since ${since}.`,
  connected: "A computer is still connected, and what they're waiting for may still come from it. Waiting is usually the better choice.",
  how: "Clearing them can't be undone. They're taken out of your online memory and never added to it. A computer that already has them keeps them. Anything that arrives after this page was shown stays.",
  kept: "Deletes, undos and changes with no words in them aren't cleared, and go on waiting.",
  button: (n: number): string => (n === 1 ? "Clear it for good" : `Clear these ${String(n)} for good`),
  keep: "Keep waiting",
  done: (n: number): string => (n === 0 ? "Nothing that was on that page is still waiting, so nothing was cleared." : `${n === 1 ? "One change was" : `${String(n)} changes were`} cleared.`),
  failed: "They couldn't be cleared just now. Nothing was changed. Try again in a minute.",
};
/** Taking a move-in that joined two memories back (`move-in-merge.ts`, a day at most). */
export const MOVE_IN_UNDO_WORDS = {
  offer: (until: string): string => `Your computer's memory and this one were put together. Until ${until} you can undo that: this memory goes back to how it was before, and keeps what you've said and deleted since.`,
  button: "Undo putting them together",
  syncing: "First disconnect the computer that syncs with it, in your connections, or it would bring the same things in again.",
} as const;
/** UP1: how many tries at moving a memory in one person gets an hour, whatever became of them. */
export const MOVE_IN_TRIES_PER_HOUR = 6;
/** Did the person choose to have the two memories put together? */
interface MoveInHow {
  readonly together: boolean;
}
export const MOVE_IN_TRIES_WORDS = "That's a lot of tries in one hour. Wait an hour and try again, or write to us. Nothing was changed.";
/** UP1: the door's answer to a request that isn't this page's own (no session, a wrong token, another origin). */
export const MOVE_IN_EXPIRED_WORDS = "This page has expired, or the request didn't come from it. Reload the page and try again. Nothing was changed.";
/**
 * UP1: the upload, from the page: the chosen file as the request body (XMLHttpRequest, for its progress), the CSRF
 * token in a header, the answer's sentence shown. Without JavaScript the form stays hidden and a line says why.
 * Where the online memory is in use already, the answer asks (`choose-together`), and a second button sends the file
 * again with that choice. Choosing another file takes the question back. Once the file is there, the page asks every
 * two seconds what is being done with it (`/account/import/doing`) and says so, until the upload's own answer.
 */
export const MOVE_IN_SCRIPT = `(function(){var f=document.getElementById("cp-move-in");if(!f)return;var n=document.getElementById("cp-move-in-noscript"),s=document.getElementById("cp-move-in-said"),i=f.querySelector("input[type=file]"),b=f.querySelector("button"),t=document.getElementById("cp-move-in-together")||document.createElement("button");f.hidden=false;if(n)n.hidden=true;var asking=null,out=false;function stop(){if(asking)clearInterval(asking);asking=null}function ask(){if(out)return;out=true;var mine=asking,q=new XMLHttpRequest();q.open("GET","/account/import/doing");q.timeout=10000;q.onloadend=function(){out=false;if(!asking||asking!==mine)return;try{var d=q.status===200?JSON.parse(q.responseText).words:null;if(d)s.textContent=d}catch(err){}};q.send()}function send(both){var file=i.files&&i.files[0];if(!file){s.textContent="Choose the file first.";return}b.disabled=true;t.hidden=true;s.textContent="Sending\u2026";var x=new XMLHttpRequest();x.open("POST","/account/import");x.setRequestHeader("Content-Type","application/octet-stream");x.setRequestHeader("X-CSRF-Token",f.getAttribute("data-csrf"));if(both)x.setRequestHeader("X-Put-Together","1");x.upload.onprogress=function(p){if(p.lengthComputable)s.textContent="Sending\u2026 "+Math.round(100*p.loaded/p.total)+"%"+(p.loaded===p.total?" Checking it\u2026":"")};x.upload.onload=function(){stop();asking=setInterval(ask,2000)};x.onload=function(){stop();var w;try{var a=JSON.parse(x.responseText);w=a.words;t.hidden=a.why!=="choose-together"}catch(err){w="Something went wrong. Nothing was changed."}s.textContent=w;b.disabled=false};x.onerror=function(){var there=asking;stop();s.textContent=there?"The connection dropped after your file had arrived, so this page can't say how it ended. It may still be going on: wait a few minutes, then reload this page.":"The upload stopped part way, so nothing was taken. Try again. Nothing was changed.";b.disabled=false};x.send(file)}f.addEventListener("submit",function(e){e.preventDefault();send(false)});t.addEventListener("click",function(){send(true)});i.addEventListener("change",function(){t.hidden=true})})()`;
/** Answer to a second readable download while one is being made (OWN1: one at a time per process). */
export const EXPORT_BUSY_WORDS = "Another download is being prepared; try again in a minute.";
/** The same answer when enough downloads are still being read by their readers. */
export const EXPORT_WAITING_WORDS = "Many downloads are under way right now; try again in a few minutes.";

/**
 * WHY THE CLICK (WARM1, finding 2): the emailed link's page for a new person. A link only opened (a mail
 * scanner, a preview) makes nothing; the press does, so the account is made by a person, once.
 */
/**
 * THE SAME-BROWSER PRESS (WARM2): the link page's own form (its one form) submitted on load, its button hidden so
 * it can't be pressed a second time while the first is on its way (review of #916: a timer brought it back on a
 * slow network, and a second press found the link spent). It comes back only if the page is shown again from the
 * browser's back/forward cache (Back), or after 15 seconds if the page is still here (a submit that hangs, e.g.
 * blocked by an extension): pressing it then, after a press that worked, finds the link spent and, signed in by
 * that press, goes on to the person's page (`usedLinkPerson`). Served only when the link's browser is this one
 * (`peekLink().sameBrowser`) and nobody else is signed in here.
 */
export const AUTO_CONTINUE_SCRIPT = `(function(){var f=document.querySelector('form[action="/login/link"]');if(!f)return;var b=f.querySelector("button");if(b){b.hidden=true;setTimeout(function(){b.hidden=false},15000)}window.addEventListener("pageshow",function(e){if(e.persisted&&b)b.hidden=false});f.submit()})()`;
export const ONE_MORE_CLICK_WORDS = "Opening the link doesn't make your account; pressing this button does, so an email scanner that opens links can't sign you up.";

/**
 * A CONNECT'S LINK OPENED SOMEWHERE ELSE (12-26): often the email app's own browser on a phone. The connect can only
 * finish where it started (the Allow page's cookie is there), and the email's code works only there; opening the link
 * spends neither. So this page has no sign-in button, whose press would use up the code, and "browser" isn't said.
 */
export const CONNECT_ELSEWHERE_WORDS = {
  heading: "Go back to where you started",
  lead: "To finish connecting your AI, return to the app or window where you started. Type the 6-digit code from our newest email there.",
  gone: "Can't find it? Start connecting again from your AI.",
  notYou: "Didn't ask for this? Close this page. Nothing has changed.",
  account: "Open your account here instead",
} as const;

/*
 * NO "FULL" (WARM2, Mike 12-03): sign-up never closes, so no page or email says hosted is full or sends anyone to
 * a waiting list. The spots only count (/spots) and alert (AL1).
 */

/** Who may read /spots from a browser: the site, nothing else (its www host redirects to this one). */
export const SPOTS_ORIGINS: readonly string[] = ["https://counterparts.ai"];
/** How long /spots's answer is kept, here and in a browser. */
export const SPOTS_CACHE_MS = 5_000;

// THE DELETE WORDS (R6, Mike 2026-10-27: plain and honest). DESIGN §5.2 and §5.4 say the same.
const DELETE_LATER_WORDS =
  "Deleting locks your account and your memory at once: every connected AI is disconnected, and your memory isn't read by us or any AI, shown or used. After 24 hours your memory, its backups and its key are erased, unless you sign in before then and keep your account. Download your memory first if you want a copy.";
/** The account page's delete section in view (WARM2): one line; the rest in its Details fold. */
const DELETE_LINE = "Your memory is locked at once and erased after 24 hours. Changed your mind? Sign in before then and keep it.";
const DELETE_NOW_WORDS = "your memory, its backups and its key are erased at once, and your account is closed. It can't be undone. A download that is still running stops, so let it finish first.";
const AFTER_ERASE_WORDS = "Your account email is purged from our encrypted account backups within 24 hours of the erase. Our hosting provider also keeps short-term snapshots of its disks for its own recovery, and rotates them on its own schedule.";
// HD1 shipped a chat's delete of one memory (EX1, 2026-11-04): the words follow
// its reply (`mcp/server-words.ts`) and the manual.
const FORGET_WORDS =
  "To delete a single memory, ask Claude: it's hidden at once and erased after 24 hours, and Claude can undo it before then.";
const KEEP_WORDS = "Keeping it brings your account and memory back as they were. Your connected AIs stay disconnected: connect them again from Claude.";
// The done pages' words, shared with their emails (R9) so the two say the same thing.
const LOCKED_WORDS = "Your account and memory are locked, every connected AI is disconnected, and you're signed out.";
// AR1 (Mike, 2026-11-10): what stays after the erase, and for how long (`accounts.ts#RETENTION_DAYS`).
const KEPT_A_YEAR_WORDS = "A record of the account's events, with no email and nothing of your memory, is kept for up to 12 months after the deletion, then erased too.";
const ERASED_WORDS = `Your memory, its backups and its key are erased, and your account is closed. Your account email is purged from our encrypted account backups within 24 hours. ${KEPT_A_YEAR_WORDS} Our hosting provider also keeps short-term snapshots of its disks for its own recovery, and rotates them on its own schedule.`;
const ERASING_WORDS = `Your account is closed. Part of the deletion didn't finish just now, so the server will keep retrying on its own until everything is gone. You don't need to do anything. Your account email is purged from our encrypted account backups within 24 hours of the deletion finishing. ${KEPT_A_YEAR_WORDS} Our hosting provider also keeps short-term snapshots of its disks for its own recovery, and rotates them on its own schedule.`;
const MAIL_ON_ITS_WAY = "An email with this is on its way to you.";

// THE BETA NOTE (G4, Mike 2026-11-06): his paragraph word for word, from
// ~/counterparts-notes/2026-11-04-checks/G4-beta-note.md, whose evidence notes
// tie each sentence to the code. On the account page, where sign-in lands.
// Change a sentence here only with him, and when the code behind it changes.
// AR1 (Mike, 2026-11-10): "(kept for 12 months, then erased)" added with the
// audit's 365-day limit (`accounts.ts#RETENTION_DAYS`); "invite code" became
// "which invite you used, if any (a reference, not the code)" to match /privacy/:
// the account keeps `people.invite_id`, and codes are stored only hashed.
const ISSUES_URL = "https://github.com/mlapeter/counterparts/issues";
// SU3 (12-02 second stranger walk, E): the contact line names the product's own address, which forwards to
// Mike, never a personal one (the same address the quota words give, `limits.ts#QUOTA_CONTACT`).
const FEEDBACK_EMAIL = "support@counterparts.ai";
/**
 * The note as the account page shows it (11-25, Mike: "a weird wall of text"): the
 * same sentences, word for word and in the same order, split only at sentence ends
 * into short paragraphs under their own heading at the foot of the page. The last
 * paragraph is the bug and contact line.
 */
const BETA_NOTE_PARAGRAPHS: readonly string[] = [
  "Hosted Counterparts is a free beta. We store what your AI writes through Counterparts' tools (your memories, their earlier versions, a journal, dreams, reflections and a self page) and your account details: your email, time zone, connected AIs, sign-in sessions, which invite you used, if any (a reference, not the code), and a record of account events (kept for 12 months, then erased).",
  "We also keep the day you last started a chat with Counterparts and the day you last used Counterparts' tools (just the dates), to tell quiet accounts from active ones and count them. If the link you signed up through carried it, we keep where you came from: a campaign tag, the referring site's address (no page or search terms) and the page you landed on. We keep no transcript of your chats.",
  "Our hosting provider encrypts its disks (AES-256 at rest), and backups of your memories that leave our server are encrypted with a key that belongs to your account. Our hosting provider also keeps short-term snapshots of its disks for its own recovery, and rotates them on its own schedule.",
  "Counterparts strips credentials (API keys, tokens, passwords) before a memory is saved. It does not remove email addresses, phone numbers or other contact details: those are kept if you or your AI save them, and you can forget any memory.",
  "When your AI saves a memory, it may note who the memory is about, and we keep a short record for each name. Those records are in your download and are erased when you delete your account. Deleting a single memory does not yet delete the record of a person it named; ask your AI to delete that record too.",
  "You can delete a single memory by asking your AI, and you can delete your whole account any time: it locks at once and is erased after 24 hours unless you keep it, or you can delete everything now. You can download your whole memory any time as one SQLite file (not encrypted: keep it somewhere safe).",
];
/**
 * GAUNTLET-R1 (12-19): the AI the account page's delete words name: "Claude" (as written) unless every live
 * connection we know for sure is ChatGPT's, or Gemini's. A ChatGPT-only account read "To delete a single memory, ask
 * Claude". Mixed, unknown or none: as written.
 */
export function aiNameOf(connections: readonly ConnectionView[]): "Claude" | "ChatGPT" | "Gemini" {
  const kinds = new Set(connections.filter((c) => c.active).map((c) => c.kind));
  if (kinds.size !== 1) return "Claude";
  return kinds.has("chatgpt") ? "ChatGPT" : kinds.has("gemini") ? "Gemini" : "Claude";
}
/** The words with the AI's name in place of "Claude" (unchanged for Claude). */
const naming = (words: string, ai: string): string => (ai === "Claude" ? words : words.replace(/\bClaude\b/g, ai));
// Mike's note stays word for word for every account (it changes only with him; last on 12-23); `aiNameOf` names the AI in the
// delete words only. GAUNTLET-R3 (12-20, item 2): round 2 read "what Claude writes" and "asking Claude" on a new
// ChatGPT-only account, so the note's two "Claude"s became "your AI" (as its fourth paragraph already says "you or
// your AI"); the same note for every account, no host named. An edit to Mike's words (#1061), an alternative to
// fix/beta-note-ai-name (#1055), which names the one connected AI instead.
const BETA_NOTE_HTML =
  BETA_NOTE_PARAGRAPHS.map((t) => `<p class="muted">${escapeHtml(t)}</p>`).join("\n") +
  `\n<p class="muted">${escapeHtml("Found a bug? Open an issue at ")}` +
  `<a href="${ISSUES_URL}">${ISSUES_URL}</a>` +
  escapeHtml(" (please don't paste memories into it). For anything else, write to ") +
  `<a href="mailto:${FEEDBACK_EMAIL}">${FEEDBACK_EMAIL}</a>.</p>`;

/** How the account page writes a connection's times: `2026-11-04 14:32` in the person's zone, or UTC when it has none (or an unknown one). */
export function connectionTimes(timeZone: string | null): { when: (t: number) => string; zoneName: string } {
  let zone = "UTC";
  if (timeZone !== null && timeZone.length > 0) {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone });
      zone = timeZone;
    } catch {
      /* an unknown zone: UTC */
    }
  }
  const f = new Intl.DateTimeFormat("en-US", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const when = (t: number): string => {
    const p = Object.fromEntries(f.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    return `${p["year"]}-${p["month"]}-${p["day"]} ${p["hour"]}:${p["minute"]}`;
  };
  return { when, zoneName: zone === "UTC" ? "in UTC" : `in your time zone (${zone})` };
}

/**
 * THE DELETE EMAILS (R9, Mike 2026-10-27): one at a delete (24 hours), one at
 * delete everything now. Plain text, the pages' own words. No link that carries
 * a token (the person signs in at the plain /login), no ids, nothing of the memory.
 */
export function deleteLaterMail(to: string, deadline: string, origin: string): { to: string; subject: string; text: string } {
  return {
    to,
    subject: "Your Counterparts account is set to be deleted",
    text: `Your Counterparts account was set to be deleted. Your account and memory are locked, and every connected AI is disconnected. After ${deadline} your memory, its backups and its key are erased. Until then your memory isn't read, shown or used.

Changed your mind? Sign in at ${origin}/login before then and click "Keep my account". Your connected AIs stay disconnected: you connect them again.

If it wasn't you, sign in and keep your account before then.
`,
  };
}

export function deleteNowMail(to: string, finished: boolean): { to: string; subject: string; text: string } {
  return finished
    ? { to, subject: "Your Counterparts account is deleted", text: `${ERASED_WORDS}\n\nThank you for trying Counterparts.\n` }
    : { to, subject: "Your Counterparts account is being deleted", text: `${ERASING_WORDS}\n` };
}

/** ACC1: the line at the top of /account while no connection works (none made, or every one signed out). */
export const NONE_CONNECTED_WORDS = "No AI is connected right now.";
/** ACC1: under the rows, once. */
export const DISCONNECT_WORDS = "Disconnect stops only that connection. Your memory stays.";
/** ACC1: when two rows share a name. */
export const SAME_NAME_WORDS = "We can't see which account each one belongs to; their dates tell them apart.";

/** Whether any connection still works (OB1's `active`): the account page, the landing and `dashboard.ts#aiFor` agree. */
export function anyLive(connections: readonly ConnectionView[]): boolean {
  return connections.some((c) => c.active);
}

/**
 * FIN1 (12-11): the step each wizard opens on once its AI is connected: the one after "Allow" (claude.ai and ChatGPT
 * allow in step 1, Gemini in step 4 of 6).
 */
export const STEPS_AFTER_ALLOW: Readonly<Record<SetupHost, number>> = { setup: 1, chatgpt: 1, gemini: 4 };
/** DIR1: under the steps while they're unfinished: the person says they're done, and the steps fold (`/account/setup-done`). */
export const SETUP_DONE_WORDS = { lead: "Done all of these? These steps fold away on their own once your AI starts using your memory, or now:", button: "I've done these" } as const;
/** The line at the top of /account while the setup steps are unfinished, and the dashboard's one-line banner. */
export const FINISH_SETUP_BANNER = "A few steps left to finish setup";

/**
 * FIN1 (12-11): CONNECTED, AND NO TOOL CALL YET. The funnel's "connected, no tool call" stage and the day-two nudge
 * (`funnel.ts`, `mail.ts`) say it by `people.last_seen_on`: a tool call's UTC day (`Accounts#noteSeen`, written by
 * `/mcp`'s `tools/call` and by a hooks-door wake), null until the first one. Here the connection must also be live
 * (ACC1's `anyLive`: a person whose every connection signed out has the steps, not this). The first call from any AI
 * ends it, a wake or not. Returns the AI they connected, for the page to open its steps: claude.ai, ChatGPT or
 * Gemini, the OLDEST live connection when there are several; null for anyone else, so a person with only Claude Code
 * or an app we don't know (no steps page) sees the connected page as before.
 */
export function unfinishedSetup(connections: readonly ConnectionView[], lastSeenOn: string | null): { readonly host: SetupHost; readonly client: string } | null {
  if (lastSeenOn !== null) return null;
  const hostOf = (c: ConnectionView): SetupHost | null => (c.kind === "chatgpt" ? "chatgpt" : c.kind === "gemini" ? "gemini" : c.kind === "claude" && c.client === "claude.ai" ? "setup" : null);
  const first = connections
    .filter((c) => c.active && hostOf(c) !== null)
    .sort((a, b) => a.createdAt - b.createdAt)[0];
  return first === undefined ? null : { host: hostOf(first)!, client: first.client };
}

/**
 * FIN1: only people made since `last_seen_on` was recorded can be told "no tool call yet" by it. It came in with #843
 * (merged 2026-11-17) and was back-filled from the last WAKE only, so an earlier real user who made other tool calls
 * and none since is null too, with a live grant. The deploy date isn't confirmed, so the cutoff is a week later than
 * the merge, in UTC: people made before it see the connected pages as they always did. Gated on the person (their
 * `created_at`), not the connection.
 */
export const LAST_SEEN_SINCE = Date.UTC(2026, 10, 24);

/** GAUNTLET-R1: the plugin block's fold for an account with no claude.ai connection. */
export const PLUGIN_FOLD_WORDS = "Use claude.ai too? Add the Counterparts plugin there";
/** Signed in here from a connect's go-back page ("Open your account here instead"): that used up the code, so the connect starts over. */
export const CONNECT_LEFT_FROM = "connect";
export const CONNECT_LEFT_WORDS = "Still connecting an AI? Go back to it and start connecting again.";
/** GAUNTLET-R1: the query a plain sign-up by someone already signed in lands with (`/account` or the dashboard). */
export const ALREADY_SIGNED_IN_FROM = "signed-in";
/** The words /account shows for it, before the "Signed in as" line it already has. */
export const ALREADY_SIGNED_IN_WORDS = "You're already signed in, so this is your account.";
/** `/account` (with any hash) or `/dashboard/` gets `?from=signed-in`; anything else (an Allow page, a section link with a query) is left alone. */
export function alreadySignedInTarget(to: string): string {
  const m = /^(\/account|\/dashboard\/)(#[a-z][a-z-]{0,19})?$/.exec(to);
  return m === null ? to : `${m[1]!}?from=${ALREADY_SIGNED_IN_FROM}${m[2] ?? ""}`;
}

/**
 * DIR1 (2026-12-20, the directory arrival): for accounts made once this code runs on the server
 * (`Accounts#setupRuleSince`, written at the app's first start with it), the steps stay until the first `remember`
 * lands or the person presses "Done" on them (`Accounts#setupDone`), not until any tool call: a lone wake can come
 * before Always allow and the instructions are done, and a directory user never saw the steps at all. Accounts made
 * before it keep FIN1's rule (any tool call), so nobody already in use sees the steps come back; so do accounts older
 * than the audit's retention, whose `setup.done` row may be gone.
 */
const SETUP_DONE_KEPT_MS = 300 * 24 * 60 * 60 * 1000;

/**
 * Has this person finished setup, whatever is connected? The person's half of `unfinishedSetupOf`, also read by the page
 * after Allow (`oauth.ts`), where the new connection has no token yet. An unknown person counts as finished (no steps).
 */
export function setupFinished(accounts: Pick<Accounts, "person" | "lastSeenOn" | "setupDone" | "setupRuleSince">, personId: string, now: number = Date.now()): boolean {
  const person = accounts.person(personId);
  if (person === null || person.createdAt < LAST_SEEN_SINCE) return true;
  const since = accounts.setupRuleSince();
  // FIN1's rule (any tool call), and the person's own "I've done these" too, so the button works for them as well.
  if (since === null || person.createdAt < since || now - person.createdAt > SETUP_DONE_KEPT_MS) return accounts.lastSeenOn(personId) !== null || accounts.setupDone(personId);
  return accounts.setupDone(personId);
}

/** The one door to `unfinishedSetup` for the account page, the dashboard and the sign-in landing: the person's own facts included. */
export function unfinishedSetupOf(accounts: Pick<Accounts, "person" | "lastSeenOn" | "setupDone" | "setupRuleSince">, personId: string, connections: readonly ConnectionView[], now: number = Date.now()): ReturnType<typeof unfinishedSetup> {
  return setupFinished(accounts, personId, now) ? null : unfinishedSetup(connections, null);
}

/**
 * MV1 (12-14): nothing was ever connected here, as far as we can tell: no connection at all (live or signed out) and
 * no tool call ever (`last_seen_on`, FIN1's fact). A memory moved in from a computer (UP1) holds memories with no AI
 * ever connected, so the count alone can't say "connect it again". "Again" needs evidence; with none (someone made
 * before `LAST_SEEN_SINCE` whose every connection went, too), it's the first connect, which the /account steps fit
 * either way. A disconnect deletes its grant, so a returning person's evidence is their `last_seen_on`.
 */
export function neverConnectedOf(accounts: Pick<Accounts, "lastSeenOn">, personId: string, connections: readonly ConnectionView[]): boolean {
  return connections.length === 0 && accounts.lastSeenOn(personId) === null;
}

/** ACC1: live first, then the most recently used (never used last), then the newest. */
export function sortConnections(connections: readonly ConnectionView[]): ConnectionView[] {
  return [...connections].sort((a, b) => Number(b.active) - Number(a.active) || (b.lastUsedAt ?? -1) - (a.lastUsedAt ?? -1) || b.createdAt - a.createdAt);
}

/** The steps a signed-out row's "connect again" goes to: its AI's, or the choice of AI when we don't know it. */
function stepFor(c: ConnectionView): string {
  if (c.kind === "chatgpt" || c.kind === "gemini") return c.kind;
  return c.client === "claude.ai" ? "setup" : "connect";
}

/**
 * ACC2 (12-04): how a signed-out connection is mended where it lives, after "connect again" (the full steps). claude.ai:
 * Plugins first (claude.ai/plugins, its row says "Sign-in expired" with Reconnect), the older Customize > Connectors
 * menu as the fallback. ChatGPT, as Mike clicked it on 12-04 (~/counterparts-notes/2026-12-04-chatgpt-ui-steps.md):
 * Settings > Integrations > Plugins, Counterparts, Reconnect; its sign-in opens in a new tab. Others: the steps alone.
 */
export const RECONNECT_CLAUDE_HTML = `In claude.ai, open <a href="https://claude.ai/plugins"${OUT}>claude.ai/plugins</a> and click <strong>Reconnect</strong> beside ${CONNECTOR_NAME} (no Plugins page? It&rsquo;s under <strong>Customize &gt; Connectors</strong>).`;
export const RECONNECT_CHATGPT_HTML = `In ChatGPT, open <strong>Settings &gt; Integrations &gt; Plugins</strong>, then <strong>${CONNECTOR_NAME} &gt; Reconnect</strong>. The sign-in opens in a new tab.`;
function reconnectFor(c: ConnectionView): string {
  if (c.kind === "chatgpt") return `. ${RECONNECT_CHATGPT_HTML}`;
  return c.client === "claude.ai" ? `. ${RECONNECT_CLAUDE_HTML}` : "";
}

export function accountPages(opts: PagesOptions): Pages {
  const names = cookieNames(opts.publicOrigin);
  const csrf = opts.csrf ?? new Csrf();
  const now = opts.now ?? ((): number => Date.now());
  const perIp = new RateLimit(20, 60 * 60 * 1000, now);
  const perEmail = new RateLimit(5, 60 * 60 * 1000, now);
  const codePerIp = new RateLimit(CODE_LIMITS.perIpHour, 60 * 60 * 1000, now);
  // UP1: a move-in's checks and migration run on the event loop every tenant shares, so tries are counted per person.
  const moveInPerPerson = new RateLimit(MOVE_IN_TRIES_PER_HOUR, 60 * 60 * 1000, now);
  const codePerEmail = new RateLimit(CODE_LIMITS.perEmailHour, 60 * 60 * 1000, now);
  const codePerEmailDay = new RateLimit(CODE_LIMITS.perEmailDay, 24 * 60 * 60 * 1000, now);
  /**
   * The code box's caps; a full one, or any error taking one, refuses the try (fails closed). The IP's is taken
   * for every try; the address's two only once `useCode` knows this browser's ask emailed that address (it
   * catches a throw there).
   */
  const codeIpAllowed = (ip: string): boolean => {
    try {
      return codePerIp.take(ip);
    } catch {
      return false;
    }
  };
  const codeAddressAllowed = (email: string): boolean => {
    const hour = codePerEmail.take(email);
    const day = codePerEmailDay.take(email);
    return hour && day;
  };

  const browserOf = (req: IncomingMessage, res: ServerResponse): string => {
    const have = parseCookies(req).get(names.browser);
    if (have !== undefined && /^[A-Za-z0-9_-]{32,64}$/.test(have)) return have;
    const fresh = randomBytes(32).toString("base64url");
    const prev = res.getHeader("Set-Cookie");
    const list = prev === undefined ? [] : Array.isArray(prev) ? prev.map(String) : [String(prev)];
    res.setHeader("Set-Cookie", [...list, cookie(names.browser, fresh, { secure: names.secure, maxAgeS: BROWSER_MAX_AGE_S })]);
    // Visible to the rest of this request as if it had arrived with it.
    req.headers["cookie"] = `${req.headers["cookie"] ?? ""}; ${names.browser}=${fresh}`;
    return fresh;
  };

  const personOf = (req: IncomingMessage): string | null => opts.accounts.sessionPerson(parseCookies(req).get(names.session) ?? null);
  /** ACC2: names the pending sign-in this browser switched out of (`signOut`'s `switchedFrom`), for the sign-in form's line. */
  const switchCookie = names.secure ? "__Host-cp_switch" : "cp_switch";
  const signOut = (req: IncomingMessage, res: ServerResponse, switchedFrom?: string): void => {
    opts.accounts.endSession(parseCookies(req).get(names.session) ?? null);
    const prev = res.getHeader("Set-Cookie");
    const list = prev === undefined ? [] : Array.isArray(prev) ? prev.map(String) : [String(prev)];
    const marks = switchedFrom === undefined ? [] : [cookie(switchCookie, switchedFrom, { secure: names.secure, maxAgeS: SWITCH_MAX_AGE_S })];
    res.setHeader("Set-Cookie", [...list, cookie(names.session, "", { secure: names.secure, maxAgeS: 0 }), ...marks]);
  };
  /** A signed-in person whose delete is pending (R6): served the pending page, keep, and delete now, and nothing else. */
  const pendingOf = (req: IncomingMessage): string | null => opts.accounts.sessionPendingDelete(parseCookies(req).get(names.session) ?? null);

  // /spots's answer, kept SPOTS_CACHE_MS so a busy site page costs one read a few seconds.
  let spotsCache: { at: number; body: string } | null = null;
  const spotsBody = (): string => {
    if (spotsCache !== null && now() - spotsCache.at < SPOTS_CACHE_MS) return spotsCache.body;
    // The public window (`accounts.ts#publicSpots`), not the hard total: `open` is still the hard one.
    const { left, open } = publicSpots(opts.accounts.spots());
    spotsCache = { at: now(), body: `${JSON.stringify({ left, open })}\n` };
    return spotsCache.body;
  };
  const spotsOrigins = opts.spotsOrigins ?? SPOTS_ORIGINS;

  /**
   * THE HEADING (leak 5 of the 11-25 funnel walk): "Sign up or sign in" for a
   * browser with no session cookie, or one that came with where-from fields (the
   * site's door); "Sign in to Counterparts" for one with a (stale) session cookie
   * and nothing else. Chosen by the request alone, never by an address (§12).
   */
  const signUpHeading = (req: IncomingMessage, from: Attribution): boolean =>
    !parseCookies(req).has(names.session) || from.source !== null || from.referrer !== null || from.landing !== null;

  const codeFieldShown = (asked: boolean, next: string): boolean => asked || next.startsWith("/oauth/");
  const loginForm = (res: ServerResponse, browser: string, next: string, status = 200, notice = "", from: Attribution = NO_ATTRIBUTION, typed = "", signUp = true, codeField = false): void => {
    const nonce = randomBytes(16).toString("base64");
    // WARM2 (01/01b, Mike 12-03): a heading, one line, the email box and the button. The code's box (an invite code, or
    // a reviewer's, DIR1, RUNBOOK §9) shows at /login?invite=1 and on a sign-in in the middle of connecting an AI
    // (`next` an /oauth/ page: a directory reviewer comes that way). Elsewhere it isn't shown.
    // 12-22: it was a closed fold there, so nobody without a code would think they need one; a reviewer could miss it.
    // Now it's in view BELOW the email's own button, with its own "Continue": the email way is finished before the box
    // is reached. Both buttons post the one form, so either works with or without a code, and Enter does too.
    page(res, status, {
      title: signUp ? "Sign up or sign in" : "Sign in",
      nonce,
      body: `${sceneHtml(nonce, "hello")}
<div class="cp-hero">
<h1>${signUp ? "Sign up or sign in" : "Sign in to Counterparts"}</h1>
<p class="muted">${escapeHtml(SIGN_UP_LINE)}</p>
${
  signUp && from.source !== "demo" && !next.startsWith("/oauth/") && notice.length === 0
    ? `<p class="muted">${escapeHtml(SIGN_UP_NEXT)}</p>
<p class="muted">${escapeHtml(SIGN_UP_CLAUDE_CODE.lead)} <a href="${SIGN_UP_CLAUDE_CODE.href}" rel="noopener">${escapeHtml(SIGN_UP_CLAUDE_CODE.link)}</a> &rarr;</p>
`
    : signUp && from.source === "demo" && !next.startsWith("/oauth/") && (notice.length === 0 || notice === DEMO_KEEP_LOGIN_WORDS)
      ? `<p class="muted">${escapeHtml(SIGN_UP_FREE)}</p>
`
      : ""
}</div>
${notice.length > 0 ? `<p>${escapeHtml(notice)}</p>` : ""}
<form method="post" action="/login">
<input type="hidden" name="csrf" value="${escapeHtml(csrf.token(browser))}">
<input type="hidden" name="next" value="${escapeHtml(next)}">
<input type="hidden" name="tz" id="tz" value="">
${from.source === null ? "" : `<input type="hidden" name="r" value="${escapeHtml(from.source)}">\n`}${from.referrer === null ? "" : `<input type="hidden" name="ref" value="${escapeHtml(from.referrer)}">\n`}${from.landing === null ? "" : `<input type="hidden" name="land" value="${escapeHtml(from.landing)}">\n`}<label>Email<br><input type="email" name="email" required autocomplete="email"${typed.length > 0 ? ` value="${escapeHtml(typed)}"` : ""}></label><br>
<button type="submit">Email me a link</button>
${
  codeField
    ? `<div class="cp-code">
<label>Password or invite code <span class="muted">(only if someone gave you one)</span><br><input type="text" name="invite" autocomplete="off"></label>
<button type="submit">Continue</button>
</div>
`
    : ""
}</form>
<p class="muted"><a href="${PRIVACY_URL}">Privacy: what we keep</a></p>
<script nonce="${nonce}">try{document.getElementById("tz").value=Intl.DateTimeFormat().resolvedOptions().timeZone}catch(e){}${HASH_INTO_NEXT}</script>`,
    });
  };

  const downloads = opts.downloads ?? new Downloads();
  const message = (res: ServerResponse, status: number, title: string, words: string, link?: { href: string; text: string }): void => {
    page(res, status, {
      title,
      body: `<h1>${escapeHtml(title)}</h1><p>${escapeHtml(words)}</p>${link === undefined ? "" : `<p><a href="${escapeHtml(link.href)}">${escapeHtml(link.text)}</a></p>`}`,
    });
  };
  /**
   * The page after "Email me a link" (LP1: the warm look, with the fox). `lead` is the words in view, already
   * escaped; WARM2 (Mike 12-03) keeps them to a line or two and puts the rest in a Details fold under the box.
   * THE CODE BOX (PR B) under them, the same for every ask, sent or not: the address as typed (normalized), and
   * `next`, ride in hidden fields to `POST /login/code`.
   */
  /*
   * WALK3 (1): under the box, "Send again" (a quiet button
   * posting the same `POST /login`, so its per-IP and per-address limits and the hourly email cap apply as to any
   * ask; the where-from fields and the time zone ride along, so a sign-up finished by the second email keeps them)
   * and "Wrong address?" (the form again). `again: false` leaves Send again out (just refused for too many).
   */
  const sentPage = (res: ServerResponse, lead: string, box: { browser: string; email: string; next: string; from?: Attribution; invite?: string }, status = 200, details: string = SENT_WORDS_OPEN, again = true, codeBox = true): void => {
    const nonce = randomBytes(16).toString("base64");
    const token = escapeHtml(csrf.token(box.browser));
    const from = box.from ?? NO_ATTRIBUTION;
    const connect = box.next.startsWith("/oauth/");
    // A live invite code the ask carried rides on Send again (review of #923). Anything else typed in that box, which
    // may be a real password, is never written back into the page: it gets `codeMissedHtml` instead. Wrong address?
    // opens the form with the code's box (`invite=1`) either way, rather than put the code in a URL.
    const typed = (box.invite ?? "").trim();
    const invite = opts.accounts.isLiveInvite(typed) ? typed : "";
    const hidden = (name: string, value: string | null): string => (value === null ? "" : `<input type="hidden" name="${name}" value="${escapeHtml(value)}">\n`);
    // Back to the form with where they came from, so a mistyped sign-up keeps its source (GET /login reads these).
    const back = new URLSearchParams({ next: box.next });
    if (typed.length > 0) back.set("invite", "1");
    if (from.source !== null) back.set("r", from.source);
    if (from.referrer !== null) back.set("ref", from.referrer);
    if (from.landing !== null) back.set("land", from.landing);
    const backTo = `/login?${back.toString()}`;
    const wrong = `<a href="${escapeHtml(backTo)}">Wrong address?</a>`;
    const missed = typed.length > 0 && invite.length === 0 ? `\n${codeMissedHtml(backTo)}` : "";
    const resend =
      box.email.length === 0
        ? `<p class="muted">${wrong}</p>`
        : again
          ? `<form method="post" action="/login" class="cp-again">
${hidden("csrf", csrf.token(box.browser))}${hidden("next", box.next)}${hidden("email", box.email)}${hidden("again", "1")}<input type="hidden" name="tz" id="tz-again" value="">
${hidden("r", from.source)}${hidden("ref", from.referrer)}${hidden("land", from.landing)}${invite.length > 0 ? hidden("invite", invite) : ""}<button type="submit">Send again</button> ${wrong}
</form>
<script nonce="${nonce}">try{document.getElementById("tz-again").value=Intl.DateTimeFormat().resolvedOptions().timeZone}catch(e){}</script>`
          : `<p class="muted">${wrong}</p>`;
    const codeForm = `${
      codeBox
        ? `<form method="post" action="/login/code">
<input type="hidden" name="csrf" value="${token}">
<input type="hidden" name="email" value="${escapeHtml(box.email)}">
<input type="hidden" name="next" value="${escapeHtml(box.next)}">
<label>The 6-digit code from the email<br><input type="text" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" maxlength="7" required></label>
<button type="submit">Sign in with the code</button>
</form>
`
        : ""
    }${resend}
${why(`<p class="muted">${escapeHtml(!connect ? details : details === SENT_WORDS_OPEN ? SENT_WORDS_CONNECT : details === SENT_WORDS_BUSY ? SENT_WORDS_BUSY_CONNECT : details)}</p>\n<p class="muted">${escapeHtml(!connect ? CODE_HERE_WORDS : codeBox ? CODE_HERE_CONNECT_WORDS : LINK_HERE_CONNECT_WORDS)}</p>`, "Details")}`;
    page(res, status, { title: "Check your email", nonce, body: `${foxHtml(nonce)}\n<h1>Check your email</h1>\n${lead}${missed}\n<p class="muted">${escapeHtml(SPAM_FOLDER_WORDS)}</p>\n${codeForm}` });
  };

  /**
   * WHERE A SIGN-IN LANDS (WARM2, 06): someone with a connected AI goes to the dashboard, the page they come back
   * for; the account page is its settings, one link away. Only for the bare default (`/account`): a section of it
   * (`#setup`, from an email), an Allow page and the dashboard itself go where they asked.
   * Nothing connected yet: the account page, whose setup steps are their next step.
   */
  /**
   * A SPENT LINK, OPENED OR PRESSED BY ITS OWN PERSON (WARM2 review of #916): a link preview (iOS long-press, a
   * browser's peek) or a racing second press spent it, and this browser is already signed in as the person it
   * signed in. They go on to their page, as the press would have sent them, instead of "That link can't be used".
   * Anyone else (signed out, or signed in as someone else) still gets the 400: this signs no one in.
   */
  const spentByThem = async (req: IncomingMessage, res: ServerResponse, reason: string, token: string, rawNext: string | null): Promise<boolean> => {
    if (reason !== "used" || token.length < 16 || token.length > 128) return false;
    const current = personOf(req);
    if (current === null || current !== opts.accounts.usedLinkPerson(token)) return false;
    redirect(res, await landing(current, safeNext(rawNext)));
    return true;
  };
  /** Say why a sign-in stopped, only when it was part of connecting an AI. `next` is what the form or link carried. */
  const connectRefused = (next: string | null | undefined, reason: Reason): void => {
    const uid = /^\/oauth\/allow\/([A-Za-z0-9_-]{8,64})$/.exec(safeNext(next))?.[1];
    if (uid !== undefined) opts.onConnectSignInRefused?.(uid, reason);
  };
  /** The page for a connect's link opened where the connect didn't start (`CONNECT_ELSEWHERE_WORDS`). Signs no one in, spends nothing. */
  const connectElsewhere = (req: IncomingMessage, res: ServerResponse, token: string, email: string, next: string): void => {
    connectRefused(next, "link-elsewhere");
    const w = CONNECT_ELSEWHERE_WORDS;
    const current = personOf(req);
    // Someone who does want in here gets the link's ordinary page, its question and its button (whose press uses up the
    // code, as ever), or their account if this is already theirs.
    const account = current !== null && opts.accounts.person(current)?.email === email ? "/account" : `/login/link?${new URLSearchParams({ token, next: `/account?from=${CONNECT_LEFT_FROM}` }).toString()}`;
    const nonce = randomBytes(16).toString("base64");
    page(res, 200, {
      title: w.heading,
      nonce,
      body: `${foxHtml(nonce)}\n<h1>${escapeHtml(w.heading)}</h1>\n<p>${escapeHtml(w.lead)}</p>\n<p>${escapeHtml(w.gone)}</p>\n<p class="muted">${escapeHtml(w.notYou)}</p>\n<p class="muted"><a href="${escapeHtml(account)}">${escapeHtml(w.account)}</a></p>`,
    });
  };
  const landing = async (personId: string, next: string): Promise<string> => {
    if (next !== "/account" || opts.connections === undefined) return next;
    try {
      const connections = await opts.connections.list(personId);
      // FIN1: setup unfinished (connected, no tool call yet): the account page, where its steps are, not the dashboard.
      return anyLive(connections) && unfinishedSetupOf(opts.accounts, personId, connections) === null ? "/dashboard/" : next;
    } catch {
      return next;
    }
  };

  /** DEMO D2: the demo visitor this browser is keeping, or null; never a throw on the sign-in page's way. */
  const keepOf = (req: IncomingMessage): string | null => {
    try {
      return opts.keep?.pending(req) ?? null;
    } catch {
      return null;
    }
  };

  /** Signed in by a link's press or a code: the sign-up's hooks, one session for this browser, and on to `next`. */
  const signIn = async (req: IncomingMessage, res: ServerResponse, used: { personId: string; created: boolean; linkId?: string }, next: string): Promise<void> => {
    if (used.created) {
      try {
        opts.onCreated?.(used.personId);
      } catch {
        /* a note, not a gate */
      }
      try {
        if (opts.onWelcome !== undefined) {
          // DIR3: a sign-up made inside a claude.ai connect (`next` is its Allow page) may be a directory arrival.
          const uid = /^\/oauth\/allow\/([^/?#]+)/.exec(next)?.[1];
          const claudeAiConnect = uid === undefined ? false : ((await opts.pendingClaudeAi?.(uid).catch(() => false)) ?? false);
          opts.onWelcome(used.personId, { claudeAiConnect });
        }
      } catch {
        /* an email, not a gate */
      }
    }
    if (used.created && opts.onSignup !== undefined) {
      const storeId = opts.accounts.person(used.personId)?.storeId ?? null;
      if (storeId !== null) {
        // Start-up's `ensureAll` finishes whatever fails here.
        await opts.onSignup(used.personId, storeId).catch(() => opts.accounts.audit(used.personId, storeId, "signup.backup.failed", null));
      }
    }
    // DEMO D2: a link tied to a demo's "Keep this one". After the sign-up's own hooks (its store's key and backup), so
    // the memories land in a store that is backed up. The account page says what happened.
    let kept: KeepOutcome | null = null;
    if (opts.keep !== undefined && used.linkId !== undefined) {
      try {
        kept = await opts.keep.finish(req, used.linkId, used.personId, used.created);
      } catch {
        // Never a demo line for a sign-in whose link may have nothing to do with the demo.
        kept = null;
      }
    }
    // A session this browser already carried ends here: one browser, one session row.
    opts.accounts.endSession(parseCookies(req).get(names.session) ?? null);
    const session = opts.accounts.startSession(used.personId);
    // The line rides the account page; a sign-in headed elsewhere (an OAuth Allow page) keeps going there.
    redirect(res, kept !== null && next === "/account" ? `/account?from=demo-${kept}` : await landing(used.personId, next), { "Set-Cookie": cookie(names.session, session, { secure: names.secure, maxAgeS: SESSION_MAX_AGE_S }) });
  };

  /**
   * THE PENDING PAGE (R6): the whole account page of a person whose delete is
   * pending. When the erase happens, keep the account, or delete everything now.
   * Nothing of the memory or the connections is shown. WARM2 (10): one line and
   * Keep; the rest, and delete now, in a Details fold.
   */
  const pendingPage = (res: ServerResponse, browser: string, personId: string): void => {
    const person = opts.accounts.person(personId);
    const at = person?.deleteAfter ?? now();
    const when = escapeHtml(deadlineWords(at, person?.timeZone ?? null));
    const short = escapeHtml(shortDeadline(at, person?.timeZone ?? null));
    const token = escapeHtml(csrf.token(browser, personId));
    const due = at <= now();
    const deleteNow =
      opts.deleteAccount === undefined
        ? ""
        : `<form method="post" action="/account/delete"><input type="hidden" name="csrf" value="${token}"><input type="hidden" name="when" value="now">
<p class="muted">Or delete everything now, instead of waiting until ${when}: ${escapeHtml(DELETE_NOW_WORDS)} ${escapeHtml(AFTER_ERASE_WORDS)}</p>
<label>Type your email address to confirm<br><input type="email" name="confirm" autocomplete="off"></label>
<button type="submit">Delete everything now</button></form>`;
    page(res, 200, {
      title: "Set to be deleted",
      body: `<h1>Your account is set to be deleted</h1>
${
  due
    ? `<p>The time to keep it has passed (${when}). Your memory, its backups and its key are being erased now.</p>`
    : `<p>Your memory will be erased on <strong>${short}</strong>. Changed your mind? Keep it.</p>
${
  opts.keepAccount === undefined
    ? ""
    : `<form method="post" action="/account/keep"><input type="hidden" name="csrf" value="${token}"><button type="submit">Keep my account</button></form>`
}
${why(`<p class="muted">Your account and memory are locked until then: your memory isn't read by us or any AI, shown or used. After ${when} your memory, its backups and its key are erased.</p>${opts.keepAccount === undefined ? "" : `\n<p class="muted">${escapeHtml(KEEP_WORDS)}</p>`}\n${deleteNow}`, "Details")}`
}
<form method="post" action="/logout"><input type="hidden" name="csrf" value="${token}"><button type="submit">Sign out</button></form>`,
    });
  };

  const route: Route = async (req, res, url) => {
    const p = url.pathname;
    // The bare address (app.counterparts.ai/) goes where a sign-in lands (WARM2): the dashboard with an AI
    // connected, else the account page, which sends a signed-out visitor on to sign in.
    if (p === "/" && (req.method === "GET" || req.method === "HEAD")) {
      req.resume();
      const who = personOf(req);
      redirect(res, who === null ? "/account" : await landing(who, "/account"));
      return true;
    }
    if (p === "/spots" && (req.method === "GET" || req.method === "HEAD")) {
      // Public, for the site's "N spots left" (SU1). Nothing but the two fields.
      req.resume();
      const from = req.headers["origin"];
      const cors = typeof from === "string" && spotsOrigins.includes(from) ? { "Access-Control-Allow-Origin": from } : {};
      const body = spotsBody();
      res.writeHead(200, {
        "Content-Type": "application/json",
        "Cache-Control": `public, max-age=${String(Math.round(SPOTS_CACHE_MS / 1000))}`,
        "X-Content-Type-Options": "nosniff",
        Vary: "Origin",
        ...cors,
      });
      res.end(req.method === "HEAD" ? undefined : body);
      return true;
    }
    if (p === "/login" && req.method === "GET") {
      const browser = browserOf(req, res);
      // DEMO D2: a demo's "Keep this one" gets the form even here, so someone signed in to another account can keep it.
      const keeping = url.searchParams.get("keep") === "1" && keepOf(req) !== null;
      const signedIn = personOf(req);
      if (signedIn !== null && !keeping) {
        // GAUNTLET-R1 (round 1, 1c): someone already signed in who clicks "Sign up" used to land in that account with no
        // word. A plain sign-up or sign-in (no `next`, or `next` of /account or the dashboard) now carries
        // `?from=signed-in`, and the page it lands on says whose account this is. Mid-connect (an Allow page's `next`)
        // and every other `next` go on exactly as before.
        const raw = url.searchParams.get("next");
        const to = await landing(signedIn, safeNext(raw));
        // Only a plain arrival: no `next`, or one naming /account (a section of it) or the dashboard as is.
        const plain = raw === null || raw === "" || raw === "/dashboard/" || /^\/account(#[a-z][a-z-]{0,19})?$/.test(raw);
        redirect(res, plain ? alreadySignedInTarget(to) : to);
        return true;
      }
      if (pendingOf(req) !== null) {
        // Signed in, with a delete pending: the one page they have (an Allow page's `next` would only send them back here).
        redirect(res, "/account");
        return true;
      }
      // SA1: where this sign-up came from, as the site's link to this page says it (`r` or `utm_source`,
      // `ref`, `land`), cleaned; with no `ref`, the Referer's origin unless it is ours or the site's (the
      // site's own origin as the "first referrer" says nothing; the site passes the real one in `ref`).
      const q = url.searchParams;
      const referer = cleanReferrer(req.headers["referer"]);
      const ownReferer = referer !== null && (referer === new URL(opts.publicOrigin).origin || /^https?:\/\/([a-z0-9-]+\.)*counterparts\.ai(:\d+)?$/.test(referer));
      const from = cleanAttribution({ r: q.get("r"), utm_source: q.get("utm_source"), ref: q.get("ref") ?? (ownReferer ? null : referer), land: q.get("land") });
      const next = safeNext(q.get("next"));
      // ACC2: "Use a different email" on an Allow page lands here, signed out, with that page as `next`. The line names
      // the app as the Allow page does, looked up from the pending sign-in (never text from the URL), and only in the
      // browser that switched out of it (its `cp_switch` cookie names that sign-in): a link to this URL sent to someone
      // else shows them no app name an app chose for itself.
      const allowUid = /^\/oauth\/allow\/([A-Za-z0-9_-]+)$/.exec(next)?.[1];
      let notice = "";
      if (allowUid !== undefined && parseCookies(req).get(switchCookie) === allowUid) {
        const label = (await opts.pendingLabel?.(allowUid).catch(() => null)) ?? null;
        notice = label === null ? SWITCH_WORDS_ANY : switchWords(label);
      }
      // DEMO D2: a visitor who pressed "Keep this one" is told, before they type, what happens either way (the same
      // words for every address: nothing here says whether one has an account).
      if (notice === "" && keeping) notice = DEMO_KEEP_LOGIN_WORDS;
      loginForm(res, browser, next, 200, notice, from, "", signUpHeading(req, from), codeFieldShown(q.get("invite") === "1", next));
      return true;
    }
    if (p === "/login" && req.method === "POST") {
      const browser = parseCookies(req).get(names.browser);
      const form = await readForm(req);
      if (form === null || !sameOrigin(req, opts.publicOrigin) || !csrf.check(browser, form.get("csrf"))) {
        message(res, 403, "Start again", "This form expired or came from somewhere else. Open the sign-in page again.", { href: "/login", text: "Sign in" });
        connectRefused(form?.get("next"), "form-expired");
        return true;
      }
      const next = safeNext(form.get("next"));
      const email = (form.get("email") ?? "").trim().toLowerCase();
      if (!perIp.take(clientIp(req, opts.trustProxy ?? 0)) || (email.length > 0 && !perEmail.take(email))) {
        // WALK3 (1): an ask for an email (Send again, or the form) past a limit stays on the check-your-email page
        // and says so plainly, with the code box for the email that did come; no Send again there.
        // Send again carries an invite code too (review of #923), so a resend is told this way with or without one.
        const resend = form.get("again") === "1";
        if (email.length > 0 && (resend || (form.get("invite") ?? "").trim().length === 0)) {
          const from = cleanAttribution({ r: form.get("r"), ref: form.get("ref"), land: form.get("land") });
          sentPage(res, tooManyLead(email.slice(0, 320), resend), { browser: browser!, email: email.slice(0, 320), next, from, invite: form.get("invite") ?? "" }, 429, SENT_WORDS_OPEN, false);
          return true;
        }
        // A form that carried a code may have been a reviewer's sign-in, which sends no email (DIR1 review).
        message(res, 429, "Too many tries", (form.get("invite") ?? "").trim().length > 0 ? "Too many sign-in attempts in the last hour. Try again later." : "Too many sign-in emails asked for in the last hour. Try again later.", undefined);
        return true;
      }
      // A REVIEWER'S CODE (DIR1, 2026-11-10): typed in the code field beside the email of an account the
      // operator's `reviewer` command made, it signs this browser in now, with no email (a stranger
      // reviewing the directory listing has no mailbox of ours). One lookup by the code's hash for every
      // ask, so a code that isn't one costs what none costs and goes on below as an invite code would.
      const reviewer = opts.accounts.reviewerSignIn(form.get("email"), form.get("invite"));
      if (reviewer !== null) {
        opts.accounts.endSession(parseCookies(req).get(names.session) ?? null);
        const session = opts.accounts.startSession(reviewer);
        redirect(res, await landing(reviewer, next), { "Set-Cookie": cookie(names.session, session, { secure: names.secure, maxAgeS: SESSION_MAX_AGE_S }) });
        return true;
      }
      // The email cap (EC1), read before the ask, with nothing awaited between here and the ask, so it agrees
      // with the ask. Since WARM2 it applies whatever the spots say (sign-up never closes).
      const busy = opts.accounts.emailCap().reached;
      // DEMO D2: this browser's demo visitor pressed "Keep this one": a sign-up from here is the demo's, whatever the URL said.
      const keepFor = keepOf(req);
      const asked0 = cleanAttribution({ r: form.get("r"), ref: form.get("ref"), land: form.get("land") });
      const from: Attribution = keepFor === null ? asked0 : { ...asked0, source: "demo" };
      const asked = opts.accounts.requestLink({ email: form.get("email"), inviteCode: form.get("invite"), timeZone: form.get("tz"), browser: browser!, attribution: from });
      // Tied to the demo for as long as the link lives; the press finishes it (`signIn`). Every sent link, member or
      // not: the page reads the same either way.
      if (keepFor !== null && asked.send) {
        try {
          opts.keep?.bind(keepFor, asked.linkId, now() + LINK_MS);
        } catch {
          /* the sign-up goes on; its press finds no keep, and the demo stays */
        }
      }
      if (!asked.send && asked.reason === "bad-email") {
        // Said back with what was typed (escaped, and only to the browser that typed it), so a typo is fixed, not retyped.
        loginForm(res, browser!, next, 400, "That doesn't look like an email address — check it and try again.", from, (form.get("email") ?? "").slice(0, 320), signUpHeading(req, from), codeFieldShown(form.get("invite") !== null, next));
        return true;
      }
      if (asked.send) {
        const link = `${opts.publicOrigin}/login/link?token=${encodeURIComponent(asked.token)}&next=${encodeURIComponent(next)}`;
        const minutes = String(Math.round(LINK_MS / 60_000));
        // NOT awaited: a sent link and no link must take the same time to answer,
        // or the page would say who has an account by how long it took.
        // Styled HTML with its plain text beside it (OB1); the link, code and expiry are the same in both.
        void opts.mailer
          .send({ to: asked.to, ...signInMail({ signUp: asked.signUp, link, code: asked.code, minutes, connecting: next.startsWith("/oauth/"), ...(keepFor === null ? {} : { note: DEMO_KEEP_MAIL_WORDS }) }) })
          .catch(() => {
            opts.linkCounts?.mailFailed(asked.linkId);
            // The page says the same thing either way; the failure is the operator's to see.
            try {
              opts.accounts.audit(null, null, "mail.failed", null);
            } catch {
              /* a late failure on a closed or busy database is not an unhandled rejection */
            }
          });
        // Counted once this answer is out (`LinkCounts#asked`), so it can't be read from the answer's time.
        opts.linkCounts?.asked(asked.linkId, next.startsWith("/oauth/"));
      }
      // The box carries the address as typed and normalized, sent or not (a refused ask's box can never sign in).
      const box = { browser: browser!, email: email.slice(0, 320), next, from, invite: form.get("invite") ?? "" };
      // Busy (EC1): said in view, since a newcomer gets no link this hour; otherwise the one line and the fold. The
      // address is named in each (WALK3, 1); after Send again, the newest email is the one to use.
      // A Send again answered while busy (re-review of #923): its ask may have been refused, and a refused ask's dead
      // row is the browser's newest, so no code would work here. Said the same to everyone (busy is per request), no
      // code box: the first email's link is a token of its own and still works.
      // DEMO D2: in the keeping browser, where to finish so the memories come (for every address alike).
      const keepLine = keepFor === null ? "" : `\n<p><strong>${escapeHtml(DEMO_KEEP_SENT_WORDS)}</strong></p>`;
      if (busy && form.get("again") === "1" && box.email.length > 0) sentPage(res, busyAgainLead(box.email) + keepLine, box, 200, SENT_WORDS_BUSY, true, false);
      else if (busy) sentPage(res, busyLead(box.email) + keepLine, box, 200, SENT_WORDS_BUSY);
      else sentPage(res, (form.get("again") === "1" && box.email.length > 0 ? againLead(box.email) : next.startsWith("/oauth/") ? sentConnectLead(box.email) : sentLead(box.email)) + keepLine, box);
      return true;
    }
    if (p === "/login/code" && req.method === "POST") {
      // THE CODE (PR B): only in the browser that asked (`Accounts#useCode`), CSRF- and Origin-checked like every form.
      const browser = parseCookies(req).get(names.browser);
      const form = await readForm(req);
      if (form === null || !sameOrigin(req, opts.publicOrigin) || !csrf.check(browser, form.get("csrf"))) {
        message(res, 403, "Start again", "This form expired or came from somewhere else. Open the sign-in page again.", { href: "/login", text: "Sign in" });
        connectRefused(form?.get("next"), "form-expired");
        return true;
      }
      const next = safeNext(form.get("next"));
      const email = (form.get("email") ?? "").trim().toLowerCase().slice(0, 320);
      // The caps before the code is read, every try counted (the address's once its ask is known). Wrong, dead,
      // capped: the same words.
      const used = codeIpAllowed(clientIp(req, opts.trustProxy ?? 0))
        ? opts.accounts.useCode({ browser: browser!, email, code: form.get("code"), addressAllowed: () => codeAddressAllowed(email) })
        : ({ ok: false, reason: "wrong" } as const);
      if (!used.ok) {
        connectRefused(next, used.reason === "suspended" ? "account-suspended" : "code-wrong");
        sentPage(res, wrongLead(email), { browser: browser!, email, next }, 400);
        return true;
      }
      opts.linkCounts?.used(used.linkId, "code", next.startsWith("/oauth/"));
      if (next.startsWith("/oauth/allow/")) opts.onConnectCodeUsed?.(next.slice("/oauth/allow/".length));
      await signIn(req, res, used, next);
      return true;
    }
    if (p === "/login/link" && req.method === "GET") {
      // OPENING A LINK SPENDS NOTHING (11-25), in any browser: a page with a button. A mail
      // scanner's prefetch, or a preview, reads this page and nothing more.
      req.resume();
      const browser = browserOf(req, res);
      const token = url.searchParams.get("token") ?? "";
      const seen = token.length < 16 || token.length > 128 ? ({ ok: false, reason: "unknown" } as const) : opts.accounts.peekLink({ token, browser });
      if (!seen.ok) {
        if (await spentByThem(req, res, seen.reason, token, url.searchParams.get("next"))) return true;
        connectRefused(url.searchParams.get("next"), `link-${seen.reason}`);
        message(res, 400, "That link can't be used", "It has expired, was already used, or isn't one of ours. Ask for a new one.", { href: "/login", text: "Ask for a new link" });
        return true;
      }
      const next = safeNext(url.searchParams.get("next"));
      if (!seen.sameBrowser && next.startsWith("/oauth/")) {
        connectElsewhere(req, res, token, seen.email, next);
        return true;
      }
      const nonce = randomBytes(16).toString("base64");
      // The press ends any session this browser carries (one browser, one session): if it is someone
      // else's, say so before the press (review of #860: a forwarded link is a login CSRF otherwise).
      const current = personOf(req);
      const currentEmail = current === null ? null : (opts.accounts.person(current)?.email ?? null);
      const switching =
        currentEmail !== null && currentEmail !== seen.email
          ? `<p><strong>You&rsquo;re signed in here as ${escapeHtml(currentEmail)}; this signs you in as ${escapeHtml(seen.email)} instead.</strong></p>\n`
          : "";
      // SAME BROWSER, NO CLICK (WARM2, 3c/03b, Mike 12-03): opened in the browser that asked for it (its binding
      // cookie's hash is the link's), with nobody else signed in here, the page presses its own button on load: the
      // same form, the same CSRF token bound to this cookie, the same Origin-checked POST that spends the link once.
      // A mail scanner or a preview has no such cookie (it is given a fresh one above, whose hash isn't the link's),
      // and a forwarded link opens in another browser: both get the button and its question, as before, and a GET
      // still spends nothing. The script carries the page's nonce (CSP unchanged); it hides the button first so it
      // can't be pressed twice, and shows it again only when Back brings the page back from the browser's cache.
      // With no script the button stays, and is the way.
      const auto = seen.sameBrowser && switching === "";
      const form = `<form method="post" action="/login/link">
<input type="hidden" name="csrf" value="${escapeHtml(csrf.token(browser))}">
<input type="hidden" name="token" value="${escapeHtml(token)}">
<input type="hidden" name="next" value="${escapeHtml(next)}">
<button type="submit">${seen.signUp ? "Finish signing up" : "Sign in"}${seen.sameBrowser ? "" : " on this browser"}</button>
</form>`;
      const go = auto
        ? `\n<script nonce="${nonce}">${AUTO_CONTINUE_SCRIPT}</script>`
        : "";
      // A NEW PERSON (WARM1, the 12-02 warm walk, finding 2): "Sign in" twice read wrong to someone signing up.
      // In the same browser it now goes on by itself (WARM2); the heading says what is happening. Signed in here as
      // someone else, the click stays, with the heading and the line on why. Another browser keeps its question.
      page(res, 200, {
        title: seen.signUp ? "Finish signing up" : "Sign in",
        nonce,
        body: seen.sameBrowser
          ? auto
            ? `${foxHtml(nonce)}\n<h1>${seen.signUp ? "Finishing your sign-up&hellip;" : "Signing you in&hellip;"}</h1>\n${form}${go}`
            : seen.signUp
              ? `${foxHtml(nonce)}\n<h1>One more click</h1>\n<p>${escapeHtml(ONE_MORE_CLICK_WORDS)}</p>\n${switching}${form}`
              : `${foxHtml(nonce)}\n<h1>Sign in</h1>\n${switching}${form}`
          : `${foxHtml(nonce)}\n<h1>Sign in on this browser as ${escapeHtml(seen.email)}?</h1>
<p class="muted">This link was asked for in another browser. Sign in here only if you asked for it.</p>
${switching}${form}`,
      });
      return true;
    }
    if (p === "/login/link" && req.method === "POST") {
      // THE PRESS: the one request that spends a link. Bound to this browser's cookie by CSRF, and Origin-checked.
      const browser = parseCookies(req).get(names.browser);
      const form = await readForm(req);
      if (form === null || !sameOrigin(req, opts.publicOrigin) || !csrf.check(browser, form.get("csrf"))) {
        message(res, 403, "Start again", "This page expired or came from somewhere else. Open the link in your email again.", { href: "/login", text: "Ask for a new link" });
        connectRefused(form?.get("next"), "form-expired");
        return true;
      }
      const token = form.get("token") ?? "";
      const known = token.length >= 16 && token.length <= 128;
      const next = safeNext(form.get("next"));
      const seen = known && next.startsWith("/oauth/") ? opts.accounts.peekLink({ token, browser: browser! }) : null;
      if (seen?.ok === true && !seen.sameBrowser) {
        // The GET shows no button for this; a page left open from before it did, or a made-up form.
        connectElsewhere(req, res, token, seen.email, next);
        return true;
      }
      const used = known ? opts.accounts.useLink({ token, browser: browser! }) : ({ ok: false, reason: "unknown" } as const);
      if (!used.ok) {
        if (await spentByThem(req, res, used.reason, token, form.get("next") ?? null)) return true;
        connectRefused(form.get("next"), used.reason === "suspended" ? "account-suspended" : `link-${used.reason}`);
        message(res, 400, "That link can't be used", "It has expired, was already used, or isn't one of ours. Ask for a new one.", { href: "/login", text: "Ask for a new link" });
        return true;
      }
      opts.linkCounts?.used(used.linkId, "link", next.startsWith("/oauth/"));
      await signIn(req, res, used, next);
      return true;
    }
    // GAUNTLET-R1 (item 2): the setup page asks this when the person comes back to it (CONNECTED_CHECK_SCRIPT): has an AI
    // connected since the page was drawn? Only a yes or no about the signed-in person's own connections; no-store.
    if (p === "/account/connected" && req.method === "GET") {
      req.resume();
      const personId = personOf(req);
      let connected: boolean | null = null;
      if (personId !== null) {
        try {
          connected = anyLive((await opts.connections?.list(personId)) ?? []);
        } catch {
          connected = null;
        }
      }
      res.writeHead(personId === null ? 401 : connected === null ? 503 : 200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
      res.end(JSON.stringify(connected === null ? {} : { connected }));
      return true;
    }
    if (p === "/account" && req.method === "GET") {
      const browser = browserOf(req, res);
      const personId = personOf(req);
      if (personId === null) {
        const pending = pendingOf(req);
        if (pending !== null) {
          pendingPage(res, browser, pending);
          return true;
        }
        redirect(res, "/login?next=%2Faccount");
        return true;
      }
      const person = opts.accounts.person(personId)!;
      const wizKey = wizardKey(personId);
      const connections = (await opts.connections?.list(personId)) ?? [];
      const wayBack = opts.moveIn?.wayBack(personId) ?? null;
      const mayMerge = opts.moveIn?.mayMerge(personId) === true;
      const computers = (await opts.connections?.computers?.(personId)) ?? [];
      const waiting = (await opts.connections?.waiting?.(personId)) ?? null;
      const token = escapeHtml(csrf.token(browser, personId));
      // Date AND time, in the person's own zone (OB1): two connections made the same day must differ.
      const { when, zoneName } = connectionTimes(person.timeZone);
      // TWO PAGES AT ONE ADDRESS. Nothing connected (SU2, SU3, WARM2 3a): the setup wizard, a choice of AI on top,
      // and the account's settings, the beta note and who's signed in in a closed "Your account" fold at the foot
      // (SU3 H: delete never sits under the steps). Nothing connected is also a returning person who disconnected
      // their last AI, or kept the account after a delete: the words fit both. Connected (WARM2 06): sign-in lands
      // on the dashboard, and this is its settings page, a link from it: the way back, who's signed in, the
      // connected AIs, the time zone, download, delete, and the beta note at the foot, in view.
      // ACC1 (12-03): "connected" means a connection that still works (`active`, as `dashboard.ts#aiFor` reads it),
      // so a person whose every connection signed out gets the steps, with those rows under them.
      const setUp = !anyLive(connections);
      // FIN1 (12-11): connected, and no tool call yet: the steps stay, opened after the Allow, until the first call.
      const unfinished = setUp ? null : unfinishedSetupOf(opts.accounts, personId, connections);
      const steps = setUp || unfinished !== null;
      // The plugin's optional step lives in the claude.ai wizard, which is on this page in view only for the setup page and
      // for someone whose first AI is claude.ai; for ChatGPT or Gemini first it is the connected page's own block, in settings.
      const pluginInWizard = setUp || unfinished?.host === "setup";
      const nonce = randomBytes(16).toString("base64");
      const mcp = `${opts.publicOrigin}/mcp`;
      const who = `<div class="cp-who"><p>Signed in as <strong>${escapeHtml(person.email ?? "")}</strong>.</p>
<form method="post" action="/logout"><input type="hidden" name="csrf" value="${token}"><button type="submit">Sign out</button></form></div>
`;
      // GAUNTLET-R1: the delete words name the AI connected (`aiNameOf`); the beta note below them doesn't change.
      const aiName = aiNameOf(connections);
      const privacy = `<h2 id="privacy">What we keep, and your choices</h2>\n${BETA_NOTE_HTML}`;
      // DEMO D2: what became of the demo a "Keep this one" sign-in was tied to (`signIn`).
      const demoFrom = /^demo-(moved|left|elsewhere|gone|failed|cancelled)$/.exec(url.searchParams.get("from") ?? "")?.[1] as KeepOutcome | undefined;
      const alreadyIn = url.searchParams.get("from") === ALREADY_SIGNED_IN_FROM;
      const fromLine = demoFrom !== undefined
          ? `<p><strong>${escapeHtml(DEMO_KEEP_WORDS[demoFrom])}</strong></p>\n`
          : url.searchParams.get("from") === CONNECT_LEFT_FROM
            ? `<p><strong>${escapeHtml(CONNECT_LEFT_WORDS)}</strong></p>\n`
            : alreadyIn
            ? // The setup pages keep "Signed in as" and Sign out in the closed "Your account" fold, so the line names the
              // email itself; the connected page shows them right under it.
              `<p><strong>${escapeHtml(ALREADY_SIGNED_IN_WORDS)}</strong>${steps ? ` Signed in as <strong>${escapeHtml(person.email ?? "")}</strong>; to use another email, sign out under <a href="#your-account">Your account</a>.` : ""}</p>\n`
            : "";
      const hooksKeys = opts.hooksKeys === undefined ? [] : opts.hooksKeys.list(personId);
      // WALK6 (12-11): the plugin is an optional step AFTER the four claude.ai steps, with only the Download button;
      // "Make a key" and the keys stay in the closed "Your account" fold (under "Plugin keys"). A connected person has no
      // wizard in view, so there the same block leads the settings.
      const pluginOffered = opts.hooksKeys !== undefined && opts.hooksPluginZip !== undefined && opts.hooksPluginFor?.(person.id) !== false;
      const pluginHtml = (h: "h2" | "h3"): string => `<${h} id="plugin">${escapeHtml(HOOKS_KEYS_WORDS.heading)}</${h}>
<p>${escapeHtml(HOOKS_KEYS_WORDS.lead)}</p>
<ol class="cp-plugin-steps">
<li>${escapeHtml(HOOKS_KEYS_WORDS.step1)}</li>
<li>${escapeHtml(HOOKS_KEYS_WORDS.step2)} ${escapeHtml(HOOKS_KEYS_WORDS.trust)} ${escapeHtml(HOOKS_KEYS_WORDS.step2Upload)}</li>
<li>${escapeHtml(HOOKS_KEYS_WORDS.step3(allowedSite(opts.publicOrigin)))}</li>
</ol>
<form method="post" action="/account/hooks-plugin"><input type="hidden" name="csrf" value="${token}">
<button type="submit"${hooksKeys.length >= HOOKS_KEYS_MAX ? " disabled data-cap" : ""}>${escapeHtml(HOOKS_KEYS_WORDS.button)}</button></form>
<p class="muted"><small>${hooksKeys.length >= HOOKS_KEYS_MAX ? linked(HOOKS_KEYS_WORDS.atCap, "Plugin keys", "#hooks-keys") : escapeHtml(HOOKS_KEYS_WORDS.keysMax)}</small></p>
<p id="cp-plugin-said" role="status" hidden><strong>${linked(HOOKS_KEYS_WORDS.downloaded, HOOKS_KEYS_WORDS.downloadedLink, "#hooks-keys")}</strong></p>
<p class="muted">${escapeHtml(HOOKS_KEYS_WORDS.fallback)}</p>
<p class="muted"><small>${escapeHtml(HOOKS_KEYS_WORDS.limits)}</small></p>
`;
      // GAUNTLET-R1: the plugin is claude.ai's. For an account with no claude.ai connection (ChatGPT or Gemini only) it
      // stays where the FIN1 review put it, in settings, but in a closed fold saying whose it is, so it no longer leads
      // the page with words about claude.ai and a key. `#plugin` still opens it (OPEN_FOLD).
      const hasClaudeAi = connections.some((c) => c.active && c.kind === "claude" && c.client === "claude.ai");
      const pluginFold = (html: string): string => (hasClaudeAi ? html : `<details class="cp-why" id="plugin-fold"><summary>${escapeHtml(PLUGIN_FOLD_WORDS)}</summary>\n${html}</details>`);
      const keysSection =
        opts.hooksKeys === undefined
          ? ""
          : `${pluginOffered && !pluginInWizard ? `${pluginFold(pluginHtml("h2"))}\n` : ""}<h2 id="hooks-keys">${escapeHtml(HOOKS_KEYS_WORDS.keysHeading)}</h2>
${pluginOffered && pluginInWizard ? `<p class="muted">${linked(HOOKS_KEYS_WORDS.keysBack, HOOKS_KEYS_WORDS.keysBackLink, "#setup")}</p>\n` : ""}<p class="muted">${escapeHtml(HOOKS_KEYS_WORDS.keysLead)} ${escapeHtml(HOOKS_KEYS_WORDS.keysMax)}</p>
${
  hooksKeys.length === 0
    ? `<p class="muted">${escapeHtml(HOOKS_KEYS_WORDS.none)}</p>`
    : `<ul>${hooksKeys
        .map(
          (k) =>
            `<li><strong>${escapeHtml(k.label ?? "Key")}</strong> <span class="muted">— made ${when(k.createdAt)}; ${k.lastUsedAt === null ? "not used yet" : `last used ${when(k.lastUsedAt)}`}</span>
<form method="post" action="/account/hooks-key/revoke"><input type="hidden" name="csrf" value="${token}"><input type="hidden" name="id" value="${escapeHtml(k.id)}"><button type="submit">Revoke</button></form></li>`,
        )
        .join("\n")}</ul>`
}
<form method="post" action="/account/hooks-key"><input type="hidden" name="csrf" value="${token}">
<label>${escapeHtml(HOOKS_KEYS_WORDS.label)}<br><input type="text" name="label" maxlength="${String(HOOKS_KEY_LABEL_MAX)}" autocomplete="off"></label>
<button type="submit">${escapeHtml(HOOKS_KEYS_WORDS.make)}</button></form>
`;
      const settings = `${keysSection}<h2>Your day</h2>
<form method="post" action="/account/timezone"><input type="hidden" name="csrf" value="${token}">
<label>Time zone (your memory's day turns over at your midnight)<br><input type="text" name="tz" value="${escapeHtml(person.timeZone ?? "")}"></label>
<button type="submit">Save</button></form>
${
  opts.exportStore === undefined
    ? ""
    : `<h2>Take your memory with you</h2>
<form method="post" action="/account/export"><input type="hidden" name="csrf" value="${token}">
<p class="muted">Your whole memory as one file.</p>
<button type="submit">Download my memory</button></form>
${why(
  `<p class="muted">The whole memory as one SQLite file (not encrypted: keep it somewhere safe): complete, readable by any SQLite tool, and the shape a local install can take in.</p>
<p class="muted">To make it your memory on your own computer: <code>counterparts import</code> with the file (<a href="${TAKE_HOME_URL}">the steps</a>).</p>${
    opts.exportReadable === undefined
      ? ""
      : `
<form method="post" action="/account/export-readable"><input type="hidden" name="csrf" value="${token}">
<p class="muted">${escapeHtml(READABLE_EXPORT_WORDS)}</p>
<button type="submit">Download as readable files</button></form>`
  }`,
  "Details",
)}`
}
${
  opts.moveIn === undefined
    ? ""
    : `<h2 id="move-in">${escapeHtml(MOVE_IN_WORDS.heading)}</h2>
<p class="muted">${escapeHtml(mayMerge ? MOVE_IN_WORDS.lead : MOVE_IN_LEAD_APART)}</p>
${
  wayBack === null
    ? ""
    : computers.some((c) => c.joined !== false)
      ? `<p>${escapeHtml(MOVE_IN_UNDO_WORDS.offer(when(wayBack)))} ${escapeHtml(MOVE_IN_UNDO_WORDS.syncing)}</p>`
      : `<form method="post" action="/account/import/undo"><input type="hidden" name="csrf" value="${token}">
<p>${escapeHtml(MOVE_IN_UNDO_WORDS.offer(when(wayBack)))}</p>
<button type="submit">${escapeHtml(MOVE_IN_UNDO_WORDS.button)}</button></form>`
}
${why(
  `<p class="muted">${escapeHtml(MOVE_IN_WORDS.steps)}</p>
${copyBox("move-up-command", MOVE_UP_COMMAND, "the command")}
<p class="muted">${escapeHtml(mayMerge ? MOVE_IN_DETAILS_TOGETHER : MOVE_IN_DETAILS)}</p>
<p class="muted" id="cp-move-in-noscript">${escapeHtml(MOVE_IN_WORDS.noScript)}</p>
<form id="cp-move-in" hidden data-csrf="${token}">
<label>The file it wrote<br><input type="file" name="file" accept=".gz,.sqlite,application/gzip,application/vnd.sqlite3"></label>
<button type="submit">Move it in</button></form>
<p id="cp-move-in-said" role="status" aria-live="polite"></p>
${mayMerge ? `<button type="button" id="cp-move-in-together" hidden>Put the two together</button>` : ""}`,
  "Details",
)}`
}
${
  opts.deleteAccount === undefined
    ? ""
    : `<h2>Delete your account</h2>
<form method="post" action="/account/delete"><input type="hidden" name="csrf" value="${token}">
${
  opts.scheduleDelete === undefined
    ? `<p class="muted">${escapeHtml(`Everything now: ${DELETE_NOW_WORDS}`)}</p>
<label>Type your email address to confirm<br><input type="email" name="confirm" autocomplete="off"></label>
<button type="submit" name="when" value="now">Delete everything now</button>
${why(`<p class="muted">${escapeHtml(AFTER_ERASE_WORDS)} ${escapeHtml(naming(FORGET_WORDS, aiName))}</p>`, "Details")}`
    : `<p class="muted">${escapeHtml(DELETE_LINE)}</p>
<label>Type your email address to confirm<br><input type="email" name="confirm" autocomplete="off"></label>
<button type="submit" name="when" value="later">Delete my account</button>
${why(
  `<p class="muted">${escapeHtml(DELETE_LATER_WORDS)}</p>
<p class="muted">${escapeHtml(AFTER_ERASE_WORDS)} ${escapeHtml(naming(FORGET_WORDS, aiName))}</p>
<p class="muted">Or delete everything now: ${escapeHtml(DELETE_NOW_WORDS)}</p>
<button type="submit" name="when" value="now">Delete everything now</button>`,
  "Details",
)}`
}</form>`
}`;
      // ACC1 (12-03): the rows, live first, then the most recently used; a name two rows share gets "(older)" on all
      // but the newest. We can't see which of an AI's accounts a row is, so the page doesn't pretend to.
      const rows = sortConnections([...connections, ...computers]);
      const shared = new Set(rows.map((c) => c.client).filter((n, i, all) => all.indexOf(n) !== i));
      const newestOf = new Map<string, number>();
      for (const c of rows) newestOf.set(c.client, Math.max(newestOf.get(c.client) ?? 0, c.createdAt));
      // Said with or without a computer connected: what one sent before it left still waits.
      const waitingHtml = waiting === null ? "" : `<p class="muted">${escapeHtml(SYNC_WAITING_WORDS(waiting.n, when(waiting.since)))}${waiting.clearable.n === 0 ? "" : ` <a href="/account/waiting">${escapeHtml(SYNC_CLEAR_WORDS.link(waiting.clearable.n, waiting.n))}</a>`}</p>\n`;
      const rowsHtml =
        rows.length === 0
          ? waitingHtml
          : `${waitingHtml}<ul class="cp-conns">${rows
              .map(
                (c) =>
                  `<li><strong>${c.sync === true ? "Sync: " : ""}${escapeHtml(c.client)}${shared.has(c.client) && c.createdAt !== newestOf.get(c.client) ? " (older)" : ""}</strong> <span class="muted">— ${c.joined === false ? "signed in" : "connected"} ${when(c.createdAt)}; last used ${c.lastUsedAt === null ? "never" : when(c.lastUsedAt)}</span>
${c.active ? "" : c.sync === true ? `<p class="cp-dead">Not syncing: sign in again on that computer</p>\n` : `<p class="cp-dead">Not working: <a href="#${stepFor(c)}">connect again</a>${reconnectFor(c)}</p>\n`}${c.active && c.joined === false ? `<p class="muted">${escapeHtml(SYNC_NOT_YET_WORDS)}</p>\n` : ""}${c.sync === true && c.joined !== false ? `<details><summary>Rename</summary><form method="post" action="/account/computer-name"><input type="hidden" name="csrf" value="${token}"><input type="hidden" name="id" value="${escapeHtml(c.id)}"><label>Name <input type="text" name="name" value="${escapeHtml(c.client)}" maxlength="60" required autocomplete="off"></label> <button type="submit">Save</button></form></details>` : ""}<form method="post" action="/account/disconnect"><input type="hidden" name="csrf" value="${token}"><input type="hidden" name="id" value="${escapeHtml(c.id)}"><button type="submit">Disconnect</button></form></li>`,
              )
              .join("\n")}</ul>
<p class="muted">${escapeHtml(DISCONNECT_WORDS)}${shared.size > 0 ? ` ${escapeHtml(SAME_NAME_WORDS)}` : ""}</p>
${why(`<p class="muted">Times are ${escapeHtml(zoneName)}. &ldquo;Last used&rdquo; is when the app last reached your memory, to within ten minutes.</p>`, "Details")}`;
      // FIN1: the connected page's top while the steps are unfinished: the AI they connected, its wizard on the step after
      // Allow (the others in the "Connect another AI" fold, so no step's ids or copy boxes appear twice), then the rest as
      // the setup page has it. The plugin's optional step is in the claude.ai wizard when that is the top one, else in settings.
      const others = unfinished === null ? [] : SETUP_HOSTS.filter((h) => h !== unfinished.host);
      const pluginStep = pluginOffered ? pluginHtml("h3") : "";
      const finishing =
        unfinished === null
          ? ""
          : `<h1>Finish setting up</h1>
${fromLine}<p><strong>Connected to ${escapeHtml(unfinished.client)} &#10003;</strong> ${escapeHtml(FINISH_SETUP_BANNER)}.</p>
${
  unfinished.host === "setup"
    ? setupStepsHtml(mcp, pluginStep, STEPS_AFTER_ALLOW.setup)
    : unfinished.host === "chatgpt"
      ? chatgptStepsHtml(mcp, STEPS_AFTER_ALLOW.chatgpt)
      : geminiStepsHtml(mcp, STEPS_AFTER_ALLOW.gemini)
}
<form method="post" action="/account/setup-done" class="cp-setup-done"><input type="hidden" name="csrf" value="${token}">
<p class="muted">${escapeHtml(SETUP_DONE_WORDS.lead)} <button type="submit">${escapeHtml(SETUP_DONE_WORDS.button)}</button></p></form>
<h2>Connected AIs</h2>
${rowsHtml}
<details id="connect-another"><summary>Connect another AI</summary>
${choiceHtml(others)}
${connectSteps(mcp, "", others)}
</details>
<details id="your-account"><summary>Your account</summary>
${who}${settings}
${privacy}
</details>
<script nonce="${nonce}">${COPY_SCRIPT};${PLUGIN_SCRIPT};${wizardScript(wizKey)};${OPEN_FOLD}</script>`;
      const body = unfinished !== null
        ? finishing
        : setUp
        ? `${sceneHtml(nonce, "nap")}
<h1>Connect your AI</h1>
${fromLine}<p><strong>${escapeHtml(NONE_CONNECTED_WORDS)}</strong> Your memory is ready. Which AI do you use?</p>
${CHOICE_HTML}
${connectSteps(mcp, pluginOffered ? pluginHtml("h3") : "", SETUP_HOSTS, true)}
${rows.length === 0 ? waitingHtml : `<h2>Your connections</h2>\n${rowsHtml}\n`}<details id="your-account"><summary>Your account</summary>
${who}${settings}
${privacy}
</details>
<script nonce="${nonce}">${COPY_SCRIPT};${PLUGIN_SCRIPT};${wizardScript(wizKey)};${OPEN_FOLD};${CONNECTED_CHECK_SCRIPT}</script>`
        : `<h1>Your account</h1>
${fromLine}${who}<h2>Connected AIs</h2>
${rowsHtml}
${hasClaudeAi ? `<p class="muted">${escapeHtml(SORTING_SENTENCE_WORDS)}</p>\n` : ""}<details id="connect-another"><summary>Connect another AI</summary>
${CHOICE_HTML}
${connectSteps(mcp)}
</details>
${settings}
${privacy}
<script nonce="${nonce}">${COPY_SCRIPT};${PLUGIN_SCRIPT};${wizardScript(wizKey)};${OPEN_FOLD}</script>`;
      const withMoveIn = opts.moveIn === undefined ? body : `${body}\n<script nonce="${nonce}">${MOVE_IN_SCRIPT}</script>`;
      // WALK3 (2): the header's Home · Settings on both pages, so the setup page reaches the home too (WARM3's nav
      // has the same two); it replaces the connected page's "← Your dashboard". WALK4 (1): "Set up" while no AI is
      // connected, since connecting is this page's one job then.
      // UP1: the upload goes by XMLHttpRequest to our own origin, so this page alone may connect to 'self'.
      // GAUNTLET-R1: the setup page asks /account/connected (CONNECTED_CHECK_SCRIPT), so it may connect to 'self' too.
      page(res, 200, { title: "Your account", nonce, body: withMoveIn, nav: steps ? "setup" : "settings", ...(opts.moveIn === undefined && !setUp ? {} : { connectSelf: true }) });
      return true;
    }
    if ((p === "/account/delete" || p === "/account/keep") && req.method === "POST") {
      // The two doors a pending delete keeps open (R6): keep, and delete now.
      const browser = parseCookies(req).get(names.browser);
      const form = await readForm(req);
      const active = personOf(req);
      const pending = active === null ? pendingOf(req) : null;
      const personId = active ?? pending;
      if (form === null || !sameOrigin(req, opts.publicOrigin) || !csrf.check(browser, form.get("csrf"), personId) || personId === null) {
        message(res, 403, "Start again", FORM_REFUSED_WORDS, { href: "/account", text: "Your account" });
        return true;
      }
      if (p === "/account/keep") {
        if (opts.keepAccount === undefined) return false;
        if (pending === null) {
          redirect(res, "/account");
          return true;
        }
        let kept: boolean;
        try {
          kept = opts.keepAccount(pending);
        } catch {
          // The connections couldn't be revoked first, so nothing was kept (#659 review).
          message(res, 503, "Try again", "Your account couldn't be kept just now. Nothing changed: it is still set to be deleted. Try again in a minute.", { href: "/account", text: "Your account" });
          return true;
        }
        if (!kept) {
          message(res, 409, "Too late to keep it", "The time to keep your account has passed, and it is being erased now.");
          return true;
        }
        page(res, 200, {
          title: "Kept",
          // WARM2 (11): one line and the way on.
          body: `<h1>Your account is kept</h1><p>Your AIs were disconnected; reconnect from your dashboard.</p><p><a class="cp-button" href="/dashboard/">Open your dashboard</a></p>`,
        });
        return true;
      }
      if (opts.deleteAccount === undefined) return false;
      const person = opts.accounts.person(personId);
      const typed = (form.get("confirm") ?? "").trim().toLowerCase();
      if (person === null || person.email === null || typed !== person.email) {
        message(res, 400, "Not deleted", "The address you typed doesn't match this account's. Nothing was deleted.", { href: "/account", text: "Back" });
        return true;
      }
      const signOut = { "Set-Cookie": cookie(names.session, "", { secure: names.secure, maxAgeS: 0 }) };
      // The address and the zone, read BEFORE the delete: delete now purges them (R9).
      const to = person.email;
      // (A pending person's `storeId` is null: the store is locked. Its id is still the log's tag.)
      const storeId = person.storeId ?? opts.accounts.storesToDelete(personId)[0] ?? null;
      /**
       * One email per delete the person made (R9). NOT awaited, and a failure
       * changes nothing: the delete stands and the page is the same. The failure
       * is audited and logged by store (the operator's tag), never by address.
       */
      const mail = (m: { to: string; subject: string; text: string }): void => {
        let sending: Promise<void>;
        try {
          sending = opts.mailer.send(m);
        } catch (err) {
          sending = Promise.reject(err);
        }
        void sending.catch(() => {
          // It can land long after the page (a provider's timeout), on a closed or busy database.
          try {
            opts.accounts.audit(personId, storeId, "delete.mail.failed", null);
          } catch {
            /* the log line below still says it */
          }
          try {
            opts.onDeleteMailFailed?.(storeId);
          } catch {
            /* a log, not a gate */
          }
        });
      };
      // Delete is LATER unless "now" was pressed (R6). A pending delete can only be made "now".
      if (form.get("when") !== "now" && opts.scheduleDelete !== undefined) {
        if (pending !== null) {
          redirect(res, "/account");
          return true;
        }
        const deadline = await opts.scheduleDelete(personId);
        const words = deadlineWords(deadline ?? now(), person.timeZone);
        const short = shortDeadline(deadline ?? now(), person.timeZone);
        // Only a delete that set the deadline sends: a second one (two tabs) set nothing.
        if (deadline !== null) mail(deleteLaterMail(to, words, opts.publicOrigin));
        page(res, 200, {
          title: "Set to be deleted",
          headers: signOut,
          // WARM2 (09, Mike 12-03): the erase time and what to do, one button; the rest in Details.
          body: `<h1>Your account is set to be deleted</h1>
<p>Your memory will be erased on <strong>${escapeHtml(short)}</strong>. Changed your mind? Sign in before then.</p>
<p><a class="cp-button" href="/login">Sign in</a></p>
${why(`<p class="muted">${escapeHtml(LOCKED_WORDS)} After ${escapeHtml(words)} your memory, its backups and its key are erased. If you keep your account, your connected AIs stay disconnected: you connect them again.</p>
<p class="muted">${escapeHtml(AFTER_ERASE_WORDS)}</p>${deadline === null ? "" : `\n<p class="muted">${escapeHtml(MAIL_ON_ITS_WAY)}</p>`}`, "Details")}`,
        });
        return true;
      }
      const finished = await opts.deleteAccount(personId).then(
        () => true,
        () => false,
      );
      if (!finished) {
        // Did the erase begin (the person marked deleting, durably)? A failure before
        // that (a database error, a server not ready) changed nothing: no email, and
        // the person is told to try again (the #662 review).
        let state: string | null = null;
        try {
          state = opts.accounts.person(personId)?.state ?? null;
        } catch {
          state = null;
        }
        if (state !== "suspended" && state !== "deleted") {
          message(
            res,
            503,
            "Try again",
            pending === null
              ? "Your account couldn't be deleted just now. Nothing changed. Try again in a minute."
              : "Your account couldn't be deleted just now. Nothing changed: it is still set to be deleted. Try again in a minute.",
            { href: "/account", text: "Your account" },
          );
          return true;
        }
      }
      mail(deleteNowMail(to, finished));
      if (!finished) {
        // The account is already closed (sessions and grants gone, the store marked
        // deleting); the server finishes the rest on its own (`finishPendingDeletes`).
        page(res, 202, {
          title: "Deleting",
          headers: signOut,
          body: `<h1>Deleting</h1><p>Your account is closed. The rest is being erased on its own; you don&rsquo;t need to do anything.</p>
${why(`<p class="muted">${escapeHtml(ERASING_WORDS)}</p>\n<p class="muted">${escapeHtml(MAIL_ON_ITS_WAY)}</p>`, "Details")}`,
        });
        return true;
      }
      page(res, 200, {
        title: "Deleted",
        headers: signOut,
        // WARM2 (12): one line, the way out; what was erased and what stays, in Details.
        body: `<h1>Deleted</h1><p>Your memory and account are erased. Thank you for trying Counterparts.</p>
<p><a class="cp-button" href="https://counterparts.ai/">Back to counterparts.ai</a></p>
${why(`<p class="muted">${escapeHtml(ERASED_WORDS)}</p>\n<p class="muted">${escapeHtml(MAIL_ON_ITS_WAY)}</p>`, "Details")}`,
      });
      return true;
    }
    // UP1: "Bring your local memory". The body is the file itself (application/octet-stream), never a form: the
    // CSRF token comes in a header, which a page on another site can't set without our CORS (we send none), and
    // the Origin must be ours, present. Everything that can refuse does so before a byte of the body is read
    // (`MoveIn#precheck`); a refusal closes the connection rather than read an upload it won't take.
    if (p === "/account/import" && req.method === "POST") {
      const door = opts.moveIn;
      if (door === undefined) return false;
      const answer = (status: number, said: Record<string, unknown>, close: boolean): true => {
        res.writeHead(status, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
          ...(close ? { Connection: "close" } : {}),
        });
        res.end(JSON.stringify(said));
        return true;
      };
      const browser = parseCookies(req).get(names.browser);
      const personId = personOf(req);
      const presented = req.headers["x-csrf-token"];
      const type = req.headers["content-type"];
      if (
        personId === null ||
        req.headers["origin"] !== opts.publicOrigin ||
        typeof presented !== "string" ||
        !csrf.check(browser, presented, personId) ||
        typeof type !== "string" ||
        !/^application\/octet-stream\s*(;|$)/i.test(type)
      ) {
        return answer(403, { ok: false, words: MOVE_IN_EXPIRED_WORDS }, true);
      }
      if (!moveInPerPerson.take(personId)) return answer(429, { ok: false, words: MOVE_IN_TRIES_WORDS }, true);
      const length = req.headers["content-length"];
      const declared = typeof length === "string" && /^\d{1,15}$/.test(length) ? Number(length) : null;
      // The person's own word, from the page's second button: two memories are never put together without it.
      const how: MoveInHow = { together: req.headers["x-put-together"] === "1" };
      const refusal = (r: MoveInResult & { ok: false }): true =>
        answer(r.status, { ok: false, words: r.words, ...(r.why === "choose-together" ? { why: r.why } : {}) }, true);
      const pre = await door.precheck(personId, declared, how);
      if (pre !== null) return pre.ok ? answer(500, { ok: false, words: MOVE_IN_WORDS.failed }, true) : refusal(pre);
      const done = await door.take(personId, req as AsyncIterable<Buffer>, declared!, how);
      if (!done.ok) return refusal(done);
      return answer(200, { ok: true, memories: done.memories, words: done.words ?? MOVE_IN_WORDS.done(done.memories, done.cards, done.cardFacts) }, false);
    }
    if ((p === "/account/export" || p === "/account/export-readable") && req.method === "POST") {
      const browser = parseCookies(req).get(names.browser);
      const form = await readForm(req);
      const personId = personOf(req);
      if (form === null || !sameOrigin(req, opts.publicOrigin) || !csrf.check(browser, form.get("csrf"), personId) || personId === null) {
        message(res, 403, "Start again", FORM_REFUSED_WORDS, { href: "/account", text: "Your account" });
        return true;
      }
      {
        const readable = p === "/account/export-readable";
        const make = readable ? opts.exportReadable : opts.exportStore;
        if (make === undefined) return false;
        const place = downloads.begin(personId, readable ? "readable" : "sqlite", opts.storeSize?.(personId) ?? 0);
        if (typeof place === "string") {
          const making = place === "making";
          message(res, 429, making ? "Try again in a minute" : "Try again in a few minutes", making ? EXPORT_BUSY_WORDS : EXPORT_WAITING_WORDS, { href: "/account", text: "Your account" });
          return true;
        }
        // Watched from BEFORE the copy is made: a hang-up during it is seen however the runtime reports it.
        let hungUp = false;
        const onHangUp = (): void => {
          hungUp = true;
        };
        res.once("close", onHangUp);
        req.socket.once("close", onHangUp);
        req.once("aborted", onHangUp);
        try {
          const out = await make(personId).finally(place.made);
          // Cleanup runs on every path below: the scratch copy is plaintext.
          let sent = false;
          const cut = new AbortController();
          const letGo = (): void => cut.abort();
          const timers = [setTimeout(letGo, opts.exportSendMs ?? EXPORT_SEND_MS), setTimeout(letGo, opts.exportIdleMs ?? EXPORT_IDLE_MS)] as const;
          try {
            // Hung up while the copy was being made: nobody to send it to.
            if (hungUp || res.destroyed || req.socket.destroyed) return true;
            // The account was deleted while it was being made.
            if (place.ended) {
              message(res, 403, "Start again", FORM_REFUSED_WORDS, { href: "/account", text: "Your account" });
              return true;
            }
            const size = statSync(out.path).size;
            place.send(size, letGo, out.cleanup);
            res.writeHead(200, {
              "Content-Type": readable ? "application/zip" : "application/vnd.sqlite3",
              "Content-Disposition": `attachment; filename="${out.filename.replace(/[^A-Za-z0-9._-]/g, "_")}"`,
              "Content-Length": String(size),
              "Cache-Control": "no-store",
              "X-Content-Type-Options": "nosniff",
            });
            // `pipeline` closes the file and the response whatever happens, and rejects on an early hang-up.
            // …and a deadline, and a shorter one while nothing is taken: a reader may stall, and a runtime may never
            // report a hang-up that comes after the form was read (bun 1.3: no close event, and the pipe waits forever).
            const taken = async function* (file: AsyncIterable<Buffer>): AsyncIterable<Buffer> {
              for await (const part of file) {
                timers[1].refresh();
                yield part;
              }
            };
            await pipeline(createReadStream(out.path), taken, res, { signal: cut.signal });
            sent = true;
          } catch {
            /* a hang-up mid-send, or the file failed after the headers went: nothing more to say to this response */
          } finally {
            for (const t of timers) clearTimeout(t);
            out.cleanup();
          }
          // Audited only when the whole file went.
          if (sent) opts.accounts.audit(personId, null, "account.exported", readable ? "readable" : null);
          return true;
        } finally {
          place.done();
          res.off("close", onHangUp);
          req.socket.off("close", onHangUp);
          req.off("aborted", onHangUp);
        }
      }
    }
    // PLG1: make a hooks key (shown once, on this answer: no-store, never in a URL) or revoke one. Active
    // accounts only (a pending delete has none to make), CSRF-bound and same-origin like every form here.
    // PLG1, behind its own switch (Mike's word first): the cloud plugin with a new key inside, as a download.
    if (p === "/account/hooks-plugin" && req.method === "POST") {
      const zipOf = opts.hooksPluginZip;
      if (zipOf === undefined) return false;
      // PLG1-Q1: someone the allowlist leaves out finds no form here, before any key is made.
      const asker = personOf(req);
      if (asker !== null && opts.hooksPluginFor?.(asker) === false) return false;
      const browser = parseCookies(req).get(names.browser);
      const form = await readForm(req);
      const personId = personOf(req);
      if (form === null || !sameOrigin(req, opts.publicOrigin) || !csrf.check(browser, form.get("csrf"), personId) || personId === null) {
        message(res, 403, "Start again", FORM_REFUSED_WORDS, { href: "/account", text: "Your account" });
        return true;
      }
      const made = zipOf(personId);
      if (!made.ok) {
        const limit = made.reason === "limit";
        message(res, limit ? 409 : 403, limit ? "Too many keys" : "Start again", limit ? HOOKS_KEYS_WORDS.limit : "This account can't make keys now.", { href: "/account#hooks-keys", text: "Your plugin keys" });
        return true;
      }
      res.writeHead(200, {
        "Content-Type": "application/zip",
        "Content-Disposition": 'attachment; filename="counterparts-cloud.zip"',
        "Content-Length": String(made.zip.length),
        // WALK6: tells the page the download began (`PLUGIN_SCRIPT`). Not HttpOnly on purpose; it holds nothing.
        "Set-Cookie": `${PLUGIN_ZIP_COOKIE}=1; Path=/account; SameSite=Lax; Max-Age=60${names.secure ? "; Secure" : ""}`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(made.zip);
      return true;
    }
    if ((p === "/account/hooks-key" || p === "/account/hooks-key/revoke") && req.method === "POST") {
      const keys = opts.hooksKeys;
      if (keys === undefined) return false;
      const browser = parseCookies(req).get(names.browser);
      const form = await readForm(req);
      const personId = personOf(req);
      if (form === null || !sameOrigin(req, opts.publicOrigin) || !csrf.check(browser, form.get("csrf"), personId) || personId === null) {
        message(res, 403, "Start again", FORM_REFUSED_WORDS, { href: "/account", text: "Your account" });
        return true;
      }
      if (p === "/account/hooks-key/revoke") {
        keys.revoke(personId, form.get("id"));
        redirect(res, "/account#hooks-keys");
        return true;
      }
      const made = keys.issue(personId, form.get("label"));
      if (!made.ok) {
        const limit = made.reason === "limit";
        message(res, limit ? 409 : 403, limit ? "Too many keys" : "Start again", limit ? HOOKS_KEYS_WORDS.limit : "This account can't make keys now.", { href: "/account#hooks-keys", text: "Your account" });
        return true;
      }
      const nonce = randomBytes(16).toString("base64");
      page(res, 200, {
        title: "Your new key",
        nonce,
        body: `<h1>Your new key</h1>
<p><strong>${escapeHtml(HOOKS_KEYS_WORDS.shownOnce)}</strong></p>
<p><code id="cp-key">${escapeHtml(made.key)}</code></p>
<button type="button" class="cp-copy" data-copy="cp-key">Copy the key</button>
<p><a href="/account#hooks-keys">Back to your account</a></p>
<script nonce="${nonce}">${COPY_SCRIPT}</script>`,
      });
      return true;
    }
    // Sync switched off: these two addresses are nobody's.
    if ((p === "/account/waiting" && opts.connections?.waiting === undefined) || (p === "/account/computer-name" && opts.connections?.renameComputer === undefined)) return false;
    if (p === "/account/waiting" && req.method === "GET") {
      req.resume();
      const browser = browserOf(req, res);
      const personId = personOf(req);
      const waiting = personId === null ? null : ((await opts.connections?.waiting?.(personId)) ?? null);
      if (personId === null || waiting === null || waiting.clearable.n === 0) {
        redirect(res, "/account");
        return true;
      }
      const { n, since } = waiting.clearable;
      const { when } = connectionTimes(opts.accounts.person(personId)!.timeZone);
      const connected = ((await opts.connections?.computers?.(personId)) ?? []).some((c) => c.active && c.joined !== false);
      const say = [...(connected ? [SYNC_CLEAR_WORDS.connected] : []), SYNC_CLEAR_WORDS.how, ...(waiting.n > n ? [SYNC_CLEAR_WORDS.kept] : [])];
      page(res, 200, {
        title: SYNC_CLEAR_WORDS.title,
        body: `<h1>${escapeHtml(SYNC_CLEAR_WORDS.title)}</h1><p>${escapeHtml(SYNC_CLEAR_WORDS.lead(n, when(since)))}</p>
${say.map((s) => `<p>${escapeHtml(s)}</p>`).join("\n")}
<form method="post" action="/account/waiting"><input type="hidden" name="csrf" value="${escapeHtml(csrf.token(browser, personId))}"><input type="hidden" name="shown" value="${escapeHtml(waiting.shown)}"><button type="submit">${escapeHtml(SYNC_CLEAR_WORDS.button(n))}</button></form>
<p><a href="/account">${escapeHtml(SYNC_CLEAR_WORDS.keep)}</a></p>`,
      });
      return true;
    }
    if (p === "/account/waiting" && req.method === "POST") {
      const form = await readForm(req);
      const personId = personOf(req);
      if (form === null || !sameOrigin(req, opts.publicOrigin) || !csrf.check(parseCookies(req).get(names.browser), form.get("csrf"), personId) || personId === null) {
        message(res, 403, "Start again", FORM_REFUSED_WORDS, { href: "/account", text: "Your account" });
        return true;
      }
      const n = (await opts.connections?.clearWaiting?.(personId, form.get("shown") ?? "")) ?? null;
      message(res, n === null ? 503 : 200, n === null ? "Not cleared" : n === 0 ? "Nothing cleared" : "Cleared", n === null ? SYNC_CLEAR_WORDS.failed : SYNC_CLEAR_WORDS.done(n), { href: "/account", text: "Your account" });
      return true;
    }
    if (p === "/account/import/doing" && req.method === "GET") {
      // What the signed-in person's own move-in is doing now: one of `MOVE_IN_DOING`'s sentences, or null.
      if (opts.moveIn === undefined) return false;
      req.resume();
      const personId = personOf(req);
      res.writeHead(personId === null ? 401 : 200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
      res.end(JSON.stringify(personId === null ? {} : { words: opts.moveIn.doing(personId) }));
      return true;
    }
    if (p === "/account/import/undo" && req.method === "POST") {
      if (opts.moveIn === undefined) return false;
      const browser = parseCookies(req).get(names.browser);
      const form = await readForm(req);
      const personId = personOf(req);
      if (form === null || !sameOrigin(req, opts.publicOrigin) || !csrf.check(browser, form.get("csrf"), personId) || personId === null) {
        message(res, 403, "Start again", FORM_REFUSED_WORDS, { href: "/account", text: "Your account" });
        return true;
      }
      const back = await opts.moveIn.undo(personId);
      message(res, back.ok ? 200 : back.status, back.ok ? "Undone" : "Not undone", back.ok ? (back.words ?? MOVE_IN_WORDS.unmerged()) : back.words, { href: "/account#move-in", text: "Your account" });
      return true;
    }
    if ((p === "/account/timezone" || p === "/account/disconnect" || p === "/account/computer-name" || p === "/account/setup-done" || p === "/logout") && req.method === "POST") {
      const browser = parseCookies(req).get(names.browser);
      const form = await readForm(req);
      // Signing out is open to a pending delete too; the other two are not (R6).
      const personId = personOf(req) ?? (p === "/logout" ? pendingOf(req) : null);
      if (form === null || !sameOrigin(req, opts.publicOrigin) || !csrf.check(browser, form.get("csrf"), personId) || personId === null) {
        message(res, 403, "Start again", FORM_REFUSED_WORDS, { href: "/account", text: "Your account" });
        return true;
      }
      if (p === "/logout") {
        signOut(req, res);
        redirect(res, "/login");
        return true;
      }
      // DIR1: "I've done these" on the steps: they fold for good (`unfinishedSetupOf`), and Home is where they go next.
      if (p === "/account/setup-done") {
        opts.accounts.noteSetupDone(personId, "button");
        redirect(res, "/dashboard/");
        return true;
      }
      if (p === "/account/computer-name") {
        const name = computerLabel(form.get("name"));
        const done = name !== null && (await opts.connections?.renameComputer?.(personId, form.get("id") ?? "", name)) === true;
        if (done) redirect(res, "/account");
        else message(res, 400, "Not renamed", name === null ? "Give it a name of up to 60 characters." : "That computer hasn't synced yet, or isn't connected any more.", { href: "/account", text: "Back" });
        return true;
      }
      if (p === "/account/disconnect") {
        const id = form.get("id");
        if (id !== null && opts.connections !== undefined) await opts.connections.disconnect(personId, id);
        redirect(res, "/account");
        return true;
      }
      if (!opts.accounts.setTimeZone(personId, form.get("tz"))) {
        message(res, 400, "Not a time zone", "Use a name like America/Denver or Europe/Berlin.", { href: "/account", text: "Back" });
        return true;
      }
      redirect(res, "/account");
      return true;
    }
    return false;
  };

  return { route, personOf, browserOf, signOut, csrf, cookieNames: names };
}
