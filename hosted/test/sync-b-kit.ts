/** Invented entries for the sync tests (`sync-b-*.test.ts`). Nobody's memory. */
import { createHash, randomBytes } from "node:crypto";

import { needsOf, wordsOf } from "../../src/core/sync/kinds.js";
import { newActionId } from "../../src/core/sync/record.js";
import { ENTRY_FORMAT } from "../../src/core/sync/types.js";
import type { ActionKind, AnyAction, MemoryAsWritten, Payloads } from "../../src/core/sync/types.js";
import { SYNC_ACCOUNT_HEADER, SYNC_ERROR_HEADER, SYNC_PATHS } from "../../src/core/sync/wire.js";
import type { SyncRoute } from "../../src/core/sync/wire.js";
import { Browser, bearer, csrfOf, followAllow, signInByLink } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

export const HOUR = 3_600_000;

export function asWritten(id: string, body: string): MemoryAsWritten {
  return {
    id, type: "memory", kind: "fact", title: null, body, learnedOn: "2026-11-30", happenedOn: null, eventDate: null, occurredOn: null,
    saidBy: null, status: null, model: null, source: "authored", about: null, aboutBy: null,
    salience: { novelty: null, relevance: 0.5, emotional: 0, predictive: 0, claimed: null },
    subjectKind: null, birthRoute: null, confidence: null, origin: { session: null, ref: null, spanHash: null }, project: null, meta: {},
    tags: [], feelings: [], traits: [], subjects: [],
  };
}

export function action<K extends ActionKind>(kind: K, payload: Payloads[K], over: Partial<AnyAction> = {}): AnyAction {
  return { id: newActionId(), computer: "cmp_laptop", at: Date.now(), format: ENTRY_FORMAT, kind, needs: needsOf(kind, payload), words: wordsOf(kind, payload), payload, ...over };
}
export const save = (id: string, body: string, over: Partial<AnyAction> = {}): AnyAction => action("save", { memory: asWritten(id, body) }, over);
export const hold = (id: string, heldAt: number): AnyAction => action("hold", { id, heldAt, with: null, unnamed: false });
export const release = (id: string, heldAt: number): AnyAction => action("release", { id, heldAt });

// ── a computer signing in, and its calls ────────────────────────────────────

export const LOOPBACK = "http://127.0.0.1/callback";

export interface SignInAsk {
  /** A client known by its address, in place of one that registers. */
  readonly clientId?: string;
  /** The computer's name. */
  readonly name?: string;
  readonly scope?: string;
  /** Absent: `<origin>/sync`. */
  readonly resource?: string;
  /** The address named when the code is traded, when it isn't `resource`. */
  readonly tradeFor?: string;
  readonly redirectUri?: string;
  readonly email?: string;
  readonly browser?: Browser;
  /** What the person presses. Default `allow`. */
  readonly decision?: string;
  /** What happens in that browser between the page being shown and the press. */
  readonly meanwhile?: (browser: Browser) => Promise<void>;
}

export interface SignedIn {
  readonly access: string;
  readonly refresh: string;
  readonly clientId: string;
  readonly browser: Browser;
  readonly scope: string | undefined;
  /** Whose account it joined, as that answer said. */
  readonly account: string | undefined;
  readonly accountId: string | undefined;
  /** The Allow page as it was shown. */
  readonly html: string;
}

/** The same browser, signed out and in again as somebody else. */
export async function switchTo(r: Rig, browser: Browser, email: string): Promise<void> {
  await browser.form("/logout", { csrf: csrfOf(await (await browser.go("/account")).text()) });
  await signInByLink(r, browser, email, "", "/account");
}

/** Everything the command line does to sign a computer in: registration, PKCE, the browser, the code. `{ refused }`: the error it was sent back with. */
export async function signInComputer(r: Rig, ask: SignInAsk = {}): Promise<SignedIn | { readonly refused: string; readonly html: string }> {
  const redirectUri = ask.redirectUri ?? LOOPBACK;
  const resource = ask.resource ?? `${r.origin}/sync`;
  const reg = ask.clientId !== undefined ? { client_id: ask.clientId } : (await (await fetch(`${r.origin}/oauth/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ redirect_uris: [redirectUri], token_endpoint_auth_method: "none", client_name: ask.name ?? "Anns-Laptop", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] }) })).json()) as { client_id: string };
  const verifier = randomBytes(32).toString("base64url");
  const browser = ask.browser ?? new Browser(r.origin);
  const query = new URLSearchParams({
    client_id: reg.client_id, redirect_uri: redirectUri, response_type: "code", scope: ask.scope ?? "sync", resource, state: "s",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
  });
  const endpoints = (await (await fetch(`${r.origin}/.well-known/oauth-authorization-server`)).json()) as { authorization_endpoint: string; token_endpoint: string };
  let html = "";
  let res = await browser.go(`${endpoints.authorization_endpoint}?${query.toString()}`);
  for (let i = 0; i < 12; i += 1) {
    if (res.status === 200) {
      html = await res.text();
      const to = new URL(res.url).pathname;
      if (!html.includes("decision")) break;
      await ask.meanwhile?.(browser);
      res = await followAllow(browser, await browser.form(to, { csrf: csrfOf(html), decision: ask.decision ?? "allow" }));
      continue;
    }
    const at = res.headers.get("location");
    if (at === null) break;
    const loc = new URL(at, r.origin);
    if (loc.origin !== r.origin) {
      const code = loc.searchParams.get("code");
      if (code === null) return { refused: loc.searchParams.get("error") ?? "nothing", html };
      const got = await fetch(endpoints.token_endpoint, { method: "POST", body: new URLSearchParams({ grant_type: "authorization_code", code, client_id: reg.client_id, redirect_uri: redirectUri, code_verifier: verifier, resource: ask.tradeFor ?? resource }) });
      const t = (await got.json()) as { access_token: string; refresh_token: string; scope?: string; account?: string; account_id?: string; error?: string };
      if (got.status !== 200) return { refused: t.error ?? String(got.status), html };
      if (typeof t.account_id === "string") whose.set(t.access_token, t.account_id);
      return { access: t.access_token, refresh: t.refresh_token, clientId: reg.client_id, browser, scope: t.scope, account: t.account, accountId: t.account_id, html };
    }
    if (loc.pathname === "/login") res = await signInByLink(r, browser, ask.email ?? "someone@example.com", "", loc.searchParams.get("next")!);
    else res = await browser.go(loc.toString());
  }
  return { refused: `${String(res.status)} ${await res.text().catch(() => "")}`, html };
}

export interface Answered {
  readonly status: number;
  readonly code: string | null;
  readonly text: string;
  // The routes' answers, read loosely: a test says what it expects.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly body: any;
  readonly headers: Headers;
}

/** Whose each token is, for what a client says with every call. */
const whose = new Map<string, string>();
async function accountOf(origin: string, token: string): Promise<string | undefined> {
  if (!whose.has(token)) {
    const res = await fetch(`${origin}${SYNC_PATHS.identity}`, { method: "POST", headers: { "content-type": "application/json", ...bearer(token) }, body: '{"v":1}' });
    await res.text();
    const id = res.headers.get(SYNC_ACCOUNT_HEADER);
    if (id !== null) whose.set(token, id);
  }
  return whose.get(token);
}

/** One call to the door, as a client makes it: it names the account the token is for, unless `fields` says otherwise. */
export async function call(origin: string, token: string | null, route: SyncRoute | string, fields: unknown = {}, init: { readonly raw?: string; readonly headers?: Record<string, string>; readonly method?: string } = {}): Promise<Answered> {
  const path = Object.hasOwn(SYNC_PATHS, route) ? SYNC_PATHS[route as SyncRoute] : route;
  const method = init.method ?? "POST";
  const meant = token !== null && init.raw === undefined && route !== "identity" && Object.hasOwn(SYNC_PATHS, route) && !Object.hasOwn(fields as object, "account") ? { account: await accountOf(origin, token) } : {};
  const res = await fetch(`${origin}${path}`, {
    method,
    headers: { "content-type": "application/json", ...(token === null ? {} : bearer(token)), ...init.headers },
    ...(method === "GET" ? {} : { body: init.raw ?? JSON.stringify({ v: 1, ...meant, ...(fields as object) }) }),
    signal: AbortSignal.timeout(60_000),
  });
  const text = await res.text();
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    /* a refusal is plain text */
  }
  return { status: res.status, code: res.headers.get(SYNC_ERROR_HEADER), text, body, headers: res.headers };
}

/** A signed-in, registered computer and its log's id. */
export interface Computer {
  readonly id: string;
  readonly token: string;
  readonly log: string;
  readonly signedIn: SignedIn;
  ask(route: SyncRoute, fields?: Record<string, unknown>): Promise<Answered>;
  append(...batch: unknown[]): Promise<Answered>;
}

export async function computer(r: Rig, id: string, ask: SignInAsk = {}): Promise<Computer> {
  const signedIn = await signInComputer(r, ask);
  if ("refused" in signedIn) throw new Error(`sign-in refused: ${signedIn.refused}`);
  const token = signedIn.access;
  const joined = await call(r.origin, token, "register", { computer: id, level: 1 });
  if (joined.status !== 200) throw new Error(`register: ${String(joined.status)} ${joined.text}`);
  const { log } = joined.body as { log: string };
  const named = (fields: Record<string, unknown>): Record<string, unknown> => ({ computer: id, log, ...fields });
  return { id, token, log, signedIn, ask: (route, fields = {}) => call(r.origin, token, route, named(fields)), append: (...batch) => call(r.origin, token, "append", named({ batch })) };
}
