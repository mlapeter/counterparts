/**
 * WHAT A SESSION DOES IS RECORDED BY DOING IT (`core/sync/describe.ts`, builder
 * A): every action here comes from the memory server's own tools, and is then
 * read into a second store, which has to end the same. Real stores in temp
 * folders; invented text.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openStaticEmbedder } from "../src/adapters/claude-code/embed-client.js";
import { openServer } from "../src/adapters/mcp/index.js";
import { proposeSlot } from "../src/core/reconsolidation.js";
import { settleDeletes } from "../src/core/sync/deletes.js";
import { FakeLog } from "../src/core/sync/fake-log.js";
import { STATE } from "../src/core/sync/tables.js";
import type { AnyAction, Ref } from "../src/core/sync/types.js";
import { computer, picture } from "./sync-d-fixture.js";
import type { Computer } from "./sync-d-fixture.js";

const NOON = Date.UTC(2026, 11, 1, 12);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
let root: string;
let log: FakeLog;
let open: Computer[];
let a: Computer;
let b: Computer;

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-a-"));
  open = [];
  log = new FakeLog(() => Math.max(NOON, ...open.map((c) => c.now)));
  a = await add("a");
  b = await add("b");
});
afterEach(() => {
  for (const c of open) c.server.counterpart.close();
  rmSync(root, { recursive: true, force: true });
});
async function add(name: string): Promise<Computer> {
  const c = await computer(root, name, log, NOON);
  c.store.syncStep((t) => t.setAddress(`/work/${name}`, "github.com/someone/kiln", NOON));
  open.push(c);
  return c;
}

/** One tool call, and the actions it left, by kind. */
async function call(c: Computer, tool: string, args: Record<string, unknown>): Promise<{ out: Record<string, unknown>; kinds: string[]; actions: AnyAction[] }> {
  c.now += 1_000;
  const had = new Set(queue(c).map((x) => x.id));
  const out = (await c.server.call(tool, args)).structuredContent;
  const actions = queue(c).filter((x) => !had.has(x.id));
  return { out, kinds: actions.map((x) => x.kind), actions };
}
const queue = (c: Computer): AnyAction[] => (c.store.syncRead((t) => t.unsent(10_000)) ?? []).map((q) => JSON.parse(q.action) as AnyAction);
const remember = (c: Computer, text: string, more: Record<string, unknown> = {}) => call(c, "remember", { text, ...more });
const idOf = (r: { out: Record<string, unknown> }): Ref => String(r.out["id"]);
async function meet(): Promise<void> {
  for (const c of [a, b]) {
    await c.receive();
    await c.send();
  }
  for (const c of [a, b]) await c.receive();
}
const unlanded = (c: Computer): unknown[] => (c.store.syncRead((t) => [...t.aside(), ...t.waiting()]) ?? []).map((x) => [x.kind, x.state, x.reason]);
const gap = (c: Computer): string | undefined => c.store.syncRead((t) => t.get(STATE.GAP_SINCE)) ?? undefined;
/** The store's clock and its lived day, `day` days on. */
const live = (c: Computer, day: number): void => {
  c.now = NOON + day * DAY;
  c.store.advanceClock(c.store.today());
};
const trouble = (c: Computer): unknown[] => c.store.events().filter((e) => /untold|outside-a-door/.test(e.name)).map((e) => [e.name, e.data]);
async function same(): Promise<void> {
  await meet();
  expect(unlanded(b)).toEqual([]);
  expect(trouble(a)).toEqual([]);
  expect(gap(a)).toBeUndefined();
  expect(picture(b)).toEqual(picture(a));
}

describe("remember", () => {
  test("a memory, its feelings and mark", async () => {
    const r = await remember(a, "The glaze kiln needs a new flue; the landlord said yes in writing.", {
      title: "The kiln and the landlord", tags: ["pottery"], about: "owner",
      feelings: [{ whose: "self", core: "happy", emotion: "relieved", strength: 0.6, carried_by: "a yes after three weeks" }],
    });
    expect(r.kinds).toEqual(["save", "mark.feelings", "mark.about"]);
    await same();
  });

  test("a proposal nobody had answered, withdrawn, says so; a settle undone says nothing of it", async () => {
    const withdrawn = (pair: string): unknown => queue(a).map((x) => [x.kind, x.payload as { pair?: string; withdrawn?: boolean }] as const).flatMap(([kind, p]) => (kind === "settle.undo" && p.pair === pair ? [p.withdrawn] : []));
    const old = idOf(await remember(a, "The mooring costs 40 a month."));
    const now = idOf(await remember(a, "The mooring is 45 a month."));
    const p = a.did(() => proposeSlot(a.store, { holds: now, candidate: { over: old, rule: "cosine", cosine: 0.9 } as never }));
    if (!p.ok) throw new Error(p.reason);
    expect(a.did(() => a.server.counterpart.undoContradiction({ pair: p.pair, actor: "owner", why: "two different things" }))).toMatchObject({ ok: true, state: "withdrawn" });
    expect(withdrawn(p.pair)).toEqual([true]);
    const r = await remember(a, "The mooring is 50 a month.", { updates: now, how: "changed" });
    const settled = a.store.contradictionBetween(idOf(r), now)!.id;
    a.did(() => a.server.counterpart.undoContradiction({ pair: settled, actor: "session", why: "no" }));
    expect(withdrawn(settled)).toEqual([undefined]);
  });

  test("a correction of one, and its undo", async () => {
    const old = idOf(await remember(a, "The boat is moored at the north pier.", { title: "Boat" }));
    await same();
    const r = await remember(a, "The boat is moored at the south pier.", { title: "Boat", updates: old, how: "corrected" });
    expect(r.kinds).toEqual(["save", "settle"]);
    await same();
    expect(b.store.row(old)!.archived).toBe(1);
    const pair = a.store.contradictionBetween(idOf(r), old)!.id;
    a.now += 1_000;
    expect(a.server.counterpart.undoContradiction({ pair, actor: "session", why: "it was the north pier after all" }).ok).toBe(true);
    expect(queue(a).map((x) => x.kind)).toContain("settle.undo");
    await same();
    expect(b.store.row(old)!.archived).toBe(0);
  });

  test("an update that sends no feelings keeps the old ones, on both", async () => {
    const old = idOf(await remember(a, "The regatta is on the tenth of June.", { title: "Regatta", feelings: [{ whose: "self", core: "happy", emotion: "eager", strength: 0.7, carried_by: "the first one since the repair" }] }));
    const r = await remember(a, "The regatta is on the twelfth of June.", { title: "Regatta", updates: old, how: "changed" });
    expect(r.out["feelings"]).toMatchObject({ stored: 1, carried: { from: old } });
    expect(r.kinds).toContain("mark.feelings");
    await same();
    expect(b.store.feelingsFor(idOf(r)).map((f) => f.carried_by)).toEqual(["the first one since the repair"]);
  });

  test("one that says an older one again is noticed as it is saved, and the settle is told of in the same save", async () => {
    // Closeness needs the real table, and the folders' computers here have none.
    const server = openServer({ dir: join(root, "table"), env: {}, scope: "/work/a", session: "sess_t", embed: openStaticEmbedder({ env: {} }).embed, storeNow: () => (a.now += 1_000), timeZone: "UTC" });
    const { store } = server.counterpart;
    try {
      store.fenceWith(() => false);
      store.syncStep((t) => t.turnOn());
      const ask = async (text: string) => (await server.call("remember", { text })).structuredContent;
      const old = (await ask("Their sister Ana lives in Lisbon and teaches piano to children at the conservatory."))["id"];
      const again = await ask("Their sister Ana lives in Lisbon and teaches piano to kids at the conservatory.");
      expect(again["retold"]).toMatchObject({ over: old });
      const sent = (store.syncRead((t) => t.unsent(100)) ?? []).map((q) => JSON.parse(q.action) as AnyAction);
      // The flag says what sort of settle comes next.
      expect(sent.map((x) => x.kind)).toEqual(["save", "save", "flag", "settle"]);
    } finally {
      server.counterpart.close();
    }
  });

  test("a card the night makes from a name said often is on both, and what is written on it later lands", async () => {
    const said = ["Dinner at the harbour with Ottoline, who wants to try the new ferry.", "I asked Ottoline about the night shifts; Ottoline likes them.", "Booked the ferry for two, and Ottoline picked the window seats.", "Talked with Ottoline about the spare kiln shelves."];
    for (const [i, text] of said.entries()) {
      live(a, i);
      await remember(a, text);
    }
    const { born } = a.server.counterpart.schemas.birthsFromNames(a.store.livedDay());
    expect(born).toHaveLength(1);
    a.now += 1_000;
    a.store.door(() => a.store.revise(born[0]!, { body: "Ottoline: works nights, likes ferries." }));
    await same();
    expect(b.store.readProse(born[0]!).body).toBe("Ottoline: works nights, likes ferries.");
  });

  test("a person named in it has a card on both", async () => {
    const r = await remember(a, "Ottoline brought the spare kiln shelves round on Saturday.", { people: ["Ottoline"] });
    expect(r.kinds).toEqual(["save", "card.save"]);
    await same();
  });

  test("a reminder, moved, then done", async () => {
    const one = idOf(await remember(a, "Call the harbour office about the winter berth.", { title: "Harbour office", eventDate: "2026-12-05", remind: "plain" }));
    expect(a.store.row(one)!.event_date).toBe("2026-12-05");
    await same();
    const two = await remember(a, "Call the harbour office about the winter berth, now the week after.", { title: "Harbour office", eventDate: "2026-12-12", remind: "plain", updates: one, how: "changed" });
    await same();
    expect([b.store.row(one)!.event_date, b.store.row(idOf(two))!.event_date]).toEqual([null, "2026-12-12"]);
    await remember(a, "Called the harbour office: the berth is ours until March.", { title: "Harbour office", updates: idOf(two), how: "changed", status: "done", eventDate: "none" });
    await same();
    expect(b.store.row(idOf(two))!.event_date).toBeNull();
  });
});

describe("the other tools", () => {
  test("chapters with a summary, and more added to one", async () => {
    const one = await call(a, "chapter", { text: "We spent the morning on the flue, and I liked how patient the work was.", title: "The flue", summary: "A patient morning fitting the kiln's flue." });
    expect(one.kinds).toEqual(["save", "save"]);
    expect((await call(a, "chapter", { text: "Later the draught was wrong and we took it apart again." })).kinds).toEqual(["journal.append"]);
    await same();
  });

  test("a handoff, written again, then retired", async () => {
    expect((await call(a, "session_end", { handoff: "Next: refit the flue collar, then test the draught." })).kinds).toEqual(["handoff.write"]);
    const again = await call(a, "session_end", { handoff: "Next: test the draught; the collar is on." });
    expect(again.kinds).toEqual(["handoff.write"]);
    expect(JSON.stringify(again.actions)).not.toContain("/work/a");
    await meet();
    expect([unlanded(b), trouble(a)]).toEqual([[], []]);
    const id = (again.actions[0]!.payload as { memory: { id: Ref } }).memory.id;
    expect(b.store.readProse(id).body).toBe("Next: test the draught; the collar is on.");
    expect((await call(a, "session_end", { handoff: "" })).kinds).toEqual(["handoff.retire"]);
    await meet();
    expect(b.store.row(id)!.archived).toBe(1);
  });

  test("a handoff in a folder with no git address stays; in one nobody has looked up, the rows are to be read again", async () => {
    a.store.syncStep((t) => t.setAddress("/work/a", null, NOON));
    expect((await call(a, "session_end", { handoff: "Next: refit the flue collar, then test the draught." })).kinds).toEqual([]);
    expect(gap(a)).toBeUndefined();
    const c = await computer(root, "c", log, NOON);
    open.push(c);
    // The memory server looks at each call; this is a door it doesn't stand at.
    expect(c.server.counterpart.writeHandoff("Next: refit the flue collar, then test the draught.", { scope: "/work/c", session: "sess_c" }).written).toBe(true);
    expect(queue(c)).toEqual([]);
    expect(gap(c)).toBeDefined();
  });

  test("the page", async () => {
    expect((await call(a, "self_page", { action: "write", body: "## Core\n\nI like slow work with good people.", reason: "first page" })).kinds).toEqual(["page.write"]);
    const q = await call(a, "self_page", { action: "write", body: "## Core\n\nI like slow work with good people, and boats.", reason: "boats too" });
    expect(q.actions.map((x) => [x.kind, (x.payload as { saw: unknown }).saw === null])).toEqual([["page.write", false]]);
  });
});

describe("a delete's news, from the memory server", () => {
  test("an undo that has to wait says so, and the next recall says which way it went, once", async () => {
    const id = idOf(await remember(a, "The spare key is under the blue pot.", { title: "Key" }));
    await same();
    await call(a, "recall", { ids: [id] });
    expect((await call(a, "remember", { remove: { id } })).out["remove"]).toMatchObject({ ok: true });
    await a.send();
    const undo = JSON.stringify((await call(a, "remember", { remove: { id, undo: true } })).out);
    expect(undo).toContain("waits-for-account");
    expect(undo).toContain("Not back yet.");
    await a.send();
    await a.receive();
    settleDeletes(a.store);
    const first = JSON.stringify((await call(a, "recall", { question: "where is the boat moored" })).out);
    expect(first).toContain(`The undo of ${id} reached the account in time`);
    expect(JSON.stringify((await call(a, "recall", { question: "where is the boat moored" })).out)).not.toContain("The undo of");
    expect(a.store.isHeld(id)).toBe(false);
  });
});

describe("a use", () => {
  const uses = (c: Computer, id: Ref): unknown[] => [c.store.row(id)!.uses, c.store.row(id)!.reinforced_days];

  test("counts once a day, the strongest, whichever computer it happened on", async () => {
    const id = idOf(await remember(a, "The ferry leaves at seven on weekdays."));
    await same();
    for (const day of [1, 3]) {
      live(a, day);
      live(b, day);
      a.store.reinforce(id, a.store.livedDay(), "engaged", { session: "s1" });
      b.store.reinforce(id, b.store.livedDay(), "referenced", { session: "s2" });
      await meet();
    }
    expect([uses(a, id), uses(b, id)]).toEqual([[2, 2], [2, 2]]);
  });

  test("on a computer that was off every day it missed counts, and none makes it look used later than it was", async () => {
    const id = idOf(await remember(a, "The ferry leaves at seven on weekdays."));
    await same();
    for (const day of [1, 2, 3]) {
      live(a, day);
      expect(a.store.reinforce(id, a.store.livedDay(), "referenced", { session: "s1" }).credited).toBe(true);
    }
    live(b, 5);
    b.store.reinforce(id, b.store.livedDay(), "referenced", { session: "s2" });
    const last = b.store.row(id)!.last_used_day;
    await meet();
    await meet();
    expect([uses(a, id), uses(b, id)]).toEqual([[4, 4], [4, 4]]);
    expect(b.store.row(id)!.last_used_day).toBe(last);
    expect(unlanded(b)).toEqual([]);
  });
});

describe("what the person and the day do", () => {
  test("a memory a session says it drew on is a use, on both", async () => {
    const id = idOf(await remember(a, "The ferry leaves at seven on weekdays.", { title: "Ferry" }));
    await same();
    live(a, 1);
    live(b, 1);
    // A session's own writing is no use of it, so it is the other computer's.
    await call(b, "recall", { question: "when does the ferry leave on weekdays?" });
    const r = await call(b, "session_end", { entries: [], drewOn: [id] });
    expect(r.kinds).toEqual(["use"]);
    await same();
    expect(a.store.row(id)!.uses).toBe(1);
    expect(b.store.row(id)!.uses).toBe(a.store.row(id)!.uses);
    expect(b.store.row(id)!.uses).toBe(1);
  });

  test("a reminder told on one computer is not told again on the other", async () => {
    const id = idOf(await remember(a, "Call the harbour office about the winter berth.", { title: "Harbour", eventDate: "2026-12-04", remind: "plain" }));
    await same();
    live(a, 3);
    live(b, 3);
    const due = (c: Computer): string[] => c.server.counterpart.plainDueToday({ at: "2026-12-04" }).map((r) => r.memoryId);
    expect([due(a), due(b)]).toEqual([[id], [id]]);
    const had = queue(a).length;
    expect(a.server.counterpart.plainReminders({ at: "2026-12-04" }).map((r) => r.memoryId)).toEqual([id]);
    expect(queue(a).slice(had).map((x) => x.kind)).toEqual(["remind.told"]);
    await same();
    expect([due(a), due(b)]).toEqual([[], []]);
  });

  test("a folder joins a project, and leaves it", async () => {
    await same();
    expect(a.server.counterpart.joinProject({ folder: "/work/a", project: "The pottery", by: "owner" }).ok).toBe(true);
    await same();
    expect(b.store.projectOfFolder("/work/b")?.project_id).toBe(a.store.projectOfFolder("/work/a")!.project_id);
    expect(a.server.counterpart.leaveProject("/work/a").left).not.toBeNull();
    await same();
    expect(b.store.projectOfFolder("/work/b") ?? null).toBeNull();
  });

  test("a setting that is the person's travels; one of this computer's doesn't", async () => {
    a.store.setMeta("schemas.tags.notSame.boat|ship", "1");
    a.store.setMeta("some.local.key", "1");
    expect(queue(a).map((x) => x.kind)).toEqual(["setting"]);
    await same();
    expect([b.store.getMeta("schemas.tags.notSame.boat|ship"), b.store.getMeta("some.local.key")]).toEqual(["1", undefined]);
  });
});

describe("what stays, what fails", () => {
  test("a memory from a fenced folder is saved and never queued, nor anything done to it", async () => {
    a.store.fenceWith((f) => f === "/work/a");
    const r = await remember(a, "The spare key is under the blue pot.", { title: "Key", feelings: [{ whose: "self", core: "happy", emotion: "calm", strength: 0.3, carried_by: "knowing where it is" }] });
    expect([r.out["stored"], r.kinds]).toEqual([true, []]);
    expect((await remember(a, "The spare key is with the neighbour.", { title: "Key", updates: idOf(r), how: "corrected" })).kinds).toEqual([]);
  });

  test("a throw at the end of a deposit leaves no memory, no action and nothing recall finds", async () => {
    const before = [a.store.list({ type: "memory" }).length, a.store.list({ type: "schema" }).length, queue(a).length];
    const store = a.store as unknown as Record<string, unknown>;
    const real = a.store.withAction.bind(a.store) as (w: () => unknown, d?: unknown) => unknown;
    let cut = 0;
    store["withAction"] = (w: () => unknown, d?: unknown) => real(() => {
      w();
      cut += 1;
      throw new Error("cut");
    }, d);
    const r = await a.server.call("remember", { text: "Ottoline brought the glaze buckets.", people: ["Ottoline"] }).catch((e: Error) => e);
    delete store["withAction"];
    expect(cut).toBeGreaterThan(0);
    expect(r instanceof Error || r.structuredContent["stored"] !== true).toBe(true);
    expect([a.store.list({ type: "memory" }).length, a.store.list({ type: "schema" }).length, queue(a).length]).toEqual(before);
    expect(a.store.search("glaze buckets")).toEqual([]);
    expect((await remember(a, "Ottoline brought the glaze buckets.", { people: ["Ottoline"] })).kinds).toEqual(["save", "card.save"]);
    await same();
  });
});

describe("who I am", () => {
  test("the person keeps one core memory and takes one out, on both", async () => {
    const keep = idOf(await remember(a, "I write the test before I trust the fix.", { title: "Tests", about: "self" }));
    const drop = idOf(await remember(a, "The plan for the morning share is set.", { title: "Plan", about: "us" }));
    await same();
    for (const c of [a, b]) {
      for (const id of [keep, drop]) {
        c.store.updatePhysics(id, { promotedIdentity: true });
        c.store.setBand(id, "identity", c.store.livedDay());
        c.store.appendCoreEvent({ memoryId: id, action: "promoted", day: c.store.livedDay(), lane: "fast", actor: "sleep" });
      }
    }
    const had = queue(a).length;
    expect(a.server.counterpart.keepCore(keep, { why: "It is part of us." }).ok).toBe(true);
    expect(a.server.counterpart.demoteCore(drop, { reason: "A plan, not who I am." }).ok).toBe(true);
    expect(queue(a).slice(had).map((x) => x.kind)).toEqual(["mark.core", "mark.core"]);
    await same();
    const standing = (c: Computer): unknown[] => [keep, drop].map((id) => [c.store.row(id)!.promoted_identity, c.store.coreStanding(id)?.action]);
    expect(standing(a)).toEqual([[1, "reaffirmed"], [0, "demoted"]]);
    expect(standing(b)).toEqual(standing(a));
  });

  test("a belief I come to in a session, and what bears it out, on both", async () => {
    const id = idOf(await remember(a, "She said you and I are at our best when we argue it out.", { title: "Arguing", about: "us", saidBy: "owner" }));
    await same();
    const had = queue(a).length;
    const born = a.server.counterpart.sessionBelief({ memoryId: id, statement: "We are at our best when we argue it out.", about: "us" });
    expect([born.ok, born.reason]).toEqual([true, "born"]);
    expect(queue(a).slice(had).map((x) => x.kind)).toContain("save");
    await same();
    expect(b.store.readProse(born.id!).body).toBe(a.store.readProse(born.id!).body);
    const held = (c: Computer): unknown => c.store.supportOf(born.id!).map((r) => [r.memoryId, r.stance]);
    expect(held(a)).toEqual([[id, "support"]]);
    expect(held(b)).toEqual(held(a));
  });
});
