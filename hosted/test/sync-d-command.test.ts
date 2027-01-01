/**
 * `counterparts sync`, as a person runs it, against the real server: the sign-in
 * through a browser, two computers and the online memory, the background
 * worker, a token that ran out, one taken back on the account page, and off.
 * Invented text; every store in a temp folder.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

import { runOnce } from "../../src/adapters/claude-code/bin/runner.js";
import { run } from "../../src/adapters/cli/index.js";
import { openServer } from "../../src/adapters/mcp/index.js";
import type { FetchLike } from "../../src/adapters/sync/http-log.js";
import { NODE_HOOKS } from "../../src/adapters/runtime.js";
import { readSignIn, signInPath, writeSignIn } from "../../src/adapters/sync/sign-in-file.js";
import { Store } from "../../src/core/store/index.js";
import { Browser, csrfOf, followAllow, rig, signInByLink } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

/** These words, as a pattern. */
const words = (w: string): RegExp => new RegExp(w.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&"));
const EMAIL = "someone@example.com";
let root: string;
let r: Rig;
before(async () => {
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-d-command-"));
  r = await rig(join(root, "hosted"), { sync: true });
  browser = new Browser(r.origin);
});
after(async () => {
  await r.close();
  rmSync(root, { recursive: true, force: true });
});

let browser: Browser;
/** What a person does in the browser page the command opened. */
async function press(url: string, decision: "allow" | "deny" = "allow"): Promise<void> {
  let res = await browser.go(url);
  for (let i = 0; i < 12; i += 1) {
    if (res.status === 200) {
      const html = await res.text();
      if (!html.includes("decision")) break;
      res = await followAllow(browser, await browser.form(new URL(res.url).pathname, { csrf: csrfOf(html), decision }));
      continue;
    }
    const at = new URL(res.headers.get("location") ?? "", r.origin);
    if (at.origin !== r.origin) return void (await fetch(at));
    res = at.pathname === "/login" ? await signInByLink(r, browser, EMAIL, "", at.searchParams.get("next")!) : await browser.go(at.toString());
  }
  throw new Error(`the browser stopped at ${res.url}: ${String(res.status)}`);
}

const dirOf = (name: string): string => join(root, name);
async function cli(name: string, args: string[], over: { press?: "allow" | "deny"; fetch?: FetchLike } = {}): Promise<{ code: number; text: string }> {
  const out: string[] = [];
  let pressed: Promise<void> = Promise.resolve();
  const code = await run([...args, "--dir", dirOf(name)], {
    io: { out: (l) => out.push(l), err: (l) => out.push(l) },
    env: {},
    home: join(root, "home"),
    sync: { ...(over.fetch === undefined ? {} : { fetch: over.fetch }), open: (url) => void (pressed = press(url, over.press)) },
  });
  await pressed;
  return { code, text: out.join("\n") };
}
const on = (name: string, over = {}): ReturnType<typeof cli> => cli(name, ["sync", "--on", "--server", r.origin], over);
async function remember(name: string, text: string): Promise<string> {
  const server = openServer({ dir: dirOf(name), session: `sess_${name}`, scope: dirOf(name), timeZone: "UTC" });
  try {
    return String((await server.call("remember", { text })).structuredContent["id"]);
  } finally {
    server.counterpart.close();
  }
}
function holds(name: string, id: string): boolean {
  const store = Store.open({ dir: dirOf(name), observer: true });
  try {
    return store.row(id) !== undefined;
  } finally {
    store.close();
  }
}

test("on, on a second computer, and what one remembers the other has", async () => {
  for (const name of ["laptop", "mini"]) await cli(name, ["init"]);
  assert.match((await cli("laptop", ["sync"])).text, words("Sync is off. This memory is only on this computer."));
  const early = await remember("laptop", "The kiln was bought at an auction in spring.");

  const said = await on("laptop");
  assert.ok(said.text.includes("Sync is on with 127.0.0.1"), said.text);
  assert.equal(said.code, 0);
  // The way back: this memory as it was, sync and all it brings left out.
  const copy = /as it was is in (.+)/.exec(said.text)![1]!;
  const was = Store.open({ dir: copy, observer: true });
  assert.notEqual(was.row(early), undefined);
  assert.equal(was.syncRead((t) => t.on()), false);
  was.close();
  // The sign-in is its owner's alone, and nobody reads it off the screen.
  const kept = readSignIn(dirOf("laptop"))!;
  assert.equal(statSync(signInPath(dirOf("laptop"))).mode & 0o777, 0o600);
  for (const secret of [kept.access, kept.refresh]) assert.ok(!said.text.includes(secret), said.text);

  assert.equal((await on("mini")).code, 0);
  assert.equal(holds("mini", early), true);
  const late = await remember("mini", "The tide table hangs by the door.");
  assert.match((await cli("mini", ["sync"])).text, words("still to send"));
  assert.equal((await cli("mini", ["sync", "--now"])).code, 0);
  assert.equal((await cli("laptop", ["sync", "--now"])).code, 0);
  assert.equal(holds("laptop", late), true);
});

test("the background worker does it by itself, and with no network finishes its other work", async () => {
  const id = await remember("laptop", "The glaze is kept under the stairs.");
  const config = (name: string) => ({ dataDir: dirOf(name), snapshots: { enabled: false } }) as never;
  const offline: FetchLike = () => Promise.reject(new Error("no network"));
  assert.equal((await runOnce({ config: config("laptop"), embedder: null, sync: { fetch: offline } })).ran, true);
  assert.match((await cli("laptop", ["sync"])).text, words("the account couldn't be reached. Nothing is lost; it goes on by itself."));
  await runOnce({ config: config("laptop"), embedder: null, sync: { fetch } });
  assert.equal((await runOnce({ config: config("mini"), embedder: null, sync: { fetch, only: true } })).reason, "sync-only");
  assert.equal(holds("mini", id), true);
  // Without `sync` there is no network at all.
  const quiet = await remember("laptop", "The spare key is under the blue pot.");
  await runOnce({ config: config("laptop"), embedder: null });
  await cli("mini", ["sync", "--now"]);
  assert.equal(holds("mini", quiet), false);
});

test("a token that ran out is renewed, and each is used once", async () => {
  const had = readSignIn(dirOf("laptop"))!;
  writeSignIn(dirOf("laptop"), { ...had, until: 0 });
  assert.equal((await cli("laptop", ["sync", "--now"])).code, 0);
  const now = readSignIn(dirOf("laptop"))!;
  assert.notEqual(now.access, had.access);
  // One the server no longer takes, though it looks good here.
  writeSignIn(dirOf("laptop"), { ...now, access: "nothing" });
  assert.equal((await cli("laptop", ["sync", "--now"])).code, 0);
  assert.ok(!JSON.stringify(readFileSync(signInPath(dirOf("laptop")), "utf8")).includes("nothing"), JSON.stringify(readFileSync(signInPath(dirOf("laptop")), "utf8")));
});

test("taken back on the account page: it says so, keeps everything, and goes on after signing in again", async () => {
  const { personId } = (await r.app.oauth.authenticateSync(readSignIn(dirOf("laptop"))!.access))!;
  for (const c of await r.app.oauth.connections.computers(personId)) await r.app.oauth.connections.disconnect(personId, c.id);
  const id = await remember("laptop", "The blue bowl cracked in the second firing.");
  const said = await cli("laptop", ["sync", "--now"]);
  assert.notEqual(said.code, 0);
  assert.ok(said.text.includes("isn't signed in any more. Run `counterparts sync --on` to sign in again."), said.text);
  assert.equal(holds("laptop", id), true);
  for (const name of ["laptop", "mini"]) assert.equal((await on(name)).code, 0);
  assert.equal(holds("mini", id), true);
});

test("no in the browser, and a server with no sync, change nothing", async () => {
  await cli("other", ["init"]);
  const no = await on("other", { press: "deny" });
  assert.ok(no.text.includes("Not turned on: you said no in the browser. Nothing was changed."), no.text);
  const none = await on("other", { fetch: async () => new Response("not found", { status: 404 }) });
  assert.ok(none.text.includes("that server has no sync"), none.text);
  assert.match((await cli("other", ["sync"])).text, words("Sync is off. This memory is only on this computer."));
  assert.equal(readSignIn(dirOf("other")), null);
});

test("off: signed out, the memory whole, and what was done meanwhile goes when it is on again", async () => {
  const before = readSignIn(dirOf("mini"))!;
  assert.match((await cli("mini", ["sync", "--off"])).text, words("Sync is off, and this computer is signed out. The memory here is whole."));
  assert.equal(readSignIn(dirOf("mini")), null);
  const again = await fetch(`${r.origin}/oauth/token`, { method: "POST", body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: before.refresh, client_id: before.client, resource: `${r.origin}/sync` }) });
  assert.equal(again.status, 400);
  // The account knows it has left, so it waits for it no longer before its log lets words go (`hosted/CONTRACT.md` 52).
  const left = await r.app.tenants.withTenant(r.app.accounts.liveStoreIds()[0]!, {}, async (_t, server) => server.counterpart.store.syncRead((t) => t.db.all<{ left_at: number | null }>("SELECT left_at FROM sync_computers WHERE left_at IS NOT NULL").length));
  assert.equal(left, 1);
  const id = await remember("mini", "The ladder went back to the neighbour.");
  await on("mini");
  await cli("laptop", ["sync", "--now"]);
  assert.equal(holds("laptop", id), true);
});

test("the worker as its own process, the way a hook starts it", async () => {
  const id = await remember("laptop", "The lamp in the hall wants a smaller bulb.");
  const worker = async (name: string, over: Record<string, string> = {}): Promise<void> => {
    const config = join(root, `${name}.json`);
    writeFileSync(config, JSON.stringify({ dataDir: dirOf(name), snapshots: { enabled: false } }));
    const p = spawn(process.execPath, [...(process.versions["bun"] === undefined ? ["--import", NODE_HOOKS] : []), join(import.meta.dirname, "../../src/adapters/claude-code/bin/runner.ts")], {
      env: { PATH: process.env["PATH"], HOME: join(root, "home"), COUNTERPARTS_CONFIG: config, COUNTERPARTS_DATA_DIR: dirOf(name), COUNTERPARTS_UPDATE_CHECK: "off", ...over },
      stdio: "ignore",
    });
    assert.equal(await new Promise((done) => p.once("exit", done)), 0);
  };
  await worker("laptop");
  await worker("mini", { COUNTERPARTS_SYNC_ONLY: "1" });
  assert.equal(holds("mini", id), true);
});
