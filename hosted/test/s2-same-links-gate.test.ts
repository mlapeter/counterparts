/**
 * S2 (2026-12-20): "same as" links are OFF on hosted unless `HOSTED_SAME_LINKS=1`
 * (`TenantsOptions.sameLinks`). With the setting unset, a hosted store's night
 * skips the whole `links` phase and a relay (`relayedFrom`) keeps its provenance
 * in meta but lays no link at birth: the store holds no `derivations` row with a
 * `same:*` how. Turned on, the same writes link (so the off case is not vacuous).
 * The setting reaches the worker's night through the store's `config.json`.
 *
 * Hermetic: a temp root per test, removed after; a stub spawner (no worker runs);
 * every word is invented.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";

import type { McpServer } from "../../src/adapters/mcp/index.js";
import { openDb } from "../../src/core/store/db.js";
import { DATABASE_FILE } from "../../src/core/store/paths.js";
import { RELAYED_FROM_META_KEY } from "../../src/core/types.js";
import { Tenants, tenantDir } from "../src/tenants.js";
import type { SharedEmbedder } from "../src/tenants.js";
import { storeId, tempRoot } from "./helpers.js";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];

beforeEach(() => {
  tmp = tempRoot("s2-same-links");
});

afterEach(async () => {
  for (const c of closers.splice(0).reverse()) {
    try {
      await c();
    } catch {
      /* already closed */
    }
  }
  tmp.remove();
});

/** A bag-of-words embedder: near-copies are near in meaning, so the night nominates them. */
const DIM = 96;
function bow(text: string): number[] {
  const v = new Array<number>(DIM).fill(0);
  for (const w of text.toLowerCase().match(/[a-z0-9]+/g) ?? []) {
    let h = 2166136261;
    for (let i = 0; i < w.length; i += 1) h = Math.imul(h ^ w.charCodeAt(i), 16777619) >>> 0;
    v[h % DIM] = (v[h % DIM] ?? 0) + 1;
  }
  return v;
}
const embedder = {
  embed: Object.assign((t: string): number[] | null => bow(t), { identity: { model: "test-bow", dim: DIM, rebuild: "inline" as const } }),
  vector: async (t: string): Promise<number[] | null> => bow(t),
} as unknown as SharedEmbedder;

function sameRows(root: string, id: string): number {
  const db = openDb(join(tenantDir(root, id), "store", DATABASE_FILE));
  try {
    return db.get<{ n: number }>("SELECT COUNT(*) AS n FROM derivations WHERE how LIKE 'same:%'")?.n ?? -1;
  } finally {
    db.close();
  }
}

async function dayOfCopies(sameLinks: boolean | undefined): Promise<{ root: string; id: string; relay: string; linked: number }> {
  const root = join(tmp.root, `tenants-${String(sameLinks)}`);
  const tenants = new Tenants({ root, embedder, spawner: () => ({ pid: 4242 }), ...(sameLinks === undefined ? {} : { sameLinks }) });
  closers.push(() => tenants.closeAll());
  const id = storeId();
  const out = await tenants.withTenant(id, { timeZone: "UTC" }, async (_t, server: McpServer) => {
    const cp = server.counterpart;
    const scope = "/scope/hosted";
    // A relay told at birth, and two near-copies two seats wrote, for the night.
    const orig = await cp.submitJot({ content: "The zqferry leaves at 7:40 from pier two.", kind: "fact" }, { session: "sess_seat_a", scope });
    const relay = await cp.submitJot({ content: "Relayed by seat A: the zqferry leaves at 7:40 from pier two.", kind: "fact" }, { session: "sess_seat_b", scope, relayedFrom: String(orig.memoryId) });
    await cp.submitJot({ content: "The zqboiler service visit is confirmed for Friday at 9:30.", kind: "fact" }, { session: "sess_seat_a", scope });
    await cp.submitJot({ content: "The zqboiler service visit is confirmed for Friday at 9:30, per the plumber.", kind: "fact" }, { session: "sess_seat_b", scope });
    const report = await cp.sessionEnd({ date: cp.store.today(), budgetBytes: 9_000, session: "sess_seat_b" });
    const phase = report.cycle?.phases.find((p) => p.phase === "links");
    if (sameLinks !== true) assert.equal(phase?.status, "did-not-run");
    const meta = JSON.parse(cp.store.row(String(relay.memoryId))?.meta ?? "{}") as Record<string, unknown>;
    assert.equal(meta[RELAYED_FROM_META_KEY], orig.memoryId, "the relay keeps where it came from");
    return { relay: String(relay.memoryId), linked: report.cycle?.linked?.length ?? 0 };
  });
  return { root, id, ...out };
}

test("hosted, the setting unset: the night skips the links phase, a relay lays no link, no same:* row is written", async () => {
  const r = await dayOfCopies(undefined);
  assert.equal(r.linked, 0);
  assert.equal(sameRows(r.root, r.id), 0);
  // The worker's night reads the same setting from the store's config.json.
  const config = JSON.parse(readFileSync(join(tenantDir(r.root, r.id), "config.json"), "utf8")) as Record<string, unknown>;
  assert.equal(config["sameLinks"], "off");
});

test("hosted, HOSTED_SAME_LINKS=1 (sameLinks: true): the same day links, at birth and at night", async () => {
  const r = await dayOfCopies(true);
  assert.ok(r.linked >= 1, "the night linked the near-copies");
  assert.ok(sameRows(r.root, r.id) >= 2, "the relay's link and the night's");
  const config = JSON.parse(readFileSync(join(tenantDir(r.root, r.id), "config.json"), "utf8")) as Record<string, unknown>;
  assert.equal(config["sameLinks"], "on");
});
