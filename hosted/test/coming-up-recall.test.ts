/**
 * `recall "coming up"` AND `"still open"` LOOK WEEKS AHEAD ON HOSTED (2026-12-22, an experiment; `CounterpartOptions.
 * comingUpAhead`, `src/core/counterpart-coming-up.ts`). Through the real /mcp socket, invented words:
 *   - a plan weeks out is listed, one past 60 days counted with its date, never "nothing" when there is something;
 *   - gone when called off, moved, finished, deleted or its place is closed; unconfirmed said;
 *   - at most the nearest 20 listed and 100 read; today's and the overdue always whole; reads only;
 *   - a store without the option: the handles as they were.
 */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

import { Counterpart } from "../../src/core/counterpart.js";
import { datedAheadSql } from "../../src/core/store/reads-memories.js";
import { addDays } from "../../src/core/time.js";
import { tenantDir } from "../src/tenants.js";
import { DAY, TODAY, VISIT, doorLists, later, eachTest, rig, tmp } from "./coming-up-rig.js";
import type { Rig } from "./coming-up-rig.js";

eachTest();

const ask = async (r: Rig, handle: string): Promise<Record<string, unknown>> => (await r.call("recall", { handle, session: r.session })).out;
const SALIENCE = { relevance: 0.6, emotional: 0.3, predictive: 0.6 };

test("a plan 23 days off is listed by both; asking tells, fires and strengthens nothing", async () => {
  const r = await rig();
  const id = await r.save(VISIT, { eventDate: addDays(TODAY, 23), remind: "plain" });
  const state = () =>
    r.tenants.withTenant(r.id, {}, async (_t, s) => {
      const { store, prospective } = s.counterpart;
      return JSON.stringify([store.physicsOf(id), store.prospectiveFor(id), store.eventLog({ ref: id, limit: 100 }).map((e) => e.name), prospective.arrivals({ at: store.today() }).arrivals, prospective.horizon({ at: store.today() }).items]);
    });
  const was = await state();
  for (const read of [later, doorLists]) assert.deepEqual((await read(r)).map((x) => [x.title, x.due]), [[VISIT, "2026-03-25"]]);
  assert.equal(await state(), was);
});

test("past 60 days: counted with its date, listed by still open; nothing at all says nothing", async () => {
  const r = await rig();
  assert.equal((await ask(r, "coming up"))["note"], "Nothing dated is coming up here.");
  await r.save("Their friend Omar's wedding.", { eventDate: "2026-09-12" });
  const door = await ask(r, "coming up");
  assert.deepEqual(door["further"], { count: 1, nearest: "2026-09-12" });
  assert.match(String(door["note"]), /^Nothing dated in the next 60 days\. further: 1 after the next 60 days, the nearest 2026-09-12; recall "still open" lists it/);
  assert.deepEqual((await doorLists(r)).map((x) => x.due), ["2026-09-12"]);
});

describe("gone from both", () => {
  const changes: [string, (r: Rig, id: string) => Promise<unknown>, string[]][] = [
    ["called off", (r, id) => r.save("Their sister Odile's visit is off.", { updates: id, eventDate: "none" }), []],
    ["finished", (r, id) => r.save("Their sister Odile came early, and it went well.", { updates: id, status: "done" }), []],
    ["moved: only the new date", (r, id) => r.save("Their sister Odile visits later.", { updates: id, eventDate: "2026-04-01" }), ["2026-04-01"]],
    ["deleted", async (r, id) => (await r.call("recall", { ids: [id], session: r.session }), assert.equal((await r.call("delete_memory", { id, session: r.session })).out["ok"], true)), []],
  ];
  for (const [name, change, left] of changes) {
    test(name, async () => {
      const r = await rig();
      const id = await r.save(VISIT, { eventDate: addDays(TODAY, 23), status: "planned" });
      assert.equal((await later(r)).length, 1);
      await change(r, id);
      assert.deepEqual((await later(r)).map((x) => x.due), left);
      assert.deepEqual((await doorLists(r)).map((x) => x.due), left);
    });
  }

  test("said in another place that is closed: neither listed nor counted", async () => {
    const r = await rig();
    const shed = join(tmp.root, "shed");
    await r.tenants.withTenant(r.id, {}, async (_t, s) => {
      for (const n of [11, 90]) s.counterpart.store.put({ type: "memory", kind: "fact", about: "owner", body: `The shed roof goes on, part ${String(n)}.`, eventDate: addDays(TODAY, n), origin: { scope: shed }, learnedOn: TODAY });
    });
    const file = join(tenantDir(join(tmp.root, "tenants"), r.id), "scopes.json");
    for (const [mode, n] of [["on", 2], ["off", 0], ["pause", 0]] as const) {
      writeFileSync(file, mode === "pause" ? "{ not json" : JSON.stringify({ version: 1, scopes: { [shed]: { mode, since: TODAY } } }));
      const door = await ask(r, "coming up");
      assert.equal((await doorLists(r)).length, n, mode);
      assert.equal(Number(door["total"]) + ((door["further"] as { count: number } | undefined)?.count ?? 0), n, mode);
    }
  });
});

test("inferred: unconfirmed ahead, on its day and after, in both", async () => {
  const r = await rig();
  await r.save(VISIT, { eventDate: addDays(TODAY, 2), saidBy: "inferred" });
  for (const days of [0, 2, 1]) {
    r.clock.at += days * DAY;
    const door = await ask(r, "coming up");
    assert.deepEqual(["today", "overdue", "passed", "later"].flatMap((k) => door[k] as { unconfirmed?: true }[]).map((c) => c.unconfirmed), [true]);
    assert.match(String(door["note"]), /unconfirmed: the owner hasn't confirmed it\./);
    assert.deepEqual(((await ask(r, "still open"))["comingUp"] as { unconfirmed?: true }[]).map((c) => c.unconfirmed), [true]);
  }
});

test("hundreds of plans: 100 ahead read, 20 listed, at least said; the overdue whole; off the date index", async () => {
  const r = await rig();
  r.clock.at += DAY;
  const { read, plan } = await r.tenants.withTenant(r.id, {}, async (_t, s) => {
    const { store } = s.counterpart;
    const put = (body: string, eventDate: string): unknown => store.put({ type: "memory", kind: "fact", about: "owner", body, eventDate, learnedOn: TODAY, status: "planned", salience: SALIENCE });
    for (let i = 0; i < 30; i += 1) put(`Shed job ${String(i)} is due.`, TODAY);
    for (let i = 0; i < 400; i += 1) put(`Garden visit ${String(i)} with friends.`, addDays(TODAY, 2 + i));
    const real = store.read.bind(store);
    const ids = new Set<string>();
    store.read = (id) => (ids.add(id), real(id));
    s.counterpart.comingUp({ exportsFrom: () => true });
    store.read = real;
    const { ops } = store as unknown as { ops: { all: (sql: string, ...a: unknown[]) => { detail: string }[] } };
    return { read: ids.size, plan: ops.all(`EXPLAIN QUERY PLAN ${datedAheadSql("after")}`, TODAY, "[]", 101).map((x) => x.detail).join("\n") };
  });
  assert.ok(read <= 30 + 100, String(read));
  assert.match(plan, /SEARCH memories USING INDEX memories_event_date/);
  const door = await ask(r, "coming up");
  assert.equal((door["overdue"] as unknown[]).length, 30);
  assert.equal((door["later"] as unknown[]).length, 20);
  assert.match(String(door["note"]), / Of what is ahead, the nearest 20 of \d+ in the next 60 days\. further: at least \d+ after the next 60 days, the nearest 2026-/);
  const open = await ask(r, "still open");
  assert.equal((open["comingUp"] as unknown[]).length, 50);
  assert.match(String(open["note"]), / Of what is ahead, the nearest 20 of at least 100\./);
});

test("without the option (a local store): three days ahead, as before", () => {
  const cp = Counterpart.open({ dir: join(tmp.root, "local"), budgetBytes: 9_000, timeZone: "UTC", now: () => Date.UTC(2026, 2, 2, 12) });
  try {
    for (const n of [2, 23, 90]) cp.store.put({ type: "memory", kind: "fact", about: "owner", body: `Visit number ${String(n)} to the allotment.`, eventDate: addDays(TODAY, n), learnedOn: TODAY, salience: SALIENCE });
    assert.deepEqual(cp.comingUp().later.map((c) => c.due), ["2026-03-04"]);
    assert.equal("ahead" in cp.comingUp(), false);
    assert.equal(cp.stillOpen().comingUp.length, 1);
  } finally {
    cp.close();
  }
});
