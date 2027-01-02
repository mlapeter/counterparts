/**
 * THE ORDINARY START: a computer with months on it, and an online memory that is
 * empty or has been talked to. Brought by the command's file and the account
 * page, gone on with, brought again, undone; and then sync is turned on.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { Book, DAY, HOUR, World, alike, feel, filesSaying, level, pictured, recalled, settled, standing, takeBack } from "./sync-end-to-end-kit.js";
import type { Machine, Online, Person } from "./sync-end-to-end-kit.js";

interface Start {
  readonly w: World;
  readonly ann: Person;
  readonly laptop: Machine;
  readonly online: Online;
  readonly book: Book;
}
/** A computer full of corrections, settles, deletes and what was taken back. */
async function lived(label: string, then: (s: Start) => Promise<void>): Promise<void> {
  const w = await World.open(label);
  try {
    const ann = w.person("ann@example.com");
    const laptop = await ann.computer("laptop");
    const book = new Book(w);
    const a = await book.save(laptop, "The *avocet* kettle is in the attic.", { people: ["Odile"], tags: ["kitchen"] });
    await feel(laptop, a, "glad", "the whistle of it");
    await book.correct(laptop, a, "The *avocet* kettle is in the hall.");
    const b = await book.save(laptop, "The *bittern* class is at nine.");
    const wrong = await book.correct(laptop, b, "The *bittern* class is at ten.");
    await w.pass(DAY);
    await laptop.worker();
    await takeBack(laptop, wrong, b);
    book.standsAgain(b);
    await book.save(laptop, "The *curlew* _ladder_ is lent to Odile.", { people: ["Odile"] });
    await book.forget(laptop, await book.save(laptop, "The *dunlin* code is on the _fridge_ door."));
    await w.pass(2 * DAY);
    await laptop.worker();
    await book.forget(laptop, await book.save(laptop, "The *egret* letter was never _posted_."));
    await then({ w, ann, laptop, online: ann.online, book });
    await w.nothingOfErased();
  } finally {
    await w.close();
  }
}
const ok = (r: { readonly status: number; readonly body: Record<string, unknown> }): void => assert.equal(r.status, 200, JSON.stringify(r.body));

test("into an empty online memory: it answers as the computer does, a delete on its 24 hours ends there too, and then sync goes on, with a second computer", { timeout: 60_000 }, () =>
  lived("empty", async ({ w, ann, laptop, online, book }) => {
    ok(await ann.moveIn(laptop));
    await book.check([laptop, online]);
    await alike(laptop, online);
    await w.pass(30 * HOUR);
    await laptop.worker();
    await book.check([laptop, online]);

    await book.correct(online, book.id("curlew"), "The *curlew* _ladder_ is back from Odile.");
    await book.save(laptop, "The *fulmar* gate squeaks.");
    await laptop.syncOn();
    const desk = await ann.computer("desk");
    await book.save(desk, "The *godwit* stool has three legs.");
    await desk.syncOn();
    await level(laptop, desk);
    await book.forget(desk, book.id("avocet"));
    await book.correct(laptop, book.id("bittern"), "The *bittern* class is at noon.");
    await level(laptop, desk);
    await book.check([laptop, desk, online]);
    await alike(laptop, desk, online);
    for (const p of [laptop, desk, online]) await settled(p);
    await w.pass(30 * HOUR);
    await level(laptop, desk);
    await book.check([laptop, desk, online]);
  }));

test("into one that has been talked to: asked first, then together; brought again after more corrections and deletes, and it still answers as the computer does", { timeout: 60_000 }, () =>
  lived("again", async ({ w, ann, laptop, online, book }) => {
    await book.save(online, "The *hoopoe* lamp flickers when it rains.");
    const first = await ann.moveIn(laptop);
    assert.equal(first.body["why"], "choose-together", JSON.stringify(first));
    assert.equal(filesSaying(ann.tenant, "avocet").length, 0);
    ok(await ann.moveIn(laptop, true));
    // (The laptop hasn't the lamp; and what is on its 24 hours there isn't brought.)
    const both = (): Promise<void> => book.check([laptop, online], { unheard: ["hoopoe"] });
    await book.check([laptop, online], { unheard: ["hoopoe", "egret"] });
    assert.equal((await standing(online, book.id("egret"))).is, "never here");
    await w.pass(30 * HOUR);
    await laptop.worker();
    await book.correct(laptop, book.id("avocet"), "The *avocet* kettle was given away.");
    await book.correct(laptop, book.id("bittern"), "The *bittern* class is at noon.");
    await book.forget(laptop, book.id("curlew"));
    ok(await ann.moveIn(laptop, true));
    await both();
    assert.match(await recalled(online, "what about hoopoe?"), /flickers when it rains/);
    await w.pass(30 * HOUR);
    await laptop.worker();
    await both();
  }));

test("undone: the online memory is as it was, what was said online since stays, and the computer's is untouched; brought again, it is all there", { timeout: 60_000 }, () =>
  lived("undone", async ({ w, ann, laptop, online, book }) => {
    await book.save(online, "The *hoopoe* lamp flickers when it rains.");
    const was = await pictured(online);
    const mine = await pictured(laptop);
    ok(await ann.moveIn(laptop, true));
    await book.check([laptop, online], { unheard: ["hoopoe", "egret"] });
    const back = await ann.undoMoveIn();
    assert.equal(back.status, 200, back.text);
    assert.deepEqual(await pictured(online), was);
    assert.deepEqual(await pictured(laptop), mine);

    ok(await ann.moveIn(laptop, true));
    await w.pass(HOUR);
    const since = await book.save(online, "The *ibis* print hangs by the door.");
    assert.equal((await ann.undoMoveIn()).status, 200);
    assert.equal((await standing(online, since)).is, "live");
    assert.equal((await standing(online, book.id("avocet"))).is, "never here");
    assert.match(await recalled(online, "what about hoopoe?"), /flickers when it rains/);

    await book.undo(laptop, book.id("egret"));
    ok(await ann.moveIn(laptop, true));
    await laptop.syncOn();
    await level(laptop);
    await book.check([laptop, online]);
    await alike(laptop, online);
  }));
