/**
 * The restore drill's client (docs/hosted/RUNBOOK.md, "The drill with the real
 * binary"): what a person's browser and claude.ai do against the drill
 * container, and the reads drill.sh needs from the drill bucket. drill.sh runs
 * one subcommand at a time:
 *
 *   ~/.bun/bin/bun hosted/drill/drill-client.ts <command> [args]
 *
 * Adapted from hosted/test/ops.test.ts (`Browser`, `connect`) and
 * delete.test.ts (connect from a signed-in browser, refresh). It runs from this
 * checkout, with hosted/'s own dependencies (bun install --cwd hosted); the
 * image it drives is built from a worktree at production's deployed commit.
 * Its own state (emails, invite codes, cookie jars, tokens, nonces) is the 0600
 * JSON file DRILL_STATE, in the drill's scratch directory, never in the
 * repository. It never prints a token, a cookie, an invite code, the KEK or
 * the R2 secret.
 *
 * Environment: DRILL_STATE (required), DRILL_AS (which signed-up user the browser,
 * OAuth and memory commands act as; default 1), DRILL_NAME (the container, for
 * `invite` and the SSE-C key file `ssec-check` reads), and for the bucket commands R2_ENDPOINT,
 * R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY.
 *
 * `smoke` checks the bucket helpers against the SSE-C stand-in, with no
 * network and no credentials: `DRILL_STATE=$(mktemp) bun hosted/drill/drill-client.ts smoke`.
 */
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";

import { AwsClient } from "aws4fetch";
import * as oauth from "oauth4webapi";

import { TENANT_DATABASES_BASE } from "../src/backup.js";
import { r2ObjectStore } from "../src/egress.js";
import { followRefresh, rpc, s3StandIn } from "../test/helpers.js";

const ORIGIN = "http://127.0.0.1:8080"; // exactly this: the token's audience is ORIGIN/mcp
const MCP = `${ORIGIN}/mcp`;
const CALLBACK = "https://claude.ai/api/mcp/auth_callback"; // read from Location, never fetched
const insecure = { [oauth.allowInsecureRequests]: true } as const;

class Failed extends Error {}
const fail = (expected: string, saw: string): never => {
  throw new Failed(`expected ${expected}; saw ${saw}`);
};
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

// ── state ─────────────────────────────────────────────────────────────────────

interface Tokens {
  clientId: string;
  access: string;
  refresh: string;
  issuedAt: number;
}
/** One bucket object as a listing shows it: its name, ETag, size and LastModified. */
interface Listed {
  key: string;
  etag: string;
  size: string;
  modified: string;
}
interface State {
  emails: string[];
  invites: string[];
  jars: Record<string, Record<string, string>>;
  /** User 1's tokens and session (steps 3-12); every other user's are under `users`. */
  oauth?: Tokens;
  session?: string;
  users?: Record<string, { oauth?: Tokens; session?: string }>;
  nonces: Record<string, string[]>;
  /** UP1's move-in steps: the export the CLI made, listings kept by name, and who moved in (how many memories). */
  moveInFile?: string;
  marks?: Record<string, Listed[]>;
  movedIn?: Record<string, number>;
}
const STATE = process.env["DRILL_STATE"] ?? fail("DRILL_STATE set", "nothing");
function load(): State {
  if (!existsSync(STATE) || statSync(STATE).size === 0) return { emails: [], invites: [], jars: {}, nonces: {} }; // mktemp's empty file is no state
  return JSON.parse(readFileSync(STATE, "utf8")) as State;
}
function save(s: State): void {
  writeFileSync(STATE, JSON.stringify(s), { mode: 0o600 });
  chmodSync(STATE, 0o600);
}

/**
 * WHICH PERSON a command acts as: DRILL_AS (default 1). User 1 is steps 3-12's; the
 * move-in steps (13-16) act as user 3, whose store holds only its starters.
 */
function who(): string {
  const n = process.env["DRILL_AS"] ?? "1";
  if (!/^[1-9]$/.test(n)) fail("DRILL_AS a user number 1-9", n);
  return n;
}
function tokensOf(s: State): Tokens | undefined {
  const n = who();
  return n === "1" ? s.oauth : s.users?.[n]?.oauth;
}
function setTokens(s: State, t: Tokens): void {
  const n = who();
  if (n === "1") s.oauth = t;
  else s.users = { ...s.users, [n]: { ...s.users?.[n], oauth: t } };
}
function sessionOf(s: State): string | undefined {
  const n = who();
  return n === "1" ? s.session : s.users?.[n]?.session;
}
function setSession(s: State, session: string): void {
  const n = who();
  if (n === "1") s.session = session;
  else s.users = { ...s.users, [n]: { ...s.users?.[n], session } };
}

// ── a browser (ops.test.ts) ───────────────────────────────────────────────────

class Browser {
  readonly jar: Map<string, string>;
  constructor(jar: Record<string, string> = {}) {
    this.jar = new Map(Object.entries(jar));
  }
  async go(target: string, init: RequestInit = {}, timeoutMs = 30_000): Promise<Response> {
    const url = new URL(target, ORIGIN);
    if (url.origin !== ORIGIN) fail(`a request to ${ORIGIN}`, `a request to ${url.origin}`);
    const headers = new Headers(init.headers);
    if (this.jar.size > 0) headers.set("cookie", [...this.jar].map(([k, v]) => `${k}=${v}`).join("; "));
    const res = await fetch(url, { ...init, headers, redirect: "manual", signal: AbortSignal.timeout(timeoutMs) });
    for (const raw of res.headers.getSetCookie()) {
      const parts = raw.split(";").map((p) => p.trim());
      const i = parts[0]!.indexOf("=");
      const k = parts[0]!.slice(0, i);
      const v = parts[0]!.slice(i + 1);
      if (v === "" || parts.some((p) => /^max-age=0$/i.test(p) || (/^expires=/i.test(p) && Date.parse(p.slice(8)) < Date.now()))) this.jar.delete(k);
      else this.jar.set(k, v);
    }
    return res;
  }
  async form(target: string, fields: Record<string, string>): Promise<Response> {
    return this.go(target, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields).toString() });
  }
}
const csrfOf = (html: string): string => /name="csrf" value="([^"]+)"/.exec(html)?.[1] ?? fail("a csrf field on the page", html.slice(0, 200));

// ── the person: invite, sign up ───────────────────────────────────────────────

function container(): string {
  return process.env["DRILL_NAME"] ?? fail("DRILL_NAME set", "nothing");
}

/** `invite` in the running container; the code goes to the state file, never to stdout. */
function invite(n: number): string {
  const out = spawnSync("docker", ["exec", container(), "node", "--import", "./src/adapters/node-hooks.mjs", "hosted/src/main.ts", "invite", "--note", `drill-${String(n)}`], { encoding: "utf8", timeout: 60_000 });
  const code = out.stdout.trim();
  if (out.status !== 0 || !/^\S{6,}$/.test(code)) fail("invite to exit 0 with a code on stdout", `exit ${String(out.status)}, stderr: ${out.stderr.trim().slice(0, 300)}`);
  const s = load();
  s.invites[n - 1] = code;
  save(s);
  return `invite ${String(n)} made (${String(code.length)} characters)`;
}

/** Sign-up through the magic link; the link is read from the container's log (MAIL=log), polled: the send isn't awaited. */
async function signup(n: number, log: string): Promise<string> {
  const s = load();
  const code = s.invites[n - 1] ?? fail(`invite ${String(n)} in the state file`, "none");
  const email = s.emails[n - 1] ?? `drill-${String(n)}-${randomBytes(4).toString("hex")}@example.com`;
  s.emails[n - 1] = email;
  save(s);
  const b = new Browser();
  const offset = readFileSync(log).length; // only an email sent from here on: a re-run must not reuse a spent link
  const page = await b.go("/login");
  if (page.status !== 200) fail("GET /login 200", String(page.status));
  const sent = await b.form("/login", { csrf: csrfOf(await page.text()), email, invite: code, tz: "America/Denver", next: "/account" });
  const sentText = await sent.text();
  if (sent.status !== 200 || !sentText.includes("Check your email")) fail('POST /login 200 "Check your email"', `${String(sent.status)} ${sentText.slice(0, 200)}`);
  const marker = `(MAIL=log) an email for ${email}`;
  let link: string | null = null;
  for (let i = 0; i < 40 && link === null; i++) {
    const text = readFileSync(log).subarray(offset).toString("utf8");
    const at = text.lastIndexOf(marker);
    if (at >= 0) link = /http:\/\/127\.0\.0\.1:8080\/login\/link\?token=\S+/.exec(text.slice(at))?.[0] ?? null;
    if (link === null) await sleep(500);
  }
  if (link === null) fail(`"${marker}" and a link in ${log} within 20 s`, "neither");
  // Opening the link spends nothing (11-25): its page's button, a POST, signs in.
  const opened = await b.go(link!);
  const openedText = await opened.text();
  if (opened.status !== 200) fail("the link's page 200", `${String(opened.status)} ${openedText.slice(0, 200)}`);
  const token = /name="token" value="([^"]+)"/.exec(openedText)?.[1] ?? fail("a token field on the link's page", openedText.slice(0, 200));
  const used = await b.form("/login/link", { csrf: csrfOf(openedText), token, next: "/account" });
  if (used.status !== 303 && used.status !== 302) fail("the link to redirect (303) with a session", `${String(used.status)} ${(await used.text()).slice(0, 200)}`);
  if (![...b.jar.keys()].some((k) => k.endsWith("cp_session"))) fail("a cp_session cookie after the link", [...b.jar.keys()].join(",") || "no cookies");
  const account = await b.go("/account");
  if (account.status !== 200) fail("GET /account 200 once signed in", String(account.status));
  s.jars[String(n)] = Object.fromEntries(b.jar);
  save(s);
  return `user ${String(n)} signed up (${email}); /login ${String(sent.status)}, link ${String(used.status)}, /account ${String(account.status)}`;
}

// ── claude.ai: OAuth from a signed-in browser (delete.test.ts#connect) ────────

async function discover(): Promise<{ as: oauth.AuthorizationServer; resource: string }> {
  const unauth = await rpc(MCP, "tools/list");
  if (unauth.status !== 401) fail("/mcp without a token: 401", String(unauth.status));
  const pointer = /resource_metadata="([^"]+)"/.exec(String(unauth.headers.get("www-authenticate")))?.[1] ?? fail("a resource_metadata pointer", String(unauth.headers.get("www-authenticate")));
  const prm = (await (await fetch(pointer)).json()) as { resource: string; authorization_servers: string[] };
  if (prm.resource !== MCP) fail(`resource ${MCP}`, prm.resource);
  const issuer = new URL(prm.authorization_servers[0]!);
  const as = await oauth.processDiscoveryResponse(issuer, await oauth.discoveryRequest(issuer, { algorithm: "oauth2", ...insecure }));
  return { as, resource: prm.resource };
}

async function connect(): Promise<string> {
  const s = load();
  const b = new Browser(s.jars[who()] ?? fail(`user ${who()}'s cookie jar in the state file`, "none"));
  const { as, resource } = await discover();
  const reg = await oauth.processDynamicClientRegistrationResponse(
    await oauth.dynamicClientRegistrationRequest(as, { redirect_uris: [CALLBACK], token_endpoint_auth_method: "none", client_name: "Claude", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] }, insecure),
  );
  const client: oauth.Client = { client_id: reg.client_id, token_endpoint_auth_method: "none" };
  const verifier = oauth.generateRandomCodeVerifier();
  const authz = new URL(as.authorization_endpoint!);
  authz.search = new URLSearchParams({ client_id: client.client_id, redirect_uri: CALLBACK, response_type: "code", scope: "memory", resource, code_challenge: await oauth.calculatePKCECodeChallenge(verifier), code_challenge_method: "S256", state: "drill" }).toString();
  let res = await b.go(authz.toString());
  let loc = new URL(res.headers.get("location") ?? fail("a redirect from /authorize", String(res.status)), ORIGIN);
  const allowPath = loc.pathname;
  res = await b.go(allowPath);
  if (res.status !== 200) fail("the Allow page 200 (the browser is signed in)", String(res.status));
  // Allow answers 200 with a meta refresh to the resume (GM1), which a browser follows.
  res = await followRefresh(b, await b.form(allowPath, { csrf: csrfOf(await res.text()), decision: "allow" }));
  for (let i = 0; i < 5 && res.status === 303; i++) {
    loc = new URL(res.headers.get("location")!, ORIGIN);
    if (loc.origin === "https://claude.ai") break;
    res = await b.go(loc.toString());
  }
  if (loc.origin + loc.pathname !== CALLBACK) fail(`a redirect to ${CALLBACK}`, `${String(res.status)} to ${loc.origin}${loc.pathname}`);
  const params = oauth.validateAuthResponse(as, client, loc, "drill");
  const tokens = await oauth.processAuthorizationCodeResponse(as, client, await oauth.authorizationCodeGrantRequest(as, client, oauth.None(), params, CALLBACK, verifier, { additionalParameters: { resource }, ...insecure }));
  if (tokens.refresh_token === undefined) fail("a refresh token", "none");
  setTokens(s, { clientId: client.client_id, access: tokens.access_token, refresh: tokens.refresh_token!, issuedAt: Date.now() });
  s.jars[who()] = Object.fromEntries(b.jar);
  save(s);
  return `OAuth${who() === "1" ? "" : ` (user ${who()})`}: DCR, PKCE, Allow, code exchanged; access token (expires_in ${String(tokens.expires_in)} s) and refresh token kept`;
}

async function refresh(): Promise<string> {
  const s = load();
  const o = tokensOf(s) ?? fail(`user ${who()}'s tokens in the state file`, "none");
  const { as } = await discover();
  const client: oauth.Client = { client_id: o.clientId, token_endpoint_auth_method: "none" };
  const res = await oauth.refreshTokenGrantRequest(as, client, oauth.None(), o.refresh, insecure);
  if (res.status !== 200) fail("the refresh grant 200", `${String(res.status)} ${(await res.clone().text()).slice(0, 200)}`);
  const next = await oauth.processRefreshTokenResponse(as, client, res);
  // Rotation (oauth.ts rotateRefreshToken): the old one is spent now, so the new one is kept at once.
  setTokens(s, { clientId: o.clientId, access: next.access_token, refresh: next.refresh_token ?? o.refresh, issuedAt: Date.now() });
  save(s);
  if (next.access_token === o.access) fail("a new access token", "the old one");
  return `refresh: 200, new access token${next.refresh_token !== undefined && next.refresh_token !== o.refresh ? ", refresh token rotated" : ", refresh token NOT rotated"}`;
}

// ── the memory tools ──────────────────────────────────────────────────────────

async function call(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const s = load();
  const o = tokensOf(s) ?? fail(`user ${who()}'s tokens in the state file`, "none");
  const out = await rpc(MCP, "tools/call", { name, arguments: args }, { authorization: `Bearer ${o.access}` });
  if (out.status !== 200) fail(`tools/call ${name}: HTTP 200`, `HTTP ${String(out.status)} ${JSON.stringify(out.body).slice(0, 300)}`);
  const result = (out.body["result"] as Record<string, unknown> | undefined) ?? fail(`tools/call ${name}: a result`, JSON.stringify(out.body).slice(0, 300));
  if (result["isError"] === true) fail(`tools/call ${name}: no error`, JSON.stringify(result).slice(0, 300));
  return result;
}

async function wake(): Promise<string> {
  const r = await call("wake", {});
  const session = (r["structuredContent"] as { session?: unknown } | undefined)?.session;
  if (typeof session !== "string" || session.length === 0) fail("wake to return a session", JSON.stringify(r).slice(0, 300));
  const s = load();
  setSession(s, session as string);
  save(s);
  return `wake: 200, session ${(session as string).slice(0, 6)}…`;
}

/**
 * The memory each label leaves: its own sentence (the same words under two labels are
 * near-duplicates, and recall shows one of them), the nonce near the front (recall's
 * answer lines are cut short). Recall asks each label's question, never the nonce.
 */
const MEMORIES: Record<string, { words: string; question: string }> = {
  A: { words: "the brass lantern hangs on the hook in the north shed", question: "where does the brass lantern hang" },
  B: { words: "the spare canoe paddles lean behind the boathouse door", question: "where are the spare canoe paddles" },
  C: { words: "the copper kettle sits on the second shelf of the pantry", question: "where is the copper kettle" },
  // UP1's move-in (steps 13-16): M and N written on a local store by the CLI and moved in; D remembered online after.
  M: { words: "the grey heron nests in the reeds by the mill pond every April", question: "where does the grey heron nest" },
  N: { words: "the pottery kiln is built from firebrick salvaged from the old mill", question: "what is the pottery kiln built from" },
  D: { words: "the blue rowboat is tied at the far end of the east dock", question: "where is the blue rowboat tied" },
};
const memory = (label: string): { words: string; question: string } => MEMORIES[label] ?? fail("a label A, B, C, M, N or D", label);
const sentence = (label: string, nonce: string): string => `Drill memory ${label}, tag ${nonce}: ${memory(label).words}.`;
const newNonce = (label: string): string => `drill${label.toLowerCase()}${randomBytes(5).toString("hex")}`;

async function remember(label: string): Promise<string> {
  const s = load();
  const session = sessionOf(s) ?? fail("a session from wake", "none");
  const nonce = newNonce(label);
  await call("remember", { session, text: sentence(label, nonce) });
  // Every nonce a label was given: a re-run step remembers the same sentence again, and
  // recall may show the earlier copy of what is then a near-duplicate.
  s.nonces[label] = [...(s.nonces[label] ?? []), nonce];
  save(s);
  return `remember ${label}: 200 (nonce ${nonce})`;
}

/**
 * Recall each label by its own question. "A" passes on any nonce A was given (a re-run
 * step remembers it again). "B!" asks for B's NEWEST nonce only, and says "NOT found"
 * instead of failing: drill.sh records that as a finding (the write before the stop).
 */
async function recall(labels: string[]): Promise<string> {
  await wake();
  const s = load();
  const found: string[] = [];
  for (const raw of labels) {
    const newest = raw.endsWith("!");
    const l = newest ? raw.slice(0, -1) : raw;
    const r = await call("recall", { session: sessionOf(s), question: memory(l).question, mode: "facts" });
    const text = JSON.stringify(r);
    const mine = s.nonces[l] ?? fail(`a nonce for ${l} in the state file`, "none");
    if (newest) {
      const last = mine.at(-1)!;
      const earlier = mine.slice(0, -1).filter((n) => text.includes(n));
      found.push(text.includes(last) ? `${l} newest (${last}) found` : `${l} newest (${last}) NOT found${earlier.length > 0 ? ` (an earlier attempt's ${earlier.join(", ")} was)` : ""}`);
      continue;
    }
    const hit = [...mine].reverse().find((n) => text.includes(n));
    if (hit === undefined) fail(`recall "${memory(l).question}" to return ${l} (${mine.join(" or ")})`, text.slice(0, 600));
    found.push(`${l} (${hit!}${hit === mine.at(-1) ? "" : ", an earlier attempt's: the step was re-run"}) found`);
  }
  return `recall: ${found.join(", ")}`;
}

/** Minutes since the access token was issued (step 10 says an expired token is time, not the restore). */
function tokenAge(): string {
  const o = tokensOf(load()) ?? fail(`user ${who()}'s tokens in the state file`, "none");
  return String(Math.floor((Date.now() - o.issuedAt) / 60_000));
}

// ── the drill bucket ──────────────────────────────────────────────────────────

interface R2 {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}
function r2FromEnv(): R2 {
  const need = (k: string): string => process.env[k] ?? fail(`${k} set (drill.sh reads ~/.config/counterparts-drill.env)`, "nothing");
  const r = { endpoint: need("R2_ENDPOINT").replace(/\/+$/, ""), bucket: need("R2_BUCKET"), accessKeyId: need("R2_ACCESS_KEY_ID"), secretAccessKey: need("R2_SECRET_ACCESS_KEY") };
  if (r.bucket !== "counterparts-drill") fail("R2_BUCKET=counterparts-drill (never the production bucket)", r.bucket);
  return r;
}
const store = (r: R2): ReturnType<typeof r2ObjectStore> => r2ObjectStore({ ...r, timeoutMs: 30_000 });

/** The highest maxTXID among `<prefix><4-hex level>/<16 hex>-<16 hex>.ltx` (Litestream 0.5.17, ltx v0.5.2's FormatFilename); 0n for none. */
function maxTxid(keys: string[], prefix: string): bigint {
  let max = 0n;
  for (const k of keys) {
    if (!k.startsWith(prefix)) continue;
    const m = /^[0-9a-f]{4}\/([0-9a-f]{16})-([0-9a-f]{16})\.ltx$/.exec(k.slice(prefix.length));
    if (m !== null && BigInt(`0x${m[2]!}`) > max) max = BigInt(`0x${m[2]!}`);
  }
  return max;
}

async function txid(r: R2, prefix: string): Promise<bigint> {
  return maxTxid(await store(r).list(prefix), prefix);
}

/** Until the highest maxTXID under `prefix` is above `baseline`; prints it. On timeout, the listing (the diagnostic drill.sh adds Litestream's own view to). */
async function waitTxid(r: R2, prefix: string, baseline: bigint, seconds: number): Promise<string> {
  const until = Date.now() + seconds * 1000;
  const started = Date.now();
  for (;;) {
    const keys = await store(r).list(prefix);
    const now = maxTxid(keys, prefix);
    if (now > baseline) return `${now.toString()} (from ${baseline.toString()}, ${((Date.now() - started) / 1000).toFixed(1)} s)`;
    if (Date.now() > until) fail(`maxTXID under ${prefix} above ${baseline.toString()} within ${String(seconds)} s`, `${now.toString()}; ${String(keys.length)} objects: ${keys.slice(-8).join(" ")}`);
    await sleep(1000);
  }
}

/** Until the highest maxTXID under `prefix` holds still for 6 s (a baseline no write in flight will lift). */
async function settle(r: R2, prefix: string, seconds = 60): Promise<string> {
  const until = Date.now() + seconds * 1000;
  let last = await txid(r, prefix);
  let since = Date.now();
  for (;;) {
    await sleep(2000);
    const now = await txid(r, prefix);
    if (now !== last) {
      last = now;
      since = Date.now();
    } else if (Date.now() - since >= 6000) return last.toString();
    if (Date.now() > until) fail(`maxTXID under ${prefix} to hold still within ${String(seconds)} s`, `still moving at ${now.toString()}`);
  }
}

/** Everything in the bucket deleted, and the listing then empty. */
async function empty(r: R2): Promise<string> {
  const st = store(r);
  const keys = await st.list("");
  for (const k of keys) await st.delete(k);
  const left = await st.list("");
  if (left.length > 0) fail("an empty bucket after deleting", `${String(left.length)} objects left`);
  return `bucket emptied: ${String(keys.length)} objects deleted, listing now empty`;
}

type FetchFn = (req: Request) => Promise<Response>;
const aws = (r: R2): AwsClient => new AwsClient({ accessKeyId: r.accessKeyId, secretAccessKey: r.secretAccessKey, service: "s3", region: "auto" });
const objectUrl = (r: R2, key: string): string => `${r.endpoint}/${encodeURIComponent(r.bucket)}/${key.split("/").map(encodeURIComponent).join("/")}`;
const xmlText = (s: string): string => s.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&apos;/g, "'").replace(/&amp;/g, "&");

/** ListObjectsV2 with each object's ETag, Size and LastModified (r2ObjectStore.list keeps the keys only). */
async function listDetailed(r: R2, prefix: string, fetchFn: FetchFn = fetch): Promise<Listed[]> {
  const out: Listed[] = [];
  let token: string | null = null;
  for (let page = 0; page < 1000; page++) {
    const q = new URLSearchParams({ "list-type": "2", prefix, ...(token === null ? {} : { "continuation-token": token }) });
    const res = await fetchFn(await aws(r).sign(`${r.endpoint}/${encodeURIComponent(r.bucket)}?${q.toString()}`, { method: "GET", signal: AbortSignal.timeout(30_000) }));
    const xml = await res.text();
    if (res.status !== 200) fail("LIST 200", `${String(res.status)} ${xml.slice(0, 200)}`);
    for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
      const field = (name: string): string => xmlText(new RegExp(`<${name}>([^<]*)</${name}>`).exec(m[1]!)?.[1] ?? "");
      out.push({ key: field("Key"), etag: field("ETag"), size: field("Size"), modified: field("LastModified") });
    }
    token = /<IsTruncated>true<\/IsTruncated>/.test(xml) ? xmlText(/<NextContinuationToken>([^<]*)<\/NextContinuationToken>/.exec(xml)?.[1] ?? "") : null;
    if (token === null || token.length === 0) break;
  }
  return out;
}

/**
 * "Unchanged" = the same fingerprint: every key with its ETag and Size, and the sha256
 * of each plain keys/* body (an overwritten keys/control.sealed changes it even where
 * a listing carries no ETag).
 */
async function snapshot(r: R2, fetchFn: FetchFn = fetch): Promise<string> {
  const objects = (await listDetailed(r, "", fetchFn)).sort((x, y) => (x.key < y.key ? -1 : 1));
  const h = createHash("sha256");
  for (const o of objects) {
    h.update(`${o.key}\t${o.etag}\t${o.size}\n`);
    if (o.key.startsWith("keys/")) {
      const res = await fetchFn(await aws(r).sign(objectUrl(r, o.key), { method: "GET", signal: AbortSignal.timeout(30_000) }));
      const body = Buffer.from(await res.arrayBuffer());
      if (res.status !== 200) fail(`GET ${o.key}: 200`, String(res.status));
      h.update(`${o.key}\t${createHash("sha256").update(body).digest("hex")}\n`);
    }
  }
  return `${String(objects.length)} objects, fingerprint ${h.digest("hex").slice(0, 12)}`;
}

/** A store's SSE-C key, read from its key file in the running container: held in memory, never printed. */
function containerKey(storeId: string): string {
  if (!/^[0-9a-f]{32}$/.test(storeId)) fail("a store id (32 hex)", storeId);
  const out = spawnSync("docker", ["exec", container(), "cat", `/data/tenants/${storeId}/litestream.key`], { encoding: "utf8", timeout: 30_000 });
  const key = out.stdout.trim();
  if (out.status !== 0 || Buffer.from(key, "base64").length !== 32) fail(`the store's litestream.key in ${container()} (32 bytes, base64)`, `exit ${String(out.status)}`);
  return key;
}

/**
 * SSE-C. Every replica object (tenants/, control/): a plain signed GET, no customer key,
 * answers one and the same 4xx (a thrown fetch, a 5xx, a 200 or a 404 fails). Positive
 * controls: the plain keys/control.sealed answers 200, and one of the store's own
 * objects answers 200 WITH its key.
 */
async function ssecCheck(r: R2, storeId: string, keyOf: (id: string) => string, fetchFn: FetchFn = fetch): Promise<string> {
  const get = async (key: string, headers: Record<string, string> = {}): Promise<{ status: number; code: string }> => {
    try {
      const res = await fetchFn(await aws(r).sign(objectUrl(r, key), { method: "GET", headers, signal: AbortSignal.timeout(30_000) }));
      const body = Buffer.from(await res.arrayBuffer()).toString("utf8");
      return { status: res.status, code: /<Code>([^<]*)<\/Code>/.exec(body)?.[1] ?? (res.status === 200 ? "" : body.slice(0, 40).replace(/\s+/g, " ")) };
    } catch (err) {
      return { status: 0, code: err instanceof Error ? err.message.slice(0, 80) : String(err) };
    }
  };
  const keys = [...(await listDetailed(r, "tenants/", fetchFn)), ...(await listDetailed(r, "control/", fetchFn))].map((o) => o.key);
  if (keys.length === 0) fail("tenants/ and control/ objects to check", "none");
  const tally = new Map<string, number>();
  const bad: string[] = [];
  for (const k of keys) {
    const { status, code } = await get(k);
    const t = `${String(status)} ${code}`;
    tally.set(t, (tally.get(t) ?? 0) + 1);
    if (status < 400 || status >= 500 || status === 404) bad.push(`${k}: ${t}`);
  }
  const seen = [...tally].map(([t, n]) => `${t} ×${String(n)}`).join("; ");
  if (bad.length > 0) fail("every plain GET of a replica object refused with a 4xx (not 0, not 5xx, not 200, not 404)", `${bad.slice(0, 5).join("; ")} (all: ${seen})`);
  if (new Set([...tally.keys()].map((t) => t.split(" ")[0])).size !== 1) fail("one and the same 4xx for every replica object", seen);
  const control = await get("keys/control.sealed");
  if (control.status !== 200) fail("plain GET of keys/control.sealed: 200 (positive control)", `${String(control.status)} ${control.code}`);
  const own = keys.find((k) => k.startsWith(`tenants/${storeId}/`)) ?? fail(`an object under tenants/${storeId}/`, "none");
  const sse = keyOf(storeId);
  const withKey = await get(own, {
    "x-amz-server-side-encryption-customer-algorithm": "AES256",
    "x-amz-server-side-encryption-customer-key": sse,
    "x-amz-server-side-encryption-customer-key-md5": createHash("md5").update(Buffer.from(sse, "base64")).digest("base64"),
  });
  if (withKey.status !== 200) fail(`GET of ${own.split("/").slice(2).join("/")} WITH the store's SSE-C key: 200`, `${String(withKey.status)} ${withKey.code}`);
  return `SSE-C: ${String(keys.length)} tenants/+control/ objects, plain GET answered ${seen}; keys/control.sealed answered 200; the store's ${own.split("/").slice(2).join("/")} WITH its key answered 200`;
}

/**
 * WB1: every key object in the bucket is SEALED to the recovery key (`s1.<16 hex
 * fingerprint>.…`, the fingerprint the one this run made), none is a KEK-wrapped
 * `w1.` value or a `.wrapped` object, and none holds the store's SSE-C key.
 */
async function sealedCheck(r: R2, storeId: string, fingerprint: string, keyOf: (id: string) => string): Promise<string> {
  if (!/^[0-9a-f]{16}$/.test(fingerprint)) fail("a recovery key fingerprint (16 hex)", fingerprint);
  const names = await store(r).list("keys/");
  if (names.length === 0) fail("key objects under keys/", "none");
  const sse = keyOf(storeId);
  for (const name of names) {
    if (!name.endsWith(".sealed")) fail("every key object keys/<id>.sealed", name.replace(/[0-9a-f]{32}/, "<id>"));
    const body = (await store(r).get(name)) ?? fail(`GET ${name}`, "none");
    if (!body.startsWith(`s1.${fingerprint}.`)) fail(`${name.replace(/[0-9a-f]{32}/, "<id>")} sealed to recovery key ${fingerprint}`, body.slice(0, 20));
    if (body.includes(sse) || body.includes(Buffer.from(sse, "base64").toString("base64url"))) fail("no key object holding the store's SSE-C key", name.replace(/[0-9a-f]{32}/, "<id>"));
  }
  return `sealed: ${String(names.length)} key objects, every one keys/<id>.sealed, sealed to recovery key ${fingerprint}; none holds the store's SSE-C key`;
}

// ── UP1: a local memory moved in (steps 13-16) ────────────────────────────────

/**
 * A SMALL LOCAL STORE MADE BY THE CLI, and its `export --move-up` file: the CLI from
 * `root` (the worktree the image is built from, so the file's schema and version are the
 * image's own), run with a HOME of its own and an explicit `--dir` inside `dir`, which
 * is made fresh. M and N are written with `note`; their nonces go to the state file.
 */
function localStore(root: string, dir: string): string {
  const s = load();
  const done = s.movedIn?.[who()];
  if (done !== undefined && s.moveInFile !== undefined) return `local store: user ${who()} already moved in (${String(done)} memories); not made again`;
  if (!isAbsolute(dir) || /\/\.(counterparts|bansai|claude-engram)(\/|$)/.test(dir)) fail("an absolute scratch directory for the local store, never a live store", dir);
  const cli = join(root, "src", "adapters", "cli", "bin", "counterparts.ts");
  if (!existsSync(cli)) fail(`the CLI at ${cli}`, "no such file");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, "home"), { recursive: true, mode: 0o700 });
  const storeDir = join(dir, "store");
  const env = { PATH: process.env["PATH"] ?? "/usr/bin:/bin", HOME: join(dir, "home"), TMPDIR: dir, TZ: "UTC", COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1" };
  const run = (args: string[]): string => {
    const out = spawnSync(process.execPath, [cli, ...args], { cwd: dir, env, encoding: "utf8", timeout: 120_000 });
    if (out.status !== 0) fail(`counterparts ${args[0]!} to exit 0`, `exit ${String(out.status)}: ${(out.stderr || out.stdout).trim().slice(-300)}`);
    return out.stdout;
  };
  run(["init", "--dir", storeDir]);
  const nonces: string[] = [];
  for (const label of ["M", "N"]) {
    const nonce = newNonce(label);
    run(["note", "--dir", storeDir, sentence(label, nonce)]);
    s.nonces[label] = [...(s.nonces[label] ?? []), nonce];
    nonces.push(`${label} ${nonce}`);
  }
  run(["export", "--dir", storeDir, "--move-up", join(dir, "up", "mine")]);
  const file = join(dir, "up", "mine.sqlite.gz");
  if (!existsSync(file)) fail(`export --move-up to write ${file}`, "no file");
  s.moveInFile = file;
  save(s);
  return `local store made by the CLI from ${root}: init, note ${nonces.join(", note ")}; export --move-up: ${String(statSync(file).size)} bytes`;
}

/**
 * THE ACCOUNT PAGE'S "Bring your local memory", as its script sends it: the signed-in
 * browser reads the page's token, then POSTs the file itself (application/octet-stream,
 * the token in X-CSRF-Token, our Origin). A move-in that already happened isn't sent
 * again (a re-run would be refused as not empty, and the door allows six tries an hour).
 */
async function moveIn(): Promise<string> {
  const s = load();
  const done = s.movedIn?.[who()];
  if (done !== undefined) return `move-in: user ${who()} already moved in (${String(done)} memories); not sent again`;
  const file = s.moveInFile ?? fail("the export file from local-store in the state file", "none");
  const b = new Browser(s.jars[who()] ?? fail(`user ${who()}'s cookie jar in the state file`, "none"));
  const page = await b.go("/account");
  const html = await page.text();
  if (page.status !== 200) fail("GET /account 200", String(page.status));
  if (!html.includes('id="cp-move-in"')) fail('the account page\'s "Bring your local memory" form (MOVE_IN=1 in this container)', "no such form");
  const token = /data-csrf="([^"]+)"/.exec(html)?.[1] ?? fail("the form's data-csrf", "none");
  const bytes = readFileSync(file);
  // Staging, the sidecar's pause and resume, and the first open all happen inside this one request.
  const res = await b.go("/account/import", { method: "POST", headers: { origin: ORIGIN, "content-type": "application/octet-stream", "x-csrf-token": token }, body: new Uint8Array(bytes) }, 6 * 60_000);
  const text = await res.text();
  let body: Record<string, unknown> = {};
  try {
    body = JSON.parse(text) as Record<string, unknown>;
  } catch {
    body = { words: text.slice(0, 200) };
  }
  if (res.status !== 200 || body["ok"] !== true) fail("POST /account/import: 200, ok", `${String(res.status)} ${String(body["words"])}`);
  const memories = body["memories"];
  if (typeof memories !== "number" || memories < 2) fail("at least the 2 memories the local store holds moved in", String(memories));
  s.movedIn = { ...s.movedIn, [who()]: memories as number };
  s.jars[who()] = Object.fromEntries(b.jar);
  save(s);
  return `move-in through the account page (user ${who()}): POST /account/import, ${String(bytes.length)} bytes, 200, ${String(memories)} memories ("${String(body["words"]).slice(0, 60)}…")`;
}

const LTX = /^([0-9a-f]{4})\/([0-9a-f]{16})-([0-9a-f]{16})\.ltx$/;
const sameObject = (a: Listed, b: Listed): boolean => a.key === b.key && a.etag === b.etag && a.size === b.size && a.modified === b.modified;

/**
 * ONE STORE'S REPLICA BEFORE AND AFTER ITS DATABASE WAS REPLACED. Under the store's
 * prefix, the host databases' replicas (`<prefix>host/`) are left by design; everything
 * else is the store database's own. An old object is LEFT if one with the same key,
 * ETag, size and LastModified is still listed: Litestream 0.5 has no generations, and
 * a new series reuses the old one's names from TXID 1 (a listing with no ETag or date,
 * like the test stand-in's, reads a reused name as left: it fails safe).
 */
function compareReplica(before: Listed[], after: Listed[], prefix: string): { left: Listed[]; fresh: Listed[]; ltx: { level: string; min: bigint; max: bigint }[]; reused: number; hostBefore: number; hostKept: number; hostAfter: number } {
  const host = `${prefix}${TENANT_DATABASES_BASE}/`;
  const own = (o: Listed): boolean => o.key.startsWith(prefix) && !o.key.startsWith(host);
  const storeBefore = before.filter(own);
  const storeAfter = after.filter(own);
  const left = storeBefore.filter((b) => storeAfter.some((a) => sameObject(a, b)));
  const fresh = storeAfter.filter((a) => !storeBefore.some((b) => sameObject(a, b)));
  const ltx: { level: string; min: bigint; max: bigint }[] = [];
  for (const o of fresh) {
    const m = LTX.exec(o.key.slice(prefix.length));
    if (m !== null) ltx.push({ level: m[1]!, min: BigInt(`0x${m[2]!}`), max: BigInt(`0x${m[3]!}`) });
  }
  const hostOld = before.filter((o) => o.key.startsWith(host));
  const hostNew = after.filter((o) => o.key.startsWith(host));
  return {
    left,
    fresh,
    ltx,
    reused: fresh.filter((a) => storeBefore.some((b) => b.key === a.key)).length,
    hostBefore: hostOld.length,
    hostKept: hostOld.filter((b) => hostNew.some((a) => sameObject(a, b))).length,
    hostAfter: hostNew.length,
  };
}

/** A listing kept by name in the state file, to compare with later (`r2-fresh`). */
async function mark(r: R2, name: string, prefix: string): Promise<string> {
  const kept = load().marks?.[name];
  // The FIRST listing under a name stays: a re-run after the swap (even one whose client died) must compare with the old replica, never the new one.
  if (kept !== undefined) return `${name}: kept from an earlier attempt (${String(kept.length)} objects); not listed again`;
  const objects = await listDetailed(r, prefix);
  const c = compareReplica(objects, [], prefix);
  const own = objects.length - c.hostBefore;
  if (own < 1) fail(`at least one object of the store database's own replica under ${prefix} to mark`, `${String(own)} (${String(objects.length)} objects in all)`);
  const s = load();
  s.marks = { ...s.marks, [name]: objects };
  save(s);
  return `${name}: ${String(objects.length)} objects under ${prefix} (${String(own)} the store database's own, maxTXID ${maxTxid(objects.map((o) => o.key), prefix).toString()}; ${String(c.hostBefore)} under ${TENANT_DATABASES_BASE}/)`;
}

/**
 * Until the store database's replica is a NEW one: nothing of the marked listing's own
 * objects left, and new LTX objects present. Then what it is, what went and what stayed.
 */
async function replicaFresh(r: R2, name: string, prefix: string, seconds: number): Promise<string> {
  const before = load().marks?.[name] ?? fail(`a listing marked ${name} in the state file`, "none");
  const own = before.length - compareReplica(before, [], prefix).hostBefore;
  const until = Date.now() + seconds * 1000;
  const started = Date.now();
  for (;;) {
    const after = await listDetailed(r, prefix);
    const c = compareReplica(before, after, prefix);
    if (c.left.length === 0 && c.ltx.length > 0) {
      const min = c.ltx.reduce((m, x) => (x.min < m ? x.min : m), c.ltx[0]!.min);
      const max = c.ltx.reduce((m, x) => (x.max > m ? x.max : m), 0n);
      const levels = [...new Set(c.ltx.map((x) => x.level))].sort().join(", ");
      const other = c.fresh.length - c.ltx.length;
      return [
        `new replica after ${((Date.now() - started) / 1000).toFixed(1)} s: ${String(c.ltx.length)} LTX objects (level ${levels}), TXIDs ${min.toString()}-${max.toString()}${min === 1n ? ", a new series from TXID 1" : `, NOT from TXID 1 (min ${min.toString()})`}${other > 0 ? `; ${String(other)} other new objects` : ""}`,
        `old replica: ${String(own)} objects of the store database's own before, 0 left${c.reused > 0 ? ` (${String(c.reused)} of their names reused by the new series, with new contents)` : ""}`,
        c.hostBefore === 0 && c.hostAfter === 0
          ? `nothing under ${TENANT_DATABASES_BASE}/ before or after (the drill runs no host databases: their replicas are not exercised here)`
          : `kept by design: ${String(c.hostKept)} of ${String(c.hostBefore)} objects under ${TENANT_DATABASES_BASE}/ unchanged (${String(c.hostAfter)} now: the host databases' own replicas)`,
      ].join("; ");
    }
    if (Date.now() > until) fail(`under ${prefix}, nothing of the old replica left and a new LTX series within ${String(seconds)} s`, `${String(c.left.length)} old objects left (${c.left.slice(0, 4).map((o) => o.key.slice(prefix.length)).join(" ")}), ${String(c.ltx.length)} new LTX objects`);
    await sleep(1000);
  }
}

/** The bucket helpers against the SSE-C stand-in from hosted/test/helpers.ts: no network, no credentials. */
async function smoke(): Promise<string> {
  const s3 = await s3StandIn();
  try {
    const r: R2 = { endpoint: s3.base, bucket: "bkt", accessKeyId: "smoke-id", secretAccessKey: randomBytes(20).toString("hex") };
    const lines: string[] = [];
    const eq = (what: string, got: string, want: string): void => {
      if (got !== want) fail(`${what}: ${want}`, got);
      lines.push(`${what}: ${got}`);
    };
    eq("empty listing", JSON.stringify(await store(r).list("")), "[]");
    eq("empty maxTXID", (await txid(r, "tenants/abc/")).toString(), "0");
    eq("empty snapshot", await snapshot(r), `0 objects, fingerprint ${createHash("sha256").digest("hex").slice(0, 12)}`);
    const storeKey = randomBytes(32).toString("base64");
    const sse = { "x-amz-server-side-encryption-customer-algorithm": "AES256", "x-amz-server-side-encryption-customer-key": storeKey };
    const put = async (key: string, headers: Record<string, string> = {}, body = "x"): Promise<void> => {
      const res = await fetch(`${s3.base}/bkt/${key}`, { method: "PUT", headers, body });
      if (!res.ok) fail(`PUT ${key} to the stand-in`, String(res.status));
    };
    await put("tenants/abc/0000/0000000000000001-0000000000000003.ltx", sse);
    await put("tenants/abc/0001/0000000000000001-000000000000000a.ltx", sse);
    await put("tenants/abc/0000/not-an-ltx-file", sse);
    await put("tenants/abcd/0000/00000000000000ff-00000000000000ff.ltx", sse); // another store whose id shares the prefix
    await put("control/accounts.sqlite/0000/0000000000000001-0000000000000002.ltx", sse);
    await put("keys/control.sealed");
    eq("maxTXID across levels, one store", (await txid(r, "tenants/abc/")).toString(), "10");
    eq("maxTXID, control prefix", (await txid(r, "control/accounts.sqlite/")).toString(), "2");
    eq("wait sees a rise", (await waitTxid(r, "tenants/abc/", 3n, 5)).split(" ")[0]!, "10");
    let timedOut = "no";
    await waitTxid(r, "tenants/abc/", 10n, 2).catch((e: unknown) => {
      timedOut = e instanceof Failed ? "yes" : String(e);
    });
    eq("wait times out with no rise", timedOut, "yes");
    eq("settle", await settle(r, "tenants/abc/", 20), "10");
    const failsWith = async (what: string, run: () => Promise<unknown>): Promise<void> => {
      let caught = "no";
      await run().catch((e: unknown) => {
        caught = e instanceof Failed ? "yes" : String(e);
      });
      eq(what, caught, "yes");
    };
    const key = (): string => storeKey;
    lines.push(await ssecCheck(r, "abc", key));
    await failsWith("ssec-check fails when the store's own key is wrong", () => ssecCheck(r, "abc", () => randomBytes(32).toString("base64")));
    await failsWith("ssec-check fails on a thrown fetch (status 0)", () => ssecCheck(r, "abc", key, async (req) => (new URL(req.url).pathname.endsWith(".ltx") ? Promise.reject(new Error("connection reset")) : fetch(req))));
    s3.fault = ({ key: k }) => (k === "tenants/abc/0001/0000000000000001-000000000000000a.ltx" ? 503 : null);
    await failsWith("ssec-check fails on a 5xx", () => ssecCheck(r, "abc", key));
    s3.fault = null;
    const before = await snapshot(r);
    await put("keys/control.sealed", {}, "y"); // the same key, another body: an overwrite
    const after = await snapshot(r);
    eq("snapshot catches an overwritten keys/control.sealed", String(before !== after && before.split(",")[0] === after.split(",")[0]), "true");
    await put("tenants/abc/0000/0000000000000004-0000000000000004.ltx"); // a replica object put WITHOUT SSE-C
    await failsWith("ssec-check fails on a plain replica object", () => ssecCheck(r, "abc", key));
    lines.push(await empty(r));
    eq("listing after empty", JSON.stringify(await store(r).list("")), "[]");
    // UP1: a replica replaced. Pure first (ETags and dates, as SeaweedFS and R2 list them), then through the stand-in.
    const P = "tenants/abc/";
    const o = (key: string, etag: string, modified = "2026-12-04T10:00:00.000Z", size = "10"): Listed => ({ key: `${P}${key}`, etag, size, modified });
    const old = [o("0000/0000000000000001-0000000000000003.ltx", "e1"), o("0001/0000000000000001-000000000000000a.ltx", "e2"), o("host/x/0000/0000000000000001-0000000000000001.ltx", "h1")];
    let cmp = compareReplica(old, [o("0000/0000000000000001-0000000000000001.ltx", "e9", "2026-12-04T10:05:00.000Z"), old[2]!], P);
    eq("replaced: nothing left, one new LTX from 1, the host replica kept", `${String(cmp.left.length)} ${String(cmp.ltx.length)} ${cmp.ltx[0]!.min.toString()} ${String(cmp.reused)} ${String(cmp.hostKept)}`, "0 1 1 0 1");
    cmp = compareReplica(old, [o("0000/0000000000000001-0000000000000003.ltx", "e7", "2026-12-04T10:05:00.000Z")], P);
    eq("replaced: a reused name with new contents is new, not left", `${String(cmp.left.length)} ${String(cmp.reused)} ${String(cmp.hostKept)}`, "0 1 0");
    cmp = compareReplica(old, [old[1]!, o("0000/0000000000000001-0000000000000001.ltx", "e9", "2026-12-04T10:05:00.000Z")], P);
    eq("replaced: an old object still listed is left", `${String(cmp.left.length)} ${cmp.left[0]!.key.slice(P.length, P.length + 4)}`, "1 0001");
    await put("tenants/abc/0000/0000000000000001-0000000000000003.ltx", sse);
    await put("tenants/abc/host/x/0000/0000000000000001-0000000000000001.ltx", sse);
    await failsWith("mark refuses a listing with none of the store's own objects", () => mark(r, "smoke-empty", "tenants/none/"));
    eq("mark", (await mark(r, "smoke", P)).split(":")[1]!.trim().split(" ")[0]!, "2");
    eq("mark keeps its first listing", String((await mark(r, "smoke", P)).includes("kept from an earlier attempt")), "true");
    await failsWith("r2-fresh times out while the old replica is still there", () => replicaFresh(r, "smoke", P, 1));
    await store(r).delete("tenants/abc/0000/0000000000000001-0000000000000003.ltx");
    await put("tenants/abc/0000/0000000000000001-0000000000000002.ltx", sse);
    lines.push(await replicaFresh(r, "smoke", P, 5));
    lines.push(await empty(r));
    return lines.map((l) => `smoke ok: ${l}`).join("\n");
  } finally {
    await s3.close();
  }
}

// ── the command line ──────────────────────────────────────────────────────────

async function main(argv: string[]): Promise<string> {
  const [cmd, ...a] = argv;
  switch (cmd) {
    case "invite":
      return invite(Number(a[0]));
    case "signup":
      return signup(Number(a[0]), a[1] ?? fail("signup <n> <log>", "no log"));
    case "oauth":
      return connect();
    case "refresh":
      return refresh();
    case "wake":
      return wake();
    case "remember":
      return remember(a[0] ?? fail("remember <label>", "no label"));
    case "recall":
      return recall(a);
    case "token-age":
      return tokenAge();
    case "r2-list":
      return (await store(r2FromEnv()).list(a[0] ?? "")).join("\n");
    case "r2-txid":
      return (await txid(r2FromEnv(), a[0] ?? fail("r2-txid <prefix>", "none"))).toString();
    case "r2-wait":
      return waitTxid(r2FromEnv(), a[0] ?? fail("r2-wait <prefix> <baseline> <s>", "none"), BigInt(a[1] ?? "0"), Number(a[2] ?? "60"));
    case "r2-settle":
      return settle(r2FromEnv(), a[0] ?? fail("r2-settle <prefix>", "none"));
    case "r2-empty":
      return empty(r2FromEnv());
    case "r2-snapshot":
      return snapshot(r2FromEnv());
    case "ssec-check":
      return ssecCheck(r2FromEnv(), a[0] ?? fail("ssec-check <storeId>", "none"), containerKey);
    case "sealed-check":
      return sealedCheck(r2FromEnv(), a[0] ?? fail("sealed-check <storeId> <fingerprint>", "none"), a[1] ?? fail("sealed-check <storeId> <fingerprint>", "no fingerprint"), containerKey);
    case "local-store":
      return localStore(a[0] ?? fail("local-store <checkout root> <dir>", "none"), a[1] ?? fail("local-store <checkout root> <dir>", "no dir"));
    case "move-in":
      return moveIn();
    case "r2-mark":
      return mark(r2FromEnv(), a[0] ?? fail("r2-mark <name> <prefix>", "none"), a[1] ?? fail("r2-mark <name> <prefix>", "no prefix"));
    case "r2-fresh":
      return replicaFresh(r2FromEnv(), a[0] ?? fail("r2-fresh <name> <prefix> <s>", "none"), a[1] ?? fail("r2-fresh <name> <prefix> <s>", "no prefix"), Number(a[2] ?? "60"));
    case "smoke":
      return smoke();
    default:
      return fail("a command: invite signup oauth refresh wake remember recall token-age local-store move-in r2-list r2-txid r2-wait r2-settle r2-empty r2-snapshot r2-mark r2-fresh ssec-check sealed-check smoke", String(cmd));
  }
}

main(process.argv.slice(2)).then(
  (out) => {
    if (out.length > 0) process.stdout.write(`${out}\n`);
    process.exit(0);
  },
  (err: unknown) => {
    process.stdout.write(`${err instanceof Failed ? err.message : `expected no error; saw ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`}\n`);
    process.exit(1);
  },
);
