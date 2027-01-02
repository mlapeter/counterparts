/**
 * AN UPDATE OF COUNTERPARTS THAT WRITES ITS STARTER NOTES ANEW (`core/told.ts#reviseTold`), on computers that sync.
 * It runs as a store opens, outside any door, so nobody is told. And what a person does with one of those notes. These say what each computer has then.
 */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sweepHeldRemovals } from "../src/adapters/cli/removal.js";
import { syncRound } from "../src/adapters/sync/round.js";
import { FakeLog } from "../src/core/sync/fake-log.js";
import { readRows } from "../src/core/sync/merge/rows.js";
import { nameOf } from "../src/core/sync/starters.js";
import { envelope } from "../src/core/sync/record.js";
import { TOLD_SET_KEY, TOLD_SET_VERSION, plantTold, reviseTold, toldSet } from "../src/core/told.js";
import { plantTold as plantV2, toldSet as toldSetV2 } from "./fixtures/told-v2.js";
import type { AnyAction } from "../src/core/sync/types.js";
import { computer } from "./sync-d-fixture.js";
import type { Computer } from "./sync-d-fixture.js";

const DAY = 86_400_000;
let root: string;
let log: FakeLog;
let clock: number;
let a: Computer;
let b: Computer;
beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-starters-"));
  clock = Date.UTC(2026, 11, 1, 12);
  log = new FakeLog(() => clock);
  [a, b] = [await computer(root, "a", log, clock), await computer(root, "b", log, clock)];
  for (const c of [a, b]) {
    c.store.fenceWith(() => false);
    plantV2(c.store, "local");
  }
});
afterEach(() => {
  for (const c of [a, b]) c.server.counterpart.close();
  rmSync(root, { recursive: true, force: true });
});
async function rounds(...cs: Computer[]): Promise<void> {
  clock += 1_000;
  for (const c of [a, b]) c.now = clock;
  for (const c of [...cs, ...cs]) expect((await syncRound(c.store, () => log)).stopped).toBeNull();
}
const entries = async (): Promise<number> => {
  const page = await log.read((await log.identity()).log, 0, 5_000);
  return page.ok ? page.entries.length : -1;
};
const notes = (c: Computer): string[] => c.store.toldIds().map((id) => c.store.row(id)).filter((r) => r?.archived === 0).map((r) => `${r?.title ?? ""}|${r?.body ?? ""}`).sort();
const words = (set: readonly { title: string; body: string }[]): string[] => set.map((m) => `${m.title}|${m.body}`).sort();
const update = (c: Computer): void => expect(reviseTold(c.store)?.failed).toBe(0);
const changed = toldSetV2("local").find((m) => toldSet("local").some((n) => n.title === m.title && n.body !== m.body)) as { title: string; body: string };

test("one is updated days before the other: each has its own build's notes, each of them once, and nothing is sent", async () => {
  await rounds(a, b);
  const was = await entries();
  update(a);
  await rounds(a, b);
  expect([notes(a), notes(b)]).toEqual([words(toldSet("local")), words(toldSetV2("local"))]);
  for (let i = 0; i < 3; i += 1) {
    clock += DAY;
    await rounds(a, b);
  }
  expect(reviseTold(a.store)).toBeNull();
  update(b);
  await rounds(a, b);
  expect([notes(a), notes(b)]).toEqual([words(toldSet("local")), words(toldSet("local"))]);
  expect([a, b].map((c) => c.store.getMeta(TOLD_SET_KEY))).toEqual([TOLD_SET_VERSION, TOLD_SET_VERSION]);
  expect(await entries()).toBe(was);
  expect(a.store.syncRead((t) => t.db.get("SELECT 1 FROM sync_state WHERE key = 'gapSince'"))).toBeUndefined();
});

test("all rows are read again after the update: a starter still goes nowhere", async () => {
  update(a);
  const { drafts, left } = readRows(a.store, { computer: "cmp_a", heldBack: () => null });
  const told = new Set(a.store.toldIds());
  expect(drafts.filter((d) => JSON.stringify(d).includes("Told: "))).toEqual([]);
  expect([...left].filter((l) => told.has(l.id)).length).toBe(told.size);
});

// What a person does with one, through the memory server, and what the other computer has then.
const which = (c: Computer, title: string): string => c.store.toldIds().find((x) => c.store.row(x)?.title === title) as string;
const waits = (c: Computer): number => c.store.syncRead((t) => t.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM sync_aside"))?.n ?? -1;
const live = (c: Computer): string[] => c.store.list({ type: "memory", archived: false }).map((m) => c.store.row(m)?.body ?? "").sort();
const TAKE = "Told: how I use my memory well";
const said = (who: string): string => `${toldSet("local").find((m) => m.title === TAKE)?.body ?? ""} ${who} wants it said in the kitchen.`;
async function correct(c: Computer, who: string, id = which(c, TAKE)): Promise<string> {
  await c.server.call("recall", { ids: [id] });
  const r = await c.remember({ text: said(who), updates: id, how: "corrected" });
  expect((r["settled"] as { ok?: boolean }).ok).toBe(true);
  return r["id"] as string;
}
async function remove(c: Computer, id: string): Promise<void> {
  await c.server.call("recall", { ids: [id] });
  c.now += 1_000;
  expect(((await c.server.call("remember", { remove: { id } })).structuredContent["remove"] as { ok?: boolean }).ok).not.toBe(false);
  expect(c.store.holdState(id)).not.toBeNull();
}

test("one the person corrected takes the place of the other's untouched one, and an update on either side changes nothing of it", async () => {
  await rounds(a, b);
  await correct(a, "Odile");
  await rounds(a, b);
  expect(live(b)).toEqual(live(a));
  expect(live(b).filter((t) => t.includes("Odile")).length).toBe(1);
  expect(live(b).length).toBe(toldSetV2("local").length);
  expect([waits(a), waits(b)]).toEqual([0, 0]);
  update(a);
  await rounds(a, b);
  update(b);
  await rounds(a, b);
  expect(live(b)).toEqual(live(a));
});

test("the other was updated first, so its own says other words: still the same starter", async () => {
  update(b);
  const id = which(a, changed.title);
  await a.server.call("recall", { ids: [id] });
  await a.remember({ text: `${changed.body} Odile keeps the kiln book.`, updates: id, how: "corrected" });
  await rounds(a, b);
  expect(live(b).filter((t) => t.includes("Odile")).length).toBe(1);
  expect(b.store.row(which(b, changed.title))?.archived).toBe(1);
  expect(waits(b)).toBe(0);
});

test("corrected on both: both wordings stand on both, and which is right is one question", async () => {
  await rounds(a, b);
  await correct(a, "Odile");
  await correct(b, "Bram");
  await rounds(a, b, a);
  expect(live(a)).toEqual(live(b));
  expect(live(a).filter((t) => /Odile|Bram/.test(t)).length).toBe(2);
  // As for any memory corrected on two computers (`handlers/two-kept.ts`).
  const asked = [a, b].map((c) => c.store.contradictions({ state: "unsettled" }).map((p) => [p.id, ...[p.a, p.b].map((x) => c.store.row(x)?.body).sort()]));
  expect(asked[0]?.map(([, ...both]) => both)).toEqual([[said("Bram"), said("Odile")].sort()]);
  expect(asked[1]).toEqual(asked[0]);
  expect([which(a, TAKE), which(b, TAKE)].map((x, i) => [a, b][i]?.store.row(x)?.archived)).toEqual([1, 1]);
  expect([waits(a), waits(b)]).toEqual([0, 0]);
});

test("one let go of on A is let go of on B; one B corrected stays", async () => {
  await rounds(a, b);
  const [x, other] = [which(a, TAKE), a.store.toldIds().find((i) => i !== which(a, TAKE)) as string];
  await correct(b, "Bram");
  a.did(() => a.store.archive(x, "let-go"));
  a.did(() => a.store.archive(other, "let-go"));
  await rounds(a, b, a);
  expect(live(b)).toEqual(live(a));
  expect(live(b).filter((t) => t.includes("Bram")).length).toBe(1);
  expect(live(b).length).toBe(toldSetV2("local").length - 1);
  expect([waits(a), waits(b)]).toEqual([0, 0]);
});

test("one deleted on A: the other's goes dark with it, comes back with an undo, and is erased with it; a corrected one stays", async () => {
  await rounds(a, b);
  const [x, y] = [which(a, TAKE), which(b, TAKE)];
  await remove(a, x);
  await rounds(a, b);
  expect(b.store.holdState(y)).not.toBeNull();
  await a.server.call("remember", { remove: { id: x, undo: true } });
  await rounds(a, b);
  expect([a.store.holdState(x), b.store.holdState(y)]).toEqual([null, null]);
  expect(live(b)).toEqual(live(a));
  await correct(b, "Bram");
  await remove(a, x);
  await rounds(a, b);
  clock += 2 * DAY;
  for (const c of [a, b]) c.now = clock;
  for (const c of [a, b, a, b]) expect((await syncRound(c.store, () => log, { between: () => void sweepHeldRemovals(c.store, { now: clock }) })).stopped).toBeNull();
  expect([a.store.isErased(x), b.store.isErased(y)]).toEqual([true, true]);
  // What came for it while it was dark is cleared once it is gone.
  await rounds(a, b);
  expect(live(b).filter((t) => t.includes("Bram")).length).toBe(1);
  expect([waits(a), waits(b)]).toEqual([0, 0]);
});

test("a tag and a use of one reach the other's own; each goes once, whatever is done next", async () => {
  await rounds(a, b);
  const was = await entries();
  const x = which(a, TAKE);
  a.did(() => a.store.tagMemory(x, ["kiln"], "session"));
  a.did(() => a.store.tagMemory(x, ["garden"], "session"));
  const day = b.store.row(which(b, TAKE))?.last_used_day ?? 0;
  for (const c of [a, b]) c.store.advanceClock(c.store.today());
  clock += DAY;
  a.now = clock;
  a.store.reinforce(x, a.store.livedDay() + 1, "referenced", { session: "x" });
  await rounds(a, b);
  expect(b.store.syncRead((t) => t.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM sync_uses WHERE memory_id = ?", which(b, TAKE)))?.n).toBe(1);
  expect(b.store.row(which(b, TAKE))?.last_used_day).toBeGreaterThanOrEqual(day);
  expect(b.store.tagsOf(which(b, TAKE)).map((t) => t.tag).sort()).toEqual(["garden", "kiln"]);
  expect(await entries()).toBe(was + 4);
  expect(notes(b)).toEqual(notes(a));
  expect([waits(a), waits(b)]).toEqual([0, 0]);
});

test("a store that hasn't that starter: nothing waits, none turns up there, and the person's own words come", async () => {
  const c = await computer(root, "c", log, clock);
  c.store.fenceWith(() => false);
  a.did(() => a.store.archive(which(a, changed.title), "let-go"));
  await correct(a, "Odile");
  await rounds(a, c);
  expect(live(c)).toEqual([said("Odile")]);
  expect(waits(c)).toBe(0);
  c.server.counterpart.close();
});

test("one with other words of its own, written in place: an untouched one's let-go leaves it, and both changed is two wordings of one memory", async () => {
  const [x, y] = [which(a, TAKE), which(b, TAKE)];
  b.did(() => b.store.revise(y, { body: "Told, not lived: Bram wrote this here.", reason: "correction" }));
  a.did(() => a.store.archive(x, "let-go"));
  await rounds(a, b);
  expect(b.store.row(y)?.archived).toBe(0);
  expect(waits(b)).toBe(0);
  const [p, q] = [which(a, changed.title), which(b, changed.title)];
  a.did(() => a.store.revise(p, { body: "Told, not lived: Odile has the first word.", reason: "correction" }));
  await rounds(a, b);
  expect(b.store.row(q)?.body).toBe("Told, not lived: Odile has the first word.");
  expect(live(b).filter((t) => t.includes("Odile")).length).toBe(1);
  b.did(() => b.store.revise(q, { body: "Told, not lived: Bram has the second.", reason: "correction" }));
  await rounds(a, b, a);
  expect(a.store.row(p)?.body).toBe("Told, not lived: Bram has the second.");
  a.did(() => a.store.archive(p, "let-go"));
  await rounds(a, b);
  expect(b.store.row(q)?.archived).toBe(1);
  expect([waits(a), waits(b)]).toEqual([0, 0]);
});

test("done before sync was on, and told by reading all rows: the same", async () => {
  const [c, d] = [await computer(root, "c", log, clock, { keep: true }), await computer(root, "d", log, clock, { keep: true })];
  for (const s of [c, d]) {
    s.store.fenceWith(() => false);
    plantV2(s.store, "local");
  }
  await correct(c, "Odile");
  c.did(() => c.store.archive(which(c, changed.title), "let-go"));
  const { drafts } = readRows(c.store, { computer: "cmp_c", heldBack: () => null });
  const wire = drafts.map((x) => envelope(x, "cmp_c", clock));
  const own = new FakeLog(() => clock);
  const id = (await own.identity()).log;
  expect((await own.append(id, wire)).ok).toBe(true);
  d.store.syncStep((t) => {
    t.turnOn();
    t.follow(id);
  });
  for (let i = 0; i < 2; i += 1) expect((await syncRound(d.store, () => own)).stopped).toBeNull();
  expect(live(d)).toEqual(live(c));
  expect(waits(d)).toBe(0);
  for (const s of [c, d]) s.server.counterpart.close();
});

test("an update that only changed whose words they are is nobody's change: none of them goes", () => {
  reviseTold(a.store);
  reviseTold(a.store, "hosted");
  const { drafts } = readRows(a.store, { computer: "cmp_a", heldBack: () => null });
  expect(drafts.filter((d) => JSON.stringify(d).includes("Told: "))).toEqual([]);
});

for (const [one, other] of [["local", "local"], ["local", "hosted"], ["hosted", "local"]] as const) {
  test(`each of them, let go of in a ${one} store: gone in a ${other} one, whatever it is called there, and nothing waits or is refused`, async () => {
    const stores: Computer[] = [];
    for (const [name, surface] of [["p", one], ["q", other]] as const) {
      const c = await computer(root, name, log, clock);
      c.store.fenceWith(() => false);
      (name === "p" ? plantV2 : plantTold)(c.store, surface);
      stores.push(c);
    }
    const [p, q] = stores as [Computer, Computer];
    const all = p.store.toldIds();
    expect(all.length).toBe(toldSet(one).length);
    for (const [i, id] of all.entries()) {
      p.did(() => p.store.archive(id, "let-go"));
      for (let n = 0; n < 2; n += 1) for (const c of [p, q]) expect((await syncRound(c.store, () => log)).stopped).toBeNull();
      expect(live(q).length).toBe(all.length - i - 1);
    }
    expect([waits(p), waits(q)]).toEqual([0, 0]);
    expect(p.store.syncRead((t) => t.db.all("SELECT reason FROM sync_queue WHERE state = 'refused'"))).toEqual([]);
    for (const c of stores) c.server.counterpart.close();
  });
}

test("the entry that says which starter it is goes again under another id, or to one updated since: still nobody's change", async () => {
  update(b);
  const id = which(a, changed.title);
  a.did(() => a.store.tagMemory(id, ["kiln"], "session"));
  a.store.syncStep((t) => {
    for (const r of t.unsent(100)) {
      const e = JSON.parse(r.action) as AnyAction;
      if (e.kind === "save") t.db.run("UPDATE sync_queue SET action_id = ?, action = ? WHERE action_id = ?", "act_0123456789abcdef0123456789abcdef", JSON.stringify({ ...e, id: "act_0123456789abcdef0123456789abcdef" }), r.action_id);
    }
  });
  await rounds(a, b);
  expect(notes(b)).toEqual(words(toldSet("local")));
  expect(b.store.tagsOf(which(b, changed.title)).map((t) => t.tag)).toEqual(["kiln"]);
});

test("one in A's words on both, deleted on B: gone on A as well", async () => {
  const [x, y] = [which(a, TAKE), which(b, TAKE)];
  a.did(() => a.store.revise(x, { body: "Told, not lived: the zanzikiln is Odile's.", reason: "correction" }));
  await rounds(a, b);
  expect(live(b)).toEqual(live(a));
  await remove(b, y);
  await rounds(b, a);
  expect(a.store.holdState(x)).not.toBeNull();
  clock += 2 * DAY;
  for (const c of [a, b]) c.now = clock;
  for (const c of [b, a, b, a]) expect((await syncRound(c.store, () => log, { between: () => void sweepHeldRemovals(c.store, { now: clock }) })).stopped).toBeNull();
  expect([a.store.isErased(x), b.store.isErased(y)]).toEqual([true, true]);
  expect(live(b)).toEqual(live(a));
  await rounds(a, b);
  expect([waits(a), waits(b)]).toEqual([0, 0]);
});

test("one written over in place and erased: no print of its words is left", async () => {
  const id = which(a, TAKE);
  a.did(() => a.store.revise(id, { body: "Told, not lived: the zanzikiln is Odile's.", reason: "correction" }));
  const print = a.store.row(id)?.content_hash as string;
  await rounds(a, b);
  await remove(a, id);
  await rounds(a, b);
  clock += 2 * DAY;
  for (const c of [a, b]) c.now = clock;
  for (const c of [a, b, a, b]) expect((await syncRound(c.store, () => log, { between: () => void sweepHeldRemovals(c.store, { now: clock }) })).stopped).toBeNull();
  expect(a.store.isErased(id)).toBe(true);
  for (const c of [a, b]) expect(JSON.stringify(c.store.syncRead((t) => t.db.all("SELECT key, value FROM sync_state")))).not.toContain(print);
  expect([live(a), live(b)].flat().filter((t) => t.includes("zanzikiln"))).toEqual([]);
});

test("done between turning sync on and the first round, which reads all rows twice: a tag, a let-go, a correction and a delete all arrive", async () => {
  await b.remember({ text: "Bram sweeps the bakehouse on Mondays." });
  await rounds(b);
  const c = await computer(root, "c", log, clock);
  c.store.fenceWith(() => false);
  plantV2(c.store, "local");
  c.store.syncStep((t) => t.set("round.rowsOwed", "new"));
  const titles = [TAKE, changed.title, ...c.store.toldIds().map((x) => c.store.row(x)?.title ?? "").filter((t) => t !== TAKE && t !== changed.title)];
  const [x, y, z, w] = titles as [string, string, string, string];
  await correct(c, "Odile", which(c, x));
  c.did(() => c.store.archive(which(c, y), "let-go"));
  c.did(() => c.store.tagMemory(which(c, z), ["kiln"], "session"));
  const [cw, bw] = [which(c, w), which(b, w)];
  await remove(c, cw);
  for (let i = 0; i < 3; i += 1) for (const m of [c, b]) expect((await syncRound(m.store, () => log)).stopped).toBeNull();
  expect(live(b)).toEqual(live(c));
  expect(live(b).filter((t) => t.includes("Odile")).length).toBe(1);
  expect(b.store.tagsOf(which(b, z)).map((t) => t.tag)).toEqual(["kiln"]);
  expect([b.store.holdState(bw) !== null, waits(b), waits(c)]).toEqual([true, 0, 0]);
  clock += 2 * DAY;
  for (const m of [b, c]) m.now = clock;
  for (const m of [c, b, c, b]) expect((await syncRound(m.store, () => log, { between: () => void sweepHeldRemovals(m.store, { now: clock }) })).stopped).toBeNull();
  expect([c.store.isErased(cw), b.store.isErased(bw)]).toEqual([true, true]);
  c.server.counterpart.close();
});

const erases = async (...cs: Computer[]): Promise<void> => {
  clock += 2 * DAY;
  for (const c of [a, b, ...cs]) c.now = clock;
  for (const c of [...cs, ...cs, ...cs]) expect((await syncRound(c.store, () => log, { between: () => void sweepHeldRemovals(c.store, { now: clock }) })).stopped).toBeNull();
};
for (const did of ["nothing", "a tag", "other words"] as const) {
  test(`deleted and erased on A, where it had ${did} on it, while B was off: gone on B too, and on one that joins after`, async () => {
    await rounds(a, b);
    const [x, y] = [which(a, TAKE), which(b, TAKE)];
    if (did === "a tag") a.did(() => a.store.tagMemory(x, ["kiln"], "session"));
    if (did === "other words") a.did(() => a.store.revise(x, { body: "Told, not lived: the zanzikiln is Odile's.", reason: "correction" }));
    await rounds(a);
    await remove(a, x);
    await rounds(a);
    await erases(a);
    expect(a.store.isErased(x)).toBe(true);
    b.did(() => b.store.tagMemory(y, ["garden"], "session"));
    const c = await computer(root, "c", log, clock);
    c.store.fenceWith(() => false);
    plantV2(c.store, "local");
    const z = which(c, TAKE);
    await erases(b, c, a);
    await erases(b, c, a);
    expect([b.store.isErased(y), c.store.isErased(z)]).toEqual([true, true]);
    for (const other of [b, c]) expect(live(other)).toEqual(live(a));
    expect([waits(a), waits(b), waits(c)]).toEqual([0, 0, 0]);
    c.server.counterpart.close();
  });
}

test("deleted and erased on A, and B had put it in its person's words before it heard: those stay there, and come to A", async () => {
  await rounds(a, b);
  const [x, y] = [which(a, TAKE), which(b, TAKE)];
  await remove(a, x);
  await rounds(a);
  await erases(a);
  expect(a.store.isErased(x)).toBe(true);
  b.did(() => b.store.revise(y, { body: "Told, not lived: the zanzikiln is Bram's.", reason: "correction" }));
  await erases(b, a);
  for (const c of [a, b]) expect(live(c).filter((t) => t.includes("zanzikiln")).length).toBe(1);
  expect(live(a)).toEqual(live(b));
  expect([waits(a), waits(b)]).toEqual([0, 0]);
  await remove(b, y);
  await rounds(b, a);
  await erases(b, a);
  expect([live(a), live(b)].flat().filter((t) => t.includes("zanzikiln"))).toEqual([]);
});

for (const [one, other] of [["local", "local"], ["demo", "demo"], ["demo", "hosted"], ["hosted", "local"]] as const) {
  test(`each given only another title in a ${one} store: the ${other} one's own has it too, or it comes as one more where there is none, and a tag on the others changes no word`, async () => {
    let missing = 0;
    for (const { title } of toldSet(one)) {
      const its = new FakeLog(() => clock);
      const [p, q] = [await computer(root, `p-${title}`.replaceAll(/\W/g, "-"), its, clock), await computer(root, `q-${title}`.replaceAll(/\W/g, "-"), its, clock)];
      for (const [c, surface] of [[p, one], [q, other]] as const) {
        c.store.fenceWith(() => false);
        plantTold(c.store, surface);
      }
      const was = notes(q);
      const there = q.store.toldIds().some((id) => nameOf([q.store.row(id)?.title ?? null]) === nameOf([title]));
      const first = which(p, title);
      p.did(() => p.store.revise(first, { title: "What Odile calls it", reason: "correction" }));
      for (const id of p.store.toldIds()) if (id !== first) p.did(() => p.store.tagMemory(id, ["kiln"], "session"));
      for (let n = 0; n < 2; n += 1) for (const c of [p, q]) expect((await syncRound(c.store, () => its)).stopped).toBeNull();
      const now = notes(q);
      expect([title, now.filter((t) => t.startsWith("What Odile calls it|")).length, now.length]).toEqual([title, 1, was.length + (there ? 0 : 1)]);
      expect([title, now.filter((t) => was.includes(t)).length]).toEqual([title, was.length - (there ? 1 : 0)]);
      expect([title, waits(p), waits(q)]).toEqual([title, 0, 0]);
      missing += there ? 0 : 1;
      for (const c of [p, q]) c.server.counterpart.close();
    }
    // Hosted has none of the four that only the demo has.
    expect(missing).toBe(one === "demo" && other === "hosted" ? 4 : 0);
  }, 30_000);
}
