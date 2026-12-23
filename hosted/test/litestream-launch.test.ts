/**
 * LITESTREAM THAT CAN'T BE STARTED (2026-12-22). `main.ts serve` as its own process, against the stand-ins:
 *
 *   - a start refuses, whatever the start is for, before it listens;
 *   - a server already running stays up, says `backups: down` on `/readyz`, tries again with the back-off an exit has,
 *     logs one line when it begins and one when it's over, and what changed meanwhile is in the bucket after.
 *
 * The stand-in puts whole files, so this proves our side: the program is started again, on the configuration as it is by
 * then, with the new keys. That the real Litestream notices a -wal folded or cut while it was down, only the real one
 * can show (INTERFACE-GAPS §7).
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { EventEmitter } from "node:events";
import { chmodSync, existsSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { scriptArgs } from "../../src/adapters/runtime.js";
import { openDb } from "../../src/core/store/db.js";
import { LitestreamSidecar, keyObject, replicaPrefix } from "../src/backup.js";
import { MAIN, RECOVERY, freePort, pressLink, s3StandIn, spawnServe, tempRoot, tool } from "./helpers.js";
import type { S3StandIn, Spawned } from "./helpers.js";
import { bearer, connect, csrfOf } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

const STANDIN = fileURLToPath(new URL("./fixtures/litestream-standin.mjs", import.meta.url));

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("launch");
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

interface Place {
  s3: S3StandIn;
  /** The Litestream program's path. */
  bin: string;
  dataRoot: string;
  origin: string;
  env: Record<string, string>;
}

async function place(): Promise<Place> {
  const s3 = await s3StandIn({ tls: { dir: tmp.root } });
  closers.push(() => s3.close());
  const bin = join(tmp.root, "litestream");
  // `exec`: the pid it writes is the running program's.
  writeFileSync(bin, `#!/bin/sh\necho $$ > "${bin}.pid"\nNODE_EXTRA_CA_CERTS="${s3.ca!}" exec "${process.execPath}" "${STANDIN}" "$@"\n`, { mode: 0o755 });
  const dataRoot = join(tmp.root, "volume");
  const port = await freePort();
  const origin = `http://127.0.0.1:${String(port)}`;
  const env = {
    PATH: process.env["PATH"] ?? "/usr/bin:/bin",
    HOME: tmp.root,
    COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1",
    HOSTED_DATA_ROOT: dataRoot,
    PUBLIC_ORIGIN: origin,
    PORT: String(port),
    MAIL: "log",
    COOKIE_KEYS: randomBytes(32).toString("base64"),
    HOSTED_RECOVERY_PUBKEY: RECOVERY.publicText,
    R2_ENDPOINT: s3.tlsBase!,
    R2_BUCKET: "bkt",
    R2_ACCESS_KEY_ID: "test-generated-id",
    R2_SECRET_ACCESS_KEY: randomBytes(20).toString("hex"),
    NODE_EXTRA_CA_CERTS: s3.ca!,
    LITESTREAM_BIN: bin,
  };
  return { s3, bin, dataRoot, origin, env };
}

async function serve(env: Record<string, string>): Promise<Spawned> {
  const run = await spawnServe(env);
  closers.push(() => run.stop());
  return run;
}

async function until(what: string, ok: () => boolean | Promise<boolean>, ms = 25_000): Promise<void> {
  for (const end = Date.now() + ms; !(await ok()); await new Promise((r) => setTimeout(r, 50))) {
    if (Date.now() > end) throw new Error(`not within ${String(ms)} ms: ${what}`);
  }
}

const count = (text: string, line: string): number => text.split(line).length - 1;
const backupsOf = async (p: Place): Promise<[number, string]> => {
  const res = await fetch(`${p.origin}/readyz`);
  return [res.status, ((await res.json()) as { checks: Record<string, string> }).checks["backups"]!];
};
const storesOf = (p: Place): string[] => (existsSync(join(p.dataRoot, "tenants")) ? readdirSync(join(p.dataRoot, "tenants")) : []);

/** A person signing up as people do (an invite, the emailed link), then one memory. */
async function person(p: Place, run: Spawned, email: string, text: string): Promise<{ access: string; storeId: string }> {
  const code = await new Promise<string>((resolve) => {
    const c = spawn(process.execPath, [...scriptArgs(MAIN), "invite"], { env: p.env, stdio: ["ignore", "pipe", "ignore"] });
    let out = "";
    c.stdout.on("data", (d: Buffer) => (out += d.toString()));
    c.once("close", () => resolve(out.trim().split("\n").at(-1)!));
  });
  const before = storesOf(p);
  const c = await connect({ origin: p.origin } as Rig, {
    signIn: async (browser, next) => {
      const form = await (await browser.go(`/login?next=${encodeURIComponent(next)}`)).text();
      await browser.form("/login", { csrf: csrfOf(form), email, invite: code, tz: "UTC", next });
      const link = (): string | undefined => new RegExp(`an email for ${email}, "[^"]*":\\n[\\s\\S]*?(https?://\\S+)\\s`).exec(run.stderr())?.[1];
      await until(`the email to ${email}`, () => link() !== undefined);
      return pressLink(browser, link()!);
    },
  });
  const woke = await tool(`${p.origin}/mcp`, "wake", {}, bearer(c.access));
  await tool(`${p.origin}/mcp`, "remember", { session: String(woke["session"]), text }, bearer(c.access));
  const made = storesOf(p).filter((id) => !before.includes(id));
  assert.equal(made.length, 1);
  return { access: c.access, storeId: made[0]! };
}

const inBucket = (p: Place, prefix: string, text: string): boolean => [...p.s3.objects].some(([k, o]) => k.startsWith(prefix) && o.body.includes(Buffer.from(text)));

const BREAKS: Record<string, { code: string; apply: (bin: string) => void }> = {
  missing: { code: "ENOENT", apply: (bin) => renameSync(bin, `${bin}.away`) },
  "not executable": { code: "EACCES", apply: (bin) => chmodSync(bin, 0o644) },
};
const mend = (bin: string): void => {
  if (existsSync(`${bin}.away`)) renameSync(`${bin}.away`, bin);
  chmodSync(bin, 0o755);
};

describe("a start with a Litestream that can't be started refuses, before it listens", () => {
  for (const [how, b] of Object.entries(BREAKS)) {
    test(`${how}: a first start, a restart and a RESTORE_ON_BOOT start`, async () => {
      const p = await place();
      const refuses = async (env: Record<string, string>, why: RegExp): Promise<void> => {
        const run = await serve(env);
        const said = await run.stop();
        assert.equal(run.up, false, said);
        assert.match(said, why);
        assert.doesNotMatch(said, /Unhandled|\n\s+at /, "said in one line, not a stack");
      };
      const words = new RegExp(`\\[hosted\\] did not start: Litestream couldn't be started \\(${b.code}\\)`);
      b.apply(p.bin);
      await refuses(p.env, words);
      mend(p.bin);
      const run = await serve(p.env);
      assert.ok(run.up, run.stderr());
      const who = await person(p, run, "one@example.com", "One: the ladder is behind the shed.");
      await until("the memory in the bucket", () => inBucket(p, replicaPrefix(who.storeId), "behind the shed"));
      await run.stop();
      b.apply(p.bin);
      await refuses(p.env, words);
      // Only a store missing: its restore fails and is counted, then the start refuses all the same.
      rmSync(join(p.dataRoot, "tenants"), { recursive: true });
      await refuses({ ...p.env, RESTORE_ON_BOOT: "1" }, words);
      // Control missing too: the restore of control refuses first.
      for (const f of ["accounts", "oauth"]) for (const end of ["", "-wal", "-shm"]) rmSync(join(p.dataRoot, "control", `${f}.sqlite${end}`), { force: true });
      await refuses({ ...p.env, RESTORE_ON_BOOT: "1" }, /did not start: litestream restore exited 127/);
      mend(p.bin);
      const back = await serve({ ...p.env, RESTORE_ON_BOOT: "1" });
      assert.ok(back.up, back.stderr());
      assert.match(JSON.stringify(await tool(`${p.origin}/mcp`, "recall", { question: "where is the ladder", mode: "facts" }, bearer(who.access))), /behind the shed/);
    });
  }
});

describe("a running server whose Litestream can't be started stays up", () => {
  for (const [how, b] of Object.entries(BREAKS)) {
    test(`${how}, failing more than twice, then working: backups down meanwhile, one line each way; a new account, a new store and its key, and an old store's writes, -wal folded, are in the bucket after, and a restore has them`, async () => {
      const p = await place();
      const run = await serve(p.env);
      assert.ok(run.up, run.stderr());
      const old = await person(p, run, "old@example.com", "Old: the ladder is behind the shed.");
      await until("the first memory in the bucket", () => inBucket(p, replicaPrefix(old.storeId), "behind the shed"));
      assert.deepEqual(await backupsOf(p), [200, "ok"]);

      b.apply(p.bin);
      const starts = count(run.stderr(), "[hosted] sidecar.start\n");
      process.kill(Number(readFileSync(`${p.bin}.pid`, "utf8")), "SIGKILL");
      const failed = `[hosted] error sidecar.launch.failed code=${b.code}:`;
      await until("the failed launch in the log", () => run.stderr().includes(failed));
      assert.deepEqual(await backupsOf(p), [503, "down"]);

      // Life goes on: an old store's write, and a sign-up (whose reload tries the program again, at once).
      const woke = await tool(`${p.origin}/mcp`, "wake", {}, bearer(old.access));
      await tool(`${p.origin}/mcp`, "remember", { session: String(woke["session"]), text: "Old: the paint is in the attic." }, bearer(old.access));
      const fresh = await person(p, run, "new@example.com", "New: the canoe is at the lake.");
      assert.ok(p.s3.objects.has(keyObject(fresh.storeId)), "a new store's key goes to the bucket without Litestream");
      assert.equal(inBucket(p, replicaPrefix(old.storeId), "in the attic"), false);
      assert.equal(inBucket(p, replicaPrefix(fresh.storeId), "at the lake"), false);
      // What our own code does when a store closes (`foldWal`): with no Litestream holding the file, nothing stops it.
      const files = [join(p.dataRoot, "control", "accounts.sqlite"), join(p.dataRoot, "control", "oauth.sqlite"), ...[old, fresh].map((w) => join(p.dataRoot, "tenants", w.storeId, "store", "counterparts.sqlite"))];
      for (const f of files) {
        const db = openDb(f);
        assert.equal(db.get<{ busy: number }>("PRAGMA wal_checkpoint(TRUNCATE)")?.busy, 0);
        db.close();
      }
      // Down for longer than two more tries take: still down on every ask, still one line.
      for (const end = Date.now() + 4000; Date.now() < end; await new Promise((r) => setTimeout(r, 200))) assert.deepEqual(await backupsOf(p), [503, "down"]);
      assert.equal(count(run.stderr(), "sidecar.launch.failed"), 1);
      assert.equal(count(run.stderr(), "[hosted] sidecar.start\n"), starts, "no start said that wasn't one");

      mend(p.bin);
      await until("backups ok again", async () => (await backupsOf(p))[1] === "ok", 40_000);
      assert.equal(count(run.stderr(), "[hosted] sidecar.start\n"), starts + 1);
      await until("the old store's write", () => inBucket(p, replicaPrefix(old.storeId), "in the attic"));
      await until("the new store's memory", () => inBucket(p, replicaPrefix(fresh.storeId), "at the lake"));
      await until("the new account", () => inBucket(p, "control/accounts.sqlite/", "new@example.com"));
      await run.stop();

      // The proof that counts: the volume's databases lost, and brought back from the bucket.
      for (const f of ["accounts", "oauth"]) for (const end of ["", "-wal", "-shm"]) rmSync(join(p.dataRoot, "control", `${f}.sqlite${end}`), { force: true });
      rmSync(join(p.dataRoot, "tenants"), { recursive: true });
      const back = await serve({ ...p.env, RESTORE_ON_BOOT: "1" });
      assert.ok(back.up, back.stderr());
      for (const [who, question, answer] of [[old, "where is the paint", /in the attic/], [fresh, "where is the canoe", /at the lake/]] as const) {
        assert.match(JSON.stringify(await tool(`${p.origin}/mcp`, "recall", { question, mode: "facts" }, bearer(who.access))), answer);
      }
    });
  }
});

describe("a running server that has lost its key file, its Litestream, or both", () => {
  const CASES: Record<string, { key: boolean; launch: boolean }> = {
    "the key file gone": { key: true, launch: false },
    "Litestream can't be started": { key: false, launch: true },
    "both at once": { key: true, launch: true },
  };
  for (const [what, lost] of Object.entries(CASES)) {
    test(`${what}: /readyz red and naming just that, /livez green, people still served; each check green again when its own cause is mended`, async () => {
      const p = await place();
      const run = await serve(p.env);
      assert.ok(run.up, run.stderr());
      const who = await person(p, run, "one@example.com", "One: the ladder is behind the shed.");
      const ask = async (path: string): Promise<[number, unknown]> => {
        const res = await fetch(`${p.origin}${path}`);
        return [res.status, await res.json()];
      };
      const ready = (keys: string, backups: string): [number, unknown] => {
        const ok = keys === "ok" && backups === "ok";
        return [ok ? 200 : 503, { ready: ok, checks: { started: "ok", control: "ok", keys, backups } }];
      };
      const alive = [200, { live: true, checks: { started: "ok", control: "ok" } }];
      assert.deepEqual(await ask("/readyz"), ready("ok", "ok"));
      assert.deepEqual(await ask("/livez"), alive);

      const key = join(p.dataRoot, "keys", "keys.sqlite");
      if (lost.key) renameSync(key, `${key}.away`);
      if (lost.launch) {
        BREAKS["missing"]!.apply(p.bin);
        process.kill(Number(readFileSync(`${p.bin}.pid`, "utf8")), "SIGKILL");
        await until("the failed launch in the log", () => run.stderr().includes("sidecar.launch.failed"));
      }
      const red = ready(lost.key ? "down" : "ok", lost.launch ? "down" : "ok");
      // For longer than two more tries take: the same answers every time, and people served.
      for (const [i, end] = [{ n: 0 }, Date.now() + 4000]; Date.now() < end; await new Promise((r) => setTimeout(r, 400))) {
        assert.deepEqual(await ask("/readyz"), red);
        assert.deepEqual(await ask("/livez"), alive);
        const woke = await tool(`${p.origin}/mcp`, "wake", {}, bearer(who.access));
        if (i.n++ === 0) await tool(`${p.origin}/mcp`, "remember", { session: String(woke["session"]), text: "One: the paint is in the attic." }, bearer(who.access));
        assert.match(JSON.stringify(await tool(`${p.origin}/mcp`, "recall", { question: "where is the paint", mode: "facts" }, bearer(who.access))), /in the attic/);
      }
      // One line each, however often it was asked.
      assert.equal(count(run.stderr(), "readyz.look.failed check=keys code="), lost.key ? 1 : 0);
      assert.equal(count(run.stderr(), "sidecar.launch.failed code=ENOENT"), lost.launch ? 1 : 0);

      if (lost.launch) {
        mend(p.bin);
        await until("backups ok again", async () => (await backupsOf(p))[1] === "ok", 40_000);
        assert.deepEqual(await ask("/readyz"), ready(lost.key ? "down" : "ok", "ok"), "Litestream back doesn't hide the key file");
        await until("what was written meanwhile", () => inBucket(p, replicaPrefix(who.storeId), "in the attic"));
      }
      if (lost.key) renameSync(`${key}.away`, key);
      assert.deepEqual(await ask("/readyz"), ready("ok", "ok"));
      assert.deepEqual(await ask("/livez"), alive);
    });
  }
});

describe("the tries' pace", () => {
  test("1 s, 2 s, 4 s: one timer however many reloads ask, a thrown launch counted as any other, one event per change of code; stop ends it", async () => {
    const tries: number[] = [];
    const events: string[] = [];
    let code = "ENOEXEC";
    const sidecar = new LitestreamSidecar({
      binary: "litestream",
      configPath: "/nowhere/litestream.yml",
      env: {},
      spawnFn: () => {
        tries.push(Date.now());
        // Both ways a launch fails: thrown, and an `error` on a child with no pid.
        if (code === "ENOEXEC") throw Object.assign(new Error("spawn ENOEXEC"), { code });
        const c = new EventEmitter();
        process.nextTick(() => c.emit("error", Object.assign(new Error(`spawn ${code}`), { code })));
        return c as unknown as ChildProcess;
      },
      onEvent: (name, c) => events.push(c === undefined ? name : `${name} ${c}`),
    });
    closers.push(() => sidecar.stop());
    await Promise.all([sidecar.reload(), sidecar.reload(), sidecar.reload()]);
    assert.equal(tries.length, 3);
    assert.equal(sidecar.up(), false);
    await assert.rejects(sidecar.launched(), /Litestream couldn't be started \(ENOEXEC\)/);
    // Three failures so far: the one timer waits 4 s.
    await new Promise((r) => setTimeout(r, 3000));
    assert.equal(tries.length, 3);
    code = "EAGAIN";
    await new Promise((r) => setTimeout(r, 1800));
    assert.equal(tries.length, 4);
    assert.deepEqual(events, ["sidecar.launch.failed ENOEXEC", "sidecar.launch.failed EAGAIN"]);
    await sidecar.stop();
  });
});
