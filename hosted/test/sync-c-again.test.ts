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

import { syncRound } from "../../src/adapters/sync/round.js";
import { holdForRemoval } from "../../src/core/removal-hold.js";
import { Store } from "../../src/core/store/index.js";
import type { AccountLog } from "../../src/core/sync/log.js";
import { queueingRows } from "../../src/core/sync/merge/queue.js";
import { STATE } from "../../src/core/sync/tables.js";
import { computer as machine } from "../../test/sync-d-fixture.js";
import type { Computer as Machine } from "../../test/sync-d-fixture.js";
import { sendAgain, settle } from "../src/sync-copy.js";
import { FILL_KEY, StoreLog } from "../src/sync-log.js";
import { tempRoot } from "./helpers.js";
import { rig } from "./oauth-rig.js";
import type { Browser } from "./oauth-rig.js";
import { call, computer } from "./sync-b-kit.js";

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
  test("others are let in all the while", { timeout: 60_000 }, async () => {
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

describe("two ids, one memory", () => {
  /** One of a person's computers: its store, and its rounds with the account over the real door. */
  interface Mine {
    readonly m: Machine;
    round(): Promise<void>;
  }
  async function world(run: (w: { online<T>(fn: (s: Store) => T | Promise<T>): Promise<T>; join(name: string): Promise<Mine>; wordsGo(): Promise<void>; log(): Promise<string> }) => Promise<void>): Promise<void> {
    const r = await rig(tmp.root, { sync: true });
    const machines: Machine[] = [];
    let browser: Browser | undefined;
    const online = <T>(fn: (s: Store) => T | Promise<T>): Promise<T> => r.app.tenants.withTenant(r.app.accounts.liveStoreIds()[0]!, {}, async (_t, server) => fn(server.counterpart.store));
    try {
      await run({
        online,
        join: async (name) => {
          const c = await computer(r, `cmp_${name}`, browser === undefined ? { email: "ann@example.com" } : { browser });
          browser ??= c.signedIn.browser;
          const ask = async (route: Parameters<typeof c.ask>[0], fields: Record<string, unknown>): Promise<never> => {
            const a = await c.ask(route, fields);
            assert.equal(a.status, 200, `${route}: ${a.text}`);
            return a.body as never;
          };
          const line = {
            identity: async () => (await call(r.origin, c.token, "identity")).body as never,
            append: (log, batch) => ask("append", { log, batch }),
            read: (log, after, limit, how) => ask("read", { log, after, ...(limit === undefined ? {} : { limit }), ...how }),
            blank: (log, memories, entries) => ask("blank", { log, memories, ...(entries === undefined ? {} : { entries }) }),
            reset: () => Promise.reject(new Error("not here")),
            claimNight: (log, n) => ask("claimNight", { log, ...n }),
            endNight: (log, n) => ask("endNight", { log, ...n }),
          } satisfies AccountLog;
          const m = await machine(join(tmp.root, "machines"), name, line, Date.now());
          machines.push(m);
          return { m, round: async () => assert.equal((await syncRound(m.store, () => line)).stopped, null) };
        },
        wordsGo: () =>
          online(async (s) => {
            await settle(s);
            await new StoreLog(s).emptyOld(async () => {}, { all: true });
          }),
        log: () => online((s) => s.syncRead((t) => t.db.all<{ action: string }>("SELECT action FROM sync_log ORDER BY seq"))!.map((e) => e.action).join("\n")),
      });
    } finally {
      for (const m of machines) m.server.counterpart.close();
      await r.close();
    }
  }
  const all = async (...cs: Mine[]): Promise<void> => {
    for (let i = 0; i < 3; i += 1) for (const c of cs) await c.round();
  };
  const said = (c: Mine, type: "memory" | "schema" = "memory"): string[] => c.m.store.list({ type, archived: false }).map((id) => c.m.store.row(id)!.body);
  const BELL = "The ferry bell was cast in the old foundry.";

  test("one replaced by another that the librarian then put away: a late computer hears one answer, and its being taken back", () =>
    world(async (w) => {
      const desk = await w.join("desk");
      const ids: string[] = [];
      for (const text of [BELL, "Wednesday is when the baker bakes rye bread.", "The lantern over the gate takes two batteries."]) ids.push(String((await desk.m.remember({ text }))["id"]));
      const [x, y, z] = ids as [string, string, string];
      await all(desk);
      desk.m.did(() => desk.m.store.supersedeInto(x, y, "supersede"));
      await all(desk);
      await w.online((s) => void s.supersedeInto(y, z, "dream-merge"));
      await w.wordsGo();
      const late = await w.join("late");
      await all(late);
      const clashes = (c: Mine): string[] => c.m.store.syncRead((t) => t.clashes())!.map((k) => k.what);
      assert.deepEqual([clashes(late), late.m.store.row(x)!.superseded_by, late.m.store.row(y)!.archived], [[], y, 1]);
      desk.m.did(() => void desk.m.store.restoreSuperseded(x, "supersede"));
      await all(desk, late);
      for (const s of [desk.m.store, late.m.store]) assert.equal(s.row(x)!.archived, 0);
      assert.equal(await w.online((s) => s.row(x)!.archived), 0);
    }));

  test("a computer that joins after the words went gets what is done under either, a delete too", () =>
    world(async (w) => {
      const [desk, attic] = [await w.join("desk"), await w.join("attic")];
      const ids: string[] = [];
      for (const c of [desk, attic]) ids.push(String((await c.m.remember({ text: BELL }))["id"]));
      await all(desk, attic);
      assert.deepEqual([desk, attic].map((c) => said(c).filter((b) => b === BELL).length), [1, 1], "one memory on each");
      assert.equal(new Set([desk, attic].map((c) => c.m.store.list({ type: "memory", archived: false }).find((id) => ids.includes(id)))).size, 2, "under an id of its own on each");
      await w.wordsGo();
      assert.equal((await w.log()).includes("old foundry"), false);

      // Under both names, before the late one joins and after.
      const own = (c: Mine): string => c.m.store.list({ type: "memory", archived: false }).find((id) => ids.includes(id))!;
      const reword = (c: Mine, body: string): void => c.m.did(() => void c.m.store.revise(own(c), { body, reason: "said better" }));
      reword(attic, "The ferry bell was cast in spring.");
      await attic.round();
      const late = await w.join("late");
      await all(late);
      assert.deepEqual(said(late).filter((b) => b.includes("bell")), ["The ferry bell was cast in spring."]);
      desk.m.now = attic.m.now + 60_000;
      await desk.round();
      reword(desk, "The ferry bell was cast in autumn.");
      await all(desk, late);
      assert.deepEqual(said(late).filter((b) => b.includes("bell")), ["The ferry bell was cast in autumn."]);
      attic.m.now = desk.m.now + 60_000;
      await all(attic);
      reword(attic, "The ferry bell was cast in winter.");
      await all(attic, late);
      assert.deepEqual(said(late).filter((b) => b.includes("bell")), ["The ferry bell was cast in winter."]);
      assert.equal(late.m.store.syncRead((t) => t.waiting())!.length, 0);

      assert.equal(holdForRemoval(attic.m.store, own(attic)).ok, true);
      await all(attic, late);
      assert.ok(ids.some((id) => late.m.store.holdState(id) !== null), "the delete found it");
    }));

  /** The online memory's own librarian. Nothing it does here is for the log. */
  const TWO = ["Kelp dries on the lower rail.", "The lower rail is where the kelp dries."] as const;
  const live = (c: Mine, ...ids: string[]): string[] => ids.filter((id) => c.m.store.row(id)?.archived === 0);

  test("what the online memory's librarian archived comes to a computer that joins late as it is there, and nothing waits for it", () =>
    world(async (w) => {
      const [desk, attic] = [await w.join("desk"), await w.join("attic")];
      const [x, y] = [String((await desk.m.remember({ text: TWO[0] }))["id"]), String((await desk.m.remember({ text: TWO[1] }))["id"])];
      const gone = String((await desk.m.remember({ text: "An old note somebody threw away: the blue tin." }))["id"]);
      await all(desk, attic);
      await w.online((s) => {
        s.supersedeInto(x, y, "dream-merge");
        // A delete from before deletes had a day's hold: its words go nowhere.
        s.archive(gone, "removed-by-owner");
      });
      assert.deepEqual(live(desk, x, y), [x, y], "each computer's librarian is its own");
      await w.wordsGo();
      const late = await w.join("late");
      // Done to the archived one where it is still live, before the late one reads and after.
      desk.m.did(() => desk.m.store.setAbout(x, "work", { by: "writer" }));
      await all(desk, late);
      assert.deepEqual([late.m.store.row(x)?.archived, late.m.store.row(x)?.archived_reason], [1, "dream-merge"]);
      assert.equal(late.m.store.row(x)?.about, "work");
      assert.deepEqual(live(late, x, y), [y]);
      assert.equal(late.m.store.search("kelp dries lower rail").some((h) => h.id === x), false);
      assert.equal(late.m.store.row(gone), undefined);
      assert.equal((await w.log()).includes("blue tin"), false);
      desk.m.now += 60_000;
      desk.m.did(() => void desk.m.store.revise(x, { body: "Kelp dries on the top rail.", reason: "said better" }));
      await all(desk, late);
      assert.equal(late.m.store.row(x)?.body, "Kelp dries on the top rail.");
      assert.deepEqual([late.m.store.syncRead((t) => t.waiting())!.length, late.m.store.syncRead((t) => t.aside())!.length], [0, 0]);
      // The night that joined them is taken back online.
      await w.online(async (s) => {
        s.withAction(() => void [s.restoreSuperseded(x, "dream-merge"), s.archive(y, "deleted-mention")], (_out, noted) => noted());
        await settle(s);
      });
      await all(late);
      assert.deepEqual(live(late, x), [x], "brought back there, it comes back here");
    }));

  test("one that had both already, archived the other way round, keeps its own: one live copy of it on each", () =>
    world(async (w) => {
      const [desk, late] = [await w.join("desk"), await w.join("late")];
      const [x, y] = [String((await desk.m.remember({ text: TWO[0] }))["id"]), String((await desk.m.remember({ text: TWO[1] }))["id"])];
      const own = String((await late.m.remember({ text: "The spare oars are in the loft." }))["id"]);
      await all(desk, late);
      late.m.store.supersedeInto(y, x, "merged");
      await w.online((s) => s.supersedeInto(x, y, "merged"));
      await w.wordsGo();
      // It starts over, as one that was away for longer than the words stay.
      late.m.store.syncStep((t) => t.set(STATE.CURSOR, "0"));
      await all(late, desk, late);
      assert.deepEqual(live(late, x, y, own), [x, own]);
      assert.deepEqual(await w.online((s) => [x, y, own].filter((id) => s.row(id)?.archived === 0)), [y, own]);
      assert.deepEqual(live(desk, x, y, own), [x, y, own]);
      // And a computer with a memory of its own that says the archived one's words: that one stays live.
      const third = await w.join("third");
      const mine = String((await third.m.remember({ text: TWO[0] }))["id"]);
      await all(third, desk, late);
      assert.ok(live(third, y).length === 1 && third.m.store.list({ type: "memory", archived: false }).some((id) => third.m.store.row(id)!.body === TWO[0]), mine);
      for (const c of [desk, late, third]) assert.equal(c.m.store.syncRead((t) => t.waiting())!.length, 0);
    }));

  test("and a card that became one by its name", () =>
    world(async (w) => {
      const [desk, attic] = [await w.join("desk"), await w.join("attic")];
      const cards = [desk, attic].map((c) => c.m.did(() => c.m.store.put({ type: "schema", kind: "entity", title: "Bram", body: `Bram, as ${c.m.name} knew him.`, meta: { role: "entity", name: "Bram", aliases: [] }, subjectKind: "person" } as never)));
      await all(desk, attic);
      await w.wordsGo();
      const late = await w.join("late");
      await all(late);
      for (const [i, c] of [desk, attic].entries()) {
        const body = `Bram mends nets, ${c.m.name} says.`;
        const saw = c.m.store.row(cards[i]!)!.content_hash;
        c.m.now = Math.max(desk.m.now, attic.m.now) + 60_000;
        c.m.did(() => c.m.store.revise(cards[i]!, { body, reason: "card" }), () => [{ kind: "card.revise", payload: { id: cards[i]!, saw, body, model: null, reason: "card" } }]);
        await all(c, late);
        assert.deepEqual(said(late, "schema").filter((b) => b.startsWith("Bram")), [body]);
      }
    }));
});
