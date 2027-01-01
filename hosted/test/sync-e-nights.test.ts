/**
 * A NIGHT AND THE ONLINE MEMORY (`src/core/sync/nights.ts`, builder E): it asks for its night in the account's log beside
 * it, in the same words as a laptop, and either one has it. The real log over a real store, the memory server's own
 * `dream`. Invented words only. Hermetic.
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, test } from "node:test";

import { openServer } from "../../src/adapters/mcp/index.js";
import { syncRound } from "../../src/adapters/sync/round.js";
import { nightsAfter, nightsBefore } from "../../src/core/sync/nights.js";
import { computer } from "../../test/sync-d-fixture.js";
import type { Computer } from "../../test/sync-d-fixture.js";
import { settle } from "../src/sync-copy.js";
import { StoreLog } from "../src/sync-log.js";
import { tempRoot } from "./helpers.js";

const DAYS = ["2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01"];
const TWICE = ["The kiln must cool two hours before anyone opens it.", "Nobody opens the kiln until it has cooled for two hours."] as const;
const ONE = "The kiln cools for two hours before anyone opens it.";
type Server = ReturnType<typeof openServer>;

interface World {
  readonly online: Server;
  readonly laptop: Computer;
  turn(): Promise<void>;
  round(): Promise<void>;
  dream(s: Server, args: Record<string, unknown>): Promise<Record<string, unknown>>;
  /** A whole dream that merges the two. */
  night(s: Server, ids: readonly string[]): Promise<void>;
  merged(s: Server): string[];
}

async function world(run: (w: World) => Promise<void>): Promise<void> {
  const { root, remove } = tempRoot("sync-e-nights");
  const now = Date.UTC(2026, 11, 1, 12);
  const dir = join(root, "online");
  const servers: Server[] = [];
  const online: Server = openServer({ dir, session: "sess_online", scope: "claude-ai:home", storeNow: () => now, timeZone: "UTC", syncLog: new StoreLog(() => servers[0]!.counterpart.store) });
  servers.push(online);
  const log = new StoreLog(online.counterpart.store);
  assert.ok(log.register({ computer: "cmp_laptop", name: "laptop", level: 1 }) !== null);
  const laptop = await computer(root, "laptop", log, now);
  for (const s of [online, laptop.server]) for (const d of DAYS) s.counterpart.store.advanceClock(d);
  const dream = async (s: Server, args: Record<string, unknown>): Promise<Record<string, unknown>> => (await s.call("dream", args)).structuredContent;
  try {
    await run({
      online,
      laptop,
      dream,
      turn: async () => {
        await nightsBefore(online.counterpart.store, log);
        await settle(online.counterpart.store);
        if (await nightsAfter(online.counterpart.store, log)) await settle(online.counterpart.store);
      },
      round: async () => assert.equal((await syncRound(laptop.store, () => log)).stopped, null),
      night: async (s, ids) => {
        const d = String((await dream(s, { phase: "begin" }))["dream"]);
        assert.match(d, /^drm_/);
        await dream(s, { phase: "propose", dream: d, changes: [{ action: "merge", ids, text: ONE }] });
        await dream(s, { phase: "journal", dream: d, title: "The kiln", text: "The two warnings were one." });
      },
      merged: (s) => s.counterpart.store.list({ type: "memory" }).filter((id) => s.counterpart.store.readProse(id).body === ONE),
    });
  } finally {
    laptop.server.counterpart.close();
    online.counterpart.close();
    remove();
  }
}
async function lived(w: World): Promise<string[]> {
  const ids: string[] = [];
  for (const text of TWICE) ids.push(String((await w.laptop.remember({ text }))["id"]));
  await w.round();
  await w.turn();
  return ids;
}

describe("the online memory's night", () => {
  test("it has its answer at once, and the laptop gets the whole night and dreams none", () =>
    world(async (w) => {
      const ids = await lived(w);
      await w.night(w.online, ids);
      await w.turn();
      await w.dream(w.laptop.server, { phase: "begin" });
      await w.round();
      assert.equal(w.merged(w.laptop.server).length, 1);
      assert.deepEqual(w.merged(w.laptop.server), w.merged(w.online));
      assert.match(String((await w.dream(w.laptop.server, { phase: "begin" }))["reason"]), /elsewhere|dreamed-today/);
    }));

  test("the laptop asked first: the online memory is told so at once, and has that night when it is done", () =>
    world(async (w) => {
      const ids = await lived(w);
      await w.dream(w.laptop.server, { phase: "begin" });
      await w.round();
      assert.equal((await w.dream(w.online, { phase: "begin" }))["reason"], "elsewhere");
      await w.night(w.laptop.server, ids);
      await w.round();
      await w.turn();
      assert.equal(w.merged(w.online).length, 1);
      assert.deepEqual(w.merged(w.online), w.merged(w.laptop.server));
      assert.equal(w.online.counterpart.store.dreams({ limit: 1 })[0]?.title, "The kiln");
    }));
});
