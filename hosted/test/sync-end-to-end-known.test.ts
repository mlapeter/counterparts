/**
 * WHAT IS KNOWN NOT TO HOLD YET, each as a person meets it. A test here is
 * skipped under its finding's name; when the fix arrives, change `known` to
 * `holds`, and it runs with the others. `SYNC_E2E_KNOWN=1` runs them all, and each that still
 * fails is still open; `SYNC_E2E_KNOWN=K-1,E-1` runs those. Run this file by itself
 * then: under bun, a test that fails stops the files after it.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { Book, DAY, HOUR, Machine, World, alike, correct, dreamOf, drawOn, feel, filesSaying, forget, forgetAgain, level, nightQuoting, recalled, save, settled, standing, takeBack, undo } from "./sync-end-to-end-kit.js";
import type { Online, Person, Place } from "./sync-end-to-end-kit.js";

interface Home {
  readonly w: World;
  readonly ann: Person;
  readonly laptop: Machine;
  readonly desk: Machine;
  readonly online: Online;
  readonly everywhere: readonly Place[];
}
const asked = (process.env["SYNC_E2E_KNOWN"] ?? "").split(",");
/** Two computers that sync, unless `off`. */
const known = (finding: string, what: string, live: (h: Home) => Promise<void>, off = false): void => lives(finding, what, live, off, asked.includes("1") || asked.includes(finding));
/** One that held when it was tried here, or holds since: an ordinary test. */
const holds = (finding: string, what: string, live: (h: Home) => Promise<void>, off = false): void => lives(finding, what, live, off, true);
function lives(finding: string, what: string, live: (h: Home) => Promise<void>, off: boolean, run: boolean): void {
  (run ? test : test.skip)(`${finding}. ${what}`, { timeout: 60_000 }, async () => {
    const w = await World.open("known");
    try {
      const ann = w.person("ann@example.com");
      const laptop = await ann.computer("laptop");
      const desk = await ann.computer("desk");
      if (!off) {
        await laptop.syncOn();
        await desk.syncOn();
        await level(laptop, desk);
      }
      await live({ w, ann, laptop, desk, online: ann.online, everywhere: [laptop, desk, ann.online] });
      await w.nothingOfErased();
    } finally {
      await w.close();
    }
  });
}
const is = async (places: readonly Place[], id: string, what: string): Promise<void> => assert.deepEqual(await Promise.all(places.map(async (p) => `${p.name} ${(await standing(p, id)).is}`)), places.map((p) => `${p.name} ${what}`));

// ── K: found here ───────────────────────────────────────────────────────────

const ATTIC = "The heron kettle is in the attic.";
/** Corrected on the laptop, the correction deleted, and a day gone by. */
async function correctedAndErased({ w, laptop }: Home, id: string): Promise<string> {
  const next = await correct(laptop, id, "The heron kettle is in the hall.");
  await laptop.worker();
  await forget(laptop, next);
  await laptop.worker();
  await w.pass(30 * HOUR);
  await laptop.worker();
  return next;
}
async function oldStaysAway(places: readonly Place[], old: string): Promise<void> {
  await is(places, old, "put away");
  for (const p of places) assert.equal((await recalled(p, "where is the heron kettle?")).includes(ATTIC), false, p.name);
}
holds("K-1", "corrected, the correction deleted and erased, while a computer was away: the old wording stays put away there too", async (h) => {
  const old = await save(h.laptop, ATTIC);
  await level(h.laptop, h.desk);
  h.desk.offline = true;
  await correctedAndErased(h, old);
  h.desk.offline = false;
  await level(h.laptop, h.desk);
  await oldStaysAway(h.everywhere, old);
});
for (const after of [0, 20 * DAY])
  holds("K-1", `the same, and a new computer joins ${after === 0 ? "then" : "once the log has let its words go"}`, async (h) => {
    const old = await save(h.laptop, ATTIC);
    await level(h.laptop, h.desk);
    await correctedAndErased(h, old);
    await level(h.laptop, h.desk);
    await h.w.pass(after);
    await level(h.laptop, h.desk);
    const third = await h.ann.computer("third");
    await third.syncOn();
    await level(h.laptop, h.desk, third);
    await oldStaysAway([...h.everywhere], old);
    assert.notEqual((await standing(third, old)).is, "live");
    assert.equal((await recalled(third, "where is the heron kettle?")).includes(ATTIC), false);
  });
holds("K-1", "the same, and a computer whose sync was off meanwhile turns it on again", async (h) => {
  const old = await save(h.laptop, ATTIC);
  await level(h.laptop, h.desk);
  await h.desk.syncOff();
  await correctedAndErased(h, old);
  await h.desk.syncOn();
  await level(h.laptop, h.desk);
  await oldStaysAway(h.everywhere, old);
});
holds("K-1", "the same, and a computer that has the same sentence of its own joins", async (h) => {
  const old = await save(h.laptop, ATTIC);
  await correctedAndErased(h, old);
  const third = await h.ann.computer("third");
  const own = await save(third, ATTIC);
  await third.syncOn();
  await level(h.laptop, h.desk, third);
  const ends = await Promise.all([h.laptop, h.desk, third].map(async (p) => (await standing(p, own)).is));
  assert.deepEqual(new Set(ends).size, 1, ends.join());
});

holds("K-2", "deleted on one computer, corrected on another that hadn't heard: the person is told once that the correction is still there", async (h) => {
  const old = await save(h.laptop, ATTIC);
  await level(h.laptop, h.desk);
  h.laptop.offline = h.desk.offline = true;
  await forget(h.desk, old);
  await correct(h.laptop, old, "The heron kettle is in the hall.");
  h.laptop.offline = h.desk.offline = false;
  await level(h.laptop, h.desk);
  // Said with the next recall, where the delete was asked for; and the once after it, not again.
  assert.match(await recalled(h.desk, "what is on today?"), /correction of what was deleted/i);
  assert.doesNotMatch(await recalled(h.desk, "what is on today?"), /correction of what was deleted/i);
});

holds("K-3", "deleted and taken back before the delete had left: nothing is told as a change that couldn't be sent", async ({ desk, laptop }) => {
  const id = await save(desk, ATTIC);
  await level(laptop, desk);
  desk.offline = true;
  await forget(desk, id);
  await undo(desk, id);
  desk.offline = false;
  await level(laptop, desk);
  await is([laptop, desk], id, "live");
  assert.doesNotMatch((await desk.cli(["sync"])).text, /couldn't be sent/);
});

// ── B, C and D: the account, the merge, turning it on ───────────────────────

holds("B2-1", "one sentence two computers both had, corrected once a computer has joined days later: that one has the new words too", async ({ w, ann, laptop, desk }) => {
  await save(laptop, ATTIC);
  const own = await save(desk, ATTIC);
  await laptop.syncOn();
  await desk.syncOn();
  await level(laptop, desk);
  for (let d = 0; d < 9; d += 1) {
    await w.pass(4 * DAY);
    await level(laptop, desk);
  }
  const third = await ann.computer("third");
  await third.syncOn();
  await level(laptop, desk, third);
  await correct(desk, own, "The heron kettle is in the hall.");
  await level(laptop, desk, third);
  const said = await recalled(third, "where is the heron kettle?");
  assert.match(said, /in the hall/);
}, true);

holds("B2-3", "a handoff that quotes a memory: erased, its words leave the account", async ({ w, laptop, desk }) => {
  const at = laptop.folder("boats", "git@github.com:ann/boats.git");
  const id = await save(laptop, "The petrel engine runs on the old blue battery.", {}, at);
  await laptop.tool("session_end", { handoff: "Next: The petrel engine runs on the old blue battery. Charge it." }, at);
  await level(laptop, desk);
  assert.ok(filesSaying(`${w.root}/hosted`, "old blue battery").length > 0);
  await forget(laptop, id);
  await level(laptop, desk);
  for (let d = 0; d < 3; d += 1) {
    await w.pass(DAY);
    await level(laptop, desk);
  }
  assert.deepEqual(filesSaying(`${w.root}/hosted`, "old blue battery"), []);
});

known("K-4", "deleted elsewhere and erased, heard by `sync --now` typed by hand with no worker after: its words leave the wake text kept here", async ({ w, laptop, desk }) => {
  const id = await save(laptop, ATTIC);
  await level(laptop, desk);
  await w.pass(HOUR);
  await desk.worker();
  assert.ok(filesSaying(desk.dir, "heron kettle").length > 0, "the search finds what is there");
  await forget(laptop, id);
  for (let day = 0; day < 3; day += 1) {
    await level(laptop, desk);
    await w.pass(30 * HOUR);
  }
  await level(laptop, desk);
  assert.deepEqual(filesSaying(desk.dir, "heron kettle"), []);
});

// ── pairs: the smallest of what the hard life found (`sync-end-to-end-pairs`), with right clocks ──

const [HALL, SHED] = ["The heron kettle is in the hall.", "The heron kettle is in the shed."];
/** A few days go by, so that what was deleted is erased. */
async function daysLater({ w, laptop, desk }: Home): Promise<void> {
  for (let d = 0; d < 3; d += 1) {
    await level(laptop, desk);
    await w.pass(30 * HOUR);
  }
  await level(laptop, desk);
}
known("D-F-C", "corrected on two computers that hadn't heard each other, and one of the two taken back: the other still stands, everywhere", async (h) => {
  const { laptop, desk } = h;
  const old = await save(laptop, ATTIC);
  await level(laptop, desk);
  laptop.offline = true;
  const hall = await correct(desk, old, HALL);
  const shed = await correct(laptop, old, SHED);
  laptop.offline = false;
  await level(laptop, desk);
  await takeBack(desk, old, hall);
  await daysLater(h);
  await is(h.everywhere, old, "put away");
  await is(h.everywhere, hall, "live");
  await is(h.everywhere, shed, "live");
});
for (const erased of [false, true])
  known("C3-G3", `the wrong correction deleted, and then taken back${erased ? " once it is erased" : ""}: the first wording is in recall again, everywhere`, async (h) => {
    const { laptop, desk } = h;
    const old = await save(laptop, ATTIC);
    await level(laptop, desk);
    const hall = await correct(desk, old, HALL);
    await level(laptop, desk);
    await forget(desk, hall);
    if (erased) await daysLater(h);
    await takeBack(desk, old, hall);
    await daysLater(h);
    await is(h.everywhere, hall, "erased");
    await is(h.everywhere, old, "live");
  });
holds("C3-G3", "a correction taken back, and then the wrong one deleted: the first wording is in recall again, everywhere", async (h) => {
  const { laptop, desk } = h;
  const old = await save(laptop, ATTIC);
  await level(laptop, desk);
  const hall = await correct(desk, old, HALL);
  await level(laptop, desk);
  await takeBack(desk, old, hall);
  await forget(desk, hall);
  await daysLater(h);
  await is(h.everywhere, hall, "erased");
  await is(h.everywhere, old, "live");
});
known("K-1", "one said to hold over another by someone who hadn't heard that it was deleted: the other is the same everywhere", async (h) => {
  const { laptop, desk, online } = h;
  const old = await save(laptop, ATTIC);
  const hall = await save(laptop, HALL, { updates: old, how: "open" });
  await level(laptop, desk);
  await forget(online, old);
  assert.equal((await desk.cli(["settle", "--undo", (await desk.look((s) => s.contradictionBetween(old, hall)))!.id])).code, 0);
  assert.equal((await desk.cli(["settle", "--holds", old, "--against", hall, "--how", "corrected", "--why", "I looked"])).code, 0);
  await daysLater(h);
  const so = await Promise.all(h.everywhere.map(async (p) => (await standing(p, hall)).is));
  assert.equal(new Set(so).size, 1, so.join(", "));
});
known("K-5", "a feeling about a memory that was replaced, and the old one deleted where neither had been heard: its reason is the same everywhere", async (h) => {
  const { laptop, desk } = h;
  const old = await save(laptop, ATTIC);
  await level(laptop, desk);
  await feel(desk, old, "glad", "what the quince brought back");
  await correct(desk, old, HALL, "changed");
  await forget(laptop, old);
  await daysLater(h);
  await alike(...h.everywhere);
});

const NOT_SIGNED_IN = /isn't signed in (?:here|on this computer)/;
known("D-T1", "the memory's folder put back from a backup again and again, at the same path: each time it isn't signed in until the person says so", async ({ w, laptop, desk, online }) => {
  for (let n = 1; n <= 4; n += 1) {
    const id = await save(laptop, `The plover lamp was bought in year ${String(n)} of the lease.`);
    await level(laptop, desk);
    const disk = laptop.backUp(`n${String(n)}`);
    const since = await save(laptop, `The dotterel mirror cracked in year ${String(n)}, after the backup.`);
    await level(laptop, desk);
    await w.pass(HOUR);
    laptop.putBack(disk);
    await laptop.worker();
    assert.match((await laptop.cli(["sync"])).text, NOT_SIGNED_IN, `restore ${String(n)}`);
    await laptop.syncOn();
    await level(laptop, desk);
    await is([laptop, desk, online], id, "live");
    await is([laptop, desk, online], since, "live");
  }
  await alike(laptop, desk, online);
});
known("D-T1", "her whole home folder on a new computer, the old one still in use: the new one signs in by itself, and both go on", async ({ w, ann, laptop, desk, online }) => {
  await save(laptop, "The plover lamp was bought in the spring.");
  await level(laptop, desk);
  const next = await ann.computer("next");
  laptop.cloneTo(next);
  await save(laptop, "The dotterel mirror cracked on the old computer.");
  await save(next, "The whimbrel clock stopped on the new computer.");
  await w.pass(HOUR);
  for (const m of [next, laptop, desk, next]) await m.worker();
  assert.match((await next.cli(["sync"])).text, NOT_SIGNED_IN);
  assert.doesNotMatch((await laptop.cli(["sync"])).text, NOT_SIGNED_IN);
  for (const p of [laptop, desk, online]) assert.doesNotMatch(JSON.stringify(await p.look((s) => s.list({ type: "memory" }).map((id) => s.readProse(id).body))), /whimbrel/);
  await next.syncOn();
  await level(laptop, next, desk);
  await alike(laptop, next, desk, online);
  for (const p of [laptop, next, desk, online]) assert.equal((await p.look((s) => s.list({ type: "memory", archived: false }).filter((id) => /plover|dotterel|whimbrel/.test(s.readProse(id).body)))).length, 3, p.name);
});

known("K-6", "sync off on both, a feeling noted on one, and the other turned on first: the feeling reaches the other and the online memory", async ({ w, laptop, desk, online, everywhere }) => {
  const id = await save(laptop, ATTIC);
  await level(laptop, desk);
  await laptop.syncOff();
  await desk.syncOff();
  await feel(laptop, id, "glad", "what the quince brought back");
  await w.pass(HOUR);
  await desk.syncOn();
  await laptop.syncOn();
  await level(laptop, desk);
  assert.deepEqual(await Promise.all(everywhere.map(async (p) => `${p.name} ${String(await p.look((s) => s.feelingsFor(id).length))}`)), everywhere.map((p) => `${p.name} 1`));
  await alike(laptop, desk, online);
});

known("K-6", "sync off on both, what a memory is about marked by hand on one, and the other turned on first: the mark reaches the others", async ({ w, laptop, desk, online }) => {
  const id = await save(laptop, ATTIC);
  await level(laptop, desk);
  await laptop.syncOff();
  await desk.syncOff();
  const out = await laptop.cli(["about", id, "owner", "--why", "it's hers"]);
  assert.equal(out.code, 0, out.text);
  await w.pass(HOUR);
  await desk.syncOn();
  await laptop.syncOn();
  await level(laptop, desk);
  await alike(laptop, desk, online);
});

known("K-7", "a delete taken back with sync off, after the others erased it: it stays there alone, and she hears so at once and when sync is on again", async ({ w, laptop, desk, online }) => {
  const id = await save(laptop, ATTIC);
  await level(laptop, desk);
  await forget(laptop, id);
  await level(laptop, desk);
  await laptop.syncOff();
  await w.pass(2 * DAY);
  await desk.worker();
  assert.match(JSON.stringify(await undo(laptop, id)), /Sync is off here, and your other computers may have erased it/);
  await laptop.syncOn();
  await level(laptop, desk);
  const next = await recalled(laptop, "what is on today?");
  assert.match(next, /it's only on this computer/);
  assert.doesNotMatch(await recalled(laptop, "what is on today?"), /it's only on this computer/, "said once");
  await w.pass(2 * DAY);
  await level(laptop, desk);
  assert.equal((await standing(laptop, id)).is, "live");
  for (const p of [desk, online]) assert.equal((await standing(p, id)).is, "erased", p.name);
  // As she was told: said again, it is a new memory, and that one reaches them.
  const again = await save(laptop, ATTIC);
  assert.notEqual(again, id);
  await level(laptop, desk);
  for (const p of [laptop, desk, online]) assert.deepEqual(await standing(p, again), { is: "live", text: ATTIC }, p.name);
});

/** Brought back on the laptop with sync off, once the others had erased it: only there. */
async function onlyOnTheLaptop({ w, laptop, desk }: Home): Promise<string> {
  const id = await save(laptop, ATTIC);
  await level(laptop, desk);
  await forget(laptop, id);
  await level(laptop, desk);
  await laptop.syncOff();
  await w.pass(2 * DAY);
  await desk.worker();
  await undo(laptop, id);
  await laptop.syncOn();
  await level(laptop, desk);
  return id;
}
known("K-13", "a person the laptop knows as a person is one too on a new computer and online, after their first night", async ({ w, laptop, desk, everywhere, online }) => {
  await laptop.worker();
  await save(laptop, "Odile lent us the long saw.", { people: ["Odile"] });
  await laptop.syncOn();
  await desk.syncOn();
  await online.tool("recall", { question: "what did Odile lend us?" });
  for (let d = 0; d < 2; d += 1) {
    await w.pass(26 * HOUR);
    await level(laptop, desk);
  }
  const kinds = (p: Place): Promise<unknown[]> => p.look((s) => s.list({ type: "schema" }).filter((id) => s.row(id)?.title === "Odile").map((id) => s.row(id)?.subject_kind));
  assert.deepEqual(await Promise.all(everywhere.map(kinds)), everywhere.map(() => ["person"]));
}, true);
for (const where of ["on the laptop, away", "on the desk, while the laptop is away"] as const)
  known("C-answer", `an answer whose reason quotes a third memory, deleted ${where}: the answer reaches everybody, and the words nobody`, async (h) => {
    const { w, laptop, desk, everywhere } = h;
    const [third, old, now] = [await save(laptop, "The juniper barrel leaks at the seam."), await save(laptop, "The cider press is at the mill."), await save(laptop, "The cider press went to the farm with the barrels.")];
    await level(laptop, desk);
    laptop.offline = true;
    const out = await laptop.cli(["settle", "--holds", now, "--against", old, "--how", "changed", "--why", "since The juniper barrel leaks at the seam."]);
    assert.equal(out.code, 0, out.text);
    await forget(where.startsWith("on the laptop") ? laptop : desk, third);
    await w.pass(26 * HOUR);
    await desk.worker();
    await laptop.worker();
    laptop.offline = false;
    await daysLater(h);
    await is(everywhere, third, "erased");
    const pairs = (p: Place): Promise<unknown[]> => p.look((s) => s.contradictions({ state: "settled" }).map((c) => [[c.a, c.b].sort(), c.how, c.holds]));
    assert.deepEqual(await Promise.all(everywhere.map(pairs)), everywhere.map(() => [[[old, now].sort(), "changed", now]]));
    await alike(...everywhere);
  });
// Nights that tell a memory word for word, and who is there when it is deleted (the fifth look at deletes).
const BARREL = "The juniper barrel leaks at the seam.";
const PRESS = "The cider press squeaks on cold mornings.";
for (const cite of [true, false])
  for (const who of ["a new computer joins", "the desk, off since, comes back"] as const)
    known("E-5", `a night told two memories word for word${cite ? " and named them" : ""}; days later one is deleted, ${who} within the day, and then the other is deleted: no words of either anywhere`, async (h) => {
      const { w, ann, laptop, desk } = h;
      const ids = [await save(laptop, BARREL), await save(desk, PRESS)];
      await level(laptop, desk);
      assert.ok(await nightQuoting(laptop, ids, { cite }));
      await daysLater(h);
      if (who.startsWith("the desk")) await desk.syncOff();
      await forget(laptop, ids[0]!);
      await laptop.worker();
      await w.pass(5 * HOUR);
      const late = who.startsWith("the desk") ? desk : await ann.computer("mini");
      await late.syncOn();
      await level(laptop, late);
      const all = [...new Set([laptop, desk, late])];
      const days = async (): Promise<void> => {
        for (let d = 0; d < 3; d += 1) {
          await level(...all);
          await w.pass(30 * HOUR);
          for (const m of all) await m.worker();
        }
      };
      await days();
      await is([...all, ann.online], ids[0]!, "erased");
      await w.nothingOfErased();
      await forget(laptop, ids[1]!);
      await days();
      await alike(...all, ann.online);
    });
// The same with two that no list of the night has, so that only the words say it. Her reflection can be said anew (a memory that replaces it);
// no door writes its own text over: `Store#revise` is called for pages, summaries, handoffs and chapters, never for a reflection's words.
for (const anew of [false, true])
  for (const who of ["a new computer joins", "the desk, off since, comes back"] as const)
    holds("E-5", `a reflection tells two memories said while it was written${anew ? ", and is said anew with the second in it" : ""}; days later the first is deleted, ${who} within the day, and then the second is deleted: no words of either in the reflection`, async (h) => {
      const { w, ann, laptop, desk } = h;
      await save(laptop, ATTIC);
      await level(laptop, desk);
      assert.ok(await nightQuoting(laptop, [], { said: [BARREL, PRESS] }));
      const found = (said: string): Promise<string | undefined> => laptop.look((s) => s.list({ type: "memory" }).find((id) => s.readProse(id).body === said));
      const ids = [(await found(BARREL))!, (await found(PRESS))!];
      const lists = await laptop.look((s) => JSON.stringify([s.dreams({ limit: 9 }).map((d) => d.shown), s.reflections({ limit: 9 }).map((x) => [x.shown, x.cites])]));
      for (const id of ids) assert.ok(!lists.includes(id), "no list has it");
      const entry = (await laptop.look((s) => s.list({ type: "memory" }).find((id) => /^What stays with me/.test(s.readProse(id).body))))!;
      await daysLater(h);
      const again = anew ? await correct(laptop, entry, `I see it otherwise now. ${PRESS} That one I keep.`, "changed") : null;
      await daysLater(h);
      if (who.startsWith("the desk")) await desk.syncOff();
      await forget(laptop, ids[0]!);
      await laptop.worker();
      await w.pass(5 * HOUR);
      const late = who.startsWith("the desk") ? desk : await ann.computer("mini");
      await late.syncOn();
      await level(laptop, late);
      const all = [...new Set([laptop, desk, late])];
      for (const id of [null, ids[1]!]) {
        if (id !== null) await forget(laptop, id);
        for (let d = 0; d < 3; d += 1) {
          await level(...all);
          await w.pass(30 * HOUR);
          for (const m of all) await m.worker();
        }
      }
      await is([...all, ann.online], ids[0]!, "erased");
      await is([...all, ann.online], ids[1]!, "erased");
      // Said anew it is a memory of its own, in her own words: it stays as she said it, on every computer.
      if (again !== null) {
        await is([...all, ann.online], again, "live");
        await forget(laptop, again);
        for (let d = 0; d < 2; d += 1) {
          await w.pass(30 * HOUR);
          for (const m of all) await m.worker();
        }
      }
      await alike(...all, ann.online);
      await w.nothingOfErased();
    });
// Four ways an erased memory's words stayed behind (the sixth look at deletes).
const allDays = async (w: Home["w"], all: readonly Machine[], days = 3): Promise<void> => {
  for (let d = 0; d < days; d += 1) {
    await level(...all);
    await w.pass(30 * HOUR);
    for (const m of all) await m.worker();
  }
};
for (const teller of ["the laptop", "the desk"] as const)
  for (const from of ["the laptop, by its own id", "the desk, by its own id", "the phone"] as const)
    for (const when of ["before they meet", "days after they met"] as const) {
      if (from === "the phone" && when === "before they meet") continue;
      holds("E-6", `two computers save the same words before they meet; a reflection on ${teller} tells them; deleted on ${from}, ${when}: one answer everywhere, and no words of what is erased`, async (h) => {
        const { w, ann, laptop, desk, online, everywhere } = h;
        const other = await save(desk, ATTIC);
        await level(laptop, desk);
        const [x, y] = teller === "the laptop" ? [laptop, desk] : [desk, laptop];
        y.offline = true;
        const ids = new Map([[y, await save(y, BARREL)]]);
        await w.pass(HOUR);
        // Its own night, which asks the account first, and only then is it alone as well.
        x.offline = false;
        const before = when === "before they meet";
        ids.set(x, await save(x, BARREL));
        assert.notEqual(ids.get(x), ids.get(y));
        assert.ok(await nightQuoting(x, [ids.get(x)!, other], { cite: true }));
        const erase = async (): Promise<void> => {
          const mine = ids.get(from.startsWith("the desk") ? desk : laptop)!;
          // On the phone it is called what it is called there.
          if (from === "the phone") await forget(online, await online.look((s) => s.syncRead((t) => t.here(mine)) ?? [...ids.values()].find((id) => s.row(id) !== undefined)!));
          else await forget(from.startsWith("the desk") ? desk : laptop, mine);
        };
        if (before) await erase();
        y.offline = false;
        await level(laptop, desk);
        await w.pass(before ? 2 * HOUR : 26 * HOUR);
        await allDays(w, [laptop, desk], before ? 0 : 1);
        if (!before) await erase();
        const mini = await ann.computer("mini");
        await mini.syncOn();
        await allDays(w, [laptop, desk, mini]);
        const so = await Promise.all([...everywhere, mini].flatMap((p) => [...ids.values()].map(async (id) => `${(await standing(p, id)).is}`)));
        assert.deepEqual([...new Set(so)].length, 1, so.join(", "));
        if (!before) assert.equal(so[0], "erased");
        await w.nothingOfErased();
      });
    }
for (const how of ["corrected", "changed"] as const)
  for (const undone of [false, true])
    holds("E-6", `two computers save the same words before they meet; on the laptop a newer one takes their place (${how}${undone ? ", and is taken back" : ""}) for a reason that quotes a third, which is deleted before the desk had it: no words of it anywhere`, async (h) => {
      const { w, ann, laptop, desk, online } = h;
      const other = await save(laptop, ATTIC);
      await level(laptop, desk);
      desk.offline = true;
      const same = await save(laptop, PRESS);
      await w.pass(HOUR);
      const hers = await save(desk, PRESS);
      assert.notEqual(same, hers);
      const third = await save(laptop, BARREL);
      const out = await laptop.cli(["settle", "--holds", other, "--against", same, "--how", how, "--why", `since ${BARREL}`]);
      assert.equal(out.code, 0, out.text);
      await level(laptop);
      if (undone) await takeBack(laptop, other, same);
      await level(laptop);
      await forget(laptop, third);
      await level(laptop);
      await w.pass(HOUR);
      desk.offline = false;
      const mini = await ann.computer("mini");
      await mini.syncOn();
      await allDays(w, [laptop, desk, mini]);
      await is([laptop, desk, mini, online], third, "erased");
      await w.nothingOfErased();
    });
for (const anew of [false, true])
  known("E-6", `the desk's reflection tells what the laptop, offline, has as a memory${anew ? ", and is said anew" : ""}; that memory is deleted before anybody had it: no words of it anywhere, the freed pages of a file neither`, async (h) => {
    const { w, ann, laptop, desk, online } = h;
    const other = await save(desk, ATTIC);
    await level(laptop, desk);
    laptop.offline = true;
    const id = await save(laptop, BARREL);
    assert.ok(await nightQuoting(desk, [other], { cite: true, heard: [BARREL] }));
    // A night goes as a whole, once it is over.
    await w.pass(26 * HOUR);
    await desk.worker();
    await level(desk);
    const entry = await online.look((s) => s.list({ type: "memory" }).find((x) => /^What stays with me: The juniper barrel/.test(s.readProse(x).body)));
    assert.ok(entry !== undefined, "the reflection went, with the words");
    if (anew) await correct(desk, entry, "I see that night otherwise now, and it makes me laugh.", "changed");
    await forget(laptop, id);
    laptop.offline = false;
    await level(laptop, desk);
    await w.pass(2 * HOUR);
    const mini = await ann.computer("mini");
    await mini.syncOn();
    await allDays(w, [laptop, desk, mini]);
    await is([laptop], id, "erased");
    await is([desk, online, mini], id, "erased");
    await w.nothingOfErased();
  });
for (const late of [false, true])
  for (const cite of [true, false])
  holds("E-6", `a memory a reflection ${late ? "tells afterwards" : "told"}${cite ? " and named" : ""} is deleted and erased on the desk while sync is off there, and sync comes on again: no words of it anywhere`, async (h) => {
    const { w, laptop, desk, everywhere } = h;
    const id = await save(laptop, BARREL);
    await level(laptop, desk);
    if (!late) assert.ok(await nightQuoting(laptop, [id], { cite }));
    await daysLater(h);
    await desk.syncOff();
    await forget(desk, id);
    for (let d = 0; d < 2; d += 1) {
      await w.pass(30 * HOUR);
      await desk.worker();
    }
    await is([desk], id, "erased");
    await w.nothingOfErased([desk]);
    if (late) assert.ok(await nightQuoting(laptop, [id], { cite }));
    await desk.syncOn();
    await allDays(w, [laptop, desk]);
    await is(everywhere, id, "erased");
    await w.nothingOfErased();
  });
for (const how of ["before the laptop heard that the old one is erased", "with sync off, where the delete of the old one was taken back"] as const)
  known("E-5", `a new wording said ${how}: the old title and tags don't come back to the others with it`, async (h) => {
    const { w, laptop, desk, online } = h;
    const old = await save(laptop, "Odile hid the silver ledger behind the third jar.", { title: "The zinnia quay ledger", tags: ["zinniatag"] });
    await level(laptop, desk);
    const off = how.startsWith("with sync off");
    if (off) {
      await forget(laptop, old);
      await level(laptop, desk);
      await laptop.syncOff();
      await undo(laptop, old);
    } else {
      laptop.offline = true;
      await forget(desk, old);
    }
    for (let d = 0; d < 2; d += 1) {
      await w.pass(26 * HOUR);
      await desk.worker();
    }
    const now = await correct(laptop, old, "The silver ledger behind the third jar went to the bank on Friday, with Odile.", "changed");
    const titled = (p: Place): Promise<string> => p.look((s) => JSON.stringify([s.readProse(s.syncRead((t) => t.here(now)) ?? now), s.row(s.syncRead((t) => t.here(now)) ?? now)]));
    assert.match(await titled(laptop), /zinnia quay ledger/, "it took the title over");
    laptop.offline = false;
    if (off) await laptop.syncOn();
    await daysLater(h);
    await is([laptop, desk, online], now, "live");
    for (const p of [desk, online]) assert.doesNotMatch(await titled(p), /zinnia/i, p.name);
  });
known("K-14", "two cards of one name, put together by the laptop's night and taken apart by her: a computer that joins leaves them so", async (h) => {
  const { w, laptop, desk, online, everywhere } = h;
  const made = await save(laptop, "Wren fixed the gate hinge on Saturday.");
  // Two of one name is what a store from before October 2026 can hold; no door makes them any more.
  const twins = await laptop.asOlder((s) => ["Wren", "wren"].map((name) => {
    const id = s.put({ type: "schema", kind: "entity", title: name, body: name, meta: { role: "entity", name, aliases: [] } });
    s.linkSubjects([{ memoryId: made, subjectId: id }], "birth");
    return id;
  }));
  const live = (p: Place): Promise<string[]> => p.look((s) => twins.filter((id) => s.row(s.syncRead((t) => t.here(id)) ?? id)?.archived === 0));
  await laptop.worker();
  assert.equal((await live(laptop)).length, 1, "the night puts them together");
  const out = await laptop.cli(["dream", "--undo-twins"]);
  assert.equal(out.code, 0, out.text);
  assert.deepEqual(await live(laptop), twins);
  await laptop.syncOn();
  await online.tool("recall", { question: "what did Wren fix?" });
  await w.pass(HOUR);
  await desk.syncOn();
  for (let d = 0; d < 3; d += 1) {
    await w.pass(26 * HOUR);
    await laptop.worker();
    await desk.worker();
  }
  await level(laptop, desk);
  assert.deepEqual(await Promise.all(everywhere.map(live)), everywhere.map(() => twins));
}, true);
// Decided (CONTRACT 13, known difference 2): where sync was switched off as the 24 hours ended, that computer's own erase
// emptied what named the memory, and nothing fills it again. Only there; the memory itself is back, and who joins later has all.
for (const cite of [true, false])
  holds("K-15", `erased on the laptop by its own clock while sync is off there, taken back in time on the phone: the memory is back, and the reflection that told it${cite ? " and named it" : ""} stays emptied on the laptop and is whole elsewhere, on a new computer too`, async (h) => {
    const { w, ann, laptop, desk, online, everywhere } = h;
    const ids = [await save(laptop, BARREL), await save(desk, PRESS)];
    await level(laptop, desk);
    assert.ok(await nightQuoting(desk, ids, { cite }));
    await daysLater(h);
    await forget(desk, ids[0]!);
    await level(desk, laptop);
    await laptop.syncOff();
    await w.pass(20 * HOUR);
    await undo(online, ids[0]!);
    await level(desk);
    for (let d = 0; d < 2; d += 1) {
      await w.pass(26 * HOUR);
      await laptop.worker();
    }
    await is([laptop], ids[0]!, "erased");
    await laptop.syncOn();
    await daysLater(h);
    const mini = await ann.computer("mini");
    await mini.syncOn();
    await daysLater(h);
    await level(laptop, desk, mini);
    await is([...everywhere, mini], ids[0]!, "live");
    // One that names nothing it was shown has no memory of its own, so there the memories are the same on the laptop too.
    await alike(desk, online, mini, ...(cite ? [] : [laptop]));
    const told = (p: Place): Promise<string[]> => p.look((s) => s.reflections({ limit: 9 }).map((r) => String(r.entry)));
    for (const p of [desk, online, mini]) assert.ok((await told(p)).some((t) => t.includes(BARREL)), p.name);
    assert.equal((await told(laptop)).some((t) => t.includes(BARREL)), false);
  });
// The desk had the night and went offline before it was sent. Back, it has things to read first, so the account doesn't
// give it the night again yet: its dream stays held, but its reflection, which names that dream, goes. Then the laptop,
// which dreamed the same night meanwhile, is given it, and the desk takes its own dream back: no one will ever have it.
for (const erased of [false, true])
  holds("K-16", `the desk dreams, is offline before its night is told, and the laptop dreams that night instead: what the desk reflected waits nowhere for a dream that was taken back${erased ? ", also once what it told is erased" : ""}`, async (h) => {
    const { w, laptop, desk, online, everywhere } = h;
    const ids = [await save(laptop, BARREL), await save(desk, PRESS)];
    await level(laptop, desk);
    assert.ok(await nightQuoting(desk, [ids[0]!], { cite: true }));
    desk.offline = true;
    await w.pass(2 * HOUR);
    assert.ok(await nightQuoting(laptop, [ids[1]!], { cite: true }));
    await save(online, ATTIC);
    await w.pass(2 * HOUR);
    desk.offline = false;
    await desk.cli(["sync", "--now"]);
    await laptop.cli(["sync", "--now"]);
    await allDays(w, [laptop, desk]);
    if (erased) await forget(online, ids[0]!);
    await allDays(w, [laptop, desk]);
    for (const p of everywhere) await settled(p, ["undone", "erased", "too-late"]);
    await alike(...everywhere);
    if (erased) await w.nothingOfErased();
  });
/** "This one holds over that one": typed by the person on a computer, or said in a conversation online. */
const saysHolds = async (p: Place, a: string, over: string, how: string): Promise<void> => {
  if (p instanceof Machine) {
    const out = await p.cli(["settle", "--holds", a, "--against", over, "--how", how, "--why", "I looked"]);
    assert.equal(out.code, 0, out.text);
  } else {
    await p.tool("recall", { ids: [a, over] });
    await p.tool("remember", { settle: { holds: a, over, how, why: "as she told me" } });
  }
};
// An answer about two memories ends with the erase of either, and never comes back.
for (const how of ["corrected", "changed"] as const)
  holds("K-17", `she said a memory is right against another, over what a conversation online said, and the other is erased: a correction of it (${how}) made and taken back with sync off doesn't put it away elsewhere`, async (h) => {
    const { laptop, desk, online, everywhere } = h;
    const right = await save(laptop, ATTIC);
    const other = await save(desk, PRESS);
    await level(laptop, desk);
    laptop.offline = true;
    await saysHolds(laptop, right, other, "corrected");
    await saysHolds(online, other, right, "corrected");
    laptop.offline = false;
    await level(laptop, desk);
    await is(everywhere, right, "live");
    await forget(desk, other);
    await level(desk, laptop);
    await laptop.syncOff();
    await allDays(h.w, [desk]);
    const next = await correct(laptop, right, "The heron kettle is in the hall.", how);
    await takeBack(laptop, right, next);
    await is([laptop], right, "live");
    await laptop.syncOn();
    await daysLater(h);
    await is(everywhere, right, "live");
  });
// Taking back ends the one answer it takes back; what she said herself stands over what a conversation says.
for (const back of [true, false])
  holds("K-18", `"both stand", said on the laptop with sync off; ${back ? "she answers otherwise on the desk and takes that back; " : ""}later a conversation online has one hold: her "both stand" is the answer everywhere`, async (h) => {
    const { w, laptop, desk, online, everywhere } = h;
    const [a, b] = [await save(laptop, ATTIC), await save(desk, PRESS)];
    await level(laptop, desk);
    await laptop.syncOff();
    await saysHolds(laptop, a, b, "open");
    await w.pass(HOUR);
    if (back) {
      await saysHolds(desk, a, b, "changed");
      await w.pass(HOUR);
      await takeBack(desk, a, b);
    }
    await level(desk);
    await w.pass(HOUR);
    await saysHolds(online, a, b, "changed");
    await level(desk);
    await laptop.syncOn();
    await level(laptop, desk);
    for (const p of everywhere) assert.equal(await p.look((s) => s.contradictionBetween(a, b)?.how), "open", p.name);
  });
for (const off of [true, false])
  holds("K-19", `a night was shown two memories and told one; the other is deleted and erased ${off ? "with sync off, before the night was sent" : "with sync on"}: the reflection reads the same everywhere`, async (h) => {
    const { w, laptop, desk, everywhere } = h;
    const ids = [await save(laptop, BARREL), await save(desk, PRESS)];
    await level(laptop, desk);
    assert.ok(await nightQuoting(desk, [ids[1]!], { cite: true }));
    if (off) await desk.syncOff();
    await forget(desk, ids[0]!);
    for (let d = 0; d < 2; d += 1) {
      await w.pass(26 * HOUR);
      await desk.worker();
    }
    await is([desk], ids[0]!, "erased");
    if (off) await desk.syncOn();
    await daysLater(h);
    await is(everywhere, ids[0]!, "erased");
    await alike(...everywhere);
    await w.nothingOfErased();
  });
// The computer she deletes on hears of nothing any more after that one round, and its own 24 hours never end for anybody.
for (const night of ["named and quoted it", "only quoted it", "told it in a memory said anew since", "was shown it and told another", "made a gist of it"] as const)
  for (const before of ["days before", "the same evening"] as const)
    holds("E-7", `deleted on the laptop, which syncs once and is never seen again; its night ${night}, ${before}: no words of it anywhere else, nor on a computer that joins`, async (h) => {
      const { w, ann, laptop, desk, online } = h;
      const ids = [await save(laptop, BARREL), await save(desk, PRESS)];
      await level(laptop, desk);
      assert.ok(await nightQuoting(laptop, night.startsWith("was shown") ? [ids[1]!] : ids, { cite: night !== "only quoted it", gist: night.startsWith("made") }));
      if (before === "days before") await daysLater(h);
      if (night === "told it in a memory said anew since") {
        const entry = (await laptop.look((s) => s.list({ type: "memory" }).find((id) => /^What stays with me/.test(s.readProse(id).body))))!;
        await correct(laptop, entry, `I see it otherwise now. ${BARREL} That one I keep.`, "changed");
        await level(laptop);
      }
      await forget(laptop, ids[0]!);
      assert.equal((await laptop.cli(["sync", "--now"])).code, 0);
      laptop.offline = true;
      await allDays(w, [desk], 2);
      const mini = await ann.computer("mini");
      await mini.syncOn();
      await allDays(w, [desk, mini]);
      await is([desk, online], ids[0]!, "erased");
      await alike(desk, online, mini);
      await w.nothingOfErased([desk, online, mini]);
      // It may tell it in other words: what was shown it is emptied too.
      if (night.startsWith("was shown")) for (const p of [desk, online, mini]) assert.equal(await p.look((s) => s.reflections({ limit: 9 }).some((x) => String(x.entry).includes(PRESS))), false, p.name);
      for (const p of [desk, online, mini]) await settled(p, ["undone", "erased", "too-late"]);
    });
// The desk has the same words as the laptop under an id of its own, so that its telling of the answer is an entry of its own too.
for (const twin of [true, false])
  (twin ? known : holds)("K-20", `a conversation online answers about two memories for a reason that quotes a third, while sync is off on the desk, where the third is deleted and erased by its own clock${twin ? "; the desk has one of the two under an id of its own" : ""}: no words of the third anywhere, the account's log too`, async (h) => {
    const { w, laptop, desk, online, everywhere } = h;
    const [third, a] = [await save(laptop, BARREL), await save(laptop, ATTIC)];
    await level(laptop, desk);
    await desk.syncOff();
    const b = await save(laptop, PRESS);
    if (twin) await save(desk, PRESS);
    await level(laptop);
    await online.tool("recall", { ids: [a, b] });
    await online.tool("remember", { settle: { holds: a, over: b, how: "open", why: `since ${BARREL}` } });
    await forget(desk, third);
    for (let d = 0; d < 2; d += 1) {
      await w.pass(26 * HOUR);
      await desk.worker();
    }
    await is([desk], third, "erased");
    await desk.syncOn();
    await daysLater(h);
    await is(everywhere, third, "erased");
    await alike(...everywhere);
    await w.nothingOfErased();
  });
for (const cite of [true, false])
  for (const joins of [false, true])
    holds("E-7", `only the laptop had it, and it never went out; the desk's reflection, which went, tells it${cite ? " beside one it names" : ""}; the laptop deletes it, syncs once and is never seen again: no words of it ${joins ? "on a computer that joins" : "anywhere else"}`, async (h) => {
      const { w, ann, laptop, desk, online } = h;
      const named = await save(desk, PRESS);
      await level(laptop, desk);
      laptop.offline = true;
      const id = await save(laptop, BARREL);
      assert.ok(await nightQuoting(desk, [named], { cite, heard: [BARREL] }));
      await allDays(w, [desk], 2);
      await forget(laptop, id);
      laptop.offline = false;
      assert.equal((await laptop.cli(["sync", "--now"])).code, 0);
      laptop.offline = true;
      const all = [desk];
      if (joins) {
        const mini = await ann.computer("mini");
        await mini.syncOn();
        all.push(mini);
      }
      await allDays(w, all);
      w.removed.set(id, JSON.stringify([null, BARREL, []]));
      await w.nothingOfErased();
      await alike(...all, online);
      for (const p of [...all, online]) await settled(p, ["undone", "erased", "too-late"]);
    });
// "No, it was right before", said of a correction that is on its 24 hours: that is her last word on the old wording.
for (const late of [true, false])
  (late ? known : holds)("K-21", `a correction is deleted on the desk; the laptop, which heard so, says the old wording was right, and turns sync off before that is told${late ? "; it takes the delete back there once the others have erased it" : ""}: with sync on again the old wording is in recall everywhere`, async (h) => {
    const { w, laptop, desk, everywhere } = h;
    const old = await save(laptop, ATTIC);
    const next = await correct(laptop, old, "The heron kettle is in the hall.");
    await level(laptop, desk);
    await forget(desk, next);
    await level(desk, laptop);
    laptop.offline = true;
    await takeBack(laptop, old, next);
    await is([laptop], old, "live");
    await laptop.syncOff();
    laptop.offline = false;
    for (let d = 0; d < 2; d += 1) {
      await w.pass(26 * HOUR);
      await desk.worker();
    }
    await is([desk], next, "erased");
    if (late) await undo(laptop, next);
    await laptop.syncOn();
    await daysLater(h);
    await is(everywhere, old, "live");
  });
known("K-12", "the laptop is closed as its sign-in is renewed, and opened the next morning: it is still signed in", async ({ w, laptop, desk }) => {
  await w.pass(2 * HOUR);
  const id = await save(laptop, ATTIC);
  await laptop.workerKilled("/oauth/token", "after");
  await w.pass(10 * HOUR);
  await laptop.worker();
  assert.doesNotMatch((await laptop.cli(["sync"])).text, /Stopped/);
  await level(laptop, desk);
  await is([desk], id, "live");
});
/** Two months in which she asks for other things: the laptop, used every day, has let these go, and the desk, used on Saturdays, has not. */
async function letGoOnTheLaptop({ w, laptop, desk, online }: Home, ...ids: string[]): Promise<void> {
  for (let d = 1; d <= 62; d += 1) {
    await w.pass(DAY);
    await laptop.worker();
    if (d % 7 === 0) await desk.worker();
  }
  await level(laptop, desk);
  assert.deepEqual(await Promise.all(ids.map(async (id) => (await standing(laptop, id)).is)), ids.map(() => "put away"));
  for (const p of [desk, online]) assert.deepEqual(await Promise.all(ids.map(async (id) => (await standing(p, id)).is)), ids.map(() => "live"), p.name);
}
known("K-11", "what the laptop let go of comes back there when it is used on the phone, or felt about on the desk; what nobody used stays let go", async (h) => {
  const { w, laptop, desk, online } = h;
  const [used, felt, left] = [await save(laptop, ATTIC), await save(laptop, "The teapot from Odile pours to the left."), await save(laptop, "The barometer on the landing reads high.")];
  await level(laptop, desk);
  await letGoOnTheLaptop(h, used, felt, left);
  await drawOn(online, used, "Where is the heron kettle?");
  await feel(desk, felt, "glad", "how it pours");
  await w.pass(HOUR);
  await level(laptop, desk);
  await daysLater(h);
  await is([laptop], used, "live");
  await is([laptop], felt, "live");
  assert.match(await recalled(laptop, "the attic kettle"), /heron/);
  assert.match(await recalled(laptop, "the teapot from Odile"), /pours to the left/);
  await is([laptop], left, "put away");
});
known("K-11", "what the laptop let go of comes back when she says the same words again there, as the one memory it is", async (h) => {
  const { w, laptop, desk } = h;
  const id = await save(laptop, ATTIC);
  await level(laptop, desk);
  await letGoOnTheLaptop(h, id);
  await laptop.tool("remember", { text: ATTIC });
  await w.pass(HOUR);
  await laptop.worker();
  assert.match(await recalled(laptop, "the attic kettle"), /heron/);
  await daysLater(h);
  for (const p of h.everywhere) assert.equal(await p.look((s) => s.list({ type: "memory", archived: false }).filter((x) => s.row(x)?.body === ATTIC).length), 1, p.name);
});
known("K-10", "`sync --on` killed right after it turned sync on: `sync` says it is on, and doesn't still ask whose account it is", async ({ ann }) => {
  // It dies within moments of the step, so now and then just before it: then sync is off, and the question is right.
  for (let i = 0; i < 5; i += 1) {
    const m = await ann.computer(`den${String(i)}`);
    await save(m, ATTIC);
    await m.syncOnKilled({ at: "kept" });
    const { text } = await m.cli(["sync"]);
    if (!text.startsWith("Sync is on")) continue;
    assert.doesNotMatch(text, /If that is your account|Nothing new has been sent yet/);
    return;
  }
}, true);
known("K-9", "what is only on one computer is replaced there by a new wording, in a session: that one reaches the others", async (h) => {
  const id = await onlyOnTheLaptop(h);
  const now = await correct(h.laptop, id, HALL, "changed");
  await daysLater(h);
  for (const p of h.everywhere) assert.deepEqual(await standing(p, now), { is: "live", text: HALL }, p.name);
  for (const p of [h.desk, h.online]) assert.equal((await standing(p, id)).is, "erased", p.name);
});
known("K-9", "what a dream makes of one that is only on that computer stays there too, and `sync` counts it", async (h) => {
  // Taken back within the day here, so that it is still news to the laptop's first night.
  const { w, laptop, desk } = h;
  const id = await save(laptop, ATTIC);
  await level(laptop, desk);
  await forget(laptop, id);
  await level(laptop, desk);
  await laptop.syncOff();
  await undo(laptop, id);
  const other = await save(laptop, "The kettle in the attic is the one with the heron on its lid.");
  await w.pass(26 * HOUR);
  await desk.worker();
  await laptop.syncOn();
  await level(laptop, desk);
  const ONE = "The attic has the heron kettle, the one with the bird on its lid.";
  // The run by itself at night reads nothing that stays (`counterpart.ts#fenceNight`); a dream in a session does. The first try asks the account for the night.
  await laptop.tool("dream", { phase: "begin" });
  await laptop.worker();
  await laptop.session(async (call) => await dreamOf([id, other], ONE, "The heron kettle").dream!(call));
  await daysLater(h);
  const has = async (p: Place): Promise<number> => await p.look((s) => s.list({ type: "memory" }).filter((x) => s.row(x)?.body === ONE).length);
  assert.deepEqual(await Promise.all(h.everywhere.map(has)), h.everywhere.map((p) => (p === h.laptop ? 1 : 0)));
  assert.match((await h.laptop.cli(["sync"])).text, /only (?:on )?this computer|stays? on this computer/);
});

holds("D-F-A", "two computers each name somebody for the first time: every memory about her is on her card everywhere", async ({ laptop, desk, online }) => {
  laptop.offline = desk.offline = true;
  await save(laptop, "Marisol teaches the early swimming class.", { people: ["Marisol"] });
  await save(desk, "Marisol left her goggles in the van.", { people: ["Marisol"] });
  laptop.offline = desk.offline = false;
  await level(laptop, desk);
  await alike(laptop, desk, online);
});

known("D-F-B", "corrected while sync was off, deleted and taken back elsewhere: the correction lands everywhere", async ({ w, laptop, desk, online, everywhere }) => {
  const id = await save(laptop, ATTIC);
  await level(laptop, desk);
  await laptop.syncOff();
  const next = await correct(laptop, id, "The heron kettle is in the hall.");
  await forget(desk, id);
  await level(desk);
  await laptop.syncOn();
  await level(laptop, desk);
  await w.pass(HOUR);
  await undo(desk, id);
  await level(laptop, desk);
  await is(everywhere, next, "live");
  await alike(laptop, desk, online);
});

holds("D-F-G", "a project with two folders here: a handoff from elsewhere is in the one that is worked in", async ({ w, laptop, desk }) => {
  const url = "git@github.com:ann/boats.git";
  const far = laptop.folder("boats", url);
  const main = desk.folder("boats", url);
  const tree = desk.folder("boats-tree", url);
  for (const at of [main, tree, main]) {
    await save(desk, `The ${at === main ? "petrel" : "fulmar"} hull was scraped, day ${String(w.sent.length)}.`, {}, at);
    await w.pass(DAY);
    await level(desk);
  }
  await save(laptop, "The gannet mast came down in April.", {}, far);
  await laptop.tool("session_end", { handoff: "Next: sand the gannet mast." }, far);
  await level(laptop, desk);
  assert.match(JSON.stringify(await desk.tool("recall", { handle: "handoffs here" }, main)), /sand the gannet mast/);
});

holds("D-F-I", "a handoff from before sync, in a folder with nothing else, goes too", async ({ laptop, desk }) => {
  const url = "git@github.com:ann/boats.git";
  await laptop.tool("session_end", { handoff: "Next: sand the gannet mast." }, laptop.folder("boats", url));
  await laptop.syncOn();
  await desk.syncOn();
  const at = desk.folder("boats", url);
  await save(desk, "The petrel hull was scraped.", {}, at);
  await level(laptop, desk);
  assert.match(JSON.stringify(await desk.tool("recall", { handle: "handoffs here" }, at)), /sand the gannet mast/);
}, true);

holds("D-M2", "her sign-in joins while his still waits for its yes: his is refused, and nothing of hers is in his account", async ({ w, ann, laptop }) => {
  const bob = w.person("bob@example.com");
  await save(laptop, "Kittiwake is the word on the cellar door.");
  await bob.online.wake();
  const his = await laptop.cli(["sync", "--on", "--server", w.r.origin], {
    as: bob,
    mine: async () => {
      await laptop.syncOn();
      return "yes";
    },
  });
  assert.notEqual(his.code, 0, his.text);
  assert.ok(filesSaying(ann.tenant, "kittiwake").length > 0);
  assert.deepEqual(filesSaying(bob.tenant, "kittiwake"), []);
}, true);

holds("C3-G4", "a correction brought by the first move-in, into an empty online memory, and taken back later: the second move-in takes it back there too", async ({ w, ann, laptop, online }) => {
  const old = await save(laptop, ATTIC);
  const next = await correct(laptop, old, "The heron kettle is in the hall.");
  assert.equal((await ann.moveIn(laptop)).status, 200);
  await w.pass(DAY);
  await is([laptop, online], old, "put away");
  await takeBack(laptop, next, old);
  assert.equal((await ann.moveIn(laptop, true)).status, 200);
  await is([laptop, online], old, "live");
}, true);

holds("D-N1", "her store's folder copied to his computer: nothing he says there reaches her account, and nothing new of hers comes to him", async ({ w, ann, laptop, desk, online }) => {
  await save(laptop, "The kittiwake key is under the third pot.");
  await level(laptop, desk);
  const his = await w.person("bob@example.com").computer("his");
  his.putBack(laptop.backUp("copied"));
  await save(his, "The redshank boat is for sale.");
  await save(online, "The kittiwake ledger has a torn page.");
  await his.worker();
  await level(laptop, desk);
  await his.worker();
  assert.deepEqual(filesSaying(ann.tenant, "redshank"), []);
  for (const m of [laptop, desk]) assert.deepEqual(filesSaying(m.home, "redshank"), [], m.name);
  assert.deepEqual(filesSaying(his.dir, "torn page"), []);
});

for (const [how, unsent, round, days] of [
  ["", false, true, 0],
  [", with things unsent when it was copied", true, true, 0],
  [", signed in before anything else", true, false, 0],
  [", signed in a month later", true, true, 32],
] as const)
  holds("D-N1", `one person's laptop cloned to a second one${how}: both go on, and each has what the other says`, async ({ w, ann, laptop, desk, online }) => {
    const book = new Book(w);
    for (const [mark, ask] of [["avocet", "cedar"], ["bittern", "walnut"], ["curlew", "maple"], ["dunlin", "larch"]] as const) await book.save(laptop, `The *${mark}* note is pinned by the _${ask}_ door.`);
    await level(laptop, desk);
    if (unsent) {
      laptop.offline = true;
      await book.save(laptop, "The *egret* lamp was not sent before the _spruce_ copy.");
      await book.correct(laptop, book.id("dunlin"), "The *dunlin* note was moved to the _larch_ shelf.");
    }
    const twin = await ann.computer("twin");
    twin.putBack(laptop.backUp("cloned"));
    laptop.offline = false;
    await book.correct(laptop, book.id("avocet"), "The *avocet* note fell behind the _cedar_ stove.");
    await book.save(laptop, "The *fulmar* roof was mended by the _willow_ ladder.");
    await book.correct(twin, book.id("bittern"), "The *bittern* note fell behind the _walnut_ stairs.");
    await book.save(twin, "The *gannet* hull was scraped with the _poplar_ blade.");
    await book.forget(twin, book.id("curlew"));
    await w.pass(HOUR);
    if (round) for (const m of [twin, laptop, desk, twin]) await m.worker();
    // The copy is told; the one it was copied from goes on.
    assert.match((await twin.cli(["sync"])).text, /isn't signed in (?:here|on this computer)/);
    assert.doesNotMatch((await laptop.cli(["sync"])).text, /isn't signed in/);
    for (let d = 0; d < days; d += 8) {
      await w.pass(8 * DAY);
      for (const m of [laptop, desk, twin]) await m.worker();
    }
    await twin.syncOn();
    await level(laptop, twin, desk);
    assert.doesNotMatch((await twin.cli(["sync"])).text, /isn't signed in/);
    await w.pass(30 * HOUR);
    await level(laptop, twin, desk);
    const places = [laptop, twin, desk, online];
    await book.check(places);
    await alike(laptop, twin, desk, online);
    for (const p of places) {
      const said = await p.look((s) => s.list({ type: "memory", archived: false }).filter((id) => !s.isErased(id)).map((id) => s.readProse(id).body));
      assert.equal(new Set(said).size, said.length, `${p.name} has nothing twice`);
    }
  });

// ── E: deletes ──────────────────────────────────────────────────────────────

holds("E-1", "deleted, taken back, and asked for again where the taking back wasn't heard: it is erased", async ({ w, laptop, desk, everywhere }) => {
  const id = await save(laptop, ATTIC);
  await level(laptop, desk);
  await forget(desk, id);
  await level(desk, laptop);
  laptop.offline = true;
  await undo(desk, id);
  await level(desk);
  await w.pass(HOUR);
  assert.equal((await forgetAgain(laptop, id))["ok"], true);
  laptop.offline = false;
  await level(laptop, desk);
  await w.pass(30 * HOUR);
  await level(laptop, desk);
  await is(everywhere, id, "erased");
});

for (const unsent of [false, true])
  holds("E-5", `two memories felt the same way in the same few words${unsent ? ", one on a computer that is away" : ""}: one is erased, and the other keeps its feeling's words`, async ({ w, laptop, desk, online }) => {
    const gone = await save(laptop, "The heron kettle boiled dry on Sunday.");
    const kept = await save(desk, "The petrel hull was scraped in May.");
    await level(laptop, desk);
    desk.offline = unsent;
    await feel(laptop, gone, "tired", "it was so funny");
    await feel(desk, kept, "tired", "it was so funny");
    if (!unsent) await level(laptop, desk);
    await forget(laptop, gone);
    await level(laptop);
    desk.offline = false;
    await level(laptop, desk);
    await w.pass(30 * HOUR);
    await level(laptop, desk);
    for (const p of [laptop, desk, online]) assert.ok(await p.look((s) => JSON.stringify(s.feelingsOn([kept]).get(kept) ?? []).includes("it was so funny")), p.name);
  });

holds("E-9", "deleted on two computers apart, and taken back before the second delete is heard: that one stands and it is told, and a second undo brings the memory back", async ({ w, laptop, desk, online, everywhere }) => {
  const id = await save(laptop, ATTIC);
  await level(laptop, desk);
  desk.offline = true;
  await forget(laptop, id);
  await forget(desk, id);
  await level(laptop);
  assert.equal((await undo(online, id))["reason"], "released");
  desk.offline = false;
  await level(laptop, desk);
  // An undo ends the deletes that stood when the person asked, and nobody had heard of the desk's.
  await is(everywhere, id, "deleted");
  const told = (await Promise.all([laptop, desk, online].map((p) => recalled(p, "what is on today?")))).join();
  assert.match(told, /also deleted on another computer/);
  await undo(online, id);
  await level(laptop, desk);
  await is(everywhere, id, "live");
  await w.pass(30 * HOUR);
  await level(laptop, desk);
  await is(everywhere, id, "live");
});
