/**
 * WHAT WAITS HERE QUOTES A MEMORY THAT IS ERASED MEANWHILE (builder C,
 * 2027-01-02): it goes all the same, without those words. Over every kind there
 * is, by the code's own table, so that a new one can't be left out. Real
 * stores; invented text; hermetic.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sweepHeldRemovals } from "../src/adapters/cli/removal.js";
import { syncRound } from "../src/adapters/sync/round.js";
import { undo as undoSettle } from "../src/core/reconsolidation.js";
import { holdForRemoval } from "../src/core/removal-hold.js";
import { FakeLog } from "../src/core/sync/fake-log.js";
import { ACTION_KINDS, KINDS } from "../src/core/sync/kinds.js";
import { computer } from "./sync-d-fixture.js";
import type { ActionDraft, ActionKind, AnyAction, Ref } from "../src/core/sync/types.js";
import type { Computer } from "./sync-d-fixture.js";

const HOUR = 3_600_000;
const QUOTE = "Old Tamsin hid the marzipan key beneath the third cellar step";
let root: string;
let log: FakeLog;
let clock: number;
let a: Computer;
let b: Computer;
/** The one erased, and two others. */
let x: Ref;
let y: Ref;
let w: Ref;

const pass = (ms: number): void => {
  clock += ms;
  a.now = b.now = clock;
};
async function rounds(): Promise<void> {
  for (let i = 0; i < 3; i += 1) for (const c of [a, b]) expect((await syncRound(c.store, () => log, { between: () => void sweepHeldRemovals(c.store) })).stopped).toBeNull();
}
const save = async (c: Computer, text: string): Promise<Ref> => String((await c.remember({ text }))["id"]);
beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-c-quotes-"));
  clock = Date.UTC(2026, 11, 1, 12);
  log = new FakeLog(() => clock);
  [a, b] = [await computer(root, "laptop", log, clock), await computer(root, "desk", log, clock)];
  [x, y, w] = [await save(b, `${QUOTE}.`), await save(a, "A brass telescope was left at the chandler's shop."), await save(a, "The rowing boat is moored by the lock house.")];
  await rounds();
  pass(HOUR);
});
afterEach(() => {
  for (const c of [a, b]) c.server.counterpart.close();
  rmSync(root, { recursive: true, force: true });
});
const waiting = (): AnyAction[] => (a.store.syncRead((t) => t.unsent(1_000)) ?? []).map((q) => JSON.parse(q.action) as AnyAction);
/** Deleted and a day later erased, before the laptop says anything to the account. */
function erasedHere(): void {
  a.did(() => holdForRemoval(a.store, x));
  for (let i = 0; i < 2; i += 1) {
    pass(20 * HOUR);
    sweepHeldRemovals(a.store);
  }
  expect(a.store.isErased(x)).toBe(true);
}

describe("a kind of which somebody wrote only the reason: the same entry waits again without it", () => {
  const name = { at: 1_796_000_000_000, computer: "cmp_other" };
  const payloads: Record<string, () => Record<string, unknown>> = {
    settle: () => ({ pair: "ctr_one", a: w, b: y, how: "corrected", holds: y, over: w, actor: "session", why: QUOTE, archived: true }),
    "settle.undo": () => ({ pair: "ctr_one", a: w, b: y, actor: "owner", why: QUOTE, of: name }),
    supersede: () => ({ old: w, by: y, saw: "", reason: QUOTE }),
    "supersede.undo": () => ({ old: w, by: y, reason: QUOTE, of: name }),
    archive: () => ({ id: w, reason: QUOTE }),
    "handoff.retire": () => ({ id: w, project: "github.com/odile/kiln", reason: QUOTE }),
    "mark.about": () => ({ id: w, about: "work", by: "owner", why: QUOTE }),
    "mark.core": () => ({ id: w, action: "demoted", reason: QUOTE, actor: "self" }),
  };
  test("they are these eight, whatever the table says", () => expect(ACTION_KINDS.filter((k) => KINDS[k].wrote === "reason").map(String).sort()).toEqual(Object.keys(payloads).sort()));
  for (const kind of ACTION_KINDS.filter((k) => KINDS[k].wrote === "reason"))
    test(kind, () => {
      const payload = payloads[kind]?.();
      if (payload === undefined) throw new Error(`${kind} is new: say here what an entry of it looks like`);
      a.did(() => undefined, () => [{ kind, payload } as unknown as ActionDraft]);
      expect(waiting().filter((e) => e.kind === kind && JSON.stringify(e).includes("marzipan"))).toHaveLength(1);
      erasedHere();
      const left = waiting().filter((e) => e.kind === kind && e.payload !== null);
      expect(left).toHaveLength(1);
      const why = "why" in payload ? "why" : "reason";
      expect(left[0]?.payload).toMatchObject({ ...payload, [why]: expect.not.stringContaining("marzipan") });
    });

  test("two answers about one pair, both with such a reason: both wait again", () => {
    for (const how of ["corrected", "changed"]) a.did(() => undefined, () => [{ kind: "settle", payload: { ...payloads["settle"]?.(), how } } as unknown as ActionDraft]);
    erasedHere();
    expect(waiting().flatMap((e) => (e.kind === "settle" && e.payload !== null ? [(e.payload as { how: string }).how] : []))).toEqual(["corrected", "changed"]);
  });

  test("replaced, taken back, replaced again, each with such a reason: all three wait again, in that order", () => {
    for (const kind of ["supersede", "supersede.undo", "supersede"]) a.did(() => undefined, () => [{ kind, payload: payloads[kind]?.() } as unknown as ActionDraft]);
    erasedHere();
    expect(waiting().filter((e) => e.kind.startsWith("supersede") && e.payload !== null).map((e) => e.kind)).toEqual(["supersede", "supersede.undo", "supersede"]);
  });
});

describe("through the store's own doors: done on the laptop before it hears of the erase, and everybody has it after", () => {
  const did = (f: () => unknown): void => void a.did(f);
  const tell = async (settle: Record<string, unknown>): Promise<void> => void (await a.server.call("remember", { settle }));
  const row = (c: Computer, id: Ref) => c.store.row(id);
  const meta = (c: Computer, id: Ref): Record<string, unknown> => JSON.parse(row(c, id)?.meta ?? "{}") as Record<string, unknown>;
  interface Case {
    readonly before?: () => unknown;
    readonly does: () => unknown;
    readonly sees: (c: Computer) => unknown;
  }
  let made: Ref;
  const cases: Partial<Record<ActionKind, Case>> = {
    save: { does: async () => (made = await save(a, `The plum jam was ready on Sunday. ${QUOTE}. Then we walked to the quay.`)), sees: (c) => row(c, made)?.body },
    revise: { does: () => did(() => a.store.revise(y, { body: "The telescope went to Bram.", reason: QUOTE })), sees: (c) => row(c, y)?.body },
    settle: { does: () => tell({ holds: y, over: w, how: "corrected", why: QUOTE }), sees: (c) => row(c, w)?.archived },
    "settle.undo": { before: () => tell({ holds: y, over: w, how: "corrected" }), does: () => did(() => undoSettle(a.store, { pair: a.store.contradictionBetween(y, w)?.id ?? "", actor: "owner", why: QUOTE })), sees: (c) => row(c, w)?.archived },
    supersede: { does: () => did(() => a.store.supersedeInto(w, y, QUOTE)), sees: (c) => [row(c, w)?.archived, row(c, w)?.superseded_by === y] },
    "supersede.undo": { before: () => did(() => a.store.supersedeInto(w, y, QUOTE)), does: () => did(() => a.store.restoreSuperseded(w, QUOTE)), sees: (c) => row(c, w)?.archived },
    archive: { does: () => did(() => a.store.archive(w, QUOTE)), sees: (c) => row(c, w)?.archived },
    "mark.about": { does: () => did(() => a.store.setAbout(y, "work", { by: "owner", why: QUOTE })), sees: (c) => row(c, y)?.about },
    "mark.feelings": {
      does: async () => {
        await a.server.call("recall", { ids: [y] });
        await a.server.call("remember", { feelingsNow: [{ id: y, emotion: "relieved", core: "joy", strength: 2, whose: "mine", carried_by: QUOTE }] });
      },
      sees: (c) => c.store.feelingsFor(y).length,
    },
    "remind.move": { does: () => did(() => a.store.revise(y, { eventDate: "2027-03-09", reason: QUOTE })), sees: (c) => row(c, y)?.event_date },
    "remind.done": {
      before: () => did(() => a.store.revise(y, { eventDate: "2027-03-09", reason: "due" })),
      does: () => did(() => a.store.revise(y, { eventDate: null, meta: { ...meta(a, y), reminderWas: [{ date: "2027-03-09", how: "done" }] }, reason: "reminder-spent" })),
      sees: (c) => [row(c, y)?.event_date, meta(c, y)["reminderWas"]],
    },
  };
  /** Somebody's words, and not one of the above: where it is tested, or why there is nothing to lose. */
  const elsewhere: Partial<Record<ActionKind, string>> = {
    "mark.core": "above", "handoff.retire": "above",
    "handoff.write": "sends the handoff as it stands, like a save", "journal.append": "sends the chapter as it stands, like a save",
    "card.save": "like a save", "card.revise": "like a revise", "mark.traits": "like a feeling",
    "page.write": "hosted/test/sync-e-quoted.test.ts", night: "hosted/test/sync-e-quoted.test.ts", reflection: "hosted/test/sync-e-quoted.test.ts",
    setting: "a switch's value",
  };
  test("every kind that has somebody's words is here", () => {
    expect(ACTION_KINDS.filter((k) => KINDS[k].wrote !== "none" && cases[k] === undefined && elsewhere[k] === undefined)).toEqual([]);
  });
  for (const [kind, { before, does, sees }] of Object.entries(cases))
    for (const where of ["laptop", "desk"])
      test(`${kind}, erased on the ${where}`, async () => {
        await before?.();
        await rounds();
        pass(HOUR);
        const was = sees(b);
        await does();
        const now = sees(a);
        expect(now).not.toEqual(was);
        expect(waiting().map((e) => e.kind)).toContain(kind as ActionKind);
        if (where === "laptop") erasedHere();
        else {
          b.did(() => holdForRemoval(b.store, x));
          for (let i = 0; i < 2; i += 1) {
            pass(20 * HOUR);
            expect((await syncRound(b.store, () => log, { between: () => void sweepHeldRemovals(b.store) })).stopped).toBeNull();
          }
        }
        for (let i = 0; i < 2; i += 1) {
          await rounds();
          pass(20 * HOUR);
        }
        await rounds();
        expect([sees(a), sees(b)]).toEqual([now, now]);
        expect([a.store.isErased(x), b.store.isErased(x), waiting()]).toEqual([true, true, []]);
      });
});
