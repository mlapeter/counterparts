/**
 * BACK TO THE COPY FROM BEFORE SYNC (builder J), which a person is told of for two weeks: put in place with `import`, or by
 * hand. What was deleted since is back on that computer alone, which sends nothing. Turned on again, the deletes the account
 * knows stand everywhere, and the rest is as it is in the account. Invented people and text. Hermetic.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { run } from "../../src/adapters/cli/index.js";
import { SYNC_PATHS } from "../../src/core/sync/wire.js";
import { DAY, HOUR, World, alike, correct, filesSaying, forget, level, save, settled, standing, undo } from "./sync-end-to-end-kit.js";
import type { Machine, Place } from "./sync-end-to-end-kit.js";

const LAMP = "The plover lamp cost forty crowns.";
const GATE = "The siskin gate is painted yellow every May.";
const CHAIR = "The godwit chair has three legs.";

interface How {
  /** The one computer of theirs that syncs. */
  readonly alone?: boolean;
  readonly byHand?: boolean;
  /** `sync --off` first. */
  readonly offFirst?: boolean;
  /** Days of use before going back, and days with sync off after it. */
  readonly used: number;
  readonly off: number;
}

const is = async (places: readonly Place[], id: string, what: string): Promise<void> =>
  assert.deepEqual(await Promise.all(places.map(async (p) => `${p.name} ${(await standing(p, id)).is}`)), places.map((p) => `${p.name} ${what}`), id);

/** The command that `sync` prints, word for word. */
async function wayBackOf(m: Machine): Promise<string> {
  const said = (await m.cli(["sync"])).text;
  const line = said.split("\n").map((l) => l.trim()).find((l) => l.startsWith("counterparts import "));
  assert.ok(line !== undefined, said);
  return line;
}
/** As a shell on this computer takes it, typed in a terminal by somebody who says yes. */
async function type(m: Machine, command: string): Promise<string> {
  const given = spawnSync("/bin/sh", ["-c", `counterparts() { for a in "$@"; do printf '%s\\n' "$a"; done; }; ${command}`], { encoding: "utf8" });
  const args = given.stdout.split("\n").slice(0, -1);
  const out: string[] = [];
  const io = { out: (l: string) => void out.push(l), err: (l: string) => void out.push(l), prompt: async () => "yes", tty: { stdin: true, stdout: true } };
  // Its own folders and network, as the kit has them for its commands.
  const code = await m["here"](() => run(args, { io, env: {}, home: m.home, processes: () => ({ looked: true, processes: [] }), sync: { fetch: m.fetch } }));
  assert.equal(code, 0, out.join("\n"));
  return out.join("\n");
}
const fileIn = (command: string): string => /"(.+?)"/u.exec(command)![1]!;
async function goBack(m: Machine, command: string, byHand = false): Promise<string> {
  if (!byHand) return await type(m, command);
  // The database alone, in the folder it synced from.
  for (const f of readdirSync(m.dir)) if (f.startsWith("counterparts.sqlite")) rmSync(join(m.dir, f));
  copyFileSync(fileIn(command), join(m.dir, "counterparts.sqlite"));
  return "";
}

const ways: readonly (readonly [string, How])[] = [
  ["with import, after twelve days", { used: 12, off: 1 }],
  ["after two days, a delete still on its 24 hours", { used: 2, off: 0 }],
  ["by hand", { byHand: true, used: 3, off: 1 }],
  ["sync turned off first", { offFirst: true, used: 3, off: 1 }],
  ["the only computer, sync off first, on again after 45 days", { alone: true, offFirst: true, used: 3, off: 45 }],
  ["on again after 45 days, when the account has let the words go", { used: 3, off: 45 }],
];
for (const [what, how] of ways)
  test(`back to the copy from before sync, ${what}`, { timeout: 120_000 }, async () => {
    const w = await World.open("going-back");
    try {
      const ann = w.person("ann@example.com");
      const laptop = await ann.computer("old laptop");
      const desk = await ann.computer("desk");
      const erased = await save(laptop, LAMP);
      // One thing under a name of its own in each place.
      const gate = [await save(laptop, GATE), await save(ann.online, GATE), ...(how.alone === true ? [] : [await save(desk, GATE)])];
      const held = await save(laptop, CHAIR);
      const undone = await save(laptop, "The dunlin mirror hangs by the stairs.");
      const seven = await save(laptop, "The avocet bell rings at seven.");
      const cellar = await save(laptop, "The ruddy drum stands in the cellar.");
      await w.pass(DAY);
      await laptop.syncOn();
      const syncing = how.alone === true ? [laptop] : [laptop, desk];
      if (how.alone !== true) await desk.syncOn();
      const everywhere: readonly Place[] = [...syncing, ann.online];
      await level(...syncing);
      assert.ok(w.requestsSaying("plover lamp").length > 0, "its words went out once, where this looks for them");
      const command = await wayBackOf(laptop);

      const since = await save(laptop, "The snipe ladder was painted green.");
      const nine = await correct(laptop, seven, "The avocet bell rings at nine.");
      const porch = await correct(laptop, cellar, "The ruddy drum stands on the porch.");
      for (const id of [erased, gate[0]!, undone, porch]) await forget(laptop, id);
      await level(...syncing);
      await undo(laptop, undone);
      await level(...syncing);
      for (let day = 0; day < how.used; day += 1) {
        await w.pass(DAY);
        for (const m of syncing) await m.worker();
      }
      await forget(laptop, held);
      await level(...syncing);
      for (const id of [erased, ...gate, porch]) await is(everywhere, id, "erased");
      for (const id of [undone, since, nine]) await is(everywhere, id, "live");

      if (how.offFirst === true) await laptop.syncOff();
      const said = await goBack(laptop, command, how.byHand);
      if (how.byHand !== true) assert.equal(/Sync is off here/u.test(said), how.offFirst === true, said);
      assert.doesNotMatch(said, /reached your online account/u, "everything had");
      const sent = w.sent.length;
      const fromHere = (): typeof w.sent => w.sent.slice(sent).filter((s) => s.from === "old laptop");
      for (const id of [erased, gate[0]!, held, undone, seven, cellar]) await is([laptop], id, "live");
      for (const id of [since, nine]) await is([laptop], id, "never here");
      await laptop.worker();
      await w.pass(HOUR);
      await laptop.worker();
      for (let day = 0; day < how.off; day += 1) {
        await w.pass(DAY);
        // A worker every night forgets by itself, each computer its own; that isn't what is asked here.
        if (day % 20 === 0) for (const m of syncing) await m.worker();
      }
      assert.deepEqual(fromHere(), [], "off, it asks the server nothing");
      await is(everywhere.filter((p) => p !== laptop), erased, "erased");
      await is([laptop], erased, "live");

      const later = await save(laptop, "The smew lantern was lit on Friday.");
      const on = await laptop.syncOn();
      if (how.byHand !== true) assert.match(on, /This is an older copy of a memory that is in this account\./u);
      assert.ok(on.indexOf("This is an older copy") < on.indexOf("Bringing this memory"), on);
      await level(...syncing);
      assert.doesNotMatch((await laptop.cli(["sync"])).text, /older copy/u);
      await w.pass(2 * DAY);
      for (const m of syncing) await m.worker();
      await level(...syncing);
      for (const id of [erased, ...gate, held, porch]) await is(everywhere, id, "erased");
      for (const id of [undone, since, nine, later]) await is(everywhere, id, "live");
      await is(everywhere, seven, "put away");
      assert.deepEqual(fromHere().filter((s) => /plover lamp|siskin gate|godwit chair/iu.test(s.all)).map((s) => s.path), [], "and never sends what was deleted");
      for (const words of ["plover lamp", "siskin gate", "godwit chair"]) assert.deepEqual(filesSaying(join(w.root, "hosted"), words), []);
      await alike(...everywhere);
      for (const p of everywhere) await settled(p);
    } finally {
      await w.close();
    }
  });

test("what hasn't reached the account is sent before the question: an undo and a delete made since the last round stand", { timeout: 60_000 }, async () => {
  const w = await World.open("going-back");
  try {
    const ann = w.person("ann@example.com");
    const laptop = await ann.computer("old laptop");
    const desk = await ann.computer("desk");
    const [lamp, gate] = [await save(laptop, LAMP), await save(laptop, GATE)];
    await laptop.syncOn();
    await desk.syncOn();
    await level(laptop, desk);
    const command = await wayBackOf(laptop);
    await forget(laptop, lamp);
    await level(laptop, desk);
    await undo(laptop, lamp);
    await forget(laptop, gate);
    const said = await goBack(laptop, command);
    assert.match(said, /^Sending what your online account hasn't heard of yet/mu);
    assert.doesNotMatch(said, /your online account:|never will/u);
    await w.pass(2 * DAY);
    await level(desk);
    await desk.worker();
    await level(desk);
    await is([desk, ann.online], lamp, "live");
    await is([desk, ann.online], gate, "erased");
  } finally {
    await w.close();
  }
});

test("what can't be sent is named before the yes, deletes and undone deletes first", { timeout: 60_000 }, async () => {
  const w = await World.open("going-back");
  try {
    const ann = w.person("ann@example.com");
    const laptop = await ann.computer("old laptop");
    const desk = await ann.computer("desk");
    const brought = "The dunlin mirror hangs by the stairs.";
    const [lamp, gate, chair, mirror] = [await save(laptop, LAMP), await save(laptop, GATE), await save(laptop, CHAIR), await save(laptop, brought)];
    await laptop.syncOn();
    await desk.syncOn();
    await level(laptop, desk);
    const command = await wayBackOf(laptop);
    await forget(laptop, mirror);
    await level(laptop, desk);
    laptop.offline = true;
    await undo(laptop, mirror);
    for (const id of [lamp, gate]) await forget(laptop, id);
    // Deleted, undone and deleted again: one delete. Deleted and undone: none.
    await w.pass(HOUR);
    await undo(laptop, gate);
    await w.pass(HOUR);
    await forget(laptop, gate);
    await forget(laptop, chair);
    await undo(laptop, chair);
    await save(laptop, "The smew lantern was lit on Friday.");
    for (let day = 0; day < 2; day += 1) {
      await w.pass(DAY);
      await laptop.worker();
    }
    await is([laptop], lamp, "erased");
    const said = await goBack(laptop, command);
    assert.match(said, /^2 deletes, 1 undone delete and 1 other change made here haven't reached your online account: they couldn't be sent just now, and never will be if you go on\.$/mu);
    assert.match(said, /^What you deleted and couldn't be sent is still online and on your other computers, and you would have to delete it again\.$/mu);
    assert.match(said, /^What you brought back with an undo that couldn't be sent is deleted there all the same, 24 hours after you deleted it\.$/mu);
    laptop.offline = false;
    await laptop.syncOn();
    await level(laptop, desk);
    await is([laptop, desk, ann.online], lamp, "live");
    await is([laptop, desk, ann.online], mirror, "erased");
  } finally {
    await w.close();
  }
});

test("gone back before the first round got through: nothing can be counted, and that is said", { timeout: 60_000 }, async () => {
  const w = await World.open("going-back");
  try {
    const laptop = await w.person("ann@example.com").computer("old laptop");
    await save(laptop, LAMP);
    laptop.wire = (path, go) => (path.endsWith(SYNC_PATHS.append) || path.endsWith(SYNC_PATHS.read) ? Promise.reject(new TypeError("no network")) : go());
    const on = await laptop.cli(["sync", "--on", "--server", w.r.origin]);
    assert.match(on.text, /Sync is on/u);
    const said = await goBack(laptop, await wayBackOf(laptop));
    assert.match(said, /^(?:Not everything done here has reached your online account: it couldn't all be sent just now|1 change made here hasn't reached your online account)/mu);
  } finally {
    await w.close();
  }
});

test("another memory's file isn't called an older copy of this one; an older copy turned on in another account says whose it was", { timeout: 60_000 }, async () => {
  const w = await World.open("going-back");
  try {
    const laptop = await w.person("ann@example.com").computer("old laptop");
    const other = await w.person("bea@example.com").computer("desk");
    await save(laptop, LAMP);
    await save(other, GATE);
    await laptop.syncOn();
    await level(laptop);
    const command = await wayBackOf(laptop);
    const out = join(w.root, "a copy");
    assert.equal((await other.cli(["backup", "--out", out])).code, 0);
    const file = readdirSync(out, { recursive: true }).map(String).find((f) => f.endsWith(".sqlite"))!;
    await type(laptop, command);
    const cleo = w.person("cleo@example.com");
    await cleo.online.wake();
    const theirs = await laptop.cli(["sync", "--on", "--server", w.r.origin], { as: cleo, mine: "no" });
    assert.match(theirs.text, /This is an older copy of a memory that was in another account\. Going on puts what it holds into this one\./u);

    // In the account again, and then a file from elsewhere.
    await laptop.syncOn();
    await level(laptop);
    await type(laptop, `counterparts import "${join(out, file)}"`);
    const on = await laptop.cli(["sync", "--on", "--server", w.r.origin], { mine: "no" });
    assert.match(on.text, /You signed in as/u);
    assert.doesNotMatch(on.text, /older copy/u);
  } finally {
    await w.close();
  }
});

test("a memory that never synced: import asks as it always did, and turning sync on says nothing of an older copy", async () => {
  const w = await World.open("going-back");
  try {
    const laptop = await w.person("ann@example.com").computer("old laptop");
    await save(laptop, LAMP);
    const out = join(w.root, "a copy");
    assert.equal((await laptop.cli(["backup", "--out", out])).code, 0);
    const file = readdirSync(out, { recursive: true }).map(String).find((f) => f.endsWith(".sqlite"))!;
    const said = await type(laptop, `counterparts import "${join(out, file)}"`);
    assert.doesNotMatch(said, /account|sync/iu);
    assert.doesNotMatch(await laptop.syncOn(), /older copy/u);
  } finally {
    await w.close();
  }
});

for (const [what, moves, undone] of [["where it moved to", true, false], ["in a folder of its own that stays", false, false], ["also when the going back is undone", true, true]] as const)
  test(`the copy gone back to still goes on the day that was named, ${what}`, { timeout: 60_000 }, async () => {
    const w = await World.open("going-back");
    try {
      const laptop = await w.person("ann@example.com").computer("old laptop");
      // The usual place, beside the store, is moved with it.
      if (moves) {
        const { snapshots: _, ...usual } = laptop.settings;
        Object.defineProperty(laptop, "settings", { get: () => usual });
        writeFileSync(laptop.config, JSON.stringify(usual));
      }
      const lamp = await save(laptop, LAMP);
      await laptop.syncOn();
      await level(laptop);
      const command = await wayBackOf(laptop);
      const before = dirname(fileIn(command));
      const until = /before sync, until (.+?), when/u.exec((await laptop.cli(["sync"])).text)![1]!;
      await forget(laptop, lamp);
      for (let day = 0; day < 3; day += 1) {
        await w.pass(DAY);
        await laptop.worker();
      }
      const said = await goBack(laptop, command);
      const at = /The file you imported is (now|still) at (.+?)\. It isn't encrypted: it is removed on (.+?), as before/u.exec(said);
      assert.ok(at !== null, said);
      assert.deepEqual([at[1], at[3]], [moves ? "now" : "still", until]);
      const after = dirname(at[2]!);
      assert.deepEqual([existsSync(after), existsSync(before)], [true, !moves]);
      assert.doesNotMatch((await laptop.cli(["sync"])).text, /counterparts import/u, "gone back to already");
      if (undone) await type(laptop, "counterparts start-fresh --undo --yes --nothing-is-open");
      const where = undone ? before : after;
      for (let day = 3; day < 13; day += 1) await w.pass(DAY);
      await laptop.worker();
      assert.ok(existsSync(where), "its day hasn't come");
      await w.pass(DAY);
      await laptop.worker();
      assert.equal(existsSync(where), false);
      assert.ok(existsSync(dirname(where)), "the folder, and what else is in it, stays");
    } finally {
      await w.close();
    }
  });
