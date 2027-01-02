/**
 * A MONTH AND A HALF OF ONE PERSON, on a made-up clock: two computers with
 * memories of their own and a phone meet, and then she lives with them. Saves,
 * corrections, tags, feelings, people, dates, handoffs, chapters and her
 * counterpart's page; a folder that is off and one that is read only; nights on
 * different computers; deletes, undos and erases; a computer away for weeks;
 * sync off and on again; a third computer at the end.
 *
 * After each week, every place is asked about every memory there ever was, and
 * answers as the book says (`Book`); what is in recall is the same everywhere;
 * and no word of what stays or of what was erased is in any request, any other
 * store or the account, byte for byte.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { Book, DAY, HOUR, World, alike, dreamOf, feel, level, pageAlike, settled, time } from "./sync-end-to-end-kit.js";

const WOODS = ["cedar", "walnut", "beech", "maple", "teak", "larch"];
const TREES = ["hawthorn", "", "sycamore", "", "juniper", ""];

test("a month and a half", { timeout: 120_000 }, async () => {
  const w = await World.open("month");
  try {
    const ann = w.person("ann@example.com");
    const laptop = await ann.computer("laptop");
    const desk = await ann.computer("desk");
    /** One that is on and syncs, where somebody says one thing before the first delete, nobody anything after, and no night runs. */
    const den = await ann.computer("den");
    const phone = ann.online;
    const book = new Book(w);
    const everywhere = [laptop, desk, phone];

    // ── before sync: each its own life ──────────────────────────────────────
    const diary = laptop.folder("quenby-diary", "git@github.com:ann/quenby-diary.git");
    const ledger = laptop.folder("quenby-ledger", "git@github.com:ann/quenby-ledger.git");
    const potteryL = laptop.folder("pottery", "git@github.com:ann/pottery.git");
    const potteryD = desk.folder("clay", "https://github.com/ann/pottery.git");
    const staying: string[] = [];
    for (let d = 0; d < 6; d += 1) {
      await book.save(laptop, `The *brindle${String(d)}* jar sits on the _${WOODS[d]!}_ shelf of the pantry.`);
      await book.save(desk, `The *cobbler${String(d)}* invoice was paid on the ${String(d + 3)}th.`, d === 2 ? { eventDate: "2035-05-20", remind: "plain" } : {});
      if (d % 2 === 0) await book.save(phone, `The *dapple${String(d)}* gate by the _${TREES[d]!}_ needs a new hinge before winter.`);
      if (d === 1) {
        staying.push(await book.save(laptop, "*Quenbydiary*: I was sad about the sale of the orchard.", { title: "Quenbydiary one", tags: ["quenbytag"], people: ["Quenbyperson"], feelings: [{ whose: "owner", core: "sad", emotion: "sad", strength: 0.7, carried_by: "quenbyfeeling at the gate" }] }, diary));
        staying.push(await book.save(laptop, "*Quenbyledger*: the barn loan is nine thousand.", { title: "Quenbyledger one", tags: ["quenbymoney"] }, ledger));
        await laptop.tool("session_end", { handoff: "Quenbyhandoff: count the apple crates next." }, diary);
      }
      if (d === 3) await book.save(laptop, "Glaze *elmwood* goes on thin, two coats.", { tags: ["pottery"], people: ["Odile"] }, potteryL);
      await w.pass(DAY);
      await laptop.worker();
      await desk.worker();
    }
    await laptop.setFolder(diary, "off");
    await laptop.setFolder(ledger, "observer");
    book.stays(staying, laptop);

    // ── the first merge ─────────────────────────────────────────────────────
    await laptop.syncOn();
    await desk.syncOn();
    await den.syncOn();
    await level(laptop, desk, den);
    await book.check(everywhere);
    await alike(...everywhere);

    /** A day: some hours pass, and every computer that is on has its worker run. */
    const day = async (...on: (typeof laptop)[]): Promise<void> => {
      await w.pass(DAY - (time.now() % DAY) + 15 * HOUR);
      for (const m of [...on, den]) await m.worker();
    };
    const both = [laptop, desk];

    // ── week one: an ordinary one ───────────────────────────────────────────
    const fern = await book.save(laptop, "The *fernleaf* kettle whistles a minute early.", { tags: ["kitchen", "kettle"] });
    await day(...both);
    await feel(desk, fern, "amused", "how it always catches us out");
    await book.correct(desk, fern, "The *fernleaf* kettle whistles two minutes early since the new ring.");
    await book.save(desk, "Odile lent us her *gannet* pyrometer until June.", { people: ["Odile"], tags: ["pottery"] }, potteryD);
    await day(...both);
    await laptop.tool("session_end", { handoff: "Next: fire the hazelnut bowls at cone six." }, potteryL);
    await laptop.tool("chapter", { title: "A patient morning", text: "We fitted the flue and I liked how slow the work was.", summary: "We fitted the flue slowly and well." });
    await laptop.tool("self_page", { action: "write", body: "## Core\n\nI like slow work with good people.", reason: "first page" });
    await day(...both);
    assert.match(JSON.stringify(await desk.tool("recall", { handle: "handoffs here" }, potteryD)), /hazelnut bowls/);
    await book.save(phone, "The ferry to *Inishkea* leaves at ten past eight.", { tags: ["travel"] });
    const pair = [await book.save(laptop, "The ivory kiln must cool two hours before it is opened, says *Pelham*."), await book.save(desk, "Nobody opens the ivory kiln until two hours have passed: *Wystan* burned a hand.")];
    await day(...both);
    const merged = "The *ivorine* kiln cools two hours before anyone opens it.";
    assert.ok((await laptop.night(dreamOf(pair, merged.replaceAll("*", ""), "an ivory kiln"))).asked.includes("dream"));
    await day(...both);
    await book.found(laptop, merged, pair);
    await level(laptop, desk);
    await book.check(everywhere);
    await alike(...everywhere);
    await pageAlike(/slow work with good people/, ...everywhere);
    for (const p of everywhere) await settled(p, ["no-folder-for-project"]);

    // ── week two: deletes, and a shared folder turned off ───────────────────
    const regret = await book.save(desk, "Jasperine is thinking of leaving the *larkspur* _choir_.", { people: ["Jasperine"] });
    const secret = await book.save(laptop, "The *kestrelby* _alarm_ code is four two one seven.", { title: "Kestrelby alarm", tags: ["kestrelbytag"] });
    await day(...both);
    // The last thing anyone says on the computer in the den: its wake text is written now, and names what is deleted first.
    const fitting = await book.save(desk, "The *kingcup* fitting is at the _tailor_ on the 18th.", { eventDate: "2035-04-18", remind: "plain", unresolved: true, settlesWhen: "the coat is collected" });
    await desk.worker();
    await den.worker();
    await book.save(den, "The *tansy* lamp in the den has a new bulb.");
    await den.worker();
    assert.match((await den.look((s) => s.getMeta("self.briefing")))!, /kingcup/);
    await day(...both);
    await book.forget(phone, fitting);
    await book.forget(phone, regret);
    await day(...both);
    await book.forget(laptop, secret);
    await w.pass(3 * HOUR);
    await book.save(desk, "The *lanternfish* poster is at the framer's.");
    await laptop.worker();
    await desk.worker();
    await book.undo(desk, secret);
    await day(...both, ...both);
    await book.check(everywhere);
    await book.forget(desk, secret);
    await day(...both);
    await day(...both);
    await level(laptop, desk);
    const shared = await book.save(laptop, "The *mallow* beds want digging over in May.", {}, laptop.folder("garden"));
    await day(...both);
    await laptop.setFolder(laptop.folder("garden"), "off");
    await book.correctHere(laptop, shared, "The *mallow* beds are quenbyrotten and want lime.");
    await day(...both);
    assert.ok((await desk.night({ dream: async (call) => void (await call("dream", { phase: "journal", dream: (await call("dream", { phase: "begin" }))["dream"], title: "a poster", text: "I dreamed of a poster." })) })).asked.includes("dream"));
    await day(...both);
    await level(laptop, desk);
    await book.check(everywhere);
    for (const p of everywhere) await settled(p, ["no-folder-for-project"]);

    // ── weeks three and four: the desk is away, and the laptop's sync off a while ──
    desk.offline = true;
    for (let d = 0; d < 12; d += 1) {
      if (d % 3 === 0) await book.save(desk, `The *nettle${String(d)}* rope is in the boot of the car.`, {}, d === 3 ? potteryD : undefined);
      if (d % 3 === 1) await book.save(laptop, `The *osprey${String(d)}* nest is visible from the landing.`);
      if (d % 4 === 2) await book.save(phone, `The *pewter${String(d)}* spoons were a wedding present.`);
      if (d === 2) await book.forget(laptop, book.id("brindle1"));
      if (d === 3) await book.correct(laptop, book.id("brindle2"), "The *brindle2* jar moved to the cellar.");
      if (d === 4) await book.correct(desk, book.id("cobbler1"), "The *cobbler1* invoice was paid twice by mistake.");
      if (d === 5) await laptop.syncOff();
      if (d === 6) await book.correct(laptop, book.id("brindle3"), "The *brindle3* jar broke; its honey is in a tin now.");
      if (d === 7) await book.forget(laptop, book.id("brindle4"));
      if (d === 9) await laptop.syncOn();
      await day(laptop, desk);
    }
    await book.check([laptop, phone], { unheard: ["nettle", "cobbler1"] });
    desk.offline = false;
    if ((await desk.cli(["sync", "--now"])).code !== 0) await desk.syncOn();
    await level(laptop, desk);
    await day(...both);
    await level(laptop, desk);
    await book.check(everywhere);
    for (const p of everywhere) await settled(p, ["no-folder-for-project"]);

    // ── weeks five and six: a third computer, and the words in the log run out ──
    const third = await ann.computer("mini");
    await book.save(third, "The *quartzite* step by the door is loose.");
    await third.syncOn();
    const all = [laptop, desk, third];
    await level(...all);
    await book.check([...everywhere, third]);
    for (let d = 0; d < 7; d += 1) {
      if (d === 1) await book.save(third, "Odile's *rosehip* syrup keeps for a year.", { people: ["Odile"] });
      if (d === 3) await book.correct(third, book.id("fernleaf"), "The *fernleaf* kettle was given to Odile.");
      if (d === 4) await book.forget(third, book.id("dapple2"));
      await day(...all);
    }
    await level(...all);
    await book.check([...everywhere, third]);
    for (const p of [...everywhere, third]) await settled(p, ["no-folder-for-project"]);
    await level(...all, den);
    await w.nothingOfErased();
    await book.check([den]);
  } finally {
    await w.close();
  }
});
