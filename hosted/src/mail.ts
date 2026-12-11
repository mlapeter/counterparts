/**
 * `main.ts mail` (MAIL1, 2026-12-11): WHO GOT WHICH EMAIL, per account, masked.
 *
 * The sibling of `funnel.ts`, read the same way (its `readFile`: the driver opened read-only, no `Accounts`, no
 * `OidcStore`, refusals in fixed words), safe beside the running server. It opens no person's store.
 *
 * One row per account that exists now and is not ours (`funnel.ts#OUR_ADDRESSES`, `HOSTED_FUNNEL_OURS`, reviewers;
 * `--include-ours` lists everyone): the address masked (first character, `***`, the domain: `m***@example.com`; a
 * full address never leaves this process), the sign-up day (the server's local day), connected yes or no, opted out
 * yes or no, and every mail on record for them.
 *
 * CONNECTED is the day-two nudge's own test: an OAuth grant (`oauth.sqlite`, what `app.ts` hands `onboarding` as
 * `connected`) or a tool call on record (`people.last_seen_on`, what `nudgesDue` leaves out).
 *
 * OPTED OUT: any email address of theirs has its sha256 in `mail_opt_outs` (`Accounts#emailOptedOut`'s own test).
 *
 * MAIL ON RECORD is the `audit` table's rows whose action starts `mail.`, found generically, so a new kind (a
 * one-off batch audited `mail.note.<name>`) shows with no change here. `mail.welcome`, `mail.nudge`, `mail.note.*`
 * are sends; `*.failed` is shown as failed; `mail.unsubscribed` is the opt-out, shown as that, not as a send. WHAT IT
 * CAN'T SEE: a mail nobody audited (a batch sent outside the app without an audit row), and a sign-in link or code
 * (transactional, never audited). A deleted account's addresses are erased, so it is listed by an 8-character id
 * prefix only, and only if mail is on record for it.
 *
 * A FAILED SEND is a claim row (`mail.welcome`, `mail.nudge`: audited before the send) and then a `.failed` row
 * (`onboarding.ts`). Each `.failed` row absorbs one earlier claim of the same kind for that account, so it shows once,
 * as failed, and the footer counts it as failed, not sent.
 */
import { createHash } from "node:crypto";

import { likeOf, patternsFrom, readFile, Refused, refusals } from "./funnel.js";

export interface MailEvent {
  readonly action: string;
  readonly at: number;
}

export interface MailRow {
  /** The masked address, or a short id prefix when no address is left. */
  readonly who: string;
  readonly signedUp: number;
  readonly connected: boolean;
  readonly optedOut: boolean;
  readonly deleted: boolean;
  readonly mails: readonly MailEvent[];
}

export interface MailInput {
  readonly rows: readonly MailRow[];
  readonly excluded: number | null;
  readonly extraPatterns: number;
  /** Deleted accounts with no mail on record, not listed. */
  readonly deletedQuiet: number;
  /** Mail audit rows no account owns (a failed sign-in mail, an opt-out for an address with no account). */
  readonly unowned: readonly MailEvent[];
  readonly noOauthDb: boolean;
}

/** `m***@example.com`: the first character, three stars, the domain. Never more of the address. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  return at <= 0 ? "***" : `${[...email][0]}***${email.slice(at)}`;
}

/** The server's local calendar day, YYYY-MM-DD. */
export function localDay(ms: number): string {
  const d = new Date(ms);
  const two = (n: number): string => String(n).padStart(2, "0");
  return `${String(d.getFullYear())}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

const sha256 = (s: string): string => createHash("sha256").update(s).digest("hex");

/** How an audit action reads: "welcome 2026-12-04", "nudge (failed) 2026-12-05". `mail.unsubscribed` is not a send. */
export function mailWords(e: MailEvent): string {
  const failed = e.action.endsWith(".failed");
  const kind = (failed ? e.action.slice(0, -".failed".length) : e.action).slice("mail.".length);
  return `${kind}${failed ? " (failed)" : ""} ${localDay(e.at)}`;
}

const isSend = (e: MailEvent): boolean => e.action !== "mail.unsubscribed";

/**
 * A claim and its `.failed` row are one failed send: drop one earlier claim of the same kind per `.failed` row. The
 * `.failed` row keeps its place and its day.
 */
export function pairFailures(mails: readonly MailEvent[]): MailEvent[] {
  const absorbed = new Set<number>();
  mails.forEach((f, j) => {
    if (!f.action.endsWith(".failed")) return;
    const claim = f.action.slice(0, -".failed".length);
    // Only a claim BEFORE the failure, the nearest one not already paired: a later send of the same kind stays a send.
    for (let i = j - 1; i >= 0; i--) {
      if (mails[i]!.action === claim && !absorbed.has(i)) {
        absorbed.add(i);
        break;
      }
    }
  });
  return mails.filter((_, i) => !absorbed.has(i));
}

export function renderMail(input: MailInput): string {
  const { rows } = input;
  const lines = ["mail: who got which email (masked; from the audit table's `mail.*` rows; days are this server's local days)"];
  if (input.excluded === null) lines.push("excluded: none (--include-ours: our own, test and reviewer accounts are listed)");
  else lines.push(`excluded: ${String(input.excluded)} (our own, test and reviewer accounts; ${input.extraPatterns > 0 ? `built-in patterns and ${String(input.extraPatterns)} from HOSTED_FUNNEL_OURS` : "built-in patterns only; HOSTED_FUNNEL_OURS is not set"})`);
  lines.push(`listed: ${String(rows.length)}; deleted accounts with no mail on record, not listed: ${String(input.deletedQuiet)}`);
  if (input.noOauthDb) lines.push("note: there is no control/oauth.sqlite; connected is read from tool calls only");
  lines.push("can't see: a mail sent without an audit row (a batch sent outside the app and never audited), and sign-in links or codes (never audited)");
  lines.push("");
  lines.push(`  ${"who".padEnd(32)}${"signed up".padEnd(12)}${"connected".padEnd(11)}${"opted out".padEnd(11)}mail sent`);
  for (const r of rows) {
    const sent = pairFailures(r.mails).filter(isSend).map(mailWords);
    const who = r.deleted ? `${r.who} (deleted)` : r.who;
    lines.push(`  ${who.padEnd(32)}${(r.deleted ? "-" : localDay(r.signedUp)).padEnd(12)}${(r.deleted ? "-" : r.connected ? "yes" : "no").padEnd(11)}${(r.deleted ? "-" : r.optedOut ? "yes" : "no").padEnd(11)}${sent.length > 0 ? sent.join(", ") : "none"}`);
  }
  lines.push("");
  lines.push("mail on record, by kind (all accounts above, plus mail no listed account owns):");
  const counts = new Map<string, number>();
  const count = (e: MailEvent): void => {
    const k = e.action;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  };
  for (const r of rows) pairFailures(r.mails).forEach(count);
  const owned = new Set(counts.keys());
  for (const e of input.unowned) count(e);
  for (const k of [...counts.keys()].sort()) lines.push(`  ${k.padEnd(28)}${String(counts.get(k)).padStart(4)}${owned.has(k) ? "" : "  (no listed account)"}`);
  if (counts.size === 0) lines.push("  none on record");
  return lines.join("\n");
}

interface PersonRow {
  id: string;
  created_at: number;
  state: string;
  last_seen_on: string | null;
  ours: number;
}

/** Read both control files and render, or a refusal in fixed words. Never makes, changes or migrates anything. */
export function mailCommand(
  paths: { accounts: string; oauth: string },
  opts: { includeOurs?: boolean; env?: Record<string, string | undefined>; now?: number } = {},
): { text: string } | { refusal: string } {
  const now = opts.now ?? Date.now();
  const patterns = patternsFrom(opts.env ?? {});
  try {
    const control = readFile(paths.accounts, "control/accounts.sqlite", false, (db) => {
      const likes = patterns.all.map(likeOf);
      const match = likes.map(() => "i.value LIKE ? ESCAPE '\\'").join(" OR ");
      const people = db
        .prepare(
          `SELECT p.id, p.created_at, p.state, p.last_seen_on,
             (p.kind IS 'reviewer' OR EXISTS (SELECT 1 FROM identities i WHERE i.person_id = p.id AND i.kind = 'email' AND (${match}))) AS ours
           FROM people p ORDER BY p.created_at, p.id`,
        )
        .all(...likes) as PersonRow[];
      const emails = db.prepare("SELECT person_id, value FROM identities WHERE kind = 'email'").all() as { person_id: string; value: string }[];
      const optedOut = new Set((db.prepare("SELECT email_hash FROM mail_opt_outs").all() as { email_hash: string }[]).map((r) => r.email_hash));
      const audit = db.prepare("SELECT person_id, action, at FROM audit WHERE action LIKE 'mail.%' ORDER BY at, rowid").all() as { person_id: string | null; action: string; at: number }[];
      return { people, emails, optedOut, audit };
    }, "mail")!;
    const grants = readFile(paths.oauth, "control/oauth.sqlite", true, (db) => {
      const rows = db.prepare("SELECT DISTINCT account_id FROM oidc WHERE model = 'Grant' AND account_id IS NOT NULL AND (expires_at IS NULL OR expires_at > ?)").all(now) as { account_id: string }[];
      return new Set(rows.map((r) => r.account_id));
    }, "mail");

    const addresses = new Map<string, string[]>();
    for (const e of control.emails) addresses.set(e.person_id, [...(addresses.get(e.person_id) ?? []), e.value.trim().toLowerCase()]);
    const mailOf = new Map<string, MailEvent[]>();
    const unowned: MailEvent[] = [];
    const ids = new Set(control.people.map((p) => p.id));
    for (const a of control.audit) {
      const ev = { action: a.action, at: a.at };
      if (a.person_id !== null && ids.has(a.person_id)) mailOf.set(a.person_id, [...(mailOf.get(a.person_id) ?? []), ev]);
      else unowned.push(ev);
    }

    let excluded = 0;
    let deletedQuiet = 0;
    const rows: MailRow[] = [];
    for (const p of control.people) {
      const mails = mailOf.get(p.id) ?? [];
      if (p.state === "deleted") {
        // Their addresses are erased: they can't be masked, matched against the exclusions or checked for an opt-out.
        if (mails.length === 0) deletedQuiet += 1;
        else rows.push({ who: p.id.slice(0, 8), signedUp: p.created_at, connected: false, optedOut: false, deleted: true, mails });
        continue;
      }
      if (p.ours === 1 && opts.includeOurs !== true) {
        excluded += 1;
        continue;
      }
      const mine = addresses.get(p.id) ?? [];
      rows.push({
        who: mine.length > 0 ? maskEmail(mine[0]!) : p.id.slice(0, 8),
        signedUp: p.created_at,
        connected: p.last_seen_on !== null || (grants?.has(p.id) ?? false),
        optedOut: mine.some((a) => control.optedOut.has(sha256(a))),
        deleted: false,
        mails,
      });
    }
    return { text: renderMail({ rows, excluded: opts.includeOurs === true ? null : excluded, extraPatterns: patterns.extra, deletedQuiet, unowned, noOauthDb: grants === null }) };
  } catch (err) {
    if (err instanceof Refused) return { refusal: err.message };
    return { refusal: refusals("control", "mail").unreadable };
  }
}
