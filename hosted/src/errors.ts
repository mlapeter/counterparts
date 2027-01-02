/**
 * THE ERROR COUNTS (ERR1, Mike 2026-12-03: "do we hear about errors?"): sign-in (OAuth) errors and server
 * errors, counted BY KIND ONLY, for the operator's daily digest and the hourly alert (`alerts.ts#checkErrors`).
 * Our own, no third party: an error tracker would send request data out, against /privacy.
 *
 * A KIND is a short fixed label, built here from constants and never from what a request carried:
 *
 *   - `oauth.<endpoint>.<code>`: an OAuth error the library raised (oidc-provider's `authorization.error`,
 *     `grant.error`, `registration_create.error`, `revocation.error` events). The endpoint is one of four
 *     words; the code is one of `OAUTH_KINDS` (the error page's codes, `oauth.ts#OAUTH_ERROR_WORDS`, and the
 *     token endpoint's), anything else `other`. Never the error's description: it can echo the request.
 *   - `server.<where>.<Name>`: an error that became a 500 or a JSON-RPC "internal error" (`server.ts#ErrorWhere`,
 *     and `oauth` for the library's own `server_error`). Name is the error's class name when it looks like one
 *     (`TypeError`, `SqliteError`: an identifier ending in Error or Exception), else `Other`. Never its message
 *     or the route's path (a path can carry an id or a link's token). The container log's `[hosted] error` line
 *     has the code and the code locations.
 *   - `demo.crisis.<reason>` (CRISIS-DOWN, 12-19): the /try/ demo's crisis check failed, `reason` one of
 *     `DEMO_CHECK_REASONS` (timeout, error, unreadable). The demo calls it down and emails on its own streak
 *     (`demo.ts#checkFailed`); here it is in the digest, and past the hourly line like any kind.
 *
 * `count` takes only a kind `isKind` accepts, and holds at most `MAX_KINDS` a day: anything else is counted
 * as `other`. So no email address, token, query string, body or memory text can be stored or sent, whatever
 * calls it: the test plants them in a failing request and looks for them in the stored state and the email.
 *
 * STATE: counts by UTC day in memory, flushed to the control database (`settings`, `alert.errors.counts`, JSON)
 * on the ten-minute tick and at close, and read back at start: a deploy loses at most the last ten minutes'.
 * Never a write per error: an error storm is when the database may be what fails. The hour's window per kind
 * (for the hourly alert) is in memory only; a restart starts it again.
 */
import type { Accounts } from "./accounts.js";
import type { ErrorWhere } from "./server.js";

/** The OAuth codes counted by name: the error page's (WARM2, 16) and the token endpoint's. Anything else: `other`. */
export const OAUTH_KINDS: ReadonlySet<string> = new Set([
  "invalid_client",
  "unauthorized_client",
  "invalid_client_metadata",
  "invalid_redirect_uri",
  "invalid_request",
  "invalid_scope",
  "invalid_target",
  "unsupported_response_type",
  "unsupported_response_mode",
  "access_denied",
  "login_required",
  "interaction_required",
  "consent_required",
  "server_error",
  "temporarily_unavailable",
  "invalid_grant",
  "invalid_token",
  "unsupported_grant_type",
  "invalid_client_auth",
]);

/** oidc-provider's error events counted, and the endpoint word each gives the kind. */
export const OAUTH_EVENTS: Readonly<Record<string, string>> = {
  "authorization.error": "authorize",
  "grant.error": "token",
  "registration_create.error": "register",
  "revocation.error": "revoke",
};

/** Routine kinds: counted and in the digest, never the hourly alert. A person pressing Cancel happens in a healthy day. */
export const ROUTINE_KINDS: ReadonlySet<string> = new Set(["oauth.authorize.access_denied", "oauth.token.temporarily_unavailable"]);
/**
 * Kinds common in a healthy day, so on a line this many times the others' (`HIGH_LINE_TIMES`): an app's expired
 * refresh token (it signs in again). A refresh outage still reaches it within the hour.
 */
export const HIGH_LINE_KINDS: ReadonlySet<string> = new Set(["oauth.token.invalid_grant"]);
export const HIGH_LINE_TIMES = 10;

/** Where a server error happened (`server.ts#ErrorWhere`, and the OAuth library's own). */
const SERVER_WHERE: ReadonlySet<string> = new Set(["call", "door", "tenant", "route", "auth", "oauth"]);
/** An error's class name as counted: an identifier ending in Error or Exception. */
const CLASS_NAME = /^[A-Z][A-Za-z0-9]{0,50}(?:Error|Exception)$/;
const OAUTH_ENDPOINTS: ReadonlySet<string> = new Set(Object.values(OAUTH_EVENTS));

/** CRISIS-DOWN: why the demo's crisis check failed, as counted (`demo.crisis.<reason>`). */
export const DEMO_CHECK_REASONS: ReadonlySet<string> = new Set(["timeout", "error", "unreadable"]);

/**
 * Whether `kind` is one this module builds: `other`, `oauth.<one of four endpoints>.<one of OAUTH_KINDS or other>`,
 * `server.<one of six places>.<a class name or Other>`, or `demo.crisis.<one of DEMO_CHECK_REASONS>`. The last gate:
 * everything else is counted as `other`.
 */
export function isKind(kind: string): boolean {
  if (kind === "other") return true;
  const parts = kind.split(".");
  if (parts.length !== 3) return false;
  const [head, place, last] = parts as [string, string, string];
  if (head === "oauth") return OAUTH_ENDPOINTS.has(place) && (last === "other" || OAUTH_KINDS.has(last));
  if (head === "server") return SERVER_WHERE.has(place) && (last === "Other" || CLASS_NAME.test(last));
  if (head === "demo") return place === "crisis" && DEMO_CHECK_REASONS.has(last);
  return false;
}
/** Distinct kinds kept a day; past it, `other`. */
export const MAX_KINDS = 50;
/** The hourly alert's default: one kind this many times within an hour (`HOSTED_ERROR_ALERT_PER_HOUR`). */
export const ERRORS_PER_HOUR_DEFAULT = 20;
export const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const MINUTE_MS = 60 * 1000;

/** The kind for an OAuth library event, or null for an event not counted. */
export function oauthKind(event: string, code: unknown): string | null {
  const endpoint = OAUTH_EVENTS[event];
  if (endpoint === undefined) return null;
  return `oauth.${endpoint}.${typeof code === "string" && OAUTH_KINDS.has(code) ? code : "other"}`;
}

/** The kind for a server error: where, and the error's class name when it looks like one. */
export function serverKind(where: ErrorWhere | "oauth", err: unknown): string {
  let name: unknown;
  try {
    name = err !== null && typeof err === "object" ? (err as { name?: unknown }).name : undefined;
  } catch {
    /* a name getter that throws: Other */
  }
  const cls = typeof name === "string" && CLASS_NAME.test(name) ? name : "Other";
  return `server.${where}.${cls}`;
}

/** The UTC day of `ms`, `YYYY-MM-DD`. */
export function utcDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** The state's settings name (`alert.` is added by `Accounts#alertState`). */
export const COUNTS_STATE = "errors.counts";

export interface ErrorCountsOptions {
  readonly accounts: Accounts;
  readonly now?: () => number;
  /** One kind this many times within an hour pokes `onThreshold` (once an hour per kind, in this process). 0: never. */
  readonly perHour?: number;
  /** Told when a kind passes `perHour` in an hour (`alerts.ts` sends the email). A throw is swallowed. */
  onThreshold?: () => void;
}

export class ErrorCounts {
  readonly perHour: number;
  onThreshold: (() => void) | undefined;
  private readonly accounts: Accounts;
  private readonly now: () => number;
  /** day → kind → count. */
  private readonly days = new Map<string, Map<string, number>>();
  /** kind → minute → count: the last hour's window, by the minute (bounded, and not capped at the line). */
  private readonly recent = new Map<string, Map<number, number>>();
  /** kind → when it last poked `onThreshold`. */
  private readonly poked = new Map<string, number>();
  private dirty = false;

  constructor(opts: ErrorCountsOptions) {
    this.accounts = opts.accounts;
    this.now = opts.now ?? ((): number => Date.now());
    this.perHour = opts.perHour ?? ERRORS_PER_HOUR_DEFAULT;
    this.onThreshold = opts.onThreshold;
    this.load();
  }

  /** A kind's hourly line: `perHour`, ten times it for a common kind, 0 (never) for a routine one. */
  lineOf(kind: string): number {
    if (this.perHour <= 0 || ROUTINE_KINDS.has(kind)) return 0;
    return HIGH_LINE_KINDS.has(kind) ? this.perHour * HIGH_LINE_TIMES : this.perHour;
  }

  /** Count one server error (`serverKind`, inside the guard: an error whose `name` getter throws is `other`). Never throws. */
  countServer(where: ErrorWhere | "oauth", err: unknown): void {
    let kind = "other";
    try {
      kind = serverKind(where, err);
    } catch {
      /* other */
    }
    this.count(kind);
  }

  /** Count one error of `kind`. Never throws, never writes. */
  count(kind: string): void {
    try {
      const now = this.now();
      const day = utcDay(now);
      let kinds = this.days.get(day);
      if (kinds === undefined) this.days.set(day, (kinds = new Map()));
      let k = isKind(kind) ? kind : "other";
      if (!kinds.has(k) && kinds.size >= MAX_KINDS) k = "other";
      kinds.set(k, (kinds.get(k) ?? 0) + 1);
      this.dirty = true;
      const line = this.lineOf(k);
      if (line <= 0) return;
      let minutes = this.recent.get(k);
      if (minutes === undefined) this.recent.set(k, (minutes = new Map()));
      const minute = Math.floor(now / MINUTE_MS);
      minutes.set(minute, (minutes.get(minute) ?? 0) + 1);
      const last = this.poked.get(k);
      if (this.inLastHour(minutes, now) >= line && (last === undefined || now - last >= HOUR_MS)) {
        this.poked.set(k, now);
        this.onThreshold?.();
      }
    } catch {
      /* a count, not a gate */
    }
  }

  /** A copy of one UTC day's counts, kind → count (today's by default). */
  day(day: string = utcDay(this.now())): Record<string, number> {
    return Object.fromEntries(this.days.get(day) ?? []);
  }

  /** The days before today (UTC) that have counts, oldest first. */
  pastDays(): string[] {
    const today = utcDay(this.now());
    return [...this.days.keys()].filter((d) => d < today).sort();
  }

  /** The kinds at or past their line (`lineOf`) within the last hour: kind, its count in the hour, its line. */
  overThreshold(): [string, number, number][] {
    if (this.perHour <= 0) return [];
    const now = this.now();
    const out: [string, number, number][] = [];
    for (const [k, minutes] of this.recent) {
      const n = this.inLastHour(minutes, now);
      const line = this.lineOf(k);
      if (n === 0) this.recent.delete(k);
      else if (line > 0 && n >= line) out.push([k, n, line]);
    }
    return out.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }

  /** A kind's count in the last 60 minutes (this minute and the 59 before); older minutes are dropped. */
  private inLastHour(minutes: Map<number, number>, now: number): number {
    const first = Math.floor(now / MINUTE_MS) - 59;
    let n = 0;
    for (const [m, c] of minutes) {
      if (m < first) minutes.delete(m);
      else n += c;
    }
    return n;
  }

  /** Forget one day (its digest went). */
  drop(day: string): void {
    if (this.days.delete(day)) this.dirty = true;
  }

  /** Write the counts to the control database when they changed (days over a week old dropped: no digest takes them without an address). Never throws. */
  flush(): void {
    const oldest = utcDay(this.now() - 7 * DAY_MS);
    for (const d of [...this.days.keys()]) if (d < oldest) this.drop(d);
    if (!this.dirty) return;
    try {
      const raw = this.accounts.alertState(COUNTS_STATE);
      const days = Object.fromEntries([...this.days].filter(([, k]) => k.size > 0).map(([d, k]) => [d, Object.fromEntries(k)]));
      const to = Object.keys(days).length === 0 ? null : JSON.stringify({ days });
      if (raw !== to) this.accounts.swapAlertState(COUNTS_STATE, raw, to);
      this.dirty = false;
    } catch {
      /* the next tick */
    }
  }

  /** Read the counts a previous process flushed, checked kind by kind; days over a week old are dropped. */
  private load(): void {
    try {
      const raw = this.accounts.alertState(COUNTS_STATE);
      if (raw === null) return;
      const v = JSON.parse(raw) as { days?: unknown };
      if (v.days === null || typeof v.days !== "object") return;
      const oldest = utcDay(this.now() - 7 * DAY_MS);
      for (const [d, kinds] of Object.entries(v.days as Record<string, unknown>)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d < oldest || kinds === null || typeof kinds !== "object") continue;
        const m = new Map<string, number>();
        for (const [k, n] of Object.entries(kinds as Record<string, unknown>)) {
          if (isKind(k) && typeof n === "number" && Number.isSafeInteger(n) && n > 0 && m.size < MAX_KINDS) m.set(k, n);
        }
        if (m.size > 0) this.days.set(d, m);
      }
    } catch {
      /* start empty */
    }
  }
}
