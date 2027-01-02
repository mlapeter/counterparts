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
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { openDb } from "../../src/core/store/db.js";
import { DATABASE_FILE } from "../../src/core/store/paths.js";
import type { App } from "../src/app.js";
import { LitestreamSidecar, databaseDigest } from "../src/backup.js";
import { memoryObjectStore } from "../src/egress.js";
import { EnvKeyWrapper } from "../src/keys.js";
import { LITESTREAM_META, tenantDir } from "../src/tenants.js";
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
    backup: { wrapper: new EnvKeyWrapper(new Map([["v1", randomBytes(32)]]), "v1"), sealer: RECOVERY.sealer, objects: memoryObjectStore(), bucket: "bkt", endpoint: "https://local.invalid", sidecar },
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

describe("the real Litestream", { skip: LITESTREAM_REAL === undefined ? "LITESTREAM_REAL names no program" : false }, () => {
  test("what was written while it was away is in the backup after it starts again", { timeout: 120_000 }, async () => {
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
