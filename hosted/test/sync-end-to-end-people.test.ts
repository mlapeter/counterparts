/**
 * TWO PEOPLE ON ONE COMPUTER. Each with a memory and an account of their own,
 * or both at one memory: nothing of one ever reaches the other's account, log,
 * connector or computer, byte for byte.
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";

import { DAY, HOUR, World, correct, feel, filesSaying, forget, level, recalled, save } from "./sync-end-to-end-kit.js";
import type { Machine, Person } from "./sync-end-to-end-kit.js";

test("two memories, two accounts: a month of both, and neither is ever in the other's", { timeout: 60_000 }, async () => {
  const w = await World.open("two");
  try {
    const people = ["ann", "bob"].map((name) => ({ name, mark: name === "ann" ? "kittiwake" : "redshank", who: w.person(`${name}@example.com`) }));
    const homes: { name: string; mark: string; who: Person; shared: Machine; own: Machine }[] = [];
    for (const { name, mark, who } of people) {
      const shared = await who.computer(`family-${name}`);
      const own = await who.computer(`${name}s-own`);
      // The same sentence, the same project and the same friend in both.
      await save(shared, "The boiler man comes on Thursday.", { people: ["Odile"] });
      await save(shared, `The ${mark} key is under the third pot.`, { title: `${mark} key`, tags: [mark], people: [`${mark}son`] }, shared.folder("home", "git@github.com:family/home.git"));
      await shared.syncOn();
      await own.syncOn();
      homes.push({ name, mark, who, shared, own });
    }
    for (let d = 0; d < 7; d += 1) {
      for (const h of homes) {
        const id = await save(d % 2 === 0 ? h.shared : h.own, `The ${h.mark} ledger, page ${String(d)}.`);
        if (d === 2) await feel(h.shared, id, "glad", `the ${h.mark} call`);
        if (d === 4) await correct(h.shared, id, `The ${h.mark} ledger, page ${String(d)}, was torn.`);
        if (d === 5) await forget(h.own, id);
        if (d === 6) await h.shared.tool("session_end", { handoff: `Next: the ${h.mark} roof.` }, h.shared.folder("home", "git@github.com:family/home.git"));
        for (const m of d % 2 === 0 ? [h.shared, h.own] : [h.own]) await m.worker();
      }
      await w.pass(d === 6 ? 20 * DAY : DAY);
    }
    for (const h of homes) await level(h.shared, h.own);

    for (const h of homes) {
      const other = homes.find((x) => x !== h)!;
      for (const [what, dir] of [["account", h.who.tenant], ["shared computer", h.shared.home], ["own computer", h.own.home]] as const) {
        assert.ok(filesSaying(dir, h.mark).length > 0, `the search finds ${h.name}'s own words in the ${what}`);
        assert.deepEqual(filesSaying(dir, other.mark), [], `${other.name}'s words in ${h.name}'s ${what}`);
      }
      assert.match(await recalled(h.who.online, `what about the ${h.mark} key?`), new RegExp(`${h.mark} key`));
      assert.doesNotMatch(await recalled(h.who.online, "what about the key and the ledger?"), new RegExp(other.mark));
    }
    await w.nothingOfErased();
  } finally {
    await w.close();
  }
});

test("one memory, and somebody else signs in: refused, nothing sent, whether her sync is on or off, days later too", { timeout: 60_000 }, async () => {
  const w = await World.open("one");
  try {
    const ann = w.person("ann@example.com");
    const bob = w.person("bob@example.com");
    const shared = await ann.computer("family");
    const his = await bob.computer("his");
    await bob.online.wake();
    await save(his, "Bob's own: the redshank boat is for sale.");
    await his.syncOn();
    await save(shared, "The kittiwake key is under the third pot.");
    await shared.syncOn();
    await level(shared);
    await shared.syncOff();
    await save(shared, "The kittiwake lock sticks in the rain.");
    for (const wait of [HOUR, 20 * DAY]) {
      await w.pass(wait);
      const out = await shared.cli(["sync", "--on", "--server", w.r.origin], { as: bob });
      assert.notEqual(out.code, 0, out.text);
      assert.match(out.text, /synced with another account before/);
      await shared.worker();
      await his.worker();
    }
    // He says no to "Is that your account?", on a computer that never synced.
    const fresh = await ann.computer("fresh");
    await save(fresh, "The kittiwake lamp is a wedding present.");
    await fresh.cli(["sync", "--on", "--server", w.r.origin], { as: bob, mine: "no" });
    await fresh.worker();

    assert.deepEqual(filesSaying(bob.tenant, "kittiwake"), []);
    assert.deepEqual(filesSaying(his.home, "kittiwake"), []);
    assert.deepEqual(filesSaying(ann.tenant, "redshank"), []);
    assert.deepEqual(filesSaying(shared.home, "redshank"), []);
    // What she said while it was off went to nobody.
    assert.deepEqual(filesSaying(join(w.root, "hosted"), "lock sticks"), []);
    assert.deepEqual(filesSaying(join(w.root, "hosted"), "wedding present"), []);
    // And her own account still takes it.
    await shared.syncOn();
    await level(shared);
    assert.match(await recalled(ann.online, "what about the kittiwake lock?"), /lock sticks/);
    await w.nothingOfErased();
  } finally {
    await w.close();
  }
});
