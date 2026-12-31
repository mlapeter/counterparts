/**
 * AN ERASE ALSO CLEARS THE SAVED TEXT'S HASH (2026-12-23). The authored door writes one `gate.deposit` row per save
 * with a hash of the text beside the memory's id. The row, its id and its counts stay after an erase; the hash goes.
 *
 * Through the real doors: `counterparts note` and `remove --confirm`; `remember`'s `remove` and the worker's run;
 * `delete_memory` and the hold's sweep. Read back as bytes: the database, its `-wal`, the word index, a fresh copy.
 *
 * Hermetic: one temp directory per test, removed after. Every word is invented.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { run } from "../src/adapters/cli/index.js";
import type { Io } from "../src/adapters/cli/index.js";
import { sweepHeldRemovals } from "../src/adapters/cli/removal.js";
import { runOnce } from "../src/adapters/claude-code/bin/runner.js";
import { CLAUDE_AI_HOST } from "../src/adapters/hosts.js";
import { openServer } from "../src/adapters/mcp/index.js";
import type { McpServer } from "../src/adapters/mcp/index.js";
import type { SpawnPlan } from "../src/adapters/spawn.js";
import { GATE_DEPOSIT_EVENT } from "../src/core/counterpart-events.js";
import { DEPOSIT_EVENT } from "../src/core/store/operational.js";
import { REMOVAL_HOLD_MS, Store, hashText, paths } from "../src/core/store/index.js";

const SCOPE = "/work/hashes";
const SESSION = "44444444-4444-4444-8444-444444444444";
const GOES = "Tobrin keeps the lantern oil under the third stair.";
const STAYS = "Tobrin paints the gate green every other spring.";

let root: string;
let dir: string;
const servers: { close(): void }[] = [];

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "counterparts-erase-hash-")));
  dir = join(root, "store");
});
afterEach(() => {
  shut();
  rmSync(root, { recursive: true, force: true });
});

function shut(): void {
  for (const c of servers.splice(0)) c.close();
}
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
  servers.push(s.counterpart);
  return s;
}
const sc = (r: { structuredContent?: Record<string, unknown> }): Record<string, unknown> => r.structuredContent ?? {};
async function save(s: McpServer, words: string, more: Record<string, unknown> = {}): Promise<string> {
  const r = sc(await s.call("remember", { text: words, ...more }));
  expect(r["stored"]).toBe(true);
  return String(r["id"]);
}
async function cli(args: string[], answer?: string): Promise<string> {
  const out: string[] = [];
  const io: Io = { out: (l) => out.push(l), err: (l) => out.push(l), ...(answer === undefined ? {} : { prompt: async () => answer }) };
  expect(await run([...args, "--dir", dir], { io })).toBe(0);
  return out.join("\n");
}
function files(at: string): string[] {
  return readdirSync(at).flatMap((n) => (statSync(join(at, n)).isDirectory() ? files(join(at, n)) : [join(at, n)]));
}
/** The database files under `at` (each with its `-wal`) that hold a hash of `words`, as saved or folded. */
function holding(at: string, words: string): string[] {
  const needles = [hashText(words), hashText(words.toLowerCase().replace(/\s+/g, " ").trim())];
  return files(at)
    .filter((f) => f.includes(".sqlite"))
    .filter((f) => needles.some((h) => readFileSync(f).includes(h)));
}
async function freshCopyHolds(words: string): Promise<boolean> {
  const out = join(root, `copy-${String(Math.random()).slice(2)}`);
  await cli(["backup", "--out", out]);
  expect(files(out).some((f) => f.endsWith(".sqlite"))).toBe(true);
  return holding(out, words).length > 0;
}
interface Deposit {
  readonly seq: number;
  readonly ref: string | null;
  readonly p: Record<string, unknown>;
}
function deposits(s: Store, id: string | null): Deposit[] {
  return s
    .eventLog({ name: GATE_DEPOSIT_EVENT, limit: 1000 })
    .map((r) => ({ seq: r.seq, ref: r.ref, p: JSON.parse(r.payload ?? "{}") as Record<string, unknown> }))
    .filter((d) => d.p["memoryId"] === id);
}
function peek<T>(f: (s: Store) => T): T {
  const s = Store.open({ dir, observer: true });
  try {
    return f(s);
  } finally {
    s.close();
  }
}
/** The row as it should read after: everything it held, without the hash. */
const cleared = (d: Deposit): Deposit => ({ ...d, ref: null, p: { ...d.p, contentHash: null } });

describe("an erase clears the saved text's hash, through every door that erases", () => {
  test("the store's spelling of the row's name is the core's", () => {
    expect(DEPOSIT_EVENT).toBe(GATE_DEPOSIT_EVENT);
  });

  test("the console: note, then remove --confirm", async () => {
    Store.open({ dir }).close();
    const id = /mem_[0-9a-f]+/.exec(await cli(["note", GOES]))![0];
    const other = /mem_[0-9a-f]+/.exec(await cli(["note", STAYS]))![0];
    // Not vacuous: before the erase the row, the files and a copy all hold it.
    const before = peek((s) => deposits(s, id));
    expect(before.map((d) => d.ref)).toEqual([hashText(GOES)]);
    expect(holding(dir, GOES)).not.toEqual([]);
    expect(await freshCopyHolds(GOES)).toBe(true);
    const others = peek((s) => deposits(s, other));

    const planned = await cli(["remove", id]);
    const said = await cli(["remove", id, "--confirm"], id);
    expect(holding(dir, GOES)).toEqual([]);
    expect(await freshCopyHolds(GOES)).toBe(false);
    expect(peek((s) => deposits(s, id))).toEqual(before.map(cleared));
    expect(peek((s) => deposits(s, other))).toEqual(others);
    expect(others[0]?.ref).toBe(hashText(STAYS));

    // The report says what was cleared, and names the files that still keep a hash.
    expect(said).toContain("operational.events.deposit(1, tombstoned)");
    expect(said).toContain("unchased (dark via the deny-list, never silently dropped): nothing");
    for (const out of [planned, said]) {
      expect(out).toMatch(/spans hashes: proposals\.jsonl, coverage\.jsonl, consumed\.jsonl under spans\/[0-9a-f]{12}\/ keep a hash of this memory's words, not the words, so that a late write-up in the same folder/);
      expect(out).not.toContain(hashText(GOES));
    }
    const kept = files(join(dir, "spans")).filter((f) => readFileSync(f, "utf8").includes(hashText(GOES))).map((f) => f.split("/").pop());
    expect(kept.sort()).toEqual(["consumed.jsonl", "coverage.jsonl", "proposals.jsonl"]);
  });

  test("in chat, then the worker: held keeps the row whole, undo leaves it, the erase after 24 hours clears it", async () => {
    let s = server();
    const id = await save(s, GOES);
    const before = deposits(s.counterpart.store, id);
    const remove = async (undo = false): Promise<Record<string, unknown>> => {
      await s.call("recall", undo ? { handle: "deleted" } : { ids: [id] });
      return sc(await s.call("remember", { remove: { id, ...(undo ? { undo: true } : {}) } }))["remove"] as Record<string, unknown>;
    };
    expect((await remove())["reason"]).toBe("held");
    expect(deposits(s.counterpart.store, id)).toEqual(before);
    expect((await remove(true))["reason"]).toBe("released");
    expect(s.counterpart.store.readProse(id).body).toBe(GOES);
    expect(deposits(s.counterpart.store, id)).toEqual(before);
    expect((await remove())["reason"]).toBe("held");
    const at = s.counterpart.store.pendingHolds()[0]!.at;
    shut();

    const config = { dataDir: dir, injectionBudgetBytes: 9000, snapshots: { daily: false } };
    await runOnce({ config, embedder: null, build: null, now: () => at + REMOVAL_HOLD_MS - 60_000 });
    expect(peek((x) => deposits(x, id))).toEqual(before);
    await runOnce({ config, embedder: null, build: null, now: () => at + REMOVAL_HOLD_MS + 60_000 });
    expect(peek((x) => x.row(id)?.body)).toBe("");
    expect(peek((x) => deposits(x, id))).toEqual(before.map(cleared));
    expect(holding(dir, GOES)).toEqual([]);
    expect(await freshCopyHolds(GOES)).toBe(false);

    // A late write-up of the same words is still a repeat; the person saying them again is not.
    s = server();
    const scope = (s as unknown as { scope: string }).scope;
    const late = await s.counterpart.submitSessionEnd({ content: GOES, kind: "fact" }, { session: SESSION, scope, writeUp: { session: "55555555-5555-4555-8555-555555555555", happenedOn: null } });
    expect(late.reason).toBe("duplicate-content");
    expect(await save(s, GOES)).not.toBe(id);
  });

  test("claude.ai: delete_memory, then the sweep, with the server still open; a second memory in the same words keeps its own row", async () => {
    const s = server(CLAUDE_AI_HOST);
    const store = s.counterpart.store;
    const id = await save(s, GOES);
    await s.call("recall", { ids: [id] });
    expect(sc(await s.call("delete_memory", { id }))["ok"]).toBe(true);
    const again = await save(s, GOES);
    const rows = deposits(store, again);
    const swept = sweepHeldRemovals(store, { now: store.now() + REMOVAL_HOLD_MS + 1 });
    expect(swept.erased).toEqual([{ id, unchased: 0 }]);
    expect(deposits(store, id).map((d) => [d.ref, d.p["contentHash"], d.p["accepted"]])).toEqual([[null, null, 1]]);
    expect(deposits(store, again)).toEqual(rows);
    expect(rows[0]?.ref).toBe(hashText(GOES));
    // The second one goes as well: nothing in the database matches, with this server's handle open.
    await s.call("recall", { ids: [again] });
    expect(sc(await s.call("delete_memory", { id: again }))["ok"]).toBe(true);
    sweepHeldRemovals(store, { now: store.now() + REMOVAL_HOLD_MS + 1 });
    expect(existsSync(paths.operational(dir))).toBe(true);
    expect(holding(dir, GOES)).toEqual([]);
  });

  test("changed in place since: the older version's hash goes too, and a try that named no memory", async () => {
    const s = server();
    const store = s.counterpart.store;
    const id = await save(s, GOES);
    const now = "Tobrin moved the lantern oil to the woodshed.";
    store.revise(id, { body: now, reason: "test" });
    expect(store.row(id)?.content_hash).toBe(hashText(now));
    expect(store.versions(id)).toHaveLength(1);
    const p = deposits(store, id)[0]!.p;
    // What a failed try leaves: the gate's row with no memory in it. One in these words, one in others.
    for (const words of [GOES, now, STAYS]) store.appendEvent({ name: GATE_DEPOSIT_EVENT, day: 0, ref: hashText(words), payload: { ...p, memoryId: null, contentHash: hashText(words) } });
    shut();
    const said = await cli(["remove", id, "--confirm"], id);
    expect(said).toContain("operational.events.deposit(3, tombstoned)");
    expect(holding(dir, GOES)).toEqual([]);
    expect(holding(dir, now)).toEqual([]);
    expect(peek((x) => deposits(x, null).map((d) => d.ref))).toEqual(expect.arrayContaining([null, null, hashText(STAYS)]));
  });

  test("an update is a memory of its own: erasing the newer one leaves the older one's row", async () => {
    const s = server();
    const older = await save(s, GOES);
    const newer = await save(s, "Tobrin's lantern oil is under the fourth stair now.", { updates: older });
    shut();
    await cli(["remove", newer, "--confirm"], newer);
    expect(peek((x) => deposits(x, older)[0]?.ref)).toBe(hashText(GOES));
    expect(peek((x) => deposits(x, newer)[0]?.ref)).toBeNull();
  });
});
