/**
 * A CORRECTION IS ERASED (builder C, 2027-01-01; K-1): what it corrected stays
 * put away, and what it changed stays faded and is labelled earlier, as on one
 * computer, on every computer and on a new one. Here the less plain cases: the
 * corrected one is deleted as well, a chain of corrections loses its last, and
 * a night made the newer one. Real stores and rounds; invented text; hermetic.
 */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sweepHeldRemovals } from "../src/adapters/cli/removal.js";
import { syncRound, turnOn } from "../src/adapters/sync/round.js";
import { supersede } from "../src/core/reconsolidation.js";
import { FakeLog } from "../src/core/sync/fake-log.js";
import { computer, picture } from "./sync-d-fixture.js";
import type { Ref } from "../src/core/sync/types.js";
import type { Computer } from "./sync-d-fixture.js";

const HOUR = 3_600_000;
let root: string;
let log: FakeLog;
let open: Computer[];
let clock: number;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-c-erased-"));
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
async function aDayAndMore(a: Computer, b: Computer): Promise<void> {
  for (let i = 0; i < 2; i += 1) {
    pass(20 * HOUR);
    await rounds(a, b);
  }
}
const correct = (c: Computer, holds: Ref, over: Ref): void => c.did(() => void expect(supersede(c.store, { holds, over, how: "corrected", source: "settle", actor: "owner" }).ok).toBe(true));
const stands = (c: Computer, id: Ref): unknown => [c.store.row(id)?.body ?? "", c.store.row(id)?.archived, c.store.row(id)?.archived_reason];
const ONE = "The ferry leaves at six from the north pier.";
const TWO = "The ferry leaves at seven from the south pier.";
const THREE = "The ferry leaves at eight from the long jetty.";

for (const undone of [true, false])
  test(`the corrected one is deleted as well, after its correction${undone ? ", and that delete is undone: it is put away still" : ": both are erased"}`, async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const [x, y] = [await save(a, ONE), await save(a, TWO)];
    await rounds(a, b);
    correct(a, y, x);
    await rounds(a, b);
    await remove(b, y);
    await rounds(b, a);
    pass(20 * HOUR);
    await remove(a, x);
    await rounds(a, b);
    pass(5 * HOUR);
    await rounds(a, b);
    for (const c of [a, b]) expect([c.name, c.store.isErased(y), c.store.isErased(x), c.store.isHeld(x)]).toEqual([c.name, true, false, true]);
    if (undone) await remove(b, x, true);
    await rounds(b, a);
    await aDayAndMore(a, b);
    for (const c of [a, b]) expect([c.name, c.store.isErased(x)]).toEqual([c.name, !undone]);
    const late = await add("attic");
    await rounds(late, a, b);
    if (undone) for (const c of [a, b, late]) expect([c.name, stands(c, x)]).toEqual([c.name, [ONE, 1, "corrected"]]);
    else expect(late.store.row(x)?.body ?? "").toBe("");
    expect(picture(b)).toEqual(picture(a));
  });

for (const where of ["laptop", "desk"])
  test(`a chain of corrections, the last one erased from the ${where}: the earlier two stay put away everywhere`, async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const [x, y, z] = [await save(a, ONE), await save(a, TWO), await save(a, THREE)];
    await rounds(a, b);
    correct(a, y, x);
    await rounds(a, b);
    pass(60_000);
    correct(b, z, y);
    await rounds(b, a);
    await remove(where === "laptop" ? a : b, z);
    await rounds(a, b);
    await aDayAndMore(a, b);
    const late = await add("attic");
    await rounds(late, a, b);
    for (const c of [a, b, late]) expect([c.name, stands(c, x), stands(c, y), c.store.row(z)?.body ?? ""]).toEqual([c.name, [ONE, 1, "corrected"], [TWO, 1, "corrected"], ""]);
  });

test("a night made the newer one of two, and that one is erased: the two it was made of stand the same on every computer", async () => {
  const [a, b] = [await add("laptop"), await add("desk")];
  const [x, y] = [await save(a, ONE), await save(a, TWO)];
  await rounds(a, b);
  let made = "";
  a.did(() => {
    made = a.store.put({ type: "memory", kind: "fact", body: "Two notes on when the ferry goes.", source: "authored", meta: { dream: "drm_eeeeeeeeeeee", mergedFrom: [x, y] } } as never);
    for (const over of [x, y]) expect(supersede(a.store, { holds: made, over, how: "changed", source: "dream-merge", actor: "dream" }).ok).toBe(true);
  });
  await rounds(a, b);
  expect(b.store.row(made)?.archived).toBe(0);
  await remove(b, made);
  await rounds(b, a);
  await aDayAndMore(a, b);
  for (const c of [a, b]) expect([c.name, c.store.isErased(made)]).toEqual([c.name, true]);
  const late = await add("attic");
  await rounds(late, a, b);
  const now = (c: Computer): unknown => [x, y].map((id) => [stands(c, id), Math.round(c.store.physicsOf(id).fade! * 1e6)]);
  for (const c of [b, late]) expect([c.name, now(c)]).toEqual([c.name, now(a)]);
  expect(a.store.row(x)?.archived).toBe(0);
});

for (const off of [false, true])
  for (const how of ["corrected", "changed", "updated", "pressure"])
    test(`one that gave way (${how})${off ? " while sync was off" : ""}, and what it gave way to is erased: a computer that joins later has it as the others do`, async () => {
      const [a, b] = [await add("laptop"), await add("desk")];
      const [x, y] = [await save(a, ONE), await save(a, TWO)];
      await rounds(a, b);
      if (off) a.store.syncStep((t) => t.turnOff());
      a.did(() => {
        if (how === "updated") a.store.supersedeInto(x, y, "updated");
        else expect(supersede(a.store, { holds: y, over: x, how: how === "changed" ? "changed" : "corrected", source: how === "pressure" ? "pressure" : "settle", actor: "owner" }).ok).toBe(true);
      });
      if (off) turnOn(a.store, (await log.identity()).log);
      await rounds(a, b);
      await remove(b, y);
      await rounds(b, a);
      await aDayAndMore(a, b);
      const late = await add("attic");
      await rounds(late, a, b);
      const now = (c: Computer): unknown => [stands(c, x), Math.round(c.store.physicsOf(x).fade! * 1e6), c.store.row(y)?.body ?? ""];
      for (const c of [b, late]) expect([c.name, now(c)]).toEqual([c.name, now(a)]);
      expect(a.store.row(x)?.archived).toBe(how === "changed" ? 0 : 1);
    });

for (const how of ["corrected", "changed"])
  test(`${how} by one that is erased since: a computer that joins later says so in the same words, and names no id that isn't there`, async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const x = await save(a, ONE);
    await rounds(a, b);
    const y = String((await a.remember({ text: TWO, updates: x, how }))["id"]);
    await rounds(a, b);
    await remove(b, y);
    await rounds(b, a);
    await aDayAndMore(a, b);
    const late = await add("attic");
    await rounds(late, a, b);
    const says = async (c: Computer): Promise<unknown> => ((await c.server.call("recall", { ids: [x] })).structuredContent["memories"] as { standing?: string }[])[0]?.standing;
    expect(late.store.row(y)?.body ?? "").toBe("");
    for (const c of [a, b, late]) expect([c.name, await says(c)]).toEqual([c.name, how === "corrected" ? "corrected; the correction was erased" : "earlier; its replacement was erased"]);
  });
