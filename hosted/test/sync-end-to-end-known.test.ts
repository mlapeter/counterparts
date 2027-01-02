/**
 * WHAT IS KNOWN NOT TO HOLD YET, each as a person meets it. A test here is
 * skipped under its finding's name; when the fix arrives, change `known` to
 * `holds`, and it runs with the others. `SYNC_E2E_KNOWN=1` runs them all, and each that still
 * fails is still open; `SYNC_E2E_KNOWN=K-1,E-1` runs those. Run this file by itself
 * then: under bun, a test that fails stops the files after it.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { DAY, HOUR, World, alike, correct, feel, filesSaying, forget, forgetAgain, level, recalled, save, standing, takeBack, undo } from "./sync-end-to-end-kit.js";
import type { Machine, Online, Person, Place } from "./sync-end-to-end-kit.js";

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
known("K-1", "corrected, the correction deleted and erased, while a computer was away: the old wording stays put away there too", async (h) => {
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
known("K-1", "the same, and a computer whose sync was off meanwhile turns it on again", async (h) => {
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

known("K-2", "deleted on one computer, corrected on another that hadn't heard: the person is told once that the correction is still there", async (h) => {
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

known("K-3", "deleted and taken back before the delete had left: nothing is told as a change that couldn't be sent", async ({ desk, laptop }) => {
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

known("D-F-A", "two computers each name somebody for the first time: every memory about her is on her card everywhere", async ({ laptop, desk, online }) => {
  laptop.offline = desk.offline = true;
  await save(laptop, "Marisol teaches the early swimming class.", { people: ["Marisol"] });
  await save(desk, "Marisol left her goggles in the van.", { people: ["Marisol"] });
  laptop.offline = desk.offline = false;
  await level(laptop, desk);
  await alike(laptop, desk, online);
});

holds("D-F-B", "corrected while sync was off, deleted and taken back elsewhere: the correction lands everywhere", async ({ w, laptop, desk, online, everywhere }) => {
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

known("D-F-G", "a project with two folders here: a handoff from elsewhere is in the one that is worked in", async ({ w, laptop, desk }) => {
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

known("D-F-I", "a handoff from before sync, in a folder with nothing else, goes too", async ({ laptop, desk }) => {
  const url = "git@github.com:ann/boats.git";
  await laptop.tool("session_end", { handoff: "Next: sand the gannet mast." }, laptop.folder("boats", url));
  await laptop.syncOn();
  await desk.syncOn();
  const at = desk.folder("boats", url);
  await save(desk, "The petrel hull was scraped.", {}, at);
  await level(laptop, desk);
  assert.match(JSON.stringify(await desk.tool("recall", { handle: "handoffs here" }, at)), /sand the gannet mast/);
}, true);

known("D-M2", "her sign-in joins while his still waits for its yes: his is refused, and nothing of hers is in his account", async ({ w, ann, laptop }) => {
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

known("C3-G4", "a correction brought by the first move-in, into an empty online memory, and taken back later: the second move-in takes it back there too", async ({ w, ann, laptop, online }) => {
  const old = await save(laptop, ATTIC);
  const next = await correct(laptop, old, "The heron kettle is in the hall.");
  assert.equal((await ann.moveIn(laptop)).status, 200);
  await w.pass(DAY);
  await is([laptop, online], old, "put away");
  await takeBack(laptop, next, old);
  assert.equal((await ann.moveIn(laptop, true)).status, 200);
  await is([laptop, online], old, "live");
}, true);

known("D-N1", "her store's folder copied to his computer: nothing he says there reaches her account, and nothing new of hers comes to him", async ({ w, ann, laptop, desk, online }) => {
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

known("D-N1", "one person's laptop cloned to a second one: both go on, and each has what the other says", async ({ w, ann, laptop, desk, online }) => {
  await level(laptop, desk);
  const twin = await ann.computer("twin");
  twin.putBack(laptop.backUp("cloned"));
  for (let d = 0; d < 2; d += 1) {
    await save(laptop, `The heron kettle boiled ${String(d + 2)} times.`);
    await save(twin, `The petrel hull needs ${String(d + 2)} coats.`);
    await w.pass(DAY);
    for (const m of [laptop, twin, desk, laptop, twin]) await m.worker();
  }
  for (const m of [laptop, twin]) if ((await m.cli(["sync", "--now"])).code !== 0) await m.syncOn();
  await level(laptop, twin, desk);
  await alike(laptop, twin, desk, online);
});

// ── E: deletes ──────────────────────────────────────────────────────────────

known("E-1", "deleted, taken back, and asked for again where the taking back wasn't heard: it is erased", async ({ w, laptop, desk, everywhere }) => {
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

known("E-9", "deleted on two computers apart, and taken back before the second delete is heard: that one stands and it is told, and a second undo brings the memory back", async ({ w, laptop, desk, online, everywhere }) => {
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
