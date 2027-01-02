/**
 * SIGNING THIS COMPUTER IN, from a terminal: the account's own sign-in page in
 * a browser, which hands a one-time code back to a port on this computer
 * (OAuth with PKCE, `core/sync/wire.ts`). The terminal never sees a password,
 * and no token is printed.
 *
 * The listener is on 127.0.0.1 alone, answers one path, and is gone as soon as
 * it has its answer.
 */
import { createHash, randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { SYNC_RESOURCE_PATH, SYNC_SCOPE } from "../../core/sync/wire.js";
import { REQUEST_MS, signInFrom } from "./http-log.js";
import type { FetchLike } from "./http-log.js";
import { forgetSignIn, forgetUnanswered, readSignIn, readUnanswered, signInBlocked, signInOf, unansweredBlocked, unansweredPath } from "./sign-in-file.js";
import type { Account, SignIn, Unanswered } from "./sign-in-file.js";
import type { Store } from "../../core/store/index.js";

export const SIGN_IN_WAIT_MS = 10 * 60_000;
const LOOPBACK = "127.0.0.1";

export type SignInFailed = "offline" | "no-sync" | "denied" | "timed-out" | "refused" | "port-taken";

export interface SignInOptions {
  readonly origin: string;
  readonly fetch: FetchLike;
  /**
   * Show the person the address, and open `short` if this computer can: a
   * program is opened with its address on a command line, which anybody on the
   * computer can read. `short` is on this computer, leads there, and works once.
   */
  readonly show: (url: string, short: string) => void;
  /** What this computer is called where the person allows it, and on their account page, where they can change it. */
  readonly name: string;
  readonly waitMs?: number;
  /** A fixed port, for a computer with no browser whose port is forwarded. */
  readonly port?: number;
}

export async function signIn(o: SignInOptions): Promise<{ readonly ok: true; readonly signIn: SignIn; readonly account: Account | null } | { readonly ok: false; readonly why: SignInFailed }> {
  const state = randomBytes(24).toString("base64url");
  const verifier = randomBytes(48).toString("base64url");
  let back: Awaited<ReturnType<typeof listen>>;
  try {
    back = await listen(state, o.port ?? 0);
  } catch {
    return { ok: false, why: "port-taken" };
  }
  try {
    const redirect = `http://${LOOPBACK}:${String(back.port)}/signed-in`;
    const resource = `${o.origin}${SYNC_RESOURCE_PATH}`;
    const client = await post(o, "/oauth/register", "application/json", JSON.stringify({ client_name: o.name, redirect_uris: [redirect], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" }));
    const id = (client.said as Record<string, unknown> | null)?.["client_id"];
    if (client.why !== null || typeof id !== "string") return { ok: false, why: client.why ?? "refused" };
    const url = `${o.origin}/oauth/authorize?${new URLSearchParams({
        client_id: id,
        response_type: "code",
        redirect_uri: redirect,
        scope: SYNC_SCOPE,
        resource,
        state,
        code_challenge: createHash("sha256").update(verifier).digest("base64url"),
        code_challenge_method: "S256",
      }).toString()}`;
    o.show(url, back.leadTo(url));
    const came = await back.answer(o.waitMs ?? SIGN_IN_WAIT_MS);
    if (came.code === null) return { ok: false, why: came.why };
    const token = await post(o, "/oauth/token", "application/x-www-form-urlencoded", new URLSearchParams({ grant_type: "authorization_code", code: came.code, redirect_uri: redirect, client_id: id, code_verifier: verifier, resource }).toString());
    const kept = token.why === null ? signInFrom(o.origin, id, token.said, null) : null;
    return kept === null ? { ok: false, why: token.why ?? "refused" } : { ok: true, signIn: kept, account: accountIn(token.said) };
  } finally {
    back.close();
  }
}

/** Whose account the server says this is, fit to print: it comes from the network. Null: it didn't say. */
function accountIn(said: unknown): Account | null {
  const { account, account_id: id } = said as Record<string, unknown>;
  if (typeof account !== "string" || typeof id !== "string" || id === "") return null;
  const email = account.replaceAll(/[\p{C}\p{Z}]/gu, "").slice(0, 254);
  return email === "" ? null : { id, email };
}

/**
 * Sync was turned on with it, and was stopped before this note went: nothing
 * waits for an answer, and a no would sign out what sync goes by. Each sign-in
 * is a client of its own.
 */
export const isUsed = (store: Store, u: Unanswered): boolean => signInOf(store).signIn?.client === u.signIn.client && store.syncRead((t) => t.on()) === true;

/** A sign-in nobody said yes to in time is over, there and here. One that is used is no question any more, whenever that is seen. */
export async function endUnanswered(store: Store, fetch: FetchLike, now: number, how: { readonly all?: boolean } = {}): Promise<void> {
  const storeDir = store.dir;
  const u = readUnanswered(storeDir);
  // Another folder's, that came with a copy, or not to be read: nothing to end, and nothing to keep.
  if (u === null && existsSync(unansweredPath(storeDir)) && !unansweredBlocked(storeDir)) forgetUnanswered(storeDir);
  if (u === null) return;
  if (isUsed(store, u)) return forgetUnanswered(storeDir);
  if (how.all !== true && now < u.until) return;
  forgetUnanswered(storeDir);
  // Asked again in a step: it may be being turned on just now.
  const used = store.syncStep((t) => {
    if (readSignIn(storeDir)?.client !== u.signIn.client) return false;
    if (t.on()) return true;
    // Or stopped between writing it and the step that held: nothing uses it.
    forgetSignIn(storeDir);
    return false;
  });
  if (used) return;
  await signOut(u.signIn, fetch);
}

/** Tell the server this sign-in is over, and whether it took it. It is forgotten here either way. */
export async function signOut(s: SignIn, fetch: FetchLike): Promise<boolean> {
  try {
    const body = new URLSearchParams({ token: s.refresh, token_type_hint: "refresh_token", client_id: s.client }).toString();
    const { ok, status } = await fetch(`${s.origin}/oauth/revoke`, { method: "POST", redirect: "error", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body, signal: AbortSignal.timeout(SIGN_OUT_MS) });
    // One it doesn't know is over there already.
    return ok || status === 400 || status === 401;
  } catch {
    return false;
  }
}
const SIGN_OUT_MS = 15_000;

/**
 * Sign this computer out of this memory's account, whatever waits for a yes
 * included: here, and there where it can be. `left`: the account page still
 * lists it. What came with a copied folder is another computer's to end.
 */
export async function signOutOf(storeDir: string, fetch: FetchLike): Promise<"none" | "ended" | "left"> {
  const live = [readSignIn(storeDir), readUnanswered(storeDir)?.signIn].filter((s) => s !== null && s !== undefined);
  const shut = signInBlocked(storeDir) || unansweredBlocked(storeDir);
  forgetUnanswered(storeDir);
  forgetSignIn(storeDir);
  const told = await Promise.all(live.map((s) => signOut(s, fetch)));
  return shut || told.includes(false) ? "left" : live.length > 0 ? "ended" : "none";
}

async function post(o: Pick<SignInOptions, "origin" | "fetch">, path: string, type: string, body: string): Promise<{ why: "offline" | "no-sync" | "refused" | null; said: unknown }> {
  try {
    const res = await o.fetch(`${o.origin}${path}`, { method: "POST", redirect: "error", headers: { "Content-Type": type }, body, signal: AbortSignal.timeout(REQUEST_MS) });
    if (!res.ok) return { why: res.status === 404 ? "no-sync" : res.status >= 500 ? "offline" : "refused", said: null };
    return { why: null, said: JSON.parse(await res.text()) };
  } catch {
    return { why: "offline", said: null };
  }
}

type Came = { readonly code: string } | { readonly code: null; readonly why: "denied" | "timed-out" };

async function listen(state: string, port: number): Promise<{ port: number; leadTo: (url: string) => string; answer: (ms: number) => Promise<Came>; close: () => void }> {
  let settle: (c: Came) => void = () => undefined;
  const came = new Promise<Came>((resolve) => {
    settle = resolve;
  });
  const short = `/${randomBytes(6).toString("base64url")}`;
  let to: string | null = null;
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", `http://${LOOPBACK}`);
    if (url.pathname === short) {
      if (to === null) res.writeHead(410, { "Content-Type": "text/plain", "Cache-Control": "no-store" }).end("This address worked once. Use the one in your terminal.\n");
      else res.writeHead(302, { Location: to, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" }).end();
      to = null;
      return;
    }
    // Anything else, another page's guess at this port included, is told nothing and ends nothing.
    if (url.pathname !== "/signed-in" || url.searchParams.get("state") !== state) {
      res.writeHead(404, { "Content-Type": "text/plain" }).end("Nothing here.\n");
      return;
    }
    const code = url.searchParams.get("code");
    const words = code === null ? "Nothing was connected. You can close this page." : "Signed in. Nothing has been sent yet: go back to where you started this, and say whether this is your account. You can close this page.";
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "Content-Security-Policy": "default-src 'none'", Connection: "close" });
    res.end(`<!doctype html><title>Counterparts</title><p>${words}</p>\n`, () => settle(code === null ? { code: null, why: "denied" } : { code }));
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, LOOPBACK, resolve);
  });
  const at = (server.address() as AddressInfo).port;
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    port: at,
    leadTo: (url) => {
      to = url;
      return `http://${LOOPBACK}:${String(at)}${short}`;
    },
    answer: (ms) => {
      timer = setTimeout(() => settle({ code: null, why: "timed-out" }), ms);
      return came;
    },
    close: () => {
      clearTimeout(timer);
      server.close();
      server.closeAllConnections();
    },
  };
}
