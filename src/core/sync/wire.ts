/**
 * THE ACCOUNT'S LOG OVER HTTPS: the paths, the limits and the shapes, for both
 * ends (the door is `hosted/src/sync-door.ts`, the client `adapters/sync/`).
 * Names and types only.
 *
 * EVERY ROUTE IS A POST with a JSON body holding `v` and only the fields named
 * here, and `Authorization: Bearer <token>`. WHOSE LOG comes from that token
 * and from nothing in the request. A 200's body is what `log.ts` says the
 * method answers, `other-log` included, so a client hands it on as it is.
 *
 * ANYTHING ELSE is a refusal: its code in the `Counterparts-Sync-Error` header
 * and one plain sentence as text. Nothing was done, except that after `failed`
 * or no answer at all it may have been: send the same thing again, since every
 * route but `reset` is harmless twice, and `reset` names the log it empties.
 * Every answer of the door's carries `Counterparts-Sync-Version`. One without
 * it (a 404) is from a server that has no sync, or isn't ours.
 */
import type { Cursor, LogPage, NightClaim, OtherLog, Receipt } from "./log.js";
import type { ActionId, AnyAction, CalendarDate, ComputerId, Instant, LogId, Ref } from "./types.js";

export const SYNC_WIRE_VERSION = 1;
export const SYNC_VERSION_HEADER = "Counterparts-Sync-Version";
export const SYNC_ERROR_HEADER = "Counterparts-Sync-Error";
/**
 * WHOSE ACCOUNT IT IS, on every answer once the token is checked, a refusal too:
 * the `account_id` the sign-in gave. The computer compares it with the account
 * its store is tied to before anything else, and says which one it means with
 * each call but `identity`; the server refuses one that means another before it
 * looks at anything. So either end alone keeps one person's words out of
 * another's account, and out of another's computer.
 */
export const SYNC_ACCOUNT_HEADER = "Counterparts-Sync-Account";

/**
 * SIGNING IN is the OAuth a connector uses (`/oauth/register`, `/authorize`,
 * `/token`; PKCE S256, a loopback redirect), asking for `scope=sync` and
 * `resource=<origin>/sync`. That token opens these routes and not `/mcp`, and
 * an AI's `/mcp` token doesn't open these.
 */
export const SYNC_RESOURCE_PATH = "/sync";
export const SYNC_SCOPE = "sync";

export const SYNC_PATHS = {
  register: "/sync/register",
  computers: "/sync/computers",
  identity: "/sync/identity",
  append: "/sync/append",
  read: "/sync/read",
  blank: "/sync/blank",
  reset: "/sync/reset",
  claimNight: "/sync/night/claim",
  endNight: "/sync/night/end",
} as const;
export type SyncRoute = keyof typeof SYNC_PATHS;

// ── limits ──────────────────────────────────────────────────────────────────

/** Entries in one `append`, and the most one `read` gives. */
export const MAX_BATCH = 200;
/** A whole request, in bytes of UTF-8. Past it: 413 `too-big`, nothing read. */
export const MAX_REQUEST_BYTES = 4 * 1024 * 1024;
/** One entry's JSON. Past it that entry alone is `refused`, `too-big`, for good. */
export const MAX_ENTRY_BYTES = 1024 * 1024;
/** The entries of one `read`, in bytes. Fewer come than asked for, and `more` says so; one always comes. */
export const MAX_PAGE_BYTES = 4 * 1024 * 1024;
/** Ids in all the `needs` and `words` of one `append`. Past it: 413 `too-big`, nothing read. Send fewer at once. */
export const MAX_BATCH_REFS = 20_000;
/** Memories in one `blank`, and entries. */
export const MAX_BLANK = 1_000;
/** A night's claim is held for at least and at most this long, whatever `forMs` asks. */
export const CLAIM_MIN_MS = 60_000;
export const CLAIM_MAX_MS = 12 * 60 * 60 * 1000;

/**
 * What goes through an account that is full (`full`), sent on its own: a delete
 * must never wait for room.
 */
export const KINDS_PAST_FULL: ReadonlySet<string> = new Set(["hold", "release", "erase", "delete.found"]);

// ── shapes ──────────────────────────────────────────────────────────────────

export interface ComputerSeen {
  readonly id: ComputerId;
  readonly name: string | null;
  /** The `SYNC_LEVEL` it said. */
  readonly level: number;
  readonly firstAt: Instant;
  readonly seenAt: Instant;
  /** How far it said it had read. */
  readonly cursor: Cursor;
}

/** What each route takes, beside `v`. `computer`: who is asking, registered before. */
/** Whose account it is meant for (`SYNC_ACCOUNT_HEADER`). */
interface Meant {
  readonly account: string;
}
export interface SyncAsk {
  /** Turns the account's side on the first time. Again: a new level, nothing else. Its name is from its sign-in, where the person saw it. */
  register: Meant & { readonly computer: ComputerId; readonly level: number };
  computers: Meant;
  /** Names no account: it asks for it. */
  identity: Record<never, never>;
  append: Meant & { readonly computer: ComputerId; readonly log: LogId; readonly batch: readonly AnyAction[] };
  read: Meant & { readonly computer: ComputerId; readonly log: LogId; readonly after: Cursor; readonly limit?: number; readonly looking?: boolean };
  blank: Meant & { readonly computer: ComputerId; readonly log: LogId; readonly memories: readonly Ref[]; readonly entries?: readonly ActionId[] };
  /** `log`: the one to empty. Asked again after it was, the answer is `other-log` and the new one's identity. */
  reset: Meant & { readonly computer: ComputerId; readonly log: LogId };
  claimNight: Meant & { readonly computer: ComputerId; readonly log: LogId; readonly date: CalendarDate; readonly cursor: Cursor; readonly forMs: number };
  endNight: Meant & { readonly computer: ComputerId; readonly log: LogId; readonly date: CalendarDate; readonly token: string; readonly how: "done" | "given-back" };
}

/** What each answers with a 200. */
export interface SyncAnswer {
  /** `started`: this call made the log. */
  register: { readonly log: LogId; readonly head: Cursor; readonly started: boolean };
  /** `account`: the online memory's own id, which entries made online carry. It isn't among `computers`. */
  computers: { readonly account: ComputerId; readonly computers: readonly ComputerSeen[] };
  identity: { readonly log: LogId; readonly head: Cursor };
  append: { readonly ok: true; readonly receipts: readonly Receipt[] } | OtherLog;
  read: LogPage | OtherLog;
  blank: { readonly ok: true; readonly blanked: number } | OtherLog;
  reset: { readonly ok: true; readonly log: LogId } | OtherLog;
  claimNight: NightClaim | OtherLog;
  /** `ended` false: the token is not the standing claim's. */
  endNight: { readonly ok: true; readonly ended: boolean } | OtherLog;
}

export type SyncErrorCode =
  /** Our mistake or a stranger's: 405, 400, 403, 415, 413, 400, 400. */
  | "method"
  | "query"
  | "origin"
  | "content-type"
  | "too-big"
  | "bad-request"
  | "version"
  /** 401: sign in again. `locked`: the account is set to be deleted. */
  | "token"
  | "locked"
  /** 409: register this computer first. Also after the account was put back from a backup older than it. */
  | "not-registered"
  /** 403: this is meant for another account than this token's. Nothing was read or written. */
  | "other-account"
  /** 409: that id is the online memory's own, so this store is a copy of it and needs an id of its own. */
  | "account-id"
  /** 507: the account has no room. Deletes still go through (`KINDS_PAST_FULL`). */
  | "full"
  /** Later, as `Retry-After` says: 429, 429, 503, 503. */
  | "rate-limited"
  | "in-flight"
  | "auth-down"
  | "restoring"
  /** 500. */
  | "failed";
