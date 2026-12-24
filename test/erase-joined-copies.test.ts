/**
 * AN ERASE ALSO REMOVES EXACT COPIES JOINED TO THE MEMORY (2026-12-23). One sentence saved in two folders is joined by
 * the night: one stays, the other is archived with its words. Erasing the one that stays takes both, through every
 * door, with one 24-hour hold and one undo. A copy reworded or brought back since is another memory: named, and kept.
 *
 * Through the real doors: `remember`, the worker's own night, `remove --confirm`, `delete_memory`, the sweep.
 * Hermetic: one temp directory per test, removed after. Every word is invented.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { run } from "../src/adapters/cli/index.js";
import type { Io } from "../src/adapters/cli/index.js";
import { COPY_LEFT_WHY, planRemoval, sweepHeldRemovals } from "../src/adapters/cli/removal.js";
import { copiesLeftFindings } from "../src/adapters/claude-code/doctor.js";
import { runOnce } from "../src/adapters/claude-code/bin/runner.js";
import { CLAUDE_AI_HOST } from "../src/adapters/hosts.js";
import { openServer } from "../src/adapters/mcp/index.js";
import type { McpServer } from "../src/adapters/mcp/index.js";
import type { SpawnPlan } from "../src/adapters/spawn.js";
import { PERSON_CARD_PREFIX, cardRecord } from "../src/core/person-card.js";
import { supersede } from "../src/core/reconsolidation.js";
import { heldList, holdForRemoval, releaseHold } from "../src/core/removal-hold.js";
import { runDedup } from "../src/core/sleep/dedup.js";
import { MERGE_RECORD_PREFIX } from "../src/core/sleep/tunables.js";
import { COPIES_LEFT_CLEARED_KEY, EXACT_JOIN, JOINED_REASON, JOIN_RECORD_PREFIX, copiesLeftBehind, exactCopiesOf, otherWordsOf } from "../src/core/store/joined-copies.js";
import { REMOVAL_HOLD_MS, Store, hashText } from "../src/core/store/index.js";
import { MERGED_ARCHIVE_REASON, chaseRemoved } from "../src/core/store/owner-op-seam.js";

const WORDS = "Maribel stores the copper kettles behind the loft ladder.";
const MARK = "copper kettles";
const OTHER = "Maribel waters the ferns on alternate mornings.";
const A = "/work/one";
const B = "/work/two";
const C = "/work/three";
const NOTHING_LEFT = "unchased (dark via the deny-list, never silently dropped): nothing";

let root: string;
let dir: string;
let n = 0;
const open: { close(): void }[] = [];

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "counterparts-erase-joined-")));
  dir = join(root, "store");
});
afterEach(() => {
  shut();
  rmSync(root, { recursive: true, force: true });
});

function shut(): void {
  for (const c of open.splice(0)) c.close();
}
function server(scope: string, host?: string): McpServer {
  n += 1;
  const s = openServer({
    dir,
    env: {},
    scope,
    session: `${String(n).padStart(8, "0")}-4444-4444-8444-444444444444`,
    ...(host === undefined ? {} : { host }),
    lifecycle: { spawner: (_plan: SpawnPlan) => ({ pid: 4242 }) },
    manifestVersion: () => null,
  });
  open.push(s.counterpart);
  return s;
}
const sc = (r: { structuredContent?: Record<string, unknown> }): Record<string, unknown> => r.structuredContent ?? {};
async function save(scope: string, words: string): Promise<string> {
  const r = sc(await server(scope).call("remember", { text: words }));
  shut();
  expect(r["stored"]).toBe(true);
  return String(r["id"]);
}
const config = () => ({ dataDir: dir, injectionBudgetBytes: 9000, snapshots: { daily: false } });
async function worker(at: number): Promise<void> {
  await runOnce({ config: config(), embedder: null, build: null, now: () => at } as Parameters<typeof runOnce>[0]);
}
/** Saved once per folder, then joined by the worker's own night. The one that stands first. */
async function joined(...scopes: string[]): Promise<{ main: string; copies: string[] }> {
  const ids: string[] = [];
  for (const s of scopes) ids.push(await save(s, WORDS));
  await worker(Date.now() + 26 * 3600e3);
  const main = peek((s) => ids.filter((i) => s.row(i)?.archived === 0));
  expect(main.length).toBe(1);
  const copies = ids.filter((i) => i !== main[0]);
  for (const c of copies) expect(peek((s) => s.row(c)?.archived_reason)).toBe(JOINED_REASON);
  return { main: main[0]!, copies };
}
async function cli(args: string[], answer?: string): Promise<string> {
  const out: string[] = [];
  const io: Io = { out: (l) => out.push(l), err: (l) => out.push(l), ...(answer === undefined ? {} : { prompt: async () => answer }) };
  expect(await run([...args, "--dir", dir], { io })).toBe(0);
  return out.join("\n");
}
function files(at: string): string[] {
  return readdirSync(at).flatMap((x) => (statSync(join(at, x)).isDirectory() ? files(join(at, x)) : [join(at, x)]));
}
const holding = (needle: string): string[] => files(dir).filter((f) => readFileSync(f).includes(needle)).map((f) => f.slice(dir.length + 1));
function use<T>(f: (s: Store) => T, observer = false): T {
  const s = Store.open({ dir, observer });
  try {
    return f(s);
  } finally {
    s.close();
  }
}
const peek = <T>(f: (s: Store) => T): T => use(f, true);
const depositHashes = (id: string): unknown[] =>
  peek((s) => s.eventLog({ name: "gate.deposit", limit: 1000 }).map((r) => JSON.parse(r.payload ?? "{}") as Record<string, unknown>).filter((p) => p["memoryId"] === id).map((p) => p["contentHash"]));
async function opened(id: string): Promise<string> {
  const r = JSON.stringify(sc(await server(A).call("recall", { ids: [id] })));
  shut();
  return r;
}
async function expectAllGone(ids: string[]): Promise<void> {
  // The words are nowhere under the store, and no database holds the hash.
  expect(holding(MARK)).toEqual([]);
  expect(holding(hashText(WORDS)).filter((f) => f.includes(".sqlite"))).toEqual([]);
  for (const id of ids) {
    expect(peek((s) => [s.row(id)?.body, s.row(id)?.content_hash])).toEqual(["", ""]);
    expect(depositHashes(id)).toEqual([null]);
    expect(peek((s) => s.tombstones().some((t) => t.id === id))).toBe(true);
    // Opened by id it answers as every erased memory does: there is nothing by that id.
    expect(await opened(id)).toContain('"reason":"handle-unknown","semantic"');
    expect(peek((s) => planRemoval(s, id).reason)).toBe("already-removed");
  }
}
/** An erase as an older build made it: the one memory, and not its copies. */
async function eraseAsBefore(id: string): Promise<void> {
  const records = use((s) => {
    const all = [...s.metaWithPrefix(JOIN_RECORD_PREFIX)];
    for (const [k] of all) s.setMeta(k, "{}");
    return all;
  });
  await cli(["remove", id, "--confirm"], id);
  use((s) => s.setMetaMany(records));
}

const STAYS_ONE = "What it said may also be in another memory, and isn't gone from here or from the backups until that one is deleted too: ";

describe("an exact copy joined to the memory goes with it", () => {
  test("the spellings here are the ones the night and the seam use", () => {
    expect(JOIN_RECORD_PREFIX).toBe(MERGE_RECORD_PREFIX);
    expect(JOINED_REASON).toBe(MERGED_ARCHIVE_REASON);
  });

  test("the console: the plan names it, and both are gone, each from its own folder's buffer", async () => {
    const { main, copies } = await joined(A, B);
    const other = await save(A, OTHER);
    expect(holding(MARK).filter((f) => f.endsWith("jots.jsonl")).length).toBe(2);
    const plan = await cli(["remove", main]);
    expect(plan).toContain(`goes with it — ${copies[0]!}`);
    expect(peek((s) => s.row(copies[0]!)?.body)).toBe(WORDS);
    const said = await cli(["remove", main, "--confirm"], main);
    expect(said).toContain(NOTHING_LEFT);
    expect(said).toContain(`joined copies(1, erased with it: ${copies[0]!})`);
    await expectAllGone([main, ...copies]);
    expect(peek((s) => s.row(other)?.body)).toBe(OTHER);
    expect(depositHashes(other)).toEqual([hashText(OTHER)]);
  });

  test("the join's record stays: two ids and why, no word and no hash", async () => {
    const { main, copies } = await joined(A, B);
    await cli(["remove", main, "--confirm"], main);
    const raw = peek((s) => s.getMeta(`${JOIN_RECORD_PREFIX}${copies[0]!}`)) ?? "";
    const rec = JSON.parse(raw) as Record<string, unknown>;
    expect(rec["originalId"]).toBe(main);
    expect(rec["reason"]).toBe(EXACT_JOIN);
    expect(raw).not.toContain(MARK);
    expect(raw).not.toContain(hashText(WORDS));
  });

  test("in chat: one delete, one undo that brings both back whole, one erase by the worker", async () => {
    const { main, copies } = await joined(A, B, C);
    const before = peek((s) => [main, ...copies].map((i) => s.row(i)));
    let s = server(A);
    await s.call("recall", { ids: [main] });
    let r = sc(await s.call("remember", { remove: { id: main } }))["remove"] as Record<string, unknown>;
    expect(r["ok"]).toBe(true);
    expect([...(r["copies"] as string[])].sort()).toEqual([...copies].sort());
    expect(String(r["note"])).toContain("Its 2 exact copies go with it, and an undo brings back all of them.");
    // Asked twice: the same hold, the same copies.
    r = sc(await s.call("remember", { remove: { id: main } }))["remove"] as Record<string, unknown>;
    expect(r["reason"]).toBe("already-held");
    expect((r["copies"] as string[]).length).toBe(2);
    expect(heldList(s.counterpart.store).map((h) => h.id)).toEqual([main]);
    shut();
    for (const c of copies) expect(await opened(c)).not.toContain(MARK);

    s = server(A);
    await s.call("recall", { handle: "deleted" });
    r = sc(await s.call("remember", { remove: { id: main, undo: true } }))["remove"] as Record<string, unknown>;
    expect(r["ok"]).toBe(true);
    shut();
    expect(peek((x) => [main, ...copies].map((i) => x.row(i)))).toEqual(before);
    expect(peek((x) => x.deniedIds())).toEqual([]);

    s = server(A);
    await s.call("recall", { ids: [main] });
    await s.call("remember", { remove: { id: main } });
    const at = s.counterpart.store.pendingHolds()[0]!.at;
    shut();
    await worker(at + REMOVAL_HOLD_MS - 60_000);
    expect(peek((x) => x.row(copies[0]!)?.body)).toBe(WORDS);
    await worker(at + REMOVAL_HOLD_MS + 60_000);
    await expectAllGone([main, ...copies]);
    expect(peek((x) => x.holds())).toEqual([]);
  });

  test("claude.ai's delete_memory, then the hold's sweep: one erase reported", async () => {
    const { main, copies } = await joined(A, B);
    const s = server(A, CLAUDE_AI_HOST);
    await s.call("recall", { ids: [main] });
    await s.call("delete_memory", { id: main });
    const store = s.counterpart.store;
    expect(store.isHeld(copies[0]!)).toBe(true);
    const out = sweepHeldRemovals(store, { now: store.pendingHolds()[0]!.at + REMOVAL_HOLD_MS + 1 });
    expect(out.erased).toEqual([{ id: main, unchased: 0 }]);
    expect(out.nextAt).toBeNull();
    shut();
    await expectAllGone([main, ...copies]);
  });

  test("a chain: a memory whose copy was itself joined to takes both", async () => {
    const { main, copies } = await joined(A, B);
    const late = await save(C, WORDS);
    use((s) => {
      // The older of two stands, so the one that stood is joined in its turn.
      s.updatePhysics(late, { birthDay: -1 });
      runDedup({ store: s, day: 1, budget: 100, apply: true, event: () => {}, step: () => {} } as unknown as Parameters<typeof runDedup>[0]);
      expect([main, ...copies, late].map((i) => s.row(i)?.archived)).toEqual([1, 1, 0]);
      expect(exactCopiesOf(s, late)).toEqual([main, ...copies]);
    });
    await cli(["remove", late, "--confirm"], late);
    await expectAllGone([main, ...copies, late]);
  });

  test("the erase is all or none: a failure in the copy leaves both rows as they were", async () => {
    const { main, copies } = await joined(A, B);
    use((s) => {
      s.appendRemovalRecord({ memoryId: main, stage: "dark", actor: "owner", reason: "test" });
      // The copy was not taken dark: the seam refuses the whole of it.
      expect(() => chaseRemoved(s, main, "owner", copies)).toThrow(/REMOVAL_NOT_DARK/);
      expect(s.row(main)?.body).toBe(WORDS);
    });
  });
});

test("each copy passes through the cards' own forgetting: its id leaves their records", async () => {
  const { main, copies } = await joined(A, B);
  use((s) => {
    const best = [main, ...copies].map((id) => ({ id, hash: hashText(WORDS) }));
    s.setMeta(`${PERSON_CARD_PREFIX}mem_someone`, JSON.stringify({ ...cardRecord(s, "mem_someone"), read: [main, ...copies], doubt: [main, ...copies], best }));
  });
  await cli(["remove", main, "--confirm"], main);
  const kept = peek((s) => s.getMeta(`${PERSON_CARD_PREFIX}mem_someone`)) ?? "";
  expect(kept).not.toBe("");
  for (const x of [main, ...copies, hashText(WORDS)]) expect(kept).not.toContain(x);
});

test("a delete and its undo are one write each: a failure half way leaves both as they were", async () => {
  const { main, copies } = await joined(A, B);
  use((s) => {
    const real = s.appendRemovalRecord.bind(s);
    const failing = (stage: string): void => {
      s.appendRemovalRecord = (note, opts) => {
        if (note.memoryId === copies[0]! && note.stage === stage) throw new Error("cut short");
        return real(note, opts);
      };
    };
    failing("held");
    expect(() => holdForRemoval(s, main)).toThrow("cut short");
    expect(s.holds()).toEqual([]);
    s.appendRemovalRecord = real;
    holdForRemoval(s, main);
    failing("released");
    expect(() => releaseHold(s, main)).toThrow("cut short");
    expect([s.isHeld(main), s.isHeld(copies[0]!)]).toEqual([true, true]);
    s.appendRemovalRecord = real;
    expect(releaseHold(s, main).ok).toBe(true);
    expect(s.holds()).toEqual([]);
  });
});

test("a copy's own reminder goes too, and the answer says so", async () => {
  const a = await save(A, WORDS);
  const r = sc(await server(B).call("remember", { text: WORDS, eventDate: "2031-03-01" }));
  const b = String(r["id"]);
  shut();
  // The older of two stands: the one without the date.
  use((s) => s.updatePhysics(a, { birthDay: -1 }));
  await worker(Date.now() + 26 * 3600e3);
  expect(peek((s) => [s.row(b)?.archived_reason, s.row(b)?.event_date, s.row(a)?.event_date])).toEqual([JOINED_REASON, "2031-03-01", null]);
  expect(await cli(["remove", a])).toContain("joined at night; its reminder for 2031-03-01 goes too");
  const s = server(A);
  await s.call("recall", { ids: [a] });
  const said = sc(await s.call("remember", { remove: { id: a } }))["remove"] as Record<string, unknown>;
  expect(String(said["note"])).toContain("Its exact copy goes with it, and an undo brings back both. The copy's own reminder, for 2031-03-01, goes too.");
});

describe("what stays, and is named", () => {
  test("erasing the archived copy alone leaves the one that stands, and says so", async () => {
    const { main, copies } = await joined(A, B);
    const said = await cli(["remove", copies[0]!, "--confirm"], copies[0]!);
    expect(said).toContain(`${STAYS_ONE}"${WORDS}" (${main})`);
    expect(peek((s) => [s.row(main)?.body, s.row(main)?.archived])).toEqual([WORDS, 0]);
    expect(peek((s) => s.row(copies[0]!)?.body)).toBe("");
  });

  test("a copy reworded since the join stays", async () => {
    const { main, copies } = await joined(A, B);
    use((s) => s.revise(copies[0]!, { body: `${WORDS} And the ladles.`, reason: "reworded" }));
    const said = await cli(["remove", main, "--confirm"], main);
    expect(said).toContain(STAYS_ONE);
    expect(peek((s) => s.row(copies[0]!)?.body)).toContain("ladles");
    expect(peek(copiesLeftBehind)).toEqual([{ id: copies[0]!, of: main, exact: false }]);
  });

  test("a copy taken out of the join stays, and is named as the same words", async () => {
    const { main, copies } = await joined(A, B);
    use((s) => s["ops"].run("UPDATE memories SET archived = 0, archived_reason = NULL, updated_at = ? WHERE id = ?", s.now() + 60_000, copies[0]!));
    expect(peek((s) => exactCopiesOf(s, main))).toEqual([]);
    const said = await cli(["remove", main, "--confirm"], main);
    expect(said).toContain(`${STAYS_ONE}"${WORDS}" (${copies[0]!})`);
    expect(peek((s) => s.row(copies[0]!)?.body)).toBe(WORDS);
  });

  test("a join for any other reason is not exact", async () => {
    const { main, copies } = await joined(A, B);
    use((s) => {
      const key = `${JOIN_RECORD_PREFIX}${copies[0]!}`;
      s.setMeta(key, (s.getMeta(key) ?? "").replace(EXACT_JOIN, "cosine-at-or-above-tau"));
    });
    expect(peek((s) => exactCopiesOf(s, main))).toEqual([]);
    expect(peek((s) => otherWordsOf(s, main, [])).map((o) => o.id)).toEqual(copies);
  });

  test("the one that stands was reworded: the copy still goes while the store can show it is unchanged", async () => {
    const { main, copies } = await joined(A, B);
    use((s) => {
      s.revise(main, { body: `${WORDS} The small ones, too.`, reason: "reworded" });
      s["ops"].run("DELETE FROM versions WHERE memory_id = ?", main);
    });
    expect(peek((s) => exactCopiesOf(s, main))).toEqual(copies);
    // And not once it can't: the join's own moment is gone.
    use((s) => s["ops"].run("DELETE FROM events WHERE name = 'memory.merged'"));
    expect(peek((s) => exactCopiesOf(s, main))).toEqual([]);
    expect(peek((s) => otherWordsOf(s, main, []))).toEqual([{ id: copies[0]!, how: "joined" }]);
  });

  test("undoing only the copy keeps it: the erase after the hold leaves it, and names it", async () => {
    const { main, copies } = await joined(A, B);
    use((s) => {
      expect(holdForRemoval(s, main).ok).toBe(true);
      expect(releaseHold(s, copies[0]!).ok).toBe(true);
      expect(planRemoval(s, main).otherWords).toEqual([{ id: copies[0]!, how: "same" }]);
      const out = sweepHeldRemovals(s, { now: s.pendingHolds()[0]!.at + REMOVAL_HOLD_MS + 1 });
      expect(out.erased.map((e) => e.id)).toEqual([main]);
      expect(s.row(copies[0]!)?.body).toBe(WORDS);
      // Kept on purpose: never counted as one an erase should have taken.
      expect(copiesLeftBehind(s)).toEqual([{ id: copies[0]!, of: main, exact: false }]);
    });
  });

  test("a copy deleted on its own before stays deleted when the other is undone", async () => {
    const { main, copies } = await joined(A, B);
    use((s) => {
      holdForRemoval(s, copies[0]!);
      holdForRemoval(s, main);
      expect(heldList(s).map((h) => h.id).sort()).toEqual([main, ...copies].sort());
      releaseHold(s, main);
      expect(s.isHeld(main)).toBe(false);
      expect(s.isHeld(copies[0]!)).toBe(true);
    });
  });

  test("two saved the same and not yet joined: the other is named, by the console and in chat", async () => {
    const a = await save(A, WORDS);
    const b = await save(B, WORDS);
    expect(await cli(["remove", a])).toContain(`${STAYS_ONE}"${WORDS}" (${b})`);
    const s = server(A);
    await s.call("recall", { ids: [a] });
    const r = sc(await s.call("remember", { remove: { id: a } }))["remove"] as Record<string, unknown>;
    expect(String(r["note"])).toContain(`${STAYS_ONE}"${WORDS}" (${b})`);
    expect(s.counterpart.store.isHeld(b)).toBe(false);
  });
});

describe("copies an earlier erase left", () => {
  test("found by the join's record, counted and named by the doctor and the console, and not removed", async () => {
    const { main, copies } = await joined(A, B);
    expect(peek(copiesLeftFindings)).toEqual([]);
    await eraseAsBefore(main);
    expect(peek(copiesLeftBehind)).toEqual([{ id: copies[0]!, of: main, exact: true }]);
    const f = peek(copiesLeftFindings)[0]!;
    expect(f.data).toEqual({ exact: 1, maybe: 0 });
    expect(JSON.stringify(f)).toContain(copies[0]!);
    expect(JSON.stringify(f)).not.toContain(MARK);
    const other = await save(A, OTHER);
    const said = await cli(["remove", other, "--confirm"], other);
    expect(said).toContain(`1 copy left by earlier ones — ${copies[0]!} (exact)`);
    expect(peek((s) => s.row(copies[0]!)?.body)).toBe(WORDS);
    // The person's own word removes it, by the ordinary door.
    await cli(["remove", copies[0]!, "--confirm"], copies[0]!);
    await expectAllGone([main, ...copies]);
  });

  test("the worker erases an exact one, once per store, and leaves a changed one", async () => {
    const { main, copies } = await joined(A, B, C);
    // The night's own worker run has already been here: as a store from an older build, it has no mark of it.
    use((s) => {
      s["ops"].run("DELETE FROM meta WHERE key = ?", COPIES_LEFT_CLEARED_KEY);
      s.revise(copies[1]!, { body: "Maribel gave the pans away.", reason: "reworded" });
    });
    await eraseAsBefore(main);
    expect(peek(copiesLeftBehind).map((c) => c.exact).sort()).toEqual([false, true]);
    // Nothing is due: it runs all the same.
    expect(peek((s) => s.holds())).toEqual([]);
    await worker(Date.now() + 27 * 3600e3);
    expect(peek((s) => [s.row(copies[0]!)?.body, s.row(copies[1]!)?.body])).toEqual(["", "Maribel gave the pans away."]);
    expect(peek(copiesLeftBehind)).toEqual([{ id: copies[1]!, of: main, exact: false }]);
    expect(depositHashes(copies[0]!)).toEqual([null]);
    expect(JSON.parse(peek((s) => s.getMeta(COPIES_LEFT_CLEARED_KEY)) ?? "{}")).toMatchObject({ erased: 1 });
    expect(JSON.stringify(peek((s) => s.removalRecord(copies[0]!)))).toContain(COPY_LEFT_WHY);
    // Once: nothing is looked for again.
    const at = peek((s) => s.getMeta(COPIES_LEFT_CLEARED_KEY));
    await worker(Date.now() + 28 * 3600e3);
    expect(peek((s) => s.getMeta(COPIES_LEFT_CLEARED_KEY))).toBe(at);
  });

  test("one that had corrected another memory goes, and the other stays corrected: nothing comes back unasked", async () => {
    const old = await save(B, "Maribel keeps the pans under the stairs.");
    const main = await save(A, WORDS);
    const copy = await save(B, WORDS);
    shut();
    // It corrected the other first, and was joined that night.
    use((s) => {
      expect(supersede(s, { holds: copy, over: old, how: "corrected", why: "moved", actor: "owner", source: "settle" })).toMatchObject({ ok: true });
      s.updatePhysics(main, { birthDay: -1 });
    });
    await worker(Date.now() + 26 * 3600e3);
    expect(peek((s) => [s.row(old)?.archived, s.row(copy)?.archived_reason])).toEqual([1, JOINED_REASON]);
    use((s) => s["ops"].run("DELETE FROM meta WHERE key = ?", COPIES_LEFT_CLEARED_KEY));
    await eraseAsBefore(main);
    await worker(Date.now() + 27 * 3600e3);
    expect(peek((s) => [s.row(copy)?.body, s.row(old)?.archived, s.row(old)?.archived_reason])).toEqual(["", 1, "corrected"]);
    expect(peek(copiesLeftFindings).map((f) => [f.severity, f.detail])).toEqual([["green", "1 exact copy left by earlier erases was erased too, in the background"]]);
  });

  test("one that a fold's pair hangs on is left, and named", async () => {
    const part = await save(B, "The loft ladder is by the kettles.");
    const { main, copies } = await joined(A, B);
    use((s) => {
      s["ops"].run("DELETE FROM meta WHERE key = ?", COPIES_LEFT_CLEARED_KEY);
      s["ops"].run("UPDATE memories SET archived = 0 WHERE id = ?", copies[0]!);
      expect(supersede(s, { holds: copies[0]!, over: part, how: "changed", actor: "dream", source: "fold" })).toMatchObject({ ok: true });
      s["ops"].run("UPDATE memories SET archived = 1 WHERE id = ?", copies[0]!);
    });
    const fade = peek((s) => s.row(part)?.fade);
    await eraseAsBefore(main);
    await worker(Date.now() + 27 * 3600e3);
    expect(peek((s) => [s.row(copies[0]!)?.body, s.row(part)?.fade])).toEqual([WORDS, fade]);
    expect(peek(copiesLeftFindings)[0]!.detail).toContain(copies[0]!);
  });

  test("two clean-ups at once: each copy is erased once, and neither fails", async () => {
    const { main, copies } = await joined(A, B, C);
    await eraseAsBefore(main);
    use((s) => s["ops"].run("DELETE FROM meta WHERE key = ?", COPIES_LEFT_CLEARED_KEY));
    const now = Date.now() + 27 * 3600e3;
    const one = Store.open({ dir });
    const two = Store.open({ dir });
    try {
      // The second sweep runs whole while the first is about to erase its first copy.
      let ran = false;
      const real = one.appendRemovalRecord.bind(one);
      one.appendRemovalRecord = (note, opts) => {
        if (!ran && copies.includes(note.memoryId)) {
          ran = true;
          sweepHeldRemovals(two, { now });
          two["ops"].run("DELETE FROM meta WHERE key = ?", COPIES_LEFT_CLEARED_KEY);
        }
        return real(note, opts);
      };
      const first = sweepHeldRemovals(one, { now });
      expect(first.failed).toEqual([]);
      sweepHeldRemovals(two, { now });
    } finally {
      one.close();
      two.close();
    }
    await expectAllGone([main, ...copies]);
    expect(peek(copiesLeftBehind)).toEqual([]);
    expect(peek((s) => s.tombstones().filter((t) => copies.includes(t.id)).length)).toBe(copies.length);
  });
});
