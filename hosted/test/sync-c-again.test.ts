/**
 * THE ONLINE MEMORY'S ROWS SENT AGAIN (sync, 2027-01-01), for a computer that
 * joins after the log's words have gone: `sendAgain` over the real store, and
 * through the real sync door for a computer that comes late.
 *
 * Hermetic: a temp data root per test, removed after. Invented text only.
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { Store } from "../../src/core/store/index.js";
import { queueingRows } from "../../src/core/sync/merge/queue.js";
import { sendAgain, settle } from "../src/sync-copy.js";
import { FILL_KEY, StoreLog } from "../src/sync-log.js";
import { tempRoot } from "./helpers.js";

const DAY = 24 * 3_600_000;
let tmp: { root: string; remove: () => void };
let store: Store;
let now: number;
beforeEach(() => {
  tmp = tempRoot("sync-c-again");
  now = Date.UTC(2027, 0, 10, 12);
  store = Store.open({ dir: join(tmp.root, "online", "store"), now: () => now, timeZone: "UTC" });
});
afterEach(() => {
  store.close();
  tmp.remove();
});

const put = (body: string): string => store.put({ type: "memory", kind: "fact", body, salience: { novelty: null, relevance: 0.5, emotional: 0, predictive: 0 } });

/** An account with a log, whose every word has gone for its age. */
async function emptied(memories: number): Promise<StoreLog> {
  store.syncStep(() => {
    for (let i = 0; i < memories; i += 1) put(`Invented note ${String(i)}: the ferry and the harbour.`);
  });
  const log = new StoreLog(store);
  log.register({ computer: "cmp_laptop", name: null, level: 1 });
  await settle(store);
  now += 40 * DAY;
  await settle(store);
  assert.equal(log.owesRows(0), true);
  return log;
}

describe("sent in steps", () => {
  test("others are let in all the while", async () => {
    await emptied(3000);
    let during = 0;
    let going = true;
    const others = (): void => {
      if (store.syncRead((t) => t.get(FILL_KEY)) !== undefined) during += 1;
      if (going) setImmediate(others);
    };
    setImmediate(others);
    await sendAgain(store);
    going = false;
    // One block of it all: none, or the one before it began.
    assert.ok(during >= 10, `let in ${String(during)} times`);
    assert.equal(store.syncRead((t) => t.get(FILL_KEY)), undefined);
  });

  test("cut between two steps, the next time goes on: every memory once, in the same order", async () => {
    const log = await emptied(1000);
    store.syncStep((t) => log.rowsFromHere(t));
    const cut = queueingRows(store, { again: true });
    const waiting = (): string[] => store.syncRead((t) => t.db.all<{ id: string }>("SELECT action_id AS id FROM sync_queue WHERE state = 'queued' ORDER BY n").map((r) => r.id))!;
    while (waiting().length === 0) assert.notEqual(cut.next().done, true);
    const first = waiting();
    assert.ok(first.length < 1000, "cut short");

    const from = log.readPage((await log.identity()).log, 0, 1);
    assert.ok(from.ok);
    await settle(store);
    const sent = store.syncRead((t) => t.db.all<{ id: string }>("SELECT action_id AS id FROM sync_log WHERE seq > ? AND kind = 'save' ORDER BY seq", from.head).map((r) => r.id))!;
    assert.equal(sent.length, 1000);
    assert.equal(new Set(sent).size, 1000);
    assert.deepEqual(sent.slice(0, first.length), first);
    assert.equal(waiting().length, 0);
  });
});
