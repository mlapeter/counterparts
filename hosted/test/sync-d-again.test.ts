/**
 * WHAT WAS TAKEN BACK HERE DOESN'T COME BACK with the online memory's rows
 * (sync, 2027-01-02). The log's words have gone, another computer joins, so the
 * online memory sends its rows again, under new ids. This computer took
 * something back before its next round, and reads rows from before that.
 * Over the real sync door, each with a third computer that comes late.
 *
 * Hermetic: a temp data root per test, removed after. Invented text only.
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { syncRound, turnOn } from "../../src/adapters/sync/round.js";
import { supersede, undo } from "../../src/core/reconsolidation.js";
import { holdForRemoval, releaseHold } from "../../src/core/removal-hold.js";
import { keepCore, retireCore } from "../../src/core/sleep/index.js";
import type { Store } from "../../src/core/store/index.js";
import type { AccountLog } from "../../src/core/sync/log.js";
import { computer as machine } from "../../test/sync-d-fixture.js";
import type { Computer as Machine } from "../../test/sync-d-fixture.js";
import { settle } from "../src/sync-copy.js";
import { StoreLog } from "../src/sync-log.js";
import { tempRoot } from "./helpers.js";
import { rig } from "./oauth-rig.js";
import type { Browser } from "./oauth-rig.js";
import { call, computer } from "./sync-b-kit.js";

let tmp: { root: string; remove: () => void };
beforeEach(() => void (tmp = tempRoot("sync-d-again")));
afterEach(() => tmp.remove());

interface Mine {
  readonly m: Machine;
  readonly store: Store;
  round(): Promise<void>;
  /** As `counterparts sync --off` and `--on` do. */
  off(): void;
  on(): void;
  say(args: Record<string, unknown>): Promise<string>;
}
interface World {
  readonly desk: Mine;
  readonly late: Mine;
  online<T>(fn: (s: Store) => T | Promise<T>): Promise<T>;
  /** Everybody reads and sends until all is told. */
  all(): Promise<void>;
  /** The same on the desk, online and on the one that came late. */
  everywhere<T>(read: (s: Store) => T): Promise<[desk: T, online: T, late: T]>;
}

/**
 * `first` is done on the desk and told. The log's words go, a computer joins
 * and the rows are sent again. `back` is done on the desk, which hasn't read them; null: all was done before.
 * `already`: what was saved online before the desk said anything.
 */
async function again(first: (d: Mine) => void | Promise<void>, back: ((d: Mine) => void | Promise<void>) | null, check: (w: World) => Promise<void>, already: (s: Store) => void = () => undefined): Promise<void> {
  const r = await rig(tmp.root, { sync: true });
  const mine: Mine[] = [];
  let browser: Browser | undefined;
  const online = <T>(fn: (s: Store) => T | Promise<T>): Promise<T> => r.app.tenants.withTenant(r.app.accounts.liveStoreIds()[0]!, {}, async (_t, server) => fn(server.counterpart.store));
  const joins = async (name: string): Promise<Mine> => {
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
    const one: Mine = {
      m,
      store: m.store,
      round: async () => assert.equal((await syncRound(m.store, () => line)).stopped, null),
      off: () => void m.store.syncStep((t) => t.turnOff()),
      on: () => turnOn(m.store, c.log),
      say: async (args) => String((await m.remember(args))["id"]),
    };
    mine.push(one);
    return one;
  };
  const all = async (): Promise<void> => {
    for (let i = 0; i < 3; i += 1) for (const c of mine) await c.round();
  };
  try {
    const desk = await joins("desk");
    await online((s) => s.withAction(() => already(s)));
    await first(desk);
    await all();
    await online(async (s) => {
      await settle(s);
      await new StoreLog(s).emptyOld(async () => {}, { all: true });
    });
    const late = await joins("late");
    await late.round();
    const rows = await online((s) => s.syncRead((t) => t.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM sync_log WHERE action_id LIKE 'mrg_%' AND blanked_at IS NULL"))!.n);
    assert.ok(rows > 0, "the rows were sent again");
    desk.m.now = Date.now() + 60_000;
    const told = (): number => desk.store.syncRead((t) => t.unsent(1_000))!.length;
    assert.equal(told(), 0);
    if (back !== null) {
      await back(desk);
      assert.ok(told() > 0, "what was taken back is told");
    }
    await all();
    await check({ desk, late, online, all, everywhere: async (read) => [read(desk.store), await online((s) => read(s)), read(late.store)] });
  } finally {
    for (const c of mine) c.m.server.counterpart.close();
    await r.close();
  }
}

const NINE = "The ferry to the island leaves at nine.";
const TEN = "The ferry to the island leaves at ten.";
const inRecall = (...ids: string[]) => (s: Store): boolean[] => ids.map((id) => s.row(id)?.archived === 0);
const thrice = <T>(x: T): [T, T, T] => [x, x, x];

describe("rows sent again, from before something was taken back here", () => {
  test("a correction taken back: both are in recall everywhere", async () => {
    let [a, b] = ["", ""];
    await again(
      async (d) => {
        [a, b] = [await d.say({ text: NINE }), await d.say({ text: TEN })];
        d.m.did(() => assert.equal(supersede(d.store, { holds: b, over: a, how: "corrected", source: "settle", actor: "owner" }).ok, true));
        assert.deepEqual(inRecall(a, b)(d.store), [false, true]);
      },
      (d) => {
        d.m.did(() => assert.equal(undo(d.store, { pair: d.store.contradictionBetween(a, b)!.id, actor: "owner" }).ok, true));
      },
      async (w) => {
        assert.deepEqual(await w.everywhere(inRecall(a, b)), thrice([true, true]));
        assert.deepEqual(await w.everywhere((s) => s.row(a)?.fade), thrice(1));
        const state = await w.everywhere((s) => s.contradictionBetween(a, b)?.state);
        assert.ok(!state.includes("settled"), state.join());
      },
    );
  });

  test("one that only weakened the older memory: as strong again everywhere", async () => {
    let [a, b] = ["", ""];
    await again(
      async (d) => {
        [a, b] = [await d.say({ text: NINE }), await d.say({ text: TEN })];
        d.m.did(() => assert.equal(supersede(d.store, { holds: b, over: a, how: "changed", source: "settle", actor: "owner" }).ok, true));
        assert.ok(d.store.row(a)!.fade < 1);
      },
      (d) => void d.m.did(() => assert.equal(undo(d.store, { pair: d.store.contradictionBetween(a, b)!.id, actor: "owner" }).ok, true)),
      async (w) => assert.deepEqual(await w.everywhere((s) => s.row(a)?.fade), thrice(1)),
    );
  });

  for (const reason of ["supersede", "dream-merge"]) {
    test(`a replacement taken back (${reason})`, async () => {
      let [a, b] = ["", ""];
      await again(
        async (d) => {
          [a, b] = [await d.say({ text: NINE }), await d.say({ text: TEN })];
          d.m.did(() => d.store.supersedeInto(a, b, reason));
        },
        (d) => void d.m.did(() => assert.equal(d.store.restoreSuperseded(a, reason), true)),
        async (w) => assert.deepEqual(await w.everywhere(inRecall(a, b)), thrice([true, true])),
      );
    });
  }

  test("a tag taken off stays off, and one left on stays", async () => {
    let a = "";
    await again(
      async (d) => void (a = await d.say({ text: NINE, tags: ["harbour", "timetable"] })),
      (d) => void d.m.did(() => assert.equal(d.store.untagMemory(a, ["harbour"]), 1)),
      async (w) => assert.deepEqual(await w.everywhere((s) => s.tagsOf(a).map((t) => t.tag)), thrice(["timetable"])),
    );
  });

  test("two tags read as one, and not any more", async () => {
    await again(
      async (d) => {
        await d.say({ text: NINE, tags: ["harbour"] });
        await d.say({ text: TEN, tags: ["harbor"] });
        d.m.did(() => d.store.recordTagMerge("harbor", "harbour", "owner"));
      },
      (d) => void d.m.did(() => assert.equal(d.store.undoTagMerge("harbor"), true)),
      async (w) => assert.deepEqual(await w.everywhere((s) => s.tagMerges().length), thrice(0)),
    );
  });

  test("a question withdrawn", async () => {
    let [a, b] = ["", ""];
    await again(
      async (d) => {
        [a, b] = [await d.say({ text: NINE }), await d.say({ text: TEN })];
        d.m.did(() => d.store.flagContradiction({ id: "ctr_harbour", x: a, y: b, source: "session", day: d.store.livedDay() }));
      },
      (d) => void d.m.did(() => assert.equal(d.store.withdrawContradiction(d.store.contradictionBetween(a, b)!.id), true)),
      async (w) => assert.ok(!(await w.everywhere((s) => s.contradictionBetween(a, b)?.state)).includes("unsettled")),
    );
  });

  test("a question settled, and the answer taken back: a question again", async () => {
    let [a, b] = ["", ""];
    await again(
      async (d) => {
        [a, b] = [await d.say({ text: NINE }), await d.say({ text: TEN })];
        d.m.did(() => d.store.flagContradiction({ id: "ctr_harbour", x: a, y: b, source: "dream", day: d.store.livedDay() }));
        d.m.did(() => assert.equal(supersede(d.store, { holds: b, over: a, how: "corrected", source: "settle", actor: "owner", pair: d.store.contradiction("ctr_harbour")! }).ok, true));
      },
      (d) => void d.m.did(() => assert.equal(undo(d.store, { pair: "ctr_harbour", actor: "owner" }).ok, true)),
      async (w) => {
        assert.deepEqual(await w.everywhere(inRecall(a, b)), thrice([true, true]));
        assert.deepEqual(await w.everywhere((s) => s.contradictionBetween(a, b)?.state), thrice("unsettled"));
      },
    );
  });

  test("taken back and then settled the other way: that stands", async () => {
    let [a, b] = ["", ""];
    await again(
      async (d) => {
        [a, b] = [await d.say({ text: NINE }), await d.say({ text: TEN })];
        d.m.did(() => assert.equal(supersede(d.store, { holds: b, over: a, how: "corrected", source: "settle", actor: "owner" }).ok, true));
      },
      (d) => {
        d.m.did(() => assert.equal(undo(d.store, { pair: d.store.contradictionBetween(a, b)!.id, actor: "owner" }).ok, true));
        d.m.did(() => assert.equal(supersede(d.store, { holds: a, over: b, how: "corrected", source: "settle", actor: "owner" }).ok, true));
      },
      async (w) => assert.deepEqual(await w.everywhere(inRecall(a, b)), thrice([true, false])),
    );
  });

  test("put away for another reason as well: a correction taken back doesn't bring that back", async () => {
    let [a, b, c] = ["", "", ""];
    await again(
      async (d) => {
        [a, b, c] = [await d.say({ text: NINE }), await d.say({ text: TEN }), await d.say({ text: "The harbour cafe closes on Mondays." })];
        d.m.did(() => assert.equal(supersede(d.store, { holds: b, over: a, how: "corrected", source: "settle", actor: "owner" }).ok, true));
        d.m.did(() => d.store.archive(c, "corrected"));
      },
      (d) => void d.m.did(() => assert.equal(undo(d.store, { pair: d.store.contradictionBetween(a, b)!.id, actor: "owner" }).ok, true)),
      async (w) => assert.deepEqual(await w.everywhere(inRecall(a, b, c)), thrice([true, true, false])),
    );
  });

  test("a dream's feeling, its night undone", async () => {
    let a = "";
    const felt = (emotion: string) => ({ whose: "self", core: "happy", emotion, strength: 0.5, carriedBy: "the boat coming in" }) as const;
    await again(
      async (d) => {
        a = await d.say({ text: NINE });
        d.m.did(() => {
          d.store.openDream({ id: "drm_harbour", day: d.store.livedDay(), date: d.store.today(), shown: [a] });
        });
        d.m.did(() => void d.store.addFeelings(a, [felt("content")], { source: "dream" }));
        d.m.now += 1_000;
        d.m.did(() => void d.store.addFeelings(a, [felt("proud")], { source: "session" }));
        d.m.did(
          () => d.store.updateDream("drm_harbour", { state: "journaled", title: "Harbour", journal: "A boat.", finishedAt: d.m.now }),
          () => {
            const n = d.store.dream("drm_harbour")!;
            return [{ kind: "night", payload: { id: n.id, date: d.store.today(), startedAt: n.started_at, finishedAt: n.finished_at, title: n.title, journal: n.journal!, shown: [a], model: null, steps: 0 } }];
          },
        );
      },
      (d) =>
        void d.m.did(
          () => {
            d.store.retractFeelings(d.store.feelingsFor(a).filter((f) => f.source === "dream").map((f) => f.id));
            d.store.updateDream("drm_harbour", { state: "undone" });
          },
          () => [{ kind: "night.undone", payload: { id: "drm_harbour", date: d.store.today() } }],
        ),
      async (w) => assert.deepEqual(await w.everywhere((s) => s.feelingsFor(a).map((f) => f.emotion)), thrice(["proud"])),
    );
  });

  test("a date cleared, on a memory that was saved in both places and has an id in each", async () => {
    let [here, there] = ["", ""];
    const save = (s: Store): string => s.put({ type: "memory", kind: "fact", body: NINE, eventDate: "2027-03-04", salience: { novelty: null, relevance: 0.5, emotional: 0, predictive: 0 } });
    await again(
      (d) => void (here = d.m.did(() => save(d.store))),
      (d) => void d.m.did(() => d.store.revise(here, { eventDate: null, reason: "cancelled" })),
      async (w) => {
        assert.notEqual(here, there);
        assert.deepEqual(await w.everywhere((s) => (s.row(here) ?? s.row(there))?.event_date), thrice(null));
      },
      (s) => void (there = save(s)),
    );
  });

  test("a delete undone, the memory back with its words everywhere", async () => {
    let a = "";
    await again(
      async (d) => {
        a = await d.say({ text: NINE });
        await d.round();
        assert.equal(holdForRemoval(d.store, a).ok, true);
      },
      (d) => void releaseHold(d.store, a),
      async (w) => assert.deepEqual(await w.everywhere((s) => [s.holdState(a), s.row(a)?.body]), thrice([null, NINE])),
    );
  });

  test("a memory the owner kept in the core, and let go", async () => {
    let a = "";
    await again(
      async (d) => {
        a = await d.say({ text: NINE });
        d.store.updatePhysics(a, { promotedIdentity: true });
        d.m.did(() => assert.equal(keepCore(d.store, { id: a, why: "my ferry", actor: "owner" }).ok, true));
      },
      (d) => void d.m.did(() => assert.equal(retireCore(d.store, { id: a, reason: "no longer", actor: "owner" }).ok, true)),
      async (w) => assert.deepEqual(await w.everywhere((s) => s.row(a)?.promoted_identity), thrice(0)),
    );
  });
});

describe("a computer that comes after the words went, and all was taken back before", () => {
  for (const reason of ["supersede", "dream-merge"]) {
    test(`a replacement (${reason}): the old memory is in recall there too`, async () => {
      let [a, b] = ["", ""];
      await again(
        async (d) => {
          [a, b] = [await d.say({ text: NINE }), await d.say({ text: TEN })];
          d.m.did(() => d.store.supersedeInto(a, b, reason));
          await d.round();
          d.m.did(() => assert.equal(d.store.restoreSuperseded(a, reason), true));
        },
        null,
        async (w) => assert.deepEqual(await w.everywhere(inRecall(a, b)), thrice([true, true])),
      );
    });
  }

  test("a correction", async () => {
    let [a, b] = ["", ""];
    await again(
      async (d) => {
        [a, b] = [await d.say({ text: NINE }), await d.say({ text: TEN })];
        d.m.did(() => assert.equal(supersede(d.store, { holds: b, over: a, how: "corrected", source: "settle", actor: "owner" }).ok, true));
        await d.round();
        d.m.did(() => assert.equal(undo(d.store, { pair: d.store.contradictionBetween(a, b)!.id, actor: "owner" }).ok, true));
      },
      null,
      async (w) => assert.deepEqual(await w.everywhere(inRecall(a, b)), thrice([true, true])),
    );
  });

  test("a settle that stands: weakened once, not twice", async () => {
    let [a, b] = ["", ""];
    await again(
      async (d) => {
        [a, b] = [await d.say({ text: NINE }), await d.say({ text: TEN })];
        d.m.did(() => assert.equal(supersede(d.store, { holds: b, over: a, how: "changed", source: "settle", actor: "owner" }).ok, true));
      },
      null,
      async (w) => {
        const [desk, online, late] = await w.everywhere((s) => s.row(a)!.fade);
        assert.deepEqual([online, late], [desk, desk]);
      },
    );
  });
});

describe("sync off on one computer while another takes things back, then on again: its rows are read anew", () => {
  test("a correction, a tag, the core and two tags read as one all stay taken back", async () => {
    let [a, b, c] = ["", "", ""];
    await again(
      async (d) => {
        [a, b, c] = [await d.say({ text: NINE, tags: ["harbour", "timetable"] }), await d.say({ text: TEN }), await d.say({ text: "The harbour cafe closes on Mondays." })];
        d.store.updatePhysics(c, { promotedIdentity: true });
        d.m.did(() => assert.equal(keepCore(d.store, { id: c, why: "my cafe", actor: "owner" }).ok, true));
        d.m.did(() => assert.equal(supersede(d.store, { holds: b, over: a, how: "corrected", source: "settle", actor: "owner" }).ok, true));
        d.m.did(() => d.store.recordTagMerge("harbor", "harbour", "owner"));
      },
      null,
      async (w) => {
        const state = (s: Store): unknown => [inRecall(a, b)(s), s.contradictionBetween(a, b)?.state === "settled", s.tagsOf(a).map((t) => t.tag), s.row(c)?.promoted_identity, s.tagMerges().length];
        assert.deepEqual(await w.everywhere(state), thrice([[false, true], true, ["harbour", "timetable"], 1, 1]));
        w.late.off();
        const d = w.desk;
        d.m.now = Date.now() + 120_000;
        d.m.did(() => assert.equal(undo(d.store, { pair: d.store.contradictionBetween(a, b)!.id, actor: "owner" }).ok, true));
        d.m.did(() => d.store.untagMemory(a, ["harbour"]));
        d.m.did(() => assert.equal(retireCore(d.store, { id: c, reason: "no longer", actor: "owner" }).ok, true));
        d.m.did(() => d.store.undoTagMerge("harbor"));
        await d.round();
        // A change of its own meanwhile, which nothing recorded.
        w.late.m.now = d.m.now + 1_000;
        w.late.store.tagMemory(b, ["timetable"], "session");
        w.late.on();
        await w.late.round();
        await w.all();
        assert.deepEqual(await w.everywhere(state), thrice([[true, true], false, ["timetable"], 0, 0]));
        assert.deepEqual(await w.everywhere((s) => s.tagsOf(b).map((t) => t.tag)), thrice(["timetable"]));
      },
    );
  });
});

describe("taken back and done again before the words went", () => {
  for (const how of ["a replacement", "a correction"] as const) {
    test(`${how}: it stands on a computer that comes late`, async () => {
      let [a, b] = ["", ""];
      await again(
        async (d) => {
          [a, b] = [await d.say({ text: NINE }), await d.say({ text: TEN })];
          const does = (): void => void d.m.did(() => (how === "a replacement" ? void d.store.supersedeInto(a, b, "supersede") : void supersede(d.store, { holds: b, over: a, how: "corrected", source: "settle", actor: "owner" })));
          does();
          await d.round();
          d.m.now += 60_000;
          d.m.did(() => (how === "a replacement" ? d.store.restoreSuperseded(a, "supersede") : undo(d.store, { pair: d.store.contradictionBetween(a, b)!.id, actor: "owner" }).ok));
          await d.round();
          d.m.now += 60_000;
          does();
        },
        null,
        async (w) => assert.deepEqual(await w.everywhere(inRecall(a, b)), thrice([false, true])),
      );
    });
  }
});
