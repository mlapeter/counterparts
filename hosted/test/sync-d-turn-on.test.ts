/**
 * TURNING SYNC ON ENDS WHOLE OR NOT AT ALL: killed at any request of it, a
 * computer is either as it was, or on with its account known and everything
 * owed. And a yes that comes late can't tie this memory to another account.
 * The real command, in a process of its own where it is killed; invented text.
 */
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { cpSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";

import { NODE_HOOKS } from "../../src/adapters/runtime.js";
import { SYNC_SERVER, accountOf } from "../../src/adapters/sync/account.js";
import { ROUND, turnOn } from "../../src/adapters/sync/round.js";
import { readSignIn, readUnanswered, signInOf, writeSignIn, writeUnanswered } from "../../src/adapters/sync/sign-in-file.js";
import { ANN, BOB, cli, dirOf, holds, laterThanItsLease, on, otherOf, peek, press, r, remember, root, start, stop, worker } from "./sync-d-rig.js";

before(() => start("sync-d-turn-on"));
after(stop);

const tied = (name: string): { on: boolean; account: string | null; owed: boolean; signedIn: boolean } =>
  peek(name, (s) => ({ ...s.syncRead((t) => ({ on: t.on(), account: accountOf(t)?.email ?? null, owed: t.get(ROUND.ROWS_OWED) !== undefined }))!, signedIn: readSignIn(s.dir) !== null }));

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
      assert.equal(peek(name, (s) => s.syncRead((t) => t.computer())), (JSON.parse(registered!) as { computer: string }).computer);
    }
    await otherOf(ANN, "anns-other");
    assert.equal(holds("anns-other", id), true);
    assert.ok(peek("anns-other", (s) => s.row(id)?.meta)?.includes(`github.com/someone/${name}`), "with its project");
    await cli(name, ["sync", "--off"]);
    const bobs = await on(name, { as: BOB });
    assert.match(bobs.text, /Sign in with the account this memory was first used with \(a…@example\.com\)/);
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
  assert.match(bobs.text, /Sign in with the account this memory was first used with \(a…@example\.com\)/);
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
  assert.match(bobs.text, /Sign in with the account this memory was first used with \(a…@example\.com\)/);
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
  assert.match(said.text, /Sign in with the account this memory was first used with \(a…@example\.com\)/);
  assert.deepEqual(asked, ["/oauth/revoke"]);
  assert.equal(readUnanswered(dirOf("coded")), null);
  await annStays("coded", id);
});

test("on, and stopped before the note of its question went: nothing is asked, and a no signs nobody out", async () => {
  // One that is on already: the server takes only so many sign-ins an hour from here.
  const dir = dirOf("coded");
  const left = { signIn: readSignIn(dir)!, account: peek("coded", (s) => s.syncRead(accountOf))!, code: "4821", until: Date.now() + 1_800_000 };
  for (const said of [["sync"], ["sync", "--no", "4821"], ["sync", "--yes", "4821"], ["sync", "--no", "1111"]]) {
    writeUnanswered(dir, left);
    const asked: string[] = [];
    const out = await cli("coded", said, { fetch: async (url) => (asked.push(url), new Response("{}")) });
    assert.match(out.text, /Sync is on/);
    assert.doesNotMatch(out.text, /If that is your account|has been sent yet/);
    assert.equal(out.code === 0, said[1] !== "--no", out.text);
    assert.deepEqual([asked, readUnanswered(dir), readSignIn(dir)?.client], [[], null, left.signIn.client]);
  }
  assert.equal((await cli("coded", ["sync", "--now"])).code, 0);
});

test("a copy of a memory that syncs, stopped between keeping its own sign-in and the step: it isn't said to be on", async () => {
  cpSync(dirOf("coded"), dirOf("coded-copy"), { recursive: true });
  const dir = dirOf("coded-copy");
  const own = { ...readSignIn(dirOf("coded"))!, client: "its-own" };
  writeSignIn(dir, own);
  writeUnanswered(dir, { signIn: own, account: { id: "acc_1", email: ANN }, code: "4821", until: Date.now() + 1_800_000 });
  assert.equal(peek("coded-copy", (s) => signInOf(s).is), "moved");
  for (const said of ["--yes", "--no"]) assert.doesNotMatch((await cli("coded-copy", ["sync", said, "4821"], { fetch: () => assert.fail("nothing may be sent") })).text, /Sync is on/);
});
