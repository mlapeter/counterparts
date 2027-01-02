/**
 * THE ACCOUNT'S LOG OVER HTTPS (`core/sync/wire.ts`): the client end, and
 * nothing of what is sent or read. A 200 is handed on as `log.ts` says it; any
 * other answer, and none at all, is a `SyncStopped` with a code and no text.
 *
 * THE TOKEN goes in one header, to the origin it was signed in to. Redirects
 * are refused, so it can't be carried elsewhere. An old one is swapped for a
 * new one (`/oauth/token`), and the new one is on disk before it is used: the
 * server takes each refresh token once. So only the holder of the round's
 * lease (`round.ts`) may use this.
 *
 * WHOSE ACCOUNT: this store is tied to one (`account.ts#accountOf`), and a
 * sign-in that is someone else's must not carry a word there, however it got
 * here. So each token is first asked whose it is, with a call that sends
 * nothing, every answer is compared again, and each batch names the account it
 * is meant for, which the server compares too.
 */
import { SYNC_ACCOUNT_HEADER, SYNC_ERROR_HEADER, SYNC_PATHS, SYNC_RESOURCE_PATH, SYNC_VERSION_HEADER, SYNC_WIRE_VERSION } from "../../core/sync/wire.js";
import type { AccountLog, Cursor, LogPage, NightClaim, OtherLog } from "../../core/sync/log.js";
import type { ActionId, AnyAction, CalendarDate, ComputerId, LogId, Ref } from "../../core/sync/types.js";
import type { SyncAnswer, SyncAsk, SyncErrorCode, SyncRoute } from "../../core/sync/wire.js";
import type { Kept, SignIn } from "./sign-in-file.js";

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

/**
 * Why a call came to nothing. The server's own codes, and five of this end's:
 * `offline` (no answer), `no-sync` (an answer that isn't the sync door's),
 * `signed-out` (nothing to sign in with), `unreadable` (a 200 that isn't what was asked),
 * `no-account` (this store doesn't know which account it belongs to). The server
 * says `other-account` too, and it means the same.
 */
export type StopCode = SyncErrorCode | "offline" | "no-sync" | "signed-out" | "moved" | "blocked" | "busy" | "unreadable" | "no-account";

export class SyncStopped extends Error {
  readonly code: StopCode;
  constructor(code: StopCode) {
    super(`sync stopped: ${code}`);
    this.code = code;
  }
}

/** One request's longest wait. */
export const REQUEST_MS = 60_000;
const OTHERS_RENEWAL_LOOKS = 10;
const OTHERS_RENEWAL_MS = 200;
/** Renewed this long before it runs out. */
const EARLY_MS = 60_000;

export interface HttpLogOptions {
  /** Where the sign-in is: on disk (`sign-in-file.ts#keptIn`), or in memory while sync is being turned on. */
  readonly kept: Kept;
  readonly computer: ComputerId;
  readonly level: number;
  /** The id of the account this store is tied to. */
  readonly account: string;
  readonly fetch: FetchLike;
  readonly signal?: AbortSignal;
}

export class HttpLog implements AccountLog {
  private readonly o: HttpLogOptions;
  private last: LogId | null = null;
  /** The access token the server has said is this account's. */
  private ours: string | null = null;

  constructor(o: HttpLogOptions) {
    this.o = o;
  }

  /** Make this computer known to the account. Harmless twice. */
  async register(): Promise<SyncAnswer["register"]> {
    const r = await this.ask("register", { computer: this.o.computer, level: this.o.level });
    this.last = r.log;
    return r;
  }

  async identity(): Promise<{ readonly log: LogId; readonly head: Cursor }> {
    const r = await this.ask("identity", {});
    this.last = r.log;
    return { log: r.log, head: r.head };
  }

  append(log: LogId, batch: readonly AnyAction[]): Promise<SyncAnswer["append"]> {
    return this.ask("append", { computer: this.o.computer, log, batch });
  }

  read(log: LogId, after: Cursor, limit?: number, how?: { readonly looking?: boolean }): Promise<LogPage | OtherLog> {
    return this.ask("read", { computer: this.o.computer, log, after, ...(limit === undefined ? {} : { limit }), ...(how?.looking === true ? { looking: true } : {}) });
  }

  blank(log: LogId, memories: readonly Ref[], entries?: readonly ActionId[]): Promise<SyncAnswer["blank"]> {
    return this.ask("blank", { computer: this.o.computer, log, memories, ...(entries === undefined ? {} : { entries }) });
  }

  async reset(_why: "asked" | "restored"): Promise<{ readonly log: LogId }> {
    const r = await this.ask("reset", { computer: this.o.computer, log: this.last ?? (await this.identity()).log });
    return { log: r.log };
  }

  claimNight(log: LogId, ask: { readonly date: CalendarDate; readonly computer: ComputerId; readonly cursor: Cursor; readonly forMs: number }): Promise<NightClaim | OtherLog> {
    return this.ask("claimNight", { date: ask.date, computer: ask.computer, cursor: ask.cursor, forMs: ask.forMs, log });
  }

  async endNight(log: LogId, end: { readonly date: CalendarDate; readonly token: string; readonly how: "done" | "given-back" }): Promise<boolean | OtherLog> {
    const r = await this.ask("endNight", { date: end.date, token: end.token, how: end.how, computer: this.o.computer, log });
    return r.ok ? r.ended : r;
  }

  // ── one call ──────────────────────────────────────────────────────────────

  private async ask<R extends SyncRoute>(route: R, fields: Omit<SyncAsk[R], "account">): Promise<SyncAnswer[R]> {
    let renewed = false;
    let registered = route === "register";
    for (;;) {
      const had = this.o.kept.read();
      if (had === null) throw new SyncStopped("signed-out");
      const signIn = had.until - EARLY_MS > Date.now() ? had : await this.renew(had);
      const asking = this.ours !== signIn.access;
      const res = await this.post(`${signIn.origin}${SYNC_PATHS[asking ? "identity" : route]}`, { Authorization: `Bearer ${signIn.access}`, "Content-Type": "application/json" }, JSON.stringify({ v: SYNC_WIRE_VERSION, ...(asking || route === "identity" ? {} : { account: this.o.account, ...fields }) }));
      if (res.headers.get(SYNC_VERSION_HEADER) === null) throw new SyncStopped(res.status >= 500 ? "offline" : "no-sync");
      const whose = res.headers.get(SYNC_ACCOUNT_HEADER);
      if (whose !== null && whose !== this.o.account) throw new SyncStopped("other-account");
      // Nothing goes to a server that won't say whose account it is. A refusal from before it knew is its own answer, below.
      if (whose === null && res.status === 200) throw new SyncStopped("no-sync");
      if (asking && whose !== null) {
        // Said with a refusal too: that one comes again with the call itself.
        this.ours = signIn.access;
        continue;
      }
      if (res.status === 200) return this.answered(route, await this.body(res));
      const code = (res.headers.get(SYNC_ERROR_HEADER) ?? "failed") as SyncErrorCode;
      if (code === "token" && !renewed && signIn === had) {
        renewed = true;
        await this.renew(had);
      } else if (code === "not-registered" && !registered) {
        registered = true;
        await this.register();
      } else throw new SyncStopped(code);
    }
  }

  private answered<R extends SyncRoute>(route: R, said: unknown): SyncAnswer[R] {
    const r = said as Record<string, unknown> | null;
    const whole = r !== null && typeof r === "object";
    const other = whole && r["ok"] === false && r["reason"] === "other-log" && typeof r["log"] === "string";
    const right: Partial<Record<SyncRoute, () => boolean>> = {
      register: () => typeof r?.["log"] === "string" && typeof r["head"] === "number",
      identity: () => typeof r?.["log"] === "string" && typeof r["head"] === "number",
      append: () => Array.isArray(r?.["receipts"]),
      read: () => Array.isArray(r?.["entries"]) && typeof r["through"] === "number" && typeof r["after"] === "number" && typeof r["log"] === "string",
      reset: () => typeof r?.["log"] === "string",
      claimNight: () => typeof r?.["won"] === "boolean",
      endNight: () => typeof r?.["ended"] === "boolean",
    };
    if (!whole || (!other && right[route]?.() === false)) throw new SyncStopped("unreadable");
    return said as SyncAnswer[R];
  }

  private async renew(had: SignIn): Promise<SignIn> {
    const asked = Date.now();
    const res = await this.post(
      `${had.origin}/oauth/token`,
      { "Content-Type": "application/x-www-form-urlencoded" },
      new URLSearchParams({ grant_type: "refresh_token", refresh_token: had.refresh, client_id: had.client, resource: `${had.origin}${SYNC_RESOURCE_PATH}` }).toString(),
    );
    if (res.status === 503) {
      // Another program of this computer's may be renewing it just now: then its answer is here in a moment.
      for (let i = 0; i < OTHERS_RENEWAL_LOOKS; i += 1) {
        const now = this.o.kept.read();
        if (now !== null && now.client === had.client && now.refresh !== had.refresh) return now;
        await new Promise((done) => setTimeout(done, OTHERS_RENEWAL_MS));
      }
    }
    if (res.status >= 500 || res.status === 429) throw new SyncStopped("offline");
    const said = await this.body(res);
    if (res.status !== 200) {
      // Only when the server says so: it is no good any more (disconnected on the account page, or a month unused), and a person has to sign in.
      const over = ["invalid_grant", "invalid_client"].includes(String((said as Record<string, unknown> | null)?.["error"]));
      if (!over) throw new SyncStopped("offline");
      return this.inItsPlace(this.o.kept.forget(had), had, "token");
    }
    // By the server's clock where it says: a request may have hung on the way, and come after one asked for later.
    const date = Date.parse(res.headers.get("date") ?? "");
    const given = Number.isNaN(date) ? asked : date;
    const next = signInFrom(had.origin, had.client, said, had.refresh);
    if (next === null) throw new SyncStopped("unreadable");
    return this.inItsPlace(this.o.kept.write({ ...next, given }, had), had, "signed-out");
  }

  /** What is kept once a renewal was answered. Another window may have renewed the same one, and its is as good; a sign-in of a later turning on has its own round. */
  private inItsPlace(now: SignIn | null, had: SignIn, gone: "token" | "signed-out"): SignIn {
    if (now === null) throw new SyncStopped(gone);
    if (now.client !== had.client) throw new SyncStopped("busy");
    return now;
  }

  private async post(url: string, headers: Record<string, string>, body: string): Promise<Response> {
    try {
      const wait = AbortSignal.timeout(REQUEST_MS);
      return await this.o.fetch(url, { method: "POST", redirect: "error", headers, body, signal: this.o.signal === undefined ? wait : AbortSignal.any([wait, this.o.signal]) });
    } catch {
      // Never the error's own words: some runtimes quote the request.
      throw new SyncStopped("offline");
    }
  }

  private async body(res: Response): Promise<unknown> {
    let text: string;
    try {
      text = await res.text();
    } catch {
      throw new SyncStopped("offline");
    }
    try {
      return JSON.parse(text);
    } catch {
      throw new SyncStopped("unreadable");
    }
  }
}

/** A token answer as it is kept. A refresh that gives no new refresh token keeps the old one. */
export function signInFrom(origin: string, client: string, said: unknown, had: string | null): SignIn | null {
  const r = said as Record<string, unknown> | null;
  const access = r?.["access_token"];
  const refresh = r?.["refresh_token"] ?? had;
  const seconds = Number(r?.["expires_in"] ?? 3600);
  if (typeof access !== "string" || access === "" || typeof refresh !== "string" || refresh === "") return null;
  return { origin, client, access, refresh, until: Date.now() + (Number.isFinite(seconds) ? seconds : 3600) * 1000 };
}
