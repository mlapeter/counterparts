/** STARTER NOTES between two computers and the real online memory, whose own set has other words and is smaller (`core/sync/starters.ts`). */
import assert from "node:assert/strict";
import { test } from "node:test";

import { Store } from "../../src/core/store/index.js";
import { plantTold } from "../../src/core/told.js";
import { StoreLog } from "../src/sync-log.js";
import { HOUR, World, correct, forget, level, settled, standing } from "./sync-end-to-end-kit.js";
import type { Place } from "./sync-end-to-end-kit.js";

const TAKE = "Told: taking the memory with them";
const WELL = "Told: how I use my memory well";
const GUIDE = "Told: tips to offer once";
const own = (p: Place, title: string): Promise<string | undefined> => p.look((s) => s.toldIds().find((id) => s.row(id)?.title === title));
const saying = (p: Place, word: string): Promise<number> => p.look((s) => s.list({ type: "memory", archived: false }).filter((id) => (s.row(id)?.body ?? "").includes(word)).length);

test("a correction takes the place of everybody's own, a delete reaches it, and nothing waits for what the online memory hasn't", { timeout: 60_000 }, async () => {
  const w = await World.open("starters");
  try {
    const ann = w.person("ann@example.com");
    const [laptop, desk] = [await ann.computer("laptop"), await ann.computer("desk")];
    const everywhere: Place[] = [laptop, desk, ann.online];
    // `counterparts install` plants them in a store it makes; where a test's computer has none, as it would.
    for (const m of [laptop, desk]) {
      const s = Store.open({ dir: m.dir });
      assert.ok(plantTold(s, "local").length > 0);
      s.close();
    }
    for (const m of [laptop, desk]) await m.syncOn();
    await level(laptop, desk);
    const [a, online] = [await own(laptop, TAKE), await own(ann.online, TAKE)];
    assert.ok(a !== undefined && online !== undefined);
    assert.equal(await own(ann.online, GUIDE), undefined);

    const body = await laptop.look((s) => s.row(a)?.body ?? "");
    await correct(laptop, a, `${body} The zanzikiln book goes along.`);
    await level(laptop, desk);
    for (const p of everywhere) assert.equal(await saying(p, "zanzikiln"), 1, p.name);
    assert.equal((await standing(ann.online, online)).is, "put away");

    const tips = await own(laptop, GUIDE);
    assert.ok(tips !== undefined);
    await forget(laptop, tips);
    await level(laptop, desk);
    assert.equal((await standing(desk, (await own(desk, GUIDE)) ?? "")).is, "deleted");
    await w.pass(30 * HOUR);
    await laptop.worker();
    await level(laptop, desk);
    await desk.worker();
    await level(laptop, desk);
    assert.equal(await own(ann.online, GUIDE), undefined);
    for (const p of everywhere) assert.equal(await saying(p, "Offer one when it fits"), 0, p.name);
    for (const p of everywhere) await settled(p);
  } finally {
    await w.close();
  }
});

test("one deleted and erased, and one let go of, while the desk was off: both are gone there when it comes back, and on a computer that joins later", { timeout: 60_000 }, async () => {
  const w = await World.open("starters-away");
  try {
    const ann = w.person("ann@example.com");
    const [laptop, desk, third] = [await ann.computer("laptop"), await ann.computer("desk"), await ann.computer("third")];
    for (const m of [laptop, desk, third]) {
      const s = Store.open({ dir: m.dir });
      plantTold(s, "local");
      s.close();
    }
    for (const m of [laptop, desk]) await m.syncOn();
    await level(laptop, desk);
    const [a, b, c] = [await own(laptop, WELL), await own(desk, WELL), await own(third, WELL)];
    const [a2, b2, c2] = [await own(laptop, GUIDE), await own(desk, GUIDE), await own(third, GUIDE)];
    assert.ok(a !== undefined && b !== undefined && c !== undefined && a2 !== undefined && b2 !== undefined && c2 !== undefined);
    await forget(laptop, a);
    const mine = Store.open({ dir: laptop.dir });
    mine.withAction(() => mine.archive(a2, "let-go"));
    mine.close();
    await level(laptop);
    await w.pass(30 * HOUR);
    await laptop.worker();
    await level(laptop);
    assert.equal((await standing(laptop, a)).is, "erased");
    // And everything that has somebody's words leaves the log.
    await ann.online.look((s) => new StoreLog(s).emptyOld(async () => undefined, { all: true }));

    await third.syncOn();
    await level(desk, third, laptop);
    await w.pass(30 * HOUR);
    for (const m of [desk, third, laptop]) await m.worker();
    await level(desk, third, laptop);
    assert.deepEqual([(await standing(desk, b)).is, (await standing(third, c)).is], ["erased", "erased"]);
    assert.deepEqual([(await standing(desk, b2)).is, (await standing(third, c2)).is], ["put away", "put away"]);
    for (const p of [laptop, desk, third, ann.online]) await settled(p);
  } finally {
    await w.close();
  }
});

for (const late of [false, true]) {
  test(`one erased on the laptop, and the desk had it in its person's words before it heard: a computer that joins ${late ? "once those left the log" : "after"} has them, and nobody loses them`, { timeout: 110_000 }, async () => {
    const w = await World.open("starters-words");
    try {
      const ann = w.person("ann@example.com");
      const [laptop, desk, third] = [await ann.computer("laptop"), await ann.computer("desk"), await ann.computer("third")];
      for (const m of [laptop, desk, third]) {
        const s = Store.open({ dir: m.dir });
        plantTold(s, "local");
        s.close();
      }
      for (const m of [laptop, desk]) await m.syncOn();
      await level(laptop, desk);
      const [a, b] = [await own(laptop, WELL), await own(desk, WELL)];
      assert.ok(a !== undefined && b !== undefined);
      await forget(laptop, a);
      await level(laptop);
      await w.pass(30 * HOUR);
      await laptop.worker();
      await level(laptop);
      const theirs = Store.open({ dir: desk.dir });
      theirs.withAction(() => theirs.revise(b, { body: `${theirs.row(b)?.body ?? ""} The zanzikiln book goes along.`, reason: "correction" }));
      theirs.withAction(() => theirs.tagMemory(b, ["kiln"], "session"));
      theirs.close();
      await level(desk, laptop);
      if (late) {
        await w.pass(30 * HOUR);
        for (const m of [desk, laptop]) await m.worker();
        await level(desk, laptop);
        await ann.online.look((s) => new StoreLog(s).emptyOld(async () => undefined, { all: true }));
      }
      await third.syncOn();
      await level(third, laptop, desk);
      await w.pass(30 * HOUR);
      for (const m of [desk, third, laptop]) await m.worker();
      await level(third, laptop, desk);
      for (const p of [laptop, desk, third, ann.online]) {
        assert.equal(await saying(p, "zanzikiln"), 1, p.name);
        await settled(p);
      }
    } finally {
      await w.close();
    }
  });
}
