/**
 * OAUTH 2.1 FOR THE CONNECTOR (OL2 step 4; design §4.3–§4.6).
 *
 * oidc-provider 9.13.0 (pinned exactly; DESIGN Q1) is the protocol core: DCR,
 * CIMD (an experiment in this version, `ack: "draft-02"`), PKCE S256 only,
 * resource indicators with an audience, opaque tokens, refresh rotation,
 * revocation, `iss` on the authorization response. Around it, ours:
 *
 *   - **the metadata** claude.ai discovers: Protected Resource Metadata at the
 *     path-inserted and root well-knowns, and the authorization-server document
 *     at both the RFC 8414 and the OIDC well-known;
 *   - **the Allow page** (the library's "interaction"): signed in with OUR
 *     account (`pages.ts`), CSRF-bound, framed by nobody, naming the app by
 *     where it really lives;
 *   - **`authenticate`**: an access token → the person and their one store,
 *     checking expiry, audience, scope, that the grant still exists (so a
 *     disconnect is immediate), and that the person is live;
 *   - **connections**: list and disconnect for the account page;
 *   - **storage** in `oauth-adapter.ts`, every bearer value hashed.
 *
 * Every URL is built from `publicOrigin`, never from a request's Host.
 */
import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import * as querystring from "node:querystring";

import Provider, { errors } from "oidc-provider";
import type { Configuration, KoaContextWithOIDC } from "oidc-provider";

import { SYNC_RESOURCE_PATH, SYNC_SCOPE } from "../../src/core/sync/wire.js";
import type { Accounts } from "./accounts.js";
import { cimdFetch } from "./egress.js";
import type { CimdFetch } from "./egress.js";
import { QUOTA_CONTACT } from "./limits.js";
import { DIRECTORY_SETUP_URL, DIRECTORY_WORDS, cameThroughSite, pluginStepUrl } from "./directory-arrival.js";
import { foxHtml } from "./fox.js";
import { OidcStore } from "./oauth-adapter.js";
import { CLAUDE_INSTRUCTIONS_ARRIVAL_STEP, CLAUDE_PERMISSIONS_STEP, CLAUDE_STEP_TITLES, setupFinished } from "./pages.js";
import type { ConnectionView, Pages } from "./pages.js";
import { OAUTH_EVENTS, OAUTH_KINDS } from "./errors.js";
import { DECLINED_DESCRIPTION, ONLY_SCOPE_DESCRIPTION, RefusalLines, STUCK_DESCRIPTION, reasonOf } from "./oauth-refusals.js";
import type { ClientType, Reason, Step } from "./oauth-refusals.js";
import type { LinkCounts } from "./link-counts.js";
import { saidAt, resourceMetadataUrl, resourceUrl } from "./server.js";
import type { Authenticate, Caller, Route } from "./server.js";
import { COPY_SCRIPT, FORM_REFUSED_WORDS, NOT_IN_A_NAME, RateLimit, clientIp, computerLabel, escapeHtml, page, pageCsp, pageHtml, parseCookies, readForm, redirect, sameOrigin } from "./web.js";

export const SCOPE = "memory";
/**
 * SIGNING A COMPUTER IN TO SYNC (`OAuthOptions.sync`, off by default): `scope=sync` for the resource `<origin>/sync`,
 * a scope and an audience of their own. The sync door can read a person's whole log and empty it, so an AI's token
 * (`memory`, for `/mcp`) is no good there, and a computer's is no good at `/mcp`. Two things keep an AI from being
 * given one: only an app that returns to this computer may have it (`isLoopbackOnly`), and no discovery document
 * names it, so an app that asks for everything on offer never asks. The Allow page says in its own words what it is.
 */
export { SYNC_SCOPE };
/** A computer that gave no name. */
export const SYNC_NO_NAME = "a computer";
export function syncResourceUrl(publicOrigin: string): string {
  return `${publicOrigin}${SYNC_RESOURCE_PATH}`;
}
export const ACCESS_TTL_S = 60 * 60;
export const REFRESH_TTL_S = 30 * 24 * 60 * 60;
/** No absolute cap in the beta (Q11): a grant outlives any refresh token by far. */
export const GRANT_TTL_S = 5 * 365 * 24 * 60 * 60;
export const CODE_TTL_S = 120;
/**
 * DIR1: the page after Allow's button goes through once: the first click is let through and marks it
 * `aria-disabled`; any later click does nothing (a second resume would find the sign-in finished).
 */
export const ARRIVAL_ONCE_SCRIPT = `(function(){var a=document.querySelector("a.cp-arrival-done");if(!a)return;a.addEventListener("click",function(e){if(a.getAttribute("aria-disabled")==="true"){e.preventDefault();return}a.setAttribute("aria-disabled","true")})})()`;

/** DIR1: the page after Allow (`arrivalPage`). The steps themselves are the account page's (`pages.ts`). */
export const ARRIVAL_WORDS = {
  heading: "Two quick things so it works well",
  lead: "Copy the message now if you can; you do both in Claude once you're back there.",
  later: "Both stay on your account page too, until Claude first keeps something.",
  /** Over the button, which stays in view (12-28, ROADMAP): leaving without it is not connected, and it never waits for the steps. */
  oneLeft: "One click left: this connects Claude.",
  button: "Connect and go back to Claude",
  /** On the Allow page, when the page after it will show the steps, in place of DIR3's pointer or BACK1's line. */
  next: "After you click Allow, we'll show the two quick things left, then send you back to Claude.",
} as const;

export const INTERACTION_TTL_S = 60 * 60;

/**
 * Scopes Allow may record as DECLINED (CG2 follow-up, 2026-12-01): every scope the library could
 * count as an OIDC scope in a request (its scope set is `scopes` plus the scope names in `claims`,
 * defaults included), so a declined one still meets consent. A superset of what it counts today
 * (`memory openid`, the AS document's `scopes_supported`, pinned in cg1-chatgpt.test.ts): the
 * standard OIDC scopes, so an upgrade that brings back a default one doesn't loop again. Anything
 * else a client names (`admin`, a URL) is not stored in the grant; the library ignores it anyway.
 */
export const DECLINABLE: ReadonlySet<string> = new Set(["openid", "offline_access", "profile", "email", "address", "phone"]);

export interface OAuthOptions {
  readonly publicOrigin: string;
  readonly accounts: Accounts;
  readonly pages: Pages;
  /** `HOSTED_DATA_ROOT/control/oauth.sqlite`. */
  readonly storePath: string;
  /** How many proxy hops in front to trust (TRUST_PROXY; web.ts#clientIp). At 1 or more, X-Forwarded-Proto is trusted for cookies and URLs too. */
  readonly trustProxy?: number;
  /** Keys for oidc-provider's own signed cookies; random per process when absent (a restart drops in-flight sign-ins only). */
  readonly cookieKeys?: readonly string[];
  /** How CIMD documents are fetched (tests point it at a fixture). The library adds its own SSRF guard on Node. */
  readonly fetch?: CimdFetch;
  /**
   * ERR1: told each error the OAuth library raised (`errors.ts#OAUTH_EVENTS`, and `server_error`), with the
   * error. The listener reads its class and `error` code only (`errors.ts`), never its description. A throw is swallowed.
   */
  readonly onError?: (event: string, err: unknown) => void;
  /**
   * Told when a connection ends at the token doors, or a refresh or a connect is refused (`ConnectionEvent`), with
   * `client=<word>` and a refusal's OAuth error word: never a token, a hash of one, or any id. A throw is swallowed.
   */
  readonly onConnection?: (event: ConnectionEvent, detail: string) => void;
  /** DIR3: is the claude.ai plugin's download offered to this person (`AppOptions.hooksPluginDownload`)? Absent: no. */
  readonly pluginOffered?: (personId: string) => boolean;
  /**
   * DIR1 (12-20): the page after Allow (`arrivalPage`) for someone arriving from Claude's directory: `true` for
   * everyone, or a list of email globs (`arrivalOn`). Off unless set (`AppOptions.arrivalPage`; `HOSTED_ARRIVAL_PAGE`
   * is `all` or the globs, `main.ts#arrivalPageEnv`): ROADMAP walks it inside claude.ai's real connect first. Off, the
   * Allow page, the hand-back and the nudge are as before it.
   */
  readonly arrivalPage?: true | readonly string[];
  /** Sync's sign-in (`SYNC_SCOPE`). Off: its resource is refused as any unknown one is. */
  readonly sync?: boolean;
  /** A computer signed itself out of sync (`/oauth/revoke`, by its own token): whose. Awaited; a throw is swallowed. */
  readonly onSyncSignOut?: (personId: string) => Promise<void>;
  /** Totals: how often that page is shown, and how often the connect then finishes (`link-counts.ts`). */
  readonly arrivalCounts?: Pick<LinkCounts, "arrivalShown" | "arrivalFinished">;
}

/**
 * DIR1: whether the page after Allow is on for this email: `true` for everyone, or a list of address globs (`*` any
 * run of characters, whole address, any case; the same style as `HOSTED_FUNNEL_OURS`), so a walk account can try it
 * alone. Absent or an empty list: nobody.
 */
export function arrivalOn(setting: true | readonly string[] | undefined, email: string | null): boolean {
  if (setting === true) return true;
  if (setting === undefined || email === null) return false;
  const address = email.toLowerCase();
  return setting.some((glob) => new RegExp(`^${glob.trim().toLowerCase().split("*").map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`).test(address));
}

/**
 * `oauth.refresh.reused`: a refresh token used a second time ended its connection (and that refresh is refused too, its
 * own line); `oauth.revoked`: an app cancelled its own token at /oauth/revoke; `oauth.refresh.refused`: the token door
 * refused a refresh, said at `saidAt`'s counts (`n=`). `oauth.refused`: any other refusal of a connect, from registering
 * to trading the code: its step, the app's type and a reason, each from a fixed list (`oauth-refusals.ts`).
 * `oauth.recovered`: a connect whose link was opened elsewhere (`link-elsewhere`) was signed in by the code and finished; the same words.
 */
export type ConnectionEvent = "oauth.refresh.reused" | "oauth.revoked" | "oauth.refresh.refused" | "oauth.refused" | "oauth.recovered";

export interface OAuth {
  readonly provider: Provider;
  readonly store: OidcStore;
  /** Metadata, the Allow page, and the library's endpoints. */
  readonly route: Route;
  readonly authenticate: Authenticate;
  /** The sync door's: a computer's token, never an AI's. Null for every token while `sync` is off. */
  readonly authenticateSync: Authenticate;
  readonly connections: {
    /** The person's AIs. A computer signed in to sync isn't one, so nothing that asks "is an AI connected?" counts it. */
    list(personId: string): Promise<ConnectionView[]>;
    /** Does any of their AIs still hold a token? */
    working(personId: string): boolean;
    /** The sign-ins of their computers that sync (`SYNC_SCOPE`), for the account page's rows. */
    computers(personId: string): Promise<ConnectionView[]>;
    disconnect(personId: string, id: string): Promise<void>;
  };
  /** Every connection of one person (account delete, suspension). */
  revokeAll(personId: string): void;
  /** A computer's name is in its person's own memory now, so it goes from the sign-in's record. */
  nameKept(connection: string): void;
  /**
   * ACC2: the app a pending sign-in is for, as its Allow page names it (`allowName`), for the sign-in form's
   * "Sign in as someone else to connect …" line; null when there is no such sign-in, or it has expired. Fetches nothing.
   */
  pendingLabel(uid: string): Promise<string | null>;
  /** DIR3: is a pending sign-in a claude.ai connect (`connectionKind` "claude", not Claude Code)? False when none, or expired. */
  pendingClaudeAi(uid: string): Promise<boolean>;
  /** The sign-in form or link of a pending connect was refused, or finished in another browser (`pages.ts`): its log line. Never throws. */
  signInRefused(uid: string, reason: Reason): void;
  /** A pending connect's sign-in was finished by the email's code (`pages.ts`), for `oauth.recovered`. Never throws. */
  signedInByCode(uid: string): void;
  close(): void;
}

/** Both spellings of the resource people paste: `/mcp` and `/mcp/`. Nothing else. */
export function isOurResource(value: unknown, publicOrigin: string): boolean {
  const ours = resourceUrl(publicOrigin);
  return value === ours || value === `${ours}/`;
}

/** The hosts RFC 8252 calls loopback, as `URL#hostname` spells them. */
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** A client known by the address of its own document, which the library fetches. Ours registers, so sync takes none of these. */
const byAddress = (clientId: string): boolean => /^https:\/\//i.test(clientId);

/** What a computer knows an account by: never changes, and isn't the id we use. */
export const syncAccountId = (personId: string): string => `acc_${createHash("sha256").update(`counterparts sync account\n${personId}`).digest("hex").slice(0, 32)}`;

/** A redirect URI we let a client register: https, http on loopback only (RFC 8252 §7.3), or a native app's own scheme. */
export function redirectUriAcceptable(uri: unknown): boolean {
  if (typeof uri !== "string") return false;
  try {
    const u = new URL(uri);
    if (u.protocol === "http:") return LOOPBACK_HOSTS.has(u.hostname);
    return true; // https, or a private-use scheme the library itself vets (no javascript:, data:, …)
  } catch {
    return false;
  }
}

/** Redirect URIs that are all plain http on a loopback address (and at least one): an app on this computer. */
export function isLoopbackOnly(uris: unknown): boolean {
  if (!Array.isArray(uris) || uris.length === 0) return false;
  return uris.every((uri) => {
    if (typeof uri !== "string") return false;
    try {
      const u = new URL(uri);
      return u.protocol === "http:" && LOOPBACK_HOSTS.has(u.hostname);
    } catch {
      return false;
    }
  });
}

/** Where an app sends the person back, as they would recognise it. */
export function returnsTo(uri: string): string {
  try {
    const u = new URL(uri);
    if (u.protocol === "https:") return u.host;
    // Only a loopback address is "this computer"; any other http host is named (review of #646).
    if (u.protocol === "http:") return LOOPBACK_HOSTS.has(u.hostname) ? "an app on this computer" : u.host;
    return `an app (${u.protocol.replace(/:$/, "")})`;
  } catch {
    return "an app";
  }
}

/**
 * Who is asking, by where they really are: a CIMD client by its URL's host; a
 * registered one by where it returns to — FIRST, with the name it gave itself
 * after, quoted, as its claim. A name leading the label could carry its own
 * fake "(claude.ai)" (review of #646).
 */
export function clientLabel(clientId: string, redirectUris: readonly string[], clientName?: string): string {
  if (/^https:\/\//i.test(clientId)) {
    try {
      return new URL(clientId).host;
    } catch {
      /* fall through */
    }
  }
  const hosts = [...new Set(redirectUris.map(returnsTo))];
  return withClaim(hosts.join(", ") || "an app", clientName);
}

/** Where an app is, then the name it gave itself as a quoted claim (controls and direction marks taken out), if any. */
function withClaim(where: string, clientName?: string): string {
  const name = clientName?.replace(NOT_IN_A_NAME, "").trim().slice(0, 60);
  return name !== undefined && name.length > 0 ? `${where} (calls itself “${name}”)` : where;
}

/**
 * The clients we know by their exact CIMD document URL (OB1, 2026-12-01): the
 * account page names them as people know them. Only an exact https client id
 * matches, so the name is as sure as the host `clientLabel` shows; a name a
 * client gives itself never reaches this list. claude.ai and Claude Code share
 * the host claude.ai, so by host alone their connections looked the same.
 */
export const KNOWN_CLIENTS: Readonly<Record<string, string>> = {
  "https://claude.ai/oauth/mcp-oauth-client-metadata": "claude.ai",
  "https://claude.ai/oauth/claude-code-client-metadata": "Claude Code",
  "https://chatgpt.com/oauth/client.json": "ChatGPT",
};

/**
 * Gemini's web app (WARM2, 2026-12-03): it registers by DCR, so there is no CIMD URL to key it on. It is Gemini when
 * EVERY place it returns to is Google's OAuth relay (GM1) at a Gemini path: one of the three relay hosts exactly, over
 * https on the default port, with no user or password, under `/r/user_bound_custom-mcp-` (seen in GM1's sign-in and
 * Phone's HANDOFF) or `/a/user_bound_custom-mcp-`. Not any *.googleusercontent.com: a Compute Engine VM's
 * address is `<ip>.bc.googleusercontent.com` (review of #916). The hosts are counterparts-phone's `GOOGLE_RELAY_HOSTS`
 * (its `lib/oauth.ts`), matched here, not imported; Phone's rule also takes any `/r/` or `/a/` path, for refreshes.
 * EXP1 (2026-12-06, closing ACC2's low finding, then narrowed in its review): by where it returns ONLY, never by the
 * name it gave itself, which anyone can type (until then it also had to call itself "Google"); and only at the
 * Gemini paths, so another app on Google's relay (`/r/someone-elses-project`) reads as `clientLabel` does. Real Gemini
 * clients register six URIs, `/r/` and `/a/` on all three hosts (the coordinator's 12-02 notes; Phone's prod check: 60
 * relay URIs, all `/r/` or `/a/`). The `/a/user_bound_custom-mcp-` prefix is ASSUMED from the shape of Phone's
 * `scripts/test-gemini-refresh.ts` (its ids made up): confirm it against a prod DCR row when someone has railway access.
 */
export const GEMINI_RELAY_HOSTS: readonly string[] = ["oauth-redirect.googleusercontent.com", "oauth-redirect-sandbox.googleusercontent.com", "oauth-redirect-test.googleusercontent.com"];
export const GEMINI_RELAY_PATHS: readonly string[] = ["/r/user_bound_custom-mcp-", "/a/user_bound_custom-mcp-"];
export function isGeminiRelay(clientId: string, redirectUris: readonly string[]): boolean {
  if (/^https:\/\//i.test(clientId) || redirectUris.length === 0) return false;
  return redirectUris.every((u) => {
    try {
      const url = new URL(u);
      // `host`, not `hostname`: a port fails.
      return url.protocol === "https:" && url.username === "" && url.password === "" && GEMINI_RELAY_HOSTS.includes(url.host) && GEMINI_RELAY_PATHS.some((p) => url.pathname.startsWith(p));
    } catch {
      return false;
    }
  });
}

/** Claude Code's own CIMD client id: `connectionKind` calls it "claude", but it has no steps page to come back to. */
const CLAUDE_CODE_CLIENT_ID = "https://claude.ai/oauth/claude-code-client-metadata";

/** Which AI a client is, when we know it for sure: by exact CIMD URL, or Gemini's relay (`isGeminiRelay`). */
export function connectionKind(clientId: string, redirectUris: readonly string[]): "claude" | "chatgpt" | "gemini" | undefined {
  if (clientId === "https://chatgpt.com/oauth/client.json") return "chatgpt";
  if (Object.hasOwn(KNOWN_CLIENTS, clientId)) return "claude";
  return isGeminiRelay(clientId, redirectUris) ? "gemini" : undefined;
}

/** A connection's name on the account page: a known client by its product name, else `clientLabel`. The Allow page has `allowName`. */
export function connectionName(clientId: string, redirectUris: readonly string[], clientName?: string): string {
  if (Object.hasOwn(KNOWN_CLIENTS, clientId)) return KNOWN_CLIENTS[clientId]!;
  if (isGeminiRelay(clientId, redirectUris)) return "Gemini";
  return clientLabel(clientId, redirectUris, clientName);
}

/** The hosts of the apps in `KNOWN_CLIENTS`: one that registered instead returns to its own. */
const KNOWN_HOSTS: ReadonlySet<string> = new Set(Object.keys(KNOWN_CLIENTS).map((id) => new URL(id).host));

/** An app as a log line says it: a known one's name, else `other`. Where any other app returns to can be a person's own address. */
export function appWord(clientId: string, redirectUris: readonly string[]): string {
  if (connectionKind(clientId, redirectUris) !== undefined) return connectionName(clientId, redirectUris).replace(/ /g, "-");
  const hosts = new Set(/^https:\/\//i.test(clientId) ? [] : redirectUris.map(returnsTo));
  const [host] = hosts;
  return hosts.size === 1 && host !== undefined && KNOWN_HOSTS.has(host) ? host : "other";
}

/**
 * HOW A SIGN-IN'S CLIENT WAS RECOGNISED, for the log line a connection leaves (`server.ts`, `mcp.client`): `chatgpt` or
 * `claude` by its exact address; `registered`, an app that registered itself (Gemini does); else `other`, with the
 * host of the address it signs in by: letters, digits, `.`, `-` and a port, its last 40 (the end is who owns it).
 * An address that is a bare IP is said as `ip`.
 */
export function signInWord(clientId: string): string {
  const kind = connectionKind(clientId, []);
  if (kind !== undefined) return kind;
  if (!/^https:\/\//i.test(clientId)) return "registered";
  try {
    const { host, hostname } = new URL(clientId);
    const ip = hostname.startsWith("[") || /^[\d.]+$/.test(hostname);
    return `other host=${ip ? "ip" : host.replace(/[^\w.:-]/g, "").slice(-40)}`;
  } catch {
    return "other host=unknown";
  }
}

/** The apps known by a host of theirs, for `clientType`. */
const TYPE_HOSTS: Readonly<Record<string, ClientType>> = { "claude.ai": "claude", "claude.com": "claude", "chatgpt.com": "chatgpt", "cursor.com": "cursor", "www.cursor.com": "cursor", "vscode.dev": "vscode", "insiders.vscode.dev": "vscode" };

/**
 * An app's type for a refusal's line (`oauth-refusals.ts`): by its document's host, or by where it returns, loopback
 * left aside when it also returns elsewhere (Cursor and VS Code register both). Never by the name it gives itself.
 */
export function clientType(clientId: string, redirectUris: readonly string[]): ClientType {
  if (clientId === CLAUDE_CODE_CLIENT_ID) return "claude-code";
  const typeOf = (uri: string): ClientType => {
    try {
      const u = new URL(uri);
      if (u.protocol === "cursor:") return "cursor";
      return u.protocol === "https:" && Object.hasOwn(TYPE_HOSTS, u.host) ? TYPE_HOSTS[u.host]! : "other";
    } catch {
      return "other";
    }
  };
  if (/^https:\/\//i.test(clientId)) return typeOf(clientId);
  if (isGeminiRelay(clientId, redirectUris)) return "gemini";
  if (isLoopbackOnly(redirectUris)) return "local";
  const types = new Set(redirectUris.filter((u) => !isLoopbackOnly([u])).map(typeOf));
  const [type] = types;
  return types.size === 1 && type !== undefined ? type : "other";
}

/** The Allow page's name for Gemini, by Google's relay (EXP1). */
export const GEMINI_ALLOW_NAME = "Gemini (Google)";

/**
 * WHO IS ASKING, on the Allow page and the "Not you?" sign-in form (EXP1, 2026-12-06; Mike's screenshot 12-05 showed
 * Google's raw relay host). Gemini by Google's relay (`isGeminiRelay`): "Gemini (Google)". Anyone else exactly as
 * `clientLabel` says it: the whole host it returns to (a CIMD client: its document's host), each said once, its
 * self-given name after as a quoted claim. Never shortened to a registrable domain: on a shared platform
 * (`evil.myshopify.com`, `x.app.github.dev`) that would name the platform, not the tenant (EXP1 review). No document
 * is fetched.
 */
export function allowName(clientId: string, redirectUris: readonly string[], clientName?: string): string {
  return isGeminiRelay(clientId, redirectUris) ? GEMINI_ALLOW_NAME : clientLabel(clientId, redirectUris, clientName);
}

/**
 * Client metadata that would make this server fetch a URL the client chose, or
 * that a public client has no use for: refused at registration and in CIMD
 * documents alike, except `jwks_uri` and `jwks`, which a CIMD document may
 * carry and has dropped unread (`CIMD_IGNORED_METADATA`, CG1).
 * `sector_identifier_uri` is fetched AT REGISTRATION, on any port, with no body
 * limit (review of #646).
 */
const REFUSED_CLIENT_METADATA = ["sector_identifier_uri", "jwks_uri", "jwks", "backchannel_logout_uri", "request_uris"] as const;

/**
 * Key material a CIMD document may carry, dropped unread (CG1, 2026-12-01).
 * ChatGPT's document (https://chatgpt.com/oauth/client.json) names a
 * `jwks_uri` and `private_key_jwt`, and says it also does `none`. This server
 * authenticates no client by key (`clientAuthMethods: ["none"]`), so a
 * document is taken as a public client: these fields are deleted before the
 * library builds the client, so no key set is ever fetched or read, and its
 * token endpoint method is set to `none`. PKCE stays what binds the code.
 * A REGISTRATION carrying them is still refused (its client_id is ours, never https).
 */
const CIMD_IGNORED_METADATA = ["jwks_uri", "jwks", "token_endpoint_auth_signing_alg"] as const;

/**
 * Is this client metadata a loaded CIMD document? Its `client_id` is the https
 * URL it was fetched from (the library checks they match). A registered
 * client's id is the library's `idFactory`, never a URL, and a registrant's own
 * `client_id` is overwritten by it.
 */
export function isCimdMetadata(metadata: Record<string, unknown>): boolean {
  return typeof metadata["client_id"] === "string" && /^https:\/\//i.test(metadata["client_id"]);
}

/** A CIMD document taken as a public client (see `CIMD_IGNORED_METADATA`), in place. */
export function asPublicClient(metadata: Record<string, unknown>): void {
  for (const key of CIMD_IGNORED_METADATA) delete metadata[key];
  metadata["token_endpoint_auth_method"] = "none";
}

export function protectedResourceMetadata(publicOrigin: string): Record<string, unknown> {
  return {
    resource: resourceUrl(publicOrigin),
    authorization_servers: [publicOrigin],
    scopes_supported: [SCOPE],
    bearer_methods_supported: ["header"],
    resource_name: "Counterparts",
    resource_documentation: "https://counterparts.ai",
  };
}

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, content-type, mcp-protocol-version",
  "Access-Control-Max-Age": "86400",
};

function json(res: ServerResponse, status: number, body: unknown, extra: Record<string, string> = {}): void {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "public, max-age=300", "X-Content-Type-Options": "nosniff", ...CORS, ...extra });
  res.end(JSON.stringify(body));
}

export function createOAuth(opts: OAuthOptions): OAuth {
  const origin = opts.publicOrigin.replace(/\/+$/, "");
  const secure = origin.startsWith("https://");
  const store = new OidcStore(opts.storePath);
  const RESOURCE = resourceUrl(origin);
  const SYNC_RESOURCE = opts.sync === true ? syncResourceUrl(origin) : null;
  const { accounts, pages } = opts;
  /** A computer's sign-in to sync, whether or not sync is switched on now. */
  const forSync = (g: { readonly resources: readonly string[] }): boolean => g.resources.includes(syncResourceUrl(origin));

  // Signing keys: no ID tokens are issued (`openid` is never granted: a client
  // that asks for it, as ChatGPT does, has it recorded as declined at Allow, CG2)
  // and access tokens are opaque, but the library wants a key set. A fresh EC key per process,
  // generated at start; nothing persisted is signed with it.
  const jwk = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ format: "jwk" });

  const configuration = {
    clients: [],
    jwks: { keys: [{ ...jwk, use: "sig", alg: "ES256", kid: randomBytes(8).toString("hex") }] },
    adapter: (name: string) => store.adapterFor(name),
    findAccount: async (_ctx: KoaContextWithOIDC, id: string) => (accounts.isLive(id) ? { accountId: id, claims: async () => ({ sub: id }) } : undefined),
    scopes: [SCOPE],
    claims: {},
    clientAuthMethods: ["none"],
    clientDefaults: { token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], id_token_signed_response_alg: "ES256" },
    enabledJWA: { idTokenSigningAlgValues: ["ES256"] },
    responseTypes: ["code"],
    pkce: { required: () => true },
    extraClientMetadata: {
      properties: [...REFUSED_CLIENT_METADATA, "redirect_uris"],
      validator: (_ctx: unknown, key: string, value: unknown, metadata: Record<string, unknown>) => {
        // A CIMD document is a public client, whatever keys it names (CG1): stripped on the
        // first key the library asks about, before any refusal below is checked, and `value`
        // read again after it. The library builds the client from this same object after these
        // calls; unsupported grant types (ChatGPT's jwt-bearer) it filters out of a CIMD
        // document itself (`client_schema.js` #enum, CIMD only).
        if (isCimdMetadata(metadata)) {
          asPublicClient(metadata);
          value = metadata[key];
        }
        if ((REFUSED_CLIENT_METADATA as readonly string[]).includes(key)) {
          if (value !== undefined) throw new errors.InvalidClientMetadata(`${key} is not accepted by this server`);
          return;
        }
        if (key === "redirect_uris" && Array.isArray(value) && !value.every(redirectUriAcceptable)) {
          throw new errors.InvalidRedirectUri("redirect_uris must be https, or http on a loopback address");
        }
        // AN APP THAT RETURNS ONLY TO THIS COMPUTER IS A NATIVE APP (DIR1, 2026-11-10; RFC 8252 §7.3,
        // and Anthropic's connector auth doc: "accept a loopback redirect on any port"). Claude Code's
        // CIMD document lists `http://localhost/callback` and `http://127.0.0.1/callback` and no
        // `application_type`, so the library read it as `web` and matched the port exactly: its real
        // `localhost:<port>` return was `invalid_redirect_uri`. Native, the library ignores the
        // loopback port (and the host still has to match), and asks for the Allow page every time.
        // The library lets the validator set metadata; it reads it after this, in the same pass.
        if (key === "redirect_uris" && isLoopbackOnly(value)) metadata["application_type"] = "native";
      },
    },
    // Belt and braces behind the refusal above: nothing the library fetches is unbounded.
    fetchResponseBodyLimits: { "client_id metadata document": 5 * 1024, jwks_uri: 16 * 1024, sector_identifier_uri: 5 * 1024 },
    // A grant is reused WITHOUT the Allow page only while OUR web session is the
    // same person's. The library keeps its own session (24 h) that a sign-out of
    // ours doesn't end, so without this a signed-out shared browser still minted
    // codes for the last person to press Allow (review of #646).
    loadExistingGrant: async (ctx: KoaContextWithOIDC) => {
      const fresh = ctx.oidc.result?.["consent"] as { grantId?: string } | undefined;
      if (fresh?.grantId !== undefined) return ctx.oidc.provider.Grant.find(fresh.grantId);
      const client = ctx.oidc.client;
      if (client === undefined) return undefined;
      const grantId = ctx.oidc.session?.grantIdFor(client.clientId);
      if (grantId === undefined) return undefined;
      if (pages.personOf(ctx.req) !== ctx.oidc.session?.accountId) return undefined;
      return ctx.oidc.provider.Grant.find(grantId);
    },
    // A connection is not bound to the library's own 24 h login session (2026-12-01, review of
    // #898). Its default binds every code and token to that Session unless `offline_access` was
    // granted, which never is here; then `/mcp` was 401 and a refresh `invalid_grant` once the
    // Session expired or was deleted, and a second sign-in of the same app in that browser
    // (`grantIdFor` re-pointed) killed the first connection. A connection ends by disconnect,
    // revoke, a replayed refresh token, account delete or suspension (`revokeAll`), or its own TTLs.
    expiresWithSession: async () => false,
    rotateRefreshToken: true,
    issueRefreshToken: async (_ctx: unknown, client: { grantTypeAllowed(t: string): boolean }) => client.grantTypeAllowed("refresh_token"),
    routes: {
      authorization: "/oauth/authorize",
      token: "/oauth/token",
      registration: "/oauth/register",
      revocation: "/oauth/revoke",
      jwks: "/oauth/jwks",
      userinfo: "/oauth/userinfo",
      end_session: "/oauth/session/end",
      introspection: "/oauth/introspect",
      pushed_authorization_request: "/oauth/par",
      device_authorization: "/oauth/device",
      backchannel_authentication: "/oauth/backchannel",
      code_verification: "/oauth/device/verify",
      challenge: "/oauth/challenge",
    },
    ttl: {
      AccessToken: ACCESS_TTL_S,
      AuthorizationCode: CODE_TTL_S,
      RefreshToken: REFRESH_TTL_S,
      Grant: GRANT_TTL_S,
      Interaction: INTERACTION_TTL_S,
      Session: 24 * 60 * 60,
    },
    cookies: {
      keys: opts.cookieKeys !== undefined && opts.cookieKeys.length > 0 ? [...opts.cookieKeys] : [randomBytes(32).toString("base64url")],
      long: { secure, sameSite: "lax", httpOnly: true },
      short: { secure, sameSite: "lax", httpOnly: true },
    },
    interactions: { url: (_ctx: unknown, interaction: { uid: string }) => `/oauth/allow/${interaction.uid}` },
    features: {
      devInteractions: { enabled: false },
      userinfo: { enabled: false },
      introspection: { enabled: false },
      registration: { enabled: true, initialAccessToken: false },
      revocation: { enabled: true },
      // Off (G1 L2, L3): `authenticate` never checks a DPoP binding, so advertising it would be a
      // false promise; and no ID tokens are issued, so nothing needs RP-initiated logout (whose
      // page is the library's own, without our CSP). On by default in oidc-provider 9.
      dPoP: { enabled: false },
      rpInitiatedLogout: { enabled: false },
      clientIdMetadataDocument: {
        enabled: true,
        ack: "draft-02",
        // https on the default port only; the library itself refuses non-https,
        // fragments, credentials and dot-segments, and (on Node) special-use IPs.
        allowFetch: async (_ctx: unknown, clientId: string) => {
          try {
            const u = new URL(clientId);
            return u.protocol === "https:" && u.port === "";
          } catch {
            return false;
          }
        },
        allowClient: async () => true,
        cacheDuration: { min: 30, max: 24 * 60 * 60 },
      },
      resourceIndicators: {
        enabled: true,
        defaultResource: () => RESOURCE,
        useGrantedResource: () => true,
        getResourceServerInfo: (_ctx: unknown, resource: string) => {
          if (resource === SYNC_RESOURCE) return { scope: SYNC_SCOPE, audience: resource, accessTokenFormat: "opaque", accessTokenTTL: ACCESS_TTL_S };
          if (!isOurResource(resource, origin)) throw new errors.InvalidTarget("resource must be this server's /mcp");
          return { scope: SCOPE, audience: resource, accessTokenFormat: "opaque", accessTokenTTL: ACCESS_TTL_S };
        },
      },
    },
    fetch: opts.fetch ?? cimdFetch,
    renderError: async (ctx: KoaContextWithOIDC, out: { error: string; error_description?: string }, err?: unknown) => {
      // WARM1: the pages' own frame, look and CSP (web.ts), with a nonce of its own.
      const nonce = randomBytes(16).toString("base64");
      // No form on this page: it posts nowhere (review nit, 12-02).
      ctx.set("Content-Security-Policy", pageCsp(nonce).replace("form-action 'self'", "form-action 'none'"));
      ctx.set("X-Frame-Options", "DENY");
      ctx.set("X-Content-Type-Options", "nosniff");
      ctx.type = "html";
      ctx.body = pageHtml({ title: "Sign-in problem", nonce, body: oauthErrorBody(nonce, out, (err as { name?: unknown } | undefined)?.name === "SessionNotFound" ? SIGN_IN_OVER : undefined) });
    },
  } as unknown as Configuration;

  const provider = new Provider(origin, configuration);
  // ERR1: the library's errors, counted by kind (`errors.ts`). Emitted inside its error handler: never throw there.
  if (opts.onError !== undefined) {
    const told = opts.onError;
    for (const event of [...Object.keys(OAUTH_EVENTS), "server_error"]) {
      (provider.on as (name: string, listener: (ctx: unknown, err: unknown) => void) => unknown).call(provider, event, (_ctx: unknown, err: unknown) => {
        try {
          told(event, err);
        } catch {
          /* a count, not a gate */
        }
      });
    }
  }
  // DIR1: a code exchanged is a connect finished, so EM1's nudge is settled here too: the page after Allow
  // (`arrivalPage`) leaves it open until its button, and a person who closes that page still gets the nudge.
  // Idempotent (`skipNudge` touches only a nudge not yet settled). Emitted inside the library: never throw.
  (provider.on as (name: string, listener: (ctx: unknown) => void) => unknown).call(provider, "grant.success", (ctx: unknown) => {
    try {
      const oidc = (ctx as { oidc?: { params?: { grant_type?: unknown }; entities?: { AuthorizationCode?: { accountId?: unknown; grantId?: unknown; resource?: unknown } } } }).oidc;
      // A computer signed in to sync is not an AI connected.
      if (SYNC_RESOURCE !== null && oidc?.entities?.AuthorizationCode?.resource === SYNC_RESOURCE) return;
      const accountId = oidc?.params?.grant_type === "authorization_code" ? oidc.entities?.AuthorizationCode?.accountId : undefined;
      if (typeof accountId === "string") accounts.skipNudge(accountId);
      const grantId = typeof accountId === "string" ? oidc?.entities?.AuthorizationCode?.grantId : undefined;
      if (typeof grantId === "string") opts.arrivalCounts?.arrivalFinished(grantId);
    } catch {
      /* a note, not a gate */
    }
  });
  // WHOSE ACCOUNT A COMPUTER HAS JOINED, told to that computer alone, in the answer that gives it its first token: it shows
  // the address and asks its person before anything is sent. `account_id` is the same for that account for good.
  if (opts.sync === true) {
    interface Given { readonly oidc?: { readonly route?: string; readonly params?: { readonly grant_type?: unknown }; readonly entities?: { readonly AuthorizationCode?: { readonly accountId?: string; readonly scope?: string } } }; readonly status?: number; body?: unknown }
    (provider.use as unknown as (mw: (ctx: Given, next: () => Promise<void>) => Promise<void>) => void).call(provider, async (ctx, next) => {
      await next();
      if (ctx.oidc?.route !== "token" || ctx.status !== 200 || ctx.oidc.params?.grant_type !== "authorization_code") return;
      const code = ctx.oidc.entities?.AuthorizationCode;
      if (code?.accountId === undefined || code.scope !== SYNC_SCOPE || ctx.body === null || typeof ctx.body !== "object") return;
      const email = accounts.person(code.accountId)?.email ?? null;
      if (email !== null) ctx.body = { ...ctx.body, account: email, account_id: syncAccountId(code.accountId) };
    });
  }
  if (opts.onSyncSignOut !== undefined) {
    const signedOut = opts.onSyncSignOut;
    interface Ended { readonly oidc?: { readonly route?: string; readonly client?: { readonly clientId: string }; readonly entities?: Record<string, { readonly clientId?: string; readonly accountId?: string; readonly scope?: string } | undefined> }; readonly status?: number }
    (provider.use as unknown as (mw: (ctx: Ended, next: () => Promise<void>) => Promise<void>) => void).call(provider, async (ctx, next) => {
      await next();
      // Another renewal of it is under way: nothing ended.
      if (ctx.status === 503) return;
      // Signed out, or a refresh refused: the library ends a sign-in whose refresh token is used a second time.
      if (!(ctx.oidc?.route === "revocation" && ctx.status === 200) && !(ctx.oidc?.route === "token" && ctx.status !== 200)) return;
      const token = ctx.oidc.entities?.["RefreshToken"] ?? ctx.oidc.entities?.["AccessToken"];
      // Only the app's own token, as below.
      if (token?.accountId === undefined || token.clientId !== ctx.oidc.client?.clientId || token.scope !== SYNC_SCOPE) return;
      await signedOut(token.accountId).catch(() => undefined);
    });
  }
  // Log only: when a connection ends here, or a refresh is refused (`onConnection`). Read inside the library: never throw.
  // The app's word is one of ours (`appWord`); an app the library doesn't know is `unknown`, never what its request said.
  // Refusals are thinned as the door's no-token 401s are (`saidAt`), known apps and unknown ones counted apart (`n=`).
  if (opts.onConnection !== undefined) {
    const told = opts.onConnection;
    type Seen = { oidc?: { route?: string; params?: { grant_type?: unknown }; client?: { clientId: string; redirectUris?: string[]; clientName?: string }; entities?: Record<string, { clientId?: string } | undefined> } };
    const refused = { known: 0, unknown: 0 };
    const say = (event: ConnectionEvent, ctx: Seen, error?: unknown): void => {
      const c = ctx.oidc?.client;
      const client = c === undefined ? "unknown" : appWord(c.clientId, c.redirectUris ?? []);
      if (event !== "oauth.refresh.refused") return told(event, `client=${client}`);
      const n = (refused[c === undefined ? "unknown" : "known"] += 1);
      if (!saidAt(n)) return;
      const word = typeof error === "string" && OAUTH_KINDS.has(error) ? error : "other";
      told(event, `n=${String(n)} client=${client} error=${word}`);
    };
    const quietly = (look: () => void): void => {
      try {
        look();
      } catch {
        /* a log, not a gate */
      }
    };
    const refreshing = (ctx: Seen): boolean => ctx.oidc?.route === "token" && ctx.oidc.params?.grant_type === "refresh_token";
    const on = (name: string, listener: (ctx: Seen, more: unknown) => void): void => {
      (provider.on as (name: string, listener: (ctx: Seen, more: unknown) => void) => unknown).call(provider, name, (ctx, more) => quietly(() => listener(ctx, more)));
    };
    // The library revokes a grant from a refresh for one reason only: the token was used before.
    on("grant.revoked", (ctx) => {
      if (refreshing(ctx)) say("oauth.refresh.reused", ctx);
    });
    on("grant.error", (ctx, err) => {
      if (refreshing(ctx)) say("oauth.refresh.refused", ctx, (err as { error?: unknown } | null)?.error);
    });
    // The library has no event for a revocation that worked. Only the app's own token: another's is left alone, unsaid.
    (provider.use as unknown as (mw: (ctx: Seen & { status?: number }, next: () => Promise<void>) => Promise<void>) => void).call(provider, async (ctx, next) => {
      await next();
      quietly(() => {
        const oidc = ctx.oidc;
        if (oidc?.route !== "revocation" || ctx.status !== 200) return;
        const token = oidc.entities?.["RefreshToken"] ?? oidc.entities?.["AccessToken"];
        if (token !== undefined && token.clientId === oidc.client?.clientId) say("oauth.revoked", ctx);
      });
    });
  }
  // WHY A CONNECT WAS REFUSED (12-26, `oauth-refusals.ts`): one thinned line, fixed words only. Log only: never a gate.
  const lines = new RefusalLines((detail) => opts.onConnection?.("oauth.refused", detail));
  const recovered = new RefusalLines((detail) => opts.onConnection?.("oauth.recovered", detail));
  /** Waiting sign-ins whose emailed link was opened elsewhere, by uid, and whether the code was then used where it
   * started: said once each, and again if they finish that way (not by the link: a mail scanner may be what opened it
   * elsewhere). In memory, the newest 1,000. */
  const elsewhere = new Map<string, boolean>();
  /**
   * Sign-ins answered (Allow, Deny) and handed back, by uid, so one no longer waiting is known to have finished: in
   * memory, the newest 1,000, never logged. Kept at the hand-back, before any return, so two returns at once can't race it.
   */
  const answered = new Map<string, ClientType>();
  /** An app known by its id alone: a document's URL as sent. Nothing is fetched. */
  const typeOfId = (id: unknown): ClientType => (typeof id === "string" && /^https:\/\//i.test(id) ? clientType(id, []) : "unknown");
  /** Which app a waiting sign-in is for, or null when it isn't waiting. Fetches nothing (as `pendingLabel`). */
  const waitingType = async (uid: string): Promise<ClientType | null> => {
    const interaction = await provider.Interaction.find(uid);
    if (interaction === undefined || interaction.exp * 1000 <= Date.now()) return null;
    const id = String((interaction.params as Record<string, unknown>)["client_id"] ?? "");
    if (/^https:\/\//i.test(id)) return clientType(id, []);
    const client = await provider.Client.find(id);
    return client === undefined ? "unknown" : clientType(client.clientId, client.redirectUris ?? []);
  };
  /** A sign-in this browser can't go on with, and the library's error: over, waiting for another browser, or gone. */
  const lostSignIn = async (step: Step, uid: string, err?: unknown): Promise<void> => {
    try {
      const waiting = await waitingType(uid);
      const known = answered.get(uid);
      const reason = reasonOf(err);
      if (waiting === null) lines.refused(step, known ?? "unknown", known === undefined ? "expired-or-finished" : "already-finished");
      else lines.refused(step, waiting, reason === "other" ? "cookie-missing" : reason);
    } catch {
      lines.refused(step, "unknown", "other");
    }
  };
  type Refused = { path?: string; oidc?: { route?: string; params?: Record<string, unknown>; body?: Record<string, unknown>; client?: { clientId: string; redirectUris?: string[] }; entities?: { Interaction?: { uid: string } } } };
  const typeOfCtx = (ctx: Refused): ClientType => {
    const c = ctx.oidc?.client;
    return c === undefined ? typeOfId(ctx.oidc?.params?.["client_id"]) : clientType(c.clientId, c.redirectUris ?? []);
  };
  const watch = (name: string, listener: (ctx: Refused, err: unknown) => void): void => {
    (provider.on as (name: string, listener: (ctx: Refused, err: unknown) => void) => unknown).call(provider, name, (ctx, err) => {
      try {
        listener(ctx, err);
      } catch {
        /* a log, not a gate */
      }
    });
  };
  watch("authorization.error", (ctx, err) => {
    if (ctx.oidc?.route !== "resume") return lines.refused("authorize", typeOfCtx(ctx), reasonOf(err));
    if ((err as { name?: unknown } | null)?.name === "SessionNotFound") return void lostSignIn("return", /^\/oauth\/authorize\/([A-Za-z0-9_-]{8,64})$/.exec(ctx.path ?? "")?.[1] ?? "", err);
    lines.refused("return", typeOfCtx(ctx), reasonOf(err));
  });
  watch("authorization.success", (ctx) => {
    const uid = ctx.oidc?.entities?.Interaction?.uid;
    if (ctx.oidc?.route !== "resume" || uid === undefined) return;
    const byCode = elsewhere.get(uid);
    elsewhere.delete(uid);
    if (byCode === true) recovered.refused("return", typeOfCtx(ctx), "link-elsewhere");
  });
  watch("pushed_authorization_request.error", (ctx, err) => lines.refused("authorize", typeOfCtx(ctx), reasonOf(err)));
  watch("registration_create.error", (ctx, err) => {
    const uris = ctx.oidc?.body?.["redirect_uris"];
    const strings = Array.isArray(uris) ? uris.filter((u): u is string => typeof u === "string") : [];
    lines.refused("register", strings.length === 0 ? "unknown" : clientType("", strings), reasonOf(err));
  });
  watch("grant.error", (ctx, err) => {
    // A refused refresh has its own line (above).
    if (ctx.oidc?.params?.["grant_type"] !== "refresh_token") lines.refused("token", typeOfCtx(ctx), reasonOf(err));
  });

  // At 1 or more hops koa trusts X-Forwarded-Proto (`ctx.secure`, the cookies'
  // `secure` flag). `maxIpsCount` makes koa's `ctx.ip` pick the same entry as
  // clientIp; the library reads `ctx.ip` only for the device flow, which is off.
  const hops = opts.trustProxy ?? 0;
  provider.proxy = hops >= 1;
  if (hops >= 1) provider.maxIpsCount = hops;
  const callback = provider.callback();

  // The library builds its endpoint URLs (discovery, the resume redirect) from
  // the request's host — `X-Forwarded-Host` too, under `proxy` — so the request
  // is pinned to `publicOrigin` before it gets there. A forged host header would
  // otherwise name another server's endpoints in a discovery document that any
  // cache in front would keep (review of #646).
  const pinned = new URL(origin);
  const pin = (req: IncomingMessage): void => {
    req.headers["host"] = pinned.host;
    delete req.headers["x-forwarded-host"];
    if (provider.proxy) req.headers["x-forwarded-proto"] = pinned.protocol.replace(/:$/, "");
  };

  /** Hand a request to the library, optionally under another path (the RFC 8414 alias). */
  const toProvider = (req: IncomingMessage, res: ServerResponse, path?: string): Promise<void> =>
    new Promise<void>((done) => {
      pin(req);
      if (path !== undefined) req.url = path;
      res.once("finish", () => done());
      res.once("close", () => done());
      void (callback as (req: IncomingMessage, res: ServerResponse) => unknown)(req, res);
    });

  // Per-IP limits on the open endpoints (registration is open to anyone, and
  // Claude registers a client per fresh connection). Generous: a person
  // connecting twice a day never meets them.
  const registerLimit = new RateLimit(30, 60 * 60 * 1000);
  const tokenLimit = new RateLimit(600, 60 * 60 * 1000);
  // Starting a sign-in can make the library FETCH a CIMD document (any https
  // client_id it hasn't cached), so it is bounded too (review of #646).
  const authorizeLimit = new RateLimit(300, 60 * 60 * 1000);
  const limited = (res: ServerResponse): void => {
    res.writeHead(429, { "Content-Type": "application/json", "Cache-Control": "no-store", "Retry-After": "3600" });
    res.end(JSON.stringify({ error: "slow_down", error_description: "too many requests from this network in the last hour" }));
  };

  // ── the Allow page ────────────────────────────────────────────────────────

  /**
   * END A SIGN-IN WITH A PAGE, NOT A REDIRECT (GM1, 2026-12-02). The library's `interactionFinished`
   * answers the Allow POST with a 303 to the resume, which 303s on to the app's redirect URI. Chrome
   * holds a form's whole redirect chain to the page's CSP `form-action`, so that had to name the
   * app's origin, and an app whose redirect URI bounces on to another origin was blocked: Gemini's
   * relay (`oauth-redirect.googleusercontent.com`) does, and Gemini never got its code (Google's
   * forum, 177327). Here the result is saved with `interactionResult` and the POST answers 200 with a
   * meta refresh to the resume (`<origin>/oauth/authorize/<uid>`): a fresh navigation, not part of the
   * form's, so `form-action` is `'self'` and nothing past it is checked. The resume cookie is the
   * library's, scoped to that path and same-site, so the refresh carries it. Every way a sign-in
   * ends goes through here: Allow, Deny, no `memory`, and the loop guard. The link is the fallback
   * for a browser that ignores the refresh; neither carries a code, a state or the app's URL.
   */
  const handBack = async (req: IncomingMessage, res: ServerResponse, result: Parameters<Provider["interactionResult"]>[2], hold?: (to: string, nonce: string) => string): Promise<void> => {
    const to = await provider.interactionResult(req, res, result, { mergeWithLastSubmission: false });
    try {
      const uid = to.slice(to.lastIndexOf("/") + 1);
      const oldest = answered.size >= 1000 ? answered.keys().next().value : undefined;
      if (oldest !== undefined) answered.delete(oldest);
      answered.set(uid, (await waitingType(uid)) ?? "unknown");
    } catch {
      /* for a log line, not a gate */
    }
    if (hold !== undefined) {
      // DIR1: the page after Allow (`arrivalPage`): no refresh; its button is the way on.
      const nonce = randomBytes(16).toString("base64");
      page(res, 200, { title: ARRIVAL_WORDS.heading, nonce, body: hold(to, nonce) });
      return;
    }
    page(res, 200, {
      title: "Back to the app",
      head: `<meta http-equiv="refresh" content="0;url=${escapeHtml(to)}">`,
      body: `<h1>Going back to the app</h1><p>If nothing happens, <a href="${escapeHtml(to)}">continue</a>.</p>`,
    });
  };

  /**
   * THE PAGE AFTER ALLOW, BEFORE CLAUDE (DIR1, 2026-12-20; Mike's 12-15 "directory-arrival setup yes"). Someone who
   * clicks Connect in Claude's directory goes through our sign-up and Allow and lands back in claude.ai, and never
   * sees steps 2 and 3 (Always allow, the instructions), without which Claude often won't read its memory. So a
   * claude.ai connect whose account hasn't finished setup (`pages.ts#setupFinished`) gets them here, in view, the
   * account page's own words (`CLAUDE_PERMISSIONS_STEP`, `CLAUDE_INSTRUCTIONS_ARRIVAL_STEP`), with one button on.
   * How it stays safe and still connects:
   *   - the Allow is already saved (`interactionResult`) and the button is a plain link to the library's resume,
   *     the same address the usual hand-back refreshes to (GM1), so `form-action 'self'` holds and no code is made
   *     until it is pressed: the code's 120 s (`CODE_TTL_S`) starts then, and the sign-in itself waits an hour
   *     (`INTERACTION_TTL_S`);
   *   - closing the window without the button leaves nothing half-connected: the grant has no token, so the account
   *     page doesn't list it as working (`grantActive`), and claude.ai shows the connect as not finished;
   *   - Claude Code, ChatGPT, Gemini, and anyone whose setup is done get the usual hand-back, unchanged.
   */
  /**
   * Who gets it: the switch on, a claude.ai connect (not Claude Code), and setup not finished. Until 12-28 not someone
   * who signed up through the site, whose steps were taken to be open in another tab. The site's claude.ai buttons now
   * open Claude's directory in that same tab, so for an account made earlier (by email, or for a ChatGPT that hasn't
   * saved anything yet: its first save finishes setup, `setupFinished`) they aren't.
   */
  const arrives = (clientId: string, redirectUris: readonly string[], personId: string): boolean =>
    arrivalOn(opts.arrivalPage, accounts.person(personId)?.email ?? null) &&
    connectionKind(clientId, redirectUris) === "claude" &&
    clientId !== CLAUDE_CODE_CLIENT_ID &&
    !setupFinished(accounts, personId);

  const arrivalPage = (to: string, nonce: string): string => {
    const step = (n: number, title: string, st: { readonly body: string; readonly fold: string }): string =>
      `<li class="cp-step"><h3 class="cp-step-h"><span class="cp-num">${String(n)}</span> ${escapeHtml(title)}</h3>\n<div class="cp-step-b">${st.body}\n${st.fold}</div></li>`;
    return `<h1>${escapeHtml(ARRIVAL_WORDS.heading)}</h1>
<p>${escapeHtml(ARRIVAL_WORDS.lead)}</p>
<ol class="cp-steps">
${step(1, CLAUDE_STEP_TITLES[2], CLAUDE_INSTRUCTIONS_ARRIVAL_STEP)}
${step(2, CLAUDE_STEP_TITLES[1], CLAUDE_PERMISSIONS_STEP)}
</ol>
<p class="muted">${escapeHtml(ARRIVAL_WORDS.later)}</p>
<div class="cp-arrival-bar"><p>${escapeHtml(ARRIVAL_WORDS.oneLeft)}</p>
<a class="cp-button cp-arrival-done" href="${escapeHtml(to)}">${escapeHtml(ARRIVAL_WORDS.button)}</a></div>
<script nonce="${nonce}">${COPY_SCRIPT};${ARRIVAL_ONCE_SCRIPT}</script>`;
  };

  /**
   * THE LIBRARY'S OWN LOGIN LEAVES THIS SIGN-IN (ACC2, 2026-12-04). oidc-provider keeps a login Session of its own
   * (its `_session` cookie, 24 h), set when an Allow in this browser last finished, and a sign-in started while it
   * held someone carries a copy (`interaction.session`). When the person who answers Allow is someone else (after
   * "Use a different email", or a plain sign-out and another person's sign-in), the library's resume would see a
   * different account and form-post to its logout confirmation (`resume.js`): never our page, and the app got no
   * code. So, as the library's own branch does, the copy is dropped from the sign-in first (the library refuses a
   * sign-in whose copy names a session that is gone: `provider.js#getInteraction`), then that login Session is
   * ended. Connections don't hang on it (`expiresWithSession` is false), so the first person's connected AIs keep
   * working; what ends is only the library's silent re-authorization in this browser, which already needed our web
   * session to be the same person (`loadExistingGrant`).
   */
  const leaveLibraryLogin = async (details: Awaited<ReturnType<Provider["interactionDetails"]>>): Promise<void> => {
    const held = details.session?.uid;
    if (held === undefined) return;
    const left = details.exp - Math.floor(Date.now() / 1000);
    if (left <= 0) return;
    delete (details as { session?: unknown }).session;
    await details.save(left);
    const session = await provider.Session.findByUid(held);
    if (session !== undefined) await session.destroy();
  };

  /** A sign-in that can't go on (expired, done, another browser's): the app starts a new one. Never a 500, never /account. */
  const startAgain = (res: ServerResponse, why: string, back = "Go back"): void => {
    page(res, 400, { title: "Start again from your AI", body: `<h1>Start again from your AI</h1><p>${escapeHtml(why)} ${back} to your AI (claude.ai, ChatGPT or Gemini) and connect Counterparts again.</p>` });
  };

  const allowPage = async (req: IncomingMessage, res: ServerResponse, uid: string): Promise<void> => {
    pin(req);
    let details: Awaited<ReturnType<Provider["interactionDetails"]>>;
    try {
      details = await provider.interactionDetails(req, res);
    } catch (err) {
      await lostSignIn("allow", uid, err);
      startAgain(res, "This sign-in has expired, was already finished, or was started in another browser. If your AI already shows Counterparts as connected, you're done.", "If not, go back");
      return;
    }
    const asking = String((details.params as Record<string, unknown>)["client_id"] ?? "");
    if (details.uid !== uid) {
      lines.refused("allow", typeOfId(asking), "another-sign-in");
      startAgain(res, "This sign-in doesn't match the one this browser started.");
      return;
    }
    // Allow was already pressed in this sign-in (the library carries it as `lastSubmission`) and the
    // library still wants consent: another Allow page would only loop (the 0.4.3 ChatGPT loop, CG2).
    // End the sign-in instead: the app is sent back `access_denied`, and the grant that Allow made
    // is removed, so no "connected" entry is left behind. That grant is this sign-in's own:
    // `lastSubmission` is the result the resume just read (`interactions.js`), and Allow always
    // makes a new grant; no code was issued from it, or the library wouldn't be asking again.
    if (details.prompt.name === "consent" && details.lastSubmission?.consent !== undefined) {
      const last = details.lastSubmission as { login?: { accountId?: string }; consent?: { grantId?: string } };
      const grantId = last.consent?.grantId;
      const accountId = last.login?.accountId ?? details.session?.accountId;
      if (grantId !== undefined && accountId !== undefined && store.grantAccount(grantId) === accountId) {
        const grant = await provider.Grant.find(grantId);
        // The grant alone, not `revokeGrant`: that also deletes every row naming the grant, this
        // very interaction among them, and the resume would find no sign-in to end.
        if (grant?.clientId === String((details.params as Record<string, unknown>)["client_id"])) await grant.destroy();
      }
      // Beside the `oauth.allowed` row the first Allow wrote: that sign-in didn't finish.
      if (accountId !== undefined) accounts.audit(accountId, null, "oauth.failed", String((details.params as Record<string, unknown>)["client_id"] ?? "").slice(0, 120));
      try {
        await handBack(req, res, { error: "access_denied", error_description: STUCK_DESCRIPTION });
      } catch {
        page(res, 400, { title: "Can't connect", body: `<h1>That app couldn't connect</h1><p>Pressing Allow didn't finish the sign-in. Start connecting again from the app.</p><p>If it keeps happening, tell us which app it was at ${escapeHtml(QUOTA_CONTACT)}.</p>` });
      }
      return;
    }
    const browser = pages.browserOf(req, res);
    const personId = pages.personOf(req);
    if (personId === null) {
      redirect(res, `/login?next=${encodeURIComponent(`/oauth/allow/${uid}`)}`);
      return;
    }
    const person = accounts.person(personId);
    const params = details.params as Record<string, unknown>;
    const client = await provider.Client.find(String(params["client_id"]));
    if (client === undefined || person === null) {
      lines.refused("allow", typeOfId(asking), "client-unknown");
      startAgain(res, "The app that sent you here isn't known.");
      return;
    }
    const redirectUri = String(params["redirect_uri"] ?? "");
    const label = allowName(client.clientId, client.redirectUris ?? [], client.clientName);
    const syncAsked = SYNC_RESOURCE !== null && params["resource"] === SYNC_RESOURCE;
    if (req.method === "GET") {
      // `form-action 'self'` (page()'s default): the answer to the form is our own page (`handBack`), never a redirect to the app.
      // ACC2 (12-04): whose memory, in bold beside the buttons, and "Use a different email" as the form's third answer
      // (it signs out, so it is a POST with the form's CSRF token, never a link). Allow stays first, so Enter is Allow.
      // EXP1 (12-06): the name twice only, in the heading and the account line; the whole send-back host in one muted line.
      // BACK1 (12-11): a first connect from claude.ai, ChatGPT or Gemini says where the rest is: the page the person came
      // from (its steps are still open there). Not for Claude Code (no steps page), not for an app we don't know, and not
      // for someone with a live connection (a Reconnect or another AI: /account is then the connected view, no steps).
      // No link: the person's own tab is where the steps are, and /account would not show them.
      const kind = connectionKind(client.clientId, client.redirectUris ?? []);
      const firstConnect = kind !== undefined && client.clientId !== CLAUDE_CODE_CLIENT_ID && !store.grantsOf(personId).some((g) => !forSync(g) && store.grantActive(g.id));
      // DIR3 (12-15): someone who signed up without the site (Claude's connectors directory) has no Counterparts
      // page to go back to. For claude.ai they get where the instructions block is and, when it's offered to them,
      // the plugin, one line each, opening in a new tab so this sign-in stays put. A site sign-up, and any
      // ChatGPT or Gemini connect: as BACK1 was.
      const fromSite = cameThroughSite(accounts.attributionOf(personId));
      const newTab = 'target="_blank" rel="noopener"';
      // DIR1 (12-20): when the page after Allow will show the steps (`arrivalPage`), this says so instead of sending them
      // to the site's page, which starts with adding the connector they're adding now.
      const arrivalNext = arrives(client.clientId, client.redirectUris ?? [], personId);
      const pointer =
        kind === "claude"
          ? (arrivalNext
              ? `<p>${escapeHtml(ARRIVAL_WORDS.next)}</p>\n`
              : `<p>${escapeHtml(DIRECTORY_WORDS.instructions)} <a href="${escapeHtml(DIRECTORY_SETUP_URL)}" ${newTab}>${escapeHtml(DIRECTORY_WORDS.instructionsLink)}</a></p>\n`) +
            (opts.pluginOffered?.(personId) === true ? `<p class="muted">${escapeHtml(DIRECTORY_WORDS.plugin)} <a href="${escapeHtml(pluginStepUrl(origin))}" ${newTab}>${escapeHtml(DIRECTORY_WORDS.pluginLink)}</a></p>\n` : "")
          : "";
      // A computer signing in to sync: what it asks is more than an AI's read and add, so it is said as what it is.
      if (syncAsked) {
        page(res, 200, {
          title: "Allow sync",
          body: `<h1>Sync this computer with your memory?</h1>
<p>This comes from ${escapeHtml(clientLabel(client.clientId, client.redirectUris ?? []))}. It&rsquo;s asking to <strong>keep this computer&rsquo;s Counterparts memory and your online memory the same</strong>.</p>
<p>It can read everything in your online memory, and what is saved, changed or deleted on either one happens on the other. The text of this computer&rsquo;s memories will be kept in your online account.</p>
<p>On your account page it will be called <strong>${escapeHtml(computerLabel(client.clientName) ?? SYNC_NO_NAME)}</strong>. You can change it there.</p>
<p class="muted">Allow this only if you just started it yourself, on this computer. You can disconnect it any time from your account page.</p>
<form method="post" action="/oauth/allow/${escapeHtml(uid)}">
<input type="hidden" name="csrf" value="${escapeHtml(pages.csrf.token(browser, personId))}">
<p class="cp-account">It will sync with <strong>${escapeHtml(person.email ?? "")}</strong>&rsquo;s memory.</p>
<button type="submit" name="decision" value="allow">Allow</button>
<button type="submit" name="decision" value="deny">Deny</button>
<p class="muted">Not you? <button type="submit" name="decision" value="switch">Use a different email</button></p>
</form>`,
        });
        return;
      }
      const comeBack = arrivalNext ? pointer : !firstConnect ? "" : fromSite || kind !== "claude" ? `<p>After you click <strong>Allow</strong>, go back to the Counterparts page you came from for the next steps.</p>\n` : pointer;
      page(res, 200, {
        title: "Allow access",
        body: `<h1>Connect ${escapeHtml(label)} to your memory?</h1>
<p>It&rsquo;s asking to <strong>read and add to your Counterparts memory</strong>, as you.</p>
<p class="muted">It will send you back to ${escapeHtml(returnsTo(redirectUri))}. You can disconnect it any time from your account page.</p>
<form method="post" action="/oauth/allow/${escapeHtml(uid)}">
<input type="hidden" name="csrf" value="${escapeHtml(pages.csrf.token(browser, personId))}">
<p class="cp-account">You&rsquo;ll connect ${escapeHtml(label)} to <strong>${escapeHtml(person.email ?? "")}</strong>&rsquo;s memory.</p>
${comeBack}<button type="submit" name="decision" value="allow">Allow</button>
<button type="submit" name="decision" value="deny">Deny</button>
<p class="muted">Not you? <button type="submit" name="decision" value="switch">Use a different email</button></p>
</form>`,
      });
      return;
    }
    // POST: the person's answer.
    const form = await readForm(req);
    if (form === null || !sameOrigin(req, origin) || !pages.csrf.check(parseCookies(req).get(pages.cookieNames.browser), form.get("csrf"), personId)) {
      lines.refused("allow", clientType(client.clientId, client.redirectUris ?? []), "form-expired");
      page(res, 403, { title: "Start again", body: `<h1>Start again</h1><p>${escapeHtml(FORM_REFUSED_WORDS)}</p><p><a href="/oauth/allow/${escapeHtml(uid)}">Open it again</a></p>` });
      return;
    }
    /*
     * USE A DIFFERENT EMAIL (ACC2, 2026-12-04; Mike's reconnect: "Not you?" was a link to /account, still signed in,
     * the connect gone). It signs this browser out and goes back into THIS sign-in: the sign-in form, whose `next` is
     * this Allow page, the same way a signed-out Allow page sends anyone (above). The emailed link carries that
     * `next`, as on a first connect, and nothing more. What keeps it safe:
     *   - it is this form's answer: CSRF-bound to this browser, Origin-checked, and only reached past the library's
     *     interaction cookie for this uid (`interactionDetails`, `details.uid`), so a page elsewhere can't sign anyone
     *     out, and another browser can't reach this sign-in at all;
     *   - where it goes is built from the uid of the path, already checked; nothing the form sends is read for it;
     *   - the web session is ended in the accounts store, not just its cookie, and the library's own login leaves this
     *     sign-in (`leaveLibraryLogin`), so the next Allow is answered as whoever signs in next, or no one;
     *   - the way back is single use: it is the pending sign-in itself, which the library ends when its answer is
     *     read, and which expires on its own (INTERACTION_TTL_S); `safeNext` returns to nothing else under /oauth/.
     */
    if (form.get("decision") === "switch") {
      await leaveLibraryLogin(details);
      pages.signOut(req, res, uid);
      accounts.audit(personId, null, "oauth.switched", null);
      redirect(res, `/login?next=${encodeURIComponent(`/oauth/allow/${uid}`)}`);
      return;
    }
    if (form.get("decision") !== "allow") {
      accounts.audit(personId, null, "oauth.denied", null);
      await handBack(req, res, { error: "access_denied", error_description: DECLINED_DESCRIPTION });
      return;
    }
    // A request that still doesn't ask for `memory` can't be given anything: end it with
    // `access_denied` before a grant is made, so nothing shows as connected on the account page and a
    // retry adds nothing (the library would refuse it after a saved grant anyway: "no scope was
    // granted"). Since GM1 a GET authorize naming only OIDC scopes, or none, already asks for
    // `memory` (`askForMemory`), so this is what names something else (`admin`, `openid admin`), or
    // a sign-in pushed by PAR (POST to authorize is not served: the library's enableHttpPostMethods is off).
    const requested = String(params["scope"] ?? "").split(" ").filter((s) => s.length > 0);
    if (syncAsked) {
      if (requested.length !== 1 || requested[0] !== SYNC_SCOPE || !isLoopbackOnly(client.redirectUris) || byAddress(client.clientId)) {
        await handBack(req, res, { error: "access_denied", error_description: `${ONLY_SCOPE_DESCRIPTION} ${SYNC_SCOPE} here, to an app on your own computer` });
        return;
      }
      for (const g of store.grantsOf(personId)) if (g.clientId === client.clientId && store.neverIssued(g.id)) store.revokeGrant(g.id);
      const grant = new provider.Grant({ accountId: personId, clientId: client.clientId });
      grant.addResourceScope(SYNC_RESOURCE, SYNC_SCOPE);
      if (details.session?.accountId !== undefined && details.session.accountId !== personId) await leaveLibraryLogin(details);
      const grantId = await grant.save();
      accounts.audit(personId, null, "oauth.sync.allowed", client.clientId.slice(0, 120));
      await handBack(req, res, { login: { accountId: personId }, consent: { grantId } });
      return;
    }
    if (!requested.includes(SCOPE)) {
      await handBack(req, res, { error: "access_denied", error_description: `${ONLY_SCOPE_DESCRIPTION} ${SCOPE}` });
      return;
    }
    // DIR1 (12-20): an earlier Allow of this person for this same app that never gave anything out (Allow pressed
    // twice, or the page after Allow closed and the connect started again) goes, so the account page doesn't list a
    // second, "Not working" row beside the one this makes. Chosen over hiding such grants in the list: the list then
    // tells no story the data doesn't, and nothing that worked is touched (a code given out, a token, or a use at /mcp
    // keeps a grant). Run before this grant is saved, so it can never be this one.
    for (const g of store.grantsOf(personId)) if (g.clientId === client.clientId && store.neverIssued(g.id)) store.revokeGrant(g.id);
    const grant = new provider.Grant({ accountId: personId, clientId: client.clientId });
    const asked = params["resource"];
    const resources = (Array.isArray(asked) ? asked : asked === undefined ? [RESOURCE] : [asked]).map(String).filter((r) => isOurResource(r, origin));
    for (const r of resources.length === 0 ? [RESOURCE] : resources) grant.addResourceScope(r, SCOPE);
    // `memory` asked for as a plain scope too (it is in `scopes`): granted as
    // such, and nothing else — no other scope exists to grant.
    grant.addOIDCScope(SCOPE);
    // Every other scope asked for that the library counts is recorded as DECLINED (CG2, 2026-12-01). ChatGPT asks for
    // `openid memory`; the library counts `openid` as an OIDC scope (its default `claims.openid`
    // survives our `claims: {}`), and a requested OIDC scope the grant never "encountered", granted
    // or declined, is `op_scopes_missing`: the resume asked for consent again, a fresh Allow page,
    // forever. Declined, it is encountered, so consent is met; the code carries only what was
    // granted (`memory`), and with no `openid` in it no ID token is issued at the token endpoint.
    // Declining never widens: nothing here is granted that wasn't `memory`. Only scopes the
    // library could count are recorded (`DECLINABLE`), so a client's arbitrary strings aren't
    // stored in grants; the rest it ignores anyway (`requestParamOIDCScopes`).
    const declined = [...new Set(requested.filter((s) => DECLINABLE.has(s)))];
    if (declined.length > 0) grant.rejectOIDCScope(declined.join(" "));
    // Someone else's login is still the library's in this browser (signed out of ours, then another person signed
    // in): it leaves this sign-in first, or the resume would not hand this person's answer back (ACC2).
    if (details.session?.accountId !== undefined && details.session.accountId !== personId) await leaveLibraryLogin(details);
    const grantId = await grant.save();
    accounts.audit(personId, null, "oauth.allowed", client.clientId.slice(0, 120));
    // DIR1: a claude.ai connect (not Claude Code) whose account hasn't finished setup: the two steps first (`arrivalPage`).
    const arrival = arrives(client.clientId, client.redirectUris ?? [], personId);
    // EM1: an AI connected: the day-two nudge ("nothing has connected") is settled for good, even if it disconnects.
    // DIR1: not yet on the page after Allow, which can be closed before the connect finishes; the nudge's sweep checks
    // for a working connection then (`app.ts`, `connected`).
    if (!arrival) accounts.skipNudge(personId);
    else opts.arrivalCounts?.arrivalShown(personId, grantId);
    await handBack(req, res, { login: { accountId: personId }, consent: { grantId } }, arrival ? arrivalPage : undefined);
  };

  // ── routes ────────────────────────────────────────────────────────────────

  /**
   * A REFRESH NAMING MORE THAN IT HOLDS IS NARROWED, NOT REFUSED (CG2, 2026-12-01). ChatGPT asks
   * for `openid memory` and is granted `memory`; were it to refresh with `scope=openid memory`,
   * the library would answer `invalid_scope` (`refresh_token.js`: any scope beyond the refresh
   * token's), an hour after connecting. So a refresh whose one `scope` names `memory` among others
   * goes on as `scope=memory`. The library still checks that against the refresh token, so this
   * never widens. Since GM1 (2026-12-02) a refresh naming only scopes Allow declines (`openid profile
   * email`), or an empty `scope`, goes on as `scope=memory` too: the same rule as `askForMemory` at
   * authorize, where such a request was already given `memory`. A refresh naming something else and
   * no `memory` (`admin profile`) is left as it is, and refused as before.
   *
   * The library has no hook before that check, so the body is read here (the library's own limit,
   * 56 KiB) and handed on as `req.body`, which it reads when the stream is spent
   * (`shared/selective_body.js`; it logs a one-time notice). Anything not a form, or a form in a charset
   * other than UTF-8, is left unread for the library's own reader. False: a body over the limit (declared
   * or read), or one that failed to arrive; the caller answers 400 as the library would.
   */
  const BODY_LIMIT = 56 * 1024;
  /**
   * Read a body of the media type `type` matches, for the library to read after us as `req.body`.
   * `undefined`: not ours to read (another type, or a charset other than UTF-8: the library's own
   * reader decodes it, as before). `null`: over the library's limit (declared or read) or failed to
   * arrive; the caller answers 400 as the library would, and closes the connection.
   */
  const readBody = async (req: IncomingMessage, type: RegExp): Promise<string | null | undefined> => {
    const given = req.headers["content-type"];
    if (typeof given !== "string" || !type.test(given)) return undefined;
    // Only a body the library would read as UTF-8 too (no charset, or utf-8): any other charset is
    // left to the library's own reader, which decodes it, as before.
    const charset = /;\s*charset\s*=\s*"?([^";\s]+)"?/i.exec(given)?.[1]?.toLowerCase();
    if (charset !== undefined && charset !== "utf-8" && charset !== "utf8") return undefined;
    // A declared length over the limit is refused before reading, as the library does.
    const declared = req.headers["content-length"];
    if (declared !== undefined && Number(declared) > BODY_LIMIT) {
      req.resume();
      return null;
    }
    // Events, not `for await`: leaving that loop early destroys the request, and under bun the
    // answer is then lost. Past the limit the caller answers 400 at once; the rest is still read
    // and dropped, and the caller closes the connection after its answer (see the route).
    const chunks: Buffer[] = [];
    let size = 0;
    const fits = await new Promise<boolean>((done) => {
      const onData = (chunk: Buffer): void => {
        size += chunk.length;
        if (size <= BODY_LIMIT) chunks.push(chunk);
        else done(false);
      };
      req.on("data", onData);
      req.once("end", () => done(size <= BODY_LIMIT));
      req.once("error", () => done(false));
      // An aborted request may never end (under bun): settle on its close too. After an end,
      // the promise is already settled and this does nothing.
      req.once("close", () => done(false));
    });
    return fits ? Buffer.concat(chunks).toString("utf8") : null;
  };

  /** False: a body the library would refuse unread (see `readBody`). */
  const narrowRefreshScope = async (req: IncomingMessage): Promise<boolean> => preReadClientForm(req, true);

  /**
   * The form pre-read shared by the token and revocation endpoints: on a token request (`refresh`
   * true) the refresh narrowing above; on both, a Basic header read as the client id (below). False:
   * a body the library would refuse unread (see `readBody`).
   */
  const preReadClientForm = async (req: IncomingMessage, refresh: boolean): Promise<boolean> => {
    const read = await readBody(req, /^application\/x-www-form-urlencoded\s*(;|$)/i);
    if (read === undefined) return true;
    if (read === null) return false;
    let body = read;
    const form = querystring.parse(body);
    const scope = form["scope"];
    if (refresh && form["grant_type"] === "refresh_token" && typeof scope === "string") {
      const asked = scope.split(" ").filter((s) => s.length > 0);
      // `memory` among others, or (GM1) only scopes Allow declines, or an empty `scope`: the same
      // rule as `askForMemory` at authorize, so a client that asked for `openid profile email` and
      // was given `memory` can refresh with what it first asked. Never wider: the library checks
      // `memory` against the refresh token's own scope.
      const narrowable = asked.includes(SCOPE) || asked.every((s) => DECLINABLE.has(s));
      if (narrowable && !(asked.length === 1 && asked[0] === SCOPE)) {
        form["scope"] = SCOPE;
        body = querystring.stringify(form);
      }
    }
    // BASIC CREDENTIALS NAME A PUBLIC CLIENT (GM1, 2026-12-02). Registration now answers every
    // client `none` with no secret (`lenientRegistration`), so one that asked for
    // `client_secret_basic` and kept to it sends `Authorization: Basic <id>:` with an empty or
    // made-up secret; the library refused that (400, or 401 "client authentication failed") while it
    // takes the same client's id in the body with any `client_secret` beside it, unread. No client
    // here has a secret to check, so a Basic header is read as the client id alone: moved to the body
    // when the body names none or the same id, and the header dropped. A Basic id that differs from
    // the body's is left for the library to refuse. PKCE still binds the code, and a refresh token
    // still belongs to its client. Phone's token endpoint does the same. Revocation too (review of
    // #906): a Basic `<id>:` revoke was a 400 and the token went on refreshing.
    const basic = /^Basic\s+(\S+)\s*$/i.exec(String(req.headers["authorization"] ?? ""));
    if (basic !== null) {
      const decoded = Buffer.from(basic[1]!, "base64").toString("utf8");
      const colon = decoded.indexOf(":");
      let id = colon === -1 ? decoded : decoded.slice(0, colon);
      try {
        id = decodeURIComponent(id.replace(/\+/g, " "));
      } catch {
        /* not form-encoded: taken as it is */
      }
      const named = form["client_id"];
      if (id.length > 0 && (named === undefined || named === id)) {
        form["client_id"] = id;
        body = querystring.stringify(form);
        delete req.headers["authorization"];
      }
    }
    (req as IncomingMessage & { body?: string }).body = body;
    return true;
  };

  /**
   * REGISTRATION TAKES ANY CLIENT AS A PUBLIC ONE, WITH NO SCOPE OF ITS OWN (GM1, 2026-12-02), as
   * Phone's does (Gemini connected there). Before the library sees a JSON registration:
   *   - `scope` is dropped. The library refuses one naming a scope it doesn't offer
   *     (`openid profile email`, which Google tells Gemini to use) and an empty one (gemini-cli sends
   *     `scope: ''` when it has none); and a scope it did keep would bind the client to it, so a later
   *     authorize asking for more than that (`openid` registered, `openid memory` asked, after
   *     `askForMemory`) would be `invalid_scope`. What a client gets is settled at Allow: `memory`.
   *   - `token_endpoint_auth_method` is `none`, whatever was asked (`client_secret_basic`,
   *     `client_secret_post`, or nothing). The library offers only `none` and refused the others; and
   *     when it was omitted it issued a `client_secret` that a client then sent by Basic and was
   *     refused (401). Now no secret is issued: PKCE binds the code, as for every client here.
   * The answer (201) says so: `token_endpoint_auth_method: none`, no secret, no scope (RFC 7591 §3.2.1
   * lets the server replace what was asked). Anything else the body names is the library's to judge
   * as before: `jwks_uri`, a bad redirect URI. A body that isn't a JSON object goes on unchanged.
   * False: a body the library would refuse unread (see `readBody`).
   */
  const lenientRegistration = async (req: IncomingMessage): Promise<boolean> => {
    const read = await readBody(req, /^application\/json\s*(;|$)/i);
    if (read === undefined) return true;
    if (read === null) return false;
    let body = read;
    try {
      const metadata: unknown = JSON.parse(read);
      if (typeof metadata === "object" && metadata !== null && !Array.isArray(metadata)) {
        const m = metadata as Record<string, unknown>;
        delete m["scope"];
        m["token_endpoint_auth_method"] = "none";
        body = JSON.stringify(m);
      }
    } catch {
      /* not JSON: the library says so */
    }
    (req as IncomingMessage & { body?: string }).body = body;
    return true;
  };

  /**
   * A SIGN-IN NAMING ONLY OIDC SCOPES, OR NONE, ASKS FOR `memory` (GM1, 2026-12-02). Google's guide
   * for Gemini's connected apps tells servers to expect `openid profile email`; gemini-cli sends no
   * scope unless configured. Either used to end at Allow with `access_denied`. So a GET authorize
   * whose one `scope` doesn't name `memory`, and names nothing but scopes Allow declines
   * (`DECLINABLE`), or no scope at all, goes on with `memory` added. The person still sees the Allow
   * page, which says what is asked: read and add to their memory. Only `memory` is ever granted (the
   * rest is declined at Allow, as for ChatGPT), and a request naming anything else (`admin`,
   * `openid admin`) is left as it is and still refused at Allow. A repeated `scope` is left for the
   * library to refuse. The query is rebuilt by URLSearchParams, which keeps every value as decoded.
   */
  const askForMemory = (req: IncomingMessage, url: URL): void => {
    const given = url.searchParams.getAll("scope");
    if (given.length > 1) return;
    // A pushed or signed request carries its own parameters; the query's are not the request's.
    if (url.searchParams.has("request_uri") || url.searchParams.has("request")) return;
    const asked = (given[0] ?? "").split(" ").filter((s) => s.length > 0);
    if (asked.includes(SCOPE) || !asked.every((s) => DECLINABLE.has(s))) return;
    const rebuilt = new URLSearchParams(url.searchParams);
    rebuilt.set("scope", [...asked, SCOPE].join(" "));
    req.url = `${url.pathname}?${rebuilt.toString()}`;
  };

  const route: Route = async (req, res, url) => {
    const p = url.pathname;
    if (p === "/.well-known/oauth-protected-resource/mcp" || p === "/.well-known/oauth-protected-resource" || p === "/.well-known/oauth-protected-resource/mcp/") {
      if (req.method === "OPTIONS") {
        res.writeHead(204, CORS).end();
        return true;
      }
      if (req.method !== "GET" && req.method !== "HEAD") return false;
      req.resume();
      json(res, 200, protectedResourceMetadata(origin));
      return true;
    }
    if (p === "/.well-known/oauth-authorization-server" || p === "/.well-known/openid-configuration") {
      // One document at both: clients must try both (MCP spec), and the library serves the OIDC one.
      await toProvider(req, res, `/.well-known/openid-configuration${url.search}`);
      return true;
    }
    const allow = /^\/oauth\/allow\/([A-Za-z0-9_-]{8,64})$/.exec(p);
    if (allow !== null && (req.method === "GET" || req.method === "POST")) {
      await allowPage(req, res, allow[1]!);
      return true;
    }
    if (p.startsWith("/oauth/") && p !== "/oauth/allow" && !p.startsWith("/oauth/allow/")) {
      const ip = clientIp(req, hops);
      const starts = p === "/oauth/authorize" || p === "/oauth/par";
      if ((req.method === "POST" && ((p === "/oauth/register" && !registerLimit.take(ip)) || (p === "/oauth/token" && !tokenLimit.take(ip)))) || (starts && !authorizeLimit.take(ip))) {
        req.resume();
        lines.refused(p === "/oauth/register" ? "register" : p === "/oauth/token" ? "token" : "authorize", typeOfId(url.searchParams.get("client_id")), "rate-limit");
        limited(res);
        return true;
      }
      const readable = req.method !== "POST" ? true : p === "/oauth/token" ? await narrowRefreshScope(req) : p === "/oauth/revoke" ? await preReadClientForm(req, false) : p === "/oauth/register" ? await lenientRegistration(req) : true;
      if (!readable) {
        if (p !== "/oauth/revoke") lines.refused(p === "/oauth/register" ? "register" : "token", "unknown", "body");
        // The library's own answer to a body it can't read, headers and all (its token CORS: the
        // request's Origin or `*`, `Vary: Origin`, `WWW-Authenticate` exposed; pinned in the CG2 tests).
        // Registration (GM1) answers the same.
        const from = req.headers["origin"];
        res.writeHead(400, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          "Access-Control-Allow-Origin": typeof from === "string" && from.length > 0 ? from : "*",
          "Access-Control-Expose-Headers": "WWW-Authenticate",
          Vary: "Origin",
          Connection: "close",
        });
        // And close the connection after it (CI, bun on Linux, #898): answered before its body
        // ended, a kept-alive connection was reused while the server's parser was still inside
        // the old body, and the next request on it got a bare 400 (`HPE_INTERNAL`). Seen after a
        // chunked body refused mid-read; the library's own refusal didn't show it in the same probe.
        res.once("finish", () => req.socket.end());
        res.end(JSON.stringify({ error: "invalid_request", error_description: "failed to parse the request body" }));
        return true;
      }
      if (req.method === "GET" && p === "/oauth/authorize") askForMemory(req, url);
      await toProvider(req, res);
      return true;
    }
    return false;
  };

  // ── the resource server side ──────────────────────────────────────────────

  /** An access token's person, when it is for a resource `ours` takes and carries `scope`. */
  const callerOf = async (token: string, ours: (audience: unknown) => boolean, scope: string): Promise<Caller | null> => {
    const at = await provider.AccessToken.find(token);
    if (at === undefined || at.isExpired) return null;
    if (!ours(at.aud)) return null;
    if (!String(at.scope ?? "").split(" ").includes(scope)) return null;
    if (scope === SYNC_SCOPE && byAddress(at.clientId ?? "")) return null;
    if (at.grantId === undefined || (await provider.Grant.find(at.grantId)) === undefined) return null;
    const personId = at.accountId;
    if (personId === undefined || !accounts.isLive(personId)) return null;
    const person = accounts.person(personId);
    if (person === null || person.storeId === null) return null;
    store.touchGrant(at.grantId);
    if (scope === SYNC_SCOPE) store.answerArrived(token);
    // GAUNTLET-R1: the AI this token is for, by its exact CIMD client id (no lookup: Gemini, told apart by its
    // redirect URIs, is named by its connection's client name instead, `hosts.ts#REMOTE_CLIENT_HOSTS`).
    const kind = typeof at.clientId === "string" ? connectionKind(at.clientId, []) : undefined;
    const host = kind === "chatgpt" ? "chatgpt" : kind === "claude" ? "claude-ai" : undefined;
    return { personId, storeId: person.storeId, ...(person.timeZone === null ? {} : { timeZone: person.timeZone }), ...(host === undefined ? {} : { host }), ...(typeof at.clientId === "string" ? { signIn: signInWord(at.clientId) } : {}), ...(scope === SYNC_SCOPE ? { connection: at.grantId, ...(await computerNamed(at.clientId)) } : {}) };
  };

  const computerNamed = async (clientId: string | undefined): Promise<{ computerName?: string }> => {
    const name = clientId === undefined ? null : computerLabel((await provider.Client.find(clientId).catch(() => undefined))?.clientName);
    return name === null ? {} : { computerName: name };
  };

  const authenticate: Authenticate = (token) => callerOf(token, (aud) => isOurResource(aud, origin), SCOPE);
  const authenticateSync: Authenticate = async (token) => (SYNC_RESOURCE === null ? null : callerOf(token, (aud) => aud === SYNC_RESOURCE, SYNC_SCOPE));

  const viewOf = async (grants: ReturnType<OidcStore["grantsOf"]>): Promise<ConnectionView[]> => {
    const out: ConnectionView[] = [];
    for (const g of grants) {
      // A CIMD client (an https client id) is labelled by its host with no
      // lookup: `Client.find` would FETCH its document, and an account page
      // must not depend on someone else's server.
      const client = /^https:\/\//i.test(g.clientId) ? undefined : await provider.Client.find(g.clientId).catch(() => undefined);
      out.push({
        id: g.id,
        client: forSync(g) ? (computerLabel(client?.clientName) ?? SYNC_NO_NAME) : client === undefined ? connectionName(g.clientId, []) : connectionName(client.clientId, client.redirectUris ?? [], client.clientName),
        ...((k) => (k === undefined ? {} : { kind: k }))(client === undefined ? connectionKind(g.clientId, []) : connectionKind(client.clientId, client.redirectUris ?? [])),
        createdAt: g.createdAt,
        lastUsedAt: store.lastUsed(g.id),
        active: store.grantActive(g.id),
        ...(forSync(g) ? { sync: true as const } : {}),
      });
    }
    return out.sort((a, b) => b.createdAt - a.createdAt);
  };
  const connections = {
    list: (personId: string): Promise<ConnectionView[]> => viewOf(store.grantsOf(personId).filter((g) => !forSync(g))),
    working: (personId: string): boolean => store.grantsOf(personId).some((g) => !forSync(g) && store.grantActive(g.id)),
    computers: (personId: string): Promise<ConnectionView[]> => viewOf(store.grantsOf(personId).filter(forSync)),
    async disconnect(personId: string, id: string): Promise<void> {
      // Only this person's grant: an id from someone else's page does nothing.
      if (store.grantAccount(id) !== personId) return;
      if (store.grantsOf(personId).some((g) => g.id === id && forSync(g))) store.forgetClientName(id);
      store.revokeGrant(id);
      accounts.audit(personId, null, "oauth.disconnected", null);
    },
  };

  return {
    provider,
    store,
    route,
    authenticate,
    authenticateSync,
    connections,
    revokeAll: (personId) => {
      for (const g of store.grantsOf(personId).filter(forSync)) store.forgetClientName(g.id);
      store.revokeAccount(personId);
    },
    nameKept: (connection) => store.forgetClientName(connection),
    pendingLabel: async (uid) => {
      if (!/^[A-Za-z0-9_-]{8,64}$/.test(uid)) return null;
      try {
        const interaction = await provider.Interaction.find(uid);
        if (interaction === undefined || interaction.exp * 1000 <= Date.now()) return null;
        const clientId = String((interaction.params as Record<string, unknown>)["client_id"] ?? "");
        // A CIMD client by its host, with no lookup (as `connections.list`): this page must not fetch anyone's document.
        if (/^https:\/\//i.test(clientId)) return allowName(clientId, []);
        const client = await provider.Client.find(clientId);
        return client === undefined ? null : allowName(client.clientId, client.redirectUris ?? [], client.clientName);
      } catch {
        return null;
      }
    },
    pendingClaudeAi: async (uid) => {
      if (!/^[A-Za-z0-9_-]{8,64}$/.test(uid)) return false;
      try {
        const interaction = await provider.Interaction.find(uid);
        if (interaction === undefined || interaction.exp * 1000 <= Date.now()) return false;
        const clientId = String((interaction.params as Record<string, unknown>)["client_id"] ?? "");
        // claude.ai is a known CIMD client: its id alone says so, with no lookup.
        return clientId !== CLAUDE_CODE_CLIENT_ID && connectionKind(clientId, []) === "claude";
      } catch {
        return false;
      }
    },
    signInRefused: (uid, reason) => {
      if (reason === "link-elsewhere") {
        if (elsewhere.has(uid)) return;
        const [oldest] = elsewhere.keys();
        if (elsewhere.size >= 1000 && oldest !== undefined) elsewhere.delete(oldest);
        elsewhere.set(uid, false);
      }
      void waitingType(uid)
        .catch(() => null)
        .then((type) => lines.refused("sign-in", type ?? answered.get(uid) ?? "unknown", reason));
    },
    signedInByCode: (uid) => {
      if (elsewhere.has(uid)) elsewhere.set(uid, true);
    },
    close: () => store.close(),
  };
}

export { resourceMetadataUrl };

/**
 * THE OAUTH ERROR PAGE IN WORDS (WARM2, 16; Mike 12-03): what the library's error means for the person, first,
 * and what to do; the code itself second, small, with a Copy button (for support). The codes are the ones this
 * server's authorization endpoint can answer with a page (oidc-provider's `renderError`, when it can't send the
 * error back to the app); anything else gets the general line. One button: the setup steps.
 */
export const OAUTH_ERROR_WORDS: Readonly<Record<string, string>> = {
  invalid_client: "Your AI's connection to Counterparts is out of date. Remove Counterparts from your AI and add it again.",
  unauthorized_client: "Your AI's connection to Counterparts is out of date. Remove Counterparts from your AI and add it again.",
  invalid_client_metadata: "Your AI couldn't register with Counterparts. Remove Counterparts from your AI and add it again.",
  invalid_redirect_uri: "Your AI's connection to Counterparts is set up for a different address. Remove Counterparts from your AI and add it again.",
  invalid_request: "That sign-in was incomplete or has expired. Start connecting again from your AI.",
  invalid_scope: "Your AI asked for something Counterparts doesn't offer. Remove Counterparts from your AI and add it again.",
  invalid_target: "Your AI asked for something Counterparts doesn't offer. Remove Counterparts from your AI and add it again.",
  unsupported_response_type: "Your AI asked for something Counterparts doesn't offer. Remove Counterparts from your AI and add it again.",
  unsupported_response_mode: "Your AI asked for something Counterparts doesn't offer. Remove Counterparts from your AI and add it again.",
  access_denied: "The connection was cancelled. Start connecting again from your AI whenever you like.",
  login_required: "Your sign-in expired. Start connecting again from your AI.",
  interaction_required: "Your sign-in expired. Start connecting again from your AI.",
  consent_required: "Your sign-in expired. Start connecting again from your AI.",
  server_error: "Something went wrong on our side. Try again in a minute, from your AI.",
  temporarily_unavailable: "Something went wrong on our side. Try again in a minute, from your AI.",
};
export const OAUTH_ERROR_UNKNOWN_WORDS = `Connecting your AI didn't work. Start connecting again from your AI. If it keeps happening, copy the error below and send it to ${QUOTA_CONTACT}.`;

/**
 * A sign-in opened again after it finished (Back, a reload, "continue" pressed once the app has its answer), after it
 * expired, or in a browser that didn't start it (12-26): "That connection didn't work" told people who had just
 * connected that they hadn't. The server can't always tell which, so the page says how the person can.
 */
export const SIGN_IN_OVER = {
  heading: "This sign-in is already finished, or has expired",
  words: "Check your AI first: if it shows Counterparts as connected, you're done and can close this page. If not, start connecting again from your AI, and stay in the same browser until you're back there.",
} as const;

export function oauthErrorBody(nonce: string, out: { error: string; error_description?: string }, instead?: { readonly heading: string; readonly words: string }): string {
  const words = instead !== undefined ? instead.words : Object.prototype.hasOwnProperty.call(OAUTH_ERROR_WORDS, out.error) ? OAUTH_ERROR_WORDS[out.error]! : OAUTH_ERROR_UNKNOWN_WORDS;
  const code = `${out.error}${out.error_description === undefined ? "" : `: ${out.error_description}`}`;
  return `${foxHtml(nonce)}
<h1>${escapeHtml(instead?.heading ?? "That connection didn't work")}</h1>
<p>${escapeHtml(words)}</p>
<p><a class="cp-button" href="/account#setup">See the setup steps</a></p>
<p class="cp-err">Error: <span id="cp-err">${escapeHtml(code)}</span></p>
<button type="button" class="cp-copy" data-copy="cp-err">Copy the error</button>
<script nonce="${nonce}">${COPY_SCRIPT}</script>`;
}
