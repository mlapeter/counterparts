/**
 * AN ERASE TAKES ONLY WHAT IT TOUCHED OUT OF THE SEARCH INDEX (2027-01-01), and
 * the guarantee is the one the full rebuild gave: no erased word, nor a vector
 * made of it, is left in any of the index's raw files, or in the store's. Read
 * here as bytes. Invented words, a temp folder.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { type HoldSweepReport, ownerRemoval, sweepHeldRemovals, sweepSteps } from "../src/adapters/cli/removal.js";
import { holdForRemoval, releaseHold } from "../src/core/removal-hold.js";
import { indexDoc } from "../src/core/store/cache.js";
import { INDEX_PENDING_META_KEY, REMOVAL_HOLD_MS, Store } from "../src/core/store/index.js";

let root: string;
let clock: number;
let open: Store[];
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-erase-index-"));
  clock = Date.UTC(2026, 11, 1, 12);
  open = [];
});
afterEach(() => {
  for (const s of open.splice(0)) s.close();
  rmSync(root, { recursive: true, force: true });
});

/** A vector of the words' own bytes, so that an old one is known when seen. */
const embed = (text: string): number[] => {
  const v = Array.from({ length: 32 }, (_, i) => 0.01 * (i + 1));
  for (let i = 0; i < text.length; i++) v[i % 32]! += text.charCodeAt(i) / 1000;
  return v;
};

function store(opts: { embed?: typeof embed } = { embed }): Store {
  const s = Store.open({ dir: join(root, "store"), snapshotsDir: join(root, "snaps"), now: () => (clock += 1_000), timeZone: "UTC", ...opts });
  open.push(s);
  return s;
}
const put = (s: Store, body: string, title?: string): string => s.put({ type: "memory", kind: "fact", body, ...(title === undefined ? {} : { title }) });
const erase = (s: Store, id: string): { unchased: readonly string[] } => ownerRemoval(s, { targetId: id, actor: "owner", reason: "asked", requestedAt: clock });

/** Every file under the store, as it lies on the disk, log files included. */
function raw(): { name: string; bytes: Buffer }[] {
  const dir = join(root, "store");
  return (readdirSync(dir, { recursive: true, withFileTypes: true }) as unknown as { name: string; parentPath: string; isFile(): boolean }[])
    .filter((f) => f.isFile())
    .map((f) => ({ name: f.name, bytes: readFileSync(join(f.parentPath, f.name)) }));
}
const holding = (what: string | Buffer): string[] => raw().filter((f) => f.bytes.includes(what)).map((f) => f.name).sort();

/** The index as it would be read, without what it ranks by day, and without a replaced memory's own vector, which waits for a rebuild as it always did. */
function index(s: Store): Record<string, unknown[]> {
  const all = (sql: string): unknown[] => s["cache"].all(sql);
  return {
    words: all("SELECT memory_id, token, tf FROM doc_tokens ORDER BY memory_id, token"),
    lengths: all("SELECT memory_id, len FROM doc_lens ORDER BY memory_id"),
    vectors: all("SELECT memory_id, dim, hex(vec) AS vec FROM embeddings ORDER BY memory_id").filter((v) => s.row((v as { memory_id: string }).memory_id)?.superseded_by === null),
  };
}

/** One memory with words nothing else has, and everything else that comes to hold them. */
function told(s: Store): { doomed: string; entry: string; old: string; kept: string } {
  const body = "Zanzibarrow keeps the quillfeather ledger under the stairs, and nobody else knows of it.";
  const old = put(s, "The ledger is in the attic.", "Ledger");
  const doomed = put(s, body, "Quillfeather");
  s.supersedeInto(old, doomed, "corrected");
  put(s, body, "Quillfeather");
  const entry = put(s, `I kept thinking of it. ${body}`, "Reflected: the ledger");
  s.revise(entry, { body: `I thought of it all evening. ${body}` });
  s.openReflection({ id: "rfl_0123456789ab", day: s.livedDay(), questions: ["What stayed?"], shown: [doomed] });
  s.updateReflection("rfl_0123456789ab", { state: "reflected", entry: `I thought of it all evening. ${body}`, entryId: entry, cites: [doomed] });
  return { doomed, entry, old, kept: put(s, "The stairs need a new tread before the spring.", "Stairs") };
}
const WORDS = ["anzibarrow", "uillfeather"];

describe("an erase, read off the raw files", () => {
  test("the erased words and every vector made of them are in no file; what is left is what a full rebuild makes", () => {
    const s = store();
    const { doomed, entry, old, kept } = told(s);
    for (let i = 0; i < 300; i++) put(s, `Note number ${String(i)} about the harbour and the weather on that day.`);
    for (const w of WORDS) expect(holding(w).some((f) => f.startsWith("cache"))).toBe(true);
    const stored = s["cache"].all<{ memory_id: string; vec: Uint8Array }>("SELECT memory_id, vec FROM embeddings");
    const was = [doomed, entry].map((id) => Buffer.from(stored.find((r) => r.memory_id === id)!.vec));
    expect(was.map((b) => holding(b).length > 0)).toEqual([true, true]);

    const exact = s.list({ type: "memory" }).filter((id) => s.row(id)!.body === s.row(doomed)!.body);
    for (const id of exact) expect(erase(s, id).unchased.filter((u) => /cache|write-ahead/.test(u))).toEqual([]);

    for (const w of WORDS) expect([w, holding(w)]).toEqual([w, []]);
    for (const b of was) expect(holding(b)).toEqual([]);
    // The blanked entry is found by what it says now, and the memory it had replaced is as the store has it.
    expect(s.row(entry)!.body).toContain("redacted");
    expect(s.search("redacted").map((h) => h.id)).toContain(entry);
    expect(s.search("stairs").map((h) => h.id)).toEqual([kept]);
    expect(s.search("attic").map((h) => h.id)).toEqual(s.row(old)!.archived === 0 && s.row(old)!.superseded_by === null ? [old] : []);
    const left = index(s);
    s.rebuildCache();
    expect(left).toEqual(index(s));
  });

  test("a long memory, whose words lie on pages of their own, leaves none of them", () => {
    const s = store();
    for (let i = 0; i < 50; i++) put(s, `Note number ${String(i)} about the harbour.`);
    const marks = ["startmarkqx", "middlemarkqx", "endmarkqx"];
    const filler = (n: number): string => Array.from({ length: 2_500 }, (_, i) => `w${String(n)}x${String(i)}`).join(" ");
    const id = put(s, `${marks[0]!} ${filler(1)} ${marks[1]!} ${filler(2)} ${marks[2]!}`);
    for (const m of marks) expect(holding(m).length).toBeGreaterThan(0);
    erase(s, id);
    for (const m of [...marks, "w1x1200", "w2x1200"]) expect([m, holding(m)]).toEqual([m, []]);
  });

  test("with no embedder here, the other memories keep their vectors; one whose words were blanked waits for a new one", () => {
    const first = store();
    const { doomed, entry, kept } = told(first);
    first.close();
    open = [];
    const s = store({});
    erase(s, doomed);
    const has = s["cache"].all<{ id: string }>("SELECT memory_id AS id FROM embeddings").map((r) => r.id);
    expect([has.includes(kept), has.includes(entry), has.includes(doomed)]).toEqual([true, false, false]);
    expect(s.missingVectors(100)).toContain(entry);
  });
});

test("the sweep takes nobody's word for what to erase: a memory nobody deleted, a hold not yet due and one undone all stay, whatever it is passed", () => {
  const s = store();
  const plain = put(s, "The boat is moored at the north pier.");
  const undone = put(s, "The garden gate sticks in the rain.");
  const early = put(s, "The glaze kiln needs a new flue.");
  holdForRemoval(s, undone);
  releaseHold(s, undone);
  clock += REMOVAL_HOLD_MS;
  holdForRemoval(s, early);
  const ids = [plain, undone, early];
  for (const more of [{}, { ids, id: plain, targetId: plain, claimed: true, due: ids.map((id) => ({ id, at: 0, claims: 0 })) }]) {
    const steps = sweepSteps(s, { now: clock + REMOVAL_HOLD_MS / 2, ...more });
    const end = steps.next();
    expect(end).toMatchObject({ done: true, value: { due: 0, erased: [], failed: [] } });
  }
  expect(ids.map((id) => s.row(id)!.body === "")).toEqual([false, false, false]);
  expect(ids.flatMap((id) => s.removalRecord(id).map((r) => r.stage)).filter((x) => !["held", "released"].includes(x))).toEqual([]);
});

describe("what the index held that the rows don't say", () => {
  test("words with no memory behind them, a live memory's old words, and an entry that waits: all gone after any erase", () => {
    const s = store();
    const { doomed, kept } = told(s);
    const stale = put(s, "A plain line about the glaze kiln and its flue.");
    const waits = put(s, "A plain line about the garden gate.");
    const index = (id: string, text: string): void => void indexDoc(s["cache"], id, text, embed(text));
    // What a process killed between the store and the index can leave, and what an older build did.
    index("mem_000000000000", "orphanmarkqx and the quillfeather");
    // As many words as the row has, so only the words tell.
    index(stale, "A plain line about the zanzibarrow quillfeather and its flue.");
    index(waits, "pendingmarkqx, of another length entirely than the row it is for");
    s.setMeta(INDEX_PENDING_META_KEY, JSON.stringify([waits]));
    s.setCacheNote("habit", JSON.stringify({ ids: [doomed] }));
    erase(s, doomed);
    expect(s.search("orphanmarkqx")).toEqual([]);
    expect(s.search("quillfeather").map((h) => h.id)).not.toContain(stale);
    expect(s.search("glaze").map((h) => h.id)).toEqual([stale]);
    expect(s.search("garden").map((h) => h.id)).toEqual([waits]);
    expect(s.search("tread").map((h) => h.id)).toEqual([kept]);
    for (const m of ["orphanmarkqx", "pendingmarkqx"]) expect([m, holding(m)]).toEqual([m, []]);
    expect(s.cacheNote("habit")).toBeNull();
  });
});

describe("several due together", () => {
  const held = (s: Store, tail = ""): string[] => {
    for (let i = 0; i < 40; i++) put(s, `Note number ${String(i)} about the harbour.`);
    const ids = ["firstmarkqx", "secondmarkqx", "thirdmarkqx"].map((m) => put(s, `Something that is to go.${tail} And ${m}.`));
    for (const id of ids) expect(holdForRemoval(s, id).ok).toBe(true);
    clock += REMOVAL_HOLD_MS + 60_000;
    return ids;
  };
  const MARKS = ["firstmarkqx", "secondmarkqx", "thirdmarkqx"];
  const stages = (s: Store, id: string): string[] => s["ops"].all<{ stage: string }>("SELECT stage FROM removal_record WHERE memory_id = ? ORDER BY seq", id).map((r) => r.stage);

  test("each is a step, the files are folded once after them all, and only then does a record say complete", () => {
    const s = store();
    const ids = held(s);
    const steps = sweepSteps(s, { now: clock });
    for (let n = 1; n <= 3; n++) {
      expect(steps.next().done).toBe(false);
      expect(ids.filter((id) => s.row(id)!.body === "")).toHaveLength(n);
      for (const m of MARKS) expect(s.search(m).length).toBeLessThanOrEqual(1);
      expect(ids.flatMap((id) => stages(s, id)).filter((x) => x === "complete")).toEqual([]);
    }
    const end = steps.next();
    expect(end.done).toBe(true);
    expect((end.value as HoldSweepReport).erased).toEqual(ids.map(() => ({ id: expect.any(String), unchased: 0 })));
    for (const id of ids) expect(stages(s, id).at(-1)).toBe("complete");
    for (const m of MARKS) expect([m, holding(m)]).toEqual([m, []]);
  });

  test("a sweep that stops before the files are folded is finished by the next, with nothing due", () => {
    const s = store();
    // Long: their words lie on pages of their own, which stay legible once freed.
    held(s, Array.from({ length: 4_000 }, (_, i) => ` x${String(i)}`).join(""));
    const steps = sweepSteps(s, { now: clock });
    for (let n = 0; n < 3; n++) steps.next();
    s.close();
    open = [];
    const again = store();
    expect(MARKS.flatMap(holding)).not.toEqual([]);
    expect(sweepHeldRemovals(again, { now: clock }).due).toBe(0);
    expect(MARKS.flatMap(holding)).toEqual([]);
  });
});

describe("an erase cut short before the index", () => {
  test("the next one rebuilds all of it, so nothing the first rewrote is left", () => {
    const s = store();
    const { doomed, entry } = told(s);
    const other = put(s, "Something else to let go of.");
    // Killed after the entry was blanked: the index still has its old words.
    s.noteRows();
    s["ops"].run("UPDATE memories SET title = 'Reflected: [redacted]', body = 'gone', content_hash = 'x' WHERE id = ?", entry);
    s.close();
    open = [];
    const again = store();
    expect(again.search("quillfeather").map((h) => h.id)).toContain(entry);
    erase(again, other);
    expect(again.search("quillfeather").map((h) => h.id)).not.toContain(entry);
    expect(again.has(doomed)).toBe(true);
    // And the one after that is a small one again.
    expect(again.noteRows().whole).toBe(false);
  });

  test("or the next sweep does, with nothing due", () => {
    const s = store();
    const { entry } = told(s);
    s.noteRows();
    s["ops"].run("UPDATE memories SET title = 'Reflected: [redacted]', body = 'gone', content_hash = 'x' WHERE id = ?", entry);
    expect(s.search("evening").map((h) => h.id)).toContain(entry);
    expect(sweepHeldRemovals(s, { now: clock }).due).toBe(0);
    expect(s.search("evening")).toEqual([]);
  });
});
