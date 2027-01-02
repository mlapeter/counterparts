/**
 * THE SAME WORDS SAVED ON TWO COMPUTERS, one of them corrected before its
 * computer heard of the other (builder C, 2027-01-02): only the correction
 * stands, everywhere, whichever the account hears first. Said again by somebody
 * whose computer had the correction, they are a new memory. Through the doors a session uses. Real stores and rounds; invented
 * text; hermetic.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sweepHeldRemovals } from "../src/adapters/cli/removal.js";
import { syncRound } from "../src/adapters/sync/round.js";
import { undo } from "../src/core/reconsolidation.js";
import { FakeLog } from "../src/core/sync/fake-log.js";
import { computer } from "./sync-d-fixture.js";
import type { Ref } from "../src/core/sync/types.js";
import type { Computer } from "./sync-d-fixture.js";

const HOUR = 3_600_000;
let root: string;
let log: FakeLog;
let open: Computer[];
let clock: number;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-c-same-"));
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
  for (let i = 0; i < 3; i += 1) for (const c of cs) expect((await syncRound(c.store, () => log, { between: () => void sweepHeldRemovals(c.store) })).stopped).toBeNull();
}
const save = async (c: Computer, text: string): Promise<Ref> => String((await c.remember({ text }))["id"]);
const say = async (c: Computer, holds: Ref, over: Ref, how: string): Promise<void> => void (await c.server.call("remember", { settle: { holds, over, how } }));
async function remove(c: Computer, id: Ref, undo = false): Promise<void> {
  await c.server.call("recall", undo ? { handle: "deleted" } : { ids: [id] });
  await c.server.call("remember", { remove: { id, ...(undo ? { undo: true } : {}) } });
}
/** Said once more: what the door answers. */
const again = async (c: Computer, text: string): Promise<unknown> => (await c.server.call("remember", { text })).structuredContent["reason"] ?? null;
const asked = (c: Computer): string[] => c.store.contradictions({ state: "unsettled", limit: 50 }).map((p) => p.id);
const takeBack = (c: Computer, x: Ref, y: Ref): void => {
  const [p, q] = c.store.syncRead((t) => [t.here(x), t.here(y)]) as [Ref, Ref];
  expect(c.did(() => undo(c.store, { pair: String(c.store.contradictionBetween(p, q)?.id), actor: "owner" })).ok).toBe(true);
};

const OLD = "The kiln is lit on Mondays by the river gate.";
const NEW = "The kiln is lit on Thursdays by the upper barn.";
/** In recall here, with just these words. */
const standing = (c: Computer, text: string): number => c.store.list({ type: "memory", archived: false }).filter((x) => c.store.row(x)?.body === text && c.store.holdState(x) === null).length;
const all = (cs: readonly Computer[]): unknown => cs.map((c) => [c.name, standing(c, OLD), standing(c, NEW)]);
const only = (cs: readonly Computer[], old: number, now: number): unknown => cs.map((c) => [c.name, old, now]);
const correct = async (c: Computer, x: Ref, how: string): Promise<Ref> => String((await c.remember({ text: NEW, updates: x, how }))["id"]);

interface Apart {
  readonly a: Computer;
  readonly b: Computer;
  readonly third: Computer;
  readonly mine: Ref;
  readonly theirs: Ref;
  readonly now: Ref;
}
/** Saved on the laptop, and a minute later on the desk; corrected on the laptop, which hasn't heard of the desk's. `first`: who the account hears first. */
async function apart(how: string, first: "laptop" | "desk", skew = 0): Promise<Apart> {
  const [a, b, third] = [await add("laptop"), await add("desk"), await add("attic")];
  await save(a, "A quiet green barrel stood by the mill.");
  await rounds(a, b, third);
  const real = clock;
  const at = (c: Computer, plus: number): void => void (c.now = real + plus + (c === a ? skew : 0));
  at(a, 60_000);
  const mine = await save(a, OLD);
  at(b, 120_000);
  const theirs = await save(b, OLD);
  at(a, 180_000);
  const now = await correct(a, mine, how);
  clock = real + 240_000;
  for (const c of open) at(c, 240_000);
  const order = first === "laptop" ? [a, b] : [b, a];
  await rounds(...order, third);
  await rounds(...order, third);
  return { a, b, third, mine, theirs, now };
}

for (const how of ["corrected", "changed"])
  for (const first of ["laptop", "desk"] as const)
    describe(`${how} on the laptop, and the account hears the ${first} first`, () => {
      // "changed" keeps the older one in recall, at half its strength: as one memory, not two.
      const old = how === "corrected" ? 0 : 1;
      for (const [clockIs, skew] of [["right", 0], ["three hours ahead", 3 * HOUR], ["three hours behind", -3 * HOUR]] as const)
        test(`the two are one on all, also on a computer that joins later; the laptop's clock ${clockIs}`, async () => {
          const { a, b, third, mine, now } = await apart(how, first, skew);
          const late = await add("porch");
          await rounds(late, a, b, third);
          const cs = [a, b, third, late];
          expect(all(cs)).toEqual(only(cs, old, 1));
          for (const c of cs) {
            const here = c.store.syncRead((t) => [t.here(mine), t.here(now)]) as [Ref, Ref];
            expect([c.name, c.store.contradictionBetween(...here)?.how, asked(c)]).toEqual([c.name, how, []]);
          }
        });

      test("the correction is taken back: one is in recall again, everywhere", async () => {
        const { a, b, third, mine, now } = await apart(how, first);
        pass(60_000);
        takeBack(a, mine, now);
        await rounds(a, b, third);
        const late = await add("porch");
        await rounds(late, a, b, third);
        const cs = [a, b, third, late];
        expect(all(cs)).toEqual(only(cs, 1, 1));
      });

      test("taken back on the desk, by the name it has there", async () => {
        const { a, b, third, theirs, now } = await apart(how, first);
        pass(60_000);
        takeBack(b, theirs, now);
        await rounds(b, a, third);
        expect(all([a, b, third])).toEqual(only([a, b, third], 1, 1));
      });

      for (const which of ["old", "new"] as const)
        for (const where of ["laptop", "desk"] as const)
          test(`then the ${which} one is deleted on the ${where}, and its words are gone everywhere`, async () => {
            const { a, b, third, mine, theirs, now } = await apart(how, first);
            pass(60_000);
            const c = where === "laptop" ? a : b;
            await remove(c, which === "new" ? now : where === "laptop" ? mine : theirs);
            await rounds(c, a, b, third);
            for (let i = 0; i < 3; i += 1) {
              pass(25 * HOUR);
              await rounds(a, b, third);
            }
            const late = await add("porch");
            await rounds(late, a, b, third);
            const cs = [a, b, third, late];
            const text = which === "old" ? OLD : NEW;
            for (const x of cs) expect([x.name, x.store.list({ type: "memory", archived: true }).filter((m) => x.store.row(m)?.body === text)]).toEqual([x.name, []]);
            expect(all(cs)).toEqual(which === "old" ? only(cs, 0, 1) : only(cs, old, 0));
          });
    });

describe("said again", () => {
  for (const who of ["attic", "porch"])
    test(`after the correction, on the ${who}, which had heard it: a repeat; and over the correction, a new memory everywhere`, async () => {
      const { a, b, third, now } = await apart("corrected", "desk");
      const late = await add("porch");
      await rounds(late);
      pass(HOUR);
      // The correction stands, so the same words are a repeat, wherever they were said first.
      for (const c of [a, b, third, late]) expect([c.name, await again(c, OLD)]).toEqual([c.name, "duplicate-content"]);
      // Said over the correction, somebody means it.
      const c = who === "attic" ? third : late;
      const id = String((await c.remember({ text: OLD, updates: c.store.syncRead((t) => t.here(now)) as Ref, how: "changed" }))["id"]);
      expect(c.store.row(id)?.body).toBe(OLD);
      await rounds(late, a, b, third);
      const cs = [a, b, third, late];
      expect(all(cs)).toEqual(only(cs, 1, 1));
    });

  test("on one that had heard, and before that on one that was off: the first is new, the other is the old one", async () => {
    const [a, b, off] = [await add("laptop"), await add("desk"), await add("attic")];
    const x = await save(a, "A quiet green barrel stood by the mill.");
    expect(x).not.toBe("");
    await rounds(a, b, off);
    const mine = await save(a, OLD);
    pass(60_000);
    await save(off, OLD);
    pass(60_000);
    const now = await correct(a, mine, "corrected");
    await rounds(a, b);
    pass(60_000);
    await b.remember({ text: OLD, updates: now, how: "changed" });
    await rounds(b, a);
    await rounds(off, a, b);
    expect(all([a, b, off])).toEqual(only([a, b, off], 1, 1));
  });
});

describe("said again on a computer that has them from another", () => {
  /** Saved on the laptop, heard by all, and corrected there, which all hear too. */
  async function heard(): Promise<{ cs: [Computer, Computer, Computer]; x: Ref; now: Ref }> {
    const cs: [Computer, Computer, Computer] = [await add("laptop"), await add("desk"), await add("attic")];
    const x = await save(cs[0], OLD);
    await rounds(...cs);
    pass(HOUR);
    const now = await correct(cs[0], x, "corrected");
    await rounds(...cs);
    pass(HOUR);
    return { cs, x, now };
  }

  test("before anybody corrects them: a repeat, and the correction then stands alone everywhere", async () => {
    const [a, b, c] = [await add("laptop"), await add("desk"), await add("attic")];
    const x = await save(a, OLD);
    await rounds(a, b, c);
    pass(HOUR);
    expect(await again(b, OLD)).toBe("duplicate-content");
    await correct(c, x, "corrected");
    await rounds(b, c, a);
    expect(all([a, b, c])).toEqual(only([a, b, c], 0, 1));
  });

  test("the correction is on its 24 hours: a repeat still, since its delete can be undone; erased, a new memory everywhere", async () => {
    const { cs, now } = await heard();
    const [a, b, c] = cs;
    await remove(a, now);
    await rounds(...cs);
    expect(await again(b, OLD)).toBe("duplicate-content");
    for (let i = 0; i < 3; i += 1) {
      pass(25 * HOUR);
      await rounds(...cs);
    }
    await save(c, OLD);
    await rounds(c, a, b);
    expect(all(cs)).toEqual(only(cs, 1, 0));
  });

  for (const [where, same] of [["the same project", true], ["another project", false]] as const)
    test(`in ${where}: ${same ? "a repeat" : "a memory of its own, on every computer, as in two folders on one"}`, async () => {
      const [a, b, c] = [await add("laptop"), await add("desk"), await add("attic")];
      const at = (x: Computer, project: string): unknown => x.store.syncStep((t) => t.setAddress(`/work/${x.name}`, `example.org/${project}`, clock));
      at(a, "kiln");
      at(b, same ? "kiln" : "orchard");
      const x = await save(a, OLD);
      await rounds(a, b, c);
      pass(HOUR);
      expect(await again(b, OLD)).toBe(same ? "duplicate-content" : "minted");
      await rounds(b, c, a);
      pass(HOUR);
      await correct(c, x, "corrected");
      const late = await add("porch");
      await rounds(c, b, a, late);
      expect(all([a, b, c, late])).toEqual(only([a, b, c, late], same ? 0 : 1, 1));
    });

  test("the old one itself was deleted: a new memory", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const x = await save(a, OLD);
    await rounds(a, b);
    pass(HOUR);
    await remove(a, x);
    await rounds(a, b);
    pass(HOUR);
    await save(b, OLD);
    await rounds(b, a);
    expect(all([a, b])).toEqual(only([a, b], 1, 0));
  });
});

test("a night let it go on one computer only, and there it is said again: the one the others have, and a delete takes it everywhere", async () => {
  const [a, b, third] = [await add("laptop"), await add("desk"), await add("attic")];
  const x = await save(a, OLD);
  await rounds(a, b, third);
  b.store.archive(x, "pruned");
  pass(HOUR);
  const y = await save(b, OLD);
  await rounds(b, a, third);
  expect(all([a, b, third])).toEqual(only([a, b, third], 1, 0));
  await remove(b, y);
  await rounds(b, a, third);
  expect(all([a, b, third])).toEqual(only([a, b, third], 0, 0));
});

test("said with another capital and a space more, where it came by sync: a repeat, as on one computer", async () => {
  const [a, b] = [await add("laptop"), await add("desk")];
  await save(a, OLD);
  await rounds(a, b);
  const other = OLD.toUpperCase().replace(" ", "  ");
  expect(await again(b, other)).toBe(await again(a, other));
  expect(await again(b, other)).not.toBeNull();
});

test("faded here and told anew elsewhere: it is in recall, nothing replaced it", async () => {
  const [a, b] = [await add("laptop"), await add("desk")];
  await save(a, "A quiet green barrel stood by the mill.");
  await rounds(a, b);
  const mine = await save(a, OLD);
  a.did(() => a.store.archive(mine, "pruned"));
  pass(60_000);
  await save(b, OLD);
  await rounds(b, a);
  expect(all([a, b])).toEqual(only([a, b], 1, 0));
});

test("corrected on both, each its own: one old memory, and which is right is a question", async () => {
  const [a, b] = [await add("laptop"), await add("desk")];
  await save(a, "A quiet green barrel stood by the mill.");
  await rounds(a, b);
  const [x, y] = [await save(a, OLD), await save(b, OLD)];
  pass(60_000);
  await correct(a, x, "corrected");
  await b.remember({ text: "The kiln is lit on Sundays by the long wall.", updates: y, how: "corrected" });
  await rounds(a, b);
  const late = await add("porch");
  await rounds(late, a, b);
  for (const c of [a, b, late]) expect([c.name, standing(c, OLD), asked(c).length]).toEqual([c.name, 0, 1]);
});

test("corrected to the same words on both, and that correction taken back and then erased: a computer that was off all along ends as the others", async () => {
  const [a, b, off] = [await add("laptop"), await add("desk"), await add("attic")];
  const x = await save(a, OLD);
  await rounds(a, b, off);
  const said: Ref[] = [];
  for (const c of [a, b]) {
    pass(60_000);
    const y = await save(c, NEW);
    await c.server.call("remember", { settle: { holds: y, over: x, how: "corrected" } });
    said.push(y);
  }
  await rounds(a, b);
  for (const c of [a, b]) expect([c.name, standing(c, OLD), standing(c, NEW)]).toEqual([c.name, 0, 1]);
  for (let i = 0; i < 3; i += 1) {
    pass(60_000);
    const [old, y] = b.store.syncRead((t) => [t.here(x), t.here(said[1] as Ref)]) as [Ref, Ref];
    const pair = b.store.contradictionBetween(old, y);
    if (pair?.state === "settled") takeBack(b, x, said[1] as Ref);
    await rounds(b, a);
  }
  for (const c of [a, b]) expect([c.name, standing(c, OLD)]).toEqual([c.name, 1]);
  await remove(b, b.store.syncRead((t) => t.here(said[1] as Ref)) as Ref);
  await rounds(b, a);
  for (let i = 0; i < 3; i += 1) {
    pass(25 * HOUR);
    await rounds(a, b);
  }
  await rounds(off, a, b);
  const late = await add("porch");
  await rounds(late, a, b, off);
  expect(all([a, b, off, late])).toEqual(only([a, b, off, late], 1, 0));
});
