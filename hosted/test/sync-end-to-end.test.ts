/**
 * SYNC, END TO END: the plan's "test first" list, lived (the kit says how).
 * Three computers and the online memory, each act through the door a person or
 * their AI uses. The twelve cases, in the list's order, then the plan's others.
 *
 *  1 a batch sent twice            7 a night claimed twice
 *  2 a batch cut off halfway       8 the claimer dies midway
 *  3 a correction before its memory 9 a kind nobody here knows
 *  4 a delete before its memory   10 one poisoned entry
 *  5 delete and correct, apart    11 a computer put back from last week's disk
 *  6 the same, the other first    12 the account's log reset
 *
 * 3, 4, 9 and 10 need a client no build of ours is: it speaks to the real
 * `/sync` routes with a real sign-in (`sync-b-kit.ts`).
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { readSignIn } from "../../src/adapters/sync/sign-in-file.js";
import { action, asWritten, call, computer as strangeComputer, save as saved } from "./sync-b-kit.js";
import { DAY, HOUR, MINUTE, World, alike, correct, dreamOf, filesSaying, forget, level, recalled, save, settled, standing, undo } from "./sync-end-to-end-kit.js";
import type { Machine, Person, Place } from "./sync-end-to-end-kit.js";

interface Home {
  readonly w: World;
  readonly ann: Person;
  readonly laptop: Machine;
  readonly desk: Machine;
  readonly online: Place;
  readonly everywhere: readonly Place[];
}
/** Ann, her two computers with sync on, and her online memory. */
async function home(label: string, run: (h: Home) => Promise<void>): Promise<void> {
  const w = await World.open(label);
  try {
    const ann = w.person("ann@example.com");
    const laptop = await ann.computer("laptop");
    const desk = await ann.computer("desk");
    await laptop.syncOn();
    await desk.syncOn();
    await run({ w, ann, laptop, desk, online: ann.online, everywhere: [laptop, desk, ann.online] });
    await w.nothingOfErased();
  } finally {
    await w.close();
  }
}
/** The same everywhere, as `standing` says it. */
async function is(places: readonly Place[], id: string, what: string, text: string | null = null): Promise<void> {
  for (const p of places) assert.deepEqual(await standing(p, id), { is: what, text }, `${p.name}, ${id}`);
}
const count = (text: string, words: string): number => text.split(words).length - 1;
const KILN = "The kiln was bought at an auction in spring.";
const AUTUMN = "The kiln was bought at an auction in autumn.";

test("1. a batch whose answer was lost is sent again, and is there once", () =>
  home("twice", async ({ w, laptop, desk, online, everywhere }) => {
    const id = await save(laptop, KILN, { tags: ["pottery"], people: ["Odile"] });
    let lost = 0;
    laptop.wire = async (path, go) => {
      const res = await go();
      if (path !== "/sync/append" || lost++ > 0) return res;
      await res.arrayBuffer();
      throw new TypeError("the line went dead");
    };
    await laptop.worker();
    assert.equal(lost, 1);
    laptop.wire = null;
    await laptop.worker();
    assert.equal(w.sent.filter((s) => s.path === "/sync/append" && s.all.includes(KILN)).length, 2, "the same batch went twice");
    await level(laptop, desk);
    await is(everywhere, id, "live", KILN);
    await alike(...everywhere);
    for (const p of everywhere) {
      await settled(p);
      assert.equal(count(await recalled(p, "where was the kiln bought?"), KILN), 1, p.name);
    }
    assert.equal(await online.look((s) => s.list({ type: "memory" }).filter((m) => s.readProse(m).body === KILN).length), 1);
  }));

for (const when of ["before", "after"] as const)
  test(`2. killed ${when === "before" ? "before its second batch goes" : "once the second batch is there and nobody heard so"}: it goes on, nothing lost and nothing twice`, async () => {
    const w = await World.open(`half-${when}`);
    try {
      const ann = w.person("ann@example.com");
      const [laptop, desk] = [await ann.computer("laptop"), await ann.computer("desk")];
      await laptop.syncOn();
      await desk.syncOn();
      const ids: string[] = [];
      await laptop.session(async (remember) => {
        for (let i = 1; i <= 240; i += 1) ids.push(String((await remember("remember", { text: `Shelf ${String(i)} of the seed store holds packet number ${String(i * 7)}.` }))["id"]));
      });
      assert.equal(new Set(ids).size, 240);
      await laptop.workerKilled("/sync/append", when, 2);
      const there = await ann.online.look((s) => ids.filter((id) => s.row(id) !== undefined).length);
      assert.ok(there >= 100 && (when === "after" || there < 240), `half of it is there: ${String(there)}`);
      // The dead round's turn runs out.
      await w.pass(4 * MINUTE);
      await laptop.worker();
      await level(laptop, desk);
      await alike(laptop, desk, ann.online);
      for (const p of [laptop, desk, ann.online]) {
        assert.equal(await p.look((s) => s.list({ type: "memory" }).filter((m) => s.readProse(m).body.startsWith("Shelf ")).length), 240, p.name);
        await settled(p);
      }
    } finally {
      await w.close();
    }
  });

test("3. a correction that comes before its memory waits for it, and lands", () =>
  home("early-correction", async ({ w, ann, laptop, desk, everywhere }) => {
    const other = await strangeComputer(w.r, "cmp_strange", { browser: ann.browser });
    const memory = saved("mem_5a5a5a5a5a5a", KILN);
    const later = saved("mem_6b6b6b6b6b6b", "The tide table hangs by the back door.");
    const fix = action("revise", { id: "mem_5a5a5a5a5a5a", saw: "", body: AUTUMN, model: null, reason: "edit" }, { at: Date.now() + 1_000 });
    assert.equal((await other.append(fix, later)).status, 200);
    await level(laptop, desk);
    await is(everywhere, "mem_5a5a5a5a5a5a", "never here");
    await is(everywhere, "mem_6b6b6b6b6b6b", "live", "The tide table hangs by the back door.");
    assert.match((await laptop.cli(["sync"])).text, /1 change from your other computers waits for something that hasn't arrived yet/);
    assert.equal((await other.append(memory)).status, 200);
    await level(laptop, desk);
    await is(everywhere, "mem_5a5a5a5a5a5a", "live", AUTUMN);
    await alike(...everywhere);
    for (const p of everywhere) await settled(p);
  }));

test("4. a delete that comes before its memory holds, and a day later its words are nowhere", () =>
  home("early-delete", async ({ w, ann, laptop, desk, everywhere }) => {
    const other = await strangeComputer(w.r, "cmp_strange", { browser: ann.browser });
    const id = "mem_7c7c7c7c7c7c";
    const words = "Zelkova planks for the loft";
    const heldAt = Date.now();
    assert.equal((await other.append(action("hold", { id, heldAt, with: null, unnamed: false }))).status, 200);
    await level(laptop, desk);
    await other.append(saved(id, `${words} come on Friday.`, { at: heldAt - HOUR }));
    await level(laptop, desk);
    for (const p of everywhere) {
      assert.notEqual((await standing(p, id)).is, "live", p.name);
      assert.ok(!(await recalled(p, "what comes on Friday for the loft?")).includes(words), p.name);
    }
    await w.pass(25 * HOUR);
    await level(laptop, desk);
    for (const p of everywhere) assert.ok(["erased", "never here"].includes((await standing(p, id)).is), p.name);
    assert.deepEqual(await ann.online.look((s) => s.syncRead((t) => t.db.all<{ action: string }>("SELECT action FROM sync_log")!.filter((e) => e.action.includes(words)).length)), 0);
  }));

for (const first of ["deletes", "corrects"] as const)
  test(`${first === "deletes" ? 5 : 6}. one deletes offline while the other corrects, and who ${first} is back first: the deleted wording goes everywhere, and the new one stays everywhere`, () =>
    home(`apart-${first}`, async ({ w, ann, laptop, desk, everywhere }) => {
      const id = await save(laptop, "Quillon keeps the spare boat key in the net loft.");
      await level(laptop, desk);
      laptop.offline = desk.offline = true;
      assert.equal((await forget(desk, id))["ok"], true);
      await w.pass(MINUTE);
      const fixed = await correct(laptop, id, "Quillon keeps the spare boat key in the chandlery.");
      await w.pass(HOUR);
      const order = first === "deletes" ? [desk, laptop] : [laptop, desk];
      for (const m of order) {
        m.offline = false;
        await m.worker();
      }
      await level(laptop, desk);
      await alike(...everywhere);
      for (const p of everywhere) assert.deepEqual([(await standing(p, id)).is, (await standing(p, fixed)).is], ["deleted", "live"], p.name);
      await w.pass(25 * HOUR);
      await level(laptop, desk);
      for (const p of everywhere) assert.deepEqual([(await standing(p, id)).is, (await standing(p, fixed)).is], ["erased", "live"], p.name);
      await alike(...everywhere);
      for (const p of everywhere) await settled(p);
      // Nor does the correction keep the deleted wording, in its history or its reason.
      for (const [name, dir] of [["laptop", laptop.dir], ["desk", desk.dir], ["the account", w.root + "/hosted"]] as const) assert.deepEqual(filesSaying(dir, "net loft"), [], name);
    }));

const TWO = ["The kiln must cool two hours before anyone opens it.", "Nobody opens the kiln until it has cooled for two hours."] as const;
const ONE = "The kiln cools for two hours before anyone opens it.";
async function twoTellings(h: Home): Promise<string[]> {
  const ids = [await save(h.laptop, TWO[0]), await save(h.desk, TWO[1])];
  await save(h.laptop, "The tide table hangs by the back door.");
  await level(h.laptop, h.desk);
  await h.w.pass(10 * HOUR);
  return ids;
}
/** One merged memory in recall, on each. */
async function oneNight(places: readonly Place[]): Promise<void> {
  for (const p of places) assert.equal(await p.look((s) => s.list({ type: "memory", archived: false }).filter((m) => s.readProse(m).body === ONE).length), 1, p.name);
}

test("7. two computers ask for one night at once: one dreams, and both have the dream", () =>
  home("one-night", async (h) => {
    const ids = await twoTellings(h);
    const [a, b] = await Promise.all([h.laptop.night(dreamOf(ids, ONE, "a cooling kiln")), h.desk.night(dreamOf(ids, ONE, "a cooling kiln"))]);
    assert.equal([a, b].filter((n) => n.asked.includes("dream")).length, 1, JSON.stringify([a.run, b.run]));
    await level(h.laptop, h.desk);
    await oneNight(h.everywhere);
    await alike(...h.everywhere);
    for (const p of h.everywhere) await settled(p);
  }));

test("8. the one that dreams dies midway: the other dreams that night, and it ends as one clean night", () =>
  home("dead-night", async (h) => {
    const ids = await twoTellings(h);
    await h.laptop.nightKilled(ids, ONE);
    // Nobody hears half a night.
    await h.desk.worker();
    for (const p of [h.desk, h.online]) assert.equal(await p.look((s) => s.list({ type: "memory" }).some((m) => s.readProse(m).body === ONE)), false, p.name);
    await h.w.pass(50 * MINUTE);
    const night = await h.desk.night(dreamOf(ids, ONE, "a cooling kiln"));
    assert.equal(night.run.parts?.includes("dream"), true, JSON.stringify(night.run));
    await level(h.laptop, h.desk);
    await oneNight(h.everywhere);
    await alike(...h.everywhere);
    for (const p of h.everywhere) await settled(p, ["night-taken"]);
    for (const p of h.everywhere) assert.equal(await p.look((s) => s.dreams({ limit: 9 }).filter((d) => d.state !== "undone" && d.state !== "abandoned").length), 1, p.name);
  }));

test("9. a kind this build doesn't know is set aside, said in words, and what follows lands", () =>
  home("unknown", async ({ w, ann, laptop, desk, online, everywhere }) => {
    const other = await strangeComputer(w.r, "cmp_strange", { browser: ann.browser });
    const strange = { ...saved("mem_8d8d8d8d8d8d", "unused"), kind: "memory.sing", payload: { song: "la" }, needs: [], words: [] };
    const sent = await other.append(strange, saved("mem_9e9e9e9e9e9e", KILN));
    assert.equal(sent.status, 200, sent.text);
    await level(laptop, desk);
    await is(everywhere, "mem_9e9e9e9e9e9e", "live", KILN);
    for (const m of [laptop, desk]) assert.match((await m.cli(["sync"])).text, /1 change was made by a newer Counterparts\. It is kept/);
    await settled(online, ["unknown-kind"]);
  }));

test("10. one entry nobody can use doesn't stop the ones after it", () =>
  home("poison", async ({ w, ann, laptop, desk, everywhere }) => {
    const other = await strangeComputer(w.r, "cmp_strange", { browser: ann.browser });
    const bad = { ...saved("mem_afafafafafaf", "unused"), payload: { memory: { ...asWritten("mem_afafafafafaf", "x"), type: 7, kind: {}, tags: "no", salience: null } } };
    const sent = await other.append(saved("mem_b1b1b1b1b1b1", KILN), bad, saved("mem_b2b2b2b2b2b2", "The tide table hangs by the back door."));
    assert.equal(sent.status, 200, sent.text);
    await level(laptop, desk);
    await is(everywhere, "mem_b1b1b1b1b1b1", "live", KILN);
    await is(everywhere, "mem_b2b2b2b2b2b2", "live", "The tide table hangs by the back door.");
    const id = await save(desk, "The ferry leaves from the east quay.");
    await level(laptop, desk);
    await is(everywhere, id, "live", "The ferry leaves from the east quay.");
  }));

test("11. a computer put back from last week's disk: nothing deleted comes back, nothing is doubled, and what it had sent since is here again", () =>
  home("old-disk", async ({ w, laptop, desk, everywhere }) => {
    const kept = await save(laptop, KILN);
    const gone = await save(laptop, "Umbrel keeps the alarm code under the clock.");
    await level(laptop, desk);
    const disk = laptop.backUp("last week");
    await w.pass(2 * DAY);
    const since = await save(laptop, "The blue glaze is kept under the stairs.");
    const fixed = await correct(laptop, kept, AUTUMN);
    await forget(desk, gone);
    await level(laptop, desk);
    await w.pass(2 * DAY);
    await level(laptop, desk);
    await is(everywhere, gone, "erased");
    await w.pass(3 * DAY);
    laptop.putBack(disk);
    await is([laptop], gone, "live", "Umbrel keeps the alarm code under the clock.");
    // Its sign-in is a week old as well: each works once, so it may have to sign in again.
    if ((await laptop.cli(["sync", "--now"])).code !== 0) await laptop.syncOn();
    await level(laptop, desk);
    await is(everywhere, gone, "erased");
    await is(everywhere, since, "live", "The blue glaze is kept under the stairs.");
    await is(everywhere, fixed, "live", AUTUMN);
    await alike(...everywhere);
    for (const p of everywhere) await settled(p);
  }));

test("12. the account's log is started again: both computers go on, nothing lost, doubled or back from a delete", () =>
  home("new-log", async ({ w, ann, laptop, desk, online, everywhere }) => {
    const kept = await save(laptop, KILN, { tags: ["pottery"], people: ["Odile"] });
    const gone = await save(desk, "Umbrel keeps the alarm code under the clock.");
    await level(laptop, desk);
    const fixed = await correct(desk, kept, AUTUMN);
    await forget(laptop, gone);
    await level(laptop, desk);
    await w.pass(25 * HOUR);
    await level(laptop, desk);
    // What neither had sent yet.
    const a = await save(laptop, "The blue glaze is kept under the stairs.");
    const b = await save(online, "The ferry leaves from the east quay.");
    const c = readSignIn(laptop.dir)!;
    const computer = await laptop.look((s) => s.syncRead((t) => t.computer()));
    const log = await laptop.look((s) => s.syncRead((t) => t.log()));
    const said = await call(w.r.origin, c.access, "reset", { computer, log });
    assert.equal(said.status, 200, said.text);
    await level(laptop, desk);
    await is(everywhere, gone, "erased");
    await is(everywhere, fixed, "live", AUTUMN);
    await is(everywhere, a, "live", "The blue glaze is kept under the stairs.");
    await is(everywhere, b, "live", "The ferry leaves from the east quay.");
    await alike(...everywhere);
    for (const p of everywhere) await settled(p);
    // And a third that has nothing but the new log.
    const third = await ann.computer("third");
    await third.syncOn();
    await level(laptop, desk, third);
    await alike(laptop, third, desk, online);
    await settled(third);
  }));

// ── the plan's others ───────────────────────────────────────────────────────

test("two corrections of one memory, apart: one of them stands everywhere, and no wording is lost", () =>
  home("two-corrections", async ({ w, laptop, desk, everywhere }) => {
    const id = await save(laptop, KILN);
    await level(laptop, desk);
    laptop.offline = desk.offline = true;
    const one = await correct(laptop, id, AUTUMN);
    await w.pass(HOUR);
    const two = await correct(desk, id, "The kiln was bought at an auction in winter.");
    await w.pass(HOUR);
    laptop.offline = desk.offline = false;
    await level(laptop, desk);
    for (const p of everywhere) {
      assert.equal((await standing(p, id)).is, "put away", p.name);
      assert.deepEqual([(await standing(p, one)).text, (await standing(p, two)).text], [AUTUMN, "The kiln was bought at an auction in winter."], p.name);
      await settled(p);
    }
    await alike(...everywhere);
  }));

test("a delete taken back in time comes back everywhere, and stays", () =>
  home("undo", async ({ w, laptop, desk, online, everywhere }) => {
    const id = await save(laptop, KILN, { tags: ["pottery"] });
    await level(laptop, desk);
    await forget(laptop, id);
    await level(laptop, desk);
    await is(everywhere, id, "deleted");
    await w.pass(3 * HOUR);
    assert.equal((await undo(online, id))["ok"], true);
    await level(laptop, desk);
    await is(everywhere, id, "live", KILN);
    await w.pass(2 * DAY);
    await level(laptop, desk);
    await is(everywhere, id, "live", KILN);
    await alike(...everywhere);
  }));

test("an undo made offline says it waits; heard in time it brings the memory back, heard too late it doesn't, and says so", () =>
  home("late-undo", async ({ w, laptop, desk, everywhere }) => {
    const early = await save(laptop, KILN);
    const late = await save(laptop, "Umbrel keeps the alarm code under the clock.");
    await level(laptop, desk);
    await forget(desk, early);
    await forget(desk, late);
    await level(laptop, desk);
    laptop.offline = true;
    await w.pass(HOUR);
    const waits = await undo(laptop, early);
    assert.match(JSON.stringify(waits), /waits-for-account/);
    await w.pass(2 * HOUR);
    laptop.offline = false;
    await level(laptop, desk);
    await is(everywhere, early, "live", KILN);
    laptop.offline = true;
    assert.match(JSON.stringify(await undo(laptop, late)), /waits-for-account/);
    await w.pass(30 * HOUR);
    await desk.worker();
    laptop.offline = false;
    await level(laptop, desk);
    await is(everywhere, late, "erased");
    await is(everywhere, early, "live", KILN);
    await alike(...everywhere);
  }));

test("a laptop that sleeps through its own night: the other takes it, and the laptop's half is taken back", () =>
  home("asleep", async (h) => {
    const ids = await twoTellings(h);
    const night = await h.laptop.night(
      dreamOf(ids, ONE, "a lid closed", async () => {
        h.laptop.offline = true;
        await h.w.pass(HOUR);
        const other = await h.desk.night(dreamOf(ids, ONE, "a cooling kiln"));
        assert.ok(other.asked.includes("dream"), JSON.stringify(other.run));
        h.laptop.offline = false;
      }),
    );
    assert.ok(night.asked.includes("dream"));
    await level(h.laptop, h.desk);
    await oneNight(h.everywhere);
    await alike(...h.everywhere);
    for (const p of h.everywhere) await settled(p);
  }));
