/**
 * SIGN-IN EMAILS ASKED FOR AGAINST SIGN-IN LINKS USED, BY THE DAY (2026-12-28): do we lose people before the first click?
 *
 * `funnel` starts at the click: `login_links` rows are erased a day after they expire, so someone whose email went to
 * spam leaves nothing. These totals say how many there are. Whole numbers per UTC day in the control database's
 * `day_counts` (`spend.ts#DayCounts`, pot `sign-in`), names from the fixed list below: no address, hash, id, IP or row
 * per person, and nothing that ties a count to anyone.
 *
 * THE DAY is always the day the link was ASKED FOR, whichever count it is: a link asked for at 23:55 and used at 00:05
 * is a use on the first day. So a day's `used` is a share of that day's `asked`.
 *
 * NEW or KNOWN is what the address was when the link was asked for (no account, or one), for the use too: a new
 * person's second link stays `new` though the first made the account.
 *
 * ONE ADDRESS, ONE ASK A DAY: someone who presses "Send again" three times and uses one link is asked 1, used 1, not a
 * third. Told from the rows `login_links` still holds at that moment (a day's rows all outlive the day); nothing is
 * added to them. What that leaves: an address that asks at 23:59 and again at 00:01 is asked on two days, and one that
 * signs up and signs in again the same day is once under `new` and once under `known`. `emails` counts every one.
 *
 * OURS LEFT OUT at the time of counting: `funnel.ts`'s patterns (built in, and `HOSTED_FUNNEL_OURS` as the server
 * started with it) and any person with a `kind` (a reviewer). They are not counted anywhere, so `--include-ours` can't
 * bring them back.
 *
 * NOT HERE: an ask refused before a link was made (a bad address, the hourly email cap, a suspended account, the page's
 * own limits), and why an email that was accepted wasn't used: spam, a bounce and a change of mind look the same.
 */
import type { Accounts } from "./accounts.js";
import { utcDay } from "./accounts.js";

export const LINK_POT = "sign-in";

/**
 * THE PAGE AFTER ALLOW (`oauth.ts#arrivalPage`): does its one more press lose people? Each time it is shown, and each time
 * a connect it was shown for then finished, on the day it was shown. Someone who starts over is shown it twice. What ties a
 * finish to its page is held in memory only, so one finished after a restart reads as not finished.
 */
export const ARRIVAL_COUNT = { shown: "after-allow:shown", finished: "after-allow:finished" } as const;
const ARRIVALS_HELD = 1000;

export type LinkWho = "new" | "known";

/** Each count's name, after `new:` or `known:`, and when it goes up by one. All on the day the link was asked for. */
export const LINK_COUNT = {
  /** The page made a link and handed its email to the mailer, for an address with no earlier such link that day. */
  asked: "asked",
  /** The same, when that ask came from the middle of connecting an AI (`next` an /oauth/ page). A part of `asked`. */
  askedConnecting: "asked:connecting",
  /** Every link made and handed to the mailer, "Send again" included. */
  emails: "emails",
  /** The mailer refused one or failed (the `mail.failed` audit row's moment). A part of `emails`; not taken off `asked`. */
  mailFailed: "mail-failed",
  /** Signed in or up by the emailed link's press; only the first link used of those the address asked for that day. */
  usedLink: "used:link",
  /** The same, by the 6-digit code. */
  usedCode: "used:code",
  /**
   * Either, when it went on to connecting an AI. A part of the two above. Read it beside `asked:connecting` loosely: it
   * goes by where the USE was headed, and a connect's link opened in another browser can only be used for the account.
   */
  usedConnecting: "used:connecting",
} as const;

/** What `Accounts#linkFacts` tells of one link's row: yes, no and a time, never the address. */
export interface LinkFacts {
  readonly askedAt: number;
  readonly fresh: boolean;
  readonly ours: boolean;
  /** No earlier link that day for the same address, with the same standing (new, or known). */
  readonly firstAsk: boolean;
  /** No other link of that day's for the same address has been used. */
  readonly firstUse: boolean;
}

/** The sign-in page's side (`pages.ts`). No method here throws or answers anything: a count, never a gate. */
export class LinkCounts {
  private readonly accounts: Accounts;
  private readonly ours: readonly string[];
  private readonly onFailed: (() => void) | undefined;
  private readonly now: () => number;
  private failed = false;
  /** Connects shown the page after Allow and not finished yet: the grant, and the day. Never written down. */
  private readonly arrivals = new Map<string, string>();

  /** `ours`: LIKE patterns (`funnel.ts#likeOf`). `onFailed` is told once per process. */
  constructor(opts: { accounts: Accounts; ours: readonly string[]; now?: () => number; onFailed?: () => void }) {
    this.accounts = opts.accounts;
    this.ours = opts.ours;
    this.now = opts.now ?? Date.now;
    this.onFailed = opts.onFailed;
  }

  /**
   * A link was made and its email handed to the mailer. Counted after the page is answered: only a link that was sent is
   * counted, so a count before the answer would say by its time whether the ask was refused (`Accounts#requestLink`).
   */
  asked(linkId: string, connecting: boolean): void {
    setImmediate(() => {
      this.count(linkId, (f) => [LINK_COUNT.emails, ...(f.firstAsk ? [LINK_COUNT.asked, ...(connecting ? [LINK_COUNT.askedConnecting] : [])] : [])]);
    });
  }

  mailFailed(linkId: string): void {
    this.count(linkId, () => [LINK_COUNT.mailFailed]);
  }

  /** A link signed someone in or up. Called at once, before any other use can be, so exactly one is the day's first. */
  used(linkId: string, how: "link" | "code", connecting: boolean): void {
    this.count(linkId, (f) => (f.firstUse ? [how === "link" ? LINK_COUNT.usedLink : LINK_COUNT.usedCode, ...(connecting ? [LINK_COUNT.usedConnecting] : [])] : []));
  }

  /** The page after Allow is about to be shown for this connect. */
  arrivalShown(personId: string, grantId: string): void {
    this.quietly(() => {
      if (this.accounts.isOurs(personId, this.ours)) return;
      const day = utcDay(this.now());
      const oldest = this.arrivals.size >= ARRIVALS_HELD ? this.arrivals.keys().next().value : undefined;
      if (oldest !== undefined) this.arrivals.delete(oldest);
      this.arrivals.set(grantId, day);
      this.accounts.dayCounts.add(LINK_POT, day, ARRIVAL_COUNT.shown);
    });
  }

  /** A connect finished (its code was exchanged): counted when that page was shown for it, once. */
  arrivalFinished(grantId: string): void {
    this.quietly(() => {
      const day = this.arrivals.get(grantId);
      if (day === undefined) return;
      this.arrivals.delete(grantId);
      this.accounts.dayCounts.add(LINK_POT, day, ARRIVAL_COUNT.finished);
    });
  }

  private count(linkId: string, names: (f: LinkFacts) => readonly string[]): void {
    this.quietly(() => {
      const f = this.accounts.linkFacts(linkId, this.ours);
      if (f === null || f.ours) return;
      for (const name of names(f)) this.accounts.dayCounts.add(LINK_POT, utcDay(f.askedAt), `${f.fresh ? "new" : "known"}:${name}`);
    });
  }

  private quietly(add: () => void): void {
    try {
      add();
    } catch {
      if (this.failed) return;
      this.failed = true;
      try {
        this.onFailed?.();
      } catch {
        /* a log, not a gate */
      }
    }
  }
}

/** How many UTC days `funnel` prints, today included. */
export const LINK_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface LinkCountRow {
  readonly day: string;
  readonly name: string;
  readonly n: number;
}

/** `funnel`'s lines: `first` is the day of the first count ever (null: none yet), `rows` this pot's counts. */
export function renderLinkCounts(input: { readonly first: string | null; readonly rows: readonly LinkCountRow[] }, now: number): string[] {
  const { first, rows } = input;
  const head = "sign-in emails asked for, and used (by the UTC day of the ask; one address counts once a day; our own and test addresses left out):";
  if (first === null) return [head, "  nothing counted yet"];
  const today = utcDay(now);
  const window = Array.from({ length: LINK_DAYS }, (_, i) => utcDay(now - (LINK_DAYS - 1 - i) * DAY_MS)).filter((d) => d >= first);
  const sum = (who: LinkWho, days: readonly string[], ...names: string[]): number => rows.filter((r) => days.includes(r.day) && names.some((n) => r.name === `${who}:${n}`)).reduce((a, r) => a + r.n, 0);
  const c = LINK_COUNT;
  const line = (label: string, who: LinkWho, days: readonly string[]): string => {
    const asked = sum(who, days, c.asked);
    const used = sum(who, days, c.usedLink, c.usedCode);
    const cells = [asked, used, asked === 0 ? "-" : `${String(Math.round((100 * used) / asked))}%`, sum(who, days, c.usedLink), sum(who, days, c.usedCode), sum(who, days, c.emails), sum(who, days, c.mailFailed)];
    return `  ${label.padEnd(12)}${cells.map((v) => String(v).padStart(9)).join("")}`;
  };
  const page = (name: string): number => rows.filter((r) => window.includes(r.day) && r.name === name).reduce((a, r) => a + r.n, 0);
  const connecting = (who: LinkWho): string => `asked ${String(sum(who, window, c.askedConnecting))}, used ${String(sum(who, window, c.usedConnecting))}`;
  return [
    head,
    `  counted since ${first}, a part day; ${window.length < LINK_DAYS ? "every day since" : `the last ${String(LINK_DAYS)} days`}`,
    "  new people (no account when they asked):",
    `  ${"day".padEnd(12)}${["asked", "used", "used %", "by link", "by code", "emails", "failed"].map((h) => h.padStart(9)).join("")}`,
    ...window.map((d) => `${line(d, "new", [d])}${d === today ? " (so far)" : ""}`),
    line("all", "new", window),
    `  of these, while connecting an AI: ${connecting("new")}`,
    "  people with an account already:",
    line("all", "known", window),
    `  of these, while connecting an AI: ${connecting("known")}`,
    `  the page after Allow on claude.ai: shown ${String(page(ARRIVAL_COUNT.shown))} times, the connect then finished ${String(page(ARRIVAL_COUNT.finished))} (someone who starts over is counted twice, and a restart can lose a finish)`,
    "  (emails: every one sent, Send again included; failed: the mail service refused it. An email in spam, a bounce and a change of mind all read as asked and not used)",
  ];
}
