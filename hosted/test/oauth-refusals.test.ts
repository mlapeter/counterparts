/**
 * Why a connect was refused (`oauth-refusals.ts`), through the real HTTP doors: one line each, from fixed words, and
 * nothing a request carried. A temp root per test; invented people.
 */
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { afterEach, beforeEach, test } from "node:test";

import { eventLine } from "../src/main.js";
import { SIGN_IN_OVER, clientType } from "../src/oauth.js";
import { CONNECT_ELSEWHERE_WORDS } from "../src/pages.js";
import { CLIENT_TYPES, REASONS, RefusalLines, STEPS, reasonOf } from "../src/oauth-refusals.js";
import { pressLink, refreshTarget, rpc, tempRoot } from "./helpers.js";
import { Browser, CALLBACK, CLAUDE_CODE_CIMD_URL, bearer, csrfOf, rig, signInByLink } from "./oauth-rig.js";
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
  assert.match(await allowOver.text(), /If your AI already shows Counterparts as connected, you&#39;re done\. If not, go back to your AI \(claude\.ai, ChatGPT or Gemini\) and connect Counterparts again\./);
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

test("another browser: the emailed link opened there, and the Allow page opened there; then gone altogether", async () => {
  const b = new Browser(r.origin);
  const allow = await start(b, await register());
  await b.form("/login", { csrf: csrfOf(await (await b.go(`/login?next=${encodeURIComponent(allow)}`)).text()), email: "phone@example.com", invite: invite(), next: allow });
  const link = /https?:\/\/\S+/.exec(r.mail.sent.at(-1)!.text)![0];
  const phone = new Browser(r.origin);
  assert.match(await (await pressLink(phone, link)).text(), /Go back to where you started/);
  assert.deepEqual(await said(), ["sign-in claude link-elsewhere"]);
  await phone.go(allow, html);
  await phone.go(allow.replace("/allow/", "/authorize/"), html);
  await pressLink(b, link);
  await phone.go(link, html);
  await phone.go("/oauth/authorize/abcdefghijklmnop", html);
  assert.deepEqual(await said(), ["allow claude cookie-missing", "return claude cookie-missing", "sign-in claude link-used", "return unknown expired-or-finished"]);
});

test("A CONNECT'S LINK OPENED ELSEWHERE, start to finish: told to go back, the code typed where it started, connected", async () => {
  const first = new Browser(r.origin);
  const phone = new Browser(r.origin);
  const events: string[] = [];
  await r.close();
  r = await rig(tmp.root, { onEvent: (name, store, detail) => void (/^oauth\.re(fused|covered)$/.test(name) && events.push(eventLine(name, store, detail).split(":")[0]!)) });
  Object.assign(first, { base: r.origin });
  Object.assign(phone, { base: r.origin });
  const verifier = "v".repeat(43);
  const id = await register();
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const allow = (await first.go(ask(id, { code_challenge: challenge }), html)).headers.get("location")!;
  const email = "in-app@example.com";
  const sent = await (await first.form("/login", { csrf: csrfOf(await (await first.go(`/login?next=${encodeURIComponent(allow)}`)).text()), email, next: allow })).text();
  const mail = r.mail.sent.at(-1)!.text;
  const link = /https?:\/\/\S+/.exec(mail)![0];
  const code = /(?:that same browser|where you started): (\d{6})/.exec(mail)![1]!;

  // The phone's email app: one plain page, no button, no steps, no code, nobody signed in. Twice, as a reload.
  const opened = await phone.go(link, html);
  assert.equal(opened.status, 200);
  const page = await opened.text();
  for (const w of Object.values(CONNECT_ELSEWHERE_WORDS)) assert.ok(page.includes(w.replaceAll("'", "&#39;")), w);
  assert.ok(!/<form/.test(page) && !page.includes("Add the connector") && !page.includes(code) && !page.includes(email));
  await phone.go(link, html);
  // A press sent anyway (a page open from before) spends nothing either.
  const quiet = /<a href="([^"]+)">Open your account here instead/.exec(page)![1]!.replaceAll("&amp;", "&");
  const ordinary = await (await phone.go(quiet, html)).text();
  assert.match(ordinary, /Sign in on this browser as in-app@example\.com\?/);
  const token = new URL(link).searchParams.get("token")!;
  assert.match(await (await phone.form("/login/link", { csrf: csrfOf(ordinary), token, next: allow })).text(), /Go back to where you started/);
  assert.equal((await phone.go("/account")).headers.get("location"), "/login?next=%2Faccount", "nobody is signed in there");
  // The code is no use there, or to anyone else: only where the connect started.
  assert.equal((await phone.form("/login/code", { csrf: csrfOf(ordinary), email, code, next: allow })).status, 400);

  const typed = await first.form("/login/code", { csrf: csrfOf(sent), email, code, next: allow });
  assert.equal(typed.headers.get("location"), allow);
  const back = new URL((await first.go(await answer(first, allow), html)).headers.get("location")!);
  const tokens = await fetch(`${r.origin}/oauth/token`, { method: "POST", body: new URLSearchParams({ grant_type: "authorization_code", client_id: id, code: back.searchParams.get("code")!, redirect_uri: CALLBACK, code_verifier: verifier, resource: `${r.origin}/mcp` }) });
  assert.equal(tokens.status, 200);
  const access = ((await tokens.json()) as { access_token: string }).access_token;
  assert.equal((await rpc(`${r.origin}/mcp`, "tools/list", undefined, bearer(access))).status, 200);
  await new Promise((done) => setTimeout(done, 30));
  assert.deepEqual(events, ["[hosted] oauth.refused step=sign-in client=claude reason=link-elsewhere n=1", "[hosted] oauth.refused step=sign-in client=claude reason=code-wrong n=1", "[hosted] oauth.recovered step=return client=claude reason=link-elsewhere n=1"]);
  // One use still covers both: the link is spent by the code.
  assert.equal((await new Browser(r.origin).go(link, html)).status, 400);
});

test("a link a mail scanner opened, then opened where the connect started: that isn't going back, so no `recovered`", async () => {
  const events: string[] = [];
  await r.close();
  r = await rig(tmp.root, { onEvent: (name) => void (/^oauth\.re(fused|covered)$/.test(name) && events.push(name)) });
  const first = new Browser(r.origin);
  const allow = await start(first, await register());
  const sent = await (await first.form("/login", { csrf: csrfOf(await (await first.go(`/login?next=${encodeURIComponent(allow)}`)).text()), email: "scan@example.com", next: allow })).text();
  assert.ok(sent.includes("If the link opens somewhere else, come back here and type the code.") && !sent.includes("works on any device") && !sent.includes("whichever device"));
  const link = /https?:\/\/\S+/.exec(r.mail.sent.at(-1)!.text)![0];
  await new Browser(r.origin).go(link, html);
  assert.equal((await pressLink(first, link)).headers.get("location"), allow);
  assert.match((await first.go(await answer(first, allow), html)).headers.get("location")!, /[?&]code=/);
  await new Promise((done) => setTimeout(done, 30));
  assert.deepEqual(events, ["oauth.refused"]);
});

test("the quiet link, pressed: signed in there as ever, and the code is then used up; an ordinary link opened elsewhere is unchanged", async () => {
  const first = new Browser(r.origin);
  const phone = new Browser(r.origin);
  const allow = await start(first, await register());
  const ask1 = async (email: string, next: string): Promise<{ link: string; sent: string; code: string }> => {
    const sent = await (await first.form("/login", { csrf: csrfOf(await (await first.go(`/login?next=${encodeURIComponent(next)}`)).text()), email, next })).text();
    const mail = r.mail.sent.at(-1)!.text;
    return { sent, link: /https?:\/\/\S+/.exec(mail)![0], code: /(?:that same browser|where you started): (\d{6})/.exec(mail)![1]! };
  };
  const a = await ask1("quiet@example.com", allow);
  const quiet = /<a href="([^"]+)">Open your account here instead/.exec(await (await phone.go(a.link, html)).text())![1]!.replaceAll("&amp;", "&");
  assert.equal((await pressLink(phone, new URL(quiet, r.origin).toString())).headers.get("location"), "/account?from=connect");
  assert.ok((await (await phone.go("/account?from=connect")).text()).includes("<p><strong>Still connecting an AI? Go back to it and start connecting again.</strong></p>"));
  assert.ok(!(await (await phone.go("/account")).text()).includes("Still connecting an AI?"));
  assert.equal((await first.form("/login/code", { csrf: csrfOf(a.sent), email: "quiet@example.com", code: a.code, next: allow })).status, 400);
  await said();
  const plain = await ask1("plain@example.com", "/account");
  const other = new Browser(r.origin);
  assert.match(await (await other.go(plain.link, html)).text(), /Sign in on this browser as plain@example\.com\?/);
  assert.equal((await pressLink(other, plain.link)).headers.get("location"), "/account");
  assert.deepEqual(await said(), []);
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
