/** THE LOG DOESN'T GROW BY ITSELF: three invented computers, and what is in the account's log when nobody does anything. */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { syncRound, turnOn } from "../src/adapters/sync/round.js";
import { FakeLog } from "../src/core/sync/fake-log.js";
import type { AnyAction } from "../src/core/sync/types.js";
import { computer } from "./sync-d-fixture.js";
import type { Computer } from "./sync-d-fixture.js";

let root: string;
let log: FakeLog;
let now = 0;
let cs: Computer[];
beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-d-quiet-"));
  now = Date.UTC(2026, 11, 1, 12);
  log = new FakeLog(() => now);
  cs = [];
  for (const name of ["a", "b", "c"]) cs.push(await computer(root, name, log, now));
  for (const c of cs) for (const d of ["2026-11-29", "2026-11-30", "2026-12-01"]) c.store.advanceClock(d);
  for (const c of cs)
    for (let i = 0; i < 3; i += 1) await c.remember({ text: `The ${c.name} lantern number ${String(i)} was lit at dusk.`, tags: ["lantern", c.name], ...(i === 0 ? { people: ["Zed Quill"] } : {}) });
  // And a night of one of them, asked for, won and written down.
  const a = cs[0]!.server;
  await a.call("dream", { phase: "begin" });
  await rounds(1);
  const begun = (await a.call("dream", { phase: "begin" })).structuredContent;
  const dream = begun["dream"];
  expect(begun).toMatchObject({ dream: expect.any(String) });
  await a.call("dream", { phase: "journal", dream, text: "The harbour was all lanterns, and nobody rowed." });
  await rounds(3);
});
afterEach(() => {
  for (const c of cs) c.server.counterpart.close();
  rmSync(root, { recursive: true, force: true });
});
async function rounds(n: number): Promise<number[]> {
  const sizes: number[] = [];
  for (let i = 0; i < n; i += 1) {
    now += 3_600_000;
    for (const c of cs) {
      c.now = now;
      expect((await syncRound(c.store, () => log)).stopped).toBeNull();
    }
    sizes.push((await log.identity()).head);
  }
  return sizes;
}
const same = (n: number): number[] => Array.from({ length: 10 }, () => n);

const nights = async (): Promise<number> => {
  const page = await log.read((await log.identity()).log, 0, 1_000);
  return page.ok ? page.entries.filter((e) => (e.action as AnyAction).kind === "night").length : 0;
};

test("ten rounds with nothing new add nothing", async () => {
  const { head } = await log.identity();
  expect(await nights()).toBe(1);
  expect(await rounds(10)).toEqual(same(head));
});

test("a memory saved and deleted before it went: its delete goes, and nothing else is told again", async () => {
  const { head } = await log.identity();
  const a = cs[0]!;
  const { id } = await a.remember({ text: "A passing thought of no use.", people: ["Zed Quill"] });
  await a.server.call("recall", { ids: [id] });
  expect((await a.server.call("remember", { remove: { id } })).structuredContent["remove"]).toMatchObject({ ok: true });
  expect(await rounds(10)).toEqual(same(head + 1));
});

test("sync off and on again on one of them: its rows are told once more, and then no more; another's night is not", async () => {
  const { head } = await log.identity();
  const a = cs[1]!.store;
  a.syncStep((t) => t.turnOff());
  turnOn(a, (await log.identity()).log);
  const [first, ...after] = await rounds(10);
  // What was done while it was off isn't known, so every row is read. Nine memories and the card.
  expect(first! - head).toBe(10);
  expect(after).toEqual(after.map(() => first!));
  expect(await nights()).toBe(1);
});
