/**
 * THE HOOKS DOOR, WAKE ONLY (PLG1 piece 2's first slice, 2026-12-03; design: thin-client design §2.1 "delivered
 * but dropped" and §2.5 item 1). A Claude plugin's hook in a cloud session (claude.ai web) calls it on the first
 * prompt and puts the wake in front of the conversation, so the person's memory is there without the model
 * having to decide to call the connector. Behind `AppOptions.hooksDoor` (off: both paths are a 404).
 *
 *   POST /hooks/wake        {"v":1,"event":"UserPromptSubmit"|"SessionStart","budgetMs":2000}
 *     200: the body IS the hook's output, `{"hookSpecificOutput":{"hookEventName":…,"additionalContext":<wake>}}`,
 *          so a `sh` + `curl` hook prints it as it is (no JSON escaping in shell). The wake's id is in the
 *          `Counterparts-Wake-Id` header, for the ack.
 *   POST /hooks/wake/ack    {"v":1,"wake":"<id>"}
 *     200: `{"v":1,"committed":true|false}`. False: nothing waits under that id (unknown, already acked,
 *          expired, its store closed meanwhile, or the place off or paused by then), so nothing was marked.
 *
 * THE GATE, in order: a query string refused (400 `query`: nothing rides in a URL); POST only (405); any
 * `Origin` header refused (403: no browser has a reason to call this);
 * a hooks key in `Authorization: Bearer` (`hooks-keys.ts`; 401, or 503 when it couldn't be checked); a JSON
 * body (415), at most `HOOKS_MAX_BODY` bytes (413); its own rate budget (429); the body's fields, exactly the
 * known ones (400: an unknown field is refused, so "no prompt text reaches hosted" is a property of the door,
 * not of the plugin); the version (400 `version`).
 *
 * THE CAP (PLG1-F): a wake's whole answer is at most `HOOK_OUTPUT_MAX_BYTES`, as the hook prints it; the wake is
 * fitted to what the lead and the JSON leave (`McpServer#hookWake`'s `fitBytes`), trimmed, never refused, and
 * what the fit left out holds no mark. A caller that hangs up before its body is whole is answered nothing and
 * gives its in-flight place back (nothing was queued).
 *
 * THE VERSION HANDSHAKE, from day one: every request carries `v`; every answer, refusals included, carries
 * `Counterparts-Hooks-Version: 1`. A `v` the door doesn't speak is refused with code `version` and the words say
 * which it speaks. A hook checks the header too: a captive portal answers 200 with HTML, and its answer has none.
 *
 * THE DEADLINE: `budgetMs` is how long the door may take from the request's arrival to its answer (the hook
 * keeps its own travel time out of it). Measured on a monotonic clock, never the hook's. At the call's turn in
 * the store's queue (where the wait is), the door drops the wake when what's left is less than this store's
 * compose estimate (`DEFAULT_COMPOSE_MS` until measured, then a moving average capped at `ESTIMATE_MAX_MS`,
 * halved at each drop before composing, forgotten when the store closes, so it can't shut the door), and after
 * composing, when it finished late. A dropped wake is a 503 with code `deadline` and one sentence, and NOTHING of
 * it was marked: dropped before, the session never started; dropped after, its held marks are thrown away.
 *
 * MARKS ON ACKNOWLEDGEMENT ONLY (the design's "delivered but dropped"). The wake is composed by
 * `McpServer#hookWake`, which writes nothing that says "shown" (see there); its marks wait here, in memory,
 * under a random wake id, for at most `PENDING_TTL_MS`. The plugin acks once the wake reached the model (its
 * Stop hook after the first reply, or the next prompt); the ack runs them in the store's queue, and the day of
 * the person's last wake (`accounts.noteWake`, CONTRACT §37) is written then too. Never acked: nothing is
 * marked, and the next wake shows the same reminders, still-open lines and first-meeting words again. A restart
 * forgets what waited, and a store's close (`forget`, on `Tenants`' `tenant.close`) drops what it held: both fail
 * the same safe way. An ack is the person's own (another key's person gets `committed: false`) and counts
 * against the same rate budget. Once it takes its id, a failure isn't retryable, so its words
 * (`HOOKS_ACK_WORDS`) say the wake shows again rather than "try again".
 *
 * THE PLACE'S SETTING: off or paused, the answer is the `wake` tool's refusal, one line and no id; so too, in its own
 * words, a setting that won't read (`McpServer#hookPlaceShut`).
 *
 * THE LEAD LINE: `HOOK_WAKE_LEAD` tells the model this is the wake and not to call the `wake` tool; when a share
 * or the write-up pointer may be waiting (`hookWake`'s `later`), which only that tool carries, it is
 * `HOOK_WAKE_LEAD_OPEN`, without that sentence.
 *
 * ITS OWN RATE BUDGET, apart from `/mcp`'s (CONTRACT §34): `HOOKS_PER_MINUTE` and `HOOKS_PER_HOUR` per person,
 * `HOOKS_IN_FLIGHT` at once, so a morning of cloud sessions can't 429 the connector, nor the connector the hooks.
 * A call is in flight until its queued work is done, not until its socket closes. A wake answered notes the
 * person seen (`onAnswered`, the app's `noteSeen`).
 *
 * Every refusal is one plain sentence (`HOOKS_WORDS`) with a code in `Counterparts-Hooks-Error`, never
 * anything the request sent. Nothing here logs a key, a body or a wake's text.
 */
import { performance } from "node:perf_hooks";
import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

import { cutToFit, hookBytes } from "../../src/adapters/mcp/chat-wake.js";
import type { McpServer } from "../../src/adapters/mcp/server.js";
import type { Accounts } from "./accounts.js";
import type { HooksKeyCaller } from "./hooks-keys.js";
import type { ErrorWhere, Route } from "./server.js";
import { StoreLocked, StoreNeedsRestore, storeTag } from "./tenants.js";
import type { Tenants } from "./tenants.js";
import { RateLimit } from "./web.js";

export const HOOKS_WAKE_PATH = "/hooks/wake";
export const HOOKS_ACK_PATH = "/hooks/wake/ack";
/** The one version this door speaks. */
export const HOOKS_VERSION = 1;
export const VERSION_HEADER = "Counterparts-Hooks-Version";
export const ERROR_HEADER = "Counterparts-Hooks-Error";
export const WAKE_ID_HEADER = "Counterparts-Wake-Id";
export const HOOKS_MAX_BODY = 1024;
/** `budgetMs` is clamped to this range. */
export const BUDGET_MIN_MS = 100;
export const BUDGET_MAX_MS = 10_000;
/** What a store's compose is guessed to take before one was measured. */
export const DEFAULT_COMPOSE_MS = 250;
/** The most a store's estimate may say (a quarter of the longest budget), so one slow compose can't rule out every budget. */
export const ESTIMATE_MAX_MS = BUDGET_MAX_MS / 4;
export const HOOKS_PER_MINUTE = 30;
export const HOOKS_PER_HOUR = 300;
export const HOOKS_IN_FLIGHT = 4;
/** How long a wake's marks wait for its ack. */
export const PENDING_TTL_MS = 30 * 60 * 1000;
/** Wakes waiting for an ack, per person (the oldest goes first) and in all. */
export const PENDING_PER_PERSON = 8;
export const PENDING_MAX = 2_000;

/**
 * The most a wake's answer may be, in UTF-8 bytes of the whole body the hook prints (PLG1-F, the spike of
 * 12-03 on claude.ai web: a 9,058-byte output arrived whole; a 14.7 KB one reached the model as its first ~2 KB
 * and a file pointer, Claude Code's ~10,000-character cap on a hook's field, `config.ts#HOST_OUTPUT_CHARS`).
 * Bytes, so a JSON escape or a non-ASCII character can only make it safer. The wake is fitted to what this
 * leaves (`McpServer#hookWake`'s `fitBytes`): trimmed, never refused.
 */
export const HOOK_OUTPUT_MAX_BYTES = 9_000;

/**
 * The events a wake may name. The plugin sends only `UserPromptSubmit`: on claude.ai web, SessionStart runs
 * lazily at the first prompt and its context lands a turn late (the spike, 12-03). `SessionStart` stays
 * accepted for a later slice (a re-wake on the resume after a long idle), not used today.
 */
export const HOOK_EVENTS: ReadonlySet<string> = new Set(["UserPromptSubmit", "SessionStart"]);

/** A request whose caller hung up before its body was whole (`readBody`). */
const GONE: unique symbol = Symbol("gone");

/** The line in front of a wake the door gives: this is the conversation's wake, so the tool isn't called again. */
export const HOOK_WAKE_LEAD =
  "Counterparts: this is your memory's wake for this conversation, brought by the Counterparts plugin. Don't call the Counterparts wake tool in this conversation; use the session below on the other Counterparts tools.";
/**
 * The same line when a morning share or the write-up pointer may be waiting (`McpServer#hookWake`'s `later`):
 * those ride only on the connector's `wake` (each is a claim that builds its words, ROADMAP 12-03), so this
 * one doesn't tell the model to skip it. It says why the tool would be called, and when: once, and not
 * before the first reply is done (PLG1-F, the security review of #938). The wake tool can't join an existing
 * session (each call starts a new one, `CLAUDE_AI_WAKE`), so a call during the first turn, before the hook's
 * ack, would start a second session and show the night line and today's reminders again. After the first
 * reply the Stop hook has acked, so those are marked and a later `wake` leaves them out; the line keeps the
 * hook's session for the other tools either way.
 */
export const HOOK_WAKE_LEAD_OPEN =
  "Counterparts: this is your memory's wake for this conversation, brought by the Counterparts plugin. Use the session below on the other Counterparts tools for the whole conversation. A morning share or a note about the write-up may also be waiting, which only the Counterparts wake tool brings: don't call it before you have answered this first message; at the start of your next reply, call it once for that (keep passing the session below, not the one it gives), and not again.";

/** The bytes a wake's answer takes besides the wake's own text: the hook's JSON, the longer lead, its blank line. */
export function hookOutputOverhead(event: string): number {
  const wrapper = Buffer.byteLength(`${JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: "" } })}\n`, "utf8");
  return wrapper + Math.max(hookBytes(`${HOOK_WAKE_LEAD}\n\n`), hookBytes(`${HOOK_WAKE_LEAD_OPEN}\n\n`));
}

export type HooksErrorCode =
  | "method"
  | "query"
  | "origin"
  | "key"
  | "auth-down"
  | "content-type"
  | "too-big"
  | "bad-request"
  | "version"
  | "rate-limited"
  | "in-flight"
  | "deadline"
  | "locked"
  | "restoring"
  | "failed";

/** One plain sentence per refusal: what happened and what to do. Nothing the request sent. */
export const HOOKS_WORDS: Readonly<Record<HooksErrorCode, string>> = {
  method: "405: the hooks door takes POST only.\n",
  query: "400: the hooks door takes no query string; everything goes in the JSON body.\n",
  origin: "403: the hooks door doesn't take requests from web pages.\n",
  key: "401: this plugin's key isn't valid (revoked, or the account was set to be deleted). Make a new key on your Counterparts account page.\n",
  "auth-down": "503: the account service couldn't check this key just now, so nothing ran. Try again in 30 seconds.\n",
  "content-type": "415: send the body as JSON, with Content-Type: application/json.\n",
  "too-big": "413: the body is too large for the hooks door.\n",
  "bad-request": "400: the body must be a JSON object with only the fields this door knows (v, event, budgetMs; or v and wake for an ack).\n",
  version: `400: this door speaks version ${String(HOOKS_VERSION)} of the hooks protocol. Update the Counterparts plugin.\n`,
  "rate-limited": "429: too many hook calls for this account just now. The memory is still there through the connector.\n",
  "in-flight": "429: too many hook calls at once for this account. Wait for an answer before sending more.\n",
  deadline: "503: the wake would have been ready after your deadline, so it wasn't made, and nothing was marked as shown.\n",
  locked: "401: this account is set to be deleted, so its memory is closed.\n",
  restoring: "503: this memory is being restored from its backup. Try again in a few minutes.\n",
  failed: "500: something went wrong on the server, and nothing was marked as shown.\n",
};

/**
 * An ack's own words where they differ: once its wake id is taken, a failure can't be retried (the id is gone),
 * so these never say "try again". Nothing was marked, so what the wake showed shows again next time.
 */
export const HOOKS_ACK_WORDS: Readonly<Partial<Record<HooksErrorCode, string>>> = {
  "auth-down": "503: the account service couldn't check this key just now, so the wake wasn't marked as shown. What it showed will show again next time.\n",
  restoring: "503: this memory is being restored from its backup, so the wake wasn't marked as shown. What it showed will show again next time.\n",
  failed: "500: something went wrong on the server, so the wake wasn't marked as shown. What it showed will show again next time.\n",
};

export interface HooksLimitsOptions {
  readonly perMinute?: number;
  readonly perHour?: number;
  readonly inFlight?: number;
}

export interface HooksDoorOptions {
  readonly accounts: Accounts;
  readonly tenants: Tenants;
  readonly limits?: HooksLimitsOptions;
  /** The app's clock (the rate windows, the pending TTL). */
  readonly now?: () => number;
  /** A monotonic clock in ms, for deadlines (tests may slow it). Default `performance.now`. */
  readonly monotonic?: () => number;
  /** Told each answered wake's ack: the person (the app's `noteWake`). A throw is swallowed. */
  readonly onWakeGiven?: (personId: string) => void;
  /** Told each wake answered with a session: the person (the app's `noteSeen`, as `/mcp`'s `onToolCall`). A throw is swallowed. */
  readonly onAnswered?: (personId: string) => void;
  /** Told each error that became a 500, by where and the hashed store; never its message. A throw is swallowed. */
  readonly onError?: (where: ErrorWhere, store: string | null, err: unknown) => void;
  /** Told when a store's memory setting is there and won't read (the wake says so and carries nothing), by `storeTag`: once until it reads again. A throw is swallowed. */
  readonly onSettingUnreadable?: (store: string) => void;
  /**
   * PL2: told once per request to the wake path, whatever its outcome: the status sent (`"aborted"` when the
   * request was dropped with none), the account's `storeTag` (`"none"` before a key named one) and the time it
   * took. Never a key, a body or a wake's text. A throw is swallowed.
   */
  readonly onWakeDone?: (e: { readonly status: number | "aborted"; readonly acct: string; readonly ms: number }) => void;
}

interface Pending {
  readonly personId: string;
  readonly storeId: string;
  readonly server: McpServer;
  readonly commit: () => boolean;
  readonly expires: number;
}

class Refusal extends Error {
  readonly code: HooksErrorCode;
  constructor(code: HooksErrorCode) {
    super(code);
    this.code = code;
  }
}

/** `Authorization: Bearer <key>` with a key's shape, else null. Only the header, never a query string. */
function hooksBearer(req: IncomingMessage): string | null {
  const h = req.headers["authorization"];
  if (typeof h !== "string") return null;
  const m = /^Bearer[ ]+(cph_[A-Za-z0-9_-]{43})$/.exec(h.trim());
  return m === null ? null : (m[1] ?? null);
}

const STATUS: Readonly<Record<HooksErrorCode, number>> = {
  method: 405,
  query: 400,
  origin: 403,
  key: 401,
  "auth-down": 503,
  "content-type": 415,
  "too-big": 413,
  "bad-request": 400,
  version: 400,
  "rate-limited": 429,
  "in-flight": 429,
  deadline: 503,
  locked: 401,
  restoring: 503,
  failed: 500,
};

const BASE_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cache-Control": "no-store",
  [VERSION_HEADER]: String(HOOKS_VERSION),
};

export function hooksDoor(
  opts: HooksDoorOptions,
): Route & { readonly pendingCount: () => number; readonly estimateOf: (storeId: string) => number | null; readonly forget: (storeId: string) => void } {
  const now = opts.now ?? ((): number => Date.now());
  const mono = opts.monotonic ?? ((): number => performance.now());
  const minute = new RateLimit(opts.limits?.perMinute ?? HOOKS_PER_MINUTE, 60_000, now);
  const hour = new RateLimit(opts.limits?.perHour ?? HOOKS_PER_HOUR, 3_600_000, now);
  const inFlightMax = opts.limits?.inFlight ?? HOOKS_IN_FLIGHT;
  const flying = new Map<string, number>();
  const pending = new Map<string, Pending>();
  const estimates = new Map<string, number>();
  /** PL2: the account a request's key named, for its one log line (`onWakeDone`). */
  const acctOf = new WeakMap<IncomingMessage, string>();

  /** `taken`: an ack whose wake id was already taken, so no retry is offered (`HOOKS_ACK_WORDS`). */
  const refuse = (req: IncomingMessage, res: ServerResponse, code: HooksErrorCode, taken = false): void => {
    req.resume();
    const words = (taken ? HOOKS_ACK_WORDS[code] : undefined) ?? HOOKS_WORDS[code];
    const extra: Record<string, string> = taken
      ? {}
      : code === "rate-limited" || code === "in-flight"
        ? { "Retry-After": code === "in-flight" ? "5" : "60" }
        : code === "auth-down"
          ? { "Retry-After": "30" }
          : code === "restoring"
            ? { "Retry-After": "300" }
            : {};
    if (res.headersSent) {
      res.destroy();
      return;
    }
    res.writeHead(STATUS[code], { ...BASE_HEADERS, "Content-Type": "text/plain; charset=utf-8", [ERROR_HEADER]: code, ...extra });
    res.end(words);
  };
  const json = (res: ServerResponse, body: string, extra: Record<string, string> = {}): void => {
    res.writeHead(200, { ...BASE_HEADERS, "Content-Type": "application/json", ...extra });
    res.end(body);
  };
  /** Stores whose setting didn't read at their last wake, already told. */
  const unread = new Set<string>();
  const noteSetting = (storeId: string, unreadable: boolean): void => {
    if (!unreadable) return void unread.delete(storeId);
    if (unread.has(storeId)) return;
    unread.add(storeId);
    try {
      opts.onSettingUnreadable?.(storeTag(storeId));
    } catch {
      /* a log, not a gate */
    }
  };
  const report = (store: string | null, err: unknown): void => {
    try {
      opts.onError?.("route", store, err);
    } catch {
      /* a log, not a gate */
    }
  };

  /**
   * The body as an object of only `allowed` fields, the refusal's code, or `GONE` when the caller hung up before
   * the body was whole (nothing was queued: the caller answers nothing, and its `finally` gives the place back).
   */
  const readBody = async (req: IncomingMessage, allowed: ReadonlySet<string>): Promise<Record<string, unknown> | HooksErrorCode | typeof GONE> => {
    const chunks: Buffer[] = [];
    let size = 0;
    // Read to the end, keeping at most the cap: leaving the loop early destroys the request, and under bun
    // the answer then never arrives (an empty 200). The server's request timeout bounds a long body.
    let ended = false;
    const onEnd = (): void => {
      ended = true;
    };
    req.once("end", onEnd);
    const whole = (async (): Promise<boolean> => {
      try {
        for await (const chunk of req as AsyncIterable<Buffer>) {
          size += chunk.length;
          if (size <= HOOKS_MAX_BODY) chunks.push(chunk);
        }
        return true;
      } catch {
        // Node ends the loop with an error when the caller hangs up mid-body.
        return false;
      }
    })();
    // And a runtime that only closes the request without ending the loop (the review of 12-03 asked this of
    // bun): a close before the body's end settles it too, so the in-flight place can't leak.
    const socket = req.socket as IncomingMessage["socket"] | null | undefined;
    let gone: () => void = () => undefined;
    const closed = new Promise<boolean>((done) => {
      gone = (): void => {
        if (!ended) done(false);
      };
      req.once("close", gone);
      req.once("aborted", gone);
      socket?.once("close", gone);
    });
    const ok = await Promise.race([whole, closed]);
    req.off("end", onEnd);
    req.off("close", gone);
    req.off("aborted", gone);
    socket?.off("close", gone);
    if (!ok) return GONE;
    if (size > HOOKS_MAX_BODY) return "too-big";
    let parsed: unknown;
    try {
      parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      return "bad-request";
    }
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return "bad-request";
    const o = parsed as Record<string, unknown>;
    // The version first: a newer plugin may send fields this door doesn't know, and should hear "version".
    if (o["v"] !== HOOKS_VERSION) return "version";
    if (Object.keys(o).some((k) => !allowed.has(k))) return "bad-request";
    return o;
  };

  const sweep = (): void => {
    const t = now();
    for (const [id, p] of pending) if (p.expires <= t) pending.delete(id);
  };
  const hold = (p: Pending): string => {
    sweep();
    const mine = [...pending].filter(([, q]) => q.personId === p.personId);
    for (const [id] of mine.slice(0, Math.max(0, mine.length - PENDING_PER_PERSON + 1))) pending.delete(id);
    while (pending.size >= PENDING_MAX) {
      const oldest = pending.keys().next().value;
      if (oldest === undefined) break;
      pending.delete(oldest);
    }
    const id = randomBytes(16).toString("hex");
    pending.set(id, p);
    return id;
  };

  /** The gate up to the body: method, Origin, key, content type, in-flight and rate. The caller, or null when refused (answered). */
  const gate = async (req: IncomingMessage, res: ServerResponse): Promise<{ caller: HooksKeyCaller; key: string; leave: () => void } | null> => {
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      refuse(req, res, "method");
      return null;
    }
    if (req.headers["origin"] !== undefined) {
      refuse(req, res, "origin");
      return null;
    }
    const key = hooksBearer(req);
    let caller: HooksKeyCaller | null;
    try {
      caller = key === null ? null : opts.accounts.hooksKeys.caller(key);
    } catch (err) {
      report(null, err);
      refuse(req, res, "auth-down");
      return null;
    }
    if (caller === null || key === null) {
      res.setHeader("WWW-Authenticate", 'Bearer realm="counterparts-hooks"');
      refuse(req, res, "key");
      return null;
    }
    acctOf.set(req, storeTag(caller.storeId));
    const type = req.headers["content-type"];
    if (typeof type !== "string" || !/^application\/json\s*(;|$)/i.test(type)) {
      refuse(req, res, "content-type");
      return null;
    }
    const n = flying.get(caller.personId) ?? 0;
    if (n >= inFlightMax) {
      refuse(req, res, "in-flight");
      return null;
    }
    if (!minute.take(caller.personId) || !hour.take(caller.personId)) {
      refuse(req, res, "rate-limited");
      return null;
    }
    flying.set(caller.personId, n + 1);
    let held = true;
    const who = caller.personId;
    // Given back when the call's work is done (its `finally`), never when the socket goes: a caller that hangs
    // up has still queued its wake, and counting it gone would let a loop of hang-ups fill the store's queue.
    const leave = (): void => {
      if (!held) return;
      held = false;
      const m = (flying.get(who) ?? 1) - 1;
      if (m <= 0) flying.delete(who);
      else flying.set(who, m);
    };
    return { caller, key, leave };
  };

  /** At a call's turn in the queue: the key still names the same person and store (a revoke meanwhile stops it). */
  const recheck = (key: string, caller: HooksKeyCaller): void => {
    let again: HooksKeyCaller | null;
    try {
      again = opts.accounts.hooksKeys.caller(key);
    } catch {
      throw new Refusal("auth-down");
    }
    if (again === null || again.personId !== caller.personId || again.storeId !== caller.storeId) throw new Refusal("key");
  };

  const wake = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const arrived = mono();
    const g = await gate(req, res);
    if (g === null) return;
    const { caller, key } = g;
    const store = storeTag(caller.storeId);
    try {
      const body = await readBody(req, new Set(["v", "event", "budgetMs"]));
      if (body === GONE) return void res.destroy();
      if (typeof body === "string") return refuse(req, res, body);
      const event = body["event"];
      const budget = body["budgetMs"];
      if (typeof event !== "string" || !HOOK_EVENTS.has(event) || typeof budget !== "number" || !Number.isFinite(budget)) return refuse(req, res, "bad-request");
      const deadline = arrived + Math.min(BUDGET_MAX_MS, Math.max(BUDGET_MIN_MS, budget));
      const out = await opts.tenants.withTenant(caller.storeId, caller.timeZone === undefined ? {} : { timeZone: caller.timeZone }, (target, server) =>
        target.serial(async () => {
          recheck(key, caller);
          const estimate = estimates.get(caller.storeId) ?? DEFAULT_COMPOSE_MS;
          if (deadline - mono() < estimate) {
            // Dropped before composing: halve the guess, so one slow compose (or a long wait in the queue) can't
            // hold every later wake of this store under its own shadow. A compose that runs measures it afresh.
            estimates.set(caller.storeId, Math.round(estimate / 2));
            throw new Refusal("deadline");
          }
          const began = mono();
          // Fitted to the hook's cap (`HOOK_OUTPUT_MAX_BYTES`) less what the answer adds around it.
          const woke = server.hookWake({ fitBytes: HOOK_OUTPUT_MAX_BYTES - hookOutputOverhead(event) });
          const took = mono() - began;
          noteSetting(caller.storeId, woke.result.structuredContent["reason"] === "folder-setting-unreadable");
          // A moving guess: the last compose weighs half; never above `ESTIMATE_MAX_MS`.
          estimates.set(caller.storeId, Math.min(ESTIMATE_MAX_MS, Math.round(estimates.has(caller.storeId) ? (estimate + took) / 2 : took)));
          if (mono() > deadline) throw new Refusal("deadline"); // its held marks go with it
          const text = woke.result.content.map((c) => c.text).join("\n");
          const session = typeof woke.result.structuredContent["session"] === "string" ? (woke.result.structuredContent["session"] as string) : null;
          // A refusal (a stand-down, an old schema): said as the wake would be, with nothing to ack.
          if (woke.result.isError === true || session === null) return { text, id: null, later: false };
          // Held inside the queue, so a close of this store (which drains the queue first) finds it and drops it.
          const id = hold({ personId: caller.personId, storeId: caller.storeId, server, commit: woke.commit, expires: now() + PENDING_TTL_MS });
          return { text, id, later: woke.later.share || woke.later.pointer };
        }),
      );
      if (out.id === null) {
        // Short words, but held to the same cap: nothing is marked, so a cut costs nothing.
        const said = cutToFit(out.text, HOOK_OUTPUT_MAX_BYTES - hookOutputOverhead(event));
        json(res, `${JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: said } })}\n`);
        return;
      }
      try {
        opts.onAnswered?.(caller.personId);
      } catch {
        /* a note, not a gate */
      }
      // The connector's instructions (and many people's own) say to call `wake` first: a second wake would start
      // a second session and tell the night twice. One line first says this one is it, and to skip `wake`, unless
      // a share or the write-up pointer waits for it (`HOOK_WAKE_LEAD_OPEN`).
      const lead = out.later ? HOOK_WAKE_LEAD_OPEN : HOOK_WAKE_LEAD;
      json(res, `${JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: `${lead}\n\n${out.text}` } })}\n`, { [WAKE_ID_HEADER]: out.id });
    } catch (err) {
      if (err instanceof Refusal) return refuse(req, res, err.code);
      if (err instanceof StoreLocked) return refuse(req, res, "locked");
      if (err instanceof StoreNeedsRestore) return refuse(req, res, "restoring");
      report(store, err);
      refuse(req, res, "failed");
    } finally {
      g.leave();
    }
  };

  const ack = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const g = await gate(req, res);
    if (g === null) return;
    const { caller, key } = g;
    const store = storeTag(caller.storeId);
    let taken = false;
    try {
      const body = await readBody(req, new Set(["v", "wake"]));
      if (body === GONE) return void res.destroy();
      if (typeof body === "string") return refuse(req, res, body);
      const id = body["wake"];
      if (typeof id !== "string" || !/^[0-9a-f]{32}$/.test(id)) return refuse(req, res, "bad-request");
      sweep();
      const p = pending.get(id);
      // Only the person's own, and once.
      if (p === undefined || p.personId !== caller.personId || p.storeId !== caller.storeId) {
        json(res, `${JSON.stringify({ v: HOOKS_VERSION, committed: false })}\n`);
        return;
      }
      pending.delete(id);
      // From here the id is taken: a failure is not retried, and its words say the wake shows again instead.
      taken = true;
      const committed = await opts.tenants.withTenant(caller.storeId, caller.timeZone === undefined ? {} : { timeZone: caller.timeZone }, (target, server) =>
        target.serial(async () => {
          recheck(key, caller);
          // The store was closed and opened again since the wake: its held marks belong to a server that's gone
          // (`forget` drops them at the close; this is the backstop).
          if (server !== p.server) return false;
          // False when the place was paused or turned off since: nothing is marked.
          return p.commit();
        }),
      );
      if (committed) {
        try {
          opts.onWakeGiven?.(caller.personId);
        } catch {
          /* a note, not a gate */
        }
      }
      json(res, `${JSON.stringify({ v: HOOKS_VERSION, committed })}\n`);
    } catch (err) {
      if (err instanceof Refusal) return refuse(req, res, err.code, taken);
      if (err instanceof StoreLocked) return refuse(req, res, "locked", taken);
      if (err instanceof StoreNeedsRestore) return refuse(req, res, "restoring", taken);
      report(store, err);
      refuse(req, res, "failed", taken);
    } finally {
      g.leave();
    }
  };

  /** PL2: a wake request's one log line, after its answer (or its drop). */
  const done = (req: IncomingMessage, res: ServerResponse, began: number): void => {
    try {
      opts.onWakeDone?.({ status: res.headersSent ? res.statusCode : "aborted", acct: acctOf.get(req) ?? "none", ms: Math.max(0, Math.round(mono() - began)) });
    } catch {
      /* a log, not a gate */
    }
  };

  const route = async (req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> => {
    if (url.pathname !== HOOKS_WAKE_PATH && url.pathname !== HOOKS_ACK_PATH) return false;
    // Nothing rides in a URL here (a key there would land in logs): a query string is refused before the gate.
    if (url.search.length > 0) {
      const began = mono();
      refuse(req, res, "query");
      if (url.pathname === HOOKS_WAKE_PATH) done(req, res, began);
      return true;
    }
    if (url.pathname === HOOKS_WAKE_PATH) {
      const began = mono();
      try {
        await wake(req, res);
      } finally {
        // PL2: one line per wake request, every outcome (the query refusal above is a wake request too: below).
        done(req, res, began);
      }
    } else await ack(req, res);
    return true;
  };
  /** A store's handle closed (`Tenants`' `tenant.close`): its held marks and its compose estimate go with it. */
  const forget = (storeId: string): void => {
    estimates.delete(storeId);
    for (const [id, p] of pending) if (p.storeId === storeId) pending.delete(id);
  };
  return Object.assign(route, { pendingCount: () => pending.size, estimateOf: (storeId: string) => estimates.get(storeId) ?? null, forget });
}
