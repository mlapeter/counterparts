/**
 * Sync where a person meets it on one computer: a session's start, `status`,
 * doctor, a memory file brought in, and the words for each way it can stop.
 * The network is never reached. Invented text; hermetic.
 */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { syncFindings } from "../src/adapters/claude-code/doctor-sync.js";
import { openAdapter } from "../src/adapters/claude-code/index.js";
import { run } from "../src/adapters/cli/index.js";
import type { SpawnPlan } from "../src/adapters/spawn.js";
import { noteHere } from "../src/adapters/sync/here.js";
import { SyncStopped } from "../src/adapters/sync/http-log.js";
import { ROUND, syncRound } from "../src/adapters/sync/round.js";
import type { AccountLog } from "../src/core/sync/log.js";
import { readSignIn, signInPath, writeSignIn } from "../src/adapters/sync/sign-in-file.js";
import { stopped, syncNotes, syncState } from "../src/adapters/sync/state.js";
import { endWayBack, noteWayBack, wayBacks } from "../src/adapters/sync/way-back.js";
import { snapshot, snapshotName } from "../src/adapters/cli/snapshot.js";
import { runOnce } from "../src/adapters/claude-code/bin/runner.js";
import { Store } from "../src/core/store/index.js";
import { planBundle, writeBundle } from "../tools/plugin-bundle/build.js";
import { STATE, SYNC_TABLES } from "../src/core/sync/tables.js";

let root: string;
beforeEach(() => void (root = mkdtempSync(join(tmpdir(), "counterparts-sync-d-doors-"))));
afterEach(() => rmSync(root, { recursive: true, force: true }));

const SIGN_IN = { origin: "https://example.com", client: "c", access: "not-a-real-access", refresh: "not-a-real-refresh", until: 1 };
async function cli(...args: string[]): Promise<string> {
  const out: string[] = [];
  await run(args, { io: { out: (l) => out.push(l), err: (l) => out.push(l) }, env: {}, home: join(root, "home") });
  return out.join("\n");
}

test("a session's start: nothing while sync is off; on, it notes the folder and starts a worker that only syncs", () => {
  const dir = join(root, "store");
  const project = join(root, "project");
  mkdirSync(project);
  execFileSync("git", ["init", "-q", project]);
  execFileSync("git", ["-C", project, "remote", "add", "origin", "https://github.com/someone/pots.git"]);
  const started: SpawnPlan[] = [];
  const a = openAdapter({ dataDir: dir }, { command: "/bin/true", args: ["runner"], spawner: (p: SpawnPlan) => (started.push(p), { pid: 4242 }) });
  const store = a.counterpart.store;
  try {
    a.noteSession("start", { sessionId: "one", scope: project });
    expect(started).toEqual([]);
    store.syncStep((t) => (t.turnOn(), noteHere(t, dir)));
    writeSignIn(dir, SIGN_IN);
    a.noteSession("start", { sessionId: "two", scope: project });
    expect(started.map((p) => p.env["COUNTERPARTS_SYNC_ONLY"])).toEqual(["1"]);
    expect(store.syncRead((t) => t.addressOf(project))).toBe("github.com/someone/pots");
    // The week's clearing of old sessions leaves the sign-in alone.
    expect(readSignIn(dir)).toEqual(SIGN_IN);
    // One that only watches starts nothing and notes nothing.
    a.counterpart.close();
    const watching = openAdapter({ dataDir: dir, observer: true }, { command: "/bin/true", args: ["runner"], spawner: (p: SpawnPlan) => (started.push(p), { pid: 4242 }) });
    watching.noteSession("start", { sessionId: "three", scope: root });
    expect(started).toHaveLength(1);
    expect(watching.counterpart.store.syncRead((t) => t.addressOf(root))).toBeUndefined();
    watching.counterpart.close();
  } finally {
    a.counterpart.close();
  }
});

test("the copy from before sync stays until the day the person is told, however many backups come after, and goes that day", async () => {
  const dir = join(root, "store");
  const day = 86_400_000;
  const at = Date.now();
  await cli("init", "--dir", dir);
  const snaps = join(root, "snapshots");
  const where = join(snaps, snapshotName(at));
  const store = Store.open({ dir });
  expect(snapshot(store, where).ok).toBe(true);
  const { until } = noteWayBack(store, { at, where });
  const names = [1, 2, 3].map((n) => snapshotName(at + n * day));
  for (const n of names) expect(snapshot(store, join(snaps, n)).ok).toBe(true);
  store.close();
  expect(await cli("sync", "--dir", dir)).toContain(`You can go back to how this memory was before sync: a copy is in ${where}, until `);
  // Backups by count would have taken it: it is older than the newest two.
  const config = { dataDir: dir, snapshots: { dir: snaps, keep: 2 } } as never;
  const worker = (n: number) => runOnce({ config, embedder: null, now: () => at + n * day, date: new Date(at + n * day).toISOString().slice(0, 10) });
  await worker(4);
  expect([existsSync(where), existsSync(join(snaps, names[0]!)), existsSync(join(snaps, names[2]!))]).toEqual([true, false, true]);
  const started: SpawnPlan[] = [];
  const start = (n: number): void => {
    const a = openAdapter({ dataDir: dir }, { command: "/bin/true", args: ["runner"], now: () => at + n * day, spawner: (p: SpawnPlan) => (started.push(p), { pid: 4242 }) });
    a.noteSession("start", { sessionId: `s${String(n)}`, scope: root });
    a.counterpart.close();
  };
  start(13);
  expect(started).toHaveLength(0);
  await worker(13);
  expect(existsSync(where)).toBe(true);
  // Its day: with sync off, a session's start alone sends the worker.
  expect(until > new Date(at + 12 * day).toISOString().slice(0, 10)).toBe(true);
  start(14);
  expect(started).toHaveLength(1);
  await worker(14);
  expect(existsSync(where)).toBe(false);
  expect(await cli("sync", "--dir", dir)).not.toContain("before sync");
});

test("only a backup is ever removed on that day: not another folder, not one inside the store", async () => {
  const dir = join(root, "store");
  await cli("init", "--dir", dir);
  const at = Date.now() - 30 * 86_400_000;
  const store = Store.open({ dir });
  for (const where of [join(root, "photos"), join(dir, snapshotName(at))]) {
    mkdirSync(where);
    noteWayBack(store, { at, where });
    expect(endWayBack(store)).toBe("failed");
    expect(existsSync(where)).toBe(true);
    rmSync(where, { recursive: true });
  }
  // Gone by hand: forgotten, and nothing more.
  noteWayBack(store, { at, where: join(root, "snapshots", snapshotName(at)) });
  expect(endWayBack(store)).toBe("removed");
  expect(wayBacks(store)).toEqual([]);
  store.close();
});

test("an install that doesn't sync says so, and turns nothing on", async () => {
  const dir = join(root, "store");
  await cli("init", "--dir", dir);
  const out: string[] = [];
  const there = (...args: string[]): Promise<number> => run([...args, "--dir", dir], { io: { out: (l) => out.push(l), err: (l) => out.push(l) }, env: {}, home: join(root, "home"), sync: { syncs: false } });
  for (const flag of ["--on", "--now"]) expect(await there("sync", flag)).not.toBe(0);
  expect(await there("sync")).toBe(0);
  expect(out.filter((l) => l.includes("This install doesn't sync."))).toHaveLength(3);
});

test("the directory flavor's built worker opens no connection with sync off, and with it on calls the sync server alone", async () => {
  const dir = join(root, "store");
  const paths: string[] = [];
  const account = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => (paths.push(new URL(req.url).pathname), new Response("no", { status: 404 })) });
  const origin = `http://127.0.0.1:${String(account.port)}`;
  // Every other address goes through this, a proxy that only counts.
  let elsewhere = 0;
  const proxy = createServer((socket) => {
    elsewhere += 1;
    socket.on("error", () => undefined);
    socket.destroy();
  });
  await new Promise<void>((done) => proxy.listen(0, "127.0.0.1", done));
  const through = `http://127.0.0.1:${String((proxy.address() as AddressInfo).port)}`;
  try {
    await cli("init", "--dir", dir);
    const built = join(root, "flavor");
    writeBundle(planBundle(join(import.meta.dir, ".."), "directory"), built);
    const config = join(root, "claude-code.json");
    writeFileSync(config, JSON.stringify({ dataDir: dir, snapshots: { daily: false } }));
    const start = (args: string[], over: Record<string, string> = {}): Promise<number> =>
      Bun.spawn([process.execPath, "--no-install", ...args], {
        env: { PATH: process.env["PATH"] ?? "", HOME: join(root, "home"), COUNTERPARTS_CONFIG: config, COUNTERPARTS_DATA_DIR: dir, HTTPS_PROXY: through, HTTP_PROXY: through, NO_PROXY: "127.0.0.1", ...over },
        stdout: "ignore",
        stderr: "ignore",
      }).exited;
    const worker = (over: Record<string, string>): Promise<number> => start([join(built, "src/adapters/claude-code/bin/runner.js")], over);
    const both: Record<string, string>[] = [{}, { COUNTERPARTS_SYNC_ONLY: "1" }];
    // Off, with a sign-in left lying there.
    writeSignIn(dir, { ...SIGN_IN, origin, until: Date.now() + 86_400_000 });
    for (const over of both) expect(await worker(over)).toBe(0);
    expect(paths).toEqual([]);
    const store = Store.open({ dir });
    store.syncStep((t) => {
      t.turnOn();
      noteHere(t, dir);
      t.set(ROUND.ACCOUNT, JSON.stringify({ id: "acc_someone", email: "someone@example.com" }));
    });
    store.close();
    for (const over of both) expect(await worker(over)).toBe(0);
    expect(paths.length).toBeGreaterThan(0);
    expect(paths.filter((p) => !p.startsWith("/sync/"))).toEqual([]);
    expect(elsewhere).toBe(0);
    // And the count would have caught one.
    await start(["-e", 'await fetch("https://elsewhere.invalid/").catch(() => 0)']);
    expect(elsewhere).toBeGreaterThan(0);
  } finally {
    await account.stop(true);
    proxy.close();
  }
}, 60_000);

test("status and doctor: silent until it is used, then plain, and a stop says what to do", async () => {
  const dir = join(root, "store");
  await cli("init", "--dir", dir);
  expect(await cli("status", "--dir", dir)).not.toContain("Sync is");
  const store = Store.open({ dir });
  try {
    expect(syncFindings(store)).toEqual([]);
    store.syncStep((t) => (t.turnOn(), noteHere(t, dir)));
    writeSignIn(dir, SIGN_IN);
    expect(syncFindings(store)).toMatchObject([{ severity: "green" }]);
    store.syncStep((t) => t.set(ROUND.TROUBLE, JSON.stringify({ code: "offline", at: store.now(), since: store.now() })));
    expect(syncFindings(store)).toMatchObject([{ severity: "green" }]);
    store.syncStep((t) => t.set(ROUND.TROUBLE, JSON.stringify({ code: "token", at: store.now(), since: store.now() })));
    expect(syncFindings(store)).toMatchObject([{ severity: "amber", fix: "Run `counterparts sync --on` to sign in again. If you set your account to be deleted, that's why" }]);
    expect(syncNotes(syncState(store), store).join(" ")).toContain("isn't signed in any more");
  } finally {
    store.close();
  }
  const said = await cli("status", "--dir", dir);
  expect(said).toContain("Sync is on with example.com");
  expect(said).not.toContain("not-a-real");
});

test("each install is told the command it has", async () => {
  const dir = join(root, "elsewhere");
  await cli("init", "--dir", dir);
  const store = Store.open({ dir });
  store.syncStep((t) => t.turnOn());
  expect(syncNotes(syncState(store), store, true, "npm").join(" ")).toContain("Run `counterparts sync --on` to sign in again");
  expect(syncNotes(syncState(store), store, true, "plugin").join(" ")).toContain("Run `/counterparts:sync on` to sign in again");
  expect(syncFindings(store, "plugin")).toMatchObject([{ fix: "Run `/counterparts:sync on` to sign in again" }]);
  expect(JSON.stringify(syncFindings(store, "plugin"))).not.toContain("counterparts sync");
  store.close();
  // The plugin's console, with no terminal and no --dir: the memory the hooks use, by the configuration.
  const home = join(root, "home");
  mkdirSync(join(home, ".counterparts"), { recursive: true });
  writeFileSync(join(home, ".counterparts", "claude-code.json"), JSON.stringify({ dataDir: dir }));
  const out: string[] = [];
  const code = await run(["sync"], { io: { out: (l) => out.push(l), err: (l) => out.push(l) }, env: { CLAUDE_PLUGIN_ROOT: join(import.meta.dir, "..") }, home });
  expect(code).toBe(0);
  expect(out.join("\n")).toContain("Sync is on");
  expect(out.join("\n")).toContain("`/counterparts:sync on`");
});

test("an error on this computer is said to be its own; the third round in a row, that sync stands still and since when; the server's own fault is told apart", async () => {
  const dir = join(root, "broken");
  await cli("init", "--dir", dir);
  const store = Store.open({ dir });
  try {
    store.syncStep((t) => (t.turnOn(), noteHere(t, dir)));
    writeSignIn(dir, SIGN_IN);
    const log = (identity: () => Promise<never>): AccountLog => ({ ...({} as AccountLog), identity });
    const words = "the plum jam is under the stairs";
    const here = async (kind = "TypeError"): Promise<string> => {
      expect((await syncRound(store, () => log(() => Promise.reject(Object.assign(new Error(`${words}\n    at src/${words}.ts:1:1`), { name: kind }))))).stopped).toBe("here");
      return syncNotes(syncState(store), store, true, "npm").join(" ");
    };
    for (let i = 0; i < 2; i += 1) {
      const said = await here();
      expect(said).toContain("something went wrong on this computer's side. Nothing is lost; it goes on by itself.");
      expect(said).not.toContain("the account");
      expect(syncFindings(store, "npm")).toMatchObject([{ severity: "green" }]);
    }
    const said = await here();
    expect(said).toMatch(/Sync has stood still since today at .*: something went wrong on this computer's side, the same each time \(3 times now\)\..* Run `counterparts doctor`, and send its Sync line/);
    const found = syncFindings(store, "npm");
    expect(found).toMatchObject([{ severity: "amber", data: { stopped: "here", error: "TypeError", times: 3 } }]);
    expect(found[0]!.detail).toContain("The error: TypeError");
    expect(JSON.stringify(found) + String(store.syncRead((t) => t.get(ROUND.TROUBLE)))).not.toContain("plum");
    expect(syncNotes(syncState(store), store, true, "plugin").join(" ")).toContain("Run `/counterparts:doctor`");
    // One of our own code's says where.
    await syncRound(store, () => log(() => Promise.resolve(null as never)));
    expect(syncFindings(store, "npm")[0]!.detail).toMatch(/The error: TypeError at adapters\/sync\/round\.ts:\d+\./);
    // Another error is another count.
    expect(await here("RangeError")).not.toContain("stood still");

    for (let i = 0; i < 4; i += 1) expect((await syncRound(store, () => log(() => Promise.reject(new SyncStopped("failed"))))).stopped).toBe("failed");
    const theirs = syncNotes(syncState(store), store, true, "npm").join(" ");
    expect(theirs).toContain("the account couldn't take it just now. Nothing is lost; it goes on by itself.");
    expect(theirs).not.toContain("stood still");
  } finally {
    store.close();
  }
});

test("the online memory, which keeps the log and signs in nowhere, is not told to sign in", async () => {
  const dir = join(root, "online");
  await cli("init", "--dir", dir);
  const store = Store.open({ dir });
  store.syncStep((t) => (t.turnOn(), t.set(STATE.LOG_IDENTITY, "log_online")));
  expect(syncFindings(store)).toMatchObject([{ severity: "green", fix: "" }]);
  expect(JSON.stringify(syncFindings(store))).not.toContain("signed in");
  store.close();
});

test("every way to stop has words, one it doesn't know included", () => {
  for (const code of ["offline", "signed-out", "token", "full", "locked", "no-sync", "version", "account-id", "rate-limited", "restoring", "unreadable", "toString"]) {
    expect(stopped(code).words.length).toBeGreaterThan(10);
  }
});

test("a memory file from a computer that syncs comes in with sync off and nothing that says it is that computer", async () => {
  const from = join(root, "from");
  await cli("init", "--dir", from);
  const store = Store.open({ dir: from });
  const was = store.syncStep((t) => (t.turnOn(), t.computer()));
  store.close();
  writeSignIn(from, SIGN_IN);
  const copy = join(root, "copy");
  await cli("backup", "--dir", from, "--out", copy);
  const file = execFileSync("find", [copy, "-name", "counterparts.sqlite"], { encoding: "utf8" }).trim();
  const to = join(root, "to");
  const said = await cli("import", file, "--dir", to, "--yes", "--nothing-is-open");
  expect(said).toContain("Here sync is off");
  const here = Store.open({ dir: to });
  try {
    for (const table of SYNC_TABLES) expect(here.syncRead((t) => t.db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`)?.n)).toBe(0);
    expect(here.syncStep((t) => (t.turnOn(), t.computer()))).not.toBe(was);
  } finally {
    here.close();
  }
  // The sign-in goes into no copy.
  expect(existsSync(signInPath(to))).toBe(false);
  expect(execFileSync("find", [copy, "-name", "sign-in.json"], { encoding: "utf8" })).toBe("");
}, 20_000);
