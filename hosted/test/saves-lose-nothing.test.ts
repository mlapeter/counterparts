/**
 * A SAVE LOSES NOTHING SAVED BEFORE IT, over the real `/mcp` (2026-12-26): a
 * handoff written again and a reminder moved, cancelled or done, read back by
 * id after the versions that once held them are gone. This is what lets
 * `remember` and `session_end` be listed as not destructive.
 */
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import type { McpServer } from "../../src/adapters/mcp/index.js";
import { DEFAULT_RETENTION_DAYS } from "../../src/core/store/operational.js";
import { rpc, tempRoot } from "./helpers.js";
import { bearer, connect, rig } from "./oauth-rig.js";

const DAY = 86_400_000;
type Json = Record<string, unknown>;

test("past the version cutoff, every earlier handoff and every old date still opens by id", async () => {
  const tmp = tempRoot("saves");
  let now = Date.parse("2026-03-03T17:00:00Z");
  const r = await rig(tmp.root, { storeClock: () => ++now });
  try {
    const me = await connect(r, { email: "dana@example.com" });
    const call = async (name: string, args: Json = {}): Promise<Json> => {
      now += 60_000;
      const a = await rpc(`${r.origin}/mcp`, "tools/call", { name, arguments: args }, bearer(me.access));
      return (a.body["result"] as { structuredContent: Json }).structuredContent;
    };
    const inside = <T>(fn: (s: McpServer) => T): Promise<T> =>
      (r.app as unknown as { tenants: { withTenant: (id: string, o: object, f: (t: unknown, s: McpServer) => Promise<T>) => Promise<T> } }).tenants.withTenant(readdirSync(join(tmp.root, "data", "tenants"))[0] as string, {}, async (_t, s) => fn(s));
    const read = async (id: string): Promise<{ excerpt: string; standing?: string }> => ((await call("recall", { ids: [id] }))["memories"] as { excerpt: string; standing?: string }[])[0]!;

    const session = String((await call("wake"))["session"]);
    const texts = ["Next: the blue folder has the code word MARIGOLD.", "Next: the garden gate needs a hinge.", "Next: paint the gate once it hangs."];
    let handoff = "";
    for (const text of texts) handoff = String(((await call("session_end", { session, handoff: text }))["handoff"] as Json)["id"]);
    const dated = async (text: string, eventDate: string, sent: Json): Promise<string> => {
      const id = String((await call("remember", { session, text, eventDate, remind: "plain" }))["id"]);
      assert.equal((await call("remember", { session, text: `${text} That has changed since.`, updates: id, ...sent }))["stored"], true);
      return id;
    };
    const moved = await dated("Call the roof inspector about the north side.", "2026-03-20", { eventDate: "2026-03-27" });
    const cancelled = await dated("Fire the blue bowls in the pottery kiln.", "2026-03-21", { eventDate: "none" });
    const done = await dated("Tar the rowing boat before it goes out.", "2026-03-22", { status: "done" });

    await inside(async (s) => {
      for (let i = 0; i < DEFAULT_RETENTION_DAYS + 5; i++) {
        now += DAY;
        s.counterpart.store.advanceClock(s.counterpart.store.today());
      }
      assert.ok(s.counterpart.store.pruneSupersededVersions().pruned > 0);
    });

    let id: string | undefined = handoff;
    for (const text of [...texts].reverse()) {
      const m = await read(id as string);
      assert.equal(m.excerpt, text);
      id = /the version before this one: (sch_\w+)/.exec(m.standing ?? "")?.[1];
    }
    assert.equal(id, undefined);
    assert.match((await read(moved)).standing ?? "", /its date was 2026-03-20: moved to another date/);
    assert.match((await read(cancelled)).standing ?? "", /its date was 2026-03-21: cancelled/);
    assert.match((await read(done)).standing ?? "", /its date was 2026-03-22: done/);
    const due = JSON.stringify(await call("recall", { handle: "coming up" }));
    for (const old of [moved, cancelled, done]) assert.ok(!due.includes(old));
  } finally {
    await r.close();
    tmp.remove();
  }
});
