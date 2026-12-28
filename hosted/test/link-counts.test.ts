/**
 * The daily totals of sign-in links asked for and used (`link-counts.ts`), through the real door: a real `createApp`,
 * a browser that asks at `/login`, presses the emailed link or types its code, and `main.ts funnel` as a process.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { scriptArgs } from "../../src/adapters/runtime.js";
import { openDb } from "../../src/core/store/db.js";
import type { AppOptions } from "../src/app.js";
import { demoCountsBlock } from "../src/demo-counts.js";
import { likeOf, OUR_ADDRESSES } from "../src/funnel.js";
import { ARRIVAL_COUNT, LINK_POT, LinkCounts, renderLinkCounts } from "../src/link-counts.js";
import { eventLine } from "../src/main.js";
import { MAIN, pressLink, tempRoot } from "./helpers.js";
import { Browser, connect, csrfOf, rig, signInByLink } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

const DAY = 24 * 60 * 60 * 1000;
const utc = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

let tmp: { root: string; remove: () => void };
let r: Rig | null = null;
let at = 0;

async function start(extra: Partial<AppOptions> = {}): Promise<Rig> {
  r = await rig(tmp.root, { now: () => at, ...extra });
  return r;
}

/** Ask for a link at the form, as a person does. The answer's page. */
async function ask(b: Browser, email: string, next = "/account"): Promise<string> {
  const form = await (await b.go(`/login?next=${encodeURIComponent(next)}`)).text();
  const res = await b.form("/login", { csrf: csrfOf(form), email, tz: "America/Denver", next });
  assert.equal(res.status, 200);
  return res.text();
}
const linkOf = (x: Rig, i = -1): string => /https?:\/\/\S+/.exec(x.mail.sent.at(i)!.text)![0];
const codeOf = (x: Rig): string => /\b(\d{6})\b/.exec(x.mail.sent.at(-1)!.text)![1]!;

/** Every count in the pot, as `day name` to n, once the server's own after-the-answer count has run. */
const counts = async (x: Rig): Promise<Record<string, number>> => {
  await new Promise((done) => setImmediate(done));
  return Object.fromEntries(x.app.accounts.dayCounts.since(LINK_POT, "2000-01-01").map((c) => [`${c.day} ${c.name}`, c.n]));
};

describe("sign-in links asked for and used, by the day", () => {
  beforeEach(() => {
    tmp = tempRoot("link-counts");
    at = Math.floor(Date.now() / DAY) * DAY + 12 * 60 * 60 * 1000;
  });
  afterEach(async () => {
    await r?.close();
    r = null;
    tmp.remove();
  });

  test("a new person: the link, the code, and one who never uses it; Send again is one ask", async () => {
    const x = await start();
    const d = utc(at);
    await ask(new Browser(x.origin), "never@example.com");
    assert.deepEqual(await counts(x), { [`${d} new:asked`]: 1, [`${d} new:emails`]: 1 });

    const ann = new Browser(x.origin);
    await ask(ann, "ann@example.com");
    await ask(ann, "Ann@Example.com ");
    assert.equal((await pressLink(ann, linkOf(x))).status, 303);
    // The first email's link still works, and is no second use.
    assert.equal((await pressLink(ann, linkOf(x, -2))).status, 303);

    const bo = new Browser(x.origin);
    const sent = await ask(bo, "bo@example.com");
    const wrong = codeOf(x) === "111111" ? "222222" : "111111";
    assert.equal((await bo.form("/login/code", { csrf: csrfOf(sent), email: "bo@example.com", code: wrong, next: "/account" })).status, 400);
    assert.equal((await bo.form("/login/code", { csrf: csrfOf(sent), email: "bo@example.com", code: codeOf(x), next: "/account" })).status, 303);

    assert.deepEqual(await counts(x), { [`${d} new:asked`]: 3, [`${d} new:emails`]: 4, [`${d} new:used:link`]: 1, [`${d} new:used:code`]: 1 });
    // A bad address makes no link and no count; opening a link without a press isn't a use.
    await new Browser(x.origin).go(linkOf(x));
    const form = await (await bo.go("/login?keep=0")).text();
    await bo.form("/login", { csrf: csrfOf(form), email: "not an address", next: "/account" });
    assert.equal(Object.values(await counts(x)).reduce((a, b) => a + b, 0), 9);
  });

  test("someone with an account is counted apart, whichever browser", async () => {
    const x = await start();
    const d = utc(at);
    await signInByLink(x, new Browser(x.origin), "cy@example.com", "", "/account");
    await signInByLink(x, new Browser(x.origin), "cy@example.com", "", "/account");
    assert.deepEqual(await counts(x), { [`${d} known:asked`]: 1, [`${d} known:emails`]: 1, [`${d} known:used:link`]: 1, [`${d} new:asked`]: 1, [`${d} new:emails`]: 1, [`${d} new:used:link`]: 1 });
  });

  test("a link used after midnight counts on the day it was asked for", async () => {
    at = Math.floor(at / DAY) * DAY + DAY - 5 * 60 * 1000;
    const x = await start();
    const d = utc(at);
    const b = new Browser(x.origin);
    await ask(b, "dee@example.com");
    at += 10 * 60 * 1000;
    assert.notEqual(utc(at), d);
    assert.equal((await pressLink(b, linkOf(x))).status, 303);
    assert.deepEqual(await counts(x), { [`${d} new:asked`]: 1, [`${d} new:emails`]: 1, [`${d} new:used:link`]: 1 });
  });

  test("ours, a named address of ours and a reviewer are not counted at all", async () => {
    const x = await start({ ourAddresses: [...OUR_ADDRESSES, "owner.one+*@example.org"] });
    await signInByLink(x, new Browser(x.origin), "walk.cptest.1@example.com", "", "/account");
    await signInByLink(x, new Browser(x.origin), "owner.one+a@example.org", "", "/account");
    assert.ok(!("refusal" in x.app.accounts.createReviewer({ email: "reviewer@example.net", days: 30 })));
    await signInByLink(x, new Browser(x.origin), "reviewer@example.net", "", "/account");
    assert.deepEqual(await counts(x), {});
    // The match is the funnel's own.
    assert.equal(likeOf("owner.one+*@example.org"), "owner.one+%@example.org");
  });

  test("a sign-up in the middle of connecting an AI is counted, and as that too", async () => {
    const x = await start();
    const d = utc(at);
    await connect(x, { email: "eve@example.com" });
    assert.deepEqual(await counts(x), { [`${d} new:asked`]: 1, [`${d} new:asked:connecting`]: 1, [`${d} new:emails`]: 1, [`${d} new:used:connecting`]: 1, [`${d} new:used:link`]: 1 });
  });

  test("an email the mail service refuses is counted as asked and as failed; the page says the same", async () => {
    const x = await start({ mailer: { send: () => Promise.reject(new Error("no")) } });
    const d = utc(at);
    assert.match(await ask(new Browser(x.origin), "fay@example.com"), /Check your email/);
    assert.deepEqual(await counts(x), { [`${d} new:asked`]: 1, [`${d} new:emails`]: 1, [`${d} new:mail-failed`]: 1 });
  });

  test("counting that fails changes no sign-in, and is said once with no address", async () => {
    const said: string[] = [];
    const x = await start({ onEvent: (name, store, detail) => void said.push(eventLine(name, store, detail)) });
    const db = openDb(join(tmp.root, "data", "control", "accounts.sqlite"));
    db.exec("DROP TABLE day_counts");
    db.close();
    const gus = new Browser(x.origin);
    assert.equal((await signInByLink(x, gus, "gus@example.com", "", "/account")).status, 303);
    assert.equal((await gus.go("/account")).status, 200);
    assert.notEqual(x.app.accounts.personByIdentity("email", "gus@example.com"), null);
    const mine = said.filter((l) => l.includes("links.count.failed"));
    assert.equal(mine.length, 1);
    assert.ok(!mine[0]!.includes("@"));
  });

  test("funnel prints them, reads only, names no one; the demo's counts don't have them", async () => {
    const x = await start();
    const d = utc(at);
    await ask(new Browser(x.origin), "hal@example.com");
    await signInByLink(x, new Browser(x.origin), "ida@example.com", "", "/account");
    await signInByLink(x, new Browser(x.origin), "ida@example.com", "", "/account");
    const names = x.app.accounts.dayCounts.since(LINK_POT, d).map((c) => c.name).join(" ");
    assert.ok(!/@|example|hal|ida/.test(names), names);
    assert.deepEqual(demoCountsBlock(x.app.accounts.dayCounts, x.app.accounts.spend, at).days, []);

    // Beside the running server, on its live files.
    const file = join(tmp.root, "data", "control", "accounts.sqlite");
    const sha = (): string => createHash("sha256").update(readFileSync(file)).digest("hex");
    const before = sha();
    const env = { PATH: process.env["PATH"] ?? "/usr/bin:/bin", HOME: tmp.root, COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1", HOSTED_DATA_ROOT: join(tmp.root, "data"), PUBLIC_ORIGIN: "https://app.counterparts.ai" };
    const run = (cmd: string[]): string => {
      const out = spawnSync(process.execPath, [...scriptArgs(MAIN), ...cmd], { env, encoding: "utf8", timeout: 60_000 });
      assert.equal(out.status, 0, out.stderr);
      return out.stdout;
    };
    const text = run(["funnel"]);
    if (process.env["LINKS_SHOW"] === "1") console.log(text);
    assert.match(text, new RegExp(`^  counted since ${d}, a part day; every day since$`, "m"));
    assert.match(text, new RegExp(`^  ${d}\\s+2\\s+1\\s+50%\\s+1\\s+0\\s+2\\s+0`, "m"));
    assert.match(text, /people with an account already:\n  all\s+1\s+1\s+100%\s+1\s+0\s+1\s+0$/m);
    assert.ok(!text.includes("@"));
    assert.equal(sha(), before);
    assert.match(run(["demo-digest", "--day", d]), /^visitors: 0$/m);
  });

  test("the table: 14 days at most, empty days shown, nothing counted yet said", () => {
    const now = Date.UTC(2031, 0, 20, 9);
    assert.deepEqual(renderLinkCounts({ first: null, rows: [] }, now).slice(1), ["  nothing counted yet"]);
    const rows = [
      { day: "2031-01-19", name: "new:asked", n: 3 },
      { day: "2031-01-19", name: "new:used:link", n: 1 },
      { day: "2031-01-19", name: "new:used:code", n: 1 },
    ];
    const old = renderLinkCounts({ first: "2030-12-01", rows }, now).join("\n");
    assert.equal(old.match(/^  2031-01-\d\d /gm)!.length, 14);
    assert.match(old, /^  2031-01-19\s+3\s+2\s+67%\s+1\s+1\s+0\s+0$/m);
    assert.match(old, /^  2031-01-20\s+0\s+0\s+-\s.*\(so far\)$/m);
    assert.match(old, /the last 14 days/);
    assert.equal(renderLinkCounts({ first: "2031-01-19", rows }, now).join("\n").match(/^  2031-01-\d\d /gm)!.length, 2);
  });

  test("the page after Allow: ours are left out, a finish needs its page, once, and goes on the page's day", async () => {
    const x = await start();
    const { accounts } = x.app;
    const person = async (email: string): Promise<string> => {
      await signInByLink(x, new Browser(x.origin), email, x.app.accounts.createInvite().code, "/account");
      return accounts.personByIdentity("email", email)!;
    };
    const wren = await person("wren@example.com");
    const ours = await person("walker@ours.example");
    const c = new LinkCounts({ accounts, ours: [likeOf("*@ours.example")], now: () => at });
    const day = utc(at);
    c.arrivalShown(ours, "g-ours");
    c.arrivalFinished("g-ours");
    c.arrivalFinished("g-never-shown");
    c.arrivalShown(wren, "g1");
    at += DAY;
    c.arrivalFinished("g1");
    c.arrivalFinished("g1");
    const page = Object.fromEntries(Object.entries(await counts(x)).filter(([k]) => k.includes("after-allow")));
    assert.deepEqual(page, { [`${day} ${ARRIVAL_COUNT.shown}`]: 1, [`${day} ${ARRIVAL_COUNT.finished}`]: 1 });
    assert.match(renderLinkCounts({ first: day, rows: accounts.dayCounts.since(LINK_POT, day) }, at).join("\n"), /page after Allow on claude\.ai: shown 1 times, the connect then finished 1/);
  });
});
