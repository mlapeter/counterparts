/**
 * Why a connect was refused (`oauth-refusals.ts`), through the real HTTP doors: one line each, from fixed words, and
 * nothing a request carried. A temp root per test; invented people.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, test } from "node:test";

import { eventLine } from "../src/main.js";
import { SIGN_IN_OVER, clientType } from "../src/oauth.js";
import { CLIENT_TYPES, REASONS, RefusalLines, STEPS, reasonOf } from "../src/oauth-refusals.js";
import { pressLink, refreshTarget, tempRoot } from "./helpers.js";
import { Browser, CALLBACK, CLAUDE_CODE_CIMD_URL, csrfOf, rig, signInByLink } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

let tmp: { root: string; remove: () => void };
let r: Rig;
let lines: string[];
const html = { headers: { accept: "text/html" } };
beforeEach(async () => {
  tmp = tempRoot("oauth-refusals");
  lines = [];
  r = await rig(tmp.root, { onEvent: (name, store, detail) => void (name === "oauth.refused" && lines.push(eventLine(name, store, detail))) });
});
afterEach(async () => {
  await r.close();
  tmp.remove();
});

/** The lines so far, without the fixed words after them; then none. Every one must be made of the lists' words only. */
async function said(): Promise<string[]> {
  await new Promise((done) => setTimeout(done, 30));
  return lines.splice(0).map((l) => {
    const m = /^\[hosted\] oauth\.refused step=(\S+) client=(\S+) reason=(\S+) n=\d+: connecting an AI was refused[^=]*\n$/.exec(l);
    assert.ok(m !== null, l);
    assert.ok((STEPS as readonly string[]).includes(m[1]!) && (CLIENT_TYPES as readonly string[]).includes(m[2]!) && (REASONS as readonly string[]).includes(m[3]!), l);
    return `${m[1]!} ${m[2]!} ${m[3]!}`;
  });
}
const post = (path: string, body: unknown): Promise<Response> => fetch(`${r.origin}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const register = async (uris: string[] = [CALLBACK], name = "Claude"): Promise<string> => ((await (await post("/oauth/register", { client_name: name, redirect_uris: uris })).json()) as { client_id: string }).client_id;
const ask = (id: string, over: Record<string, string | null> = {}): string => {
  const q = new URLSearchParams({ client_id: id, redirect_uri: CALLBACK, response_type: "code", scope: "memory", resource: `${r.origin}/mcp`, code_challenge: "a".repeat(43), code_challenge_method: "S256", state: "s" });
  for (const [k, v] of Object.entries(over)) if (v === null) q.delete(k); else q.set(k, v);
  return `/oauth/authorize?${q.toString()}`;
};
const start = async (b: Browser, id: string): Promise<string> => (await b.go(ask(id), html)).headers.get("location")!;
const invite = (): string => r.app.accounts.createInvite().code;
const answer = async (b: Browser, path: string, decision = "allow"): Promise<string> => refreshTarget(await (await b.form(path, { csrf: csrfOf(await (await b.go(path, html)).text()), decision })).text())!;

test("a finished sign-in opened again, at the return and at Allow: already finished; the counts are as before", async () => {
  const b = new Browser(r.origin);
  const allow = await start(b, await register());
  await signInByLink(r, b, "again@example.com", invite(), allow);
  const back = await answer(b, allow);
  assert.match((await b.go(back, html)).headers.get("location")!, /[?&]code=/);
  assert.deepEqual(await said(), [], "a connect that works says nothing");
  const over = await b.go(back, html);
  assert.equal(over.status, 400);
  // The page doesn't tell someone who just connected that they didn't.
  const page = await over.text();
  assert.ok(page.includes(SIGN_IN_OVER.heading) && page.includes("if it shows Counterparts as connected") && !page.includes("That connection didn"));
  const allowOver = await b.go(allow, html);
  assert.equal(allowOver.status, 400);
  assert.match(await allowOver.text(), /If your AI already shows Counterparts as connected/);
  assert.deepEqual(await said(), ["return claude already-finished", "allow claude already-finished"]);
  assert.deepEqual(r.app.errors.day(), { "oauth.authorize.invalid_request": 1 });
});

test("the return asked for twice at once, as a double press does: one connects, the other is already finished, every time", async () => {
  const b = new Browser(r.origin);
  const id = await register();
  await signInByLink(r, b, "twice@example.com", invite(), await start(b, id));
  for (let i = 0; i < 5; i += 1) {
    const back = await answer(b, await start(b, await register()));
    const both = await Promise.all([b.go(back, html), b.go(back, html)]);
    assert.deepEqual(both.map((x) => x.status).sort(), [303, 400]);
    assert.deepEqual(await said(), ["return claude already-finished"]);
  }
});

test("another browser: the emailed link finished there, and the Allow page opened there; then gone altogether", async () => {
  const b = new Browser(r.origin);
  const allow = await start(b, await register());
  await b.form("/login", { csrf: csrfOf(await (await b.go(`/login?next=${encodeURIComponent(allow)}`)).text()), email: "phone@example.com", invite: invite(), next: allow });
  const link = /https?:\/\/\S+/.exec(r.mail.sent.at(-1)!.text)![0];
  const phone = new Browser(r.origin);
  assert.equal((await pressLink(phone, link)).headers.get("location"), "/account?from=elsewhere");
  assert.deepEqual(await said(), ["sign-in claude link-elsewhere"]);
  await phone.go(allow, html);
  await phone.go(allow.replace("/allow/", "/authorize/"), html);
  await b.go(link, html);
  await phone.go("/oauth/authorize/abcdefghijklmnop", html);
  assert.deepEqual(await said(), ["allow claude cookie-missing", "return claude cookie-missing", "sign-in claude link-used", "return unknown expired-or-finished"]);
});

test("the person's own answers: Deny, a stale form, a wrong code; and two tabs allowed before either goes back", async () => {
  const b = new Browser(r.origin);
  const id = await register();
  const one = await start(b, id);
  const form = await (await b.go(`/login?next=${encodeURIComponent(one)}`)).text();
  await b.form("/login/code", { csrf: csrfOf(form), email: "x@example.com", code: "000000", next: one });
  assert.deepEqual(await said(), ["sign-in claude code-wrong"]);
  await b.form("/login/code", { csrf: csrfOf(form), email: "x@example.com", code: "000000", next: "/account" });
  assert.deepEqual(await said(), [], "a sign-in that isn't part of a connect says nothing");
  await signInByLink(r, b, "answers@example.com", invite(), one);
  await b.form(one, { csrf: "old", decision: "allow" });
  await b.go(await answer(b, one, "deny"), html);
  assert.deepEqual(await said(), ["allow claude form-expired", "return claude person-declined"]);
  const [t1, t2] = [await start(b, id), await start(b, id)];
  const [back1, back2] = [await answer(b, t1), await answer(b, t2)];
  const again = (await b.go(back1, html)).headers.get("location")!;
  await b.go(refreshTarget(await (await b.go(again, html)).text())!, html);
  assert.match((await b.go(back2, html)).headers.get("location")!, /[?&]code=/);
  assert.deepEqual(await said(), ["return claude stuck-after-allow"]);
});

test("what an app sends: each authorize, registration and token refusal by its reason; a refused refresh isn't one", async () => {
  const id = await register();
  const b = new Browser(r.origin);
  const cases: [Record<string, string | null>, string][] = [
    [{ client_id: null }, "unknown client-id-missing"],
    [{ client_id: "gone" }, "unknown client-unknown"],
    [{ client_id: CLAUDE_CODE_CIMD_URL }, "claude-code client-document-unreachable"],
    [{ code_challenge: null, code_challenge_method: null }, "claude pkce-missing"],
    [{ code_challenge_method: null }, "claude pkce-method"],
    [{ code_challenge_method: "plain" }, "claude pkce-method"],
    [{ code_challenge: "short" }, "claude pkce-format"],
    [{ resource: r.origin }, "claude resource"],
    [{ redirect_uri: "https://claude.com/other" }, "claude redirect-uri"],
    [{ response_type: null }, "claude response-type"],
    [{ prompt: "select_account" }, "claude prompt"],
    [{ prompt: "none" }, "claude prompt-none"],
    [{ max_age: "x" }, "claude max-age"],
    [{ request_uri: "urn:x" }, "claude request-object"],
  ];
  for (const [over, want] of cases) {
    await b.go(ask(id, over), html);
    assert.deepEqual(await said(), [`authorize ${want}`], JSON.stringify(over));
  }
  await b.go(`${ask(id)}&state=t`, html);
  assert.deepEqual(await said(), ["authorize claude parameter-twice"]);
  // Cursor's own three (its forum, 2026): refused today, and now seen.
  assert.equal((await post("/oauth/register", { redirect_uris: ["cursor://anysphere.cursor-mcp/oauth/callback", "https://www.cursor.com/agents/mcp/oauth/callback", "http://localhost:8787/callback"] })).status, 400);
  await post("/oauth/register", { redirect_uris: [CALLBACK], jwks_uri: "https://x.example/keys" });
  assert.deepEqual(await said(), ["register cursor redirect-uri", "register claude client-metadata"]);
  const token = (grant: Record<string, string>): Promise<Response> => fetch(`${r.origin}/oauth/token`, { method: "POST", body: new URLSearchParams({ client_id: id, ...grant }) });
  await token({ grant_type: "authorization_code", code: "made-up", redirect_uri: CALLBACK, code_verifier: "v".repeat(43) });
  await token({ grant_type: "refresh_token", refresh_token: "made-up" });
  assert.deepEqual(await said(), ["token claude code-unknown"]);
  // A real code with the wrong verifier, then again.
  const allow = await start(b, id);
  await signInByLink(r, b, "code@example.com", invite(), allow);
  const code = new URL((await b.go(await answer(b, allow), html)).headers.get("location")!).searchParams.get("code")!;
  await token({ grant_type: "authorization_code", code, redirect_uri: CALLBACK, code_verifier: "v".repeat(43) });
  assert.deepEqual(await said(), ["token claude pkce-mismatch"]);
});

test("NOTHING PERSONAL: values planted in all a request carries are in no line, at any step", async () => {
  const mark = `plant${randomBytes(6).toString("hex")}`;
  const email = `${mark}@example.com`;
  const away = `https://${mark}.example/cb?token=${mark}`;
  const headers = { accept: "text/html", "user-agent": `${mark}/1.0`, cookie: `_session=${mark}; _interaction=${mark}; _interaction_resume=${mark}; session=${mark}`, "x-forwarded-for": "203.0.113.77", referer: away };
  const id = await register([away], `${mark} app`);
  const get = async (path: string): Promise<unknown> => (await fetch(`${r.origin}${path}`, { headers, redirect: "manual" })).text();
  const all = { redirect_uri: away, state: mark, scope: `memory ${mark}`, login_hint: email };
  const overs: Record<string, string>[] = [{ client_id: email }, { client_id: `https://${mark}.example/client.json` }, { redirect_uri: `${away}x` }, { resource: away }, { code_challenge: mark }, { code_challenge_method: mark }, { prompt: mark }, { response_type: mark }, { response_mode: mark }];
  for (const over of overs) await get(ask(id, { ...all, ...over }));
  await get(`${ask(id, all)}&state=${mark}`);
  await get(`/oauth/authorize/${mark}`);
  await get(`/oauth/allow/${mark}`);
  await get(`/login/link?token=${mark}${mark}&next=${encodeURIComponent(`/oauth/allow/${mark}`)}`);
  for (const path of ["/login", "/login/code", "/login/link"]) await fetch(`${r.origin}${path}`, { method: "POST", headers, body: new URLSearchParams({ email, csrf: mark, code: mark, token: mark, next: `/oauth/allow/${mark}` }) });
  await post("/oauth/register", { client_name: email, redirect_uris: [`${mark}://cb`], contacts: [email] });
  await fetch(`${r.origin}/oauth/token`, { method: "POST", headers, body: new URLSearchParams({ grant_type: "authorization_code", client_id: id, code: mark, redirect_uri: away, code_verifier: mark.repeat(3) }) });
  await new Promise((done) => setTimeout(done, 50));
  const text = lines.join("");
  for (const step of ["register", "authorize", "sign-in", "allow", "return", "token"]) assert.ok(text.includes(`step=${step} `), `${step} was said`);
  assert.ok(lines.length >= 15, String(lines.length));
  assert.ok(!text.includes(mark) && !text.includes(id) && !text.includes("203.0.113.77") && !text.includes("example"), text);
  await said(); // and every line is of the lists' words
});

test("thinned by step, app and reason, by the hour: five said, then 10 and 100; another key and the next hour start again", () => {
  const out: string[] = [];
  let t = 0;
  const l = new RefusalLines((d) => out.push(d), () => t);
  for (let i = 0; i < 150; i += 1) l.refused("authorize", "unknown", "client-id-missing");
  assert.deepEqual(out.map((d) => Number(/n=(\d+)$/.exec(d)![1])), [1, 2, 3, 4, 5, 10, 100]);
  l.refused("return", "claude", "already-finished");
  t = 60 * 60 * 1000;
  l.refused("authorize", "unknown", "client-id-missing");
  assert.deepEqual(out.slice(-2), ["step=return client=claude reason=already-finished n=1", "step=authorize client=unknown reason=client-id-missing n=1"]);
  new RefusalLines(() => { throw new Error("the log is gone"); }).refused("token", "other", "other");
});

test("an app's type: by its document or where it returns, never by a name; words we don't know are other", () => {
  assert.equal(clientType("https://claude.ai/oauth/mcp-oauth-client-metadata", []), "claude");
  assert.equal(clientType("https://chatgpt.com/oauth/client.json", []), "chatgpt");
  assert.equal(clientType("x", ["https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-1"]), "gemini");
  assert.equal(clientType("x", ["cursor://anysphere.cursor-mcp/oauth/callback", "http://localhost:8787/callback"]), "cursor");
  assert.equal(clientType("x", ["http://127.0.0.1:33418/", "https://vscode.dev/redirect"]), "vscode");
  assert.equal(clientType("x", ["http://localhost:1/cb"]), "local");
  for (const uris of [[], ["https://claude.ai.evil.example/cb"], [CALLBACK, "https://jane.example/cb"], ["not a url"]]) assert.equal(clientType("x", uris), "other");
  for (const err of [null, "x", new Error("x"), { error: "invalid_request", error_description: "someone@example.com" }]) assert.equal(reasonOf(err), "other");
});
