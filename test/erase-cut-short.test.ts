/**
 * AN ERASE CUT SHORT IS FINISHED BY THE NEXT SWEEP (2027-01-01). The process
 * died after the memory went dark and before its row was blanked: nobody could
 * reach it, nobody would ask again, and its words stayed in the database.
 * Invented words, a temp folder, the files read as bytes.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { overdueDeletionFindings } from "../src/adapters/claude-code/doctor.js";
import { run } from "../src/adapters/cli/index.js";
import { ownerRemoval, sweepHeldRemovals } from "../src/adapters/cli/removal.js";
import { CLAIM_LEASE_MS, dueHolds, holdForRemoval, nextHoldAt, overdueHolds, releaseHold, unfinishedErases } from "../src/core/removal-hold.js";
import { REMOVAL_HOLD_MS, Store } from "../src/core/store/index.js";

let root: string;
let clock: number;
let open: Store[];
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-cut-short-"));
  clock = Date.UTC(2026, 11, 1, 12);
  open = [];
});
afterEach(() => {
  for (const s of open.splice(0)) s.close();
  rmSync(root, { recursive: true, force: true });
});

const store = (): Store => {
  const s = Store.open({ dir: join(root, "store"), snapshotsDir: join(root, "snaps"), now: () => (clock += 1_000), timeZone: "UTC" });
  open.push(s);
  return s;
};
const put = (s: Store, body: string, title?: string): string => s.put({ type: "memory", kind: "fact", body, ...(title === undefined ? {} : { title }) });
const holding = (what: string): string[] =>
  (readdirSync(join(root, "store"), { recursive: true, withFileTypes: true }) as unknown as { name: string; parentPath: string; isFile(): boolean }[])
    .filter((f) => f.isFile() && readFileSync(join(f.parentPath, f.name)).includes(what))
    .map((f) => f.name);
const stages = (s: Store, id: string): string[] => s.removalRecord(id).map((r) => r.stage);

/** An erase whose process dies as this stage is written, `n` times over. */
function diesAt(stage: string, n = 1): { onEvent: (name: string, data: Record<string, unknown>) => void } {
  return {
    onEvent: (name, data) => {
      if (name === "cli.removal.stage" && data["stage"] === stage && --n === 0) throw new Error("killed");
    },
  };
}

describe("an erase that died after `dark`", () => {
  test("the owner's: left alone while it might be running, then finished, words, record and all, for the reason it was asked", () => {
    const s = store();
    const id = put(s, "The zanzibarrow ledger is under the stairs.", "Quillfeather");
    const other = put(s, "The boat is moored at the north pier.");
    expect(() => ownerRemoval(s, { targetId: id, actor: "owner", reason: "asked twice", requestedAt: clock }, diesAt("dark"))).toThrow("killed");
    expect(stages(s, id)).toEqual(["requested", "dark"]);
    expect(unfinishedErases(s)).toMatchObject([{ id, actor: "owner", reason: "asked twice" }]);

    expect(sweepHeldRemovals(s, { now: clock + CLAIM_LEASE_MS / 2 })).toMatchObject({ due: 0, erased: [] });
    expect(s.row(id)!.body).toContain("zanzibarrow");
    // A server comes back for it.
    expect(nextHoldAt(s)).not.toBeNull();

    clock += CLAIM_LEASE_MS * 2;
    expect(sweepHeldRemovals(s, { now: clock })).toMatchObject({ due: 1, erased: [{ id, unchased: 0 }], failed: [], nextAt: null });
    expect(stages(s, id)).toEqual(["requested", "dark", "erasing", "chased", "complete"]);
    expect(s.removalRecord(id).at(-1)).toMatchObject({ actor: "owner", reason: "asked twice" });
    for (const w of ["anzibarrow", "uillfeather"]) expect([w, holding(w)]).toEqual([w, []]);
    expect(s.has(other)).toBe(true);
    expect(sweepHeldRemovals(s, { now: clock + 9 * CLAIM_LEASE_MS })).toMatchObject({ due: 0, erased: [] });
  });

  test("a sweep's own: its hold is over, so no list of holds has it, and it is finished all the same", () => {
    const s = store();
    const id = put(s, "The zanzibarrow ledger is under the stairs.");
    expect(holdForRemoval(s, id).ok).toBe(true);
    clock += REMOVAL_HOLD_MS + 60_000;
    expect(sweepHeldRemovals(s, { now: clock, ...diesAt("dark") }).failed).toHaveLength(1);
    expect(dueHolds(s, clock + 99 * CLAIM_LEASE_MS)).toEqual([]);
    clock += CLAIM_LEASE_MS * 2;
    sweepHeldRemovals(s, { now: clock });
    expect([s.row(id)!.body, holding("zanzibarrow")]).toEqual(["", []]);
  });

  test("one that keeps failing is tried again later each time, and by one sweep at a time", () => {
    const s = store();
    const id = put(s, "The zanzibarrow ledger is under the stairs.");
    expect(() => ownerRemoval(s, { targetId: id, actor: "owner", reason: "asked", requestedAt: clock }, diesAt("dark"))).toThrow();
    clock += CLAIM_LEASE_MS * 2;
    const now = clock;
    // Another sweep comes by while this one has it.
    let inner: unknown = null;
    sweepHeldRemovals(s, {
      now,
      onEvent: (name, data) => {
        if (name !== "cli.removal.stage" || data["stage"] !== "chased" || inner !== null) return;
        inner = sweepHeldRemovals(s, { now }).erased;
      },
    });
    expect(inner).toEqual([]);
    expect(stages(s, id).filter((x) => x === "erasing")).toHaveLength(1);
  });
});

describe("an erase that can't blank the row", () => {
  const jam = (s: Store): void => s["ops"].exec("CREATE TRIGGER jam BEFORE UPDATE OF body ON memories WHEN NEW.body = '' BEGIN SELECT RAISE(ABORT, 'jammed'); END");

  test("is a failure each time, never said to be done, and is listed as overdue until it is", () => {
    const s = store();
    const id = put(s, "The zanzibarrow ledger is under the stairs.");
    holdForRemoval(s, id);
    jam(s);
    clock += REMOVAL_HOLD_MS + 60_000;
    expect(sweepHeldRemovals(s, { now: clock })).toMatchObject({ erased: [], failed: [{ id, why: "words-left", attempt: 1 }] });
    // It may be one running now.
    expect(overdueHolds(s, clock)).toEqual([]);
    for (let i = 1; i <= 3; i++) {
      clock += 25 * CLAIM_LEASE_MS;
      expect(overdueHolds(s, clock)).toMatchObject([{ id, unfinished: true }]);
      expect(sweepHeldRemovals(s, { now: clock })).toMatchObject({ erased: [], failed: [{ id, why: "words-left", attempt: i }] });
      expect(overdueHolds(s, clock)).toMatchObject([{ id, claims: i + 1, unfinished: true }]);
    }
    expect(stages(s, id).filter((x) => x === "chased" || x === "complete")).toEqual([]);
    const [said] = overdueDeletionFindings(s, clock);
    expect(said!.detail).toContain("1 deletion cut short: the memory is hidden for good, but the words are still in the store.");
    // It may have been asked for in a terminal: nothing says where.
    expect(said!.detail).not.toContain("in chat");
    expect(said!.fix).toContain("finishes it by itself");
    expect(said!.fix).not.toContain("counterparts remove");

    s["ops"].exec("DROP TRIGGER jam");
    clock += 25 * CLAIM_LEASE_MS;
    expect(sweepHeldRemovals(s, { now: clock })).toMatchObject({ erased: [{ id, unchased: 0 }], failed: [] });
    expect([overdueHolds(s, clock), stages(s, id).slice(-2), holding("zanzibarrow")]).toEqual([[], ["chased", "complete"], []]);
  });

  test("the console says so, and doesn't call it removed", async () => {
    const s = store();
    const id = put(s, "The zanzibarrow ledger is under the stairs.");
    jam(s);
    const said: string[] = [];
    const code = await run(["remove", id, "--confirm", "--dir", join(root, "store")], { io: { out: (l) => said.push(l), err: (l) => said.push(l), prompt: async () => id } });
    expect(code).not.toBe(0);
    expect(said.join("\n")).toContain("removal not finished");
    expect(said.join("\n")).not.toContain(`Removed ${id}`);
  });
});

test("what nobody erased is never one: a memory on its hold, one undone, one never deleted", () => {
  const s = store();
  const held = put(s, "The glaze kiln needs a new flue.");
  const undone = put(s, "The garden gate sticks in the rain.");
  const plain = put(s, "The boat is moored at the north pier.");
  holdForRemoval(s, held);
  holdForRemoval(s, undone);
  releaseHold(s, undone);
  expect(unfinishedErases(s)).toEqual([]);
  sweepHeldRemovals(s, { now: clock + CLAIM_LEASE_MS * 3 });
  expect([held, undone, plain].map((id) => s.row(id)!.body === "")).toEqual([false, false, false]);
});

describe("with sync on", () => {
  const erases = (s: Store): number => s.syncRead((t) => t.db.all("SELECT 1 FROM sync_queue WHERE kind = 'erase'"))!.length;

  test.each([false, true])("killed while the memory and its copies go dark, sync %p: none of them has", (sync) => {
    const s = store();
    if (sync) s.syncStep((t) => void t.turnOn());
    const id = put(s, "The zanzibarrow ledger is under the stairs.");
    const append = s.appendRemovalRecord.bind(s);
    s.appendRemovalRecord = (note, opts) => {
      const seq = append(note, opts);
      if (note.stage === "dark") throw new Error("killed");
      return seq;
    };
    expect(() => ownerRemoval(s, { targetId: id, actor: "owner", reason: "asked", requestedAt: clock })).toThrow("killed");
    s.appendRemovalRecord = append;
    expect([stages(s, id), s.isErased(id), s.row(id)!.body.includes("zanzibarrow")]).toEqual([["requested"], false, true]);
  });

  test("an erase cut short was told of when it went dark, and isn't told of again when it is finished", () => {
    const s = store();
    s.syncStep((t) => void t.turnOn());
    const id = put(s, "The zanzibarrow ledger is under the stairs.");
    const ask = { targetId: id, actor: "owner" as const, reason: "asked", requestedAt: clock };
    // Dark and the telling are one write: cut short inside it, there is neither.
    const append = s.appendRemovalRecord.bind(s);
    s.appendRemovalRecord = (note, opts) => {
      const seq = append(note, opts);
      if (note.stage === "dark") throw new Error("killed");
      return seq;
    };
    expect(() => ownerRemoval(s, ask)).toThrow("killed");
    s.appendRemovalRecord = append;
    expect([erases(s), stages(s, id), s.isErased(id)]).toEqual([0, ["requested"], false]);
    // And just after it.
    const real = s.withAction.bind(s) as (...a: unknown[]) => unknown;
    (s as { withAction: unknown }).withAction = (...a: unknown[]) => {
      real(...a);
      throw new Error("killed");
    };
    expect(() => ownerRemoval(s, ask)).toThrow("killed");
    (s as { withAction: unknown }).withAction = real;
    expect([erases(s), stages(s, id).at(-1)]).toEqual([1, "dark"]);
    clock += CLAIM_LEASE_MS * 2;
    expect(sweepHeldRemovals(s, { now: clock })).toMatchObject({ erased: [{ id, unchased: 0 }], failed: [] });
    expect([erases(s), s.row(id)!.body, holding("zanzibarrow")]).toEqual([1, "", []]);
  });

  test("a memory brought back after its erase, by an undo taken in time elsewhere, is never taken for one cut short; erased again, it can be", () => {
    const s = store();
    const id = put(s, "The boat is moored at the north pier.");
    for (const stage of ["requested", "dark", "chased", "complete", "restored"] as const) s.appendRemovalRecord({ memoryId: id, stage, actor: "self", reason: "asked" });
    expect(unfinishedErases(s)).toEqual([]);
    clock += CLAIM_LEASE_MS * 99;
    sweepHeldRemovals(s, { now: clock });
    expect(s.row(id)!.body).toContain("north pier");
    s.appendRemovalRecord({ memoryId: id, stage: "dark", actor: "owner", reason: "asked again" });
    expect(unfinishedErases(s)).toMatchObject([{ id, actor: "owner", reason: "asked again" }]);
  });
});
