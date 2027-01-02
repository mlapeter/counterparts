/**
 * WHOSE ANSWER STANDS WHEN MORE HAPPENS TO THE PAIR (builder C, 2027-01-02;
 * K-17, K-18): an answer ends with the erase of either memory, and one it had
 * beaten doesn't come back from a computer that was away; taking one back takes
 * back that one and no other. Real stores and rounds; invented text; hermetic.
 */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sweepHeldRemovals } from "../src/adapters/cli/removal.js";
import { syncRound, turnOn } from "../src/adapters/sync/round.js";
import { supersede, undo } from "../src/core/reconsolidation.js";
import { FakeLog } from "../src/core/sync/fake-log.js";
import { computer } from "./sync-d-fixture.js";
import { afterUndo } from "../src/core/sync/stand-news.js";
import type { Ref } from "../src/core/sync/types.js";
import type { Computer } from "./sync-d-fixture.js";

const HOUR = 3_600_000;
let root: string;
let log: FakeLog;
let open: Computer[];
let clock: number;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-c-answers-"));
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
async function aDay(c: Computer): Promise<void> {
  for (let i = 0; i < 2; i += 1) {
    pass(13 * HOUR);
    await rounds(c);
  }
}
async function aDayAndMore(a: Computer, b: Computer): Promise<void> {
  for (let i = 0; i < 2; i += 1) {
    pass(20 * HOUR);
    await rounds(a, b);
  }
}
type How = "corrected" | "changed" | "open";
const says = (c: Computer, actor: "owner" | "session", how: How, holds: Ref, over: Ref): void => c.did(() => void expect(supersede(c.store, { holds, over, how, source: "settle", actor }).ok).toBe(true));
function takesBack(c: Computer, x: Ref, y: Ref): void {
  const pair = c.store.contradictionBetween(x, y)!.id;
  c.did(() => void expect(undo(c.store, { pair, actor: "owner", why: null }).ok).toBe(true));
  afterUndo(c.store, pair);
}
const answer = (c: Computer, x: Ref, y: Ref): unknown => c.store.contradictionBetween(x, y)?.how ?? null;
const out = (c: Computer, id: Ref): boolean => c.store.row(id)?.archived === 1;
const ONE = "The ferry leaves at six from the north pier.";
const TWO = "The ferry leaves at seven from the south pier.";

const off = (c: Computer): void => void c.store.syncStep((t) => t.turnOff());
const on = async (c: Computer): Promise<void> => void turnOn(c.store, (await log.identity()).log);

for (const how of ["corrected", "changed"] as const) {
  test(`the person's answer over a conversation's, and the one that gave way is erased while a computer has sync off (${how}): the conversation's doesn't come back from there`, async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const [x, y] = [await save(a, ONE), await save(a, TWO)];
    await rounds(a, b);
    says(b, "session", how, y, x);
    says(a, "owner", how, x, y);
    await rounds(a, b);
    await remove(b, y);
    await rounds(b, a);
    off(a);
    await aDay(b);
    await on(a);
    await rounds(a, b);
    await aDayAndMore(a, b);
    const late = await add("attic");
    await rounds(late, a, b);
    expect([a, b, late].map((c) => [c.name, c.store.row(y)?.body ?? "", out(c, x), c.store.row(x)?.fade])).toEqual([a, b, late].map((c) => [c.name, "", false, 1]));
  });

  test(`a conversation's answer waits unsent on a computer that hears the person's, and the erase of the one it holds (${how}): it puts nothing away when it is sent`, async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const [x, y] = [await save(a, ONE), await save(a, TWO)];
    await rounds(a, b);
    says(b, "session", how, y, x);
    says(a, "owner", how, x, y);
    await rounds(a);
    await remove(a, y);
    await aDay(a);
    await aDay(a);
    expect(a.store.isErased(y)).toBe(true);
    await rounds(b, a);
    const late = await add("attic");
    await rounds(late, a, b);
    expect([a, b, late].map((c) => [c.name, out(c, x), c.store.row(x)?.fade])).toEqual([a, b, late].map((c) => [c.name, false, 1]));
  });
}

for (const wasOff of [true, false])
  test(`the person's answer${wasOff ? ", given with sync off," : " waits unsent and"} is over one that is erased by then, and elsewhere a conversation's had put the other away: it is back everywhere`, async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const [x, y] = [await save(a, ONE), await save(a, TWO)];
    await rounds(a, b);
    if (wasOff) off(a);
    says(a, "owner", "corrected", x, y);
    says(b, "session", "corrected", y, x);
    await rounds(b);
    await remove(b, y);
    await aDay(b);
    await aDay(b);
    if (wasOff) await on(a);
    await rounds(a, b);
    await aDayAndMore(a, b);
    const late = await add("attic");
    await rounds(late, a, b);
    expect([a, b, late].map((c) => [c.name, out(c, x)])).toEqual([a, b, late].map((c) => [c.name, false]));
  });

test("the person answers, and the other is erased, with sync off: their answer stands over a conversation's from elsewhere", async () => {
  const [a, b] = [await add("laptop"), await add("desk")];
  const [x, y] = [await save(a, ONE), await save(a, TWO)];
  await rounds(a, b);
  off(a);
  says(a, "owner", "corrected", x, y);
  await remove(a, y);
  for (let i = 0; i < 4; i += 1) {
    pass(13 * HOUR);
    sweepHeldRemovals(a.store);
  }
  expect(a.store.isErased(y)).toBe(true);
  says(b, "session", "corrected", y, x);
  await rounds(b);
  await on(a);
  await rounds(a, b);
  await aDayAndMore(a, b);
  const late = await add("attic");
  await rounds(late, a, b);
  expect([a, b, late].map((c) => [c.name, out(c, x), c.store.row(y)?.body ?? ""])).toEqual([a, b, late].map((c) => [c.name, false, ""]));
});

test("the person takes their answer back where the erase of the other isn't heard yet: the conversation's stands again there before it, and so everywhere", async () => {
  const [a, b] = [await add("laptop"), await add("desk")];
  const [x, y] = [await save(a, ONE), await save(a, TWO)];
  await rounds(a, b);
  says(b, "session", "corrected", y, x);
  says(a, "owner", "corrected", x, y);
  await rounds(a, b);
  await remove(b, y);
  await aDay(b);
  await aDay(b);
  takesBack(a, x, y);
  expect(out(a, x)).toBe(true);
  await rounds(a, b);
  await aDayAndMore(a, b);
  const late = await add("attic");
  await rounds(late, a, b);
  expect([a, b, late].map((c) => [c.name, out(c, x)])).toEqual([a, b, late].map((c) => [c.name, true]));
});

for (const back of [true, false])
  test(`the person's "both stand", given with sync off${back ? "; another answer of theirs is taken back elsewhere" : ""}, and a conversation's later: theirs is the answer everywhere`, async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const [x, y] = [await save(a, ONE), await save(a, TWO)];
    await rounds(a, b);
    off(a);
    says(a, "owner", "open", x, y);
    pass(HOUR);
    if (back) {
      says(b, "owner", "changed", x, y);
      pass(HOUR);
      takesBack(b, x, y);
    }
    await rounds(b);
    pass(HOUR);
    says(b, "session", "changed", x, y);
    await rounds(b);
    await on(a);
    await rounds(a, b);
    const late = await add("attic");
    await rounds(late, a, b);
    for (const c of [a, b, late]) expect([c.name, answer(c, x, y), c.store.row(y)?.fade]).toEqual([c.name, "open", 1]);
  });

test("on one computer: another answer to the same pair, then taken back", async () => {
  const a = await add("laptop");
  const [x, y] = [await save(a, ONE), await save(a, TWO)];
  says(a, "owner", "open", x, y);
  says(a, "owner", "changed", x, y);
  takesBack(a, x, y);
  expect([answer(a, x, y), a.store.row(y)?.fade]).toEqual(["open", 1]);
});
