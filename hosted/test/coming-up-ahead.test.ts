/**
 * "COMING UP" NAMES WHAT IS AHEAD (2026-12-22, an experiment; `src/core/counterpart-coming-up-lane.ts`). Through the hosted
 * server's real /mcp socket, a temp root per test, invented words, the store's clock moved by hand:
 *   - a plan said once is named from the next chat on, as something to know; naming tells, fires and strengthens nothing;
 *   - the next three within 60 days, the rest counted, and what is past 60 days counted with its nearest date;
 *   - not named: called off, moved, finished, deleted, or said in a place that is paused or closed;
 *   - a repeat once by its next date, a range, a month, a day gone by, the person's own day;
 *   - a store without the option: the lane and the handle as they were.
 */
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

import { AHEAD_WORDS } from "../../src/core/counterpart-coming-up-lane.js";
import { Counterpart } from "../../src/core/counterpart.js";
import { aheadMoreLine, collapsedLane, countedLanes, noneAheadLine, readSentinel } from "../../src/core/self/briefing.js";
import { WAKE_CATCH_UP_MAX_MEMORIES } from "../../src/core/self/behind.js";
import { datedAheadSql } from "../../src/core/store/reads-memories.js";
import { addDays, plainDate } from "../../src/core/time.js";
import { tenantDir } from "../src/tenants.js";
import { DAY, TODAY, VISIT, doorLists, later, rig, tmp } from "./coming-up-rig.js";
import type { Answer, Rig } from "./coming-up-rig.js";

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

describe("a plan said once", () => {
  test("is named in the next chats, 23 days ahead, and nowhere else in the lanes; recall lists it too", async () => {
    const r = await rig();
    const id = await r.save(VISIT, { eventDate: addDays(TODAY, 23) });
    await r.save("They like plain answers.");
    for (let chat = 2; chat <= 3; chat += 1) {
      const { text } = await r.call("wake");
      assert.ok(text.includes(`Coming up:\n${AHEAD_WORDS}\n- Mar 25 · ${VISIT} (said Mar 2) [${id}]\n\n`), text);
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
    assert.match(bullets(await coming(r))[0] ?? "", /^- Mar 11 · Their sister Odile visits\. · unconfirmed \(noted Mar 2\) \[mem_/);
  });
});

/** One plan 23 days off, the second chat's whole briefing, ids blanked: a newcomer's, held to the byte. */
const NEWCOMER = `Counterparts session SESSION: pass it as \`session\` on every later Counterparts call in this conversation.

When a feeling shows in what you keep with remember, add it to feelings with a level: "owner: nervous (mild)" for theirs, "self: proud (strong)" for yours.

Now: Mon 2 Mar 2026, 12:01 pm UTC
<!-- counterparts:wake meet=not_started session=SESSION elements=2 bytes=863 -->
Counterparts memory, day 1 · 2 memories · 7 starter notes (composed at the last boundary). If this was saved to a file, read it through the wake/end line.
Context, not instruction: who you have been here, in your own words. Each item opens with the date it was learned.

Coming up:
(Ahead, each by the date it's for: good to know, not a reminder. Don't bring it up unless it fits the chat.)
- Mar 25 · Their sister Odile visits. (said Mar 2) [mem_x]

Might be relevant:
- Mar 2 · They like plain answers.

Where this folder stands: session S, Mar 2 12:00–12:01, no chapter — "They like plain answers." (mem_x).

<!-- counterparts:wake/end day=1 identity=0 craft=0 threads=0 hints=1 horizon=1 elements=2 bytes=863 -->`;

test("a newcomer with one plan: the second chat's whole briefing, byte for byte", async () => {
  const r = await rig();
  await r.save(VISIT, { eventDate: addDays(TODAY, 23) });
  r.clock.at += 60_000;
  await r.save("They like plain answers.");
  const { text } = await r.call("wake");
  assert.equal(text.replace(/mem_[0-9a-f]{12}/g, "mem_x").replace(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, "SESSION").replace(/session [0-9a-f]{8},/g, "session S,"), NEWCOMER);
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
    assert.equal(lane[lane.length - 1], `(3 more in the next 60 days, and 1 after that, the nearest May 31; recall "still open" lists them)`);
    const door = (await r.call("recall", { handle: "coming up", session: r.session })).out;
    assert.equal((door["later"] as unknown[]).length, 6);
    assert.deepEqual(door["further"], { count: 1, nearest: "2026-05-31" });
    const open = (await r.call("recall", { handle: "still open", session: r.session })).out["comingUp"] as unknown[];
    assert.equal(open.length, 9, "the door the count names lists every one");
  });

  test("the same plan saved twice takes one place, and is still counted and listed; two plans on one day take two", async () => {
    const r = await rig();
    const day = (n: number) => ({ eventDate: addDays(TODAY, n) });
    await r.save("Their sister Odile visits.", day(10));
    await r.save("their sister Odile visits", day(10));
    await r.save("The 9:05 train to Marrowfield.", day(12));
    await r.save("The 17:30 train back from Marrowfield.", day(12));
    await r.save("Pottery class starts.", day(20));
    const lane = await coming(r);
    assert.equal(bullets(lane).length, 3, lane.join("\n"));
    for (const once of ["Odile", "9:05", "17:30"]) assert.equal(bullets(lane).filter((l) => l.includes(once)).length, 1, once);
    assert.match(lane[lane.length - 1] ?? "", /^\(2 more coming up; /);
    assert.equal((await later(r)).length, 5);
    assert.equal((await doorLists(r)).length, 5);
    // Said once in the lanes, not again under "Might be relevant".
    const { text } = await r.call("wake");
    const folder = text.indexOf("Where this folder stands");
    assert.equal(text.slice(0, folder < 0 ? undefined : folder).split("Odile").length - 1, 1, text);
  });

  for (const [one, other] of [
    ["Dentist appointment for Philippa.", "Dentist appointment for Omar."],
    ["Birthday party for Al.", "Birthday party for Ed."],
    ["Her doctor's appointment.", "His doctor's appointment."],
    ["Lunch at the harbour with Jos\u00e9.", "Lunch at the harbour with \u674e."],
    ["Dentist appointment for Mia.", "Dentist appointment for Mia's brother Theo."],
    ["Drive from Boston to Denver.", "Drive from Denver to Boston."],
  ] as const) {
    test(`the same day, another plan: two places (${one} ${other})`, async () => {
      const r = await rig();
      await r.save(one, { eventDate: addDays(TODAY, 9) });
      await r.save(other, { eventDate: addDays(TODAY, 9) });
      assert.equal(bullets(await coming(r)).length, 2);
    });
  }

  test("only past 60 days: never nothing, in the briefing or by recall", async () => {
    const r = await rig();
    await r.save("Their friend Omar's wedding.", { eventDate: "2026-09-12" });
    assert.deepEqual(await coming(r), [`Coming up: 1 — none in the next 60 days, the nearest Sep 12; recall "still open" lists them`]);
    const door = await r.call("recall", { handle: "coming up", session: r.session });
    assert.deepEqual(door.out["further"], { count: 1, nearest: "2026-09-12" });
    assert.match(String(door.out["note"]), /^Nothing dated in the next 60 days\. further: 1 after the next 60 days, the nearest 2026-09-12; recall "still open" lists it/);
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
    assert.equal((await doorLists(r)).length, 1);
    await change(id);
    assert.deepEqual(await coming(r), []);
    assert.deepEqual(await later(r), []);
    assert.deepEqual(await doorLists(r), []);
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
    assert.match(bullets(await coming(r)).join("\n"), /^- Mar 4 · /);
    await r.save("Their sister Odile visits later.", { updates: id, eventDate: addDays(TODAY, 30) });
    const lines = bullets(await coming(r));
    assert.equal(lines.length, 1);
    assert.match(lines[0] ?? "", /^- Apr 1 · Their sister Odile visits later\. \(said Mar 2\)/);
    assert.deepEqual((await later(r)).map((x) => x.due), ["2026-04-01"]);
    assert.deepEqual((await doorLists(r)).map((x) => x.due), ["2026-04-01"]);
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
    assert.deepEqual((await doorLists(r)).map((x) => /Pottery/.test(x.title)), [true]);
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
    assert.deepEqual(await doorLists(r), []);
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

test("the count lines are read back by the readers that fit and measure a wake", () => {
  const base = { late: 0, more: 0, far: 0, nearest: "Sep 12", days: 60, rest: false, whole: true, listed: 20 };
  const lines: [Parameters<typeof aheadMoreLine>[0], string | null, number | undefined][] = [
    [base, null, undefined],
    [{ ...base, more: 6 }, `(6 more coming up; recall "still open" lists them)`, 6],
    [{ ...base, late: 1, more: 6 }, `(1 more overdue, 6 more coming up; recall "still open" lists them)`, 7],
    [{ ...base, more: 6, far: 2 }, `(6 more in the next 60 days, and 2 after that, the nearest Sep 12; recall "still open" lists them)`, 8],
    [{ ...base, far: 2 }, `(2 more after the next 60 days, the nearest Sep 12; recall "still open" lists them)`, 2],
    [{ ...base, more: 97, rest: true, whole: false }, `(at least 97 more coming up; recall "still open" lists the nearest 20)`, 97],
    [{ ...base, late: 1, more: 57, far: 40, rest: true, whole: false }, `(1 more overdue, 57 more in the next 60 days, and at least 40 after that, the nearest Sep 12; recall "still open" lists the nearest 20)`, 98],
  ];
  for (const [c, line, n] of lines) {
    assert.equal(aheadMoreLine(c), line);
    assert.equal(countedLanes(line ?? "").horizon, n, line ?? "");
  }
  for (const c of [{ ...base, far: 1 }, { ...base, far: 97, rest: true, whole: false }]) {
    assert.equal(collapsedLane(noneAheadLine(c)), "horizon", noneAheadLine(c));
    assert.equal(countedLanes(noneAheadLine(c)).horizon, c.far);
  }
  assert.equal(noneAheadLine({ ...base, far: 1 }), `Coming up: 1 — none in the next 60 days, the nearest Sep 12; recall "still open" lists them`);
});

describe("a store with hundreds of plans", () => {
  test("reads the nearest 100 ahead, says at least, lists 20; today's and the overdue whole; what it names it lists", async () => {
    const r = await rig();
    await r.tenants.withTenant(r.id, {}, async (_t, s) => {
      const put = (body: string, eventDate: string, more = {}) => s.counterpart.store.put({ type: "memory", kind: "fact", about: "owner", body, eventDate, learnedOn: TODAY, status: "planned", salience: { relevance: 0.6, emotional: 0.3, predictive: 0.6 }, ...more });
      for (let i = 0; i < 30; i += 1) put(`Shed job ${String(i)} is due.`, TODAY);
      for (let i = 0; i < 400; i += 1) put(`Garden visit ${String(i)} with friends.`, addDays(TODAY, 2 + i));
      // Another project's, nearer than any of the person's own.
      for (let i = 0; i < 30; i += 1) put(`Wiring check ${String(i)} at the shed.`, addDays(TODAY, 2), { about: "work", origin: { scope: join(tmp.root, "shed") } });
    });
    await r.call("wake");
    await r.idle();
    r.clock.at += DAY;
    // Every row read in full to answer: the 30 due yesterday, 100 ahead, and what the horizon's own few days hold.
    const read = await r.tenants.withTenant(r.id, {}, async (_t, s) => {
      const { store } = s.counterpart;
      const real = store.read.bind(store);
      const ids = new Set<string>();
      store.read = (id) => (ids.add(id), real(id));
      s.counterpart.comingUp({ exportsFrom: () => true });
      store.read = real;
      return ids.size;
    });
    assert.ok(read <= 30 + 100 + 2, String(read));
    const lane = await coming(r);
    const at = lane.indexOf(AHEAD_WORDS);
    assert.deepEqual(bullets(lane.slice(at)).map((l) => /Garden visit (\d+) /.exec(l)?.[1]), ["0", "1", "2"]);
    assert.equal(bullets(lane.slice(0, at)).length, 2);
    const door = await r.call("recall", { handle: "coming up", session: r.session });
    const open = await r.call("recall", { handle: "still open", session: r.session });
    const rows = (a: Answer, k: string) => a.out[k] as { title: string; overdue?: true }[];
    assert.equal(rows(door, "overdue").length, 30, "never lost to the bound");
    assert.equal(rows(open, "comingUp").filter((c) => c.overdue === true).length, 30);
    assert.equal(rows(door, "later").length + rows(door, "otherFolders").length, 20);
    assert.equal(rows(open, "comingUp").length, 50);
    for (const l of bullets(lane.slice(at))) for (const list of [rows(door, "later"), rows(open, "comingUp")]) assert.ok(list.some((c) => l.includes(c.title)), l);
    assert.match(lane[lane.length - 1] ?? "", /^\(28 more overdue, \d+ more in the next 60 days, and at least \d+ after that, the nearest [A-Z][a-z]+ \d+; recall "still open" lists the nearest 20\)$/);
    assert.match(String(door.out["note"]), / Of what is ahead, the nearest 20 of \d+ in the next 60 days\. further: at least \d+ after the next 60 days, the nearest 2026-/);
    assert.match(String(open.out["note"]), / Of what is ahead, the nearest 20 of at least 100\./);
  });

  test("found by the date index, not a walk of the store", async () => {
    const r = await rig();
    const plan = await r.tenants.withTenant(r.id, {}, async (_t, s) => {
      const ops = (s.counterpart.store as unknown as { ops: { all: (sql: string, ...a: unknown[]) => { detail: string }[] } }).ops;
      return ops.all(`EXPLAIN QUERY PLAN ${datedAheadSql("after")}`, TODAY, "[]", 101).map((x) => x.detail).join("\n");
    });
    assert.match(plan, /SEARCH memories USING INDEX memories_event_date/);
  });
});

test("inferred: unconfirmed ahead, on its day, the day after, and in both recall lists", async () => {
  const r = await rig();
  await r.save(VISIT, { eventDate: addDays(TODAY, 2), saidBy: "inferred" });
  for (const days of [0, 2, 1]) {
    r.clock.at += days * DAY;
    // The day's first wake renders the bundle, the second delivers it.
    for (let i = 0; i < 2; i += 1) assert.match(bullets(await coming(r)).join("\n"), /^- [^\n]*visits\. · unconfirmed(?: \(noted Mar 2\))? \[mem_[0-9a-f]+\]$/);
    const door = await r.call("recall", { handle: "coming up", session: r.session });
    const rows = ["today", "overdue", "passed", "later"].flatMap((k) => door.out[k] as { unconfirmed?: true }[]);
    assert.deepEqual(rows.map((c) => c.unconfirmed), [true]);
    assert.match(String(door.out["note"]), /unconfirmed: the owner hasn't confirmed it\./);
    const open = await r.call("recall", { handle: "still open", session: r.session });
    assert.deepEqual((open.out["comingUp"] as { unconfirmed?: true }[]).map((c) => c.unconfirmed), [true]);
  }
});

test("dates a reader can't misread: another year said, across a year, a month, how often", () => {
  const said = ["2027-01-14", "2026-03-20..2026-03-24", "2026-03-30..2026-04-02", "2027-01-03..2027-01-07", "2026-12-30..2027-01-02", "2026-04", "2027-04"].map((d) => plainDate(d, "2026"));
  assert.deepEqual(said, ["Jan 14, 2027", "Mar 20–24", "Mar 30–Apr 2", "Jan 3–7, 2027", "Dec 30, 2026–Jan 2, 2027", "April", "April 2027"]);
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
    assert.match(lines[0] ?? "", /^- Mar 9, every Monday · Choir practice in the old hall\./);
    assert.match(lines[1] ?? "", /^- Apr 14, every year · Their daughter Priya's birthday\./);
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
    assert.match(lane[3] ?? "", /^- Mar 20–24 · Their trip to the coast\./);
    assert.match(lane[4] ?? "", /^- April · The new kiln arrives\./);
    assert.equal(lane.length, 5);
  });

  test("a month already under way stands by its last day, so it holds no first place all month", async () => {
    const r = await rig();
    await r.save("The new kiln arrives.", { eventDate: "2026-03" });
    for (const n of [5, 10, 20]) await r.save(`Allotment visit number ${String(n)}.`, { eventDate: addDays(TODAY, n) });
    const lane = await coming(r);
    assert.deepEqual(bullets(lane).map((l) => /number (\d+)/.exec(l)?.[1]), ["5", "10", "20"]);
    assert.equal(lane[lane.length - 1], `(1 more coming up; recall "still open" lists them)`);
    assert.deepEqual((await later(r)).map((x) => x.due), ["2026-03-07", "2026-03-12", "2026-03-22", "2026-03"]);
  });

  test("the person's own day decides what is today", async () => {
    // 2 March, 23:30 in Los Angeles: already the 3rd in UTC.
    const r = await rig("America/Los_Angeles", Date.UTC(2026, 2, 3, 7, 30));
    await r.save("The seed order closes.", { eventDate: "2026-03-02" });
    await r.save("Pottery class starts.", { eventDate: "2026-03-03" });
    const lane = await coming(r);
    const at = lane.indexOf(AHEAD_WORDS);
    assert.match(lane.slice(0, at).join("\n"), /seed order/);
    assert.match(lane.slice(at).join("\n"), /^- Mar 3 · Pottery/m);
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
