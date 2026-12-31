/**
 * The log when a connection ends at the token doors or a refresh is refused (`oauth.ts#ConnectionEvent`): through the real
 * HTTP doors, one line each, the app's word and the error's, and never a token, a hash of one, or an id. Nothing the doors
 * answer changes, whatever the listener does. A temp root per test; invented people.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";

import { openDb } from "../../src/core/store/db.js";
import { eventLine } from "../src/main.js";
import { rpc, tempRoot } from "./helpers.js";
import { KNOWN_CLIENTS, appWord } from "../src/oauth.js";
import { bearer, connect, rig } from "./oauth-rig.js";
import type { Connected, Rig } from "./oauth-rig.js";

let tmp: { root: string; remove: () => void };
let r: Rig;
let lines: string[];
let broken: boolean;
beforeEach(async () => {
  tmp = tempRoot("oauth-log");
  lines = [];
  broken = false;
  r = await rig(tmp.root, {
    onEvent: (name, store, detail) => {
      if (!name.startsWith("oauth.")) return;
      lines.push(eventLine(name, store, detail));
      if (broken) throw new Error("the log is gone");
    },
  });
});
afterEach(async () => {
  await r.close();
  tmp.remove();
});

const signUp = (email: string): Promise<Connected> => connect(r, { email, invite: r.app.accounts.createInvite().code });
type Tokens = { access_token: string; refresh_token: string; error?: string };
const post = async (path: string, form: Record<string, string>, agent = "tester/2.0 (private words)"): Promise<{ status: number; body: Partial<Tokens> }> => {
  const res = await fetch(`${r.origin}${path}`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": agent }, body: new URLSearchParams(form).toString() });
  const text = await res.text();
  return { status: res.status, body: text.length === 0 ? {} : (JSON.parse(text) as Partial<Tokens>) };
};
const refresh = (c: Connected, token: string, more: Record<string, string> = {}) => post("/oauth/token", { grant_type: "refresh_token", client_id: c.clientId, refresh_token: token, ...more });
const works = async (token: string): Promise<number> => (await rpc(`${r.origin}/mcp`, "tools/list", undefined, bearer(token))).status;
/** Every id the server's two databases hold for this connection, before it ends. */
function idsOf(c: Connected): string[] {
  const oidc = openDb(join(tmp.root, "data", "control", "oauth.sqlite"));
  const accounts = openDb(join(tmp.root, "data", "control", "accounts.sqlite"));
  try {
    const rows = oidc.all<{ key: string; grant_id: string | null; account_id: string | null }>("SELECT key, grant_id, account_id FROM oidc");
    const stores = accounts.all<{ id: string; person_id: string }>("SELECT id, person_id FROM stores");
    return [...new Set([c.clientId, ...rows.flatMap((x) => [x.key, x.grant_id, x.account_id]), ...stores.flatMap((x) => [x.id, x.person_id])])].filter((x): x is string => x !== null && x.length > 0);
  } finally {
    oidc.close();
    accounts.close();
  }
}
/** None of these, whole, in part or hashed, in any line. */
function clean(secrets: readonly string[]): void {
  const said = lines.join("");
  for (const s of secrets) {
    const forms = [s, s.slice(0, 12), ...(["hex", "base64", "base64url"] as const).map((e) => createHash("sha256").update(s).digest(e).slice(0, 12))];
    for (const f of forms) assert.ok(!said.includes(f), "a token or an id is in the log");
  }
  assert.ok(!said.includes("private words") && !said.includes("example.com"));
}

test("a refresh token used again, late: the connection ends as before, one line; the refusals are lines of their own", async () => {
  const c = await signUp("reuse@example.com");
  const first = await refresh(c, c.refresh);
  const second = await refresh(c, first.body.refresh_token!);
  assert.equal(second.status, 200);
  assert.equal(lines.length, 0, "a refresh that works says nothing");
  const secrets = [c.access, c.refresh, first.body.access_token!, first.body.refresh_token!, second.body.access_token!, second.body.refresh_token!, ...idsOf(c)];

  const late = await refresh(c, c.refresh);
  assert.deepEqual([late.status, late.body.error], [400, "invalid_grant"]);
  assert.equal(await works(second.body.access_token!), 401, "the connection ended");
  assert.deepEqual(lines.map((l) => l.split(":")[0]).sort(), ["[hosted] oauth.refresh.refused n=1 client=claude.ai error=invalid_grant", "[hosted] oauth.refresh.reused client=claude.ai"]);

  // The app's own next refresh finds nothing: refused, and not another reuse.
  assert.equal((await refresh(c, second.body.refresh_token!)).body.error, "invalid_grant");
  assert.equal(lines.filter((l) => l.includes("oauth.refresh.reused")).length, 1);
  assert.equal(lines.filter((l) => l.includes("oauth.refresh.refused")).length, 1, "the second refusal is counted, not said");
  clean(secrets);
});

test("an app cancelling its own token, refresh or access: one line; another app's or an unknown one: none", async () => {
  const a = await signUp("cancel@example.com");
  const b = await signUp("other@example.com");
  const secrets = [a.access, a.refresh, b.access, b.refresh, ...idsOf(a), ...idsOf(b)];
  for (const token of [b.refresh, b.access, "not-a-token"]) assert.equal((await post("/oauth/revoke", { client_id: a.clientId, token })).status, 200);
  assert.equal(lines.length, 0);
  assert.equal(await works(b.access), 200, "another app's token is left alone");

  assert.equal((await post("/oauth/revoke", { client_id: a.clientId, token: a.refresh })).status, 200);
  assert.deepEqual(lines, ["[hosted] oauth.revoked client=claude.ai: an app cancelled its own token\n"]);
  assert.equal(await works(a.access), 401);
  assert.equal((await post("/oauth/revoke", { client_id: b.clientId, token: b.access })).status, 200);
  assert.equal(lines.length, 2);
  assert.equal(await works(b.access), 401);
  clean(secrets);
});

test("a refused refresh names its error; an app it doesn't know is unknown, whatever its request said; a refused code has its own line", async () => {
  const c = await signUp("refused@example.com");
  assert.equal((await refresh(c, "made-up-token")).body.error, "invalid_grant");
  const unknown = await refresh({ ...c, clientId: "nobody-registered" }, c.refresh);
  assert.equal(unknown.body.error, "invalid_client");
  assert.equal((await post("/oauth/token", { grant_type: "authorization_code", client_id: c.clientId, code: "made-up", redirect_uri: "https://claude.ai/api/mcp/auth_callback", code_verifier: "x".repeat(43) })).status, 400);
  assert.deepEqual(lines.map((l) => l.split(":")[0]), ["[hosted] oauth.refresh.refused n=1 client=claude.ai error=invalid_grant", "[hosted] oauth.refresh.refused n=1 client=unknown error=invalid_client", "[hosted] oauth.refused step=token client=claude reason=code-unknown n=1"]);
  clean([c.access, c.refresh, "made-up-token", "nobody-registered", ...idsOf(c)]);
});

test("a log that throws changes nothing: a refusal, a late reuse and a cancel answer as ever", async () => {
  broken = true;
  const c = await signUp("broken@example.com");
  const next = await refresh(c, c.refresh);
  assert.equal((await refresh(c, "made-up-token")).status, 400);
  assert.deepEqual([(await refresh(c, c.refresh)).status, await works(next.body.access_token!)], [400, 401]);
  const d = await signUp("broken2@example.com");
  assert.equal((await post("/oauth/revoke", { client_id: d.clientId, token: d.refresh })).status, 200);
  assert.equal(await works(d.access), 401);
  assert.equal(lines.length, 3);
});

test("many refusals: said at 1, 10 and 100, an unknown app's apart from a known one's, and never a word of the request's", async () => {
  const c = await signUp("many@example.com");
  for (let i = 0; i < 120; i += 1) assert.ok((await post("/oauth/token", { grant_type: "refresh_token", client_id: "nobody", refresh_token: "x" }, c.refresh)).status >= 400);
  const said = (n: number, client: string, error: string): string => `[hosted] oauth.refresh.refused n=${String(n)} client=${client} error=${error}`;
  assert.deepEqual(lines.map((l) => l.split(":")[0]), [1, 10, 100].map((n) => said(n, "unknown", "invalid_client")));
  assert.equal((await refresh(c, "made-up-token")).body.error, "invalid_grant");
  assert.equal(lines.at(-1)!.split(":")[0], said(1, "claude.ai", "invalid_grant"));
  clean([c.access, c.refresh, ...idsOf(c)]);
});

test("an app is named only when it is one we know; any other is 'other', wherever it returns to", async () => {
  for (const redirectUri of ["https://jane-doe-family.example/cb", "https://203.0.113.7/cb"]) {
    const c = await connect(r, { email: `${String(lines.length)}@example.com`, invite: r.app.accounts.createInvite().code, redirectUri });
    assert.equal((await post("/oauth/revoke", { client_id: c.clientId, token: c.refresh })).status, 200);
    assert.equal(lines.at(-1), "[hosted] oauth.revoked client=other: an app cancelled its own token\n");
  }
  assert.equal(lines.length, 2);
  assert.deepEqual(Object.keys(KNOWN_CLIENTS).map((id) => appWord(id, [])), ["claude.ai", "Claude-Code", "ChatGPT"]);
  assert.equal(appWord("abc", ["https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-1"]), "Gemini");
  assert.equal(appWord("https://jane-doe-family.example/client.json", ["https://claude.ai/cb"]), "other");
  assert.equal(appWord("abc", ["https://claude.ai/cb", "https://jane-doe-family.example/cb"]), "other");
});
