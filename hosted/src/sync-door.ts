/**
 * THE SYNC DOOR: a person's computers reach their account's log here. Paths,
 * shapes, limits and refusals are `src/core/sync/wire.ts`; the log itself is
 * `sync-log.ts`. Behind `AppOptions.sync` (off: every path is a 404).
 *
 * WHOSE LOG: the store comes from the token (`oauth.ts#authenticateSync`) and
 * from nothing else. No field names a person, an account or a store, and the
 * names a request does carry (a log, a computer, an entry, a night's token) are
 * only ever looked up inside the store the token chose. Another account's are
 * simply unknown there, and the answer is the one for any unknown name.
 *
 * THE GATE, in order: a query string (400: nothing rides in a URL); POST only
 * (405); any `Origin` (403: no web page has a reason to call this); a sync
 * token (401, or 503 when it couldn't be checked); a JSON body (415); calls at
 * once, then the rate (429); at most `MAX_REQUEST_BYTES` (413); the version,
 * then exactly the fields the route knows, each checked (400); room in the
 * account, for what adds to it (507). Then the store's own queue, where THE TOKEN IS CHECKED AGAIN:
 * a body can take its time, and the account may have been disconnected, deleted
 * or handed on meanwhile.
 *
 * NO TEXT GETS OUT of an entry: a refusal is a fixed sentence and a code, an
 * error is reported by its class and where it was thrown, and nothing of a
 * request is logged.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";

import { DATABASE_FILE } from "../../src/core/store/index.js";
import type { Store } from "../../src/core/store/index.js";
import { ACTION_ID, isRef } from "../../src/core/sync/kinds.js";
import { KINDS_PAST_FULL, MAX_BATCH, MAX_BATCH_REFS, MAX_BLANK, MAX_REQUEST_BYTES, SYNC_ACCOUNT_HEADER, SYNC_ERROR_HEADER, SYNC_PATHS, SYNC_VERSION_HEADER, SYNC_WIRE_VERSION } from "../../src/core/sync/wire.js";
import type { SyncAnswer, SyncAsk, SyncErrorCode, SyncRoute } from "../../src/core/sync/wire.js";
import type { McpLimits } from "./limits.js";
import { copyBefore } from "./move-in-merge.js";
import { livedMemories } from "./move-in-stage.js";
import { syncAccountId } from "./oauth.js";
import { bearer } from "./server.js";
import type { Authenticate, Caller, ErrorWhere, Route } from "./server.js";
import { drain, sendAgain } from "./sync-copy.js";
import { StoreLog } from "./sync-log.js";
import { StoreLocked, StoreNeedsRestore, storeTag, tenantDir } from "./tenants.js";
import type { Tenants } from "./tenants.js";
import { RateLimit, readWhole } from "./web.js";

/** Loose: a first merge of a large memory is some hundreds of calls, a quiet day a few dozen. */
export const SYNC_PER_MINUTE = 120;
export const SYNC_PER_HOUR = 3_000;
export const SYNC_IN_FLIGHT = 4;

/** Starting a log again sends everything the account holds into it once more. Nobody needs that often, and no program of ours asks for it by itself. */
export const SYNC_RESETS_PER_DAY = 4;
/** What deletes alone may add to a full account: some thirty thousand of them, and not a way round the limit. */
const DELETES_ROOM = 10 * 1024 * 1024;

const REFUSALS: Readonly<Record<SyncErrorCode, { readonly status: number; readonly retryAfter?: number; readonly words: string }>> = {
  method: { status: 405, words: "the sync door takes POST only." },
  query: { status: 400, words: "the sync door takes no query string; everything goes in the JSON body." },
  origin: { status: 403, words: "the sync door doesn't take requests from web pages." },
  "content-type": { status: 415, words: "send the body as JSON, with Content-Type: application/json." },
  "too-big": { status: 413, words: "that was too much at once, so none of it was read. Send it in smaller parts." },
  "bad-request": { status: 400, words: "the body must be a JSON object with the fields this route knows, each of the right kind." },
  version: { status: 400, words: `this door speaks version ${String(SYNC_WIRE_VERSION)} of sync. Update Counterparts.` },
  token: { status: 401, words: "this computer isn't signed in to the account any more. Sign in again." },
  locked: { status: 401, words: "this account is set to be deleted, so its memory is closed." },
  "not-registered": { status: 409, words: "the account doesn't know this computer yet. Register it first." },
  "other-account": { status: 403, words: "this is meant for another account than the one this computer is signed in to, so nothing was read or taken." },
  "account-id": { status: 409, words: "this memory is a copy of the online one and carries its id, so it can't sync as a computer of its own." },
  full: { status: 507, words: "the online memory has reached its size limit, so nothing was added. What is on this computer is safe." },
  "rate-limited": { status: 429, retryAfter: 60, words: "too many sync calls for this account just now. Try again in a minute." },
  "in-flight": { status: 429, retryAfter: 5, words: "too many sync calls at once for this account. Wait for an answer before sending more." },
  "auth-down": { status: 503, retryAfter: 30, words: "the account service couldn't check this sign-in just now, so nothing ran. Try again in 30 seconds." },
  restoring: { status: 503, retryAfter: 300, words: "this memory is being restored from its backup. Try again in a few minutes." },
  failed: { status: 500, words: "something went wrong on the server. Sending the same thing again is safe." },
};

const HEADERS: Readonly<Record<string, string>> = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cache-Control": "no-store",
  [SYNC_VERSION_HEADER]: String(SYNC_WIRE_VERSION),
};

class Refusal extends Error {
  readonly code: SyncErrorCode;
  constructor(code: SyncErrorCode) {
    super(code);
    this.code = code;
  }
}

/** The copy from before the first exchange couldn't be made: a full disk, most likely. */
class NoCopy extends Error {
  constructor() {
    super("no copy could be kept");
    this.name = "NoCopy";
  }
}

// ── what each route takes ───────────────────────────────────────────────────

type Check = (v: unknown) => boolean;
const like = (shape: RegExp): Check => (v) => typeof v === "string" && shape.test(v);
const whole = (most: number): Check => (v) => typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && v <= most;
const maybe = (c: Check): Check => (v) => v === undefined || c(v);

const computer = like(/^cmp_[A-Za-z0-9_-]{1,64}$/);
const log = like(/^log_[A-Za-z0-9_-]{1,64}$/);
const account = like(/^acc_[0-9a-f]{32}$/);
const cursor = whole(Number.MAX_SAFE_INTEGER);
const date = like(/^\d{4}-\d{2}-\d{2}$/);

/** One check per field. A field that isn't here is refused. */
const FIELDS: { readonly [R in SyncRoute]: { readonly [F in keyof SyncAsk[R]]-?: Check } } = {
  register: { account, computer, level: whole(1_000_000) },
  computers: { account },
  identity: {},
  append: { account, computer, log, batch: Array.isArray },
  read: { account, computer, log, after: cursor, limit: maybe(whole(1_000_000)), looking: maybe((v) => typeof v === "boolean") },
  blank: { account, computer, log, memories: (v) => Array.isArray(v) && v.length <= MAX_BLANK && v.every(isRef), entries: maybe((v) => Array.isArray(v) && v.length <= MAX_BLANK && v.every((id) => typeof id === "string" && ACTION_ID.test(id))) },
  reset: { account, computer, log },
  claimNight: { account, computer, log, date, cursor, forMs: whole(Number.MAX_SAFE_INTEGER) },
  endNight: { account, computer, log, date, token: like(/^[0-9a-f]{1,64}$/), how: (v) => v === "done" || v === "given-back" },
};

const ROUTES: ReadonlyMap<string, SyncRoute> = new Map((Object.entries(SYNC_PATHS) as [SyncRoute, string][]).map(([name, path]) => [path, name]));

function ask<R extends SyncRoute>(route: R, body: Buffer): SyncAsk[R] {
  let said: unknown;
  try {
    said = JSON.parse(body.toString("utf8"));
  } catch {
    // Never the parser's message: it quotes what it was given.
    throw new Refusal("bad-request");
  }
  if (said === null || typeof said !== "object" || Array.isArray(said)) throw new Refusal("bad-request");
  const { v, ...fields } = said as Record<string, unknown>;
  // The version first: a newer client may send fields this door doesn't know, and should hear "version".
  if (v !== SYNC_WIRE_VERSION) throw new Refusal("version");
  const checks = FIELDS[route] as Readonly<Record<string, Check>>;
  if (Object.keys(fields).some((k) => !Object.hasOwn(checks, k))) throw new Refusal("bad-request");
  for (const [field, check] of Object.entries(checks)) if (!check(fields[field])) throw new Refusal("bad-request");
  return fields as unknown as SyncAsk[R];
}

/** A batch's size in entries and in ids, before any of it is read closely. */
function batchFits(batch: readonly unknown[]): boolean {
  const ids = (e: unknown, field: "needs" | "words"): number => {
    const v = e !== null && typeof e === "object" ? (e as Record<string, unknown>)[field] : undefined;
    return Array.isArray(v) ? v.length : 0;
  };
  return batch.length <= MAX_BATCH && batch.reduce<number>((n, e) => n + ids(e, "needs") + ids(e, "words"), 0) <= MAX_BATCH_REFS;
}

const deletesOnly = (batch: readonly unknown[]): boolean => batch.every((e) => KINDS_PAST_FULL.has(String((e as { kind?: unknown } | null)?.kind)));

// ── what each route does ────────────────────────────────────────────────────

/** Each runs at its turn in the store's queue, for a computer that is registered, on a log that has everything done online so far. */
const ANSWER: { readonly [R in Exclude<SyncRoute, "register">]: (log: StoreLog, a: SyncAsk[R]) => Promise<SyncAnswer[R]> } = {
  computers: async (l) => l.computers(),
  identity: (l) => l.identity(),
  append: (l, a) => l.append(a.log, a.batch),
  read: (l, a) => l.read(a.log, a.after, a.limit),
  blank: (l, a) => l.blank(a.log, a.memories, a.entries),
  reset: async (l, a) => {
    const { log: now } = await l.identity();
    return a.log === now ? { ok: true, log: (await l.reset("asked")).log } : { ok: false, reason: "other-log", log: now };
  },
  claimNight: (l, a) => l.claimNight(a.log, a),
  endNight: async (l, a) => {
    const ended = await l.endNight(a.log, a);
    return typeof ended === "boolean" ? { ok: true, ended } : ended;
  },
};

async function answer<R extends SyncRoute>(route: R, a: SyncAsk[R], store: Store, tenant: string, caller: Caller, { nameKept, replaced }: Pick<SyncDoorOptions, "nameKept" | "replaced">): Promise<unknown> {
  const { connection } = caller;
  const l = new StoreLog(store);
  if (route === "register") {
    const r = a as SyncAsk["register"];
    // Before the first computer's memories arrive: the online memory as it is, kept a day to go back to. Without it, nothing starts.
    if (!l.started() && livedMemories(join(store.dir, DATABASE_FILE)) > 0 && !copyBefore(tenant, store, Date.now())) throw new NoCopy();
    const came = l.register({ computer: r.computer, name: caller.computerName ?? null, level: r.level, ...(connection === undefined ? {} : { connection }) });
    if (came === null) throw new Refusal("account-id");
    const { before, ...joined } = came;
    // Signed in anew: the one it had is nobody's any more, or somebody else's who took it.
    if (before !== null) await replaced?.(caller.personId, before);
    if (connection !== undefined && caller.computerName !== undefined) nameKept?.(connection);
    await drain(store);
    return { ...joined, head: (await l.identity()).head } satisfies SyncAnswer["register"];
  }
  if (!l.started()) throw new Refusal("not-registered");
  const who = (a as { computer?: string }).computer;
  const reads = route === "read" && (a as SyncAsk["read"]).looking !== true ? (a as SyncAsk["read"]).after : undefined;
  if (who !== undefined && !l.seen(who, reads, connection)) throw new Refusal("not-registered");
  if (reads !== undefined && l.owesRows(reads)) await sendAgain(store);
  await drain(store);
  return ANSWER[route as Exclude<SyncRoute, "register">](l, a as never);
}

// ── the door ────────────────────────────────────────────────────────────────

export interface SyncDoorOptions {
  /** A sync token's person and store, or null (`oauth.ts`). An AI's token is null here. */
  readonly authenticate: Authenticate;
  readonly tenants: Tenants;
  /** The size limit, shared with `/mcp`. */
  readonly room: Pick<McpLimits, "full" | "grew">;
  /** A computer's name is in the person's memory now (`Caller.computerName`). */
  readonly nameKept?: (connection: string) => void;
  /** A computer has another sign-in now: the one it had is to end. */
  readonly replaced?: (personId: string, connection: string) => Promise<void>;
  readonly limits?: { readonly perMinute?: number; readonly perHour?: number; readonly inFlight?: number };
  readonly now?: () => number;
  /** Told each error that became a 500 (or a 503 for the sign-in): where, the hashed store, the error. Never its message. A throw is swallowed. */
  readonly onError?: (where: ErrorWhere, store: string | null, err: unknown) => void;
}

export function syncDoor(opts: SyncDoorOptions): Route {
  const now = opts.now ?? ((): number => Date.now());
  const minute = new RateLimit(opts.limits?.perMinute ?? SYNC_PER_MINUTE, 60_000, now);
  const hour = new RateLimit(opts.limits?.perHour ?? SYNC_PER_HOUR, 3_600_000, now);
  const resets = new RateLimit(SYNC_RESETS_PER_DAY, 24 * 3_600_000, now);
  const most = opts.limits?.inFlight ?? SYNC_IN_FLIGHT;
  const flying = new Map<string, number>();

  const report = (where: ErrorWhere, store: string | null, err: unknown): void => {
    try {
      opts.onError?.(where, store, err);
    } catch {
      /* a log, not a gate */
    }
  };

  const refuse = (req: IncomingMessage, res: ServerResponse, code: SyncErrorCode): void => {
    req.resume();
    if (res.headersSent) return void res.destroy();
    const r = REFUSALS[code];
    res.writeHead(r.status, {
      ...HEADERS,
      "Content-Type": "text/plain; charset=utf-8",
      [SYNC_ERROR_HEADER]: code,
      ...(r.retryAfter === undefined ? {} : { "Retry-After": String(r.retryAfter) }),
      ...(code === "method" ? { Allow: "POST" } : {}),
      ...(code === "token" ? { "WWW-Authenticate": 'Bearer realm="counterparts-sync"' } : {}),
    });
    res.end(`${String(r.status)}: ${r.words}\n`);
  };

  const check = async (token: string): Promise<Caller | null> => {
    try {
      return await opts.authenticate(token);
    } catch (err) {
      report("auth", null, err);
      throw new Refusal("auth-down");
    }
  };

  /** The caller, from the headers alone. */
  const gate = async (req: IncomingMessage, url: URL): Promise<{ readonly token: string; readonly caller: Caller }> => {
    if (url.search.length > 0) throw new Refusal("query");
    if (req.method !== "POST") throw new Refusal("method");
    if (req.headers["origin"] !== undefined) throw new Refusal("origin");
    const token = bearer(req);
    const caller = token === null ? null : await check(token);
    if (token === null || caller === null) throw new Refusal("token");
    const type = req.headers["content-type"];
    if (typeof type !== "string" || !/^application\/json\s*(;|$)/i.test(type)) throw new Refusal("content-type");
    return { token, caller };
  };

  /** One more call of this person's at once, or a refusal. Given back when its work is done, never when its socket goes. */
  const enter = (personId: string): (() => void) => {
    const n = flying.get(personId) ?? 0;
    if (n >= most) throw new Refusal("in-flight");
    if (!minute.take(personId) || !hour.take(personId)) throw new Refusal("rate-limited");
    flying.set(personId, n + 1);
    return () => {
      const left = (flying.get(personId) ?? 1) - 1;
      if (left <= 0) flying.delete(personId);
      else flying.set(personId, left);
    };
  };

  /** The answer's body, or null when the caller hung up before its own was whole. */
  const serve = async <R extends SyncRoute>(route: R, req: IncomingMessage, { token, caller }: { readonly token: string; readonly caller: Caller }): Promise<string | null> => {
    const body = await readWhole(req, MAX_REQUEST_BYTES);
    if (body === "gone") return null;
    if (body === "too-big") throw new Refusal("too-big");
    const a = ask(route, body);
    // Said by the sender, and asked again here: a wrong token must not put a word in the wrong account, or bring one out of it.
    if (route !== "identity" && (a as SyncAsk["read"]).account !== syncAccountId(caller.personId)) throw new Refusal("other-account");
    if (route === "reset" && !resets.take(caller.personId)) throw new Refusal("rate-limited");
    const batch = route === "append" ? (a as SyncAsk["append"]).batch : null;
    if (batch !== null && !batchFits(batch)) throw new Refusal("too-big");
    // Taking words out is a delete too: past the limit it goes on, and no further than deletes do.
    if ((batch !== null || route === "blank") && opts.room.full(caller.storeId, batch === null || deletesOnly(batch) ? DELETES_ROOM : 0)) throw new Refusal("full");
    const said = await opts.tenants.withTenant(caller.storeId, caller.timeZone === undefined ? {} : { timeZone: caller.timeZone }, (target, server) =>
      target.serial(async () => {
        const again = await check(token);
        if (again === null || again.personId !== caller.personId || again.storeId !== caller.storeId) throw new Refusal("token");
        return answer(route, a, server.counterpart.store, tenantDir(opts.tenants.root, caller.storeId), again, opts);
      }),
    );
    if (batch !== null || route === "blank") opts.room.grew(caller.storeId, body.length);
    return `${JSON.stringify(said)}\n`;
  };

  return async (req, res, url) => {
    const route = ROUTES.get(url.pathname);
    if (route === undefined) return false;
    let store: string | null = null;
    let leave: (() => void) | null = null;
    try {
      const who = await gate(req, url);
      res.setHeader(SYNC_ACCOUNT_HEADER, syncAccountId(who.caller.personId));
      store = storeTag(who.caller.storeId);
      leave = enter(who.caller.personId);
      const body = await serve(route, req, who);
      if (body === null) res.destroy();
      else {
        res.writeHead(200, { ...HEADERS, "Content-Type": "application/json" });
        res.end(body);
      }
    } catch (err) {
      if (err instanceof Refusal) refuse(req, res, err.code);
      else if (err instanceof StoreLocked) refuse(req, res, "locked");
      else if (err instanceof StoreNeedsRestore) refuse(req, res, "restoring");
      else {
        report("route", store, err);
        refuse(req, res, "failed");
      }
    } finally {
      leave?.();
    }
    return true;
  };
}
