/**
 * THE HOSTED SERVER'S DOOR (OL2; design: docs/hosted/DESIGN.md §1–§3).
 *
 * One HTTP server for `app.counterparts.ai`: the MCP endpoint at `/mcp`, a
 * health line, and whatever other routes the composition hands in (accounts,
 * OAuth). This file is the gate in front of the transport that
 * `src/adapters/remote/http.ts#handleMcpPost` already is; nothing here is a
 * memory rule.
 *
 * THE GATE, in order, for `/mcp` (and `/mcp/`, the same, no redirect):
 *
 *   1. anything but POST → `405`, `Allow: POST` (no SSE stream is offered);
 *   2. an `Origin` header that is present and not on the allow-list → `403`
 *      (MCP 2026-07-28 requires it; claude.ai calls server to server and sends
 *      none);
 *   3. no bearer token, or one `authenticate` does not know → `401` with
 *      `WWW-Authenticate: Bearer resource_metadata="<origin>/.well-known/oauth-protected-resource/mcp"`
 *      — the pointer claude.ai follows to start OAuth (it ignores the header on
 *      any other status);
 *   4. a body that is not `application/json` → `415`, which closes the
 *      `text/plain` "simple request" a page could send with no preflight (the
 *      #634 review's hole in the local door);
 *   5. the caller's store, through `Tenants.withTenant` (its own queue);
 *   6. once the body is in, a store locked meanwhile → `401`; and each call,
 *      at its turn in the queue, re-runs `authenticate` on the same token →
 *      `401` (`503` if the check throws) unless it is still the same caller, so
 *      a delete, a disconnect, or a delete then Keep, that landed while the
 *      body arrived or the call waited, is never served on the old token.
 *
 * THE STORE COMES FROM THE TOKEN AND NOTHING ELSE. No path segment, header or
 * argument names a store; `authenticate` maps a token to exactly one person and
 * that person's one store.
 *
 * Bound by the entry point, not here: this returns an unlistened `Server`.
 */
import { createHmac, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";

import { CHATGPT_HOST, remoteAiOf } from "../../src/adapters/hosts.js";
import { ConnectionClients, MAX_CONNECTION_CLIENTS, handleMcpPost } from "../../src/adapters/remote/http.js";
import type { CallRecord } from "../../src/adapters/remote/http.js";
import { GEMINI_PATH, GEMINI_PATHS } from "./gemini.js";
import { ShownThere, geminiServer } from "./gemini-notes.js";
import type { LimitReason, McpLimits } from "./limits.js";
import { StoreLocked, StoreNeedsRestore } from "./tenants.js";
import type { Tenants } from "./tenants.js";

/** Who a valid token speaks for. */
export interface Caller {
  readonly personId: string;
  readonly storeId: string;
  /** IANA zone (`people.time_zone`). */
  readonly timeZone?: string;
  /**
   * GAUNTLET-R1: which AI this token was issued to, when its client is known for sure (`oauth.ts#connectionKind`),
   * as `src/adapters/hosts.ts` names it (`chatgpt`, `claude-ai`). Handed to each call (`McpCallContext.host`) so
   * wake names the AI that called it, not the door's `claude-ai`. Absent: the connection's client name decides.
   */
  readonly host?: string;
  /** The sign-in this token came from, which stays through every refresh. Never logged. */
  readonly grant?: string;
  /** How the sign-in's client was recognised, for the log alone (`oauth.ts#signInWord`): never what it was given or who it is for. */
  readonly signIn?: string;
}

/** Token → caller, or null. The token is never logged by anything here. `gemini`: at that address, whose tokens are its own (`gemini.ts`). */
export type Authenticate = (token: string, gemini?: boolean) => Promise<Caller | null>;

/** Another route's handler: true when it answered. */
export type Route = (req: IncomingMessage, res: ServerResponse, url: URL) => boolean | Promise<boolean>;

export interface HostedCallRecord extends CallRecord {
  /** The store, as an HMAC under the server's salt: matchable, not nameable. */
  readonly store: string;
}

export interface HostedServerOptions {
  readonly tenants: Tenants;
  readonly authenticate: Authenticate;
  /** `https://app.counterparts.ai`, no trailing slash. Every published URL is built from it, never from a request's Host. */
  readonly publicOrigin: string;
  /** Origins a browser-based client may call `/mcp` from. Empty by default. */
  readonly allowedOrigins?: readonly string[];
  /** Routes tried, in order, before the 404 (accounts, OAuth pages). */
  readonly routes?: readonly Route[];
  readonly maxBodyBytes?: number;
  /** Serve the Gemini address too (`gemini.ts`). Absent: it is an unknown path. */
  readonly gemini?: boolean;
  /** The call log: ids and codes only (`http.ts#CallRecord`) plus the hashed store. */
  readonly onCall?: (record: HostedCallRecord) => void;
  /**
   * Told the person behind each `wake` call that reached their store, answered
   * or refused (a refusal over a limit is still them coming back), and nothing
   * else about it: the app keeps the day (`accounts.ts#noteWake`). A throw is
   * swallowed: a failed note never fails the wake.
   */
  readonly onWake?: (personId: string) => void;
  /**
   * Told the person behind each `tools/call` that reached their store, any tool,
   * answered or refused (CN1: the counts' "used" and "active"; the app keeps
   * the day, `accounts.ts#noteSeen`). Nothing else about the call. A throw is swallowed.
   */
  readonly onToolCall?: (personId: string) => void;
  /**
   * DIR1 (12-20): told the person behind each `remember` that landed (its answer not an error), for the account page's
   * steps to fold (`accounts.ts#noteSetupDone`). Nothing about what was kept. A throw is swallowed.
   */
  readonly onRemember?: (personId: string) => void;
  /** The salt the store tag is keyed with. Random per process when absent. */
  readonly logSalt?: string;
  /** Per-account limits on `/mcp` (`limits.ts`). Absent ⇒ none (tests of the earlier steps). */
  readonly limits?: McpLimits;
  /** Told each limit refusal and each store refused for a missing restore, with the hashed store tag only. A throw is swallowed. */
  readonly onEvent?: (name: `limit.${LimitReason}` | "store.needs-restore" | "door.unauthorized" | "gemini.refused" | "mcp.client", store: string, detail?: string) => void;
  /**
   * Told each error that became a 500 or a JSON-RPC "internal error": where (`call` a tool or method threw,
   * `door` the MCP transport, `tenant` opening or queuing the store, `route` anything else), the hashed store
   * tag when there is one, and the error. Format it with `errorLine`, which keeps its type, code and code
   * locations, never its message (it could name a path or carry what a person wrote). A throw is swallowed.
   */
  readonly onError?: (where: ErrorWhere, store: string | null, err: unknown) => void;
  /** `/readyz`: names of checks and their states only, never an id or a secret. Absent ⇒ `/readyz` answers like `/healthz`. */
  readonly readiness?: () => Promise<Readiness>;
  /** `/livez`, the platform's healthcheck (`app.ts`): a red answer gets the server restarted. `/readyz` without backups and keys. Absent ⇒ answers like `/healthz`. */
  readonly liveness?: () => Readiness;
  /** First deploy only (`LOG_FORWARDED_FOR=1`): told the raw `X-Forwarded-For` of each `/readyz` request, to check the proxy's hops (INTERFACE-GAPS §4). */
  readonly logForwardedFor?: (raw: string) => void;
}

/** What `/readyz` reports: `ready`, and each check's word ("ok", "off", "down", "starting", and for backups "stale": uploads not landing, `backup.ts#UploadWatch`). */
export interface Readiness {
  readonly ready: boolean;
  readonly checks: Readonly<Record<string, string>>;
}

export const MCP_PATHS = new Set(["/mcp", "/mcp/"]);

export type ErrorWhere = "call" | "door" | "tenant" | "route" | "auth";

/**
 * One log line for an error that became a 500 (or a JSON-RPC "internal error"): its type, its `code` when that
 * is a short constant (`SQLITE_BUSY`, `ENOENT`), and up to five code locations from its stack, each cut to the
 * path inside the app. Never the message, never anything the request carried.
 */
export function errorLine(where: ErrorWhere, store: string | null, err: unknown): string {
  const e = err !== null && typeof err === "object" ? (err as { name?: unknown; code?: unknown; errcode?: unknown; syscall?: unknown; message?: unknown; stack?: unknown }) : {};
  const name = typeof e.name === "string" && /^[A-Za-z0-9_$]{1,40}$/.test(e.name) ? e.name : typeof err;
  const code = typeof e.code === "string" && /^[A-Z0-9_]{1,40}$/.test(e.code) ? ` code=${e.code}` : "";
  // node:sqlite gives every error code=ERR_SQLITE_ERROR; errcode (5 BUSY, 11 CORRUPT, 14 CANTOPEN…) tells them apart.
  const errcode = typeof e.errcode === "number" && Number.isInteger(e.errcode) ? ` errcode=${String(e.errcode)}` : "";
  const syscall = typeof e.syscall === "string" && /^[a-z_]{1,20}$/.test(e.syscall) ? ` syscall=${e.syscall}` : "";
  // A store refused for a top-level name it doesn't classify: the name is a file the host wrote, never words,
  // and without it the line can't say what to fix (11-03: Litestream's own directory).
  const d = (err as { detail?: { name?: unknown } } | null)?.detail;
  const entry = code === " code=LAYOUT_UNCLASSIFIED" && typeof d?.name === "string" ? ` entry=${/^[A-Za-z0-9._-]{1,60}$/.test(d.name) ? d.name : "?"}` : "";
  const frames: string[] = [];
  if (typeof e.stack === "string") {
    // The stack starts with the message, which may run over several lines: those are skipped, so a message
    // line shaped like a frame is never read as one.
    const skip = typeof e.message === "string" ? e.message.split("\n").length : 1;
    for (const line of e.stack.split("\n").slice(skip)) {
      const m = /^\s+at (?:((?:new |async )?[\w$.<>]{1,60}) \()?(.*?):(\d+):\d+\)?$/.exec(line);
      if (m === null) continue;
      const file = m[2] ?? "";
      const cut = /(?:^|\/)((?:hosted\/)?src\/.*|node_modules\/.*)$/.exec(file);
      const at = cut?.[1] ?? file.split("/").pop() ?? "?";
      const fn = (m[1] ?? "").replace(/^async /, "").trim();
      frames.push(`${fn === "" ? "" : `${fn}@`}${at.slice(0, 80)}:${m[3] ?? "?"}`);
      if (frames.length === 5) break;
    }
  }
  return `[hosted] error where=${where}${store === null ? "" : ` store=${store}`} name=${name}${code}${errcode}${syscall}${entry} at=${frames.length === 0 ? "?" : frames.join(" < ")}\n`;
}

/** The Protected Resource Metadata URL the 401 points at (path-inserted, RFC 9728 §3.1). */
export function resourceMetadataUrl(publicOrigin: string, gemini = false): string {
  return `${publicOrigin}/.well-known/oauth-protected-resource${gemini ? GEMINI_PATH : "/mcp"}`;
}

/** The resource people paste, exactly. */
export function resourceUrl(publicOrigin: string, gemini = false): string {
  return `${publicOrigin}${gemini ? GEMINI_PATH : "/mcp"}`;
}

const BASE_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  // Text and JSON only: no form is served from here. HTML pages (web.ts page()) need same-origin.
  "Referrer-Policy": "no-referrer",
  "Cache-Control": "no-store",
};

/**
 * WHAT EACH REFUSAL SAYS (DIR1, 2026-11-10; the directory's "helpful errors, not generic", policy §5A).
 * One plain sentence a person or a client's log can act on. The statuses and headers are as before; no
 * sentence carries anything the request sent or an error's message.
 */
export const DOOR_WORDS = {
  notPost: "405: this is an MCP endpoint (Streamable HTTP). Send JSON-RPC messages with POST; there is no SSE stream to GET.\n",
  foreignOrigin: "403: requests from this web page's origin aren't accepted here. Connect from Claude (claude.ai, Claude Desktop or Claude Code), or from MCP Inspector's command line.\n",
  noToken: "401: sign-in needed. Connect through OAuth: the WWW-Authenticate header points at this server's resource metadata.\n",
  badToken: "401: this access token isn't valid any more (expired, revoked, or the account was disconnected). Refresh it, or connect again.\n",
  authDown: "503: the account service couldn't check this token just now, so nothing ran. Try again in 30 seconds.\n",
  notJson: "415: send the JSON-RPC body with Content-Type: application/json.\n",
  inFlight: "429: too many requests at once for this account. Wait for an answer before sending more.\n",
  restoring: "503: this memory is being restored from its backup. Try again in a few minutes.\n",
  badTarget: "400: the request target must be a path on this server.\n",
  notFound: "Not found. The MCP endpoint is /mcp.\n",
  failed: "500: something went wrong on the server. Try again; if it keeps happening, write to support@counterparts.ai.\n",
} as const;

function text(res: ServerResponse, status: number, body: string, extra: Record<string, string> = {}): void {
  res.writeHead(status, { ...BASE_HEADERS, "Content-Type": "text/plain; charset=utf-8", ...extra });
  res.end(body);
}

/** The bearer token, or null. Only the `Authorization: Bearer` header: never a query string. */
export function bearer(req: IncomingMessage): string | null {
  const h = req.headers["authorization"];
  if (typeof h !== "string") return null;
  const m = /^Bearer[ ]+([A-Za-z0-9._~+/=-]{16,512})$/.exec(h.trim());
  return m === null ? null : (m[1] ?? null);
}

/** A call whose token no longer authenticates as its caller when its turn came. */
class TokenRevoked extends Error {}
/** A call whose token could not be re-checked at its turn (the control database down). */
class RecheckFailed extends Error {}

/** The HSTS value every https response carries (G1 L1). */
export const HSTS = "max-age=31536000; includeSubDomains";

export function createHostedServer(opts: HostedServerOptions): Server {
  const origin = opts.publicOrigin.replace(/\/+$/, "");
  const allowed = new Set(opts.allowedOrigins ?? []);
  const salt = opts.logSalt ?? randomBytes(32).toString("hex");
  const tag = (storeId: string): string => createHmac("sha256", salt).update(storeId).digest("hex").slice(0, 16);
  // HSTS (G1 L1): one year, and includeSubDomains, which on app.counterparts.ai covers only
  // *.app.counterparts.ai (none exist), never the apex or www. Set once per response before
  // routing (below), so the HTML pages, redirects and the OAuth library's answers carry it
  // too; the explicit spreads into this server's own answers say the same value.
  const hsts: Record<string, string> = origin.startsWith("https://") ? { "Strict-Transport-Security": HSTS } : {};
  const challengeAt = (gemini: boolean, error?: string): Record<string, string> => ({
    "WWW-Authenticate": `Bearer resource_metadata="${resourceMetadataUrl(origin, gemini)}"${error === undefined ? "" : `, error="${error}"`}`,
  });

  // Who each connection is (GW1): one server per store serves every connection, so the door remembers.
  const clients = new ConnectionClients();
  // How many /mcp calls this process has answered 401 (GAUNTLET-R4 E), said on each one's log line.
  let unauthorizedCount = 0;
  let noTokenCount = 0;
  // Which client connected, how its sign-in was recognised, and whose words it gets (`mcp.client`).
  const connected = new ConnectCounts();
  const shownThere = new ShownThere();
  const noteClient = (caller: Caller, store: string, name: string | null | undefined, gemini: boolean): void => {
    const results = gemini ? "gemini" : remoteAiOf(caller.host, name) === CHATGPT_HOST ? "chatgpt" : "claude-ai";
    const said = `signin=${caller.signIn ?? "unknown"} name=${clientWord(name)} results=${results}`;
    const n = connected.next(`${store} ${said}`);
    if (saidAt(n)) event("mcp.client", store, `${said} n=${String(n)}`);
  };

  const mcp = async (req: IncomingMessage, res: ServerResponse, gemini: boolean): Promise<void> => {
    const challenge = (error?: string): Record<string, string> => challengeAt(gemini, error);
    const unauthorized = { status: 401, headers: challenge("invalid_token") };
    // A BROWSER CLIENT ON THE ALLOW-LIST (DIR1: MCP Inspector's web page): its preflight is answered and
    // its answers readable. Nothing for any other origin, and nothing changes for a call with no Origin.
    const from0 = req.headers["origin"];
    const cors: Record<string, string> =
      typeof from0 === "string" && allowed.has(from0) ? { "Access-Control-Allow-Origin": from0, "Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id", Vary: "Origin" } : {};
    for (const [k, v] of Object.entries(cors)) res.setHeader(k, v);
    if (req.method === "OPTIONS" && cors["Access-Control-Allow-Origin"] !== undefined) {
      req.resume();
      res.writeHead(204, { ...BASE_HEADERS, ...hsts, "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "authorization, content-type, mcp-protocol-version, mcp-session-id", "Access-Control-Max-Age": "600" });
      res.end();
      return;
    }
    if (req.method !== "POST") {
      req.resume();
      text(res, 405, DOOR_WORDS.notPost, { Allow: "POST", ...hsts });
      return;
    }
    const from = req.headers["origin"];
    if (typeof from === "string" && !allowed.has(from)) {
      req.resume();
      text(res, 403, DOOR_WORDS.foreignOrigin, hsts);
      return;
    }
    const token = bearer(req);
    // A token we could not CHECK (the accounts database down, say) is not a
    // token we refused: 503, so claude.ai retries instead of asking the person
    // to sign in again (review of the OL2 stack, info).
    let caller: Caller | null;
    try {
      caller = token === null ? null : await opts.authenticate(token, gemini);
    } catch (err) {
      report("auth", null, err);
      req.resume();
      text(res, 503, DOOR_WORDS.authDown, { "Retry-After": "30", ...hsts });
      return;
    }
    if (caller === null) {
      req.resume();
      // THE DOOR'S TOKEN-CHECK 401s, COUNTED (GAUNTLET-R4 E, 2026-12-20; the locked-store and revoked 401s are not
      // logged here): this process's count, why, and which client — never the
      // token, nor anything made from it. The client is the name the connection's `initialize` gave, when the door
      // knows the connection, else the User-Agent's product, cut to a short plain word (`clientWord`): both are
      // unauthenticated, so neither is trusted further than a log line. No store: a token that didn't check names none.
      // A call with no token is how every OAuth client starts (discovery), and a scanner's every hit: those lines
      // are thinned to the 1st, 10th, 100th… and every 1,000th. A token that didn't check is said each time.
      unauthorizedCount += 1;
      if (token === null) noTokenCount += 1;
      if (token !== null || saidAt(noTokenCount)) {
        const conn = req.headers["mcp-session-id"];
        const known = typeof conn === "string" && conn.length > 0 ? clients.get(conn) : undefined;
        event("door.unauthorized", "none", `n=${String(unauthorizedCount)} why=${token === null ? `no-token no-token-n=${String(noTokenCount)}` : "bad-token"} client=${clientWord(known ?? req.headers["user-agent"])}`);
      }
      text(res, 401, token === null ? DOOR_WORDS.noToken : DOOR_WORDS.badToken, { ...challenge(token === null ? undefined : "invalid_token"), ...hsts });
      return;
    }
    const type = req.headers["content-type"];
    if (typeof type !== "string" || !/^application\/json\s*(;|$)/i.test(type)) {
      req.resume();
      text(res, 415, DOOR_WORDS.notJson, hsts);
      return;
    }
    const store = tag(caller.storeId);
    const limits = opts.limits;
    if (limits !== undefined && !limits.enter(caller.personId)) {
      req.resume();
      event("limit.in-flight", store);
      text(res, 429, DOOR_WORDS.inFlight, { "Retry-After": "5", ...hsts });
      return;
    }
    // The slot is given back once, at the answer, or when the client's socket
    // goes (under bun an abort mid-body never ends the request: INTERFACE-GAPS §21).
    let held = limits !== undefined;
    const release = (): void => {
      if (!held) return;
      held = false;
      limits?.leave(caller.personId);
    };
    req.socket.once("close", release);
    for (const [k, v] of Object.entries(hsts)) res.setHeader(k, v);
    try {
      await opts.tenants.withTenant(caller.storeId, caller.timeZone === undefined ? {} : { timeZone: caller.timeZone }, (target, own) =>
        new Promise<void>((done) => {
          res.once("close", () => done());
          res.once("finish", () => done());
          // Under bun an abort mid-body emits neither (INTERFACE-GAPS §21); the socket's close is the last word.
          const gone = (): void => done();
          req.socket.once("close", gone);
          res.once("finish", () => req.socket.removeListener("close", gone));
          res.once("close", () => req.socket.removeListener("close", gone));
          // EACH CALL, AT ITS TURN, RE-CHECKS THE TOKEN (#659 re-check): the
          // headers' check is not enough. A body that arrives slowly, or a
          // message queued behind another call, can outlive its grant — a
          // delete then a Keep (the lock is gone again, the grant is not), a
          // disconnect — and must not run on it. A check that throws (the
          // control database down) refuses the call too: 503, not a sign-in.
          const serial: typeof target.serial = (call) =>
            target.serial(async () => {
              let now: Caller | null;
              try {
                now = await opts.authenticate(token!, gemini);
              } catch (err) {
                report("auth", store, err);
                throw new RecheckFailed();
              }
              if (now === null || now.personId !== caller.personId || now.storeId !== caller.storeId) throw new TokenRevoked();
              return call();
            });
          const limited = limits === undefined ? target.server : limits.wrap(target.server, caller.personId, caller.storeId, (reason) => event(`limit.${reason}`, store));
          const conn = req.headers["mcp-session-id"];
          const met = typeof conn === "string" && clients.get(conn) !== undefined;
          // GAUNTLET-R1: each message carries the AI its token was issued to, for what wake names (`Caller.host`).
          const host = caller.host;
          const mcpServer: typeof limited = gemini
            ? geminiServer(limited, {
                store: own.counterpart.store,
                shown: shownThere.of(caller.grant),
                onRefused: (tool, reason) => event("gemini.refused", store, `tool=${tool} reason=${reason}`),
                onError: (err) => report("call", store, err),
              })
            : host === undefined
              ? limited
              : {
                  handle: (request, context) => limited.handle(request, { ...context, host }),
                  get clientName() {
                    return limited.clientName ?? null;
                  },
                  get clientVersion() {
                    return limited.clientVersion ?? null;
                  },
                };
          handleMcpPost(req, res, { serial, server: mcpServer }, {
            clients,
            ...(opts.maxBodyBytes === undefined ? {} : { maxBodyBytes: opts.maxBodyBytes }),
            // A store locked (a delete) while this body was still arriving: the
            // same 401 its revoked token now gets, and no message runs (#659 review).
            gate: () => (opts.tenants.isLocked(caller.storeId) ? unauthorized : null),
            // The same answers for a call refused at its turn: 401 for a store
            // locked or a token revoked meanwhile, never a 200 "internal error".
            refusal: (err) => (err instanceof StoreLocked || err instanceof TokenRevoked ? unauthorized : err instanceof RecheckFailed ? { status: 503, headers: { "Retry-After": "30" } } : null),
            onCall: (r) => {
              // A client connecting: its `initialize`, or a tools/list on a connection the door never met.
              if (r.ok && r.method === "initialize") noteClient(caller, store, r.client, gemini);
              else if (r.ok && r.method === "tools/list" && !met) noteClient(caller, store, null, gemini);
              if (r.method === "tools/call") {
                try {
                  opts.onToolCall?.(caller.personId);
                } catch {
                  /* a note, not a gate */
                }
              }
              if (r.method === "tools/call" && r.tool === "remember" && r.ok) {
                try {
                  opts.onRemember?.(caller.personId);
                } catch {
                  /* a note, not a gate */
                }
              }
              if (r.method === "tools/call" && r.tool === "wake") {
                try {
                  opts.onWake?.(caller.personId);
                } catch {
                  /* a note, not a gate */
                }
              }
              opts.onCall?.({ ...r, store });
            },
            onError: (where, err) => report(where, store, err),
          });
        }),
      );
    } catch (err) {
      // A store locked by a pending delete (R6), reached by a token checked a
      // moment before its grant was revoked: the same 401 as that token now gets.
      if (err instanceof StoreLocked && !res.headersSent) {
        req.resume();
        text(res, 401, DOOR_WORDS.badToken, { ...challenge("invalid_token"), ...hsts });
        return;
      }
      // A store whose files are gone waits for a restore (tenants.ts#StoreNeedsRestore):
      // 503, so the client retries later instead of asking the person to sign in again.
      if (!(err instanceof StoreNeedsRestore) || res.headersSent) {
        report("tenant", store, err);
        throw err;
      }
      req.resume();
      event("store.needs-restore", store);
      text(res, 503, DOOR_WORDS.restoring, { "Retry-After": "300" });
    } finally {
      req.socket.removeListener("close", release);
      release();
    }
  };
  // Each error is told once: one the store's path already told isn't told again by the route catch-all.
  const told = new WeakSet<object>();
  const report = (where: ErrorWhere, store: string | null, err: unknown): void => {
    if (err !== null && typeof err === "object") {
      if (told.has(err)) return;
      told.add(err);
    }
    try {
      opts.onError?.(where, store, err);
    } catch {
      /* a log, not a gate */
    }
  };
  const event = (name: `limit.${LimitReason}` | "store.needs-restore" | "door.unauthorized" | "gemini.refused" | "mcp.client", store: string, detail?: string): void => {
    try {
      if (detail === undefined) opts.onEvent?.(name, store);
      else opts.onEvent?.(name, store, detail);
    } catch {
      /* a log, not a gate */
    }
  };

  const server = createServer((req, res) => {
    for (const [k, v] of Object.entries(hsts)) res.setHeader(k, v);
    void (async (): Promise<void> => {
      // ONLY ORIGIN-FORM TARGETS ("/path?query"). An absolute-form or
      // "//host/x" target would give `url.host` a host the client chose; every
      // route builds its URLs from `publicOrigin`, and nothing reaches a route
      // whose target could say otherwise (review of the OL2 stack, info).
      const target = req.url ?? "/";
      if (!target.startsWith("/") || target.startsWith("//")) {
        req.resume();
        text(res, 400, DOOR_WORDS.badTarget);
        return;
      }
      let url: URL;
      try {
        url = new URL(target, origin);
      } catch {
        req.resume();
        text(res, 400, DOOR_WORDS.badTarget);
        return;
      }
      if (MCP_PATHS.has(url.pathname)) return mcp(req, res, false);
      if (opts.gemini === true && GEMINI_PATHS.has(url.pathname)) return mcp(req, res, true);
      if (url.pathname === "/healthz" && (req.method === "GET" || req.method === "HEAD")) {
        req.resume();
        text(res, 200, "ok\n", hsts);
        return;
      }
      // LIVE: what the platform restarts the server on, so only what a restart
      // could help. Backups are never in it (`app.ts#liveness`).
      if (url.pathname === "/livez" && (req.method === "GET" || req.method === "HEAD")) {
        req.resume();
        let report: Readiness;
        try {
          report = opts.liveness?.() ?? { ready: true, checks: {} };
        } catch {
          report = { ready: false, checks: { liveness: "down" } };
        }
        res.writeHead(report.ready ? 200 : 503, { ...BASE_HEADERS, "Content-Type": "application/json", ...hsts });
        res.end(`${JSON.stringify({ live: report.ready, checks: report.checks })}\n`);
        return;
      }
      // READY: the control databases answer, start-up finished, the key ring
      // opened every key, and (with backups on) the sidecar is up. Names and
      // states only. A check that throws is "down", and its message is not shown.
      if (url.pathname === "/readyz" && (req.method === "GET" || req.method === "HEAD")) {
        req.resume();
        if (opts.logForwardedFor !== undefined) {
          const xff = req.headers["x-forwarded-for"];
          opts.logForwardedFor((Array.isArray(xff) ? xff.join(" | ") : (xff ?? "(none)")).slice(0, 200));
        }
        let report: Readiness;
        try {
          report = opts.readiness === undefined ? { ready: true, checks: {} } : await opts.readiness();
        } catch {
          report = { ready: false, checks: { readiness: "down" } };
        }
        res.writeHead(report.ready ? 200 : 503, { ...BASE_HEADERS, "Content-Type": "application/json", ...hsts });
        res.end(`${JSON.stringify({ ready: report.ready, checks: report.checks })}\n`);
        return;
      }
      for (const route of opts.routes ?? []) {
        if (await route(req, res, url)) return;
      }
      req.resume();
      text(res, 404, DOOR_WORDS.notFound, hsts);
    })().catch((err: unknown) => {
      // Never the message: it could name a path on disk.
      report("route", null, err);
      if (!res.headersSent) text(res, 500, DOOR_WORDS.failed);
      else res.destroy();
    });
  });
  // The same bounds as the local door (`remote/http.ts#serveHttp`): a client
  // that trickles its headers or its body is cut off.
  server.headersTimeout = 30_000;
  server.requestTimeout = 300_000;
  return server;
}

/**
 * A CLIENT'S NAME, AS A 401's LOG LINE SAYS IT (GAUNTLET-R4 E): the product word before any `/` or space
 * (`openai-mcp/1.0 (…)` → `openai-mcp`), letters, digits, `.`, `_` and `-` only, at most 40; `unknown` when nothing is
 * left. The input is whatever the request sent, so nothing else of it reaches the log.
 */
export function clientWord(raw: string | null | undefined): string {
  if (typeof raw !== "string") return "unknown";
  const word = (raw.trim().split(/[\s/]/, 1)[0] ?? "").replace(/[^\w.-]/g, "").slice(0, 40);
  return word.length === 0 ? "unknown" : word;
}

/** How often each client connected, by store, sign-in and name: bounded, as a client names itself (the oldest is let go). */
export class ConnectCounts {
  private readonly counts = new Map<string, number>();
  private readonly max: number;
  constructor(max = MAX_CONNECTION_CLIENTS) {
    this.max = max;
  }
  next(key: string): number {
    const n = (this.counts.get(key) ?? 0) + 1;
    this.counts.delete(key);
    this.counts.set(key, n);
    if (this.counts.size > this.max) this.counts.delete(this.counts.keys().next().value as string);
    return n;
  }
}

/** The no-token counts a 401 line is said at (GAUNTLET-R4 E): 1, 10, 100, 1,000, then every 1,000th. */
export function saidAt(n: number): boolean {
  return n === 1 || n === 10 || n === 100 || (n > 0 && n % 1000 === 0);
}
