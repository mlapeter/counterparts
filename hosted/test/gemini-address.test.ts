/**
 * THE GEMINI ADDRESS (2026-12-27), over the real route: `createApp` on a free port, real OAuth, `/mcp/gemini/v1`.
 * Off, it is an unknown path and nothing about `/mcp` moves; on, `/mcp` still answers the same bytes, and a token for
 * one address never opens the other. Hermetic: a temp root per test, invented people and notes.
 */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import * as oauth from "oauth4webapi";

import { scriptArgs } from "../../src/adapters/runtime.js";
import { geminiOn } from "../src/gemini.js";
import { rpc, tempRoot } from "./helpers.js";
import type { Heard } from "./mcp-capture.js";
import { Browser, bearer, csrfOf, followAllow, rig, signInByLink } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

const GEMINI = "/mcp/gemini/v1";
const RELAY = "https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-1234567890abcdef-counterparts_ai";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("gemini-address");
});
afterEach(async () => {
  for (const c of closers.splice(0).reverse()) await c();
  tmp.remove();
});

/** What `mcp-capture.ts` heard, in a process of its own: a library keeps random bytes between two runs in one. */
async function captured(gemini: "on" | "off", env: Record<string, string> = {}): Promise<Heard[]> {
  const file = join(tmp.root, `${gemini}.json`);
  await promisify(execFile)(process.execPath, [...scriptArgs(fileURLToPath(new URL("./mcp-capture.ts", import.meta.url))), file], { env: { ...process.env, GEMINI: gemini, ...env } });
  return JSON.parse(readFileSync(file, "utf8")) as Heard[];
}

async function open(gemini = true): Promise<Rig> {
  const r = await rig(tmp.root, { gemini });
  closers.push(() => r.close());
  return r;
}

interface Signed {
  status: number;
  error?: string;
  access?: string;
  refresh?: string;
  clientId: string;
  browser: Browser;
}

/** A sign-in that names `atAuthorize` as its resources, and `atToken` when it trades the code. */
async function signIn(r: Rig, atAuthorize: readonly string[], atToken: string | undefined, was?: { clientId: string; browser: Browser }): Promise<Signed> {
  const clientId =
    was?.clientId ??
    String(((await (await fetch(`${r.origin}/oauth/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Google", redirect_uris: [RELAY], token_endpoint_auth_method: "none" }) })).json()) as Record<string, unknown>)["client_id"]);
  const verifier = oauth.generateRandomCodeVerifier();
  const q = new URLSearchParams({ client_id: clientId, redirect_uri: RELAY, response_type: "code", scope: "memory", code_challenge: await oauth.calculatePKCECodeChallenge(verifier), code_challenge_method: "S256", state: "s" });
  for (const a of atAuthorize) q.append("resource", `${r.origin}${a}`);
  const browser = was?.browser ?? new Browser(r.origin);
  const base = { clientId, browser };
  let res = await browser.go(`/oauth/authorize?${q.toString()}`);
  if (res.status !== 303) return { ...base, status: res.status, error: "authorize" };
  let loc = new URL(res.headers.get("location") as string, r.origin);
  if (loc.pathname.startsWith("/oauth/allow/")) {
    res = await browser.go(loc.pathname);
    if (res.status === 303) {
      await signInByLink(r, browser, "sam@example.com", r.app.accounts.createInvite().code, loc.pathname);
      res = await browser.go(loc.pathname);
    }
    res = await followAllow(browser, await browser.form(loc.pathname, { csrf: csrfOf(await res.text()), decision: "allow" }));
    for (let i = 0; i < 5 && res.status === 303; i++) {
      loc = new URL(res.headers.get("location") as string, r.origin);
      if (loc.origin !== r.origin) break;
      res = await browser.go(loc.toString());
    }
  }
  const code = loc.searchParams.get("code");
  if (code === null) return { ...base, status: 303, error: String(loc.searchParams.get("error")) };
  return { ...base, ...(await token(r, { grant_type: "authorization_code", code, redirect_uri: RELAY, client_id: clientId, code_verifier: verifier, ...(atToken === undefined ? {} : { resource: `${r.origin}${atToken}` }) })) };
}

async function token(r: Rig, fields: Record<string, string>): Promise<{ status: number; error?: string; access?: string; refresh?: string }> {
  const res = await fetch(`${r.origin}/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields).toString() });
  const b = (await res.json()) as Record<string, unknown>;
  return { status: res.status, ...(b["error"] === undefined ? {} : { error: String(b["error"]) }), ...(b["access_token"] === undefined ? {} : { access: String(b["access_token"]), refresh: String(b["refresh_token"]) }) };
}

/** What each address answers a token with. */
async function opens(r: Rig, access: string | undefined): Promise<{ mcp: number; gemini: number }> {
  assert.ok(access !== undefined);
  const at = async (path: string): Promise<number> => (await rpc(`${r.origin}${path}`, "tools/list", {}, bearer(access))).status;
  assert.equal(await at("/mcp/"), await at("/mcp"));
  assert.equal(await at(`${GEMINI}/`), await at(GEMINI));
  return { mcp: await at("/mcp"), gemini: await at(GEMINI) };
}

describe("the switch", () => {
  test("`on` is on; anything else is off", () => {
    assert.equal(geminiOn({ HOSTED_GEMINI: "on" }), true);
    for (const v of [undefined, "", " ", "1", "true", "ON", "yes", "off"]) assert.equal(geminiOn({ HOSTED_GEMINI: v }), false, String(v));
  });

  test("off: every path of the address answers as a path nobody uses, and a sign-in for it is refused as for any other", async () => {
    const heard = (await captured("off", { UNKNOWN: "yes" })).filter((h) => h.step.endsWith("unknown addresses"));
    const about = (paths: readonly string[]): string[] => paths.flatMap((p) => heard.filter((h) => h.request.split(" ")[1] === p).map((h) => JSON.stringify({ ...h, request: h.request.replace(p, "<path>") })));
    for (const [ours, nobodys] of [[GEMINI, "/mcp/nobody/v1"], [`${GEMINI}/`, "/mcp/nobody/v1"], [`/.well-known/oauth-protected-resource${GEMINI}`, "/.well-known/oauth-protected-resource/mcp/nobody/v1"]] as const) {
      const a = about([ours]);
      assert.equal(a.length, 36);
      assert.deepEqual(a, about([nobodys]));
    }
    const r = await open(false);
    assert.deepEqual([(await signIn(r, [GEMINI], undefined)).error, (await signIn(r, ["/mcp/nobody/v1"], undefined)).error], ["invalid_target", "invalid_target"]);
  });

  // Not under bun: the randomness there can't be seeded, so no two runs are the same bytes, switch or no switch. Node's run is the one that counts.
  ("Bun" in globalThis ? test.skip : test)("on: claude.ai, ChatGPT and a Gemini custom app get the same bytes at /mcp as with it off, their sign-in and refresh included", async () => {
    let [off, on] = await Promise.all([captured("off"), captured("on")]);
    // A port taken between the rig's look and its listen starts that app twice, and the second takes other random bytes.
    if (JSON.stringify(off) !== JSON.stringify(on)) [off, on] = [await captured("off"), await captured("on")];
    assert.ok(off.length > 250);
    assert.equal(on.length, off.length);
    on.forEach((h, i) => assert.deepEqual(h, off[i] as Heard));
  });
});

describe("a token is for one address", () => {
  test("a client that follows the 401 there is given that address, and its token and refreshed token open it alone", async () => {
    const r = await open();
    const no = await rpc(`${r.origin}${GEMINI}`, "tools/list");
    assert.equal(no.status, 401);
    const pointer = `${r.origin}/.well-known/oauth-protected-resource${GEMINI}`;
    assert.equal(no.headers.get("www-authenticate"), `Bearer resource_metadata="${pointer}"`);
    const said = (await (await fetch(pointer)).json()) as Record<string, unknown>;
    assert.equal(said["resource"], `${r.origin}${GEMINI}`);
    const s = await signIn(r, [GEMINI], GEMINI);
    assert.deepEqual(await opens(r, s.access), { mcp: 401, gemini: 200 });
    const again = await token(r, { grant_type: "refresh_token", refresh_token: s.refresh as string, client_id: s.clientId });
    assert.deepEqual(await opens(r, again.access), { mcp: 401, gemini: 200 });
    const other = await token(r, { grant_type: "refresh_token", refresh_token: again.refresh as string, client_id: s.clientId, resource: `${r.origin}/mcp` });
    assert.deepEqual([other.status, other.error], [400, "invalid_target"]);
  });

  test("a sign-in for /mcp opens /mcp alone, and its refresh can't ask for the other", async () => {
    const r = await open();
    const s = await signIn(r, ["/mcp"], "/mcp");
    assert.deepEqual(await opens(r, s.access), { mcp: 200, gemini: 401 });
    const other = await token(r, { grant_type: "refresh_token", refresh_token: s.refresh as string, client_id: s.clientId, resource: `${r.origin}${GEMINI}` });
    assert.deepEqual([other.status, other.error], [400, "invalid_target"]);
  });

  test("an address named nowhere, or only once: missing at the start is /mcp's, whatever is said later", async () => {
    const r = await open();
    const nowhere = await signIn(r, [], undefined);
    assert.deepEqual(await opens(r, nowhere.access), { mcp: 200, gemini: 401 });
    const onlyFirst = await signIn(r, [GEMINI], undefined, nowhere);
    assert.deepEqual(await opens(r, onlyFirst.access), { mcp: 401, gemini: 200 });
    const onlyLater = await signIn(r, [], GEMINI, nowhere);
    assert.deepEqual([onlyLater.status, onlyLater.error, onlyLater.access], [400, "invalid_target", undefined]);
    // One client holding a sign-in for each: neither refreshes into the other.
    for (const [s, other] of [[nowhere, GEMINI], [onlyFirst, "/mcp"]] as const) {
      const no = await token(r, { grant_type: "refresh_token", refresh_token: s.refresh as string, client_id: s.clientId, resource: `${r.origin}${other}` });
      assert.deepEqual([no.error, no.access], ["invalid_target", undefined]);
    }
    // The first connection still works, and still only there.
    assert.deepEqual(await opens(r, nowhere.access), { mcp: 200, gemini: 401 });
  });

  test("one sign-in for both addresses is refused", async () => {
    const r = await open();
    for (const both of [["/mcp", GEMINI], [GEMINI, "/mcp/"]]) assert.equal((await signIn(r, both, undefined)).access, undefined);
  });
});
