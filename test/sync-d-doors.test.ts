/**
 * Sync where a person meets it on one computer: a session's start, `status`,
 * doctor, a memory file brought in, and the words for each way it can stop.
 * The network is never reached. Invented text; hermetic.
 */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { syncFindings } from "../src/adapters/claude-code/doctor-sync.js";
import { openAdapter } from "../src/adapters/claude-code/index.js";
import { run } from "../src/adapters/cli/index.js";
import type { SpawnPlan } from "../src/adapters/spawn.js";
import { ROUND } from "../src/adapters/sync/round.js";
import { readSignIn, signInPath, writeSignIn } from "../src/adapters/sync/sign-in-file.js";
import { stopped, syncNotes, syncState } from "../src/adapters/sync/state.js";
import { Store } from "../src/core/store/index.js";
import { planBundle, writeBundle } from "../tools/plugin-bundle/build.js";
import { SYNC_TABLES } from "../src/core/sync/tables.js";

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
    store.syncStep((t) => t.turnOn());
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

test("the directory flavor: says it doesn't sync, and its built worker opens no connection though the store says sync is on", async () => {
  const dir = join(root, "store");
  let calls = 0;
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => ((calls += 1), new Response("no", { status: 404 })) });
  try {
    const origin = `http://127.0.0.1:${String(server.port)}`;
    await cli("init", "--dir", dir);
    const store = Store.open({ dir });
    store.syncStep((t) => t.turnOn());
    store.close();
    writeSignIn(dir, { ...SIGN_IN, origin, until: Date.now() + 86_400_000 });
    const out: string[] = [];
    const flavored = (...args: string[]): Promise<number> => run([...args, "--dir", dir], { io: { out: (l) => out.push(l), err: (l) => out.push(l) }, env: {}, home: join(root, "home"), sync: { transpiled: true } });
    for (const flag of ["--on", "--now"]) expect(await flavored("sync", flag)).not.toBe(0);
    expect(await flavored("sync")).toBe(0);
    expect(out.filter((l) => l.includes("sends nothing anywhere, so it doesn't sync"))).toHaveLength(3);

    const plan = planBundle(join(import.meta.dir, ".."), "directory");
    const built = join(root, "flavor");
    writeBundle(plan, built);
    const config = join(root, "claude-code.json");
    writeFileSync(config, JSON.stringify({ dataDir: dir, snapshots: { daily: false } }));
    const worker = async (script: string, over: Record<string, string>): Promise<number> =>
      Bun.spawn([process.execPath, "--no-install", script], { env: { PATH: process.env["PATH"] ?? "", HOME: join(root, "home"), COUNTERPARTS_CONFIG: config, COUNTERPARTS_DATA_DIR: dir, COUNTERPARTS_UPDATE_CHECK: "off", ...over }, stdout: "ignore", stderr: "ignore" }).exited;
    for (const over of [{}, { COUNTERPARTS_SYNC_ONLY: "1" }] as Record<string, string>[]) expect(await worker(join(built, "src/adapters/claude-code/bin/runner.js"), over)).toBe(0);
    expect(calls).toBe(0);
    // The same store under the npm install's worker does call: the test sees a call when there is one.
    await worker(join(import.meta.dir, "../src/adapters/claude-code/bin/runner.ts"), { COUNTERPARTS_SYNC_ONLY: "1" });
    expect(calls).toBeGreaterThan(0);
  } finally {
    await server.stop(true);
  }
}, 60_000);

test("status and doctor: silent until it is used, then plain, and a stop says what to do", async () => {
  const dir = join(root, "store");
  await cli("init", "--dir", dir);
  expect(await cli("status", "--dir", dir)).not.toContain("Sync is");
  const store = Store.open({ dir });
  try {
    expect(syncFindings(store)).toEqual([]);
    store.syncStep((t) => t.turnOn());
    writeSignIn(dir, SIGN_IN);
    expect(syncFindings(store)).toMatchObject([{ severity: "green" }]);
    store.syncStep((t) => t.set(ROUND.TROUBLE, JSON.stringify({ code: "offline", at: store.now(), since: store.now() })));
    expect(syncFindings(store)).toMatchObject([{ severity: "green" }]);
    store.syncStep((t) => t.set(ROUND.TROUBLE, JSON.stringify({ code: "token", at: store.now(), since: store.now() })));
    expect(syncFindings(store)).toMatchObject([{ severity: "amber", fix: "Run `counterparts sync --on` to sign in again" }]);
    expect(syncNotes(syncState(store), store).join(" ")).toContain("isn't signed in any more");
  } finally {
    store.close();
  }
  const said = await cli("status", "--dir", dir);
  expect(said).toContain("Sync is on with example.com");
  expect(said).not.toContain("not-a-real");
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
