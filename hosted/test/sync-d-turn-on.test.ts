/**
 * TURNING SYNC ON ENDS WHOLE OR NOT AT ALL: killed at any request of it, a
 * computer is either as it was, or on with its account known and everything
 * owed. And a yes that comes late can't tie this memory to another account.
 * The real command, in a process of its own where it is killed; invented text.
 */
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

import { runOnce } from "../../src/adapters/claude-code/bin/runner.js";
import { run } from "../../src/adapters/cli/index.js";
import { openServer } from "../../src/adapters/mcp/index.js";
import { NODE_HOOKS } from "../../src/adapters/runtime.js";
import { SYNC_SERVER, accountOf } from "../../src/adapters/sync/account.js";
import type { FetchLike } from "../../src/adapters/sync/http-log.js";
import { ROUND, turnOn } from "../../src/adapters/sync/round.js";
import { readSignIn, readUnanswered, writeUnanswered } from "../../src/adapters/sync/sign-in-file.js";
import { Store } from "../../src/core/store/index.js";
import { Browser, csrfOf, followAllow, rig, signInByLink } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

const ANN = "ann@example.com";
const BOB = "bob@example.com";
let root: string;
let r: Rig;
before(async () => {
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-d-turn-on-"));
  r = await rig(join(root, "hosted"), { sync: true });
  writeFileSync(join(root, "claude-code.json"), "{}");
});
after(async () => {
  await r.close();
  rmSync(root, { recursive: true, force: true });
});

const browsers = new Map<string, Browser>();
/** What a person does in the browser page the command opened. */
async function press(url: string, email: string): Promise<void> {
  const who = browsers.get(email) ?? new Browser(r.origin);
  browsers.set(email, who);
  let res = await who.go(url);
  for (let i = 0; i < 12; i += 1) {
    if (res.status === 200) {
      res = await followAllow(who, await who.form(new URL(res.url).pathname, { csrf: csrfOf(await res.text()), decision: "allow" }));
      continue;
    }
    const at = new URL(res.headers.get("location") ?? "", r.origin);
    if (at.origin !== r.origin) return void (await fetch(at));
    res = at.pathname === "/login" ? await signInByLink(r, who, email, "", at.searchParams.get("next")!) : await who.go(at.toString());
  }
  throw new Error(`the browser stopped at ${res.url}`);
}

const dirOf = (name: string): string => join(root, name);
interface How { readonly as?: string; readonly fetch?: FetchLike; readonly mine?: () => Promise<string> }
async function cli(name: string, args: string[], how: How = {}): Promise<{ code: number; text: string }> {
  const out: string[] = [];
  let pressed: Promise<void> = Promise.resolve();
  const code = await run([...args, "--dir", dirOf(name)], {
    io: { out: (l) => out.push(l), err: (l) => out.push(l), prompt: async (q: string) => (q.startsWith("Is that your account?") ? await (how.mine?.() ?? "yes") : new URL(r.origin).host) },
    env: {},
    home: join(root, "home"),
    sync: { ...(how.fetch === undefined ? {} : { fetch: how.fetch }), open: (url) => void (pressed = press(url, how.as ?? ANN)) },
  });
  await pressed;
  return { code, text: out.join("\n") };
}
const on = (name: string, how: How = {}): ReturnType<typeof cli> => cli(name, ["sync", "--on", "--server", r.origin], how);

async function remember(name: string, scope = dirOf(name)): Promise<string> {
  const server = openServer({ dir: dirOf(name), session: `sess_${name}`, scope, timeZone: "UTC" });
  try {
    return String((await server.call("remember", { text: `The kiln of ${name} was bought at an auction in spring.` })).structuredContent["id"]);
  } finally {
    server.counterpart.close();
  }
}
function peek<T>(name: string, f: (s: Store) => T): T {
  const store = Store.open({ dir: dirOf(name) });
  try {
    return f(store);
  } finally {
    store.close();
  }
}
const holds = (name: string, id: string): boolean => peek(name, (s) => s.row(id) !== undefined);
const tied = (name: string): { on: boolean; account: string | null; owed: boolean; signedIn: boolean } =>
  peek(name, (s) => ({ ...s.syncRead((t) => ({ on: t.on(), account: accountOf(t)?.email ?? null, owed: t.get(ROUND.ROWS_OWED) !== undefined }))!, signedIn: readSignIn(s.dir) !== null }));
const worker = (name: string, now = (): number => Date.now()): ReturnType<typeof runOnce> =>
  runOnce({ config: { dataDir: dirOf(name), snapshots: { daily: false } }, embedder: null, now, sync: { fetch: (url, init) => fetch(url, init), only: true } });
/** What a killed round held until its time ran out. */
const laterThanItsLease = (name: string): void => peek(name, (s) => s.syncStep((t) => t.set(ROUND.LEASE, null)));
/** Another computer of theirs, with everything their account has. */
async function otherOf(email: string, name: string): Promise<void> {
  if (!peekable(name)) await cli(name, ["init"]);
  const said = await on(name, { as: email });
  assert.equal(said.code, 0, said.text);
}
const made = new Set<string>();
const peekable = (name: string): boolean => made.has(name) || !made.add(name);

/** `sync --on` in a process that kills itself before or after the first request to `path`. */
async function killedAt(name: string, path: string, when: string): Promise<void> {
  const src = (p: string): string => JSON.stringify(join(import.meta.dirname, "../../src", p));
  const script = `
    const { run } = await import(${src("adapters/cli/index.ts")});
    const at = (url, when) => { if (when === ${JSON.stringify(when)} && new URL(url).pathname === ${JSON.stringify(path)}) process.kill(process.pid, "SIGKILL"); };
    await run(["sync", "--on", "--server", ${JSON.stringify(r.origin)}, "--dir", ${JSON.stringify(dirOf(name))}], {
      io: { out: () => {}, err: () => {}, prompt: async (q) => (q.startsWith("Is that") ? "yes" : ${JSON.stringify(new URL(r.origin).host)}) },
      env: {}, home: ${JSON.stringify(join(root, "home"))},
      sync: { open: (url) => console.log("OPEN " + url), fetch: async (url, init) => { at(url, "before"); const res = await fetch(url, init); at(url, "after"); return res; } },
    });`;
  const p = spawn(process.execPath, [...(process.versions["bun"] === undefined ? ["--import", NODE_HOOKS, "--input-type=module"] : []), "-e", script], {
    env: { PATH: process.env["PATH"], HOME: join(root, "home"), COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  let out = "";
  p.stdout.on("data", (d: Buffer) => {
    const had = out.includes("\n");
    out += String(d);
    if (!had && out.includes("\n")) press(/OPEN (\S+)/.exec(out)![1]!, ANN).catch(() => undefined);
  });
  const signal = await new Promise((done) => p.once("exit", (_code, s) => done(s)));
  assert.equal(signal, "SIGKILL");
}

const OFF = { on: false, account: null, owed: false, signedIn: false };
for (const [path, when, whole] of [["/sync/register", "before", false], ["/sync/register", "after", false], ["/sync/read", "before", true], ["/sync/append", "after", true]] as const)
  test(`killed ${when} ${path}: ${whole ? "on, with its account known, and the worker sends all of it" : "off as it was, and on the next time"}; another account is refused after it is on`, async () => {
    const name = `${path.slice(6)}-${when}`;
    await cli(name, ["init"]);
    const repo = join(dirOf(`${name}-work`), "proj");
    mkdirSync(repo, { recursive: true });
    execFileSync("git", ["init", "-q"], { cwd: repo });
    execFileSync("git", ["remote", "add", "origin", `https://github.com/someone/${name}.git`], { cwd: repo });
    const id = await remember(name, repo);
    await killedAt(name, path, when);
    const was = tied(name);
    if (whole) assert.deepEqual([was.on, was.account, was.signedIn], [true, ANN, true]);
    else assert.deepEqual(was, OFF);
    laterThanItsLease(name);
    await worker(name);
    if (!whole) {
      assert.deepEqual(tied(name), OFF);
      // What it left is ended once its time is over, and the next try goes by the same id.
      const left = readUnanswered(dirOf(name))!;
      assert.equal(left.account.email, ANN);
      const registered = peek(name, (s) => s.syncRead((t) => t.get(ROUND.COMPUTER_NEXT)));
      await worker(name, () => Date.now() + 31 * 60_000);
      assert.equal(readUnanswered(dirOf(name)), null);
      assert.equal(await r.app.oauth.authenticateSync(left.signIn.access), null);
      const again = await on(name);
      assert.equal(again.code, 0, again.text);
      assert.equal(peek(name, (s) => s.syncRead((t) => t.computer())), registered);
    }
    await otherOf(ANN, "anns-other");
    assert.equal(holds("anns-other", id), true);
    assert.ok(peek("anns-other", (s) => s.row(id)?.meta)?.includes(`github.com/someone/${name}`), "with its project");
    await cli(name, ["sync", "--off"]);
    const bobs = await on(name, { as: BOB });
    assert.match(bobs.text, /synced with another account before \(ann@example\.com\)/);
    await otherOf(BOB, "bobs-other");
    assert.equal(holds("bobs-other", id), false);
  });

test("a throw in the step that turns it on leaves nothing of it", async () => {
  await cli("thrown", ["init"]);
  peek("thrown", (s) => {
    const was = JSON.stringify(s.syncRead((t) => t.db.all("SELECT * FROM sync_state ORDER BY key")));
    const no = (): never => {
      throw new Error("no room");
    };
    assert.throws(() => turnOn(s, "log_x", { first: (t) => t.set(ROUND.ACCOUNT, "{}"), last: no }), /no room/);
    assert.equal(JSON.stringify(s.syncRead((t) => t.db.all("SELECT * FROM sync_state ORDER BY key"))), was);
  });
});

/** The first stays tied and goes on, and nothing of it is in the other's account. */
async function annStays(name: string, id: string): Promise<void> {
  assert.equal(tied(name).account, ANN);
  const now = await cli(name, ["sync", "--now"]);
  assert.equal(now.code, 0, now.text);
  await otherOf(BOB, "bobs-other");
  assert.equal(holds("bobs-other", id), false);
}

test("a yes typed in one terminal after another one joined somebody else's account is refused, and the first goes on", async () => {
  await cli("late", ["init"]);
  const id = await remember("late");
  const bobs = await on("late", { as: BOB, mine: async () => {
    assert.equal((await on("late")).code, 0);
    return "yes";
  } });
  assert.notEqual(bobs.code, 0);
  assert.match(bobs.text, /synced with another account before \(ann@example\.com\)/);
  await annStays("late", id);
});

test("the same when it was joined after the yes, just before the step that would tie it", async () => {
  await cli("later", ["init"]);
  const id = await remember("later");
  let once = false;
  const bobs = await on("later", { as: BOB, fetch: async (url, init) => {
    const res = await fetch(url, init);
    if (url.endsWith("/sync/register") && !once) {
      once = true;
      assert.equal((await on("later")).code, 0);
    }
    return res;
  } });
  assert.equal(once, true);
  assert.match(bobs.text, /synced with another account before \(ann@example\.com\)/);
  await annStays("later", id);
});

test("the same for a yes by its code, for a sign-in that waited while another was joined", async () => {
  await cli("coded", ["init"]);
  const id = await remember("coded");
  assert.equal((await on("coded")).code, 0);
  const u = { signIn: { origin: SYNC_SERVER, client: "c", access: "a", refresh: "b", until: Date.now() + 60_000 }, account: { id: `acc_${"b".repeat(32)}`, email: BOB }, code: "4821", until: Date.now() + 60_000 };
  writeUnanswered(dirOf("coded"), u);
  const asked: string[] = [];
  const said = await cli("coded", ["sync", "--yes", "4821"], { fetch: async (url) => (asked.push(new URL(url).pathname), new Response("{}")) });
  assert.match(said.text, /synced with another account before \(ann@example\.com\)/);
  assert.deepEqual(asked, ["/oauth/revoke"]);
  assert.equal(readUnanswered(dirOf("coded")), null);
  await annStays("coded", id);
});
