/**
 * WHAT A PERSON DOES WHILE ANOTHER PROCESS ERASES (2027-01-01). The worker's erase reads the whole memory and compares it
 * with the index, which takes seconds in a large one. What somebody brings back, saves, corrects or puts away in the
 * middle of that must be as they left it afterwards, in the rows and in what a search finds. The other process is a
 * real one, let on at a file and waited for, so its write lands exactly in the gap. Invented words, a temp folder.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { cpSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ownerRemoval, sweepSteps } from "../src/adapters/cli/removal.js";
import { forgetErased } from "../src/core/dream/cards.js";
import { PERSON_CARD_PREFIX } from "../src/core/person-card.js";
import { holdForRemoval, releaseHold } from "../src/core/removal-hold.js";
import { EXACT_JOIN, JOINED_REASON, JOIN_RECORD_PREFIX, exactCopiesOf } from "../src/core/store/joined-copies.js";
import { REMOVAL_HOLD_MS, Store, drain } from "../src/core/store/index.js";

let root: string;
let s: Store;
let procs: Bun.Subprocess[];
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-erase-saves-"));
  procs = [];
  s = Store.open({ dir: join(root, "store"), snapshotsDir: join(root, "snaps"), timeZone: "UTC" });
  for (let i = 0; i < 30; i++) put(`Note number ${String(i)} about the orchard.`);
});
afterEach(async () => {
  for (const p of procs) p.kill("SIGKILL");
  await Promise.all(procs.map((p) => p.exited));
  s.close();
  rmSync(root, { recursive: true, force: true });
});

const put = (body: string): string => s.put({ type: "memory", kind: "fact", body });
const nap = (): void => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
const finds = (word: string): number => s.search(word).length;
/** The word index, and what a rebuild would make of the rows as they are. */
const words = (): unknown => s["cache"].all("SELECT token, memory_id, tf FROM doc_tokens ORDER BY memory_id, token");

/** Somebody else with the same store open. `s` is theirs in `script`. Returned: let it go on, and wait until it is done. */
async function other(script: string): Promise<(opts?: { wait?: boolean }) => void> {
  const at = join(root, `other-${String(procs.length)}`);
  const src = (p: string): string => JSON.stringify(join(import.meta.dir, "../src", p));
  writeFileSync(`${at}.ts`, `
    import { existsSync, writeFileSync } from "node:fs";
    import { Store } from ${src("core/store/index.ts")};
    import { releaseHold } from ${src("core/removal-hold.ts")};
    const s = Store.open({ dir: ${JSON.stringify(join(root, "store"))}, snapshotsDir: ${JSON.stringify(join(root, "snaps"))}, timeZone: "UTC" });
    writeFileSync(${JSON.stringify(`${at}.up`)}, "");
    while (!existsSync(${JSON.stringify(`${at}.go`)})) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
    ${script}
    writeFileSync(${JSON.stringify(`${at}.done`)}, "");
    s.close();`);
  procs.push(Bun.spawn([process.execPath, `${at}.ts`], { env: { ...process.env }, stdout: "inherit", stderr: "inherit" }));
  while (!existsSync(`${at}.up`)) await Bun.sleep(5);
  return (opts = {}) => {
    writeFileSync(`${at}.go`, "");
    for (const from = performance.now(); opts.wait !== false && !existsSync(`${at}.done`); nap()) {
      if (performance.now() - from > 20_000) throw new Error("the other process never got there");
    }
  };
}
/** Run this once, right after that method of the store has answered. */
function after(method: string, run: () => void): void {
  const store = s as unknown as Record<string, (...x: unknown[]) => unknown>;
  const real = store[method]!.bind(s);
  let done = false;
  store[method] = (...x) => {
    const out = real(...x);
    if (!done) {
      done = true;
      run();
    }
    return out;
  };
}
const erase = (id: string) => ownerRemoval(s, { targetId: id, actor: "owner", reason: "asked", requestedAt: Date.now() });
const last = (id: string): string | undefined => s.removalRecord(id).at(-1)?.stage;

/**
 * EVERY GAP THERE IS. The sweep goes in as many pieces as it can, and after the n-th a person brings one memory back, saves
 * one, corrects one and puts one away, for every n in turn. By another handle on the store, as another process has it, and
 * by the sweep's own, as a server's.
 */
describe("between any two pieces of an erase", () => {
  for (const whole of [false, true]) {
    for (const own of [false, true]) {
      test(`${whole ? "that indexes every memory again" : "an ordinary one"}, ${own ? "through the same handle" : "through another"}`, () => {
        const gone = put("Gossamervz lanterns hang by the gate.");
        const wrong = put("The ferry leaves at ninevz.");
        const away = put("The thimblevz is in the drawer.");
        const back = put("The velvetvz drapes are in the attic.");
        s.close();
        let ahead = 0;
        let pieces = Infinity;
        for (let n = 0; n < pieces; n++) {
          // The same store each time, in a folder of its own.
          const dir = join(root, `n${String(n)}`);
          cpSync(join(root, "store"), dir, { recursive: true });
          const open = (): Store => Store.open({ dir, snapshotsDir: join(root, "snaps"), timeZone: "UTC", now: () => Date.now() + ahead });
          ahead = 0;
          s = open();
          s["pieceMs"] = 0;
          const them = own ? s : open();
          holdForRemoval(s, gone);
          ahead = REMOVAL_HOLD_MS + 60_000;
          expect(holdForRemoval(s, back).ok).toBe(true);
          if (whole) s["cache"].run("DELETE FROM cache_meta WHERE key = 'vectorsFollowWords'");
          const steps = sweepSteps(s, { now: Date.now() + ahead });
          let did = 0;
          for (let step = steps.next(); step.done !== true; step = steps.next(), did++) {
            if (did !== n) continue;
            expect(releaseHold(them, back).ok).toBe(true);
            them.put({ type: "memory", kind: "fact", body: "A saffronvz kite over the harbour." });
            them.revise(wrong, { body: "The ferry leaves at tenvz." });
            them.archive(away, "put away");
          }
          pieces = Math.min(pieces, did);
          if (did > n) {
            expect([n, last(gone), last(back)]).toEqual([n, "complete", "released"]);
            expect([n, ...["gossamer", "velvet", "saffron", "nine", "ten", "thimble"].map((x) => finds(`${x}vz`))]).toEqual([n, 0, 1, 1, 0, 1, 0]);
            expect([n, s.pendingIndexIds()]).toEqual([n, []]);
            const is = words();
            s.rebuildCache();
            expect(is).toEqual(words());
          }
          if (!own) them.close();
          if (n + 1 < pieces) s.close();
        }
        expect(pieces).toBeGreaterThan(20);
      }, 120_000);
    }
  }
});

test("while the whole index is made again others save at once, and search finds what they did", async () => {
  const gone = put("Gossamervz lanterns hang by the gate.");
  const back = put("The velvetvz drapes are in the attic.");
  const wrong = put("The ferry leaves at ninevz.");
  expect(holdForRemoval(s, back).ok).toBe(true);
  const go = await other(`
    if (!releaseHold(s, ${JSON.stringify(back)}).ok) throw new Error("not undone");
    s.put({ type: "memory", kind: "fact", body: "A saffronvz kite over the harbour." });
    s.revise(${JSON.stringify(wrong)}, { body: "The ferry leaves at tenvz." });`);
  // As on a store's first erase with this build. Each piece takes long, and there are many.
  s["cache"].run("DELETE FROM cache_meta");
  s["pieceMs"] = 0;
  let written = 0;
  const row = s["row"].bind(s);
  s["row"] = (id: string) => {
    if (written++ === 15) go({ wait: false });
    nap();
    return row(id);
  };
  erase(gone);
  s["row"] = row;
  go();
  expect([last(gone), last(back), s.pendingIndexIds()]).toEqual(["complete", "released", []]);
  expect({ gossamervz: finds("gossamervz"), velvetvz: finds("velvetvz"), saffronvz: finds("saffronvz"), ninevz: finds("ninevz"), tenvz: finds("tenvz") })
    .toEqual({ gossamervz: 0, velvetvz: 1, saffronvz: 1, ninevz: 0, tenvz: 1 });
}, 60_000);

test("an undo whose process is killed before it is indexed is on the worker's list; one that isn't killed never stays there", async () => {
  const back = put("The velvetvz drapes are in the attic.");
  expect(holdForRemoval(s, back).ok).toBe(true);
  // Another erase in between has taken it out of the index.
  erase(put("Gossamervz lanterns hang by the gate."));
  await other(`
    s.reindexUndone = () => process.kill(process.pid, "SIGKILL");
    releaseHold(s, ${JSON.stringify(back)});
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20000);`).then((go) => go({ wait: false }));
  await procs.at(-1)!.exited;
  expect([last(back), finds("velvetvz"), s.pendingIndexIds()]).toEqual(["released", 0, [back]]);
  s.reindexPending();
  expect([finds("velvetvz"), s.pendingIndexIds()]).toEqual([1, []]);

  const other2 = put("The thimblevz is in the drawer.");
  holdForRemoval(s, other2);
  expect([releaseHold(s, other2).ok, finds("thimblevz"), s.pendingIndexIds()]).toEqual([true, 1, []]);
}, 30_000);

test("changed by somebody the index kept out, just as its undo is indexed: it stays on the list", () => {
  const back = put("The ferry leaves at ninevz.");
  expect(holdForRemoval(s, back).ok).toBe(true);
  const them = Store.open({ dir: join(root, "store"), snapshotsDir: join(root, "snaps"), timeZone: "UTC" });
  // The index held against them once the undo has read the row, and for them alone.
  them["cache"].transaction = () => {
    throw Object.assign(new Error("database is locked"), { code: "SQLITE_BUSY" });
  };
  const unpend = s["unpendIndex"].bind(s);
  s["unpendIndex"] = (done) => {
    s["unpendIndex"] = unpend;
    them.revise(back, { body: "The ferry leaves at tenvz." });
    return unpend(done);
  };
  expect(releaseHold(s, back).ok).toBe(true);
  expect(s.pendingIndexIds()).toEqual([back]);
  them.close();
  s.reindexPending();
  expect([finds("ninevz"), finds("tenvz"), s.pendingIndexIds()]).toEqual([0, 1, []]);
}, 30_000);

test("another erase begun while one reads the rows: the first compares them all afterwards, since what it read may be of after the other", () => {
  const them = Store.open({ dir: join(root, "store"), snapshotsDir: join(root, "snaps"), timeZone: "UTC" });
  s["pieceMs"] = 0;
  const alone = drain(s.noteRows());
  expect(alone.whole).toBe(false);
  drain(s.reindexSince(alone));
  const reading = s.noteRows();
  expect(reading.next().done).not.toBe(true);
  drain(them.noteRows());
  expect(drain(reading).whole).toBe(true);
  them.close();
}, 30_000);

test("an undo that waits for the index keeps nobody from saving, and writes what the memory says by then", async () => {
  const back = put("The ferry leaves at ninevz.");
  expect(holdForRemoval(s, back).ok).toBe(true);
  const undo = await other(`if (!releaseHold(s, ${JSON.stringify(back)}).ok) throw new Error("not undone");`);
  s["cache"].transaction(() => {
    s["cache"].run("DELETE FROM cache_meta WHERE key = 'nothing'");
    undo({ wait: false });
    const from = performance.now();
    while (last(back) !== "released") nap();
    expect(performance.now() - from).toBeLessThan(2_500);
    for (let i = 0; i < 60; i++) nap();
    s.revise(back, { body: "The ferry leaves at tenvz." });
  });
  undo();
  expect([finds("ninevz"), finds("tenvz")]).toEqual([0, 1]);
}, 30_000);

describe("an exact copy, between the plan and the erase", () => {
  const WORDS = "Maribel stores the copper kettles behind the loft ladder.";
  /** As the night's join leaves them (`sleep/dedup.ts`). */
  function pair(): { main: string; copy: string } {
    const main = put(WORDS);
    const copy = put(WORDS);
    s.archive(copy, JOINED_REASON);
    s.setMeta(`${JOIN_RECORD_PREFIX}${copy}`, JSON.stringify({ originalId: main, reason: EXACT_JOIN }));
    expect(s.row(copy)?.archived_reason).toBe(JOINED_REASON);
    expect(exactCopiesOf(s, main)).toEqual([copy]);
    return { main, copy };
  }

  test("brought back by the person: it stays", async () => {
    const { main, copy } = pair();
    expect(holdForRemoval(s, main).ok).toBe(true);
    const undo = await other(`if (!releaseHold(s, ${JSON.stringify(copy)}).ok) throw new Error("not undone");`);
    after("noteRows", undo);
    erase(main);
    expect([last(main), last(copy)]).toEqual(["complete", "released"]);
    expect(s.row(copy)?.body).toBe(WORDS);
  }, 30_000);

  test("corrected by the person: it is another memory now, and stays", async () => {
    const { main, copy } = pair();
    const correct = await other(`s.revise(${JSON.stringify(copy)}, { body: "Maribel stores the copper pans under the stairs." });`);
    after("noteRows", correct);
    erase(main);
    expect([last(main), s.removalRecord(copy)]).toEqual(["complete", []]);
    expect(s.row(copy)?.body).toBe("Maribel stores the copper pans under the stairs.");
  }, 30_000);

  test("one on a hold of its own, brought back by the person: it stays, and the report says so", async () => {
    const { main, copy } = pair();
    expect(holdForRemoval(s, copy).ok).toBe(true);
    const undo = await other(`if (!releaseHold(s, ${JSON.stringify(copy)}).ok) throw new Error("not undone");`);
    after("noteRows", undo);
    const out = erase(main);
    expect([last(main), last(copy), s.row(copy)?.body]).toEqual(["complete", "released", WORDS]);
    expect(out.leftAlone.join()).toContain(copy);
  }, 30_000);

  test("the middle one of three corrected: it stays, and the last, which nobody changed, goes", async () => {
    const { main, copy } = pair();
    const third = put(WORDS);
    s.archive(third, JOINED_REASON);
    s.setMeta(`${JOIN_RECORD_PREFIX}${third}`, JSON.stringify({ originalId: copy, reason: EXACT_JOIN }));
    expect(exactCopiesOf(s, main)).toEqual([copy, third]);
    const correct = await other(`s.revise(${JSON.stringify(copy)}, { body: "Maribel stores the copper pans under the stairs." });`);
    after("noteRows", correct);
    const out = erase(main);
    expect([last(main), s.removalRecord(copy), last(third), s.row(third)?.body]).toEqual(["complete", [], "complete", ""]);
    expect(s.row(copy)?.body).toBe("Maribel stores the copper pans under the stairs.");
    expect(out.leftAlone.join()).toContain(copy);
  }, 30_000);
});

test("a person's card written while an erase takes ids out of the cards keeps what was written", async () => {
  const gone = put("Gossamervz lanterns hang by the gate.");
  const key = `${PERSON_CARD_PREFIX}pell`;
  s.setMeta(key, JSON.stringify({ facts: [gone], note: "before" }));
  erase(gone);
  s.setMeta(key, JSON.stringify({ facts: [gone], note: "before" }));
  const write = await other(`s.setMeta(${JSON.stringify(key)}, JSON.stringify({ facts: [${JSON.stringify(gone)}, "mem_kept"], note: "after" }));`);
  after("metaWithPrefix", () => after("row", write));
  forgetErased(s);
  expect(JSON.parse(s.getMeta(key)!)).toEqual({ facts: ["mem_kept"], note: "after" });
}, 30_000);
