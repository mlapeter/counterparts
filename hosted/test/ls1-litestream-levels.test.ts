/**
 * LS1 (2026-12-16): both generated Litestream configurations (the sidecar's
 * and migrate-keys' re-key one) carry the compaction levels (L1 at 5 minutes)
 * and the metrics address on loopback; and `litestream-ops` prints aggregates
 * only, never a database path or a store id.
 */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { Backups, CONTROL_KEY_ID, METRICS_ADDR } from "../src/backup.js";
import { localMetrics, memoryObjectStore } from "../src/egress.js";
import type { KeyStore } from "../src/keys.js";
import { METRICS_URL, litestreamOpsCommand, summarizeMetrics } from "../src/litestream-ops.js";
import { tenantDir } from "../src/tenants.js";
import { RECOVERY, storeId, tempRoot } from "./helpers.js";

let tmp: { root: string; remove: () => void };
beforeEach(() => {
  tmp = tempRoot("ls1");
});
afterEach(() => tmp.remove());

const LEVELS = 'addr: "127.0.0.1:9090"\nlevels:\n  - interval: 5m\n  - interval: 5m\n  - interval: 1h\nl0-retention-check-interval: 5m\nsnapshot:\n  interval: 12h\n  retention: 12h\ndbs:\n';

/** Bun's own YAML parser where there is one (the bun run in CI); under Node the text assertions stand alone. */
const yamlParse = (globalThis as { Bun?: { YAML?: { parse: (s: string) => unknown } } }).Bun?.YAML?.parse;

function backups(id: string): Backups {
  // Only what the two generators read: the stores that have a key, and the store's key file (one without is left out).
  const dir = tenantDir(join(tmp.root, "tenants"), id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "litestream.key"), "k\n");
  const keys = { storeIds: () => [CONTROL_KEY_ID, id], replicaBase: () => null } as unknown as KeyStore;
  return new Backups({ dataRoot: tmp.root, keys, objects: memoryObjectStore(), sealer: RECOVERY.sealer, bucket: "bkt", endpoint: "https://acct.r2.cloudflarestorage.com", sidecar: null, liveStores: () => [id] });
}

describe("LS1: the levels and the metrics address in both generated configurations", () => {
  test("the sidecar's and the re-key's: L1 5m, L2 5m, L3 1h, addr on loopback, before dbs; never a bare :9090; the YAML parses", () => {
    const id = storeId();
    const b = backups(id);
    assert.equal(METRICS_ADDR, "127.0.0.1:9090");
    for (const [name, yml] of [
      ["config", b.config()],
      ["rekeyConfig", b.rekeyConfig("control/AAAAAAAAAAAAAAAAAAAAAA/")],
    ] as const) {
      assert.ok(yml.includes(`logging:\n  stderr: true\n${LEVELS}`), `${name}: the global blocks, in order, before dbs`);
      assert.equal((yml.match(/^levels:$/gm) ?? []).length, 1, `${name}: one levels block`);
      assert.equal((yml.match(/9090/g) ?? []).length, 1, `${name}: 9090 once, with its host`);
      assert.doesNotMatch(yml, /addr: "?:9090/, `${name}: never a bare port`);
      if (yamlParse !== undefined) {
        const doc = yamlParse(yml) as { addr: string; "l0-retention-check-interval": string; levels: { interval: string }[]; snapshot: { interval: string }; dbs: { path: string }[] };
        assert.equal(doc.addr, "127.0.0.1:9090");
        assert.equal(doc["l0-retention-check-interval"], "5m");
        assert.deepEqual(doc.levels, [{ interval: "5m" }, { interval: "5m" }, { interval: "1h" }]);
        assert.equal(doc.snapshot.interval, "12h");
        assert.ok(doc.dbs.length >= 2, `${name}: the databases still listed`);
      }
    }
    assert.ok(b.config().includes(id), "the store is in the sidecar's");
  });
});

describe("LS1: litestream-ops prints aggregates only", () => {
  const tenant = "0123456789abcdef0123456789abcdef";
  const body = [
    "# HELP litestream_replica_operation_total The number of replica operations performed",
    "# TYPE litestream_replica_operation_total counter",
    'litestream_replica_operation_total{operation="PUT",replica_type="s3"} 1200',
    'litestream_replica_operation_total{operation="DELETE",replica_type="s3"} 300',
    'litestream_replica_operation_errors_total{code="AccessDenied",operation="PUT",replica_type="s3"} 2',
    `litestream_db_size{db="/data/tenants/${tenant}/store/counterparts.sqlite"} 4096`,
    'litestream_db_size{db="/data/control/accounts.sqlite"} 8192',
    `litestream_sync_count{db="/data/tenants/${tenant}/store/counterparts.sqlite"} 40`,
    'litestream_sync_count{db="/data/control/accounts.sqlite"} 60',
    `litestream_l0_retention_files_total{db="counterparts.sqlite",status="eligible"} 1`,
    `litestream_wal_size{db="/data/tenants/${tenant}/store/counterparts.sqlite"} 0`,
    "process_start_time_seconds 1000000",
    "",
  ].join("\n");

  test("PUT/DELETE summed, per day over the uptime, the databases counted; no path, no store id; LIST said to be uncounted", () => {
    const out = summarizeMetrics(body, 1000000 + 43_200);
    assert.ok(!out.includes(tenant), "no store id");
    assert.ok(!out.includes("/data"), "no path");
    assert.ok(!out.includes("counterparts.sqlite") && !out.includes("accounts"), "no database name");
    assert.match(out, /^sidecar uptime: 12h 0m /m);
    assert.match(out, /^databases replicated: 2$/m);
    assert.match(out, /^syncs \(all databases\): 100$/m);
    assert.match(out, /^PUT: 1,200, 2,400\/day \(errors: 2\)$/m);
    assert.match(out, /^DELETE: 300, 600\/day$/m);
    assert.match(out, /^LIST: not counted .*R2's Class A graph.* up to 1,152\/day for 2 databases$/m);
  });

  test("a LIST counter, if a later Litestream exports one, is printed; an odd operation label is never echoed", () => {
    const out = summarizeMetrics(`${body}litestream_replica_operation_total{operation="LIST",replica_type="s3"} 50\nlitestream_replica_operation_total{operation="/data/tenants/${tenant}",replica_type="s3"} 1\n`, 1000000 + 86_400);
    assert.match(out, /^LIST: 50, 50\/day$/m);
    assert.match(out, /^other: 1, 1\/day$/m);
    assert.ok(!out.includes(tenant));
    assert.doesNotMatch(out, /not counted/);
  });

  test("the command reads loopback only, and a failure never echoes the body", async () => {
    let asked = "";
    const ok = await litestreamOpsCommand(async (u) => {
      asked = u;
      return new Response(body);
    }, () => 1000000 + 3600);
    assert.equal(asked, "http://127.0.0.1:9090/metrics");
    assert.equal(METRICS_URL, asked);
    assert.ok("text" in ok && ok.text.includes("PUT: 1,200"));
    const bad = await litestreamOpsCommand(async () => new Response(body, { status: 500 }));
    assert.ok("refusal" in bad && !bad.refusal.includes(tenant) && /500/.test(bad.refusal));
    const down = await litestreamOpsCommand(async () => {
      throw new Error(`connect ECONNREFUSED /data/tenants/${tenant}`);
    });
    assert.ok("refusal" in down && !down.refusal.includes(tenant));
  });
});

describe("LS1: the metrics egress is loopback only", () => {
  test("localMetrics refuses any host but 127.0.0.1 before a connection, and asks the loopback URL with no redirect", async () => {
    let calls = 0;
    const spy = (async (_u: string, init?: RequestInit) => {
      calls++;
      assert.equal(init?.redirect, "error");
      return new Response("");
    }) as unknown as typeof fetch;
    for (const u of ["http://0.0.0.0:9090/metrics", "http://localhost.example.com:9090/metrics", "http://10.0.0.1:9090/metrics"]) {
      await assert.rejects(localMetrics(u, spy), /loopback/);
    }
    assert.equal(calls, 0);
    await localMetrics(METRICS_URL, spy);
    assert.equal(calls, 1);
  });
});

