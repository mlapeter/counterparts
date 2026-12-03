/**
 * ERR1 (Mike, 2026-12-03: "do we hear about errors?"): sign-in and server errors counted by kind, a daily digest
 * and an hourly alert to HOSTED_ALERT_EMAIL, through the real door (`rig`, a real `createApp` on a socket).
 *
 *   - An OAuth error (an authorize request for a client that doesn't exist) and a 500 (a page route whose
 *     database read throws) are counted under their kinds.
 *   - THE PII GUARANTEE: an email address and a token planted in the failing requests (query, cookie, the
 *     client id, the thrown error's message and name) are in no stored kind, nowhere in the control database's
 *     files, and in no email.
 *   - The hourly alert: once when a kind reaches N in an hour, not again that hour, again the next.
 *   - The digest: once for a day with errors (kinds, counts, the window, the version), never twice, nothing for a
 *     day without; a failed send is tried again; counts and what was sent survive a restart.
 *
 * Every test makes its own temp root and removes it.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import type { Mail } from "../src/egress.js";
import { ErrorCounts, MAX_KINDS, isKind, oauthKind, serverKind } from "../src/errors.js";
import { opsEnv } from "../src/main.js";
import { tempRoot } from "./helpers.js";
import { rig } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

const OPS = "ops@example.com";
const EMAIL = "planted.person@example.com";
const DAY = "2026-12-02";
const START = Date.parse(`${DAY}T10:00:00Z`);
const HOUR = 60 * 60 * 1000;

let tmp: { root: string; remove: () => void };
let token: string;
let clock: { t: number };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("err1");
  token = `tok_${randomBytes(18).toString("hex")}`;
  clock = { t: START };
});
afterEach(async () => {
  for (const c of closers.splice(0).reverse()) {
    try {
      await c();
    } catch {
      /* closed */
    }
  }
  tmp.remove();
});

async function open(extra: Parameters<typeof rig>[1] = {}): Promise<Rig> {
  const r = await rig(tmp.root, {
    alerts: { to: OPS, errorsPerHour: 3, volume: () => null },
    version: "9.9.9-test (abc12345)",
    now: () => clock.t,
    ...extra,
  });
  closers.push(r.close);
  return r;
}

/** An authorize request the OAuth server refuses with its error page: a client id no one registered. */
async function oauthError(r: Rig): Promise<Response> {
  const q = new URLSearchParams({ client_id: EMAIL, response_type: "code", redirect_uri: `https://evil.example/cb?token=${token}`, state: token, scope: "memory", code_challenge: "x".repeat(43), code_challenge_method: "S256" });
  const res = await fetch(`${r.origin}/oauth/authorize?${q.toString()}`, { headers: { accept: "text/html" }, redirect: "manual" });
  await res.text();
  return res;
}

class LeakError extends Error {
  override name = "LeakError";
}

/** A 500 from a page route: the session lookup throws an error carrying the plants (and, `hostile`, one named by them). */
async function serverError(r: Rig, hostile: boolean | "throwing-name" = false): Promise<Response> {
  const accounts = r.app.accounts as unknown as { sessionPerson: (...a: unknown[]) => unknown };
  const real = accounts.sessionPerson.bind(r.app.accounts);
  accounts.sessionPerson = () => {
    const err = new LeakError(`no row for ${EMAIL} with ${token}`);
    if (hostile === true) Object.defineProperty(err, "name", { value: EMAIL });
    if (hostile === "throwing-name") {
      Object.defineProperty(err, "name", {
        get(): never {
          throw new Error("no name");
        },
      });
    }
    throw err;
  };
  try {
    const res = await fetch(`${r.origin}/account?email=${encodeURIComponent(EMAIL)}&token=${token}`, { headers: { cookie: `session=${token}; __Host-session=${token}` }, redirect: "manual" });
    await res.text();
    return res;
  } finally {
    accounts.sessionPerson = real;
  }
}

const mails = (r: { mail: { sent: Mail[] } }, subject: RegExp): Mail[] => r.mail.sent.filter((m) => m.to === OPS && subject.test(m.subject));

/** Every byte of the control database's files, as text. */
function controlBytes(): string {
  const dir = join(tmp.root, "data", "control");
  return readdirSync(dir)
    .filter((n) => n.startsWith("accounts.sqlite"))
    .map((n) => readFileSync(join(dir, n)).toString("latin1"))
    .join("\n");
}

function assertNoPlants(where: string, text: string): void {
  assert.ok(!text.includes(EMAIL), `${where} has the planted email`);
  assert.ok(!text.includes(token), `${where} has the planted token`);
  assert.ok(!text.includes("planted.person"), `${where} has part of the planted email`);
}

describe("ERR1: errors counted by kind, through the door", () => {
  test("an OAuth error and a 500 are counted by kind; the planted email and token are nowhere stored or sent", async () => {
    const r = await open({ alerts: { to: OPS, errorsPerHour: 2, volume: () => null } });
    const page = await oauthError(r);
    assert.equal(page.status, 400);
    const failed = await serverError(r);
    assert.equal(failed.status, 500);
    const hostile = await serverError(r, true);
    assert.equal(hostile.status, 500);
    assert.deepEqual(r.app.errors.day(DAY), { "oauth.authorize.invalid_client": 1, "server.route.LeakError": 1, "server.route.Other": 1 });
    // Two of a kind within the hour (the line is 2 here): the hourly email.
    await oauthError(r);
    await r.app.checkAlerts();
    const hourly = mails(r, /oauth\.authorize\.invalid_client 2 times in the last hour/);
    assert.equal(hourly.length, 1, r.mail.sent.map((m) => m.subject).join("\n"));
    // The counts as stored (the check flushed them): kinds only. The positive control proves the scan reads
    // where the kinds live: the database's files hold the kind, and not the plants.
    for (const k of Object.keys(r.app.errors.day(DAY))) assert.ok(isKind(k), k);
    const stored = r.app.accounts.alertState("errors.counts");
    assert.ok(stored !== null);
    assert.deepEqual(JSON.parse(stored), { days: { [DAY]: { "oauth.authorize.invalid_client": 2, "server.route.LeakError": 1, "server.route.Other": 1 } } });
    assertNoPlants("alert.errors.counts", stored);
    const bytes = controlBytes();
    assert.ok(bytes.includes("oauth.authorize.invalid_client") && bytes.includes("server.route.LeakError"), "the scan sees the stored kinds");
    assertNoPlants("the control database", bytes);
    // Tomorrow: the digest, with every kind.
    clock.t = Date.parse("2026-12-03T00:05:00Z");
    await r.app.checkAlerts();
    const digest = mails(r, /errors on 2026-12-02/);
    assert.equal(digest.length, 1);
    assert.match(digest[0]!.text, /server\.route\.Other/);
    for (const m of r.mail.sent) assertNoPlants(`email "${m.subject}"`, `${m.subject}\n${m.text}`);
    assertNoPlants("the control database after the digest", controlBytes());
  });

  test("the hourly alert: once when a kind reaches N within an hour, not again that hour, again the next", async () => {
    const r = await open();
    for (let i = 0; i < 2; i++) await serverError(r);
    await r.app.checkAlerts();
    assert.equal(mails(r, /in the last hour/).length, 0, "under the line: nothing");
    // The third: the email goes at once, with no check called (the count pokes the alerts).
    await serverError(r);
    for (let i = 0; i < 100 && mails(r, /in the last hour/).length === 0; i++) await new Promise((res) => setTimeout(res, 10));
    const first = mails(r, /server\.route\.LeakError 3 times in the last hour/);
    assert.equal(first.length, 1, r.mail.sent.map((m) => m.subject).join("\n"));
    assert.match(first[0]!.text, /Server 9\.9\.9-test \(abc12345\)/);
    assert.match(first[0]!.text, /HOSTED_ERROR_ALERT_PER_HOUR/);
    // More in the same hour, and the ten-minute tick: no second email.
    clock.t += 20 * 60 * 1000;
    for (let i = 0; i < 4; i++) await serverError(r);
    await r.app.checkAlerts();
    assert.equal(mails(r, /in the last hour/).length, 1);
    // The next hour, the line passed again: one more, with the hour's whole count (not capped at the line):
    // 65 minutes after the first email, the 4 from the 20-minute mark are 45 minutes old: the first new one is the
    // fifth in the hour, past the line, and the email says the hour's count, never fewer than 5.
    clock.t += 45 * 60 * 1000;
    for (let i = 0; i < 3; i++) await serverError(r);
    await r.app.checkAlerts();
    const hourly = mails(r, /in the last hour/);
    assert.equal(hourly.length, 2);
    const n = Number(/LeakError (\d+) times/.exec(hourly[1]!.subject)?.[1]);
    assert.ok(n >= 5 && n <= 7, hourly[1]!.subject);
    // A routine kind (someone pressed Cancel) never sends the hourly email.
    for (let i = 0; i < 5; i++) r.app.errors.count("oauth.authorize.access_denied");
    await r.app.checkAlerts();
    assert.equal(mails(r, /access_denied/).length, 0);
  });

  test("the digest: kinds, counts, window and version; once a day; nothing for a day without errors", async () => {
    const r = await open({ alerts: { to: OPS, errorsPerHour: 0, volume: () => null } });
    await oauthError(r);
    await oauthError(r);
    await serverError(r);
    await r.app.checkAlerts();
    assert.equal(mails(r, /error/).length, 0, "the day isn't over; with the line off no hourly email");
    clock.t = Date.parse("2026-12-03T00:01:00Z");
    await r.app.checkAlerts();
    const digest = mails(r, /Counterparts hosted: 3 errors on 2026-12-02 \(UTC\)/);
    assert.equal(digest.length, 1, r.mail.sent.map((m) => m.subject).join("\n"));
    const text = digest[0]!.text;
    assert.match(text, /^Errors on 2026-12-02, 00:00 to 24:00 UTC: 3\. Server 9\.9\.9-test \(abc12345\)\./);
    assert.match(text, /\n {2}2 {2}oauth\.authorize\.invalid_client\n {2}1 {2}server\.route\.LeakError\n/);
    // Again, and the next day with nothing: no more.
    await r.app.checkAlerts();
    clock.t = Date.parse("2026-12-04T00:01:00Z");
    await r.app.checkAlerts();
    assert.equal(mails(r, /errors? on /).length, 1);
    assert.equal(r.app.accounts.alertState("errors.counts"), null, "nothing left to send");
  });

  test("a failed digest is tried again; counts and what was sent survive a restart", async () => {
    let down = true;
    const sent: Mail[] = [];
    const mailer = { send: async (m: Mail): Promise<void> => (down ? Promise.reject(new Error("smtp down")) : void sent.push(m)) };
    const first = await open({ mailer });
    await serverError(first);
    await oauthError(first);
    await first.close();
    closers.splice(closers.indexOf(first.close), 1);
    // A deploy: the counts come back.
    const second = await open({ mailer });
    assert.deepEqual(second.app.errors.day(DAY), { "oauth.authorize.invalid_client": 1, "server.route.LeakError": 1 });
    clock.t = Date.parse("2026-12-03T00:01:00Z");
    await second.app.checkAlerts();
    assert.equal(sent.length, 0);
    assert.deepEqual(second.app.errors.day(DAY), { "oauth.authorize.invalid_client": 1, "server.route.LeakError": 1 }, "kept for the next check");
    down = false;
    await second.app.checkAlerts();
    assert.equal(sent.filter((m) => /2 errors on 2026-12-02/.test(m.subject)).length, 1);
    await second.close();
    closers.splice(closers.indexOf(second.close), 1);
    // Another deploy: not sent again.
    const third = await open({ mailer });
    await third.app.checkAlerts();
    assert.equal(sent.length, 1);
  });
});

describe("ERR1: the kinds", () => {
  test("only fixed labels: hostile kinds, codes and names become `other`/`Other`; at most MAX_KINDS a day", () => {
    const store = new Map<string, string>();
    const accounts = {
      alertState: (n: string) => store.get(n) ?? null,
      swapAlertState: (n: string, _from: string | null, to: string | null) => (to === null ? store.delete(n) : store.set(n, to), true),
    } as unknown as ConstructorParameters<typeof ErrorCounts>[0]["accounts"];
    const c = new ErrorCounts({ accounts, now: () => START });
    // Hostile kinds handed straight to `count`: a lowercase token fits an OAuth code's shape, and is still refused.
    for (const k of [`server.route.${EMAIL}`, `oauth.authorize.${token}`, `server.route.${token}Error`.replace("tok_", "Tok"), "server.route.Leak Error", "x".repeat(500), `server.nowhere.TypeError`, `oauth.authorize.other.x`]) c.count(k);
    // `server.route.Tok…Error` is shaped like a class name: the one hole, closed because names come from code, not requests.
    assert.deepEqual(Object.keys(c.day(DAY)).sort(), ["other", `server.route.${token.replace("tok_", "Tok")}Error`].sort());
    assert.equal(c.day(DAY)["other"], 6);
    // The builders: codes outside the list, odd names, non-errors.
    assert.equal(oauthKind("authorization.error", token), "oauth.authorize.other");
    assert.equal(oauthKind("authorization.error", "invalid_client"), "oauth.authorize.invalid_client");
    assert.equal(oauthKind("grant.error", "invalid_grant"), "oauth.token.invalid_grant");
    assert.equal(oauthKind("userinfo.error", "invalid_token"), null);
    assert.equal(serverKind("route", Object.assign(new Error(EMAIL), { name: EMAIL })), "server.route.Other");
    assert.equal(serverKind("call", new TypeError(EMAIL)), "server.call.TypeError");
    assert.equal(serverKind("door", EMAIL), "server.door.Other");
    for (const k of Object.keys(c.day(DAY))) assert.ok(isKind(k));
    // The hour's count isn't capped at the line, and a kind out of the window is forgotten.
    const clockH = { t: START };
    const h = new ErrorCounts({ accounts: { alertState: () => null, swapAlertState: () => true } as never, now: () => clockH.t, perHour: 3 });
    for (let i = 0; i < 10; i++) h.count("server.call.TypeError");
    assert.deepEqual(h.overThreshold(), [["server.call.TypeError", 10, 3]]);
    clockH.t += HOUR;
    assert.deepEqual(h.overThreshold(), []);
    // A day holds at most MAX_KINDS kinds; past it, `other`.
    const d = new ErrorCounts({ accounts: { alertState: () => null, swapAlertState: () => true } as never, now: () => START });
    for (let i = 0; i < MAX_KINDS + 10; i++) d.count(`server.route.E${String(i)}Error`);
    assert.equal(Object.keys(d.day(DAY)).length, MAX_KINDS + 1);
    assert.equal(d.day(DAY)["other"], 10);
    // A stored state with a hostile kind is read back without it.
    store.set("errors.counts", JSON.stringify({ days: { [DAY]: { [`oauth.authorize.${token}`]: 4, "server.call.TypeError": 2 } } }));
    assert.deepEqual(new ErrorCounts({ accounts, now: () => START }).day(DAY), { "server.call.TypeError": 2 });
  });

  test("HOSTED_ERROR_ALERT_PER_HOUR: a whole number sets the line, 0 turns it off; malformed: the default, with a warning", () => {
    assert.deepEqual(opsEnv({ HOSTED_ALERT_EMAIL: OPS, HOSTED_ERROR_ALERT_PER_HOUR: " 5 " }), { alerts: { to: OPS, errorsPerHour: 5 }, warnings: [] });
    assert.deepEqual(opsEnv({ HOSTED_ALERT_EMAIL: OPS, HOSTED_ERROR_ALERT_PER_HOUR: "0" }), { alerts: { to: OPS, errorsPerHour: 0 }, warnings: [] });
    const bad = opsEnv({ HOSTED_ALERT_EMAIL: OPS, HOSTED_ERROR_ALERT_PER_HOUR: "lots" });
    assert.deepEqual(bad.alerts, { to: OPS });
    assert.equal(bad.warnings.length, 1);
    assert.ok(!bad.warnings[0]!.includes("lots"));
  });
});

describe("ERR1 review of #920", () => {
  test("an error whose name getter throws: still logged (onError told), counted as server.route.Other", async () => {
    const told: string[] = [];
    const r = await open({ onError: (where) => told.push(where) });
    assert.equal((await serverError(r, "throwing-name")).status, 500);
    assert.deepEqual(told, ["route"]);
    assert.deepEqual(r.app.errors.day(DAY), { "server.route.Other": 1 });
  });

  test("a storm across kinds: ONE hourly email naming every kind past its line; next hour, one more", async () => {
    const r = await open({ alerts: { to: OPS, errorsPerHour: 3, volume: () => null } });
    const kinds = ["oauth.authorize.invalid_client", "oauth.authorize.invalid_request", "oauth.authorize.invalid_scope", "oauth.register.invalid_client_metadata", "oauth.token.invalid_client", "oauth.revoke.invalid_request"];
    // Two through the door (under the line), then the rest at once (no await between: the first kind past its
    // line pokes the check, which runs after them).
    for (let i = 0; i < 2; i++) await serverError(r);
    r.app.errors.count("server.route.LeakError");
    for (const k of kinds) for (let i = 0; i < 4; i++) r.app.errors.count(k);
    await r.app.checkAlerts();
    const hourly = mails(r, /in the last hour/);
    assert.equal(hourly.length, 1, hourly.map((m) => m.subject).join("\n"));
    assert.match(hourly[0]!.subject, /7 kinds of error past their line in the last hour/);
    for (const k of [...kinds, "server.route.LeakError"]) assert.ok(hourly[0]!.text.includes(k), k);
    // More within the hour, a new kind among them: still one.
    clock.t += 30 * 60 * 1000;
    for (let i = 0; i < 5; i++) r.app.errors.count("oauth.authorize.unsupported_response_type");
    await r.app.checkAlerts();
    assert.equal(mails(r, /in the last hour/).length, 1);
    // The next hour: one more, naming what is past its line now.
    clock.t += 31 * 60 * 1000;
    await r.app.checkAlerts();
    const again = mails(r, /in the last hour/);
    assert.equal(again.length, 2);
    assert.match(again[1]!.subject, /oauth\.authorize\.unsupported_response_type 5 times in the last hour/);
    assert.notEqual(r.app.accounts.alertState("errors.hour"), null, "the cap's state is kept in the control database");
  });

  test("invalid_grant has its own line (ten times N); access_denied is digest-only", async () => {
    const r = await open({ alerts: { to: OPS, errorsPerHour: 3, volume: () => null } });
    for (let i = 0; i < 29; i++) r.app.errors.count("oauth.token.invalid_grant");
    for (let i = 0; i < 50; i++) r.app.errors.count("oauth.authorize.access_denied");
    await r.app.checkAlerts();
    assert.equal(mails(r, /in the last hour/).length, 0, "29 of a line of 30, and Cancel: nothing");
    r.app.errors.count("oauth.token.invalid_grant");
    await r.app.checkAlerts();
    const hourly = mails(r, /in the last hour/);
    assert.equal(hourly.length, 1);
    assert.match(hourly[0]!.subject, /oauth\.token\.invalid_grant 30 times in the last hour/);
    assert.match(hourly[0]!.text, /oauth\.token\.invalid_grant {2}\(line 30\)/);
    assert.ok(!hourly[0]!.text.includes("access_denied"));
    clock.t = Date.parse("2026-12-03T00:05:00Z");
    await r.app.checkAlerts();
    assert.match(mails(r, /errors on 2026-12-02/)[0]!.text, /50 {2}oauth\.authorize\.access_denied {2}\(routine\)/);
  });

  test("the OAuth library's own server_error: counted once as server.oauth.<Name>, and logged (onError, `auth`)", async () => {
    const told: { where: string; store: string | null }[] = [];
    const r = await open({ onError: (where, store) => told.push({ where, store }) });
    r.app.oauth.provider.emit("server_error", {}, new TypeError(`${EMAIL} ${token}`));
    assert.deepEqual(r.app.errors.day(DAY), { "server.oauth.TypeError": 1 });
    assert.deepEqual(told, [{ where: "auth", store: null }]);
  });
});
