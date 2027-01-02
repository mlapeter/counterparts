/**
 * AN ERASE BESIDE SOMEBODY WHO HAS THE FILE OPEN (2027-01-01), which on a server the backup always does. The `-wal` can't
 * be emptied then, so the erased words stay in it a while. The erase does not wait for that, says what it still waits
 * for, does nothing twice, and is `complete` when the words have left, and not before. A connection with a read open
 * stands in for the backup. Invented words, a temp folder.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { overdueDeletionFindings } from "../src/adapters/claude-code/doctor.js";
import { runOnce } from "../src/adapters/claude-code/bin/runner.js";
import { finishBeside, ownerRemoval, sweepHeldRemovals, sweepSteps } from "../src/adapters/cli/removal.js";
import { CLAIM_LEASE_MS, besideWaiting, chasedUnsaid, filesWaiting, holdForRemoval, nextHoldAt, overdueHolds } from "../src/core/removal-hold.js";
import { openDb } from "../src/core/store/db.js";
import type { Db } from "../src/core/store/db.js";
import { REMOVAL_HOLD_MS, Store } from "../src/core/store/index.js";
import { pastRound, walRound } from "../src/core/store/write-ahead.js";

const HOUR = CLAIM_LEASE_MS;
const WORD = "quillbarrowvz";
let root: string;
let s: Store;
let clock: number;
let id: string;
let readers: Db[];

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-erase-beside-"));
  clock = Date.now();
  readers = [];
  s = Store.open({ dir: join(root, "store"), snapshotsDir: join(root, "snaps"), timeZone: "UTC", now: () => clock });
  // As on Linux: the Mac's own SQLite cuts the file short when it begins again.
  s["ops"].exec("PRAGMA journal_size_limit = -1");
  for (let i = 0; i < 40; i++) s.put({ type: "memory", kind: "fact", body: `Note number ${String(i)} about the orchard.` });
  id = s.put({ type: "memory", kind: "fact", body: `${WORD} `.repeat(2000) });
  expect(holdForRemoval(s, id).ok).toBe(true);
  clock += REMOVAL_HOLD_MS + 60_000;
});
afterEach(() => {
  for (const r of readers) r.close();
  s.close();
  rmSync(root, { recursive: true, force: true });
});

const main = (): string => join(root, "store", "counterparts.sqlite");
const index = (): string => join(root, "store", "cache", "cache.sqlite");
/** The files that have the word in them. */
const holding = (): string[] => [main(), `${main()}-wal`, index(), `${index()}-wal`].filter((f) => existsSync(f) && readFileSync(f).includes(WORD)).map((f) => f.split("/").at(-1)!);
/** Somebody with a read open on this file, until they are closed. */
function reader(file: string): Db {
  const r = openDb(file);
  r.exec("BEGIN");
  r.get("SELECT COUNT(*) AS n FROM sqlite_master");
  readers.push(r);
  return r;
}
const leave = (r: Db): void => {
  readers = readers.filter((x) => x !== r);
  r.close();
};
const stages = (): string[] => s.removalRecord(id).map((r) => r.stage);
/** A sweep that never waits, as a server's: which steps it did, and the longest it held anybody up. */
function swept(): { steps: string[]; longest: number; nextIn: number | null; beside: readonly string[]; erased: number; failed: number } {
  const did: string[] = [];
  let longest = 0;
  const it = sweepSteps(s, { now: clock, wait: false, onStep: (n) => void did.push(n) });
  for (;;) {
    const from = performance.now();
    const step = it.next();
    longest = Math.max(longest, performance.now() - from);
    if (step.done === true) return { steps: did, longest, nextIn: step.value.nextAt === null ? null : step.value.nextAt - clock, beside: step.value.beside, erased: step.value.erased.length, failed: step.value.failed.length };
  }
}

describe("with the store's file read by somebody all the time", () => {
  test("nobody waits, every step is done once, and the record says what is still waited for", () => {
    reader(main());
    const first = swept();
    expect(first.longest).toBeLessThan(2_500);
    expect(first).toMatchObject({ erased: 1, failed: 0, nextIn: HOUR, beside: [main()] });
    expect(first.steps).toContain("store file");
    expect(stages().slice(-3)).toEqual(["dark", "chased", "chased"]);
    expect(holding()).toContain("counterparts.sqlite-wal");
    // For a build from before this it is an erase past its blanking: hidden, as it is here.
    expect(s.deniedIds()).toContain(id);

    const was = readFileSync(`${main()}-wal`).length;
    for (let n = 0; n < 5; n++) {
      clock += HOUR + 1;
      expect(swept()).toMatchObject({ steps: [], erased: 0, failed: 0, nextIn: HOUR, beside: [main()] });
    }
    // No VACUUM, and no row: the backup has nothing to send.
    expect(readFileSync(`${main()}-wal`)).toHaveLength(was);
    expect(stages().slice(-3)).toEqual(["dark", "chased", "chased"]);
    expect([chasedUnsaid(s), nextHoldAt(s)]).toEqual([[], null]);
  }, 30_000);

  test("it is complete once the words have left: not when the reader has, and not when the file begins again over a few of them", () => {
    const r = reader(main());
    swept();
    leave(r);
    clock += HOUR;
    expect(holding()).toContain("counterparts.sqlite-wal");
    expect([swept().nextIn, stages().at(-1)]).toEqual([HOUR, "chased"]);

    // Copied into the database, and the next writes begin the file again: a new round, with the old one's rest behind it.
    const other = openDb(main());
    other.get("PRAGMA wal_checkpoint(FULL)");
    const round = walRound(main())!;
    s.setMeta("a.note", "a small write");
    expect(walRound(main())).not.toBe(round);
    expect([holding(), pastRound(main(), round)]).toEqual([["counterparts.sqlite-wal"], false]);
    clock += HOUR;
    expect([swept().nextIn, stages().at(-1)]).toEqual([HOUR, "chased"]);

    // Emptied, by whoever does that: the look that follows says it, with no sweep needed.
    other.get("PRAGMA wal_checkpoint(TRUNCATE)");
    other.close();
    expect(holding()).toEqual([]);
    expect(finishBeside(s)).toEqual([]);
    expect(stages().at(-1)).toBe("complete");
    expect(finishBeside(s)).toEqual([]);
    expect(stages().filter((x) => x === "complete")).toHaveLength(1);
    expect(swept()).toMatchObject({ steps: [], nextIn: null, beside: [] });
  }, 30_000);

  test("written over to its end by ordinary writes, it is complete with nobody emptying it", () => {
    const r = reader(main());
    swept();
    leave(r);
    openDb(main()).get("PRAGMA wal_checkpoint(FULL)");
    let writes = 0;
    while (holding().length > 0 && writes < 400) {
      expect(finishBeside(s)).toEqual([main()]);
      expect(stages().at(-1)).toBe("chased");
      s.setMeta("a.note", "x".repeat(30_000 + writes++));
    }
    expect([writes > 1, holding()]).toEqual([true, []]);
    // What is left of the older round is pages without the word, which the look can't know.
    while (finishBeside(s).length > 0 && writes++ < 400) s.setMeta("a.note", "y".repeat(30_000 + writes));
    expect([stages().at(-1), holding()]).toEqual(["complete", []]);
  }, 30_000);

  test("waiting is not a failure: nobody is told for a day, then doctor says what keeps it, and it is looked at daily", () => {
    reader(main());
    swept();
    clock += 24 * HOUR;
    expect([overdueHolds(s, clock), overdueDeletionFindings(s, clock)]).toEqual([[], []]);
    clock += HOUR;
    expect(overdueHolds(s, clock)).toMatchObject([{ id, unfinished: true, beside: true }]);
    const [said] = overdueDeletionFindings(s, clock);
    expect(said!.detail).toStartWith("1 deletion almost finished: the memory is erased, but something has kept the store open");
    expect(said!.detail).not.toContain("still not erased");
    expect(said!.fix).not.toContain("counterparts remove");
    expect(swept().nextIn).toBe(24 * HOUR);
  }, 30_000);

  test("the same for the index's file, and for both", () => {
    reader(main());
    const r = reader(index());
    expect([...swept().beside].sort()).toEqual([index(), main()].sort());
    leave(r);
    openDb(index()).get("PRAGMA wal_checkpoint(TRUNCATE)");
    expect([finishBeside(s), stages().at(-1)]).toEqual([[main()], "chased"]);
    for (const x of readers) leave(x);
    openDb(main()).get("PRAGMA wal_checkpoint(TRUNCATE)");
    expect([finishBeside(s), stages().at(-1), holding()]).toEqual([[], "complete", []]);
  }, 30_000);
});

test("the background worker, a process of its own, doesn't keep others from saving while it meets the reader", async () => {
  // Online the server saves to the same store on its one thread, and waits for whoever holds the write lock.
  const script = join(root, "saver.ts");
  writeFileSync(script, `
    import { openDb } from ${JSON.stringify(join(import.meta.dir, "../src/core/store/db.ts"))};
    import { existsSync } from "node:fs";
    const r = openDb(${JSON.stringify(main())});
    r.exec("BEGIN");
    r.get("SELECT COUNT(*) AS n FROM sqlite_master");
    const w = openDb(${JSON.stringify(main())}, { busyTimeoutMs: 0 });
    let longest = 0;
    let last = performance.now();
    console.log("ready");
    // Ten seconds at most, or a worker that waits for it would wait for good.
    while (!existsSync(${JSON.stringify(join(root, "stop"))}) && performance.now() < 10_000) {
      try {
        w.exec("BEGIN IMMEDIATE");
        w.exec("ROLLBACK");
        last = performance.now();
      } catch {
        longest = Math.max(longest, performance.now() - last);
      }
      await Bun.sleep(10);
    }
    // Kept to the end: one nobody names any more is closed for us.
    r.close();
    console.log(Math.round(longest));`);
  const saver = Bun.spawn([process.execPath, script], { stdout: "pipe", stderr: "inherit" });
  const out = saver.stdout.getReader();
  await out.read();
  await runOnce({ config: { dataDir: join(root, "store"), injectionBudgetBytes: 9000, snapshots: { daily: false } }, embedder: null, build: null, now: () => clock } as Parameters<typeof runOnce>[0]);
  writeFileSync(join(root, "stop"), "");
  const longest = Number(new TextDecoder().decode((await out.read()).value));
  await saver.exited;
  expect(stages().slice(-3)).toEqual(["dark", "chased", "chased"]);
  expect(longest).toBeLessThan(2_500);
}, 60_000);

test("the worker beside a server leaves the files to the server, and says so; on a person's own computer it does them", async () => {
  const run = (walPages?: number): Promise<unknown> =>
    runOnce({ config: { dataDir: join(root, "store"), injectionBudgetBytes: 9000, snapshots: { daily: false } }, embedder: null, build: null, now: () => clock, ...(walPages === undefined ? {} : { walPages }) } as Parameters<typeof runOnce>[0]);
  await run(5_000);
  expect([filesWaiting(s).map((w) => w.id), stages().slice(-3)]).toEqual([[id], ["dark", "chased", "chased"]]);
  expect(s.row(id)!.body).toBe("");
  // The store came back to a computer of its own: whoever sweeps next ends it.
  await run();
  expect([filesWaiting(s), stages().at(-1), holding()]).toEqual([[], "complete", []]);
}, 60_000);

test("which frames are an older round's", () => {
  const file = join(root, "made.sqlite");
  const [now, old, zeros] = ["00000002bbbbbbbb", "00000001aaaaaaaa", "0000000000000000"];
  const wal = (...frames: string[]): void => {
    const head = Buffer.alloc(32);
    head.writeUInt32BE(4096, 8);
    Buffer.from(now, "hex").copy(head, 16);
    writeFileSync(`${file}-wal`, Buffer.concat([head, ...frames.map((salts) => Buffer.concat([Buffer.alloc(8), Buffer.from(salts, "hex"), Buffer.alloc(8 + 4096)]))]));
  };
  // None, or an empty one: all of it is in the database file, and that was rewritten.
  expect([walRound(file), pastRound(file, old)]).toEqual([null, true]);
  writeFileSync(`${file}-wal`, "");
  expect([walRound(file), pastRound(file, old)]).toEqual([null, true]);
  wal(now, now);
  expect([walRound(file), pastRound(file, old), pastRound(file, now), pastRound(file, now, true)]).toEqual([now, true, false, false]);
  wal(now, old);
  expect([pastRound(file, old), pastRound(file, old, true)]).toEqual([false, false]);
  // A large write taken back leaves zeros, in no round's name: only who has just written over the rest can say they are new.
  wal(now, zeros);
  expect([pastRound(file, old), pastRound(file, old, true)]).toEqual([false, true]);
});

describe("what is different from that", () => {
  test("a step that failed is done again, and keeps the record from saying that only the file is waited for", () => {
    const r = reader(main());
    const real = s.reindexSince;
    s.reindexSince = () => {
      throw new Error("database disk image is malformed");
    };
    swept();
    expect([besideWaiting(s), chasedUnsaid(s).length, stages().filter((x) => x === "chased").length]).toEqual([[], 1, 1]);
    s.reindexSince = real;
    clock += 2 * HOUR;
    expect(swept().steps).toContain("index");
    expect(besideWaiting(s)).toHaveLength(1);
    leave(r);
    openDb(main()).get("PRAGMA wal_checkpoint(TRUNCATE)");
    clock += HOUR;
    swept();
    expect([stages().at(-1), holding()]).toEqual(["complete", []]);
  }, 30_000);

  test("somebody writing just then: the file is not rewritten yet, nobody waits five seconds, and it is tried again", () => {
    const w = openDb(main());
    const it = sweepSteps(s, { now: clock, wait: false, onStep: (n) => void (n === "store file" && w.exec("BEGIN IMMEDIATE")) });
    const from = performance.now();
    while (it.next().done !== true);
    expect(performance.now() - from).toBeLessThan(4_000);
    w.exec("ROLLBACK");
    w.close();
    expect([besideWaiting(s).length, stages().at(-1)]).toEqual([0, "chased"]);
    clock += 2 * HOUR;
    swept();
    expect([stages().at(-1), holding()]).toEqual(["complete", []]);
  }, 30_000);

  test("on a person's own computer nobody has the file open, and it is complete at once", () => {
    const out = ownerRemoval(s, { targetId: id, actor: "owner", reason: "asked", requestedAt: clock });
    expect([out.waits, stages().at(-1), holding()]).toEqual([undefined, "complete", []]);
  });

  test("whoever read it stops, and keeps the file open: the next sweep on a person's own computer empties it and says so", () => {
    const r = reader(main());
    sweepHeldRemovals(s, { now: clock });
    // Past what a round takes before SQLite begins again, so no later one would reach the end of it.
    for (let n = 0; n < 60; n++) s.put({ type: "memory", kind: "fact", body: `Row ${String(n)} `.repeat(3000) });
    r.exec("COMMIT");
    for (let n = 0; n < 200; n++) s.put({ type: "memory", kind: "fact", body: `Later note ${String(n)}.` });
    expect([finishBeside(s), stages().at(-1)]).toEqual([[main()], "chased"]);
    clock += HOUR + 1;
    expect(sweepHeldRemovals(s, { now: clock })).toMatchObject({ beside: [], nextAt: null });
    expect([stages().at(-1), holding()]).toEqual(["complete", []]);
  }, 30_000);

  for (const who of ["the next sweep", "the next run of the worker"] as const) {
    test(`a backup was reading both files and has gone, and nothing at all is saved after: ${who} empties them and says so`, async () => {
      const both = [reader(main()), reader(index())];
      sweepHeldRemovals(s, { now: clock });
      const waits = [stages().at(-1), holding()];
      for (const r of both) leave(r);
      // Looking is not enough, however often: nobody writes, so nobody begins the file again.
      for (let hour = 0; hour < 30; hour++) expect(finishBeside(s).length).toBe(2);
      expect([stages().at(-1), holding()]).toEqual(waits);
      expect(waits).toEqual(["chased", ["counterparts.sqlite-wal", "cache.sqlite-wal"]]);
      clock += HOUR + 1;
      if (who === "the next sweep") expect(sweepHeldRemovals(s, { now: clock })).toMatchObject({ beside: [], nextAt: null });
      // The person's AI has the store open all the while.
      else await runOnce({ config: { dataDir: join(root, "store"), injectionBudgetBytes: 9000, snapshots: { daily: false } }, embedder: null, build: null, now: () => clock } as Parameters<typeof runOnce>[0]);
      expect([stages().at(-1), holding()]).toEqual(["complete", []]);
    }, 30_000);
  }

  test("the owner's erase beside a reader says it is not finished, and the worker's sweep ends it", () => {
    const r = reader(main());
    const out = ownerRemoval(s, { targetId: id, actor: "owner", reason: "asked", requestedAt: clock });
    expect([out.waits, out.unchased.length]).toEqual([true, 1]);
    expect(out.unchased[0]).toContain("-wal file until whatever has the store open lets it go");
    leave(r);
    openDb(main()).get("PRAGMA wal_checkpoint(TRUNCATE)");
    sweepHeldRemovals(s, { now: clock });
    expect(s.removalRecord(id).at(-1)).toMatchObject({ stage: "complete", actor: "owner", reason: "asked" });
    expect(holding()).toEqual([]);
  }, 30_000);
});

test("words another computer's erase took out of what sync keeps: the files are rewritten once, and then only the -wal is waited for", () => {
  sweepHeldRemovals(s, { now: clock });
  s.syncStep((t) => (t.turnOn(), t.set("delete.reclaim", "one")));
  const owed = (): string | null | undefined => s.syncRead((t) => t.get("delete.reclaim"));
  const r = reader(main());
  const first = swept();
  expect(first.steps).toContain("store file");
  expect(first.beside).toEqual([main()]);
  expect(owed()).toStartWith("beside ");
  clock += HOUR;
  const second = swept();
  expect([second.steps, second.beside, second.nextIn]).toEqual([[], [main()], HOUR]);
  // More words meanwhile: all of it again.
  s.syncStep((t) => t.set("delete.reclaim", "two"));
  expect(swept().steps).toContain("store file");
  leave(r);
  s["ops"].get("PRAGMA wal_checkpoint(TRUNCATE)");
  clock += HOUR;
  const last = swept();
  expect([last.beside, owed(), last.nextIn]).toEqual([[], undefined, null]);
  // Said while the files were being rewritten: it stays.
  s.syncStep((t) => t.set("delete.reclaim", "three"));
  sweepHeldRemovals(s, { now: clock, onStep: (n) => void (n === "index file" && s.syncStep((t) => t.set("delete.reclaim", "four"))) });
  expect(owed()).toBe("four");
});
