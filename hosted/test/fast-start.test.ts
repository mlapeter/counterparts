/**
 * Deploy gap C (2026-12-21): start-up's per-store reads of the bucket (the tombstone GET of `tombstoned`, the
 * key-object GETs of `ensureAll`) run a fixed number at once instead of one at a time, and every write stays in
 * the one serial pass it was in.
 *
 * What these show: the reads in flight never pass the bound; every store is still read; N stores take
 * ceil(N / bound) waves of reads, not N; a failed read throws the error of the FIRST failing store in
 * `liveStores()` order and leaves exactly the state the one-at-a-time loop (a bound of 1) leaves; `onKeyless`
 * still comes in store order; and through the app, a tombstoned store is still deleted before any key work, and
 * a failed tombstone read still stops the start before anything is marked.
 *
 * Hermetic: a temp data root per test, removed after it; R2 is an in-memory object store wrapped to count, gate,
 * delay and fail calls; the sidecar is a stub. No network.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { createApp } from "../src/app.js";
import type { App } from "../src/app.js";
import { Backups, CONTROL_KEY_ID, LitestreamSidecar, STARTUP_READS_IN_FLIGHT, keyObject, readsInOrder, tombstoneObject } from "../src/backup.js";
import type { Sidecar } from "../src/backup.js";
import { memoryMailer, memoryObjectStore } from "../src/egress.js";
import type { ObjectStore } from "../src/egress.js";
import { EnvKeyWrapper, KeyStore } from "../src/keys.js";
import { tenantDir } from "../src/tenants.js";
import { RECOVERY, storeId, tempRoot } from "./helpers.js";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("fast-start");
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

const tick = (): Promise<void> => new Promise((res) => setImmediate(res));
const sleep = (ms: number): Promise<void> => new Promise((res) => setTimeout(res, ms));

/**
 * An in-memory bucket that counts what is in flight, logs every call in the order it STARTED and ENDED, and can
 * hold calls at a gate (released a wave at a time), delay them, or fail a GET of a named key.
 */
function watched(inner = memoryObjectStore()) {
  const state = {
    inFlight: 0,
    maxInFlight: 0,
    /** `start <op> <key>` / `end <op> <key>`, in the order they happened. */
    log: [] as string[],
    gated: false,
    waiting: [] as (() => void)[],
    delayMs: (_key: string): number => 0,
    failGet: new Map<string, Error>(),
  };
  const call = async <T>(op: string, key: string, fn: () => Promise<T>): Promise<T> => {
    state.inFlight += 1;
    state.maxInFlight = Math.max(state.maxInFlight, state.inFlight);
    state.log.push(`start ${op} ${key}`);
    try {
      if (state.gated) await new Promise<void>((res) => state.waiting.push(res));
      const ms = state.delayMs(key);
      if (ms > 0) await sleep(ms);
      const fail = op === "get" ? state.failGet.get(key) : undefined;
      if (fail !== undefined) throw fail;
      return await fn();
    } finally {
      state.inFlight -= 1;
      state.log.push(`end ${op} ${key}`);
    }
  };
  const store: ObjectStore & { readonly objects: Map<string, string> } = {
    objects: inner.objects,
    put: (key, body) => call("put", key, () => inner.put(key, body)),
    get: (key) => call("get", key, () => inner.get(key)),
    delete: (key) => call("delete", key, () => inner.delete(key)),
    list: (prefix) => call("list", prefix, () => inner.list(prefix)),
    deletePrefix: (prefix) => call("deletePrefix", prefix, () => inner.deletePrefix(prefix)),
  };
  /**
   * Run `p` with the gate shut, letting the held calls through one wave at a time: a wave is everything that is
   * waiting once the event loop has gone quiet. Returns `p`'s outcome and each wave's calls.
   */
  const inWaves = async <T>(p: () => Promise<T>): Promise<{ result: PromiseSettledResult<T>; waves: string[][] }> => {
    state.gated = true;
    const waves: string[][] = [];
    let done = false;
    let seen = state.log.length;
    const run = p().then(
      (value) => ({ status: "fulfilled" as const, value }),
      (reason: unknown) => ({ status: "rejected" as const, reason }),
    );
    void run.finally(() => {
      done = true;
    });
    for (;;) {
      for (let i = 0; i < 20; i++) await tick();
      if (state.waiting.length === 0) {
        if (done) break;
        continue;
      }
      const started = state.log.slice(seen).filter((l) => l.startsWith("start "));
      seen = state.log.length;
      waves.push(started.map((l) => l.slice("start ".length)));
      for (const release of state.waiting.splice(0)) release();
    }
    state.gated = false;
    return { result: await run, waves };
  };
  return { store, state, inWaves };
}

function keyStore(dir: string): KeyStore {
  const keys = new KeyStore({ path: join(tmp.root, dir, "keys", "keys.sqlite"), wrapper: new EnvKeyWrapper(new Map([["v1", WRAP_KEY]]), "v1") });
  closers.push(() => keys.close());
  return keys;
}
const WRAP_KEY = randomBytes(32);

function backups(dir: string, keys: KeyStore, objects: ObjectStore, ids: string[], more: Partial<ConstructorParameters<typeof Backups>[0]> = {}): Backups {
  return new Backups({ dataRoot: join(tmp.root, dir), keys, objects, sealer: RECOVERY.sealer, bucket: "bkt", endpoint: "https://acct.r2.cloudflarestorage.com", sidecar: null, liveStores: () => ids, ...more });
}

describe("readsInOrder, alone", () => {
  test("never more than the bound at once; every item read once; each outcome at its own index", async () => {
    let inFlight = 0;
    let max = 0;
    const seen: number[] = [];
    const items = Array.from({ length: 37 }, (_, i) => i);
    const out = await readsInOrder(items, 5, async (n) => {
      inFlight += 1;
      max = Math.max(max, inFlight);
      seen.push(n);
      await sleep((n * 7) % 5);
      inFlight -= 1;
      return n * 2;
    });
    assert.equal(max, 5);
    assert.deepEqual(seen, items, "launched in the list's order");
    assert.deepEqual(
      out.map((r) => (r?.ok === true ? r.value : null)),
      items.map((n) => n * 2),
    );
  });

  test("after a failure nothing new is launched, and everything in flight is awaited before it returns", async () => {
    let launched = 0;
    let settled = 0;
    const out = await readsInOrder(Array.from({ length: 50 }, (_, i) => i), 4, async (n) => {
      launched += 1;
      await sleep(n === 0 ? 1 : 15);
      settled += 1;
      if (n === 0) throw new Error("first");
      return n;
    });
    assert.equal(launched, 4, "only the first wave was ever launched");
    assert.equal(settled, launched, "nothing left in flight");
    assert.equal(out[0]?.ok, false);
    assert.equal(out.slice(4).every((r) => r === undefined), true);
  });

  test("a bound that isn't a whole number of at least 1 is refused", async () => {
    await assert.rejects(readsInOrder([1], 0, async (n) => n), /bound/);
  });
});

describe("tombstoned: the tombstone GETs, bounded", () => {
  test(`N stores take ceil(N / ${String(STARTUP_READS_IN_FLIGHT)}) waves, never more than the bound in flight, every store read once, the answer in store order`, async () => {
    const w = watched();
    const ids = Array.from({ length: 40 }, () => storeId());
    for (const i of [3, 17, 39]) w.store.objects.set(tombstoneObject(ids[i]!), "2026-12-21T00:00:00.000Z\n");
    const b = backups("data", keyStore("data"), w.store, ids);
    const { result, waves } = await w.inWaves(() => b.tombstoned());
    assert.equal(result.status, "fulfilled");
    assert.deepEqual((result as PromiseFulfilledResult<string[]>).value, [ids[3], ids[17], ids[39]]);
    assert.equal(waves.length, Math.ceil(ids.length / STARTUP_READS_IN_FLIGHT));
    assert.equal(w.state.maxInFlight, STARTUP_READS_IN_FLIGHT);
    assert.deepEqual(
      waves.flat().sort(),
      ids.map((id) => `get ${tombstoneObject(id)}`).sort(),
      "each store's tombstone read once, nothing else",
    );
  });

  test("with a delay per call, 40 stores take about 3 round trips, not 40", async () => {
    const w = watched();
    const ids = Array.from({ length: 40 }, () => storeId());
    const D = 40;
    w.state.delayMs = () => D;
    const b = backups("data", keyStore("data"), w.store, ids);
    const t0 = performance.now();
    await b.tombstoned();
    const ms = performance.now() - t0;
    assert.ok(ms >= 3 * D - 5, `at least three rounds (${ms.toFixed(0)} ms)`);
    // A sanity bound only (a loaded runner is slow): the waves are counted exactly in the gated test above.
    assert.ok(ms < 30 * D, `under one round per store (${ms.toFixed(0)} ms; serial would be ${String(40 * D)} ms)`);
    assert.equal(w.state.maxInFlight, STARTUP_READS_IN_FLIGHT);
  });

  test("two failing GETs, the later store failing first: the error is the FIRST store's in order, as one at a time", async () => {
    const ids = Array.from({ length: 30 }, () => storeId());
    const run = async (bound: number): Promise<unknown> => {
      const w = watched();
      w.state.failGet.set(tombstoneObject(ids[4]!), new Error("store four's GET"));
      w.state.failGet.set(tombstoneObject(ids[9]!), new Error("store nine's GET"));
      // Store 9's read settles long before store 4's.
      w.state.delayMs = (key) => (key === tombstoneObject(ids[4]!) ? 30 : 0);
      const b = backups(`data-${String(bound)}`, keyStore(`data-${String(bound)}`), w.store, ids, { startupReadsInFlight: bound });
      return b.tombstoned().then(
        () => assert.fail("it resolved"),
        (err: unknown) => err,
      );
    };
    const serial = await run(1);
    const bounded = await run(16);
    assert.equal((serial as Error).message, "store four's GET");
    assert.equal((bounded as Error).message, "store four's GET");
  });
});

describe("ensureAll: the key-object GETs, bounded; every write still serial", () => {
  /** A volume with `n` live stores whose keys are made and in the bucket (a first start). */
  async function volume(n: number, dir = "data"): Promise<{ ids: string[]; keys: KeyStore; w: ReturnType<typeof watched> }> {
    const w = watched();
    const keys = keyStore(dir);
    const ids = Array.from({ length: n }, () => storeId());
    await backups(dir, keys, w.store, ids).ensureAll();
    w.state.log.length = 0;
    w.state.maxInFlight = 0;
    return { ids, keys, w };
  }

  test("a restart with 40 stores: their key GETs come in ceil(40 / 16) waves, after every control step; nothing is put", async () => {
    const { ids, keys, w } = await volume(40);
    const { result, waves } = await w.inWaves(() => backups("data", keys, w.store, ids).ensureAll());
    assert.equal(result.status, "fulfilled");
    const storeKey = (call: string): boolean => ids.some((id) => call === `get ${keyObject(id)}`);
    const storeWaves = waves.filter((wave) => wave.some(storeKey));
    assert.equal(storeWaves.length, Math.ceil(40 / STARTUP_READS_IN_FLIGHT));
    assert.ok(w.state.maxInFlight <= STARTUP_READS_IN_FLIGHT);
    // Every store's sealed key object read exactly once (a restart needs no second read).
    assert.deepEqual(waves.flat().filter(storeKey).sort(), ids.map((id) => `get ${keyObject(id)}`).sort());
    // The control steps all finished before the first store read started.
    const firstStore = w.state.log.findIndex((l) => l.startsWith("start get") && storeKey(l.slice("start ".length)));
    const lastControl = w.state.log.map((l, i) => (l.includes(CONTROL_KEY_ID) || l.includes("control/") ? i : -1)).reduce((a, b) => Math.max(a, b), -1);
    assert.ok(lastControl < firstStore, "no store read before the control key's steps were done");
    assert.equal(w.state.log.some((l) => l.startsWith("start put")), false, "a restart puts nothing");
  });

  test("a failed key GET: the same error, the same stores done and the same objects put as one at a time (bound 1)", async () => {
    // New stores (no key anywhere): each one done makes a key and puts its sealed object.
    const ids = Array.from({ length: 30 }, () => storeId());
    const run = async (bound: number): Promise<{ err: string; withKey: boolean[]; puts: string[] }> => {
      const dir = `data-${String(bound)}`;
      const w = watched();
      const keys = keyStore(dir);
      w.state.failGet.set(keyObject(ids[6]!), new Error("store six's key GET"));
      w.state.failGet.set(keyObject(ids[20]!), new Error("store twenty's key GET"));
      w.state.delayMs = (key) => (key === keyObject(ids[6]!) ? 30 : 0);
      const err = await backups(dir, keys, w.store, ids, { startupReadsInFlight: bound })
        .ensureAll()
        .then(
          () => assert.fail("it resolved"),
          (e: unknown) => (e as Error).message,
        );
      const puts = w.state.log.filter((l) => l.startsWith("start put ")).map((l) => l.slice("start put ".length));
      return { err, withKey: ids.map((id) => keys.wrapped(id) !== null), puts };
    };
    const serial = await run(1);
    const bounded = await run(STARTUP_READS_IN_FLIGHT);
    assert.equal(serial.err, "store six's key GET");
    assert.deepEqual(bounded, serial);
    assert.deepEqual(
      bounded.withKey,
      ids.map((_, i) => i < 6),
      "stores before the failing one done, none after it touched",
    );
    assert.deepEqual(bounded.puts, [keyObject(CONTROL_KEY_ID), ...ids.slice(0, 6).map((id) => keyObject(id))]);
  });

  test("onKeyless comes in store order whatever order the reads finish in (locked stores with no key anywhere)", async () => {
    const w = watched();
    const keys = keyStore("data");
    const ids = Array.from({ length: 25 }, () => storeId());
    const locked = new Set(ids.filter((_, i) => i % 3 === 0));
    // Later stores answer first.
    w.state.delayMs = (key) => {
      const i = ids.findIndex((id) => key === keyObject(id) || key.startsWith(`keys/${id}.`));
      return i < 0 ? 0 : 2 * (ids.length - i);
    };
    const said: string[] = [];
    const r = await backups("data", keys, w.store, ids, { locked: (id) => locked.has(id), onKeyless: (id, outcome) => void said.push(`${id} ${outcome}`) }).ensureAll();
    assert.deepEqual(
      said,
      ids.filter((id) => locked.has(id)).map((id) => `${id} locked`),
    );
    assert.equal(r.keyless, locked.size);
    for (const id of ids) assert.equal(keys.wrapped(id) !== null, !locked.has(id), "no key made for a locked store; one for every other");
  });
});

// ── through the app ────────────────────────────────────────────────────────────

describe("app.start: the order around the bounded reads", () => {
  function app(objects: ObjectStore, wrapper: EnvKeyWrapper, events: string[] = [], sidecar: Sidecar = { reload: () => void events.push("sidecar.reload "), stop: async () => undefined }): App {
    const a = createApp({
      dataRoot: join(tmp.root, "data"),
      publicOrigin: "http://127.0.0.1:1",
      mailer: memoryMailer(),
      embedder: null,
      spawner: () => ({ pid: 1 }),
      onEvent: (name, arg) => void events.push(`${name} ${arg}`),
      finishEveryMs: 60 * 60 * 1000,
      backup: {
        wrapper,
        sealer: RECOVERY.sealer,
        objects,
        bucket: "bkt",
        endpoint: "https://acct.r2.cloudflarestorage.com",
        sidecar,
      },
    });
    closers.push(() => a.close());
    return a;
  }

  /** `n` people signed up through the accounts' own link, each store keyed, opened and backed up. */
  async function people(a: App, n: number): Promise<{ personId: string; storeId: string }[]> {
    const out: { personId: string; storeId: string }[] = [];
    for (let i = 0; i < n; i++) {
      const { code } = a.accounts.createInvite();
      const link = a.accounts.requestLink({ email: `p${String(i)}@example.com`, inviteCode: code, browser: "browser-1" });
      assert.ok(link.send);
      const used = a.accounts.useLink({ token: link.token, browser: "browser-1" });
      assert.ok(used.ok);
      const id = a.accounts.person(used.personId)!.storeId!;
      await a.backups!.ensureStore(id);
      await a.tenants.withTenant(id, {}, async () => undefined);
      out.push({ personId: used.personId, storeId: id });
    }
    return out;
  }

  test("a tombstoned store among 20: deleted before any key work, never keyed again or left live; every tombstone read before the first key read", async () => {
    const w = watched();
    const wrapper = new EnvKeyWrapper(new Map([["v1", randomBytes(32)]]), "v1");
    const first = app(w.store, wrapper);
    await first.start();
    const who = await people(first, 20);
    await first.close();
    const gone = who[7]!;
    w.store.objects.set(tombstoneObject(gone.storeId), "2026-12-21T00:00:00.000Z\n");
    // Reads answer out of order.
    w.state.delayMs = () => Math.floor(Math.random() * 6);
    w.state.log.length = 0;
    w.state.maxInFlight = 0;
    const second = app(w.store, wrapper);
    const report = await second.start();
    assert.equal(report.tombstoned, 1);
    assert.equal(second.accounts.person(gone.personId)!.state, "deleted");
    assert.equal(second.accounts.liveStoreIds().includes(gone.storeId), false, "never live again, so never opened or served");
    assert.equal(second.keys!.wrapped(gone.storeId), null, "its key erased, none made");
    assert.equal(existsSync(tenantDir(second.tenants.root, gone.storeId)), false, "its files are gone before the server could listen");
    for (const p of who) if (p !== gone) assert.ok(existsSync(tenantDir(second.tenants.root, p.storeId)));
    for (const p of who) if (p !== gone) assert.equal(second.accounts.person(p.personId)!.state, "active");
    assert.ok(w.state.maxInFlight <= STARTUP_READS_IN_FLIGHT + 1, "the bound, plus at most the one serial call");
    const lastTombstone = w.state.log.map((l, i) => (l.startsWith("end get deleted/") ? i : -1)).reduce((a, b) => Math.max(a, b), -1);
    const firstKey = w.state.log.findIndex((l) => l.startsWith("start get keys/"));
    assert.ok(lastTombstone >= 0 && firstKey > lastTombstone, "every tombstone read was done before any key read began");
  });

  test("a restart with 20 stores: the store reads come in ceil(20 / 16) waves per pass (counted, not timed)", async () => {
    const w = watched();
    const wrapper = new EnvKeyWrapper(new Map([["v1", randomBytes(32)]]), "v1");
    const first = app(w.store, wrapper);
    await first.start();
    const who = await people(first, 20);
    await first.close();
    w.state.log.length = 0;
    w.state.maxInFlight = 0;
    const second = app(w.store, wrapper);
    const { result, waves } = await w.inWaves(() => second.start());
    assert.equal(result.status, "fulfilled");
    const ids = who.map((p) => p.storeId);
    const tombstoneWaves = waves.filter((wave) => wave.some((c) => ids.some((id) => c === `get ${tombstoneObject(id)}`)));
    const keyWaves = waves.filter((wave) => wave.some((c) => ids.some((id) => c === `get ${keyObject(id)}`)));
    const perPass = Math.ceil(ids.length / STARTUP_READS_IN_FLIGHT);
    assert.equal(tombstoneWaves.length, perPass, "one wave per 16 stores for the tombstones, not one per store");
    assert.equal(keyWaves.length, perPass, "and the same for the key objects");
    assert.ok(waves.length <= 2 * perPass + 8, `a handful of waves in all (${String(waves.length)}), not one or two per store`);
    assert.ok(w.state.maxInFlight <= STARTUP_READS_IN_FLIGHT + 1, "the bound, plus at most the one serial call");
    assert.ok(waves.flat().length >= 2 * ids.length, "every store read");
  });

  test("a failed tombstone GET stops the start before anything is marked, keyed or released, as before", async () => {
    const w = watched();
    const wrapper = new EnvKeyWrapper(new Map([["v1", randomBytes(32)]]), "v1");
    const first = app(w.store, wrapper);
    await first.start();
    const who = await people(first, 20);
    await first.close();
    w.store.objects.set(tombstoneObject(who[15]!.storeId), "2026-12-21T00:00:00.000Z\n");
    w.state.failGet.set(tombstoneObject(who[3]!.storeId), new Error("the bucket didn't answer"));
    w.state.log.length = 0;
    const events: string[] = [];
    const second = app(w.store, wrapper, events);
    await assert.rejects(second.start(), /the bucket didn't answer/);
    assert.equal(second.accounts.person(who[15]!.personId)!.state, "active", "nothing marked from a partial list");
    assert.equal(w.state.log.some((l) => l.startsWith("start get keys/")), false, "no key pass");
    assert.equal(w.state.log.some((l) => l.startsWith("start put")), false, "nothing put");
    assert.equal(events.includes("sidecar.reload "), false, "the sidecar never started");
  });

  /** The real sidecar on a program that isn't there, each try at it logged beside the bucket's calls. */
  function noLitestream(log: string[]): LitestreamSidecar {
    const sidecar = new LitestreamSidecar({
      binary: join(tmp.root, "no-such-litestream"),
      configPath: join(tmp.root, "data", "litestream.yml"),
      env: {},
      spawnFn: (cmd, args, env) => {
        log.push("launch");
        return spawn(cmd, args, { stdio: "ignore", env });
      },
    });
    closers.push(() => sidecar.stop());
    return sidecar;
  }

  test("a Litestream that can't be started: launched only once every read is back, the start refused, nothing put, no later try; the next start is whole", async () => {
    const w = watched();
    const wrapper = new EnvKeyWrapper(new Map([["v1", randomBytes(32)]]), "v1");
    const first = app(w.store, wrapper);
    await first.start();
    const who = await people(first, 40);
    await first.close();
    // Slow, and answering out of order: a launch that didn't wait would come among them.
    w.state.delayMs = () => 5 + Math.floor(Math.random() * 20);
    w.state.log.length = 0;
    w.state.maxInFlight = 0;
    const second = app(w.store, wrapper, [], noLitestream(w.state.log));
    await assert.rejects(second.start(), /Litestream couldn't be started \(ENOENT\)/);
    assert.ok(w.state.maxInFlight > 1, "the reads did run together");
    assert.equal(w.state.inFlight, 0, "no read outlives the refusal");
    const launch = w.state.log.indexOf("launch");
    for (const p of who) for (const key of [tombstoneObject(p.storeId), keyObject(p.storeId)]) {
      const end = w.state.log.indexOf(`end get ${key}`);
      assert.ok(end >= 0 && end < launch, "every store's two reads were back before the launch");
    }
    assert.equal(w.state.log.some((l) => /^start (put|delete)/.test(l)), false, "nothing written to the bucket");
    // The first retry would come after 1 s: the refusal stopped the sidecar.
    await sleep(1300);
    assert.equal(w.state.log.filter((l) => l === "launch").length, 1);
    await second.close();
    const third = app(w.store, wrapper);
    await third.start();
    for (const p of who) assert.equal(third.accounts.person(p.personId)!.state, "active");
    assert.equal(third.keys!.storeIds().length, who.length + 1, "every store's key, and control's");
  });

  test("a failed read and a Litestream that can't be started: the read's error, and no launch at all", async () => {
    const w = watched();
    const wrapper = new EnvKeyWrapper(new Map([["v1", randomBytes(32)]]), "v1");
    const first = app(w.store, wrapper);
    await first.start();
    const who = await people(first, 20);
    await first.close();
    w.state.failGet.set(keyObject(who[5]!.storeId), new Error("the bucket didn't answer"));
    w.state.log.length = 0;
    const second = app(w.store, wrapper, [], noLitestream(w.state.log));
    await assert.rejects(second.start(), /the bucket didn't answer/);
    assert.equal(w.state.inFlight, 0);
    assert.equal(w.state.log.includes("launch"), false);
  });
});
