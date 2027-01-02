/**
 * ONE MEMORY CORRECTED ON TWO COMPUTERS, APART (builder C, 2027-01-02): both
 * corrections are kept, and which is right is one question, the same on every
 * computer. Through the doors a session uses. Real stores and rounds; invented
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
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-c-two-"));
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
type Door = (c: Computer, x: Ref, text: string) => Promise<Ref>;
const writes = (how?: string): Door => async (c, x, text) => String((await c.remember({ text, updates: x, ...(how === undefined ? {} : { how }) }))["id"]);
const settles = (how: string): Door => async (c, x, text) => {
  const id = await save(c, text);
  await say(c, id, x, how);
  return id;
};
const say = async (c: Computer, holds: Ref, over: Ref, how: string): Promise<void> => void (await c.server.call("remember", { settle: { holds, over, how } }));
async function remove(c: Computer, id: Ref, undo = false): Promise<void> {
  await c.server.call("recall", undo ? { handle: "deleted" } : { ids: [id] });
  await c.server.call("remember", { remove: { id, ...(undo ? { undo: true } : {}) } });
}
/** The questions nobody has answered, by their two memories. */
const asked = (c: Computer): string[] => c.store.contradictions({ state: "unsettled", limit: 50 }).map((p) => `${p.id} ${[p.a, p.b].sort().join(" ")}`);
const between = (c: Computer, x: Ref, y: Ref): unknown => asked(c).map((q) => q.split(" ").slice(1).sort().join(" ") === [x, y].sort().join(" "));

const FIRST = "The ferry leaves at six from the north pier.";
const SEVEN = "The ferry leaves at seven from the south pier.";
const NINE = "The ferry leaves at nine from the long jetty.";
const TEN = "The ferry leaves at ten from the old slipway.";

/** One memory corrected on each computer, a minute apart, none having heard of the others. */
async function apart(door: Door, ...texts: string[]): Promise<{ cs: Computer[]; x: Ref; by: Ref[] }> {
  const cs: Computer[] = [];
  for (const [n] of texts.entries()) cs.push(await add(["laptop", "desk", "attic"][n] as string));
  const x = await save(cs[0] as Computer, FIRST);
  await rounds(...cs);
  const by: Ref[] = [];
  for (const [n, text] of texts.entries()) {
    pass(60_000);
    by.push(await door(cs[n] as Computer, x, text));
  }
  await rounds(...cs);
  return { cs, x, by };
}

const DOORS: [string, Door][] = [["remember with updates, corrected", writes("corrected")], ["remember, then settle corrected", settles("corrected")]];
for (const [name, door] of DOORS)
  describe(name, () => {
    test("both are kept and are one question, the same on both and on a new computer", async () => {
      const { cs, x, by } = await apart(door, SEVEN, NINE);
      const late = await add("porch");
      await rounds(late, ...cs);
      for (const c of [...cs, late]) expect([c.name, c.store.row(x)?.archived, by.map((y) => c.store.row(y)?.archived), between(c, by[0]!, by[1]!)]).toEqual([c.name, 1, [0, 0], [true]]);
      expect(new Set([...cs, late].flatMap(asked)).size).toBe(1);
      await rounds(late, ...cs);
      for (const c of [...cs, late]) expect(asked(c)).toHaveLength(1);
    });

    test("answered on one, it is answered on the other", async () => {
      const { cs, by } = await apart(door, SEVEN, NINE);
      pass(60_000);
      await say(cs[1]!, by[0]!, by[1]!, "corrected");
      await rounds(...cs);
      for (const c of cs) expect([c.name, asked(c), by.map((y) => c.store.row(y)?.archived)]).toEqual([c.name, [], [0, 1]]);
    });

    test("the same words on both: no question", async () => {
      const { cs } = await apart(door, SEVEN, SEVEN);
      for (const c of cs) expect([c.name, asked(c)]).toEqual([c.name, []]);
    });

    test("three computers: one question at a time, the next after an answer", async () => {
      const { cs, by } = await apart(door, SEVEN, NINE, TEN);
      for (const c of cs) expect([c.name, between(c, by[0]!, by[1]!)]).toEqual([c.name, [true]]);
      pass(60_000);
      await say(cs[2]!, by[1]!, by[0]!, "corrected");
      await rounds(...cs);
      for (const c of cs) expect([c.name, between(c, by[1]!, by[2]!)]).toEqual([c.name, [true]]);
      pass(60_000);
      await say(cs[0]!, by[2]!, by[1]!, "changed");
      await rounds(...cs);
      for (const c of cs) expect([c.name, asked(c)]).toEqual([c.name, []]);
    });

    test("two of three say the same: one question, and none after it", async () => {
      const { cs, by } = await apart(door, SEVEN, SEVEN, TEN);
      for (const c of cs) expect([c.name, asked(c).map((q) => q.includes(by[2]!))]).toEqual([c.name, [true]]);
    });
  });

const takeBack = (c: Computer, x: Ref, y: Ref): void => expect(c.did(() => undo(c.store, { pair: String(c.store.contradictionBetween(x, y)?.id), actor: "owner" })).ok).toBe(true);
for (const end of ["the first correction is taken back", "one of the two is deleted"])
  for (const who of ["was off all the while", "joins later"])
    test(`answered, the answer taken back, then ${end}: no question is left, also on a computer that ${who} and heard all but the end at once`, async () => {
      const off = who === "joins later" ? null : await add("porch");
      const [a, b] = [await add("laptop"), await add("desk")];
      const x = await save(a, FIRST);
      await rounds(a, b, ...(off === null ? [] : [off]));
      pass(60_000);
      const one = await writes("corrected")(a, x, SEVEN);
      pass(60_000);
      const two = await writes("corrected")(b, x, NINE);
      await rounds(a, b);
      pass(60_000);
      await say(b, one, two, "corrected");
      await rounds(a, b);
      pass(60_000);
      takeBack(a, one, two);
      await rounds(a, b);
      const late = off ?? (await add("porch"));
      await rounds(late);
      for (const c of [a, b, late]) expect([c.name, between(c, one, two)]).toEqual([c.name, [true]]);
      pass(60_000);
      if (end === "one of the two is deleted") {
        await remove(b, one);
        await rounds(a, b);
        for (let i = 0; i < 3; i += 1) {
          pass(25 * HOUR);
          await rounds(a, b, late);
        }
      } else takeBack(b, one, x);
      await rounds(a, b, late);
      for (const c of [a, b, late]) expect([c.name, asked(c)]).toEqual([c.name, []]);
    });

test("changed on both: no question, as on one computer", async () => {
  for (const door of [writes(), writes("changed"), settles("changed")]) {
    const { cs, x } = await apart(door, SEVEN, NINE);
    for (const c of cs) expect([c.name, c.store.row(x)?.archived, asked(c)]).toEqual([c.name, 0, []]);
    for (const c of open) c.server.counterpart.close();
    open = [];
    rmSync(root, { recursive: true, force: true });
    root = mkdtempSync(join(tmpdir(), "counterparts-sync-c-two-"));
    log = new FakeLog(() => clock);
  }
});

test("one of them is corrected again before the two meet: the question is about what it became", async () => {
  const [a, b] = [await add("laptop"), await add("desk")];
  const x = await save(a, FIRST);
  await rounds(a, b);
  const correct = writes("corrected");
  const seven = await correct(a, x, SEVEN);
  pass(60_000);
  const ten = await correct(a, seven, TEN);
  const nine = await correct(b, x, NINE);
  await rounds(a, b);
  for (const c of [a, b]) expect([c.name, between(c, ten, nine)]).toEqual([c.name, [true]]);
});

describe("one of the two is deleted later", () => {
  test("its question goes with it, and comes back when the delete is undone", async () => {
    const { cs, by } = await apart(writes("corrected"), SEVEN, NINE);
    await remove(cs[0]!, by[1]!);
    await rounds(...cs);
    for (const c of cs) expect([c.name, c.store.isHeld(by[1]!)]).toEqual([c.name, true]);
    for (const c of cs) expect([c.name, asked(c), (await c.server.call("recall", { ids: [by[0]!] })).structuredContent["memories"]]).toEqual([c.name, [], [expect.objectContaining({ standing: expect.not.stringContaining(by[1]!) })]]);
    await remove(cs[1]!, by[1]!, true);
    await rounds(...cs);
    for (const c of cs) expect([c.name, between(c, by[0]!, by[1]!)]).toEqual([c.name, [true]]);
  });

  test("deleted before the other computer's correction is heard of, and undone: it is asked then", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const x = await save(a, FIRST);
    await rounds(a, b);
    const seven = await writes("corrected")(a, x, SEVEN);
    await remove(a, seven);
    pass(60_000);
    const nine = await writes("corrected")(b, x, NINE);
    await rounds(a, b);
    await remove(a, seven, true);
    await rounds(a, b);
    for (const c of [a, b]) expect([c.name, between(c, seven, nine)]).toEqual([c.name, [true]]);
  });

  test("erased: no question and none of its words; of three, the other two are asked about", async () => {
    for (const texts of [[SEVEN, NINE], [SEVEN, NINE, TEN]]) {
      const { cs, by } = await apart(writes("corrected"), ...texts);
      await remove(cs[0]!, by[1]!);
      await rounds(...cs);
      pass(25 * HOUR);
      await rounds(...cs);
      await rounds(...cs);
      for (const c of cs) {
        expect([c.name, c.store.isErased(by[1]!)]).toEqual([c.name, true]);
        expect([c.name, texts.length === 2 ? asked(c) : between(c, by[0]!, by[2]!)]).toEqual([c.name, texts.length === 2 ? [] : [true]]);
        const left = c.store.syncRead((t) => [...t.db.all("SELECT * FROM contradictions"), ...t.db.all("SELECT * FROM contradiction_settles"), ...t.db.all("SELECT * FROM sync_state")]);
        expect(JSON.stringify(left)).not.toContain("long jetty");
      }
      for (const c of open) c.server.counterpart.close();
      open = [];
      rmSync(root, { recursive: true, force: true });
      root = mkdtempSync(join(tmpdir(), "counterparts-sync-c-two-"));
      log = new FakeLog(() => clock);
    }
  });
});
