/**
 * BACK TO THE COPY FROM BEFORE SYNC (builder J), which a person is told of for two weeks: put in place with `import`, or by
 * hand. What was deleted since is back on that computer alone, which sends nothing. Turned on again, the deletes the account
 * knows stand everywhere, and the rest is as it is in the account. Invented people and text. Hermetic.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { run } from "../../src/adapters/cli/index.js";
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
  const code = await run(args, { io, env: {}, home: m.home, processes: () => ({ looked: true, processes: [] }) });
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

test("what hasn't reached the account is named before the yes, deletes first: gone back all the same, such a delete is to be made again", { timeout: 60_000 }, async () => {
  const w = await World.open("going-back");
  try {
    const ann = w.person("ann@example.com");
    const laptop = await ann.computer("old laptop");
    const desk = await ann.computer("desk");
    const [lamp, gate, chair] = [await save(laptop, LAMP), await save(laptop, GATE), await save(laptop, CHAIR)];
    await laptop.syncOn();
    await desk.syncOn();
    await level(laptop, desk);
    const command = await wayBackOf(laptop);
    laptop.offline = true;
    for (const id of [lamp, gate, chair]) await forget(laptop, id);
    await undo(laptop, chair);
    await save(laptop, "The smew lantern was lit on Friday.");
    for (let day = 0; day < 2; day += 1) {
      await w.pass(DAY);
      await laptop.worker();
    }
    await is([laptop], lamp, "erased");
    const said = await goBack(laptop, command);
    assert.match(said, /^2 deletes and 1 other change made here haven't reached your online account, and won't if you go on\. To send them first, stop here and run `counterparts sync --now`\.$/mu);
    assert.match(said, /^If your account can't be reached, that won't help: .*delete it again\.$/mu);
    laptop.offline = false;
    await laptop.syncOn();
    await level(laptop, desk);
    await is([laptop, desk, ann.online], lamp, "live");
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
