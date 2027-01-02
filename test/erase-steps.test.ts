/**
 * EVERY STEP AFTER THE BLANKING, AND A KILL BEFORE EACH (2027-01-01). Once an erase has blanked the row nobody has the
 * words any more, so whoever finishes it must do every step again, and the record says `complete` only when they have
 * all been done. The points are the code's own list (`STEPS_AFTER_BLANKING`): a step added to it is killed here too.
 * The store has one of everything those steps clean. Invented words, a temp folder, real processes really killed.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { overdueDeletionFindings } from "../src/adapters/claude-code/doctor.js";
import { STEPS_AFTER_BLANKING, ownerRemoval, sweepHeldRemovals, sweepSteps } from "../src/adapters/cli/removal.js";
import { Counterpart } from "../src/core/counterpart.js";
import { CLAIM_LEASE_MS, chasedUnsaid, holdForRemoval, nextHoldAt, releaseHold, overdueHolds } from "../src/core/removal-hold.js";
import { openDb } from "../src/core/store/db.js";
import { REMOVAL_HOLD_MS, Store, indexOwedSince, indexTerms } from "../src/core/store/index.js";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-erase-steps-"));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const embed = (text: string): number[] => {
  const v = Array.from({ length: 32 }, (_, i) => 0.01 * (i + 1));
  for (let i = 0; i < text.length; i++) v[i % 32]! += text.charCodeAt(i) / 1000;
  return v;
};
const dir = (): string => join(root, "store");
const store = (): Store => Store.open({ dir: dir(), snapshotsDir: join(root, "snaps"), timeZone: "UTC", embed });

/** In its title, in its body, and one that is indexed by its stem. */
const MARKS = ["tarnbrookvz", "wexcombevz", "glimmervz"];
const BODY = "We rowed out past wexcombevz before breakfast and counted glimmervzings on the water.";

interface Made {
  readonly id: string;
  readonly other: string;
  readonly fact: string;
}

/** A chapter with its own file, its words wired to another memory, listed in the sidebar and the waiting lists, quoted in a reflection, and a fact on a card written from it. */
function made(): Made {
  const c = Counterpart.open({ dir: dir(), snapshotsDir: join(root, "snaps"), timeZone: "UTC", embed });
  const s = c.store;
  for (let i = 0; i < 20; i++) s.put({ type: "memory", kind: "fact", body: `Note number ${String(i)} about the orchard.` });
  const written = c.appendEpisode("s1", BODY, { title: "Tarnbrookvz morning", scope: "/w" });
  const id = (written as { episodeId: string }).episodeId;
  const other = s.put({ type: "memory", kind: "fact", body: "The boathouse key hangs by the door." });
  const entry = s.put({ type: "memory", kind: "fact", title: "Reflected: the morning", body: `It stayed with me. ${BODY}` });
  s.openReflection({ id: "rfl_0123456789ab", day: s.livedDay(), questions: ["What stayed?"], shown: [id] });
  s.updateReflection("rfl_0123456789ab", { state: "reflected", entry: `It stayed with me. ${BODY}`, entryId: entry, cites: [id] });
  const fact = s.put({ type: "memory", kind: "fact", body: "Likes to row early.", source: "dreamed", meta: { card: { person: "owner" }, sources: [id] } });
  s.writeCueEdges(indexTerms(`Tarnbrookvz ${BODY}`).filter((t) => /vz/.test(t)).map((token) => ({ token, memoryId: other, weight: 1, lastDay: s.livedDay(), source: "use" })));
  s.writeCueEdges([{ token: "orchard", memoryId: other, weight: 1, lastDay: s.livedDay(), source: "use" }]);
  s.setMeta("wake.owner.items", JSON.stringify({ "/w": { day: 0, fp: "x", at: 0, items: [{ id, title: "Tarnbrookvz morning" }] } }));
  c.close();
  writeFileSync(join(root, "sidebar.json"), JSON.stringify({ recent: [{ id, title: "Tarnbrookvz morning" }] }));
  const all = Store.open({ dir: dir(), observer: true });
  expect(all.cueEdgesOf(other).map((e) => e.token).sort()).toEqual(["glimmervz", "orchard", "tarnbrookvz", "wexcombevz"]);
  all.close();
  for (const m of MARKS) expect(holding(m).some((f) => f.endsWith(".md"))).toBe(true);
  expect(holding("Tarnbrookvz")).toContain("sidebar.json");
  return { id, other, fact };
}

/** Every file of the store and the one beside it, read as bytes, whatever the case. */
function holding(mark: string): string[] {
  const files = (readdirSync(dir(), { recursive: true, withFileTypes: true }) as unknown as { name: string; parentPath: string; isFile(): boolean }[]).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name));
  const beside = join(root, "sidebar.json");
  return [...files, ...(existsSync(beside) ? [beside] : [])].filter((f) => readFileSync(f).toString("latin1").toLowerCase().includes(mark.toLowerCase())).map((f) => f.split("/").at(-1)!);
}
const found = (): string[] => MARKS.flatMap((m) => holding(m).map((f) => `${m} in ${f}`));
const last = (s: Store, id: string): string => s.removalRecord(id).at(-1)!.stage;

/** A process that is killed as this step begins. `what` is its erase. */
function killedAt(step: string, what: string): void {
  const script = join(root, "kill.ts");
  const src = (p: string): string => JSON.stringify(join(import.meta.dir, "../src", p));
  writeFileSync(script, `
    import { Store } from ${src("core/store/index.ts")};
    import { ownerRemoval, sweepHeldRemovals } from ${src("adapters/cli/removal.ts")};
    const embed = ${embed.toString()};
    const s = Store.open({ dir: ${JSON.stringify(dir())}, snapshotsDir: ${JSON.stringify(join(root, "snaps"))}, timeZone: "UTC", embed });
    const onStep = (at) => { if (at === ${JSON.stringify(step)}) { process.kill(process.pid, "SIGKILL"); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5000); } };
    ${what}
    console.log("not killed");`);
  const ran = Bun.spawnSync([process.execPath, script], { stdout: "pipe", stderr: "pipe" });
  expect([ran.stdout.toString(), ran.stderr.toString(), ran.signalCode]).toEqual(["", "", "SIGKILL"]);
}

/** Everything the steps clean is clean, and nothing else went. */
function clean(s: Store, m: Made): void {
  expect([last(s, m.id), found()]).toEqual(["complete", []]);
  expect(s.cueEdgesOf(m.other).map((e) => e.token)).toEqual(["orchard"]);
  expect(existsSync(join(root, "sidebar.json"))).toBe(false);
  expect(s.getMeta("wake.owner.items") ?? "").toBe("");
  // Out of sight; erased too, where its own hold has run out.
  expect(s.deniedIds()).toContain(m.fact);
  expect(s.search("orchard", 50)).toHaveLength(20);
  expect(s.search("boathouse").map((h) => h.id)).toEqual([m.other]);
  expect([chasedUnsaid(s), indexOwedSince(s)]).toEqual([[], null]);
}

const OWNERS = (id: string): string => `ownerRemoval(s, { targetId: ${JSON.stringify(id)}, actor: "owner", reason: "asked", requestedAt: Date.now() }, { onStep });`;
const SWEEP = (later: number): string => `sweepHeldRemovals(s, { now: Date.now() + ${String(later)}, onStep });`;
const POINTS = [...STEPS_AFTER_BLANKING, "done"];

describe("killed as a step begins: the next clean-up does every one of them, and only then is it said to be complete", () => {
  for (const point of POINTS) {
    test(`${point}: the owner's erase, a sweep's, and the clean-up after one`, () => {
      const m = made();
      const s0 = store();
      holdForRemoval(s0, m.id);
      s0.close();
      cpSync(dir(), join(root, "held"), { recursive: true });
      const beside = readFileSync(join(root, "sidebar.json"));
      const again = (): void => {
        rmSync(dir(), { recursive: true, force: true });
        cpSync(join(root, "held"), dir(), { recursive: true });
        writeFileSync(join(root, "sidebar.json"), beside);
      };
      const finished = (after: number): void => {
        const s = store();
        // Never said before it is so.
        expect(last(s, m.id)).not.toBe("complete");
        expect(nextHoldAt(s)).not.toBeNull();
        expect(sweepHeldRemovals(s, { now: Date.now() + after })).toMatchObject({ failed: [] });
        clean(s, m);
        s.close();
      };

      killedAt(point, OWNERS(m.id));
      finished(2 * CLAIM_LEASE_MS);

      again();
      killedAt(point, SWEEP(REMOVAL_HOLD_MS + 60_000));
      finished(REMOVAL_HOLD_MS + 3 * CLAIM_LEASE_MS);

      again();
      killedAt(STEPS_AFTER_BLANKING[0]!, OWNERS(m.id));
      killedAt(point, SWEEP(2 * CLAIM_LEASE_MS));
      finished(9 * CLAIM_LEASE_MS);
    }, 60_000);
  }
});

describe("one left by a build from before this", () => {
  /** What 0.4.8 leaves, killed once the row is blank: no note, an index of its own day, the fact still in sight, and its record at `chased`. */
  const asBefore = (m: Made): Store => {
    killedAt(STEPS_AFTER_BLANKING[0]!, OWNERS(m.id));
    const s = store();
    s["ops"].run("DELETE FROM removal_record WHERE memory_id = ?", m.fact);
    s["ops"].run("DELETE FROM meta WHERE key = 'cacheErasing'");
    s["cache"].run("DELETE FROM cache_meta WHERE key = 'vectorsFollowWords'");
    expect([last(s, m.id), s.holdState(m.fact)]).toEqual(["chased", null]);
    return s;
  };

  test("is finished, every step, however long ago it was", () => {
    const m = made();
    const s = asBefore(m);
    s["ops"].run("UPDATE removal_record SET at = at - 7776000000");
    expect(overdueHolds(s, Date.now())).toMatchObject([{ id: m.id, blanked: true }]);
    expect(sweepHeldRemovals(s, { now: Date.now() })).toMatchObject({ failed: [], nextAt: expect.any(Number) });
    clean(s, m);
    expect(s.removalRecord(m.id).at(-1)).toMatchObject({ actor: "owner", reason: "asked" });
    s.close();
  }, 30_000);

  test("four clean-ups at once, each a process: one takes it up, and it is complete once", async () => {
    const m = made();
    asBefore(m).close();
    const script = join(root, "sweep.ts");
    const src = (p: string): string => JSON.stringify(join(import.meta.dir, "../src", p));
    writeFileSync(script, `
      import { existsSync } from "node:fs";
      import { Store } from ${src("core/store/index.ts")};
      import { sweepHeldRemovals } from ${src("adapters/cli/removal.ts")};
      const s = Store.open({ dir: ${JSON.stringify(dir())}, snapshotsDir: ${JSON.stringify(join(root, "snaps"))}, timeZone: "UTC" });
      console.log("ready");
      while (!existsSync(${JSON.stringify(join(root, "go"))})) await Bun.sleep(1);
      sweepHeldRemovals(s, { now: Date.now() + ${String(2 * CLAIM_LEASE_MS)} });
      s.close();`);
    const all = [1, 2, 3, 4].map(() => Bun.spawn([process.execPath, script], { stdout: "pipe", stderr: "inherit" }));
    await Promise.all(all.map(async (p) => void (await p.stdout.getReader().read())));
    writeFileSync(join(root, "go"), "");
    expect(await Promise.all(all.map((p) => p.exited))).toEqual([0, 0, 0, 0]);
    const s = store();
    const stages = (): string[] => s.removalRecord(m.id).map((r) => r.stage);
    // Some other may have had the file open just as it was to be emptied: then a later look says it.
    sweepHeldRemovals(s, { now: Date.now() + 4 * CLAIM_LEASE_MS });
    expect([stages().filter((x) => x === "erasing").length, stages().filter((x) => x === "complete").length]).toEqual([1, 1]);
    clean(s, m);
    s.close();
  }, 60_000);

  test("one it said was complete is not taken up", () => {
    const m = made();
    const s = store();
    ownerRemoval(s, { targetId: m.id, actor: "owner", reason: "asked", requestedAt: Date.now() });
    clean(s, m);
    const was = s.removalRecord(m.id).length;
    sweepHeldRemovals(s, { now: Date.now() + 99 * CLAIM_LEASE_MS });
    expect(s.removalRecord(m.id)).toHaveLength(was);
    s.close();
  });
});

describe("a step that can't be done, and nobody killed", () => {
  test("the index is busy: not complete, its cue words still there, and the clean-up does both", () => {
    const m = made();
    const s = store();
    const other = openDb(join(dir(), "cache/cache.sqlite"));
    other.exec("BEGIN IMMEDIATE");
    const out = ownerRemoval(s, { targetId: m.id, actor: "owner", reason: "asked", requestedAt: Date.now() });
    other.exec("ROLLBACK");
    other.close();
    expect([out.unchased.includes("cache"), out.waits, last(s, m.id)]).toEqual([true, true, "chased"]);
    sweepHeldRemovals(s, { now: Date.now() + 2 * CLAIM_LEASE_MS });
    clean(s, m);
    s.close();
  }, 60_000);

  test("one that never can be is tried further and further apart, and doctor says so until it is done", () => {
    const m = made();
    const s = store();
    const real = s.reindexSince;
    s.reindexSince = () => {
      throw new Error("database disk image is malformed");
    };
    ownerRemoval(s, { targetId: m.id, actor: "owner", reason: "asked", requestedAt: Date.now() });
    let now = Date.now();
    // It may be one running now.
    expect(overdueHolds(s, now)).toEqual([]);
    const waited: number[] = [];
    const told: unknown[] = [];
    let folds = 0;
    for (let i = 0; i < 4; i++) {
      now = chasedUnsaid(s)[0]!.nextAt;
      const next = sweepHeldRemovals(s, { now, onStep: (n) => void (n === "store file" && folds++), onEvent: (name, data) => void (name === "cli.removal.left" && told.push(data)) }).nextAt!;
      waited.push(Math.round((chasedUnsaid(s)[0]!.nextAt - now) / CLAIM_LEASE_MS));
      expect(next).toBeLessThanOrEqual(nextHoldAt(s)!);
      expect(overdueHolds(s, now)).toMatchObject([{ id: m.id, unfinished: true, blanked: true }]);
      const [said] = overdueDeletionFindings(s, now);
      expect(said!.detail).toContain("1 deletion not finished");
      expect(said!.detail).not.toContain("still not erased");
      expect(said!.fix).toContain("finishes it by itself");
      expect(said!.fix).not.toContain("counterparts remove");
    }
    expect(waited).toEqual([2, 4, 8, 16]);
    // The files were rewritten by the erase and by the first try, and not by each one after.
    expect(folds).toBe(1);
    expect(told[0]).toEqual({ target: m.id, steps: "index" });
    expect(last(s, m.id)).toBe("erasing");
    s.reindexSince = real;
    sweepHeldRemovals(s, { now: chasedUnsaid(s)[0]!.nextAt });
    clean(s, m);
    expect(overdueDeletionFindings(s, now).filter((f) => f.detail.includes("not finished"))).toEqual([]);
    s.close();
  }, 60_000);

  test("what was missed before the blanking is on the record's last line, whoever writes it", () => {
    const m = made();
    killedAt(STEPS_AFTER_BLANKING[0]!, OWNERS(m.id));
    const s = store();
    s["ops"].run("UPDATE removal_record SET reason = '1 surface unchased — see the console report' WHERE stage = 'chased'");
    sweepHeldRemovals(s, { now: Date.now() + 2 * CLAIM_LEASE_MS });
    expect(s.removalRecord(m.id).at(-1)!.reason).toBe("asked [1 surface unchased — see the console report]");
    s.close();
  });
});

test("a handoff's earlier versions are complete when it is: after the index and the files", () => {
  const c = Counterpart.open({ dir: dir(), snapshotsDir: join(root, "snaps"), timeZone: "UTC" });
  const s = c.store;
  c.writeHandoff("Next: mend the tarnbrookvz fence by the river before Friday.", { scope: "/w", session: "a" });
  c.writeHandoff("Next: paint the fence, then oil its hinges.", { scope: "/w", session: "a" });
  const earlier = s.earlierHandoffs()[0]!;
  const other = s.put({ type: "memory", kind: "fact", body: "The boathouse key hangs by the door." });
  s.writeCueEdges([{ token: "tarnbrookvz", memoryId: other, weight: 1, lastDay: s.livedDay(), source: "use" }]);
  holdForRemoval(s, earlier.of);
  const steps = sweepSteps(s, { now: Date.now() + REMOVAL_HOLD_MS + 60_000 });
  while (s.removalRecord(earlier.of).at(-1)?.stage !== "chased") steps.next();
  expect([s.row(earlier.id)!.body, last(s, earlier.id), last(s, earlier.of)]).toEqual(["", "chased", "chased"]);
  while (steps.next().done !== true);
  expect([last(s, earlier.id), last(s, earlier.of), holding("tarnbrookvz"), s.cueEdgesOf(other)]).toEqual(["complete", "complete", [], []]);
  c.close();
});

test("a clean-up that finishes an erase leaves what others say and what the person brought back since", () => {
  const m = made();
  const s0 = store();
  const held = s0.put({ type: "memory", kind: "fact", body: "The lanternholdvz is in the cellar." });
  const away = s0.put({ type: "memory", kind: "fact", body: "The drawerawayvz sticks in winter." });
  s0.writeCueEdges(["lanternholdvz", "drawerawayvz"].map((token) => ({ token, memoryId: m.other, weight: 1, lastDay: s0.livedDay(), source: "use" })));
  s0.close();
  killedAt("index", OWNERS(m.id));
  const s = store();
  expect(last(s, m.fact)).toBe("held");
  expect(releaseHold(s, m.fact).ok).toBe(true);
  s.archive(away, "put away");
  expect(holdForRemoval(s, held).ok).toBe(true);
  sweepHeldRemovals(s, { now: Date.now() + 2 * CLAIM_LEASE_MS });
  expect([last(s, m.id), found(), last(s, m.fact)]).toEqual(["complete", [], "released"]);
  expect(s.cueEdgesOf(m.other).map((e) => e.token).sort()).toEqual(["drawerawayvz", "lanternholdvz", "orchard"]);
  s.close();
});
