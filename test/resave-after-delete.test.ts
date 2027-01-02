/**
 * 1c (2026-12-16): SAID AGAIN AFTER A DELETE, KEPT AGAIN.
 *
 * The content ledger refused a write whose words matched any accepted proposal,
 * so a memory deleted in chat (held, then erased) blocked the same words
 * forever. Now a prior whose memory is on the deny list is no repeat for an
 * awake write. An archived memory still is, and so is a mint that failed (no
 * row is not "deleted"). Except one that was FORGOTTEN, since 2027-01-02: "its
 * words are still in memory" was the reason here, and it holds where something
 * newer stands in for the memory, not for a pruned one, which no search
 * reaches. That one comes back (`said-again-after-forgotten.test.ts`). A write-up still
 * treats the deleted words as said: a night never brings back what was erased.
 *
 * Through the real doors: `remember` (local) and `delete_memory` (claude.ai),
 * the hold sweep's own erase, the night's cycle. Hermetic: one temp dir per test.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sweepHeldRemovals } from "../src/adapters/cli/removal.js";
import { CLAUDE_AI_HOST } from "../src/adapters/hosts.js";
import { openServer } from "../src/adapters/mcp/index.js";
import type { McpServer } from "../src/adapters/mcp/index.js";
import type { SpawnPlan } from "../src/adapters/spawn.js";
import { runCycle } from "../src/core/sleep/index.js";
import { REMOVAL_HOLD_MS } from "../src/core/store/index.js";

const SCOPE = "/work/resave";
const SESSION = "22222222-2222-4222-8222-222222222222";
const NOTE = "The spare key to the boathouse hangs behind the tide chart in the mudroom.";

let root: string;
let dir: string;
const open: { close(): void }[] = [];

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "counterparts-resave-")));
  dir = join(root, "store");
});

afterEach(() => {
  for (const c of open.splice(0)) {
    try {
      c.close();
    } catch {
      /* already closed */
    }
  }
  rmSync(root, { recursive: true, force: true });
});

function server(host?: string): McpServer {
  const s = openServer({
    dir,
    env: {},
    scope: SCOPE,
    session: SESSION,
    ...(host === undefined ? {} : { host }),
    lifecycle: { spawner: (_plan: SpawnPlan) => ({ pid: 4242 }) },
    manifestVersion: () => null,
  });
  open.push(s.counterpart);
  return s;
}

const sc = (r: { structuredContent?: Record<string, unknown> }): Record<string, unknown> => r.structuredContent ?? {};
/** A delete from chat needs the memory shown in this conversation first. */
async function shownThenRemoved(s: McpServer, id: string, tool: "remember" | "delete_memory" = "remember"): Promise<Record<string, unknown>> {
  await s.call("recall", { ids: [id] });
  return sc(tool === "remember" ? await s.call("remember", { remove: { id } }) : await s.call("delete_memory", { id }));
}
const live = (s: McpServer): string[] => s.counterpart.store.list({ type: "memory" }).filter((id) => s.counterpart.store.row(id)?.body === NOTE);

describe("re-saving words after deleting them", () => {
  test("local: remember, remove, remember the same words — stored as a new memory, not a duplicate", async () => {
    const s = server();
    const first = String(sc(await s.call("remember", { text: NOTE }))["id"]);
    const removed = await shownThenRemoved(s, first);
    expect((removed["remove"] as Record<string, unknown>)["ok"]).toBe(true);
    const again = sc(await s.call("remember", { text: NOTE }));
    expect(again["reason"]).not.toBe("duplicate-content");
    expect(again["stored"]).toBe(true);
    expect(again["id"]).not.toBe(first);
    // And a third send, with the new one standing, is a repeat as ever.
    expect(sc(await s.call("remember", { text: NOTE }))["reason"]).toBe("duplicate-content");
  });

  test("claude.ai: remember, delete_memory, remember — stored", async () => {
    const s = server(CLAUDE_AI_HOST);
    const first = String(sc(await s.call("remember", { text: NOTE }))["id"]);
    const del = await shownThenRemoved(s, first, "delete_memory");
    expect(del["ok"]).toBe(true);
    const again = sc(await s.call("remember", { text: NOTE }));
    expect(again["reason"]).not.toBe("duplicate-content");
    expect(again["stored"]).toBe(true);
    expect(again["id"]).not.toBe(first);
  });

  test("after the hold's erase: the sweep erases it, then the same words are stored", async () => {
    const s = server();
    const first = String(sc(await s.call("remember", { text: NOTE }))["id"]);
    expect((await shownThenRemoved(s, first))["remove"]).toMatchObject({ ok: true });
    const swept = sweepHeldRemovals(s.counterpart.store, { now: s.counterpart.store.now() + REMOVAL_HOLD_MS + 1 });
    expect(swept.erased.map((e) => e.id)).toEqual([first]);
    // The tombstone keeps its lineage: that is how the deny side finds the proposal.
    expect(s.counterpart.store.row(first)?.origin_ref).not.toBeNull();
    const again = sc(await s.call("remember", { text: NOTE }));
    expect(again["stored"]).toBe(true);
    expect(live(s)).toEqual([String(again["id"])]);
  });

  test("the re-save survives: held, re-saved, a night, then the hold's erase — the new one stands and recall finds it", async () => {
    const s = server();
    const first = String(sc(await s.call("remember", { text: NOTE }))["id"]);
    expect((await shownThenRemoved(s, first))["remove"]).toMatchObject({ ok: true });
    const second = String(sc(await s.call("remember", { text: NOTE }))["id"]);
    expect(second).not.toBe(first);
    runCycle({ store: s.counterpart.store, date: s.counterpart.store.today() });
    sweepHeldRemovals(s.counterpart.store, { now: s.counterpart.store.now() + REMOVAL_HOLD_MS + 1 });
    const row = s.counterpart.store.row(second);
    expect(row?.archived).toBe(0);
    expect(row?.body).toBe(NOTE);
    expect(s.counterpart.store.deniedIds()).not.toContain(second);
    const answer = String(sc(await s.call("recall", { question: "where is the boathouse spare key", mode: "facts" }))["answer"]);
    expect(answer).toContain(second);
    expect(answer).toContain("tide chart");
  });

  test("unchanged: a memory archived for another reason than being forgotten still answers duplicate-content", async () => {
    const s = server();
    const id = String(sc(await s.call("remember", { text: NOTE }))["id"]);
    s.counterpart.store.archive(id, "test");
    expect(sc(await s.call("remember", { text: NOTE }))["reason"]).toBe("duplicate-content");
  });

  test("a write-up still treats deleted words as said: only an awake write frees them", async () => {
    const s = server();
    const first = String(sc(await s.call("remember", { text: NOTE }))["id"]);
    expect((await shownThenRemoved(s, first))["remove"]).toMatchObject({ ok: true });
    // The server's own scope (it may canonicalize the folder it was given).
    const scope = (s as unknown as { scope: string }).scope;
    const night = await s.counterpart.submitSessionEnd({ content: NOTE, kind: "fact" }, { session: SESSION, scope, writeUp: { session: "33333333-3333-4333-8333-333333333333", happenedOn: null } });
    expect(night.reason).toBe("duplicate-content");
    const nightRun = await s.counterpart.submitJot({ content: NOTE, kind: "fact" }, { session: SESSION, scope, night: true });
    expect(nightRun.reason).toBe("duplicate-content");
  });
});
