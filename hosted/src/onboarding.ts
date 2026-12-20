/**
 * A NEW ACCOUNT'S TWO EMAILS (EM1, Mike 2026-12-02): a welcome right after the sign-up's first sign-in, and
 * one day-two nudge, 48 hours after sign-up, only if nothing has connected (no OAuth grant, no tool call).
 *
 * Only for accounts an email sign-up made while this was on (`people.onboard_mail`, `Accounts#claimWelcome`):
 * never an account from before, a reviewer's, or one made by another way in. Each email is claimed in the
 * control database BEFORE it is sent and the claim is never released, so each goes AT MOST ONCE, across
 * restarts and two sweeps at once; a failed send is audited (`mail.welcome.failed`, `mail.nudge.failed`) and
 * logged by store tag, never the address, and not tried again. Replies go to `SUPPORT_REPLY_TO`.
 *
 * The cap: nudges claimed in a clock hour (their `mail.nudge` audit rows) stay within the operator's hourly
 * email cap (`spots emails M`, EC1); the rest wait for a later tick. They are not counted in EC1's
 * `email_hours`, so a sweep never makes a sign-up "busy". The welcome is one per sign-up, and every sign-up
 * already came through a counted ask (or an invite), so it needs no count of its own.
 *
 * "Stop these emails" (EM2, `unsubscribe.ts`): both carry the person's own stop link, in the text and the HTML,
 * and the RFC 8058 one-click headers pointing at it. An address that used it (`mail_opt_outs`) gets neither.
 */
import type { Accounts } from "./accounts.js";
import type { Mailer } from "./egress.js";
import { SUPPORT_REPLY_TO, connectingWelcomeMail, nudgeMail, welcomeMail } from "./email.js";
import { cameThroughSite } from "./directory-arrival.js";
import { unsubscribeHeaders } from "./unsubscribe.js";

export interface OnboardingOptions {
  readonly accounts: Accounts;
  readonly mailer: Mailer;
  readonly publicOrigin: string;
  /** EM2: this person's "stop these emails" link for this address (`UnsubscribeTokens#url`). */
  readonly unsubscribeUrl: (personId: string, email: string) => string;
  /** Does this person hold an OAuth grant (an AI connected, even if it never called a tool)? */
  readonly connected: (personId: string) => boolean;
  /** A send that failed, by the person's store (the caller tags it); never the address. */
  readonly onFailed?: (which: "welcome" | "nudge", storeId: string | null) => void;
  /** DIR3: is the claude.ai plugin's download offered to this person? Absent: no. */
  readonly pluginOffered?: (personId: string) => boolean;
  /** DIR1: the welcome for a sign-up inside a claude.ai connect (`email.ts#connectingWelcomeMail`); off unless set (Mike's words wait). */
  readonly connectingWelcome?: boolean;
}

export interface Onboarding {
  /** A sign-up just made this person: the welcome, once. Not awaited by the page; never rejects. */
  welcome(personId: string, how?: { readonly claudeAiConnect: boolean }): Promise<void>;
  /** The timer's pass: every nudge now due, within the hour's cap. Resolves to how many were sent. Never rejects. */
  sweep(): Promise<number>;
}

export function onboarding(opts: OnboardingOptions): Onboarding {
  const { accounts } = opts;
  const failed = (which: "welcome" | "nudge", personId: string): void => {
    // It can land long after the page (a provider's timeout), on a closed or busy database: never a throw from here.
    let storeId: string | null = null;
    try {
      storeId = accounts.person(personId)?.storeId ?? null;
      accounts.audit(personId, storeId, `mail.${which}.failed`, null);
    } catch {
      /* the log line below still says it */
    }
    try {
      opts.onFailed?.(which, storeId);
    } catch {
      /* a log, not a gate */
    }
  };
  const send = async (personId: string, build: (origin: string, unsubscribe: string) => { subject: string; text: string; html: string }): Promise<boolean> => {
    const to = accounts.person(personId)?.email ?? null;
    if (to === null) return false;
    const stop = opts.unsubscribeUrl(personId, to);
    await opts.mailer.send({ to, ...build(opts.publicOrigin, stop), replyTo: SUPPORT_REPLY_TO, headers: unsubscribeHeaders(stop) });
    return true;
  };
  let sweeping = false;
  return {
    async welcome(personId: string, how?: { readonly claudeAiConnect: boolean }): Promise<void> {
      try {
        if (!accounts.claimWelcome(personId)) return;
        // DIR3: a sign-up made inside a claude.ai connect that didn't come through the site (a directory arrival)
        // gets the instructions' and the plugin's lines too. Any other welcome is as it was (WARM1: AI-neutral).
        // DIR1 (12-20): with `connectingWelcome` on, any sign-up made inside a claude.ai connect gets the welcome for
        // someone already connecting (`email.ts#connectingWelcomeMail`) instead.
        const plugin = (): boolean => opts.pluginOffered?.(personId) === true;
        const build =
          how?.claudeAiConnect === true && opts.connectingWelcome === true
            ? (origin: string, stop: string) => connectingWelcomeMail(origin, stop, { plugin: plugin() })
            : ((directory) => (origin: string, stop: string) => welcomeMail(origin, stop, directory))(how?.claudeAiConnect === true && !cameThroughSite(accounts.attributionOf(personId)) ? { plugin: plugin() } : undefined);
        if (!(await send(personId, build))) failed("welcome", personId);
      } catch {
        failed("welcome", personId);
      }
    },
    async sweep(): Promise<number> {
      // One pass at a time: two would each read the hour's count before the other's claims.
      if (sweeping) return 0;
      sweeping = true;
      let sent = 0;
      try {
        // Past the window (a week after sign-up) and never sent: settled, never sent late.
        accounts.expireNudges();
        const due = accounts.nudgesDue();
        if (due.length === 0) return 0;
        let left = accounts.emailCap().perHour - accounts.nudgesThisHour();
        for (const personId of due) {
          if (left <= 0) break;
          // Connected but never called a tool: no nudge, now or later.
          if (opts.connected(personId)) {
            accounts.skipNudge(personId);
            continue;
          }
          if (!accounts.claimNudge(personId)) continue;
          left -= 1;
          try {
            if (await send(personId, nudgeMail)) sent += 1;
            else failed("nudge", personId);
          } catch {
            failed("nudge", personId);
          }
        }
      } catch {
        /* the next tick looks again; nothing claimed was released */
      } finally {
        sweeping = false;
      }
      return sent;
    },
  };
}
