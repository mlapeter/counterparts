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
import { holdForRemoval } from "../src/core/removal-hold.js";
import { FakeLog } from "../src/core/sync/fake-log.js";
import { computer, picture } from "./sync-d-fixture.js";
import { wordless } from "../src/core/sync/merge/still-owed.js";
import type { AnyAction, Ref } from "../src/core/sync/types.js";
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

/** Killed after its first write, started again and killed after its second, and so on until a round gets to its end. */
async function killedBetween(c: Computer): Promise<void> {
  const real = c.store.syncStep.bind(c.store);
  for (let last = 1, dead = true; dead; last += 1) {
    let n = 0;
    dead = false;
    (c.store as { syncStep: unknown }).syncStep = (f: never, o: never) => {
      if (n >= last) {
        dead = true;
        throw new Error("killed");
      }
      n += 1;
      return real(f, o);
    };
    await syncRound(c.store, () => log, {}).catch(() => undefined);
    (c.store as { syncStep: unknown }).syncStep = real;
    // Its lease runs out by the real clock.
    c.store.syncStep((t) => t.set(ROUND.LEASE, null));
    expect(last).toBeLessThan(200);
  }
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
        test(`${kind}: undone ${undoes}${killed ? ", the process killed after each step of the round" : ""}, it is everywhere`, async () => {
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

test("an answer read off the rows waits here unsent, the correction is erased and the corrected one deleted meanwhile: the rounds go on, and it is corrected still at the undo", async () => {
  const [a, b] = [await add("laptop"), await add("desk")];
  const [x, y] = [await save(a, WORDS), await save(a, "The greenhouse key hangs by the kitchen door now.")];
  await rounds(a, b);
  a.store.syncStep((t) => t.turnOff());
  KINDS["a settle"]!.does(a.store, x, y);
  turnOn(a.store, (await log.identity()).log);
  const offline = new Proxy(log, { get: (l, m) => (m === "append" ? () => Promise.reject(new Error("offline")) : typeof l[m as keyof FakeLog] === "function" ? (l[m as keyof FakeLog] as () => unknown).bind(l) : l[m as keyof FakeLog]) });
  const cut = async (): Promise<unknown> => (await syncRound(a.store, () => offline, { between: () => void sweepHeldRemovals(a.store) })).stopped;
  expect(await cut()).toBe("here");
  await remove(a, y);
  for (let i = 0; i < 3; i += 1) {
    pass(8 * 24 * HOUR);
    sweepHeldRemovals(a.store);
  }
  expect(a.store.isErased(y)).toBe(true);
  await remove(a, x);
  await save(b, "The desk lamp needs a new bulb.");
  const waits = (a.store.syncRead((t) => t.unsent()) ?? []).filter((q) => q.kind === "settle").map((q) => (JSON.parse(q.action) as { payload: unknown }).payload);
  expect(waits).toContain(null);
  await rounds(b, a, b);
  await remove(a, x, true);
  await rounds(a, b);
  const late = await add("attic");
  await rounds(late);
  for (const c of [a, b, late]) expect([c.name, c.store.contradictionBetween(x, y)?.state, c.store.isHeld(x), c.store.row(x)?.archived]).toEqual([c.name, "settled", false, 1]);
});

test("an answer that an erase has emptied, between two that are deleted again: it is ids only, and doesn't stop the round", () => {
  const emptied = { id: "mrg_cmp_x_settle_y", kind: "settle", at: 1, computer: "cmp_x", needs: ["mem_aaaaaaaaaaaa", "mem_bbbbbbbbbbbb"], words: ["mem_aaaaaaaaaaaa"], payload: null } as unknown as AnyAction;
  expect(wordless(emptied, "mem_bbbbbbbbbbbb" as Ref)).toBe(true);
});

for (const where of ["here", "on another computer"])
  test(`a correction written offline of a memory deleted ${where}, not yet sent, goes to every computer, before its erase and after`, async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const x = await save(a, WORDS);
    await rounds(a, b);
    pass(60_000);
    const text = "The blue one stands in the shed since spring.";
    const y = String((await b.remember({ text, updates: x }))["id"]);
    await remove(where === "here" ? b : a, x);
    await rounds(a, b);
    const said = (): unknown => [a, b].map((c) => [c.store.row(y)?.body, c.store.row(y)?.archived]);
    expect(said()).toEqual([[text, 0], [text, 0]]);
    expect([a, b].map((c) => c.store.isHeld(x))).toEqual([true, true]);
    for (let i = 0; i < 3; i += 1) {
      pass(20 * HOUR);
      await rounds(a, b);
    }
    expect([a, b].map((c) => c.store.isErased(x))).toEqual([true, true]);
    const late = await add("attic");
    await rounds(late, a, b);
    expect([...(said() as unknown[]), [late.store.row(y)?.body, late.store.row(y)?.archived]]).toEqual([[text, 0], [text, 0], [text, 0]]);
  });

for (const where of ["here", "on another computer"])
  for (const offline of [false, true])
    test(`two deleted ${where}, and a third written like both${offline ? " offline, before this computer heard of the deletes or sent them" : ""}: the third goes to every computer`, async () => {
      const [a, b] = [await add("laptop"), await add("desk")];
      const two = [await save(a, "The borrowed lantern from the attic was sold in the spring."), await save(a, "The borrowed anvil from the attic was sold in the autumn.")];
      await rounds(a, b);
      pass(60_000);
      const text = "The borrowed lantern from the attic was sold in the spring, and the borrowed anvil from the attic was sold in the autumn.";
      const c = where === "here" ? b : a;
      let y = "";
      if (offline) y = await save(b, text);
      for (const x of two) await remove(c, x);
      if (!offline) {
        await rounds(a, b);
        pass(60_000);
        y = await save(b, text);
      }
      await rounds(b, a, b);
      const said = (s: Computer): unknown => [s.name, s.store.row(y)?.body, s.store.row(y)?.archived, two.map((x) => s.store.isHeld(x))];
      expect([a, b].map(said)).toEqual([["laptop", text, 0, [true, true]], ["desk", text, 0, [true, true]]]);
      for (let i = 0; i < 3; i += 1) {
        pass(20 * HOUR);
        await rounds(a, b);
      }
      const late = await add("attic");
      await rounds(late, a, b);
      expect([a, b, late].map((s) => [s.name, s.store.row(y)?.body, s.store.row(y)?.archived, two.map((x) => s.store.row(x)?.body ?? "")])).toEqual(["laptop", "desk", "attic"].map((n) => [n, text, 0, ["", ""]]));
    });

test("why one gave way to another, in somebody's words, goes with the other's erase from every table, and the first stays put away", async () => {
  const [a, b] = [await add("laptop"), await add("desk")];
  const [x, y] = [await save(a, WORDS), await save(a, "The greenhouse key hangs by the kitchen door now.")];
  const why = "Odile hung it there after the flood";
  await rounds(a, b);
  pass(60_000);
  a.did(() => a.store.supersedeInto(x, y, why));
  await rounds(a, b);
  const all = (c: Computer): string => JSON.stringify(c.store.syncRead((t) => ["sync_state", "sync_queue", "sync_aside", "versions", "memories"].map((n) => t.db.all(`SELECT * FROM ${n}`))));
  for (const c of [a, b]) expect([c.name, c.store.row(x)?.archived, all(c).includes("after the flood")]).toEqual([c.name, 1, true]);
  await remove(b, y);
  for (let i = 0; i < 3; i += 1) {
    await rounds(b, a);
    pass(20 * HOUR);
  }
  await rounds(b, a, b);
  const late = await add("attic");
  await rounds(late, a, b);
  for (const c of [a, b, late]) expect([c.name, c.store.row(y)?.body ?? "", c.store.row(x)?.archived, all(c).includes("after the flood")]).toEqual([c.name, "", 1, false]);
  expect(JSON.stringify(await log.read((await log.identity()).log, 0, 1_000))).not.toContain("after the flood");
  expect(picture(b)).toEqual(picture(a));
});

for (const long of [false, true])
  test(`a memory that says what a deleted one said, read off the rows and not sent yet when the erase empties it${long ? ", in several parts" : ""}: it goes all the same, though the rows are read anew first`, async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const said = "The borrowed lantern from the attic was sold in the spring.";
    const x = await save(a, said);
    await rounds(a, b);
    a.store.syncStep((t) => t.turnOff());
    const text = `${said} Tomas wrote the price on the back of the receipt.`;
    const m = await save(a, text);
    if (long) for (let i = 0; i < 24; i += 1) a.store.revise(m, { body: `${i === 23 ? text : "Tomas wrote the price down."} Count ${String(i)}: ${"the shelf holds jars of nails and screws; ".repeat(2_000)}`, reason: "corrected" });
    turnOn(a.store, (await log.identity()).log);
    const offline = new Proxy(log, { get: (l, k) => (k === "append" ? () => Promise.reject(new Error("offline")) : typeof l[k as keyof FakeLog] === "function" ? (l[k as keyof FakeLog] as () => unknown).bind(l) : l[k as keyof FakeLog]) });
    const waits = (): { id: string; said: boolean }[] =>
      (a.store.syncRead((t) => t.db.all<{ id: string; action: string }>("SELECT action_id AS id, action FROM sync_queue WHERE state = 'queued' AND kind = 'save'")) ?? []).filter((q) => q.id.includes(m)).map((q) => ({ id: q.id, said: (JSON.parse(q.action) as { payload: unknown }).payload !== null }));
    expect((await syncRound(a.store, () => offline, {})).stopped).toBe("here");
    expect(waits().length > 1).toBe(long);
    a.did(() => holdForRemoval(a.store, x));
    for (let i = 0; i < 2; i += 1) {
      pass(20 * HOUR);
      sweepHeldRemovals(a.store);
    }
    expect([a.store.isErased(x), a.store.isErased(m)]).toEqual([true, false]);
    // Emptied, and waiting again under a name of its own.
    expect(waits().some((w) => !w.said)).toBe(true);
    expect(waits().some((w) => w.said)).toBe(true);
    // Something came meanwhile, so the rows that wait are read anew.
    await save(b, "The desk lamp needs a new bulb.");
    a.store.syncStep((t) => t.set(ROUND.ROWS_AT, "0"));
    await rounds(b, a, b);
    const late = await add("attic");
    await rounds(late);
    const own = a.store.row(m)!.body;
    expect(own).toContain("Tomas wrote the price");
    // Every part of its history came. Its first wording said the deleted one's sentence, and isn't sent.
    for (const c of [b, late]) expect([c.name, c.store.row(m)?.body === own, c.store.row(m)?.archived, c.store.versions(m).length]).toEqual([c.name, true, 0, long ? 23 : 0]);
  });

test("an entry emptied before it was sent goes again under a fresh name, also where the clock was set back in between; one that was sent whole doesn't", async () => {
  const [a, b] = [await add("laptop"), await add("desk")];
  const id = await save(a, "The ferry leaves at six from the north pier.");
  await rounds(a, b);
  const sent = (): string[] => a.store.syncRead((t) => t.db.all<{ id: string }>("SELECT action_id AS id FROM sync_queue WHERE instr(action_id, ?) > 0 ORDER BY n", `_save_${id}`).map((r) => r.id)) ?? [];
  const again = async (): Promise<void> => {
    a.store.syncStep((t) => t.turnOff());
    turnOn(a.store, (await log.identity()).log);
    await rounds(a, b);
  };
  await again();
  const first = sent();
  expect(first).toHaveLength(1);
  await again();
  expect(sent()).toEqual(first);
  // Its words had been taken off at a later hour than the one it was sent at.
  a.store.syncStep((t) => t.db.run("UPDATE sync_queue SET blanked_at = sent_at + 3600000 WHERE action_id = ?", first[0]!));
  await again();
  expect(sent()).toHaveLength(2);
  expect(sent()[1]).toContain(".r");
  await again();
  expect(sent()).toHaveLength(2);
});

for (const ahead of [0, 10 * 60_000, 2 * HOUR])
  test(`a first wording that quoted an erased memory, from a clock ${String(ahead / 60_000)} minutes ahead: corrected elsewhere before its computer read it back, and it has the correction too`, async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const at = (ms: number): void => {
      pass(ms);
      a.now = clock + ahead;
    };
    at(0);
    const quote = "The marzipan key lies beneath the third cellar step by the coal door";
    const z = await save(b, `${quote}.`);
    await rounds(b, a);
    const x = await save(a, `The old loom stands in the shed. ${quote}. It was oiled in the spring.`);
    await a.send();
    await rounds(b);
    await remove(b, z);
    await rounds(b);
    at(3 * 60_000);
    b.did(() => b.store.revise(x, { body: "The old loom went to the mill.", reason: "correction" }));
    await rounds(b);
    for (let i = 0; i < 2; i += 1) {
      at(20 * HOUR);
      await rounds(b);
    }
    // As the online memory's search does: what still says the erased one is emptied in the log.
    const id = (await log.identity()).log;
    const page = await log.read(id, 0, 1_000);
    expect(await log.blank(id, [], page.ok ? page.entries.filter((e) => JSON.stringify(e.action).includes("marzipan")).map((e) => (e.action as AnyAction).id) : [])).toMatchObject({ blanked: 1 });
    await rounds(a, b);
    expect([a, b].map((c) => c.store.row(x)?.body)).toEqual(["The old loom went to the mill.", "The old loom went to the mill."]);
  });
