/** STARTER NOTES between two computers and the real online memory, whose own set has other words and is smaller (`core/sync/starters.ts`). */
import assert from "node:assert/strict";
import { test } from "node:test";

import { Store } from "../../src/core/store/index.js";
import { plantTold } from "../../src/core/told.js";
import { HOUR, World, correct, forget, level, settled, standing } from "./sync-end-to-end-kit.js";
import type { Place } from "./sync-end-to-end-kit.js";

const TAKE = "Told: taking the memory with them";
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
