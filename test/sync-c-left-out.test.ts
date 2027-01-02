/**
 * WHAT A READING OF THE ROWS LEAVES OUT (builder C, 2027-01-01). Sync was off
 * here, something was done to a memory, and another computer deleted it
 * meanwhile. The rows that are read when sync is turned on leave it out, with
 * all that hangs on it, so nothing says what was done. It is owed, and goes
 * when the delete is undone, whoever undoes it; if the memory is erased, the
 * note goes too. Real stores and rounds; invented text; hermetic.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sweepHeldRemovals } from "../src/adapters/cli/removal.js";
import { ROUND, syncRound, turnOn } from "../src/adapters/sync/round.js";
import { supersede } from "../src/core/reconsolidation.js";
import { STATE } from "../src/core/sync/tables.js";
import { FakeLog } from "../src/core/sync/fake-log.js";
import { computer, picture } from "./sync-d-fixture.js";
import type { Ref } from "../src/core/sync/types.js";
import type { Computer } from "./sync-d-fixture.js";

const HOUR = 3_600_000;
const WORDS = "Odile keeps the spare greenhouse key under the blue watering can.";
let root: string;
let log: FakeLog;
let open: Computer[];
let clock: number;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-c-left-"));
  clock = Date.UTC(2026, 11, 1, 12);
  log = new FakeLog(() => clock);
  open = [];
});
afterEach(() => {
  for (const c of open) c.server.counterpart.close();
  rmSync(root, { recursive: true, force: true });
});
async function add(name: string): Promise<Computer> {
  const c = await computer(root, name, log, clock);
  open.push(c);
  return c;
}
function pass(ms: number): void {
  clock += ms;
  for (const c of open) c.now = clock;
}
async function rounds(...cs: Computer[]): Promise<void> {
  for (let i = 0; i < 2; i += 1) for (const c of cs) expect((await syncRound(c.store, () => log, { between: () => void sweepHeldRemovals(c.store) })).stopped).toBeNull();
}
const save = async (c: Computer, text: string): Promise<Ref> => String((await c.remember({ text }))["id"]);
async function remove(c: Computer, id: Ref, undo = false): Promise<void> {
  await c.server.call("recall", undo ? { handle: "deleted" } : { ids: [id] });
  await c.server.call("remember", { remove: { id, ...(undo ? { undo: true } : {}) } });
}
const pairOf = (c: Computer, x: Ref, y: Ref): unknown => {
  const p = c.store.contradictionBetween(x, y);
  return p === undefined ? null : [p.state, p.how, p.holds, p.source];
};

/** What is done while sync is off, and what it has to have come to, everywhere. */
const KINDS: Record<string, { readonly does: (s: Computer["store"], x: Ref, y: Ref) => void; readonly came: (c: Computer, x: Ref, y: Ref) => unknown; readonly to: (x: Ref, y: Ref) => unknown }> = {
  "a settle": {
    does: (s, x, y) => void supersede(s, { holds: y, over: x, how: "corrected", source: "settle", actor: "owner", why: "it was moved" }),
    came: (c, x, y) => [c.store.row(x)?.archived, pairOf(c, x, y)],
    to: (_x, y) => [1, ["settled", "corrected", y, "settle"]],
  },
  "a question": {
    does: (s, x, y) => void s.flagContradiction({ id: "ctr_0000000000aa", x, y, source: "dream", day: s.livedDay() }),
    came: (c, x, y) => pairOf(c, x, y),
    to: () => ["unsettled", null, null, "dream"],
  },
  "a feeling": {
    does: (s, x) => void s.addFeelings(x, [{ whose: "owner", core: "calm", emotion: "relieved", strength: 0.5, carriedBy: "it was where she said" }]),
    came: (c, x) => c.store.feelingsFor(x).map((f) => [f.emotion, f.carried_by]),
    to: () => [["relieved", "it was where she said"]],
  },
  "a tag": {
    does: (s, x) => void s.tagMemory(x, ["lantern"], "said"),
    came: (c, x) => c.store.tagsOf(x).map((t) => t.tag),
    to: () => ["lantern"],
  },
  "a link": {
    does: (s, x, y) => void s.linkSame(y, x, "night"),
    came: (c, x) => c.store.sameLinksOf([x]).get(x)?.length,
    to: () => 1,
  },
  "a dream's merge": {
    does: (s, x, y) => {
      const made = s.put({ type: "memory", kind: "fact", body: "Two notes on the greenhouse and its key.", source: "authored", meta: { dream: "drm_eeeeeeeeeeee", mergedFrom: [x, y] } } as never);
      for (const old of [x, y]) s.supersedeInto(old, made, "dream-merge");
    },
    // The merge itself: its originals stay as they are on the others, as after any night made with sync off (`defaults.ts#MERGE_DAY_ARCHIVES`).
    came: (c) => c.store.list({ type: "memory" }).map((id) => c.store.row(id)!).filter((r) => r.body === "Two notes on the greenhouse and its key." && r.archived === 0 && !c.store.isHeld(r.id)).length,
    to: () => 1,
  },
};

/** The process dies with the old rows out of the queue and the new ones not read yet; the next round goes on. */
async function killedBetween(c: Computer): Promise<void> {
  const real = c.store.syncStep.bind(c.store);
  let out = false;
  (c.store as { syncStep: unknown }).syncStep = (f: never, o: never) => {
    if (out) throw new Error("killed");
    const r = real(f, o);
    if (c.store.syncRead((t) => t.get(STATE.GAP_SINCE)) !== undefined) out = true;
    return r;
  };
  await syncRound(c.store, () => log, {}).catch(() => undefined);
  (c.store as { syncStep: unknown }).syncStep = real;
  expect(out).toBe(true);
  // Its lease runs out by the real clock.
  c.store.syncStep((t) => t.set(ROUND.LEASE, null));
}

describe("done while sync was off here, to a memory deleted meanwhile on another computer", () => {
  for (const [kind, k] of Object.entries(KINDS)) {
    async function start(killed: boolean): Promise<{ a: Computer; b: Computer; x: Ref; y: Ref }> {
      const [a, b] = [await add("laptop"), await add("desk")];
      const [x, y] = [await save(a, WORDS), await save(a, "The greenhouse key hangs by the kitchen door now.")];
      await rounds(a, b);
      a.store.syncStep((t) => t.turnOff());
      pass(60_000);
      k.does(a.store, x, y);
      await remove(b, x);
      await rounds(b);
      turnOn(a.store, (await log.identity()).log);
      if (killed) await killedBetween(a);
      await rounds(a, b);
      expect(a.store.isHeld(x)).toBe(true);
      return { a, b, x, y };
    }
    for (const undoes of ["here", "there"])
      for (const killed of [false, true])
        test(`${kind}: undone ${undoes}${killed ? ", the process killed between taking the rows out and reading them again" : ""}, it is everywhere`, async () => {
          const { a, b, x, y } = await start(killed);
          pass(HOUR);
          const c = undoes === "here" ? a : b;
          await remove(c, x, true);
          await rounds(c, a, b);
          const late = await add("attic");
          await rounds(late, a, b);
          for (const s of [a, b, late]) {
            expect([s.name, s.store.isHeld(x), s.store.row(x)?.body, k.came(s, x, y)]).toEqual([s.name, false, WORDS, k.to(x, y)]);
            if (kind !== "a dream's merge") expect(picture(s)).toEqual(picture(a));
          }
        });

    test(`${kind}: erased, the note goes and nothing says its words`, async () => {
      const { a, b, x } = await start(false);
      for (let i = 0; i < 3; i += 1) {
        pass(20 * HOUR);
        await rounds(a, b);
      }
      expect([a, b].map((c) => c.store.isErased(x))).toEqual([true, true]);
      const kept = JSON.stringify(a.store.syncRead((t) => [t.db.all("SELECT * FROM sync_state"), t.db.all("SELECT * FROM sync_queue"), t.db.all("SELECT * FROM sync_aside")]));
      expect(kept).not.toContain("delete.left.");
      expect(kept).not.toMatch(/watering can|where she said/);
      const page = await log.read((await log.identity()).log, 0, 1_000);
      expect(JSON.stringify(page)).not.toMatch(/watering can|where she said/);
    });
  }
});
