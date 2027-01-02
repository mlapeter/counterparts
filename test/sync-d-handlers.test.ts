/**
 * What another computer did lands here (`core/sync/handlers/`, builder D): on
 * real stores, with memories written through the memory server's own `remember`.
 * Invented text only. Hermetic: fresh folders per test, no network.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { supersede, undo } from "../src/core/reconsolidation.js";
import { MAX_LANDED, applyIncoming, retryAside } from "../src/core/sync/apply.js";
import { asWritten } from "../src/core/sync/as-written.js";
import { FakeLog } from "../src/core/sync/fake-log.js";
import type { Action, ActionDraft, AnyAction, Ref } from "../src/core/sync/types.js";
import { computer, picture, plain } from "./sync-d-fixture.js";
import type { Computer } from "./sync-d-fixture.js";

const NOON = Date.UTC(2026, 11, 1, 12);
const HOUR = 3_600_000;
let root: string;
let log: FakeLog;
let open: Computer[];
let priorEnv: string | undefined;

beforeEach(() => {
  priorEnv = process.env["COUNTERPARTS_DATA_DIR"];
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-d-"));
  process.env["COUNTERPARTS_DATA_DIR"] = join(root, "never");
  log = new FakeLog(() => Math.max(NOON, ...open.map((c) => c.now)));
  open = [];
});
afterEach(() => {
  for (const c of open) c.server.counterpart.close();
  if (priorEnv === undefined) delete process.env["COUNTERPARTS_DATA_DIR"];
  else process.env["COUNTERPARTS_DATA_DIR"] = priorEnv;
  rmSync(root, { recursive: true, force: true });
});

async function add(name: string, now = NOON): Promise<Computer> {
  const c = await computer(root, name, log, now);
  open.push(c);
  return c;
}

/** `remember`, and the save that tells of it, until the door records its own. */
async function save(c: Computer, args: Record<string, unknown>): Promise<Ref> {
  const had = new Set((c.store.syncRead((t) => t.unsent(10_000)) ?? []).map((q) => q.action_id));
  const id = String((await c.remember(args))["id"]);
  const recorded = (c.store.syncRead((t) => t.unsent(10_000)) ?? []).some((q) => !had.has(q.action_id) && q.kind === "save");
  if (!recorded) c.did(() => id, () => [{ kind: "save", at: c.store.row(id)!.created_at!, payload: { memory: asWritten(c.store, id)! } }]);
  return id;
}
function correct(c: Computer, id: Ref, body: string): void {
  const saw = c.store.row(id)!.content_hash;
  c.did(() => c.store.revise(id, { body, reason: "corrected" }), () => [{ kind: "revise", payload: { id, saw, body, model: null, reason: "corrected" } }]);
}
function replace(c: Computer, old: Ref, by: Ref): void {
  const saw = c.store.row(old)!.content_hash;
  c.did(() => c.store.supersedeInto(old, by, "supersede"), () => [{ kind: "supersede", payload: { old, by, saw, reason: "supersede" } }]);
}
/** Everyone sends and reads, in the order given, until nothing is left. */
async function meet(...who: Computer[]): Promise<void> {
  for (const c of who) {
    await c.send();
    await c.receive();
  }
  for (const c of who) await c.receive();
}
const clashes = (c: Computer): string[] => (c.store.syncRead((t) => t.clashes()) ?? []).map((x) => x.what);
const unlanded = (c: Computer): unknown[] => (c.store.syncRead((t) => [...t.aside(), ...t.waiting()]) ?? []).map((x) => [x.kind, x.state, x.reason]);
const body = (c: Computer, id: Ref): string => c.store.readProse(id).body;
/** What is kept of a memory's earlier words. */
const kept = (c: Computer, id: Ref): string[] => c.store.versions(id).map((v) => v.body);

describe("a save", () => {
  test("arrives with everything the writer put on it, and twice is once", async () => {
    const [a, b] = [await add("a"), await add("b", NOON + 5 * HOUR)];
    const id = await save(a, {
      title: "The kiln and the landlord",
      text: "The glaze kiln needs a new flue; the landlord said yes in writing on Tuesday.",
      occurred_on: "2026-11-24",
      status: "done",
      tags: ["pottery", "landlord"],
      feelings: [
        { whose: "self", core: "happy", emotion: "relieved", strength: 0.6, carried_by: "a yes after three weeks", beneath: 1 },
        { whose: "owner", core: "uneasy", emotion: "worried", strength: 0.4, carried_by: "the cost of the flue" },
      ],
    });
    const sent = asWritten(a.store, id)!;
    expect(sent.feelings).toHaveLength(2);
    expect(sent.tags.length).toBeGreaterThan(0);
    await meet(a, b);
    expect(unlanded(b)).toEqual([]);
    expect(plain(asWritten(b.store, id))).toEqual(plain(sent));
    expect(b.store.row(id)!.created_at).toBe(a.store.row(id)!.created_at);
    expect(b.store.readProse(id).meta["fromComputer"]).toBe(a.store.syncRead((t) => t.computer()));
    // Found by its words, as one saved here is.
    expect(b.store.search("glaze kiln flue").map((h) => h.id)).toContain(id);
    const before = picture(b);
    b.store.syncStep((t) => { t.set("cursor", "0"); });
    expect((await b.receive())[0]!.counts).toMatchObject({ applied: 0, already: 2 });
    expect(picture(b)).toEqual(before);
  });

  test("its earlier words and its strength come with it when two lived stores first meet", async () => {
    const [a, b] = [await add("a"), await add("b")];
    const id = await save(a, { title: "Ferry", text: "The ferry leaves at seven on weekdays." });
    const m = asWritten(a.store, id)!;
    const was = { reason: "corrected", title: "Boat", body: "The ferry leaves at six on weekdays.", meta: { old: 1 }, learnedOn: m.learnedOn, happenedOn: null, eventDate: null, occurredOn: null, saidBy: null, status: null, model: null, writtenAt: NOON - HOUR, archivedAt: NOON - 60_000 };
    const memory = { ...m, id: "mem_lived" };
    a.did(() => 0, () => [{ kind: "save", at: NOON - HOUR, payload: { memory, earlier: [was], strength: { uses: 4, reinforcedDays: 3, consolidated: true, promotedIdentity: false, protected: false, legacy: false, fade: 0.5, lastUsedOn: null } } }]);
    await meet(a, b);
    expect(unlanded(b)).toEqual([]);
    expect(plain(asWritten(b.store, "mem_lived"))).toEqual(plain(memory));
    expect(b.store.versions("mem_lived").map((v) => [v.title, v.body, v.archived_at])).toEqual([["Boat", "The ferry leaves at six on weekdays.", NOON - 60_000]]);
    expect(b.store.physicsOf("mem_lived")).toMatchObject({ uses: 4, reinforcedDays: 3, consolidated: true, fade: 0.5 });
    // A correction from before those words were written loses to them.
    b.did(() => 0, () => []);
    a.did(() => 0, () => [{ kind: "revise", at: NOON - 120_000, payload: { id: "mem_lived", saw: "0", body: "The ferry leaves at five.", model: null, reason: "corrected" } }]);
    await meet(a, b);
    expect(body(b, "mem_lived")).toBe("The ferry leaves at seven on weekdays.");
  });

  test("an id inside what it carries is called what it is called here", async () => {
    const [a, b] = [await add("a"), await add("b")];
    const id = await save(a, { text: "Barnaby mends boilers and nothing else." });
    b.store.syncStep((t) => t.join("sch_theirs", "sch_ours", "same-name", NOON));
    const memory = { ...asWritten(a.store, id)!, id: "mem_belief", meta: { entityId: "sch_theirs", sources: ["mem_x", "sch_theirs"] } };
    a.did(() => 0, () => [{ kind: "save", payload: { memory } }]);
    await meet(a, b);
    expect(b.store.readProse("mem_belief").meta).toMatchObject({ entityId: "sch_ours", sources: ["mem_x", "sch_ours"] });
  });

  test("a folder on this computer is found by its project, and a path never arrives", async () => {
    const [a, b, c] = [await add("a"), await add("b"), await add("c")];
    a.store.syncStep((t) => t.setAddress("/work/a", "github.com/someone/kiln", NOON));
    b.store.syncStep((t) => t.setAddress("/elsewhere/kiln", "github.com/someone/kiln", NOON));
    const id = await save(a, { text: "The kiln repo builds with one command." });
    expect(a.store.row(id)!.origin_scope).toBe("/work/a");
    await meet(a, b, c);
    expect(b.store.row(id)!.origin_scope).toBe("/elsewhere/kiln");
    expect(c.store.row(id)!.origin_scope).toBeNull();
    expect(c.store.readProse(id).meta["projectAddress"]).toBe("github.com/someone/kiln");
    for (const x of [b, c]) expect(JSON.stringify(x.store.row(id))).not.toContain("/work/a");
  });
});

describe("two corrections of one memory", () => {
  for (const order of ["a first", "b first"] as const) {
    test(`the later stands on every computer and the other is kept (${order})`, async () => {
      const [a, b] = [await add("a"), await add("b")];
      const id = await save(a, { title: "Gate", text: "The gate code is on the blue card." });
      await meet(a, b);
      a.now = NOON + 1 * HOUR;
      correct(a, id, "The gate code is on the green card.");
      b.now = NOON + 2 * HOUR;
      correct(b, id, "The gate code is on the red card.");
      b.did(() => b.store.revise(id, { title: "Garden gate", reason: "corrected" }), () => [{ kind: "revise", payload: { id, saw: b.store.row(id)!.content_hash, title: "Garden gate", model: null, reason: "corrected" } }]);
      await (order === "a first" ? meet(a, b) : meet(b, a));
      const c = await add("c", NOON + 3 * HOUR);
      await c.receive();
      for (const x of [a, b, c]) {
        expect([x.name, body(x, id), x.store.row(id)!.title]).toEqual([x.name, "The gate code is on the red card.", "Garden gate"]);
        expect(kept(x, id)).toContain("The gate code is on the green card.");
        expect(clashes(x)).toContain("two-corrections");
        expect(unlanded(x)).toEqual([]);
      }
      expect(picture(b)).toEqual(picture(a));
      expect(picture(c)).toEqual(picture(a));
    });
  }

  test("two that touch different things both hold, with nothing to tell", async () => {
    const [a, b] = [await add("a"), await add("b")];
    const id = await save(a, { title: "Gate", text: "The gate code is on the blue card." });
    await meet(a, b);
    const saw = a.store.row(id)!.content_hash;
    b.now += HOUR;
    b.did(() => b.store.revise(id, { eventDate: "2027-03-02", reason: "moved" }), () => [{ kind: "revise", payload: { id, saw, eventDate: "2027-03-02", model: null, reason: "moved" } }]);
    a.now += 2 * HOUR;
    a.did(() => a.store.revise(id, { title: "Side gate", reason: "corrected" }), () => [{ kind: "revise", payload: { id, saw, title: "Side gate", model: null, reason: "corrected" } }]);
    await meet(a, b);
    for (const x of [a, b]) {
      expect([x.store.row(id)!.title, x.store.row(id)!.event_date]).toEqual(["Side gate", "2027-03-02"]);
      expect(clashes(x)).toEqual([]);
    }
  });

  test("one made after reading the other stands, though its computer's clock is behind", async () => {
    const [a, b] = [await add("a", NOON + 10 * HOUR), await add("b")];
    const id = await save(a, { text: "The boiler is serviced in May." });
    correct(a, id, "The boiler is serviced in June.");
    await meet(a, b);
    correct(b, id, "The boiler is serviced in July.");
    await meet(b, a);
    const c = await add("c");
    await c.receive();
    for (const x of [a, b, c]) expect([x.name, body(x, id)]).toEqual([x.name, "The boiler is serviced in July."]);
    expect(clashes(a)).toEqual([]);
  });
});

describe("a memory replaced, and one put away", () => {
  test("a replacement lands once and points where it did; an archive lands once", async () => {
    const [a, b] = [await add("a"), await add("b")];
    const old = await save(a, { text: "The plumber is called Ottoline." });
    const next = await save(a, { text: "The new plumber is Barnaby, since spring." });
    const gone = await save(a, { text: "The shed key is on the hook by the door." });
    replace(a, old, next);
    a.did(() => a.store.archive(gone, "corrected"), () => [{ kind: "archive", payload: { id: gone, reason: "corrected" } }]);
    await meet(a, b);
    expect(b.store.resolve(old)).toBe(next);
    expect(b.store.row(gone)).toMatchObject({ archived: 1, archived_reason: "corrected" });
    expect(b.store.search("shed key hook").map((h) => h.id)).not.toContain(gone);
    expect(picture(b)).toEqual(picture(a));
  });

  describe("taken back, and what it takes back is late", () => {
    const pair = async (a: Computer): Promise<[Ref, Ref]> => [
      await save(a, { text: "The garden gate by the road is painted green." }),
      await save(a, { text: "The garden gate by the road was painted blue on Monday morning." }),
    ];
    const over = (c: Computer, old: Ref, by: Ref): unknown => c.did(() => c.store.supersedeInto(old, by, "supersede"));
    const back = (c: Computer, old: Ref): unknown => c.did(() => c.store.restoreSuperseded(old, "supersede"));
    /** The log's entries with those `late` picks moved to the end, numbered as they then come, to `b`. */
    async function deliver(b: Computer, late: (a: AnyAction) => boolean): Promise<AnyAction[]> {
      const page = await log.read((await log.identity()).log, 0, 100);
      if (!page.ok) throw new Error(page.reason);
      const all = page.entries.map((e) => e.action as AnyAction);
      const order = [...all.filter((x) => !late(x)), ...all.filter(late)];
      const r = applyIncoming(b.store, { ...page, entries: order.map((action, i) => ({ seq: i + 1, receivedAt: NOON, action })) });
      expect(r.ok).toBe(true);
      return order;
    }
    const savesOf = (id: Ref) => (a: AnyAction): boolean => a.kind === "save" && (a as Action<"save">).payload?.memory.id === id;
    const at = (c: Computer, id: Ref): unknown[] => [c.store.row(id)?.archived, c.store.row(id)?.superseded_by];
    const outcomes = (c: Computer, kind: string, all: AnyAction[]): unknown[] =>
      all.filter((x) => x.kind === kind).map((x) => c.store.syncRead((t) => t.db.get<{ outcome: string }>("SELECT outcome FROM sync_applied WHERE action_id = ?", x.id)?.outcome));

    for (const [name, more, ends] of [
      ["replaced, undone", 0, "back"],
      ["replaced, undone, replaced again", 1, "replaced"],
      ["and undone again", 2, "back"],
    ] as const) {
      test(`the newer memory comes last: ${name}`, async () => {
        const [a, b] = [await add("a"), await add("b")];
        const [old, by] = await pair(a);
        over(a, old, by);
        back(a, old);
        if (more > 0) over(a, old, by);
        if (more > 1) back(a, old);
        await a.send();
        const all = await deliver(b, savesOf(by));
        expect([at(a, old), at(b, old)]).toEqual(Array(2).fill(ends === "back" ? [0, null] : [1, by]));
        expect(b.store.row(by)?.archived).toBe(0);
        expect(b.store.syncRead((t) => t.waiting().length)).toBe(0);
        // Why it was finished with is kept.
        expect(outcomes(b, "supersede", all)[0]).toBe("taken-back");
      });
    }

    test("only the replacement it names: another memory's in the same place goes on waiting, and lands", async () => {
      const [a, b] = [await add("a"), await add("b")];
      const [old, by] = await pair(a);
      const third = await save(a, { text: "The garden gate by the road was taken off its hinges for good." });
      over(a, old, by);
      back(a, old);
      over(a, old, third);
      await a.send();
      await deliver(b, (x) => savesOf(by)(x) || savesOf(third)(x));
      expect([at(a, old), at(b, old)]).toEqual([[1, third], [1, third]]);
    });

    test("the undo comes before the replacement does; and the same undo twice", async () => {
      const [a, b] = [await add("a"), await add("b")];
      const [old, by] = await pair(a);
      over(a, old, by);
      back(a, old);
      await a.send();
      const all = await deliver(b, (x) => x.kind === "supersede");
      expect([at(a, old), at(b, old)]).toEqual([[0, null], [0, null]]);
      const undo = all.find((x) => x.kind === "supersede.undo")!;
      const { log: id } = await log.identity();
      // The same entry again, and another that says the same.
      expect((await log.append(id, [undo, { ...undo, id: `act_${"e".repeat(32)}` }])).ok).toBe(true);
      await b.receive();
      expect(at(b, old)).toEqual([0, null]);
      // Made again after all that, it stands on both.
      over(a, old, by);
      await a.send();
      await b.receive();
      expect([at(a, old), at(b, old)]).toEqual([[1, by], [1, by]]);
    });

    test("more waits than one call lands: an undo stays behind what it takes back", async () => {
      const [a, b] = [await add("a"), await add("b")];
      const id = await save(a, { text: "The garden gate by the road is painted green." });
      const other = await save(a, { text: "The boathouse roof was mended with cedar shingles." });
      for (let i = 0; i < MAX_LANDED + 20; i += 1) a.did(() => a.store.reinforce(other, a.store.livedDay() + 1 + i, "referenced", { session: `s${String(i)}` }), () => [{ kind: "mark.about", payload: { id: other, about: "work", by: "owner", why: String(i) } }]);
      a.did(() => a.store.tagMemory(id, ["gate"], "writer"));
      a.did(() => a.store.untagMemory(id, ["gate"]));
      a.did(() => a.store.archive(id, "wrong"));
      a.did(() => a.store.restoreSuperseded(id, "wrong"));
      const queued = (a.store.syncRead((t) => t.unsent(10_000)) ?? []).map((q) => JSON.parse(q.action) as AnyAction);
      const saves = queued.filter((x) => x.kind === "save");
      const last = queued.slice(-3);
      // Everything about the two first, then the two, then what takes it back.
      const order = [...queued.filter((x) => !saves.includes(x) && !last.includes(x)), ...saves.reverse(), ...last];
      const { log: l } = await log.identity();
      b.store.syncStep((t) => t.follow(l));
      let r = applyIncoming(b.store, { ok: true, log: l, after: 0, through: order.length, more: false, head: order.length, entries: order.map((action, i) => ({ seq: i + 1, receivedAt: NOON, action })) });
      if (!r.ok) throw new Error(r.reason);
      expect(r.more).toBe(true);
      while (retryAside(b.store).length > 0);
      expect([at(a, id), at(b, id)]).toEqual([[0, null], [0, null]]);
      expect(b.store.tagsOf(id)).toEqual(a.store.tagsOf(id));
      expect(b.store.syncRead((t) => t.waiting().length)).toBe(0);
    });
  });

  test("taken back there and done again here, unheard of by each other: the last in the log stands on both", async () => {
    const [a, b] = [await add("a"), await add("b")];
    const old = await save(a, { text: "The garden gate by the road is painted green.", tags: ["gate"] });
    const by = await save(a, { text: "The garden gate by the road was painted blue on Monday morning." });
    const gone = await save(a, { text: "The boathouse roof was mended with cedar shingles." });
    a.did(() => a.store.supersedeInto(old, by, "supersede"));
    a.did(() => a.store.archive(gone, "wrong"));
    await meet(a, b);
    for (const c of [a, b]) {
      c.did(() => c.store.restoreSuperseded(old, "supersede"));
      c.did(() => c.store.restoreSuperseded(gone, "wrong"));
      c.did(() => c.store.untagMemory(old, ["gate"]));
    }
    // And again on b only.
    b.did(() => b.store.supersedeInto(old, by, "supersede"));
    b.did(() => b.store.archive(gone, "wrong"));
    b.did(() => b.store.tagMemory(old, ["gate"], "writer"));
    b.did(() => b.store.untagMemory(old, ["gate"]));
    await a.send();
    await b.receive();
    await b.send();
    await a.receive();
    await b.receive();
    for (const c of [a, b]) expect([c.name, c.store.row(old)?.superseded_by, c.store.row(gone)?.archived, c.store.tagsOf(old).map((t) => t.tag)]).toEqual([c.name, by, 1, []]);
    expect(picture(b)).toEqual(picture(a));
  });
  test("replaced on both: both new ones are kept, flagged as a pair, and the old one points at the later", async () => {
    const [a, b] = [await add("a"), await add("b")];
    const old = await save(a, { text: "The plumber is called Ottoline." });
    await meet(a, b);
    a.now += 1 * HOUR;
    const na = await save(a, { text: "The plumber now is Barnaby." });
    replace(a, old, na);
    b.now += 2 * HOUR;
    const nb = await save(b, { text: "The plumber now is Cornelius." });
    replace(b, old, nb);
    await meet(a, b);
    const c = await add("c", NOON + 4 * HOUR);
    await c.receive();
    const pair = a.store.contradictionBetween(na, nb)!;
    for (const x of [a, b, c]) {
      expect([x.name, x.store.resolve(old)]).toEqual([x.name, nb]);
      expect([na, nb].map((i) => x.store.row(i)!.archived)).toEqual([0, 0]);
      expect(x.store.contradictionBetween(na, nb)).toMatchObject({ id: pair.id, state: "unsettled" });
      // Only where the one that lost its place was made.
      expect([x.name, clashes(x)]).toEqual([x.name, x === a ? ["two-replacements"] : []]);
    }
    expect(picture(b)).toEqual(picture(a));
    expect(picture(c)).toEqual(picture(a));
  });

  test("corrected on one and replaced on the other: the same end either way, nothing lost", async () => {
    const [a, b] = [await add("a"), await add("b")];
    const old = await save(a, { text: "The plumber is called Ottoline." });
    await meet(a, b);
    const next = await save(a, { text: "The plumber now is Barnaby." });
    replace(a, old, next);
    b.now += HOUR;
    correct(b, old, "The plumber is called Ottilie.");
    await meet(a, b);
    for (const x of [a, b]) {
      expect(x.store.resolve(old)).toBe(next);
      expect(body(x, old)).toBe("The plumber is called Ottilie.");
      expect(clashes(x)).toEqual(["corrected-and-replaced"]);
      expect(x.store.search("Ottilie").map((h) => h.id)).not.toContain(old);
    }
    expect(picture(b)).toEqual(picture(a));
  });
});

describe("a row that a computer reads again, which hadn't heard of an undo", () => {
  /** As `merge/rows.ts` would tell it: a new id, and the instant it was done. */
  const row = (c: Computer, what: string): string => `mrg_${c.store.syncRead((t) => t.computer())!}_${what}`;

  const rowOf = (d: ActionDraft, first: { at: number; computer: string }): ActionDraft => ({ ...d, payload: { ...d.payload, first } }) as ActionDraft;

  for (const by of ["a replacement", "an archive"] as const) {
    test(`${by}: in recall on every computer, the one that sent it too; one made after the undo stands`, async () => {
      const [a, b, c] = [await add("a"), await add("b"), await add("c")];
      const old = await save(a, { text: "The ferry leaves at seven." });
      const next = await save(a, { text: "The ferry leaves at eight." });
      const went = (at: number) => (by === "an archive" ? ({ kind: "archive", at, payload: { id: old, reason: "supersede" } } as const) : ({ kind: "supersede", at, payload: { old, by: next, saw: a.store.row(old)!.content_hash, reason: "supersede" } } as const));
      const out = (x: Computer): void => (by === "an archive" ? x.store.archive(old, "supersede") : void x.store.supersedeInto(old, next, "supersede"));
      a.did(() => out(a), () => [went(a.now)]);
      const first = a.now;
      const named = { at: first, computer: a.store.syncRead((t) => t.computer())! };
      await meet(a, b, c);
      a.did(() => a.store.restoreSuperseded(old, "supersede"), () => [{ kind: "supersede.undo", payload: { old, by: by === "an archive" ? null : next, reason: "supersede", of: named } }]);
      await a.send();
      // Not read yet when its rows go.
      c.did(() => 0, () => [{ ...rowOf(went(first), named), id: row(c, "first") }]);
      await c.send();
      await meet(c, b, a);
      const live = (): boolean[] => [a, b, c].map((x) => x.store.row(old)!.archived === 0);
      expect(live()).toEqual([true, true, true]);

      b.now = a.now + HOUR;
      b.did(() => out(b), () => []);
      b.did(() => 0, () => [{ ...rowOf(went(b.now), { at: b.now, computer: b.store.syncRead((t) => t.computer())! }), id: row(b, "since") }]);
      await meet(b, a, c);
      expect(live()).toEqual([false, false, false]);
    });
  }

  test("a settle", async () => {
    const [a, b, c] = [await add("a"), await add("b"), await add("c")];
    const old = await save(a, { text: "The ferry leaves at seven." });
    const next = await save(a, { text: "The ferry leaves at eight." });
    a.did(() => supersede(a.store, { holds: next, over: old, how: "corrected", source: "settle", actor: "owner" }));
    const first = a.now;
    const named = { at: first, computer: a.store.syncRead((t) => t.computer())! };
    await meet(a, b, c);
    const pair = a.store.contradictionBetween(old, next)!;
    a.did(() => undo(a.store, { pair: pair.id, actor: "owner" }));
    await a.send();
    c.did(() => 0, () => [
      { kind: "settle", at: first, id: row(c, "settle"), payload: { pair: pair.id, a: pair.a, b: pair.b, how: "corrected", holds: next, over: old, actor: "owner", why: null, archived: true, first: named } },
      { kind: "archive", at: first, id: row(c, "archive"), payload: { id: old, reason: "corrected", first: named } },
    ]);
    await c.send();
    await meet(c, b, a);
    expect([a, b, c].map((x) => [x.store.row(old)!.archived, x.store.contradictionBetween(old, next)?.state === "settled"])).toEqual([[0, false], [0, false], [0, false]]);
  });
});

describe("order", () => {
  test("any order of arrival, each entry twice, ends the same", async () => {
    const a = await add("a");
    const id = await save(a, { title: "Gate", text: "The gate code is on the blue card." });
    correct(a, id, "The gate code is on the green card.");
    correct(a, id, "The gate code is on the red card.");
    const next = await save(a, { text: "There is no gate now, only a hedge." });
    replace(a, id, next);
    a.did(() => a.store.archive(next, "corrected"), () => [{ kind: "archive", payload: { id: next, reason: "corrected" } }]);
    const actions = (a.store.syncRead((t) => t.unsent()) ?? []).map((q) => JSON.parse(q.action) as { id: string });
    const want = picture(a);
    let n = 0;
    for (const order of [[0, 1, 2, 3, 4, 5], [5, 4, 3, 2, 1, 0], [2, 0, 4, 1, 3, 5], [3, 4, 5, 2, 1, 0]]) {
      log = new FakeLog(() => NOON);
      const x = await add(`x${String(n++)}`);
      const { log: l } = await log.identity();
      await log.append(l, order.map((i) => actions[i]) as never);
      await x.receive(1);
      x.store.syncStep((t) => t.set("cursor", "0"));
      await x.receive(3);
      expect([order, unlanded(x)]).toEqual([order, []]);
      expect(picture(x)).toEqual(want);
    }
  });
});

