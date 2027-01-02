/**
 * WHAT WAS DONE WHILE SYNC WAS OFF ON BOTH REACHES EVERYBODY, whoever turns it
 * on first (K-6, 2027-01-01). The laptop did something, the desk nothing. The
 * desk's rows came to the laptop first, without it, and the laptop then took
 * its own for known: it said "up to date" and told nobody. One case for each
 * thing a row may say, and then all at once, killed at each write in turn.
 * Invented text; hermetic.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { SUBJECT_KIND_BY_PREFIX } from "../src/core/schemas/index.js";
import { ROUND, syncRound, turnOn } from "../src/adapters/sync/round.js";
import { syncState } from "../src/adapters/sync/state.js";
import { supersede } from "../src/core/reconsolidation.js";
import { FakeLog } from "../src/core/sync/fake-log.js";
import type { Ref } from "../src/core/sync/types.js";
import { computer, picture } from "./sync-d-fixture.js";
import type { Computer } from "./sync-d-fixture.js";

const HOUR = 3_600_000;
let root: string;
let log: FakeLog;
let now: number;
let all: Computer[];
let ids: Ref[];

beforeEach(begin);
afterEach(end);
async function begin(): Promise<void> {
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-d-off-"));
  now = Date.UTC(2026, 11, 1, 12);
  log = new FakeLog(() => now);
  all = [];
  // The third one is never off: the online memory, or any other computer.
  for (const name of ["laptop", "desk", "third"]) all.push(await computer(root, name, log, now));
  for (const c of all) c.store.advanceClock("2026-12-01");
  const [laptop] = all as [Computer];
  ids = [];
  for (const text of ["The quince shelf is in the attic.", "The quince shelf is in the hall.", "Zed Quill rows on Sundays.", "I check the knots twice."]) ids.push(String((await laptop.remember({ text }))["id"]));
  await rounds(all, 2);
}
function end(): void {
  for (const c of all) c.server.counterpart.close();
  rmSync(root, { recursive: true, force: true });
}
async function rounds(of: readonly Computer[], n: number): Promise<void> {
  for (let i = 0; i < n; i += 1) {
    now += HOUR;
    for (const c of of) {
      c.now = now;
      const r = await syncRound(c.store, () => log);
      if (r.stopped !== null) throw new Error(`${c.name}: ${r.stopped}`);
    }
  }
}

/** Everything a row may say, as one store has it. */
function seen(c: Computer): unknown {
  const s = c.store;
  return {
    ...picture(c),
    core: ids.map((id) => s.row(id)?.promoted_identity),
    about: ids.map((id) => s.row(id)?.about),
    pairs: s.contradictions().map((x) => [x.a, x.b].sort().join() + String(x.state) + String(x.holds)).sort(),
    told: ids.map((id) => s.prospectiveFor(id).map((w) => `${w.window_key} ${w.state}`)),
    support: ids.map((id) => s.supportOf(id).map((x) => `${x.memoryId} ${x.stance}`)),
    merges: s.tagMerges().map((m) => `${m.alias} ${m.tag}`),
    answers: s.getMeta("onboarding.answers"),
  };
}

const DONE: Readonly<Record<string, (c: Computer) => void>> = {
  "a feeling": ({ store }) => void store.addFeelings(ids[0]!, [{ whose: "self", core: "happy", emotion: "glad", strength: 0.5, carriedBy: "the shelf" }]),
  "a nudge": ({ store }) => void store.addTraits(ids[0]!, [{ axis: "serious-playful", toward: "playful", strength: 0.4, carriedBy: "a joke" }]),
  "a tag": ({ store }) => void store.tagMemory(ids[0]!, ["attic"], "write"),
  "who it is about": ({ store }) => {
    const card = store.put({ type: "schema", kind: "person", title: "Zed Quill", body: "Zed Quill rows.", subjectKind: "person", meta: { role: "entity", name: "Zed Quill", aliases: [] } });
    // Who said so, as every door that says it notes it; without that it is an old store's guess, and mended.
    store.setMeta(`${SUBJECT_KIND_BY_PREFIX}${card}`, JSON.stringify({ by: "self", at: store.today(), kind: "person", was: null }));
    store.linkSubjects([{ memoryId: ids[2]!, subjectId: card }], "named");
  },
  "whose it is": ({ store }) => void store.setAbout(ids[0]!, "me", { by: "owner" }),
  "a return it was strengthened by": ({ store }) => void store.reinforce(ids[0]!, store.livedDay(), "referenced", { session: "sess_off" }),
  "a corrected wording": ({ store }) => void store.revise(ids[0]!, { body: "The quince shelf is in the loft.", reason: "correction" }),
  "which of two holds": ({ store }) => {
    expect(supersede(store, { holds: ids[1]!, over: ids[0]!, how: "changed", source: "settle", actor: "owner" })).toMatchObject({ ok: true });
  },
  "kept in the core": ({ store }) => {
    store.updatePhysics(ids[3]!, { promotedIdentity: true });
    store.appendCoreEvent({ memoryId: ids[3]!, action: "promoted", day: store.livedDay(), lane: "owner", reason: "mine", actor: "owner" });
  },
  "taken out of recall": ({ store }) => void store.archive(ids[1]!, "owner-retired"),
  "two tags read as one": ({ store }) => void store.recordTagMerge("boats", "boat", "owner"),
  "a setting": ({ store }) => void store.setMeta("onboarding.answers", "said"),
  "a new memory": ({ store }) => void store.put({ type: "memory", kind: "fact", body: "The oars were varnished." }),
};

async function whileOff(acts: readonly string[], first: "desk" | "laptop", cut?: (c: Computer) => Promise<void>): Promise<void> {
  const [laptop, desk, third] = all as [Computer, Computer, Computer];
  for (const c of [laptop, desk]) c.store.syncStep((t) => t.turnOff());
  laptop.now = now += HOUR;
  for (const a of acts) DONE[a]!(laptop);
  const did = seen(laptop);
  for (const c of first === "desk" ? [desk, laptop] : [laptop, desk]) {
    now += HOUR;
    c.now = now;
    turnOn(c.store, (await log.identity()).log);
    if (c === laptop) await cut?.(c);
    await rounds([c], 1);
  }
  await rounds([laptop, desk, third], 3);
  expect(syncState(laptop.store).toSend).toBe(0);
  for (const c of [laptop, desk, third]) expect({ on: c.name, ...(seen(c) as object) }).toEqual({ on: c.name, ...(did as object) });
}

describe("done on the laptop while sync was off on both", () => {
  for (const what of Object.keys(DONE))
    for (const first of ["desk", "laptop"] as const) test(`${what}; the ${first} is on first`, () => whileOff([what], first));
});

test("the same twice over: the desk says something else of the same memory, and both stand", async () => {
  const [laptop, desk, third] = all as [Computer, Computer, Computer];
  for (const c of [laptop, desk]) c.store.syncStep((t) => t.turnOff());
  for (const c of [laptop, desk]) c.store.addFeelings(ids[0]!, [{ whose: "self", core: "happy", emotion: "glad", strength: 0.5, carriedBy: c.name }]);
  for (const c of [desk, laptop]) {
    turnOn(c.store, (await log.identity()).log);
    await rounds([c], 1);
  }
  await rounds(all, 3);
  for (const c of [laptop, desk, third]) expect(c.store.feelingsFor(ids[0]!).map((f) => f.carried_by).sort()).toEqual(["desk", "laptop"]);
  // And it ends there: nobody tells it again.
  const { head } = await log.identity();
  await rounds(all, 3);
  expect((await log.identity()).head).toBe(head);
});

describe("whose a memory is, said differently on both while sync was off", () => {
  type Say = readonly ["laptop" | "desk", "me" | "work" | "us", "owner" | "writer" | "reflection"];
  const cases: readonly (readonly [string, readonly Say[], string])[] = [
    ["the person's word stands over a later one of a session", [["laptop", "me", "owner"], ["desk", "work", "writer"]], "me"],
    ["a session's over a later one of a night", [["desk", "us", "writer"], ["laptop", "me", "reflection"]], "us"],
    ["of two of the person's, the later", [["laptop", "me", "owner"], ["desk", "work", "owner"]], "work"],
    ["of two sessions', the later", [["desk", "work", "writer"], ["laptop", "us", "writer"]], "us"],
  ];
  for (const [what, says, stands] of cases)
    for (const first of ["desk", "laptop"] as const)
      test(`${what}; the ${first} is on first`, async () => {
        const [laptop, desk, third] = all as [Computer, Computer, Computer];
        for (const c of [laptop, desk]) c.store.syncStep((t) => t.turnOff());
        for (const [who, mark, by] of says) {
          const c = who === "laptop" ? laptop : desk;
          c.now = now += HOUR;
          c.store.setAbout(ids[0]!, mark, { by });
        }
        for (const c of first === "desk" ? [desk, laptop] : [laptop, desk]) {
          turnOn(c.store, (await log.identity()).log);
          await rounds([c], 1);
        }
        await rounds(all, 3);
        // One that comes later finds the same in the log.
        const late = await computer(root, "late", log, now);
        all.push(late);
        await rounds(all, 1);
        for (const c of all) expect([c.name, c.store.row(ids[0]!)?.about]).toEqual([c.name, stands]);
        const { head } = await log.identity();
        await rounds(all, 2);
        expect((await log.identity()).head).toBe(head);
      });
});

test("whose it is, said again later with sync off: it reads the same, and stands over what another said in between", async () => {
  const [laptop, desk] = all as [Computer, Computer];
  const says = (c: Computer, mark: "work" | "us"): void => {
    c.now = now += HOUR;
    c.store.setAbout(ids[0]!, mark, { by: "owner" });
  };
  desk.store.syncStep((t) => t.turnOff());
  for (const last of [false, true]) {
    laptop.store.syncStep((t) => t.turnOff());
    says(laptop, "work");
    turnOn(laptop.store, (await log.identity()).log);
    await rounds([laptop], 2);
    if (!last) says(desk, "us");
  }
  turnOn(desk.store, (await log.identity()).log);
  await rounds(all, 3);
  for (const c of all) expect([c.name, c.store.row(ids[0]!)?.about]).toEqual([c.name, "work"]);
});

test("a memory takes another's place, and the old one was marked apart on two computers: the new one is marked the same everywhere", async () => {
  const [laptop, desk] = all as [Computer, Computer];
  const [old, next] = [ids[0]!, ids[1]!];
  const marks = (c: Computer, mark: "work" | "us"): unknown => c.did(() => c.store.setAbout(old, mark, { by: "owner" }));
  marks(laptop, "work");
  laptop.did(() => laptop.store.supersedeInto(old, next, "corrected"));
  // Not heard of that yet, and marked later.
  desk.now = laptop.now + HOUR;
  marks(desk, "us");
  await rounds(all, 3);
  for (const c of all) expect([c.name, c.store.row(old)?.archived, c.store.row(next)?.about, c.store.row(next)?.about_by]).toEqual([c.name, 1, "work", "owner"]);
});

for (const marker of [0, 1])
  test(`a memory takes another's place, and somebody marked the new one meanwhile elsewhere: that stands, the old one's mark was said earlier (by ${["the computer that replaces", "another"][marker]!})`, async () => {
    const [laptop, desk] = all as [Computer, Computer];
    const [old, next] = [ids[0]!, ids[1]!];
    const first = all[marker]!;
    first.did(() => first.store.setAbout(old, "work", { by: "owner" }));
    await rounds(all, 2);
    desk.now = now += HOUR;
    desk.did(() => desk.store.setAbout(next, "us", { by: "owner" }));
    laptop.now = now += HOUR;
    laptop.did(() => laptop.store.supersedeInto(old, next, "corrected"));
    expect(laptop.store.row(next)?.about).toBe("work");
    await rounds(all, 3);
    for (const c of all) expect([c.name, c.store.row(old)?.about, c.store.row(next)?.about]).toEqual([c.name, "work", "us"]);
  });

test("noted with sync off and still to send, while another computer deletes that memory and takes it back: it goes all the same", async () => {
  const [laptop, , third] = all as [Computer, Computer, Computer];
  laptop.store.syncStep((t) => t.turnOff());
  laptop.store.tagMemory(ids[0]!, ["plough"], "said");
  turnOn(laptop.store, (await log.identity()).log);
  await third.server.call("recall", { ids: [ids[0]!] });
  for (const undo of [false, true]) {
    third.now = now += HOUR;
    await third.server.call("remember", { remove: { id: ids[0]!, ...(undo ? { undo } : {}) } });
    await rounds([third], 1);
  }
  expect(third.store.holdState(ids[0]!)).toBeNull();
  await rounds(all, 4);
  for (const c of all) expect([c.name, c.store.tagsOf(ids[0]!).map((t) => t.tag)]).toEqual([c.name, ["plough"]]);
});

test("all of it at once, killed at each write of the laptop's first round in turn", async () => {
  const acts = Object.keys(DONE).filter((a) => a !== "taken out of recall" && a !== "a corrected wording");
  let cuts = 0;
  for (let at = 1; ; at += 1) {
    let n = 0;
    await whileOff(acts, "desk", async (c) => {
      const step = c.store.syncStep.bind(c.store);
      c.store.syncStep = ((f: never, o: never) => {
        n += 1;
        if (n === at) throw new Error("killed");
        return step(f, o);
      }) as never;
      await syncRound(c.store, () => log).catch(() => undefined);
      c.store.syncStep = step as never;
      // The lock a killed round leaves, once its time is over.
      step((t) => t.set(ROUND.LEASE, null));
    });
    cuts += 1;
    end();
    await begin();
    if (n < at) break;
  }
  expect(cuts).toBeGreaterThan(5);
}, 120_000);
