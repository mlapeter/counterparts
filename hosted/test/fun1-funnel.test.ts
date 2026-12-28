/**
 * FUN1: `main.ts funnel`, as a process, on a throwaway data root seeded through a real `createApp`
 * (sign-ups by emailed link, real OAuth connects for each kind of AI, real tool calls on `/mcp`, a
 * disconnect, a pending delete, a delete, our own and test accounts, a reviewer). Then: the counts, the
 * exclusions, which AI, that no address or id comes out, and that it makes and changes nothing.
 *
 * Dates: the app runs on a clock this test can set back, so some sign-ups land two weeks ago; the child
 * reads the real clock. Mid-week, so a Monday arriving during the test can't move anyone across a line.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { after, before, describe, test } from "node:test";

import { scriptArgs } from "../../src/adapters/runtime.js";
import { foldWal, openDb } from "../../src/core/store/db.js";
import { aiOf, likeOf, OUR_ADDRESSES, renderFunnel } from "../src/funnel.js";
import { weekLabel, weekStart } from "../src/signups.js";
import { MAIN, tempRoot, tool } from "./helpers.js";
import { bearer, Browser, CALLBACK, CLAUDE_CODE_CIMD, CLAUDE_CODE_CIMD_URL, connect, csrfOf, rig, signInByLink } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

const DAY = 24 * 60 * 60 * 1000;
const WEEK = 7 * DAY;
const midWeekAgo = (weeks: number): number => weekStart(Date.now()) - weeks * WEEK + 2.5 * DAY;

const CLAUDE_AI_URL = "https://claude.ai/oauth/mcp-oauth-client-metadata";
const CLAUDE_AI_CIMD = { client_id: CLAUDE_AI_URL, client_name: "Claude", client_uri: "https://claude.ai", redirect_uris: [CALLBACK], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" };
const CHATGPT = JSON.parse(readFileSync(new URL("./fixtures/chatgpt-client.json", import.meta.url), "utf8")) as Record<string, unknown> & { client_id: string; redirect_uris: string[] };
const RELAYS = ["https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-fun1-project", "https://oauth-redirect-sandbox.googleusercontent.com/r/user_bound_custom-mcp-fun1-project"];

let tmp: { root: string; remove: () => void };
let data: string;
/** Every id and address that went in: none may come out. */
const secrets: string[] = [];
let ourEnvAddress = "";

/** The app's clock: real time, less `back`. */
let back = 0;

async function signUp(r: Rig, email: string): Promise<string> {
  const browser = "fun1-browser";
  const link = r.app.accounts.requestLink({ email, inviteCode: r.app.accounts.createInvite().code, timeZone: "America/Denver", browser });
  assert.ok(link.send);
  const used = r.app.accounts.useLink({ token: link.token, browser });
  assert.ok(used.ok && used.created);
  remember(email, used.personId);
  return used.personId;
}

function remember(email: string, personId: string): void {
  secrets.push(email, personId);
  const storeId = (r_ as Rig).app.accounts.person(personId)?.storeId;
  if (storeId) secrets.push(storeId);
}
let r_: Rig | null = null;

/** A connect through the real OAuth door, as `email` (a sign-up by invite when new). */
async function connectAs(r: Rig, email: string, opts: { clientId?: string; redirectUri?: string }): Promise<{ access: string; personId: string; clientId: string }> {
  const known = r.app.accounts.personByIdentity("email", email);
  const c = await connect(r, { ...opts, email, invite: known === null ? r.app.accounts.createInvite().code : "" });
  const personId = r.app.accounts.personByIdentity("email", email)!;
  if (known === null) remember(email, personId);
  secrets.push(c.clientId);
  return { access: c.access, personId, clientId: c.clientId };
}

async function register(r: Rig, body: Record<string, unknown>): Promise<string> {
  const res = await fetch(`${r.origin}/oauth/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  assert.equal(res.status, 201);
  return String(((await res.json()) as Record<string, unknown>)["client_id"]);
}

/** Folded and closed with no `-wal` or `-shm` beside it, as a stopped volume. */
function settle(path: string): void {
  const db = openDb(path);
  foldWal(db);
  db.close();
  for (const f of [`${path}-wal`, `${path}-shm`]) rmSync(f, { force: true });
}

function everything(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      const s = statSync(p);
      if (s.isDirectory()) {
        out[`${relative(root, p)}/`] = "dir";
        walk(p);
      } else out[relative(root, p)] = `${String(s.size)} ${createHash("sha256").update(readFileSync(p)).digest("hex")} ${String(s.mtimeMs)}`;
    }
  };
  walk(root);
  return out;
}

function funnel(args: string[] = [], extra: Record<string, string> = {}): { status: number | null; stdout: string; stderr: string } {
  const env = { PATH: process.env["PATH"] ?? "/usr/bin:/bin", HOME: tmp.root, COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1", HOSTED_DATA_ROOT: data, PUBLIC_ORIGIN: "https://app.counterparts.ai", ...extra };
  return spawnSync(process.execPath, [...scriptArgs(MAIN), "funnel", ...args], { env, encoding: "utf8", timeout: 60_000 });
}

/** The week row for `weeksAgo` as numbers: signed up, opened, connected, used, used 7d, total. */
function weekRow(out: string, label: string): number[] {
  const line = out.split("\n").find((l) => l.trimStart().startsWith(`${label} `));
  assert.ok(line !== undefined, `a row for ${label}:\n${out}`);
  return line
    .trim()
    .split(/\s+/)
    .slice(1, 7)
    .map((n) => Number(n));
}

const aiCount = (out: string, ai: string): number => Number(new RegExp(`^  ${ai.replace(".", "\\.")}\\s+(\\d+)$`, "m").exec(out)?.[1]);

describe("FUN1: main.ts funnel on a volume seeded through createApp", () => {
  before(async () => {
    tmp = tempRoot("fun1");
    data = join(tmp.root, "data");
    const r = await rig(tmp.root, { now: () => Date.now() - back });
    r_ = r;
    r.cimd.set(CLAUDE_AI_URL, CLAUDE_AI_CIMD);
    r.cimd.set(CLAUDE_CODE_CIMD_URL, CLAUDE_CODE_CIMD);
    r.cimd.set(CHATGPT.client_id, CHATGPT);
    try {
      // Two weeks ago: one who only signed up; one whose only tool call was that day (no connection on record now).
      back = Date.now() - midWeekAgo(2);
      await signUp(r, "ann@example.com");
      const bo = await signUp(r, "bo@example.com");
      assert.ok(r.app.accounts.noteSeen(bo));
      // An old sign-up who came back this week, by a real tool call (ChatGPT).
      const cy = await signUp(r, "cy@example.com");
      back = 0;

      const chat = await connectAs(r, "cy@example.com", { clientId: CHATGPT.client_id, redirectUri: CHATGPT.redirect_uris[0]! });
      assert.equal(chat.personId, cy);
      await tool(`${r.origin}/mcp`, "status", {}, bearer(chat.access));

      // This week, through the web door: one signs up and looks at the account page and the dashboard (a look
      // makes no store): signed up. One downloads their memory from the account page, which makes it: opened.
      const joy = new Browser(r.origin);
      await signInByLink(r, joy, "joy@example.com", r.app.accounts.createInvite().code, "/account");
      remember("joy@example.com", r.app.accounts.personByIdentity("email", "joy@example.com")!);
      assert.equal((await joy.go("/account")).status, 200);
      await (await joy.go("/dashboard/")).text();
      await (await joy.go("/dashboard/api/memories")).text();
      const dee = new Browser(r.origin);
      await signInByLink(r, dee, "dee@example.com", r.app.accounts.createInvite().code, "/account");
      remember("dee@example.com", r.app.accounts.personByIdentity("email", "dee@example.com")!);
      const account = await (await dee.go("/account")).text();
      assert.equal((await dee.form("/account/export", { csrf: csrfOf(account) })).status, 200);
      // claude.ai and Claude Code, the same person, no tool call: connected, counted under both.
      await connectAs(r, "eve@example.com", { clientId: CLAUDE_AI_URL });
      await connectAs(r, "eve@example.com", { clientId: CLAUDE_CODE_CIMD_URL, redirectUri: "http://127.0.0.1/callback" });
      // Some other client by DCR, then disconnected: its Allow event keeps it connected.
      const fay = await connectAs(r, "fay@example.com", {});
      const conn = await r.app.oauth.connections.list(fay.personId);
      assert.equal(conn.length, 1);
      await r.app.oauth.connections.disconnect(fay.personId, conn[0]!.id);
      assert.equal((await r.app.oauth.connections.list(fay.personId)).length, 0);
      // Gemini through its relay, connected, with a tool call: used this week.
      const gemini = await register(r, { client_name: "Google", redirect_uris: RELAYS, grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" });
      const gus = await connectAs(r, "gus@example.com", { clientId: gemini, redirectUri: RELAYS[0]! });
      await tool(`${r.origin}/mcp`, "status", {}, bearer(gus.access));
      // A pending delete: still an account; used, by claude.ai, its connection revoked by the delete.
      const hal = await connectAs(r, "hal@example.com", { clientId: CLAUDE_AI_URL });
      await tool(`${r.origin}/mcp`, "status", {}, bearer(hal.access));
      assert.notEqual(await r.app.scheduleDelete(hal.personId), null);
      // A deleted account.
      const ida = await signUp(r, "ida@example.com");
      await r.app.deleteAccount(ida);

      // Ours and test accounts: one connected and used, the rest signed up.
      const walk = await connectAs(r, "etienne+walk3@counterparts.ai", { clientId: CLAUDE_AI_URL });
      await tool(`${r.origin}/mcp`, "status", {}, bearer(walk.access));
      await signUp(r, "etienne@counterparts.ai");
      await signUp(r, "x.cptest.1@example.com");
      ourEnvAddress = "owner.one@example.org";
      await signUp(r, ourEnvAddress);
      const reviewer = r.app.accounts.createReviewer({ email: "reviewer@example.net", days: 30 });
      assert.ok(!("refusal" in reviewer));
      secrets.push("reviewer@example.net", reviewer.personId, reviewer.storeId);
    } finally {
      await r.close();
    }
    settle(join(data, "control", "accounts.sqlite"));
    settle(join(data, "control", "oauth.sqlite"));
  });
  after(() => tmp.remove());

  test("the counts, per week and per AI, with ours left out; nothing of anyone comes out; nothing changes", () => {
    const before = everything(data);
    const out = funnel([], { HOSTED_FUNNEL_OURS: ` ${ourEnvAddress}, ` });
    assert.equal(out.status, 0, out.stderr);
    const text = out.stdout;
    if (process.env["FUN1_SHOW"] === "1") console.log(text);

    assert.match(text, /^excluded: 5 \(our own, test and reviewer accounts; built-in patterns and 1 from HOSTED_FUNNEL_OURS\)$/m);
    assert.match(text, /^counted: 9 /m);
    assert.match(text, /^deleted: 1 /m);
    assert.match(text, /^not in these tables: a link asked for and never used/m);

    // signed up, opened, connected, used, used 7d, total
    assert.deepEqual(weekRow(text, weekLabel(weekStart(midWeekAgo(2)))), [1, 0, 0, 1, 1, 3]);
    assert.deepEqual(weekRow(text, weekLabel(weekStart(midWeekAgo(1)))), [0, 0, 0, 0, 0, 0]);
    assert.deepEqual(weekRow(text, weekLabel(weekStart(Date.now()))), [1, 1, 2, 0, 2, 6]);
    assert.deepEqual(weekRow(text, "all"), [2, 1, 2, 1, 3, 9]);
    assert.match(text, /^of the 4 who used it, 1 made their last tool call on a later UTC day than they signed up/m);

    assert.match(text, /^which AI, for the 6 connected or used \(a person with more than one is counted under each; people with more than one: 1\):$/m);
    assert.equal(aiCount(text, "claude.ai"), 2); // eve, hal (from the Allow event: the delete revoked the grant)
    assert.equal(aiCount(text, "Claude Code"), 1);
    assert.equal(aiCount(text, "ChatGPT"), 1);
    assert.equal(aiCount(text, "Gemini"), 1);
    assert.equal(aiCount(text, "other"), 1); // fay, disconnected
    assert.equal(aiCount(text, "unknown"), 1); // bo

    // No address, no id: no "@" anywhere, and none of what went in.
    assert.ok(!text.includes("@"), text);
    for (const s of secrets) assert.ok(!text.includes(s), `the output carries ${s.slice(0, 6)}…`);
    // stderr carries only the library's runtime warning under bun, and nothing of anyone either.
    assert.ok(!out.stderr.includes("@"));
    for (const s of secrets) assert.ok(!out.stderr.includes(s));
    // Read-only, and no person's store opened: every file the same, none made.
    assert.deepEqual(everything(data), before);
  });

  test("without the env's patterns, its address is counted; --include-ours counts everyone", () => {
    const plain = funnel();
    assert.equal(plain.status, 0, plain.stderr);
    assert.match(plain.stdout, /^excluded: 4 \(.*built-in patterns only; HOSTED_FUNNEL_OURS is not set\)$/m);
    assert.match(plain.stdout, /^counted: 10 /m);
    const all = funnel(["--include-ours"]);
    assert.equal(all.status, 0, all.stderr);
    assert.match(all.stdout, /^excluded: none /m);
    assert.match(all.stdout, /^counted: 14 /m);
    assert.deepEqual(weekRow(all.stdout, "all"), [6, 1, 2, 1, 4, 14]);
    for (const out of [plain.stdout, all.stdout]) {
      assert.ok(!out.includes("@"));
      for (const s of secrets) assert.ok(!out.includes(s));
    }
    const bad = funnel(["--everyone"]);
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /usage: funnel \[--include-ours\]/);
  });

  test("no accounts database: a fixed refusal, nothing made", () => {
    const empty = join(tmp.root, "empty");
    const out = spawnSync(process.execPath, [...scriptArgs(MAIN), "funnel"], { env: { PATH: process.env["PATH"] ?? "/usr/bin:/bin", HOME: tmp.root, COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1", HOSTED_DATA_ROOT: empty, PUBLIC_ORIGIN: "https://app.counterparts.ai" }, encoding: "utf8", timeout: 60_000 });
    assert.equal(out.status, 1);
    assert.match(out.stderr, /funnel: there is no control\/accounts\.sqlite on this volume/);
    assert.throws(() => statSync(empty));
  });
});

describe("FUN1: the pieces", () => {
  test("address globs become LIKE patterns, the SQL wildcards escaped", () => {
    assert.equal(likeOf("etienne*@counterparts.ai"), "etienne%@counterparts.ai");
    assert.equal(likeOf(" A_B%c\\@X.org "), "a\\_b\\%c\\\\@x.org");
    assert.ok(OUR_ADDRESSES.includes("*cptest*"));
  });

  test("which AI, in fixed words: never the client's own name", () => {
    assert.equal(aiOf(CLAUDE_AI_URL, undefined), "claude.ai");
    assert.equal(aiOf(CLAUDE_CODE_CIMD_URL, undefined), "Claude Code");
    assert.equal(aiOf("https://chatgpt.com/oauth/client.json", undefined), "ChatGPT");
    assert.equal(aiOf("dcr-1", { client_name: "Google", redirect_uris: RELAYS }), "Gemini");
    assert.equal(aiOf("dcr-2", { client_name: "Google", redirect_uris: ["https://1.2.3.4.bc.googleusercontent.com/r/x"] }), "other");
    assert.equal(aiOf("dcr-3", { client_name: "mallory@evil.example" }), "other");
  });

  test("an empty volume renders the heading and zeros", () => {
    const text = renderFunnel({ people: [], excluded: 0, extraPatterns: 0, deleted: 0, noOauthDb: true }, Date.now());
    assert.match(text, /^  all\s+0\s+0\s+0\s+0\s+0\s+0$/m);
    assert.match(text, /^note: there is no control\/oauth\.sqlite/m);
    assert.match(text, /^sign-in emails asked for, and used .*\n  nothing counted yet$/m);
  });
});
