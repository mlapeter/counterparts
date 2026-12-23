/**
 * "COMING UP" NAMES WHAT IS AHEAD (2026-12-22, an experiment; `src/core/counterpart-coming-up.ts`). Through the hosted
 * server's real /mcp socket, a temp root per test, invented words, the store's clock moved by hand:
 *   - a plan said once is named from the next chat on, as something to know; naming tells, fires and strengthens nothing;
 *   - the next three within 60 days, the rest counted, and what is past 60 days counted with its nearest date;
 *   - not named: called off, moved, finished, deleted, or said in a place that is paused or closed;
 *   - a repeat once by its next date, a range, a month, a day gone by, the person's own day;
 *   - a store without the option: the lane and the handle as they were.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { AHEAD_WORDS } from "../../src/core/counterpart-coming-up.js";
import { Counterpart, WAKE_CATCH_UP_MAX_MEMORIES } from "../../src/core/counterpart.js";
import { collapsedLane, readSentinel } from "../../src/core/self/briefing.js";
import { addDays } from "../../src/core/time.js";
import { createHostedServer } from "../src/server.js";
import { Tenants, tenantDir, workerPool } from "../src/tenants.js";
import { listen, rpc, storeId, tempRoot } from "./helpers.js";

const DAY = 86_400_000;
const TODAY = "2026-03-02";
let tmp: { root: string; remove: () => void };
const closers: (() => Promise<unknown>)[] = [];
beforeEach(() => {
  tmp = tempRoot("coming-up-ahead");
});
afterEach(async () => {
  for (const c of closers.splice(0).reverse()) await c().catch(() => undefined);
  tmp.remove();
});

type Answer = { text: string; out: Record<string, unknown> };
interface Rig {
  tenants: Tenants;
  id: string;
  clock: { at: number };
  session: string;
  call: (name: string, args?: Record<string, unknown>) => Promise<Answer>;
  /** No worker running or owed. */
  idle: () => Promise<void>;
  /** The first chat saves; returns the id. */
  save: (text: string, more?: Record<string, unknown>) => Promise<string>;
}

/** One new person's store behind the hosted door, its first chat open and its first briefing published by the real
 * worker. No refresh follows a save: what a later wake has beyond that, it read or rendered itself. */
async function rig(timeZone = "UTC", at = Date.UTC(2026, 2, 2, 12)): Promise<Rig> {
  const clock = { at };
  const exits: Promise<unknown>[] = [];
  const pool = workerPool({
    max: 1,
    run: (plan, env) => {
      const child = spawn(plan.command, [...plan.args], { stdio: "ignore", env, timeout: plan.timeoutMs });
      exits.push(new Promise((done) => child.once("exit", done)));
      return child;
    },
  });
  const idle = async (): Promise<void> => {
    for (const end = Date.now() + 20_000; pool.running().length + pool.pending().length > 0; await new Promise((res) => setTimeout(res, 20))) assert.ok(Date.now() < end, "the worker, in time");
  };
  const id = storeId();
  const tenants = new Tenants({ root: join(tmp.root, "tenants"), embedder: null, spawner: pool, refresh: { quietMs: 3_600_000, maxMs: 3_600_000 }, storeClock: () => clock.at });
  const token = randomBytes(24).toString("base64url");
  const door = await listen(createHostedServer({ tenants, publicOrigin: "https://app.counterparts.ai", authenticate: async (t) => (t === token ? { personId: "person-a", storeId: id, timeZone } : null) }));
  closers.push(async () => {
    await idle();
    await door.close();
    await tenants.closeAll();
    await Promise.all(exits);
  });
  const call: Rig["call"] = async (name, args = {}) => {
    const a = await rpc(`${door.base}/mcp`, "tools/call", { name, arguments: args }, { authorization: `Bearer ${token}` });
    const result = a.body["result"] as { content: { text: string }[]; structuredContent: Record<string, unknown> };
    assert.ok(result !== undefined, JSON.stringify(a.body));
    return { text: result.content.map((c) => c.text).join("\n"), out: result.structuredContent };
  };
  const session = String((await call("wake")).out["session"]);
  await idle();
  const save: Rig["save"] = async (text, more = {}) => {
    const kept = await call("remember", { session, text, about: "owner", saidBy: "owner", ...more });
    assert.equal(kept.out["stored"], true, kept.text);
    return String(kept.out["id"]);
  };
  return { tenants, id, clock, session, call, idle, save };
}

/** "Coming up"'s lines, heading first; none when the wake has no such lane. The block says its own size. */
async function coming(r: Rig): Promise<string[]> {
  const { text } = await r.call("wake");
  const block = text.slice(text.indexOf("<!-- counterparts:wake"), text.lastIndexOf("-->") + 3);
  assert.ok(readSentinel(block).intact, text);
  const lines = text.split("\n");
  const at = lines.findIndex((l) => l.startsWith("Coming up"));
  return at < 0 ? [] : lines.slice(at, lines.indexOf("", at));
}
const bullets = (ls: readonly string[]): string[] => ls.filter((l) => l.startsWith("- "));
const later = async (r: Rig): Promise<{ title: string; due: string }[]> => (await r.call("recall", { handle: "coming up", session: r.session })).out["later"] as { title: string; due: string }[];
const VISIT = "Their sister Odile visits.";

describe("a plan said once", () => {
  test("is named in the next chats, 23 days ahead, and nowhere else in the lanes; recall lists it too", async () => {
    const r = await rig();
    const id = await r.save(VISIT, { eventDate: addDays(TODAY, 23) });
    await r.save("They like plain answers.");
    for (let chat = 2; chat <= 3; chat += 1) {
      const { text } = await r.call("wake");
      assert.ok(text.includes(`Coming up:\n${AHEAD_WORDS}\n- Mar 2 (for Mar 25) · ${VISIT} [${id}]\n\n`), text);
      // Once in the lanes ("Where this folder stands" quotes the chat's own last words, as before).
      const folder = text.indexOf("Where this folder stands");
      assert.equal(text.slice(0, folder < 0 ? undefined : folder).split("Odile").length - 1, 1, text);
      assert.ok(text.includes("plain answers"), "the other memory is still there");
    }
    assert.deepEqual((await later(r)).map((x) => [x.title, x.due]), [[VISIT, "2026-03-25"]]);
  });

  test("naming it is no reminder: nothing told, fired, shown or strengthened, and the 3-day window is where it was", async () => {
    const r = await rig();
    const id = await r.save(VISIT, { eventDate: addDays(TODAY, 23), remind: "plain" });
    const state = () =>
      r.tenants.withTenant(r.id, {}, async (_t, s) => {
        const { store, prospective } = s.counterpart;
        const names = store.eventLog({ ref: id, limit: 100 }).map((e) => e.name);
        return JSON.stringify([store.physicsOf(id), store.prospectiveFor(id), names, prospective.arrivals({ at: store.today() }).arrivals, prospective.horizon({ at: store.today() }).items]);
      });
    const was = await state();
    for (let i = 0; i < 3; i += 1) assert.equal(bullets(await coming(r)).length, 1);
    await later(r);
    assert.equal(await state(), was);
    // On its day it is told outright, as ever, and stands above the line about what is ahead.
    r.clock.at += 23 * DAY;
    const { text } = await r.call("wake");
    assert.match(text, /due Mar 25/);
    assert.ok(!text.includes(AHEAD_WORDS), text);
  });

  test("inferred: marked unconfirmed", async () => {
    const r = await rig();
    await r.save(VISIT, { eventDate: addDays(TODAY, 9), saidBy: "inferred" });
    assert.match(bullets(await coming(r))[0] ?? "", /visits\. · unconfirmed \[mem_/);
  });
});

describe("how many", () => {
  test("today's and the overdue first, then the next three, then the count, with the nearest past 60 days", async () => {
    const r = await rig();
    for (const n of [90, 61, 60, 30, 20, 10, 5]) await r.save(`Allotment visit number ${String(n)}.`, { eventDate: addDays(TODAY, n) });
    await r.save("The seed order closes.", { eventDate: TODAY });
    await r.save("Return the borrowed tiller.", { eventDate: addDays(TODAY, 1), status: "planned" });
    r.clock.at += 2 * DAY;
    // Two days on: 61 is 59 days off, 90 is 88.
    const lane = await coming(r);
    const at = lane.indexOf(AHEAD_WORDS);
    assert.deepEqual(bullets(lane.slice(0, at)).length, 2, lane.join("\n"));
    assert.deepEqual(bullets(lane.slice(at)).map((l) => / · Allotment visit number (\d+)\./.exec(l)?.[1]), ["5", "10", "20"]);
    assert.equal(lane[lane.length - 1], `(3 more coming up, 1 later than 60 days, the nearest May 31; recall "still open" lists them)`);
    const door = (await r.call("recall", { handle: "coming up", session: r.session })).out;
    assert.equal((door["later"] as unknown[]).length, 6);
    assert.deepEqual(door["further"], { count: 1, nearest: "2026-05-31" });
    const open = (await r.call("recall", { handle: "still open", session: r.session })).out["comingUp"] as unknown[];
    assert.equal(open.length, 9, "the door the count names lists every one");
  });

  test("only past 60 days: never nothing, in the briefing or by recall", async () => {
    const r = await rig();
    await r.save("Their friend Omar's wedding.", { eventDate: "2026-09-12" });
    assert.deepEqual(await coming(r), [`Coming up: 1 — none in the next 60 days, the nearest Sep 12; recall "still open" lists them`]);
    const door = await r.call("recall", { handle: "coming up", session: r.session });
    assert.deepEqual(door.out["further"], { count: 1, nearest: "2026-09-12" });
    assert.match(String(door.out["note"]), /^Nothing dated in the next 60 days\. further: 1 later than 60 days, the nearest 2026-09-12/);
    // And with nothing at all, nothing is said.
    const empty = await rig();
    assert.deepEqual(await coming(empty), []);
    assert.equal((await empty.call("recall", { handle: "coming up", session: empty.session })).out["note"], "Nothing dated is coming up here.");
  });
});

describe("not named", () => {
  /** A plan every chat names, until `change`; then the next wake and the handle have none of it. */
  async function gone(r: Rig, change: (id: string) => Promise<unknown>): Promise<void> {
    const id = await r.save(VISIT, { eventDate: addDays(TODAY, 23), status: "planned" });
    assert.equal(bullets(await coming(r)).length, 1);
    await change(id);
    assert.deepEqual(await coming(r), []);
    assert.deepEqual(await later(r), []);
  }

  test("called off", async () => {
    const r = await rig();
    await gone(r, (id) => r.save("Their sister Odile's visit is off.", { updates: id, eventDate: "none" }));
  });

  test("finished", async () => {
    const r = await rig();
    await gone(r, (id) => r.save("Their sister Odile came early, and it went well.", { updates: id, status: "done" }));
  });

  test("deleted", async () => {
    const r = await rig();
    await gone(r, async (id) => {
      await r.call("recall", { ids: [id], session: r.session });
      const a = await r.call("delete_memory", { id, session: r.session });
      assert.equal(a.out["ok"], true, a.text);
    });
  });

  test("moved: only the new date, at once, in a store too large for its wake to render", async () => {
    const r = await rig();
    await r.tenants.withTenant(r.id, {}, async (_t, s) => {
      const { store } = s.counterpart;
      for (let i = 0; i <= WAKE_CATCH_UP_MAX_MEMORIES; i += 1) store.put({ type: "memory", kind: "fact", body: `Garden note ${String(i)}: the beans by post ${String(i)} need string.`, salience: { relevance: 0.1, emotional: 0, predictive: 0.1 } });
    });
    const id = await r.save(VISIT, { eventDate: addDays(TODAY, 2) });
    // The wake's own worker publishes the plan's briefing.
    await r.call("wake");
    await r.idle();
    assert.match(bullets(await coming(r)).join("\n"), /for Mar 4/);
    await r.save("Their sister Odile visits later.", { updates: id, eventDate: addDays(TODAY, 30) });
    const lines = bullets(await coming(r));
    assert.equal(lines.length, 1);
    assert.match(lines[0] ?? "", /for Apr 1\) · Their sister Odile visits later\./);
    assert.deepEqual((await later(r)).map((x) => x.due), ["2026-04-01"]);
    // Something due today, saved since that briefing: due, above the line about what is ahead.
    await r.save("The seed order closes.", { eventDate: TODAY });
    const lane = await coming(r);
    assert.match(lane[1] ?? "", /^- due Mar 2 · The seed order closes\./);
    assert.equal(lane[2], AHEAD_WORDS);
    assert.equal(bullets(lane).length, 2);
  });

  test("said while this place is paused: not kept, so not named once it's on again; one kept before is not said while paused", async () => {
    const r = await rig();
    await r.save("Pottery class starts.", { eventDate: addDays(TODAY, 12) });
    await r.call("scope", { mode: "pause" });
    assert.notEqual((await r.call("remember", { session: r.session, text: VISIT, about: "owner", eventDate: addDays(TODAY, 23) })).out["stored"], true);
    const { text } = await r.call("wake");
    assert.ok(!text.includes("Pottery") && !text.includes("Odile"), text);
    await r.call("scope", { mode: "resume" });
    const lines = bullets(await coming(r));
    assert.equal(lines.length, 1);
    assert.match(lines[0] ?? "", /Pottery/);
  });

  test("said in another place that is closed", async () => {
    const r = await rig();
    const shed = join(tmp.root, "shed");
    await r.tenants.withTenant(r.id, {}, async (_t, s) => {
      s.counterpart.store.put({ type: "memory", kind: "fact", about: "owner", body: "The shed roof goes on.", eventDate: addDays(TODAY, 11), origin: { scope: shed }, learnedOn: TODAY });
    });
    const scopes = (mode: string): void => writeFileSync(join(tenantDir(join(tmp.root, "tenants"), r.id), "scopes.json"), JSON.stringify({ version: 1, scopes: { [shed]: { mode, since: TODAY } } }));
    scopes("on");
    assert.equal(bullets(await coming(r)).length, 1, "open: named");
    scopes("off");
    assert.deepEqual(await coming(r), [], "closed: not named, not counted");
    const door = (await r.call("recall", { handle: "coming up", session: r.session })).out;
    assert.equal(door["total"], 0);
    assert.equal(door["further"], undefined);
    // A setting that won't read closes it too.
    writeFileSync(join(tenantDir(join(tmp.root, "tenants"), r.id), "scopes.json"), "{ not json");
    assert.ok(!(await r.call("wake")).text.includes("shed roof"));
  });
});

describe("with nothing ahead, the lane is the one the bundle carries, byte for byte", () => {
  const cases: [string, [string, number, Record<string, unknown>][], number][] = [
    ["a plain fact, the day after", [[VISIT, 1, {}]], 2],
    ["a plan, the day after", [[VISIT, 1, { status: "planned" }]], 2],
    ["two due today", [[VISIT, 1, {}], ["The seed order closes.", 1, { status: "planned" }]], 1],
    ["three overdue", [1, 2, 3].map((n) => [`Allotment job number ${String(n)}.`, n, { status: "planned" }]), 5],
    ["four overdue, one due today, a fact gone by", [...[1, 2, 3, 4].map((n): [string, number, Record<string, unknown>] => [`Allotment job number ${String(n)}.`, n, { status: "planned" }]), [VISIT, 5, {}], ["Pottery class starts.", 3, {}]], 5],
  ];
  for (const [name, items, days] of cases) {
    test(name, async () => {
      const r = await rig();
      for (const [text, n, more] of items) await r.save(text, { eventDate: addDays(TODAY, n), ...more });
      r.clock.at += days * DAY;
      const ahead = await coming(r);
      await r.tenants.withTenant(r.id, {}, async (_t, s) => void ((s.counterpart as unknown as { comingUpAhead: boolean }).comingUpAhead = false));
      assert.deepEqual(ahead, await coming(r));
    });
  }
});

test("the one line for plans past 60 days is known as the lane's by the readers that fit a wake", () => {
  assert.equal(collapsedLane(`Coming up: 1 — none in the next 60 days, the nearest Sep 12; recall "still open" lists them`), "horizon");
});

test("another project's work is counted, not named; the door the count names lists it", async () => {
  const r = await rig();
  await r.tenants.withTenant(r.id, {}, async (_t, s) => {
    s.counterpart.store.put({ type: "memory", kind: "fact", about: "work", body: "The shed's wiring is inspected.", eventDate: addDays(TODAY, 11), origin: { scope: join(tmp.root, "shed") }, learnedOn: TODAY });
  });
  assert.deepEqual(await coming(r), ["Coming up:", `(1 more coming up; recall "still open" lists them)`]);
  assert.equal(((await r.call("recall", { handle: "still open", session: r.session })).out["comingUp"] as unknown[]).length, 1);
});

describe("which day", () => {
  test("a weekly one is said once, by its next date, the day after it came round too; a birthday by this year's", async () => {
    const r = await rig();
    // Mondays: today is one.
    await r.save("Choir practice in the old hall.", { eventDate: "2026-02-23", recurring: "weekly" });
    await r.save("Their daughter Priya's birthday.", { eventDate: "1990-04-14", recurring: "yearly" });
    r.clock.at += DAY;
    const lines = bullets(await coming(r));
    assert.equal(lines.length, 2, lines.join("\n"));
    assert.match(lines[0] ?? "", /\(for Mar 9, every Monday\) · Choir practice in the old hall\./);
    assert.match(lines[1] ?? "", /\(for Apr 14, every April 14\) · Their daughter Priya's birthday\./);
    assert.deepEqual((await later(r)).map((x) => x.due), ["2026-03-09", "2026-04-14"]);
  });

  test("a range by both ends, a month by its name, and one that passed yesterday above them as it was", async () => {
    const r = await rig();
    await r.save("Their trip to the coast.", { eventDate: "2026-03-20..2026-03-24" });
    await r.save("The new kiln arrives.", { eventDate: "2026-04" });
    await r.save("The yearly boiler check.", { eventDate: TODAY, status: "planned" });
    r.clock.at += DAY;
    const lane = await coming(r);
    assert.match(lane[1] ?? "", /was due yesterday, Mar 2 · The yearly boiler check\./);
    assert.equal(lane[2], AHEAD_WORDS);
    assert.match(lane[3] ?? "", /\(for Mar 20–24\) · Their trip to the coast\./);
    assert.match(lane[4] ?? "", /\(for 2026-04\) · The new kiln arrives\./);
    assert.equal(lane.length, 5);
  });

  test("the person's own day decides what is today", async () => {
    // 2 March, 23:30 in Los Angeles: already the 3rd in UTC.
    const r = await rig("America/Los_Angeles", Date.UTC(2026, 2, 3, 7, 30));
    await r.save("The seed order closes.", { eventDate: "2026-03-02" });
    await r.save("Pottery class starts.", { eventDate: "2026-03-03" });
    const lane = await coming(r);
    const at = lane.indexOf(AHEAD_WORDS);
    assert.match(lane.slice(0, at).join("\n"), /seed order/);
    assert.match(lane.slice(at).join("\n"), /\(for Mar 3\) · Pottery/);
  });
});

test("without the option (a local store): the lane counts, and the handle looks three days ahead, as before", () => {
  const cp = Counterpart.open({ dir: join(tmp.root, "local"), budgetBytes: 9_000, timeZone: "UTC", now: () => Date.UTC(2026, 2, 2, 12) });
  try {
    for (const n of [2, 23, 90]) cp.store.put({ type: "memory", kind: "fact", about: "owner", title: `Visit number ${String(n)}`, body: `Visit number ${String(n)} to the allotment.`, eventDate: addDays(TODAY, n), learnedOn: TODAY, salience: { relevance: 0.6, emotional: 0.3, predictive: 0.3 } });
    cp.rebrief({ budgetBytes: 9_000, at: TODAY });
    const wake = cp.wake(9_000, { date: TODAY }).text;
    assert.ok(wake.includes(`\nComing up: 1 — none due today; recall "still open" lists them\n`), wake);
    assert.ok(wake.includes("Visit number 23"), "the later one is where it was, under Might be relevant");
    assert.deepEqual(cp.comingUp().later.map((c) => c.due), ["2026-03-04"]);
    assert.equal("further" in cp.comingUp(), false);
    assert.equal(cp.stillOpen().comingUp.length, 1);
  } finally {
    cp.close();
  }
});
