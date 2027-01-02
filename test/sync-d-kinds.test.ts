/**
 * Every other kind another computer can send (`core/sync/handlers/`, builder D):
 * settles, journals, handoffs, reminders, cards, marks, uses, projects and
 * settings, with two sides acting apart. Real stores; invented text; hermetic.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { DATE_MOVED_TO_META, dateWasPatch } from "../src/core/prospective/index.js";
import { proposeSlot, supersede, undo, withdrawSlot } from "../src/core/reconsolidation.js";
import { applyIncoming } from "../src/core/sync/apply.js";
import { asWritten, feelingAsWritten, traitAsWritten } from "../src/core/sync/as-written.js";
import { FakeLog } from "../src/core/sync/fake-log.js";
import { Prospective } from "../src/core/prospective/index.js";
import type { Action, ActionDraft, AnyAction, Ref } from "../src/core/sync/types.js";
import { computer, picture } from "./sync-d-fixture.js";
import type { Computer } from "./sync-d-fixture.js";

const NOON = Date.UTC(2026, 11, 1, 12);
const HOUR = 3_600_000;
let root: string;
let log: FakeLog;
/** The account's own time, where a test sets it. */
let logNow: number | null;
let open: Computer[];
let a: Computer;
let b: Computer;

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-d-kinds-"));
  open = [];
  logNow = null;
  log = new FakeLog(() => logNow ?? Math.max(NOON, ...open.map((c) => c.now)));
  a = await add("a");
  b = await add("b");
});
afterEach(() => {
  for (const c of open) c.server.counterpart.close();
  rmSync(root, { recursive: true, force: true });
});
async function add(name: string, now = NOON): Promise<Computer> {
  const c = await computer(root, name, log, now);
  open.push(c);
  return c;
}
async function save(c: Computer, text: string, more: Record<string, unknown> = {}): Promise<Ref> {
  const had = (c.store.syncRead((t) => t.unsent(10_000)) ?? []).length;
  const id = String((await c.remember({ text, ...more }))["id"]);
  if (!(c.store.syncRead((t) => t.unsent(10_000)) ?? []).slice(had).some((q) => q.kind === "save")) tell(c, { kind: "save", at: c.store.row(id)!.created_at!, payload: { memory: asWritten(c.store, id)! } });
  return id;
}
const tell = (c: Computer, ...drafts: ActionDraft[]): void => c.did(() => undefined, () => drafts);
async function meet(...who: Computer[]): Promise<void> {
  for (const c of who) {
    await c.receive();
    await c.send();
  }
  for (const c of who) await c.receive();
}
const clashes = (c: Computer): string[] => (c.store.syncRead((t) => t.clashes()) ?? []).map((x) => x.what);
const unlanded = (c: Computer): unknown[] => (c.store.syncRead((t) => [...t.aside(), ...t.waiting()]) ?? []).map((x) => [x.kind, x.state, x.reason]);
/** A third that reads the log alone ends as the others did. */
async function third(): Promise<Computer> {
  const c = await add(`third${String(open.length)}`, NOON + 30 * HOUR);
  await c.receive(3);
  return c;
}

describe("settles", () => {
  const settle = (c: Computer, holds: Ref, over: Ref, how: "changed" | "corrected"): string =>
    c.did(
      () => {
        const pair = c.store.contradictionBetween(holds, over);
        const r = supersede(c.store, { holds, over, how, source: "settle", actor: "session", why: "said so", ...(pair === undefined ? {} : { pair }) });
        if (!r.ok) throw new Error(r.reason);
        return r.pair;
      },
      (pair) => [{ kind: "settle", payload: { pair, a: holds, b: over, how, holds, over, actor: "session", why: "said so", archived: how === "corrected" } }],
    );

  test("a correction by settle and its undo do here what they did there", async () => {
    const [x, y] = [await save(a, "The boat is moored at the north pier."), await save(a, "The boat is moored at the south pier.")];
    await meet(a, b);
    const pair = settle(a, y, x, "corrected");
    await meet(a, b);
    expect(b.store.row(x)).toMatchObject({ archived: 1, archived_reason: "corrected" });
    expect(b.store.contradictionBetween(x, y)).toMatchObject({ id: pair, state: "settled", how: "corrected", holds: y });
    a.did(() => undo(a.store, { pair, actor: "session", why: "wrong pier" }));
    await meet(a, b);
    expect(b.store.row(x)).toMatchObject({ archived: 0 });
    expect(unlanded(b)).toEqual([]);
    expect(picture(b)).toEqual(picture(a));
  });

  test("taken back on both and settled again on one, unheard of by each other: the new answer stands on both, whoever's comes first", async () => {
    for (const again of ["b", "a"]) {
      const [a, b] = [await add(`a-${again}`), await add(`b-${again}`)];
      const x = await save(a, `The boat leaves from the east pier on weekdays (${again}).`);
      const y = await save(a, `The boat leaves from the west pier on weekdays (${again}).`);
      await meet(a, b);
      const pair = settle(a, y, x, "corrected");
      await meet(a, b);
      for (const c of [a, b]) c.did(() => undo(c.store, { pair, actor: "session", why: "wrong pier" }));
      settle(again === "a" ? a : b, y, x, "corrected");
      // a's go first in the log, then b's.
      await a.send();
      await b.receive();
      await b.send();
      await a.receive();
      for (const c of [a, b]) expect([c.name, c.store.contradictionBetween(x, y)?.state, c.store.row(x)?.archived]).toEqual([c.name, "settled", 1]);
      expect([...unlanded(a), ...unlanded(b)]).toEqual([]);
    }
  });

  describe("settled both ways apart", () => {
    /** The pair on every computer, and who is told. */
    const ends = (cs: readonly Computer[], x: Ref, y: Ref) => cs.map((c) => [c.name.replace(/\d+$/, ""), c.store.contradictionBetween(x, y)?.holds, c.store.row(x)!.archived, c.store.row(y)!.archived, clashes(c)]);
    async function two(): Promise<{ a: Computer; b: Computer; x: Ref; y: Ref }> {
      const [a, b] = [await add("a"), await add("b")];
      const [x, y] = [await save(a, "The boat is moored at the north pier."), await save(a, "The boat is moored at the south pier.")];
      await meet(a, b);
      return { a, b, x, y };
    }

    for (const first of ["the later one", "the earlier one"]) {
      test(`the one given later stands everywhere, when ${first} is the first to arrive; only who gave the other is told, and can put it back`, async () => {
        const { a, b, x, y } = await two();
        b.now = a.now + 60_000;
        settle(a, y, x, "corrected");
        settle(b, x, y, "corrected");
        for (const c of first === "the later one" ? [b, a] : [a, b]) await c.send();
        await meet(a, b);
        const c = await third();
        expect(ends([a, b, c], x, y)).toEqual([["a", x, 0, 1, ["two-settles"]], ["b", x, 0, 1, []], ["third", x, 0, 1, []]]);
        // Put back where it was given: the other is taken back, and the answer it had beaten stands again.
        a.now = b.now + 60_000;
        a.did(() => undo(a.store, { pair: a.store.contradictionBetween(x, y)!.id, actor: "owner" }));
        await meet(a, b, c);
        expect(ends([a, b, c], x, y).map((e) => e.slice(0, 4))).toEqual([["a", y, 1, 0], ["b", y, 1, 0], ["third", y, 1, 0]]);
        for (const s of [a, b, c]) expect([...unlanded(s)]).toEqual([]);
      });
    }

    for (const late of [false, true]) {
      test(`what the person settled isn't replaced by a session, ${late ? "later" : "earlier"} or not`, async () => {
        const { a, b, x, y } = await two();
        b.now = a.now + (late ? 60_000 : -60_000);
        a.did(() => supersede(a.store, { holds: y, over: x, how: "corrected", source: "settle", actor: "owner" }));
        settle(b, x, y, "corrected");
        await meet(b, a, b);
        expect(ends([a, b], x, y)).toEqual([["a", y, 1, 0, []], ["b", y, 1, 0, ["two-settles"]]]);
      });
    }

    test("at one moment on both: the same one stands on all, and an undo takes back only the one it names", async () => {
      const { a, b, x, y } = await two();
      a.now = b.now = Math.max(a.now, b.now);
      const pairs = new Map([[a, settle(a, y, x, "corrected")], [b, settle(b, x, y, "corrected")]]);
      // Taken back on `a` before either has heard of the other.
      a.did(() => undo(a.store, { pair: pairs.get(a)!, actor: "owner" }));
      await meet(a, b);
      const c = await third();
      expect(ends([a, b, c], x, y)).toEqual([["a", x, 0, 1, []], ["b", x, 0, 1, []], ["third", x, 0, 1, []]]);
    });

    test("a clock that runs ahead doesn't win for ever: its answer counts from when the account took it", async () => {
      const { a, b, x, y } = await two();
      const right = Math.max(a.now, b.now);
      logNow = right + 1_000;
      a.now = right + 30 * 24 * HOUR;
      settle(a, y, x, "corrected");
      await a.send();
      logNow = right + HOUR;
      b.now = right + HOUR - 5_000;
      settle(b, x, y, "corrected");
      await meet(b, a);
      const c = await third();
      expect(ends([a, b, c], x, y).map((e) => e.slice(0, 4))).toEqual([["a", x, 0, 1], ["b", x, 0, 1], ["third", x, 0, 1]]);
    });

    test("an undo that doesn't say which, or names one nobody gave, changes nothing and is told", async () => {
      const { a, b, x, y } = await two();
      const pair = settle(a, y, x, "corrected");
      await meet(a, b);
      for (const of of [{}, { of: { at: a.now - 77, computer: "cmp_nobody0000000000" } }]) {
        tell(a, { kind: "settle.undo", payload: { pair, a: x, b: y, actor: "session", why: null, ...of } });
        await meet(a, b);
        expect(b.store.row(x)!.archived).toBe(1);
      }
      expect(clashes(b)).toEqual(["undo-unnamed", "undo-unknown"]);
    });
  });

  describe("a question nobody had settled, withdrawn", () => {
    const pairOn = (c: Computer, x: Ref, y: Ref): string | undefined => c.store.contradictionBetween(x, y)?.state;
    /** Two memories both have, and a proposal on `a` that one is the later state of the other. */
    async function proposed(): Promise<{ a: Computer; b: Computer; x: Ref; y: Ref; pair: string; withdraw: () => void; propose: (c: Computer) => string }> {
      const [a, b] = [await add("a"), await add("b")];
      const x = await save(a, "The boat leaves from the east pier on weekdays.");
      const y = await save(a, "The boat leaves from the west pier on weekdays.");
      const propose = (c: Computer): string =>
        c.did(() => {
          const r = proposeSlot(c.store, { holds: y, candidate: { over: x, cosine: 0.9, rule: "cosine", sameSession: false } });
          if (!r.ok) throw new Error(r.reason);
          return r.pair;
        });
      const pair = propose(a);
      return { a, b, x, y, pair, propose, withdraw: () => a.did(() => expect(withdrawSlot(a.store, { pair, actor: "session", why: "two boats" }).ok).toBe(true)) };
    }
    const logged = async (): Promise<AnyAction[]> => {
      const page = await log.read((await log.identity()).log, 0, 1_000);
      if (!page.ok) throw new Error(page.reason);
      return page.entries.map((e) => e.action as AnyAction);
    };

    for (const [name, late] of [
      ["in order", () => false],
      ["one of the two memories comes last", (k: AnyAction, x: Ref) => k.kind === "save" && (k as Action<"save">).payload?.memory.id === x],
      ["the question comes last", (k: AnyAction) => k.kind === "flag"],
    ] as const) {
      test(`${name}: gone on both, and said twice it changes nothing`, async () => {
        const { a, b, x, y, pair, withdraw } = await proposed();
        withdraw();
        await a.send();
        const all = await logged();
        const gone = all.find((k) => k.kind === "settle.undo")!;
        expect(gone.payload).toMatchObject({ pair, withdrawn: true });
        const order = [...all.filter((k) => !late(k, x)), ...all.filter((k) => late(k, x)), { ...gone, id: `act_${"e".repeat(32)}` }];
        const r = applyIncoming(b.store, { ok: true, log: (await log.identity()).log, after: 0, through: order.length, more: false, head: order.length, entries: order.map((action, i) => ({ seq: i + 1, receivedAt: NOON, action })) });
        expect(r.ok).toBe(true);
        expect([pairOn(a, x, y), pairOn(b, x, y)]).toEqual([undefined, undefined]);
        expect(unlanded(b)).toEqual([]);
      });
    }

    test("without the word for it, a question that is open stays open, as before", async () => {
      const { a, b, x, y, pair } = await proposed();
      await meet(a, b);
      tell(a, { kind: "settle.undo", payload: { pair, a: x, b: y, actor: "session", why: null } });
      await meet(a, b);
      expect([pairOn(a, x, y), pairOn(b, x, y)]).toEqual(["unsettled", "unsettled"]);
    });

    for (const first of ["a", "b"] as const) {
      test(`settled on the other meanwhile: the answer stands on both (${first === "a" ? "the withdrawal" : "the answer"} first in the log)`, async () => {
        const { a, b, x, y, withdraw } = await proposed();
        await meet(a, b);
        withdraw();
        settle(b, y, x, "changed");
        await (first === "a" ? meet(a, b) : meet(b, a));
        await meet(a, b);
        for (const c of [a, b]) expect([c.name, c.store.contradictionBetween(x, y)]).toMatchObject([c.name, { state: "settled", holds: y, how: "changed" }]);
        expect([...unlanded(a), ...unlanded(b)]).toEqual([]);
      });

      test(`proposed on the other too, unheard of: both end the same (${first} first in the log)`, async () => {
        const { a, b, x, y, propose, withdraw } = await proposed();
        await a.send();
        // b has the memories and not the question.
        const all = (await logged()).filter((k) => k.kind === "save");
        applyIncoming(b.store, { ok: true, log: (await log.identity()).log, after: 0, through: all.length, more: false, head: all.length, entries: all.map((action, i) => ({ seq: i + 1, receivedAt: NOON, action })) });
        b.store.syncStep((t) => t.follow(t.log()!, 0));
        propose(b);
        withdraw();
        if (first === "a") await a.send();
        await b.send();
        await meet(a, b);
        // b's question is after the withdrawal, or under it.
        expect([pairOn(a, x, y), pairOn(b, x, y)]).toEqual(first === "a" ? ["unsettled", "unsettled"] : [undefined, undefined]);
        expect([...unlanded(a), ...unlanded(b)]).toEqual([]);
      });
    }
  });

  test("a pair flagged on both is one question", async () => {
    const [x, y] = [await save(a, "The fishing boat is painted blue."), await save(a, "The fishing boat is painted green.")];
    await meet(a, b);
    for (const [c, pair] of [[a, "ctr_aaaa"], [b, "ctr_bbbb"]] as const) {
      c.did(() => c.store.flagContradiction({ id: pair, x, y, source: "dream", day: 1 }), () => [{ kind: "flag", payload: { pair, a: x, b: y, source: "dream" } }]);
    }
    await meet(a, b);
    for (const c of [a, b]) expect(c.store.contradictions()).toHaveLength(1);
    expect(a.store.syncRead((t) => t.here("ctr_bbbb"))).toBe("ctr_aaaa");
  });
});

describe("journals, links and replacements taken back", () => {
  test("what is added to a journal lands at its end, once", async () => {
    const id = a.did(
      () => a.store.put({ type: "episode", kind: "self", body: "We began with the flue." }),
      (x) => [{ kind: "save", payload: { memory: asWritten(a.store, x)! } }],
    );
    for (const added of ["\n\nThen the glaze.", "\n\nThen lunch."]) {
      const before = a.store.row(id)!.content_hash;
      a.did(() => a.store.appendBody(id, { body: a.store.readProse(id).body + added }), () => [{ kind: "journal.append", payload: { id, added, before, meta: {}, model: null } }]);
    }
    await meet(a, b);
    expect(b.store.readProse(id).body).toBe("We began with the flue.\n\nThen the glaze.\n\nThen lunch.");
    expect(clashes(b)).toEqual([]);
  });

  test("an addition that no longer says what it was added to, since an erase took that print, is added and is no clash", async () => {
    const id = a.did(
      () => a.store.put({ type: "episode", kind: "self", body: "We began with the flue." }),
      (x) => [{ kind: "save", payload: { memory: asWritten(a.store, x)! } }],
    );
    await meet(a, b);
    a.did(() => a.store.appendBody(id, { body: "We began with the flue.\n\nThen lunch." }), () => [{ kind: "journal.append", payload: { id, added: "\n\nThen lunch.", before: "", meta: {}, model: null } }]);
    await meet(a, b);
    expect(b.store.readProse(id).body).toBe("We began with the flue.\n\nThen lunch.");
    expect(clashes(b)).toEqual([]);
  });

  test("one that is out of recall where it comes from arrives that way, is done things to, and comes back; one that is here keeps its own state", async () => {
    const x = await save(a, "The awning sticks when it rains.");
    await meet(a, b);
    const old = "mem_outofrecall01";
    const gone = { reason: "card-fact-replaced", at: NOON - 9 * HOUR };
    const memory = { ...asWritten(a.store, x)!, id: old, body: "The gutter hums in a north wind.", title: null };
    tell(a, { kind: "save", at: NOON, payload: { memory, archived: gone } }, { kind: "save", at: NOON, payload: { memory: asWritten(a.store, x)!, archived: gone } });
    tell(a, { kind: "supersede.undo", payload: { old: x, by: null, reason: gone.reason } });
    await meet(a, b);
    expect(b.store.row(old)).toMatchObject({ archived: 1, archived_reason: gone.reason, superseded_by: null, updated_at: gone.at });
    expect(b.store.search("gutter hums north wind").map((h) => h.id)).not.toContain(old);
    expect(b.store.row(x)!.archived).toBe(0);
    expect(unlanded(b)).toEqual([]);
    // Taken back for another reason than it went for: not this one. Then for its own.
    tell(a, { kind: "supersede.undo", payload: { old, by: null, reason: "pruned" } });
    await meet(a, b);
    expect(b.store.row(old)!.archived).toBe(1);
    tell(a, { kind: "supersede.undo", payload: { old, by: null, reason: gone.reason } });
    await meet(a, b);
    expect(b.store.row(old)!.archived).toBe(0);
    expect(b.store.search("gutter hums north wind").map((h) => h.id)).toContain(old);
    // And the computer that brings one back says so by itself.
    await b.send();
    b.did(() => b.store.archive(x, gone.reason));
    b.did(() => b.store.restoreSuperseded(x, gone.reason));
    expect((b.store.syncRead((t) => t.unsent(10)) ?? []).map((q) => [q.kind, JSON.parse(q.action).payload])).toEqual([["supersede.undo", { old: x, by: null, reason: gone.reason }]]);
  });

  test("two tellings are linked once, and a replacement taken back is live again", async () => {
    const [x, y] = [await save(a, "The tide turns at four."), await save(a, "At four the tide turns.")];
    const saw = a.store.row(x)!.content_hash;
    a.did(() => a.store.linkSame(y, x, "night"), () => [{ kind: "same", payload: { later: y, earlier: x, via: "night" } }]);
    a.did(() => a.store.supersedeInto(x, y, "supersede"), () => [{ kind: "supersede", payload: { old: x, by: y, saw, reason: "supersede" } }]);
    await meet(a, b);
    expect(b.store.sameLinksOf([x]).get(x)).toHaveLength(1);
    expect(b.store.resolve(x)).toBe(y);
    a.did(() => a.store.restoreSuperseded(x, "supersede"));
    await meet(a, b);
    expect(b.store.resolve(x)).toBe(x);
    expect(b.store.search("tide turns four").map((h) => h.id)).toContain(x);
    expect(picture(b)).toEqual(picture(a));
  });
});

describe("handoffs", () => {
  const ADDRESS = "github.com/someone/kiln";
  const handoffs = (c: Computer) => c.server.counterpart.handoffs;
  const sent = (c: Computer, id: Ref): NonNullable<ReturnType<typeof asWritten>> => ({ ...asWritten(c.store, id)!, title: null });

  test("one shows in this computer's own folder for the project, is rewritten, and is retired; no path arrives", async () => {
    a.store.syncStep((t) => t.setAddress("/work/a", ADDRESS, NOON));
    b.store.syncStep((t) => t.setAddress("/elsewhere/kiln", ADDRESS, NOON));
    const first = handoffs(a).write({ scope: "/work/a", body: "The flue is half done.", session: "s1" });
    const id = first.id!;
    tell(a, { kind: "handoff.write", payload: { memory: sent(a, id), project: ADDRESS, session: "s1", rewrite: null } });
    await meet(a, b);
    expect(handoffs(b).readAll("/elsewhere/kiln").map((h) => [h.id, h.body])).toEqual([[id, "The flue is half done."]]);
    expect(JSON.stringify(b.store.row(id))).not.toContain("/work/a");

    const saw = a.store.row(id)!.content_hash;
    const again = handoffs(a).write({ scope: "/work/a", body: "The flue is done; the glaze is next.", session: "s1" });
    tell(a, { kind: "handoff.write", payload: { memory: sent(a, id), project: ADDRESS, session: "s1", rewrite: { saw, earlier: sent(a, again.earlier!) } } });
    await meet(a, b);
    expect(handoffs(b).readAll("/elsewhere/kiln").map((h) => h.body)).toEqual(["The flue is done; the glaze is next."]);
    expect(b.store.earlierHandoffs(id).map((e) => b.store.readProse(e.id).body)).toEqual(["The flue is half done."]);
    expect(b.store.row(again.earlier!)!.archived).toBe(1);

    handoffs(a).clear("/work/a", { session: "s1" });
    tell(a, { kind: "handoff.retire", payload: { id, project: ADDRESS, reason: "handoff-cleared" } });
    await meet(a, b);
    expect(handoffs(b).readAll("/elsewhere/kiln")).toEqual([]);
    expect(unlanded(b)).toEqual([]);
  });

  test("one that still waited for a folder when it was retired is finished with, and doesn't come back", async () => {
    a.store.syncStep((t) => t.setAddress("/work/a", ADDRESS, NOON));
    const id = handoffs(a).write({ scope: "/work/a", body: "The flue is half done.", session: "s1" }).id!;
    const write: ActionDraft = { kind: "handoff.write", payload: { memory: sent(a, id), project: ADDRESS, session: "s1", rewrite: null } };
    tell(a, write);
    await meet(a, b);
    expect(unlanded(b)).toHaveLength(1);
    handoffs(a).clear("/work/a", { session: "s1" });
    tell(a, { kind: "handoff.retire", payload: { id, project: ADDRESS, reason: "handoff-cleared" } });
    await meet(a, b);
    expect(unlanded(b)).toEqual([]);
    b.store.syncStep((t) => t.setAddress("/elsewhere/kiln", ADDRESS, NOON));
    // Its row sent again, as it was written.
    tell(a, { ...write, at: NOON });
    await meet(a, b);
    expect(handoffs(b).readAll("/elsewhere/kiln")).toEqual([]);
  });

  test("one for a project with no folder here waits for the folder", async () => {
    a.store.syncStep((t) => t.setAddress("/work/a", ADDRESS, NOON));
    const id = handoffs(a).write({ scope: "/work/a", body: "The flue is half done.", session: "s1" }).id!;
    tell(a, { kind: "handoff.write", payload: { memory: sent(a, id), project: ADDRESS, session: "s1", rewrite: null } });
    await meet(a, b);
    expect(unlanded(b)).toEqual([["handoff.write", "waiting", "no-folder-for-project"]]);
    b.store.syncStep((t) => t.setAddress("/elsewhere/kiln", ADDRESS, NOON));
    await save(a, "Anything else at all.");
    await meet(a, b);
    expect(handoffs(b).readAll("/elsewhere/kiln").map((h) => h.id)).toEqual([id]);
  });
});

describe("reminders", () => {
  const due = (c: Computer, id: Ref): string | null => c.store.row(id)!.event_date;
  async function reminder(): Promise<Ref> {
    const id = await save(a, "Ring the landlord about the flue.", { eventDate: "2026-12-10" });
    await meet(a, b);
    expect(due(b, id)).toBe("2026-12-10");
    return id;
  }
  const done = (c: Computer, id: Ref): void => {
    const meta = dateWasPatch(c.store, id, "done", id);
    c.did(() => c.store.revise(id, { eventDate: null, meta, reason: "reminder-spent" }), () => [{ kind: "remind.done", payload: { id, meta } }]);
  };
  async function move(c: Computer, id: Ref, to: string): Promise<Ref> {
    const next = await save(c, `Ring the landlord about the flue, now on ${to}.`, { eventDate: to });
    const meta = { ...dateWasPatch(c.store, id, "moved", next), [DATE_MOVED_TO_META]: next };
    c.did(() => c.store.revise(id, { eventDate: null, meta, reason: "reminder-moved" }), () => [{ kind: "remind.move", payload: { id, from: "2026-12-10", to, successor: next, meta } }]);
    return next;
  }

  test("moved, and it is on one memory everywhere", async () => {
    const id = await reminder();
    const next = await move(a, id, "2026-12-17");
    await meet(a, b);
    for (const c of [a, b]) expect([due(c, id), due(c, next)]).toEqual([null, "2026-12-17"]);
    expect(picture(b)).toEqual(picture(a));
  });

  for (const first of ["the move", "the done"] as const) {
    test(`moved on one and done on the other: done, on both of them (${first} arrives first)`, async () => {
      const id = await reminder();
      const next = await move(a, id, "2026-12-17");
      done(b, id);
      await (first === "the move" ? meet(a, b) : meet(b, a));
      const c = await third();
      for (const x of [a, b, c]) {
        expect([x.name, due(x, id), due(x, next)]).toEqual([x.name, null, null]);
        expect(clashes(x)).toEqual(["moved-and-done"]);
      }
    });
  }

  test("said on one is not said again on the other, and both the same day is once", async () => {
    const id = await reminder();
    const told = (c: Computer): void =>
      c.did(
        () => c.store.setProspective({ memoryId: id, windowKey: "d:2026-12-10", eventDate: "2026-12-10", precision: "day", state: "fired", fires: 1, lastFiredDay: c.store.livedDay() }),
        () => [{ kind: "remind.told", payload: { id, window: "d:2026-12-10", on: c.store.today(), state: "fired" } }],
      );
    told(a);
    await meet(a, b);
    expect(b.store.prospectiveFor(id)).toMatchObject([{ state: "fired", fires: 1, last_fired_day: b.store.livedDay() }]);
    told(b);
    await meet(b, a);
    expect(a.store.prospectiveFor(id)).toMatchObject([{ fires: 1 }]);
  });

  test("a day told in plain words on one is told already on the other", async () => {
    const id = await reminder();
    const today = a.store.today();
    a.did(() => undefined, () => [{ kind: "remind.told", payload: { id, window: `d:${today}`, on: today, state: "fired", beat: "day" } }]);
    await meet(a, b);
    const latch = { memoryId: id, windowKey: `d:${today}`, beat: "day", on: today };
    expect(Prospective.toldElsewhere(b.store, latch)).toBe(false);
    expect(Prospective.toldElsewhere(b.store, { ...latch, beat: "opens" })).toBe(true);
  });
});

describe("cards and what rests on them", () => {
  test("a card arrives, its names are joined, and a memory that named it first is linked", async () => {
    const card = a.did(
      () => a.store.put({ type: "schema", kind: "person", title: "Ottoline", body: "Ottoline mends boats.", meta: { role: "entity", name: "Ottoline", aliases: ["Otti"] } }),
      () => [],
    );
    const m = await save(a, "She painted the hull red.");
    a.store.linkSubjects([{ memoryId: m, subjectId: card }], "named");
    const memory = { ...asWritten(a.store, m)!, id: "mem_before" };
    tell(a, { kind: "save", payload: { memory } }, { kind: "card.save", payload: { memory: asWritten(a.store, card)!, name: "Ottoline", aliases: ["Otti"] } });
    await meet(a, b);
    expect(b.store.subjectLinksOf("mem_before").map((l) => [l.subjectId, l.via])).toEqual([[card, "named"]]);
    for (const [c, alias] of [[a, "Captain"], [b, "Skipper"]] as const) {
      c.now += c === b ? 2 * HOUR : HOUR;
      const saw = c.store.row(card)!.content_hash;
      const body = `Ottoline mends boats, and they call her ${alias}.`;
      const aliases = ["Otti", alias];
      c.did(() => c.store.revise(card, { body, meta: { aliases }, reason: "card" }), () => [{ kind: "card.revise", payload: { id: card, saw, body, aliases, model: null, reason: "card" } }]);
    }
    await meet(a, b);
    for (const c of [a, b]) {
      expect(c.store.readProse(card).body).toContain("Skipper");
      expect(c.store.versions(card).some((v) => v.body.includes("Captain"))).toBe(true);
      expect((c.store.readProse(card).meta["aliases"] as string[]).includes("Skipper")).toBe(true);
    }
  });

  test("what a belief rests on is filed and taken off", async () => {
    const m = await save(a, "I checked the knot twice before leaving.");
    const belief = a.did(
      () => a.store.put({ type: "schema", kind: "self", body: "I check things twice.", meta: { role: "belief" }, birthRoute: "reflection" }),
      (x) => [{ kind: "save", payload: { memory: asWritten(a.store, x)! } }],
    );
    const file = (filed: boolean): void => tell(a, { kind: "support", payload: { belief, memory: m, stance: "support", route: "reflection", filed } });
    file(true);
    await meet(a, b);
    expect(b.store.supportOf(belief).map((s) => s.memoryId)).toEqual([m]);
    file(false);
    await meet(a, b);
    expect(b.store.supportOf(belief)).toEqual([]);
  });
});

describe("marks, uses, projects and settings", () => {
  test("tags, feelings and nudges join; the same feeling twice is one", async () => {
    const id = await save(a, "We laughed about the crooked shelf.");
    await meet(a, b);
    for (const c of [a, b]) {
      const f = c.store.addFeelings(id, [{ whose: "self", core: "happy", emotion: "amused", strength: 0.5, carriedBy: `the shelf, on ${c.name}` }]);
      const t = c.store.addTraits(id, [{ axis: "serious-playful", toward: "playful", strength: 0.4, carriedBy: "a joke" }]);
      c.store.tagMemory(id, [`tag-${c.name}`], "write");
      const feelings = c.store.feelingsFor(id).filter((x) => f.ids.includes(x.id)).map((x) => feelingAsWritten(c.store, x));
      tell(c, { kind: "mark.feelings", payload: { id, feelings } }, { kind: "mark.feelings", payload: { id, feelings } }, { kind: "mark.traits", payload: { id, traits: c.store.traitsFor(id).filter((x) => t.ids.includes(x.id)).map(traitAsWritten) } }, { kind: "mark.tags", payload: { id, added: [{ tag: `tag-${c.name}`, via: "write" }], removed: [] } });
    }
    await meet(a, b);
    for (const c of [a, b]) {
      expect(c.store.feelingsFor(id)).toHaveLength(2);
      expect(c.store.traitsFor(id)).toHaveLength(2);
      expect(c.store.tagsOf(id).map((t) => t.tag)).toEqual(expect.arrayContaining(["tag-a", "tag-b"]));
    }
    expect(picture(b)).toEqual(picture(a));
  });

  test("of two decisions made apart the last in the log stands everywhere: about, the core, a setting, a tag", async () => {
    const id = await save(a, "I said no, kindly, and meant it.");
    await meet(a, b);
    const decide = (c: Computer, about: "me" | "work", action: "reaffirmed" | "demoted", value: string, tag: string): void => {
      c.did(
        () => {
          c.store.setAbout(id, about, { by: "owner" });
          c.store.setMeta("onboarding.answers", value);
          c.store.recordTagMerge("boats", tag, "owner");
        },
        () => [
          { kind: "mark.about", payload: { id, about, by: "owner", why: null } },
          { kind: "mark.core", payload: { id, action, reason: "said", actor: "owner" } },
          { kind: "setting", payload: { key: "onboarding.answers", value } },
          { kind: "tag.merge", payload: { alias: "boats", tag, via: "owner", undone: false } },
        ],
      );
    };
    decide(a, "me", "reaffirmed", "first", "boat");
    decide(b, "work", "demoted", "second", "ship");
    // Both sent before either reads: the order in the log is the only judge.
    await b.send();
    await a.send();
    for (const c of [a, b]) await c.receive();
    const c = await third();
    for (const x of [a, b, c]) {
      expect([x.name, x.store.row(id)!.about, x.store.getMeta("onboarding.answers"), x.store.tagMerges().map((m) => m.tag)]).toEqual([x.name, "me", "first", ["boat"]]);
    }
    for (const x of [b, c]) expect(x.store.row(id)!.promoted_identity).toBe(1);
  });

  test("what a dream decided here, held until the dream is written down, stands over an older word that arrives meanwhile", async () => {
    const id = await save(a, "I said no, kindly, and meant it.");
    await meet(a, b);
    const about = (c: Computer, to: "me" | "work"): void => c.did(() => void c.store.setAbout(id, to, { by: "owner" }), () => [{ kind: "mark.about", payload: { id, about: to, by: "owner", why: null } }]);
    about(b, "work");
    await b.send();
    about(a, "me");
    a.store.syncStep((t) => t.db.run("UPDATE sync_queue SET state = 'night' WHERE state = 'queued'"));
    await a.receive();
    expect(a.store.row(id)!.about).toBe("me");
  });

  test("a setting that isn't one of the few is set aside, never written", async () => {
    a.store.syncStep((t) => t.enqueue({ id: "act_odd", computer: t.computer()!, at: NOON, format: 1, kind: "setting", needs: [], words: [], payload: { key: "schemaVersion", value: "1" } }, NOON));
    await meet(a, b);
    expect(unlanded(b)).toEqual([["setting", "aside", "setting-stays-on-its-computer"]]);
    expect(b.store.getMeta("schemaVersion")).toBe("16");
  });

  test("a use is one mark a day, and a project's folders follow its address", async () => {
    const id = await save(a, "The kiln needs two hours to cool.");
    await meet(a, b);
    for (const [c, tier] of [[a, "shown"], [b, "referenced"]] as const) tell(c, { kind: "use", payload: { id, on: "2026-12-01", tier, session: null, cued: false } });
    await meet(a, b);
    expect(a.store.syncRead((t) => t.use(id, "2026-12-01"))).toMatchObject({ tier: "referenced" });
    const project = a.did(() => a.store.put({ type: "schema", kind: "entity", title: "Kiln", body: "The kiln project.", meta: { role: "entity", name: "Kiln" } }), (x) => [{ kind: "card.save", payload: { memory: asWritten(a.store, x)!, name: "Kiln", aliases: [] } }]);
    b.store.syncStep((t) => t.setAddress("/elsewhere/kiln", "github.com/someone/kiln", NOON));
    tell(a, { kind: "project.join", payload: { address: "github.com/someone/kiln", project, via: "default", joined: true } });
    await meet(a, b);
    expect(b.store.projectOfFolder("/elsewhere/kiln")?.project_id).toBe(project);
    tell(a, { kind: "project.join", payload: { address: "github.com/someone/kiln", project, via: "default", joined: false } });
    await meet(a, b);
    expect(b.store.projectOfFolder("/elsewhere/kiln")).toBeNull();
    expect(unlanded(b)).toEqual([]);
  });
});
