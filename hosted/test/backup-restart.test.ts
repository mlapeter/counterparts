/**
 * A RESTART OF LITESTREAM NEVER LEAVES A BACKUP QUIETLY BEHIND. It reads on from a place in each database's write-ahead
 * file; when that file began again while it was away, 0.5.17 can read on at the new beginning and miss what was written in
 * between (`backup.ts#readsOnRight`). The server looks before each start, and makes Litestream take a full copy instead.
 *
 * Without the program: a child that only records what it would have met, and Litestream's own position forged as 0.5.17
 * writes it. With it (`LITESTREAM_REAL`, fixtures/litestream-real.ts; skipped otherwise, as on CI): a restore is compared.
 */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { EventEmitter } from "node:events";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { walPagesOf } from "../../src/adapters/claude-code/bin/runner.js";
import { STORE_WAL_PAGES_ENV, planSpawn } from "../../src/adapters/spawn.js";
import type { SpawnPlan } from "../../src/adapters/spawn.js";
import { openDb } from "../../src/core/store/db.js";
import { DATABASE_FILE } from "../../src/core/store/paths.js";
import type { App } from "../src/app.js";
import { LitestreamSidecar, databaseDigest } from "../src/backup.js";
import { memoryObjectStore } from "../src/egress.js";
import { EnvKeyWrapper } from "../src/keys.js";
import { LITESTREAM_META, Tenants, tenantDir, workerEnv } from "../src/tenants.js";
import { STREAMED_WAL_PAGES } from "../src/wal.js";
import { LITESTREAM_REAL, realLitestream } from "./fixtures/litestream-real.js";
import { RECOVERY, tempRoot } from "./helpers.js";
import { Browser, rig, signInByLink } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("restart");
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

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
async function until(what: string, ok: () => boolean, ms = 20_000): Promise<void> {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error(`waited for ${what}`);
    await sleep(25);
  }
}

/** A write-ahead file's size and its two salts (SQLite's file format: 8 bytes at 16), or null without one. */
function wal(db: string): { size: number; salts: string } | null {
  if (!existsSync(`${db}-wal`)) return null;
  const size = statSync(`${db}-wal`).size;
  const head = Buffer.alloc(32);
  const fd = openSync(`${db}-wal`, "r");
  readSync(fd, head, 0, 32, 0);
  closeSync(fd);
  return { size, salts: head.subarray(16, 24).toString("hex") };
}

async function serve(sidecar: LitestreamSidecar, onEvent?: (name: string) => void): Promise<Rig> {
  const r = await rig(tmp.root, {
    finishEveryMs: 3_600_000,
    ...(onEvent === undefined ? {} : { onEvent: (name) => onEvent(name) }),
    backup: { wrapper: new EnvKeyWrapper(new Map([["v1", randomBytes(32)]]), "v1"), sealer: RECOVERY.sealer, objects: memoryObjectStore(), bucket: "bkt", endpoint: "https://local.invalid", sidecar, leftOutRetryMs: 100 },
  });
  closers.push(r.close);
  await r.app.start();
  return r;
}

async function person(r: Rig): Promise<{ storeId: string; file: string; say: (text: string) => Promise<void> }> {
  const email = "restart@example.com";
  await signInByLink(r, new Browser(r.origin), email, r.app.accounts.createInvite().code, "/account");
  const storeId = r.app.accounts.person(r.app.accounts.personByIdentity("email", email)!)!.storeId!;
  let n = 0;
  const call = (name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> =>
    r.app.tenants.withTenant(storeId, {}, (t, server) =>
      t.serial(async () => ((await server.handle({ jsonrpc: "2.0", id: ++n, method: "tools/call", params: { name, arguments: args } })) as unknown as { result: { structuredContent: Record<string, unknown> } }).result.structuredContent),
    );
  const session = String((await call("wake", {}))["session"]);
  const say = async (text: string): Promise<void> => {
    const saved = await call("remember", { session, text });
    if (typeof saved["id"] !== "string") throw new Error(`not saved: ${JSON.stringify(saved)}`);
  };
  return { storeId, file: storeFile(r.app, storeId), say };
}
const storeFile = (app: App, id: string): string => join(tenantDir(app.tenants.root, id), "store", DATABASE_FILE);
const note = (i: number): string => `Walk ${String(i)} by the canal: ${randomBytes(900).toString("base64")}`;

/** A Litestream that reads nothing: it runs until it is stopped. */
class StandIn extends EventEmitter {
  readonly pid = 1;
  exitCode: number | null = null;
  signalCode: string | null = null;
  kill(): boolean {
    if (this.exitCode === null) {
      this.exitCode = 0;
      setImmediate(() => this.emit("exit", 0));
    }
    return true;
  }
}

/** Litestream's own record that it has read a database's write-ahead file to its end (an LTX header, as 0.5.17 writes it). */
function readToEnd(db: string, meta: string, txid = 1): void {
  const now = wal(db)!;
  const h = Buffer.alloc(100);
  h.write("LTX1", 0, "latin1");
  h.writeBigInt64BE(32n, 48);
  h.writeBigInt64BE(BigInt(now.size - 32), 56);
  Buffer.from(now.salts, "hex").copy(h, 64);
  const name = txid.toString(16).padStart(16, "0");
  mkdirSync(join(meta, "ltx", "0"), { recursive: true });
  writeFileSync(join(meta, "ltx", "0", `${name}-${name}.ltx`), h);
}

interface Started {
  sidecar: LitestreamSidecar;
  /** At each start, the configuration it was given, and a look of the test's own at that moment. */
  starts: { config: string; saw: number | null }[];
  look: () => number | null;
  child: () => StandIn;
}
function standIn(): Started {
  const configPath = join(tmp.root, "data", "litestream.yml");
  let child!: StandIn;
  const s: Started = {
    starts: [],
    look: () => null,
    child: () => child,
    sidecar: new LitestreamSidecar({
      binary: "litestream",
      configPath,
      env: {},
      spawnFn: () => {
        s.starts.push({ config: readFileSync(configPath, "utf8"), saw: s.look() });
        child = new StandIn();
        return child as unknown as ChildProcess;
      },
    }),
  };
  return s;
}

/** Writes until the file begins again: folded whole by another connection, as SQLite itself does past its page count, and written once more. */
async function beginAgain(file: string, say: (text: string) => Promise<void>): Promise<void> {
  const before = wal(file)!;
  const other = openDb(file);
  other.get("PRAGMA wal_checkpoint(RESTART)");
  other.close();
  await say(note(900));
  // macOS's own SQLite (bun there) cuts the old end off when a file begins again: then it is written past it.
  for (let i = 901; wal(file)!.size < before.size && i < 990; i++) await say(note(i));
  const now = wal(file)!;
  assert.notEqual(now.salts, before.salts, "the file began again");
  assert.ok(now.size >= before.size, "and reaches past where Litestream stopped");
}

describe("before each start", () => {
  test("a write-ahead file Litestream can read on in is left alone; one that began again is emptied first, after a reload and after a crash", async () => {
    const s = standIn();
    const r = await serve(s.sidecar);
    const { storeId, file, say } = await person(r);
    const meta = join(tenantDir(r.app.tenants.root, storeId), LITESTREAM_META);
    s.look = () => wal(file)?.size ?? 0;
    for (let i = 0; i < 5; i++) await say(note(i));
    readToEnd(file, meta);
    const read = wal(file)!;

    await say(note(800));
    await s.sidecar.reload();
    assert.ok(s.starts.at(-1)!.saw! >= read.size, "nothing to fold: no full copy on an ordinary restart");

    await beginAgain(file, say);
    await s.sidecar.reload();
    assert.equal(s.starts.at(-1)!.saw, 0);
    assert.ok(s.starts.at(-1)!.config.includes(storeId));

    // It crashes, and the sidecar starts it again by itself.
    for (let i = 5; i < 10; i++) await say(note(i));
    readToEnd(file, meta, 2);
    const starts = s.starts.length;
    await beginAgain(file, say);
    s.child().kill();
    await until("the start after a crash", () => s.starts.length > starts);
    assert.equal(s.starts.at(-1)!.saw, 0);
  });

  test("the accounts database too, and a store whose record of Litestream's is gone", async () => {
    const s = standIn();
    const r = await serve(s.sidecar);
    const { storeId, file, say } = await person(r);
    const accounts = join(tmp.root, "data", "control", "accounts.sqlite");
    readToEnd(accounts, join(tmp.root, "data", "control", ".accounts.sqlite-litestream"));
    await beginAgain(accounts, async () => r.app.accounts.audit(null, storeId, "test", "x".repeat(20)));
    await say(note(0));
    s.look = () => wal(accounts)?.size ?? 0;
    await s.sidecar.reload();
    assert.equal(s.starts.at(-1)!.saw, 0);
    assert.equal(wal(file)!.size, 0);
  });

  test("one that is held can't be emptied: it is left out, said, and back once nothing holds it", async () => {
    const s = standIn();
    const events: string[] = [];
    const r = await serve(s.sidecar, (name) => void events.push(name));
    const { storeId, file, say } = await person(r);
    const meta = join(tenantDir(r.app.tenants.root, storeId), LITESTREAM_META);
    for (let i = 0; i < 5; i++) await say(note(i));
    readToEnd(file, meta);
    await beginAgain(file, say);
    const reader = openDb(file);
    closers.push(() => reader.close());
    reader.exec("BEGIN");
    reader.get("SELECT COUNT(*) FROM memories");

    await s.sidecar.reload();
    assert.equal(s.starts.at(-1)!.config.includes(storeId), false, "left out, not streamed from the wrong place");
    assert.ok(s.starts.at(-1)!.config.includes("accounts.sqlite"), "everyone else's goes on");
    assert.equal(r.app.backups!.inConfig(storeId), false);
    const held = s.starts.length;
    await sleep(400);
    assert.equal(s.starts.length, held, "no restart while it can't help");
    assert.equal(events.filter((e) => e === "backup.waits").length, 1);

    reader.exec("COMMIT");
    s.look = () => wal(file)?.size ?? 0;
    await until("its way back", () => s.starts.length > held);
    assert.equal(s.starts.at(-1)!.saw, 0);
    assert.ok(s.starts.at(-1)!.config.includes(storeId));
    assert.equal(r.app.backups!.inConfig(storeId), true);
  });
});

describe("the write-ahead file's size", () => {
  test("with no Litestream to fold it, it still ends: a hosted store's at about 16 MB, and the local product's at SQLite's own 1,000 pages", async () => {
    const r = await serve(standIn().sidecar);
    const { file, say } = await person(r);
    let most = 0;
    const salts = wal(file)!.salts;
    for (let i = 0; i < 400 && wal(file)!.salts === salts; i++) {
      await say(note(i));
      most = Math.max(most, wal(file)!.size);
    }
    assert.notEqual(wal(file)!.salts, salts, "it began again by itself");
    const page = 4096 + 24;
    assert.ok(most > 3_900 * page && most < 4_400 * page, `${String(most)} bytes`);

    const local = openDb(join(tmp.root, "local.sqlite"), { wal: true });
    closers.push(() => local.close());
    assert.equal(local.get<{ wal_autocheckpoint: number }>("PRAGMA wal_autocheckpoint")!.wal_autocheckpoint, 1000);
  });

  test("a store's worker has the server's number, and nobody else's", async () => {
    const plans: SpawnPlan[] = [];
    const tenants = new Tenants({
      root: join(tmp.root, "tenants"),
      tenantOf: () => ({ personId: "p_a", email: "one@example.com" }),
      spawner: (plan: SpawnPlan) => {
        plans.push(plan);
        return { started: true };
      },
    } as unknown as ConstructorParameters<typeof Tenants>[0]);
    const plan = { env: { [STORE_WAL_PAGES_ENV]: "7", COUNTERPARTS_OTHER: "x" } } as unknown as SpawnPlan;
    (tenants as unknown as { workerSpawner: () => (p: SpawnPlan) => unknown }).workerSpawner()(plan);
    assert.equal(walPagesOf(workerEnv(plans[0]!)), STREAMED_WAL_PAGES);
    assert.equal(walPagesOf({}), null);
    for (const bad of ["", "0", "-5", "x", "1.5"]) assert.equal(walPagesOf({ [STORE_WAL_PAGES_ENV]: bad }), null);
    const local = planSpawn({ config: { dataDir: tmp.root }, command: "x", args: [], baseEnv: { [STORE_WAL_PAGES_ENV]: "5" } });
    assert.equal(local.env[STORE_WAL_PAGES_ENV], undefined, "never inherited");
  });
});

describe("the real Litestream", () => {
  (LITESTREAM_REAL === undefined ? test.skip : test)("what was written while it was away is in the backup after it starts again", { timeout: 120_000 }, async () => {
    const replicas = join(tmp.root, "replicas");
    let child: ChildProcess | null = null;
    const sidecar = new LitestreamSidecar({
      binary: realLitestream({ dir: tmp.root, replicas, real: LITESTREAM_REAL! }),
      configPath: join(tmp.root, "data", "litestream.yml"),
      env: { PATH: process.env["PATH"] ?? "/usr/bin:/bin" },
      spawnFn: (cmd, args, env) => (child = spawn(cmd, args, { stdio: "ignore", env })),
    });
    closers.push(() => child?.kill("SIGKILL"));
    const r = await serve(sidecar);
    const { storeId, file, say } = await person(r);
    const replica = join(replicas, "tenants", storeId);
    const uploads = (): number => (existsSync(join(replica, "ltx", "0")) ? readdirSync(join(replica, "ltx", "0")).length : 0);
    for (let i = 0; i < 20; i++) await say(note(i));
    await until("the first uploads", () => uploads() > 0);
    await sleep(2_500);

    await sidecar.stop();
    const before = wal(file)!;
    let i = 20;
    while (wal(file)!.salts === before.salts && i < 400) await say(note(i++));
    await say(note(i++));
    process.stdout.write(`# the write-ahead file began again: ${String(wal(file)!.salts !== before.salts)}, after ${String(i - 20)} saves; ${String(before.size)} bytes when Litestream left, ${String(wal(file)!.size)} now\n`);

    await sidecar.reload();
    await sleep(4_000);
    await sidecar.stop();
    const out = join(tmp.root, "back.sqlite");
    const got = spawnSync(LITESTREAM_REAL!, ["restore", "-o", out, `file://${replica}`], { encoding: "utf8" });
    assert.equal(got.status, 0, got.stderr);
    const here = openDb(file);
    const back = openDb(out);
    const count = (db: typeof here): number => db.get<{ n: number }>("SELECT COUNT(*) AS n FROM memories")!.n;
    try {
      assert.equal(back.get<{ ok: string }>("SELECT integrity_check AS ok FROM pragma_integrity_check")!.ok, "ok");
      assert.equal(count(back), count(here), "memories in the backup, and here");
    } finally {
      here.close();
      back.close();
    }
    assert.equal(databaseDigest(out), databaseDigest(file));
  });
});
