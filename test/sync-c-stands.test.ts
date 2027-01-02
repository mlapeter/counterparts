/**
 * Which answer stands, and who hears of it (`core/sync/handlers/stands.ts`,
 * `stand-news.ts`, `handlers/land.ts`; builder C): two computers that settle one
 * pair differently, through the person's own command and the memory server's
 * own answers. Real stores in a temp folder; invented text.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { run } from "../src/adapters/cli/index.js";
import { supersede } from "../src/core/reconsolidation.js";
import { holdForRemoval } from "../src/core/removal-hold.js";
import { FakeLog } from "../src/core/sync/fake-log.js";
import { queueRows } from "../src/core/sync/merge/queue.js";
import { TWO_SOURCE } from "../src/core/sync/named.js";
import type { SettleActor } from "../src/core/reconsolidation.js";
import type { Ref } from "../src/core/sync/types.js";
import { computer, picture } from "./sync-d-fixture.js";
import type { Computer } from "./sync-d-fixture.js";

// The console has the real clock, so the computers start from it too.
const START = Date.now();
const HOUR = 3_600_000;
let root: string;
let log: FakeLog;
let logNow: number | null;
let open: Computer[];

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-c-stands-"));
  open = [];
  logNow = null;
  log = new FakeLog(() => logNow ?? Math.max(START, ...open.map((c) => c.now)));
});
afterEach(() => {
  for (const c of open) c.server.counterpart.close();
  rmSync(root, { recursive: true, force: true });
});
async function add(name: string, now = START): Promise<Computer> {
  const c = await computer(root, name, log, now);
  open.push(c);
  return c;
}
const save = async (c: Computer, text: string): Promise<Ref> => String((await c.remember({ text }))["id"]);
async function meet(...who: Computer[]): Promise<void> {
  for (const c of who) {
    await c.receive();
    await c.send();
  }
  for (const c of who) await c.receive();
}
async function late(): Promise<Computer> {
  const c = await add(`attic${String(open.length)}`);
  await c.receive(3);
  return c;
}
function settle(c: Computer, holds: Ref, over: Ref, actor: SettleActor): void {
  c.did(() => {
    const pair = c.store.contradictionBetween(holds, over);
    const r = supersede(c.store, { holds, over, how: "corrected", source: "settle", actor, ...(pair === undefined ? {} : { pair }) });
    if (!r.ok) throw new Error(r.reason);
  });
}
/** The person's own command, on that computer. */
async function types(c: Computer, ...argv: string[]): Promise<string> {
  const out: string[] = [];
  const code = await run([...argv, "--dir", c.dir], { io: { out: (l) => out.push(l), err: (l) => out.push(l) } });
  expect([argv, out, code]).toEqual([argv, out, 0]);
  return out.join("\n");
}
/** What the memory server says beside the next recall. */
async function hears(c: Computer): Promise<readonly string[]> {
  const r = (await c.server.call("recall", { question: "anything about the pier" })).structuredContent as Record<string, unknown>;
  return (r["deleteNews"] ?? []) as string[];
}
const live = (cs: readonly Computer[], ...ids: Ref[]): unknown[] => cs.map((c) => [c.name.replace(/\d+$/, ""), ...ids.map((id) => c.store.row(id)?.archived === 0)]);
const unlanded = (c: Computer): unknown[] => (c.store.syncRead((t) => [...t.aside(), ...t.waiting()]) ?? []).map((x) => [x.kind, x.state, x.reason]);

async function pair(): Promise<{ laptop: Computer; desk: Computer; x: Ref; y: Ref }> {
  const [laptop, desk] = [await add("laptop"), await add("desk")];
  const [x, y] = [await save(laptop, "The boat is moored at the north pier."), await save(laptop, "The boat is moored at the south pier.")];
  await meet(laptop, desk);
  return { laptop, desk, x, y };
}

describe("the person answers on two computers", () => {
  for (const heard of [true, false]) {
    test(`taking back the later answer brings the earlier one back everywhere, and says which one stands (${heard ? "both had been sent" : "the earlier one comes only after"})`, async () => {
      const { laptop, desk, x, y } = await pair();
      await types(laptop, "settle", "--holds", y, "--against", x, "--how", "corrected");
      if (heard) await laptop.send();
      await new Promise((done) => setTimeout(done, 5));
      await types(desk, "settle", "--holds", x, "--against", y, "--how", "corrected");
      if (heard) {
        await meet(desk, laptop, desk);
        expect(live([laptop, desk], x, y)).toEqual([["laptop", true, false], ["desk", true, false]]);
        const [told, ...more] = await hears(laptop);
        expect(more).toEqual([]);
        expect(told).toContain(`Here: ${y} corrects ${x}. On another: ${x} corrects ${y}. The other one stands, because it was given later.`);
        expect(told).toContain("counterparts settle --undo ctr_");
        expect([await hears(laptop), await hears(desk)]).toEqual([[], []]);
      }
      const id = desk.store.contradictionBetween(x, y)!.id;
      const said = await types(desk, "settle", "--undo", id);
      const stands = `stands again, given on another computer: ${y} corrects ${x}.`;
      if (heard) expect(said).toContain(stands);
      expect(live([desk], x, y)).toEqual([["desk", !heard, true]]);
      await meet(desk, laptop, desk);
      const attic = await late();
      expect(live([laptop, desk, attic], x, y)).toEqual([["laptop", false, true], ["desk", false, true], ["attic", false, true]]);
      // Said at the keyboard already; or an answer like any other, that came after the undo.
      expect(await hears(desk)).toEqual([]);
      expect(await hears(laptop)).toEqual(heard ? [expect.stringContaining(`stands again, given on this computer: ${y} corrects ${x}.`)] : []);
      for (const c of [laptop, desk, attic]) expect([c.name, unlanded(c)]).toEqual([c.name, []]);
      expect(picture(desk)).toEqual(picture(laptop));
    });
  }

  test("the way back that is told works: the answer from here stands again, and the other computer hears that its own gave way", async () => {
    const { laptop, desk, x, y } = await pair();
    await types(laptop, "settle", "--holds", y, "--against", x, "--how", "corrected");
    await new Promise((done) => setTimeout(done, 5));
    await types(desk, "settle", "--holds", x, "--against", y, "--how", "corrected");
    await meet(desk, laptop, desk);
    const [told] = await hears(laptop);
    const command = told!.slice(told!.indexOf("counterparts ") + "counterparts ".length).split(" ");
    expect(await types(laptop, ...command)).toContain(`stands again, given on this computer: ${y} corrects ${x}.`);
    await meet(laptop, desk);
    expect(live([laptop, desk, await late()], x, y)).toEqual([["laptop", false, true], ["desk", false, true], ["attic", false, true]]);
  });
});

test("a session's answer outranks the page writer's and a dream's given after it, also for a new computer that reads the log from its start", async () => {
  for (const after of ["page-writer", "dream"] as const) {
    const [a, b] = [await add(`laptop-${after}`), await add(`desk-${after}`)];
    const [x, y] = [await save(a, `The ferry leaves at six on weekdays (${after}).`), await save(a, `The ferry leaves at seven on weekdays (${after}).`)];
    await meet(a, b);
    settle(a, y, x, "session");
    b.now = a.now + HOUR;
    settle(b, x, y, after);
    for (const order of [[b, a]]) await meet(...order);
    const c = await late();
    for (const s of [a, b, c]) expect([after, s.name, s.store.row(x)!.archived, s.store.row(y)!.archived]).toEqual([after, s.name, 1, 0]);
    // Between those two, the one given later.
    const [p, q] = [await save(a, `The mill is shut on Mondays (${after}).`), await save(a, `The mill is shut on Tuesdays (${after}).`)];
    await meet(a, b);
    a.now = b.now = Math.max(a.now, b.now) + HOUR;
    settle(a, q, p, after === "dream" ? "page-writer" : "dream");
    b.now += HOUR;
    settle(b, p, q, after);
    await meet(b, a);
    const d = await late();
    for (const s of [a, b, d]) expect([after, s.name, s.store.row(p)!.archived, s.store.row(q)!.archived]).toEqual([after, s.name, 0, 1]);
  }
});

test("a memory replaced on two computers: whoever's gave way hears of it once, with a command that puts theirs first", async () => {
  const { laptop, desk, x } = await pair();
  const replaced: Ref[] = [];
  for (const [c, text] of [[laptop, "The boat is in the shed for the winter."], [desk, "The boat was sold to a neighbour in the autumn."]] as const) {
    const by = await save(c, text);
    c.now = desk.now = laptop.now + 60_000;
    c.did(() => c.store.supersedeInto(x, by, "updated"));
    replaced.push(by);
  }
  const [mine, theirs] = replaced as [Ref, Ref];
  await meet(desk, laptop, desk);
  const told = await hears(laptop);
  expect(told).toHaveLength(1);
  expect([await hears(laptop), await hears(desk)]).toEqual([[], []]);
  expect(laptop.store.contradictionBetween(mine, theirs)).toMatchObject({ source: TWO_SOURCE, state: "unsettled" });
  await types(laptop, ...told[0]!.slice(told[0]!.indexOf("counterparts ") + "counterparts ".length).split(" "));
  await meet(laptop, desk);
  for (const c of [laptop, desk, await late()]) expect([c.name, c.store.row(theirs)!.archived, c.store.row(mine)!.archived]).toEqual([c.name, 1, 0]);
});

describe("an answer about a memory that is on a delete", () => {
  const cases: [string, (laptop: Computer, desk: Computer, x: Ref, y: Ref) => Promise<void>][] = [
    ["taken back where the delete hadn't come yet", async (laptop, desk, x, y) => {
      desk.did(() => holdForRemoval(desk.store, y));
      await takeBack(laptop, x, y);
    }],
    ["taken back after the delete, by the one that made it", async (_laptop, desk, x, y) => {
      desk.did(() => holdForRemoval(desk.store, y));
      await takeBack(desk, x, y);
    }],
    ["taken back and given the other way round", async (laptop, desk, x, y) => {
      await takeBack(laptop, x, y);
      await types(laptop, "settle", "--holds", x, "--against", y, "--how", "corrected");
      desk.did(() => holdForRemoval(desk.store, y));
    }],
    ["taken back, and the delete after it, both unheard", async (_laptop, desk, x, y) => {
      await takeBack(desk, x, y);
      desk.did(() => holdForRemoval(desk.store, y));
    }],
  ];
  const takeBack = async (c: Computer, x: Ref, y: Ref): Promise<void> => void (await types(c, "settle", "--undo", c.store.contradictionBetween(x, y)!.id));
  for (const [name, act] of cases)
    for (const off of [false, true])
      test(`${name}: the earlier one is back everywhere${off ? ", also when it was done with sync off" : ""}`, async () => {
        const { laptop, desk, x, y } = await pair();
        settle(laptop, y, x, "session");
        await meet(laptop, desk, laptop);
        expect(live([laptop, desk], x, y)).toEqual([["laptop", false, true], ["desk", false, true]]);
        if (off) for (const c of [laptop, desk]) c.store.syncStep((t) => t.turnOff());
        await act(laptop, desk, x, y);
        if (off) for (const c of [laptop, desk]) {
          c.store.syncStep((t) => t.turnOn());
          queueRows(c.store);
        }
        await meet(desk, laptop, desk);
        await meet(laptop, desk);
        expect(live([laptop, desk, await late()], x)).toEqual([["laptop", true], ["desk", true], ["attic", true]]);
      });
});

describe("corrections of one memory", () => {
  for (const ahead of [30 * HOUR, -30 * HOUR])
    test(`a clock ${ahead > 0 ? "ahead" : "behind"} by more than a day: the one given later by the account's time stands, and several from one computer keep their order`, async () => {
      const { laptop, desk, x } = await pair();
      const right = Math.max(laptop.now, desk.now) + HOUR;
      const edit = (c: Computer, body: string): void => c.did(() => void c.store.revise(x, { body, reason: "corrected" }));
      const clock = (ms: number): void => {
        logNow = right + ms;
        desk.now = logNow;
        laptop.now = logNow + ahead;
      };
      clock(0);
      for (const n of ["one", "two", "three", "four"]) edit(laptop, `The boat is moored at buoy ${n}.`);
      clock(60_000);
      await laptop.send();
      await meet(desk, laptop);
      for (const c of [laptop, desk, await late()]) expect([c.name, c.store.row(x)!.body]).toEqual([c.name, "The boat is moored at buoy four."]);
      // Apart now: the desk's first, and the laptop's an hour after it.
      clock(HOUR);
      edit(laptop, "The boat is moored at buoy five.");
      await laptop.send();
      clock(2 * HOUR);
      edit(desk, "The boat is moored at buoy six.");
      await desk.send();
      await meet(laptop, desk);
      for (const c of [laptop, desk, await late()]) expect([c.name, c.store.row(x)!.body]).toEqual([c.name, "The boat is moored at buoy six."]);
      for (const c of [laptop, desk]) expect(unlanded(c)).toEqual([]);
    });
});

describe("the last word, whenever it is heard", () => {
  test("a replacement taken back with sync off is taken back everywhere, and stays so here when what took its place is deleted before that was sent", async () => {
    const { laptop, desk, x, y } = await pair();
    laptop.did(() => laptop.store.supersedeInto(x, y, "updated"));
    await meet(laptop, desk);
    expect(live([desk], x, y)).toEqual([["desk", false, true]]);
    desk.store.syncStep((t) => t.turnOff());
    desk.did(() => desk.store.restoreSuperseded(x, "updated"));
    desk.store.syncStep((t) => t.turnOn());
    queueRows(desk.store);
    desk.did(() => holdForRemoval(desk.store, y));
    queueRows(desk.store, { again: true });
    await meet(desk, laptop);
    await meet(laptop, desk);
    expect(live([laptop, desk, await late()], x)).toEqual([["laptop", true], ["desk", true], ["attic", true]]);
  });

  const core = (cs: readonly Computer[], id: Ref): unknown[] => cs.map((c) => [c.name.replace(/\d+$/, ""), c.store.row(id)?.promoted_identity === 1]);
  const keep = (c: Computer, id: Ref, kept: boolean): void =>
    c.did(() => {
      c.store.updatePhysics(id, { promotedIdentity: kept });
      c.store.appendCoreEvent({ memoryId: id, day: c.store.livedDay(), reason: "asked", actor: "owner", action: kept ? "promoted" : "demoted" });
    });
  const changes = (c: Computer, holds: Ref, over: Ref): void => c.did(() => void expect(supersede(c.store, { holds, over, how: "changed", source: "settle", actor: "session" }).ok).toBe(true));

  for (const keptLast of [true, false])
    test(`kept in the core on one and changed on another: the later stands everywhere (${keptLast ? "the keep" : "the change"})`, async () => {
      const { laptop, desk, x, y } = await pair();
      const [first, second] = [laptop.now + HOUR, laptop.now + 2 * HOUR];
      laptop.now = keptLast ? second : first;
      desk.now = keptLast ? first : second;
      logNow = second + HOUR;
      keep(laptop, x, true);
      changes(desk, y, x);
      await meet(laptop, desk);
      await meet(desk, laptop);
      expect(core([laptop, desk, await late()], x)).toEqual([["laptop", keptLast], ["desk", keptLast], ["attic", keptLast]]);
    });

  test("a keep told again long after, by a computer that hadn't heard of the let-go, brings nothing back", async () => {
    const { laptop, desk, x } = await pair();
    keep(laptop, x, true);
    await meet(laptop, desk);
    laptop.store.syncStep((t) => t.turnOff());
    desk.now += HOUR;
    keep(desk, x, false);
    await meet(desk);
    laptop.store.syncStep((t) => t.turnOn());
    queueRows(laptop.store);
    await laptop.send();
    await meet(desk, laptop);
    expect(core([laptop, desk, await late()], x)).toEqual([["laptop", false], ["desk", false], ["attic", false]]);
  });

  const joined = (cs: readonly Computer[]): unknown[] => cs.map((c) => [c.name.replace(/\d+$/, ""), c.store.tagMerges().map((m) => `${m.alias}>${m.tag}`)]);
  const tagged = async (): Promise<{ laptop: Computer; desk: Computer }> => {
    const [laptop, desk] = [await add("laptop"), await add("desk")];
    await laptop.remember({ text: "The oars hang in the shed.", tags: ["oar", "paddle"] });
    await meet(laptop, desk);
    return { laptop, desk };
  };
  test("two tags joined one way here and the other way there: one of them holds, the same everywhere", async () => {
    const { laptop, desk } = await tagged();
    laptop.did(() => laptop.store.recordTagMerge("oar", "paddle", "owner"));
    desk.did(() => desk.store.recordTagMerge("paddle", "oar", "owner"));
    await meet(laptop, desk);
    expect(joined([laptop, desk, await late()])).toEqual([["laptop", ["oar>paddle"]], ["desk", ["oar>paddle"]], ["attic", ["oar>paddle"]]]);
  });
  test("a join undone with sync off is undone everywhere, also when the rows are read twice before they go", async () => {
    const { laptop, desk } = await tagged();
    laptop.did(() => laptop.store.recordTagMerge("oar", "paddle", "owner"));
    await meet(laptop, desk);
    expect(joined([desk])).toEqual([["desk", ["oar>paddle"]]]);
    desk.store.syncStep((t) => t.turnOff());
    desk.did(() => desk.store.undoTagMerge("oar"));
    desk.store.syncStep((t) => t.turnOn());
    queueRows(desk.store);
    queueRows(desk.store, { again: true });
    await meet(desk, laptop);
    expect(joined([laptop, desk, await late()])).toEqual([["laptop", []], ["desk", []], ["attic", []]]);
  });
});
