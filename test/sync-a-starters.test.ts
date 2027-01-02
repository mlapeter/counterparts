/**
 * AN UPDATE OF COUNTERPARTS THAT WRITES ITS STARTER NOTES ANEW (`core/told.ts#reviseTold`), on computers that sync.
 * It runs as a store opens, outside any door, so nobody is told. These say what a person has then, on each computer.
 */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { syncRound } from "../src/adapters/sync/round.js";
import { FakeLog } from "../src/core/sync/fake-log.js";
import { readRows } from "../src/core/sync/merge/rows.js";
import { TOLD_SET_KEY, TOLD_SET_VERSION, reviseTold, toldSet } from "../src/core/told.js";
import { plantTold as plantV2, toldSet as toldSetV2 } from "./fixtures/told-v2.js";
import { computer } from "./sync-d-fixture.js";
import type { Computer } from "./sync-d-fixture.js";

const DAY = 86_400_000;
let root: string;
let log: FakeLog;
let clock: number;
let a: Computer;
let b: Computer;
beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-starters-"));
  clock = Date.UTC(2026, 11, 1, 12);
  log = new FakeLog(() => clock);
  [a, b] = [await computer(root, "a", log, clock), await computer(root, "b", log, clock)];
  for (const c of [a, b]) {
    c.store.fenceWith(() => false);
    plantV2(c.store, "local");
  }
});
afterEach(() => {
  for (const c of [a, b]) c.server.counterpart.close();
  rmSync(root, { recursive: true, force: true });
});
async function rounds(...cs: Computer[]): Promise<void> {
  clock += 1_000;
  for (const c of [a, b]) c.now = clock;
  for (const c of [...cs, ...cs]) expect((await syncRound(c.store, () => log)).stopped).toBeNull();
}
const entries = async (): Promise<number> => {
  const page = await log.read((await log.identity()).log, 0, 5_000);
  return page.ok ? page.entries.length : -1;
};
const notes = (c: Computer): string[] => c.store.toldIds().map((id) => c.store.row(id)).filter((r) => r?.archived === 0).map((r) => `${r?.title ?? ""}|${r?.body ?? ""}`).sort();
const words = (set: readonly { title: string; body: string }[]): string[] => set.map((m) => `${m.title}|${m.body}`).sort();
const update = (c: Computer): void => expect(reviseTold(c.store)?.failed).toBe(0);
const changed = toldSetV2("local").find((m) => toldSet("local").some((n) => n.title === m.title && n.body !== m.body)) as { title: string; body: string };

test("one is updated days before the other: each has its own build's notes, each of them once, and nothing is sent", async () => {
  await rounds(a, b);
  const was = await entries();
  update(a);
  await rounds(a, b);
  expect([notes(a), notes(b)]).toEqual([words(toldSet("local")), words(toldSetV2("local"))]);
  for (let i = 0; i < 3; i += 1) {
    clock += DAY;
    await rounds(a, b);
  }
  expect(reviseTold(a.store)).toBeNull();
  update(b);
  await rounds(a, b);
  expect([notes(a), notes(b)]).toEqual([words(toldSet("local")), words(toldSet("local"))]);
  expect([a, b].map((c) => c.store.getMeta(TOLD_SET_KEY))).toEqual([TOLD_SET_VERSION, TOLD_SET_VERSION]);
  expect(await entries()).toBe(was);
  expect(a.store.syncRead((t) => t.db.get("SELECT 1 FROM sync_state WHERE key = 'gapSince'"))).toBeUndefined();
});

test("all rows are read again after the update: a starter still goes nowhere", async () => {
  update(a);
  const { drafts, left } = readRows(a.store, { computer: "cmp_a", heldBack: () => null });
  const told = new Set(a.store.toldIds());
  expect(drafts.filter((d) => JSON.stringify(d).includes("Told: "))).toEqual([]);
  expect([...left].filter((l) => told.has(l.id)).length).toBe(told.size);
});

test("one the person changed goes to the other computer, and neither's update touches it", async () => {
  const id = a.store.toldIds().find((x) => a.store.row(x)?.title === changed.title) as string;
  await a.remember({ text: "Told, not lived: I keep what Odile says, and she may change it.", updates: id, how: "was-wrong" });
  await rounds(a, b);
  const mine = (c: Computer): string[] => c.store.list({ type: "memory", archived: false }).map((m) => c.store.row(m)?.body ?? "").filter((t) => t.includes("Odile"));
  expect([mine(a).length, mine(b).length]).toEqual([1, 1]);
  const was = await entries();
  update(a);
  await rounds(a, b);
  update(b);
  await rounds(a, b);
  expect([mine(a), mine(b)]).toEqual([mine(a), mine(a)]);
  expect([mine(a).length, await entries()]).toEqual([1, was]);
  // The other's own starter of that title stands beside it there.
  expect(notes(b).filter((n) => n.startsWith(`${changed.title}|`)).length).toBe(1);
});

test("one the person let go of, or marked, here: the other keeps its own", async () => {
  const [x, y] = a.store.toldIds() as [string, string];
  a.did(() => a.store.archive(x, "let-go"));
  await a.server.call("remember", { text: "Odile asked about this one.", tags: ["kiln"], updates: y, how: "changed" });
  await rounds(a, b);
  update(a);
  update(b);
  await rounds(a, b);
  expect(notes(b)).toEqual(words(toldSet("local")));
});
