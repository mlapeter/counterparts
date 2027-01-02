/**
 * THE PERSON'S ANSWER WITH A REASON, AND THE OTHER MEMORY ERASED (builder C,
 * 2027-01-02; a review's 24 cases, and K-21): the erase takes the reason, which
 * may say that memory's words, and the answer stands everywhere. Answers go
 * through the doors people use: `remember {settle}` and the keyboard's. Real
 * stores and rounds; invented text; hermetic.
 */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sweepHeldRemovals } from "../src/adapters/cli/removal.js";
import { syncRound, turnOn } from "../src/adapters/sync/round.js";
import { FakeLog } from "../src/core/sync/fake-log.js";
import { computer } from "./sync-d-fixture.js";
import type { LogEntry } from "../src/core/sync/log.js";
import type { Ref } from "../src/core/sync/types.js";
import type { Computer } from "./sync-d-fixture.js";

const HOUR = 3_600_000;
const ONE = "The ferry leaves at six from the north pier.";
const TWO = "The ferry leaves at seven from the south pier.";
/** In each reason, and nowhere else. */
const MARK = "quokka";
type How = "corrected" | "changed" | "open";

let root: string;
let log: FakeLog;
let open: Computer[];
let clock: number;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-c-reason-"));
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
async function days(n: number, ...cs: Computer[]): Promise<void> {
  for (let i = 0; i < 2 * n; i += 1) {
    pass(13 * HOUR);
    await rounds(...cs);
  }
}
/** In a conversation. */
async function session(c: Computer, how: How, holds: Ref, over: Ref): Promise<void> {
  await c.server.call("recall", { ids: [holds, over] });
  const r = (await c.server.call("remember", { settle: { holds, over, how, why: `the ${MARK} said so` } })).structuredContent;
  expect([JSON.stringify(r), c.store.contradictionBetween(holds, over)?.how]).toEqual([JSON.stringify(r), how]);
}
/** At the keyboard (`counterparts settle`). */
function person(c: Computer, how: How, holds: Ref, over: Ref): void {
  expect(c.server.counterpart.settleContradiction({ holds, over, how, why: `because of the ${MARK}`, actor: "owner" }).ok).toBe(true);
}
function takesBack(c: Computer, x: Ref, y: Ref): void {
  expect(c.server.counterpart.undoContradiction({ pair: c.store.contradictionBetween(x, y)!.id, actor: "owner", why: `no ${MARK} after all` }).ok).toBe(true);
}
const off = (c: Computer): void => void c.store.syncStep((t) => t.turnOff());
const on = async (c: Computer): Promise<void> => void turnOn(c.store, (await log.identity()).log);
const state = (c: Computer, id: Ref): string => (c.store.isErased(id) ? "erased" : c.store.holdState(id) !== null ? "deleted" : c.store.row(id)?.archived === 1 ? "away" : (c.store.row(id)?.fade ?? 1) < 1 ? "faded" : "live");
const everywhere = (x: Ref): unknown => open.map((c) => [c.name, state(c, x)]);
const all = (is: string): unknown => open.map((c) => [c.name, is]);
/** Wherever sync and the answers keep text: no reason is left. */
async function noReasons(): Promise<void> {
  const entries: LogEntry[] = [];
  for (let after = 0; ; ) {
    const page = await log.read((await log.identity()).log, after);
    if (!page.ok) throw new Error(page.reason);
    entries.push(...page.entries);
    if (!page.more) break;
    after = page.through;
  }
  expect(JSON.stringify(entries)).not.toContain(MARK);
  for (const c of open)
    for (const table of ["contradiction_settles", "contradictions", "memories", "versions", "sync_queue", "sync_aside", "sync_state", "sync_clashes"])
      expect([c.name, table, JSON.stringify(c.store.syncRead((t) => t.db.all(`SELECT * FROM ${table}`))).includes(MARK)]).toEqual([c.name, table, false]);
}

for (const how of ["changed", "corrected"] as const)
  for (const theirs of ["both stand", "the other way round"] as const)
    for (const first of ["the erase", "the delete", "the answer"] as const)
      for (const away of ["offline", "with sync off"] as const)
        test(`a conversation said ${how}, and the person, ${away}, "${theirs}" with a reason; ${first} is heard first`, async () => {
          const [a, c] = [await add("laptop"), await add("desk")];
          const [x, y] = [await save(a, ONE), await save(a, TWO)];
          await rounds(a, c);
          pass(60_000);
          if (away === "with sync off") off(c);
          await session(a, how, y, x);
          pass(60_000);
          if (theirs === "both stand") person(c, "open", y, x);
          else person(c, "corrected", x, y);
          pass(60_000);
          const back = async (): Promise<void> => (away === "with sync off" ? on(c) : undefined);
          if (first === "the answer") {
            await back();
            await rounds(c, a);
            await remove(a, y);
          } else {
            await remove(a, y);
            await rounds(a);
            if (first === "the erase") await days(2, a);
            expect(a.store.isErased(y)).toBe(first === "the erase");
            await back();
          }
          await rounds(c, a);
          await days(2, a, c);
          const late = await add("attic");
          await rounds(late, a, c);
          expect(everywhere(x)).toEqual(all("live"));
          expect(everywhere(y)).toEqual(all("erased"));
          await noReasons();
        });

for (const sent of [true, false])
  test(`two answers of the person's, each with a reason, on two computers that don't hear each other; then one memory is erased${sent ? "" : " before the later one is sent"}: the later stands`, async () => {
    const [a, c] = [await add("laptop"), await add("desk")];
    const [x, y] = [await save(a, ONE), await save(a, TWO)];
    await rounds(a, c);
    person(a, "corrected", y, x);
    pass(HOUR);
    person(c, "open", y, x);
    pass(HOUR);
    await rounds(a);
    if (sent) await rounds(c, a);
    await remove(a, y);
    await days(2, a);
    await rounds(c, a);
    await days(1, a, c);
    const late = await add("attic");
    await rounds(late, a, c);
    expect(everywhere(x)).toEqual(all("live"));
    await noReasons();
  });

test("two answers of the person's, and the earlier, unsent, is the one that frees it: the later, heard after the erase, puts it away everywhere", async () => {
  const [a, c] = [await add("laptop"), await add("desk")];
  const [x, y] = [await save(a, ONE), await save(a, TWO)];
  await rounds(a, c);
  person(c, "open", y, x);
  pass(HOUR);
  person(a, "corrected", y, x);
  pass(HOUR);
  await rounds(a);
  await remove(a, y);
  await days(2, a);
  await rounds(c, a);
  await days(1, a, c);
  const late = await add("attic");
  await rounds(late, a, c);
  expect(everywhere(x)).toEqual(all("away"));
  await noReasons();
});

for (const syncOff of [true, false])
  test(`K-21: a correction is erased everywhere but on the laptop, where its delete was taken back too late; that the old one was right, said ${syncOff ? "there with sync off" : "after that"}, is heard everywhere`, async () => {
    const [a, c] = [await add("laptop"), await add("desk")];
    const [x, y] = [await save(a, ONE), await save(a, TWO)];
    await session(a, "corrected", y, x);
    await rounds(a, c);
    expect(everywhere(x)).toEqual(all("away"));
    await remove(c, y);
    await rounds(c, a);
    off(a);
    if (syncOff) takesBack(a, x, y);
    await days(2, c);
    expect(c.store.isErased(y)).toBe(true);
    await remove(a, y, true);
    await on(a);
    await rounds(a, c);
    expect(state(a, y)).toBe("live");
    if (!syncOff) takesBack(a, x, y);
    await rounds(a, c);
    await days(2, a, c);
    const late = await add("attic");
    await rounds(late, a, c);
    expect(everywhere(x)).toEqual(all("live"));
    expect(open.map((d) => d.store.row(y)?.body ?? "")).toEqual([TWO, "", ""]);
  });
