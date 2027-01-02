/**
 * The shape of two-way sync (`core/sync/`, store format 16): the upgrade, the
 * recorder a write door calls, the one way in, and the log's promises as the
 * in-memory fake keeps them. Hermetic: a temp dir per test, no network.
 *
 * Most handlers aren't written yet, so the cases about order bring two small
 * ones of their own (`HANDS`). What is under test is the way in, not them.
 */
import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { LEAVING } from "../src/core/leaving.js";
import { holdForRemoval } from "../src/core/removal-hold.js";
import { SCHEMA_VERSION, Store, paths } from "../src/core/store/index.js";
import type { StoreOptions } from "../src/core/store/index.js";
import { SHIPPED_STORE_FORMAT } from "../src/core/store/operational.js";
import { chaseRemoved } from "../src/core/store/owner-op-seam.js";
import { syncNotes, syncState } from "../src/adapters/sync/state.js";
import { MAX_LANDED, MAX_WAITING, OVERFLOW, applyIncoming, retryAside } from "../src/core/sync/apply.js";
import type { ApplyReport, Handlers } from "../src/core/sync/apply.js";
import { COLUMNS_THAT_STAY, SENT_COLUMNS, asWritten as asWrittenOf } from "../src/core/sync/as-written.js";
import { MERGE_DAY_ARCHIVES } from "../src/core/sync/defaults.js";
import { FakeLog } from "../src/core/sync/fake-log.js";
import { notBuilt } from "../src/core/sync/handlers/not-built.js";
import { payloadFault, needsOf, wordsOf } from "../src/core/sync/kinds.js";
import type { AccountLog, LogPage } from "../src/core/sync/log.js";
import { newActionId, nightActionId } from "../src/core/sync/record.js";
import { STATE, SYNC_TABLES } from "../src/core/sync/tables.js";
import { strayIn, travelMeta } from "../src/core/sync/travel.js";
import { ENTRY_FORMAT } from "../src/core/sync/types.js";
import type { ActionKind, AnyAction, MemoryAsWritten, Payloads } from "../src/core/sync/types.js";
import { stripV16 } from "./store-fixture.js";

const NOON = Date.UTC(2026, 11, 1, 12);
const HOUR = 3_600_000;
const OTHER = "cmp_other";

let root: string;
const open: Store[] = [];
let clock: number;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-shape-"));
  clock = NOON;
});
afterEach(() => {
  for (const s of open.splice(0)) s.close();
  rmSync(root, { recursive: true, force: true });
});

function store(name = "here", opts: Omit<StoreOptions, "dir"> = {}): Store {
  const s = Store.open({ dir: join(root, name), snapshotsDir: join(root, "snaps"), now: () => clock, timeZone: "UTC", ...opts });
  open.push(s);
  return s;
}

/** A store following `log` with sync on. */
async function synced(log: AccountLog, name = "here"): Promise<Store> {
  const s = store(name);
  const { log: id } = await log.identity();
  s.syncStep((t) => {
    t.turnOn();
    t.follow(id);
  });
  return s;
}

function asWritten(id: string, body: string): MemoryAsWritten {
  return {
    id, type: "memory", kind: "fact", title: null, body, learnedOn: "2026-11-30", happenedOn: null, eventDate: null, occurredOn: null,
    saidBy: null, status: null, model: null, source: "authored", about: null, aboutBy: null,
    salience: { novelty: null, relevance: 0.5, emotional: 0, predictive: 0, claimed: null },
    subjectKind: null, birthRoute: null, confidence: null, origin: { session: null, ref: null, spanHash: null }, project: null, meta: {},
    tags: [], feelings: [], traits: [], subjects: [],
  };
}

function action<K extends ActionKind>(kind: K, payload: Payloads[K], over: Partial<AnyAction> = {}): AnyAction {
  return { id: newActionId(), computer: OTHER, at: NOON - HOUR, format: ENTRY_FORMAT, kind, needs: needsOf(kind, payload), words: wordsOf(kind, payload), payload, ...over };
}
const save = (id: string, body: string): AnyAction => action("save", { memory: asWritten(id, body) });
const revise = (id: string, body: string): AnyAction => action("revise", { id, saw: "", body, model: null, reason: "corrected" });

/** Enough of two handlers to have something to order. */
const HANDS: Partial<Handlers> = {
  save: ({ store: s, payload, action: a }) => {
    const m = payload.memory;
    s.put({ id: m.id, type: m.type, kind: m.kind, body: m.body, learnedOn: m.learnedOn, authoredAt: a.at });
    return { is: "applied" };
  },
  revise: ({ store: s, payload, action: a }) => {
    s.revise(payload.id, { body: payload.body ?? "", reason: payload.reason, authoredAt: a.at });
    return { is: "applied" };
  },
};

async function send(log: AccountLog, ...batch: AnyAction[]): Promise<void> {
  const { log: id } = await log.identity();
  const r = await log.append(id, batch);
  expect(r.ok && r.receipts.every((x) => x.state !== "refused")).toBe(true);
}
async function page(log: AccountLog, after = 0, limit?: number): Promise<LogPage> {
  const p = await log.read((await log.identity()).log, after, limit);
  if (!p.ok) throw new Error(p.reason);
  return p;
}
function applied(s: Store, p: LogPage, handlers: Partial<Handlers> = HANDS): ApplyReport {
  const r = applyIncoming(s, p, { handlers });
  if (!r.ok) throw new Error(r.reason);
  return r;
}
const cursor = (s: Store): number => s.syncRead((t) => t.cursor()) ?? -1;
const bodies = (s: Store): string[] => s.list({ archived: false }).map((id) => s.readProse(id).body).sort();

describe("store format 16", () => {
  test("a format 15 store opens, is copied first, and becomes 16 with its rows as they were; fresh and upgraded are alike", () => {
    const s = store();
    const id = s.put({ type: "memory", kind: "fact", body: "The ferry leaves at six." });
    s.revise(id, { body: "The ferry leaves at seven." });
    s.reinforce(id, 1);
    const before = [s.row(id), s.versions(id), s.livedDay()];
    open.splice(0).forEach((x) => x.close());
    const file = paths.operational(join(root, "here"));
    const db = new Database(file);
    stripV16(db);
    db.run("UPDATE meta SET value = '15' WHERE key = 'schemaVersion'");
    db.close();

    const reader = store("here", { observer: true });
    expect(reader.getMeta("schemaVersion")).toBe("15");
    expect(reader.syncRead((t) => t.on())).toBeNull();
    reader.close();
    open.length = 0;

    const up = store();
    expect(up.getMeta("schemaVersion")).toBe("16");
    expect(readdirSync(join(root, "snaps")).filter((n) => n.includes("pre-migration-v15-to-v16"))).toHaveLength(1);
    expect([up.row(id), up.versions(id), up.livedDay()]).toEqual(before);
    expect(up.syncRead((t) => t.on())).toBe(false);
    store("fresh");
    const schema = (at: string): unknown[] => {
      const d = new Database(at, { readonly: true });
      try {
        for (const t of SYNC_TABLES) expect(d.query(`SELECT COUNT(*) AS n FROM ${t}`).get()).toEqual({ n: 0 });
        return d.query("SELECT type, name, sql FROM sqlite_master WHERE name LIKE 'sync_%' ORDER BY type, name").all();
      } finally {
        d.close();
      }
    };
    expect(schema(file)).toEqual(schema(paths.operational(join(root, "fresh"))));
  });

  test("no release ships it yet", () => {
    expect(SCHEMA_VERSION).toBe(16);
    expect(SHIPPED_STORE_FORMAT).toBe(15);
  });
});

describe("the one way in", () => {
  test("an action applied twice adds nothing, and the author's instant is the memory's", async () => {
    const log = new FakeLog(() => clock);
    const s = await synced(log);
    const a = save("mem_one", "The kettle is in the top cupboard.");
    await send(log, a, a);
    const first = await page(log);
    expect(first.entries).toHaveLength(1);
    expect(applied(s, first).counts.applied).toBe(1);
    expect(s.row("mem_one")?.created_at).toBe(a.at);
    const again = applied(s, first);
    expect(again.counts).toMatchObject({ applied: 0, already: 1 });
    expect(bodies(s)).toHaveLength(1);
    expect(cursor(s)).toBe(1);
  });

  test("an unknown kind, a newer entry, one that can't be read and one that throws are each set aside, and the rest carry on", async () => {
    const log = new FakeLog(() => clock);
    const s = await synced(log);
    const unknown: AnyAction = { ...save("mem_x", "x"), kind: "hologram", payload: { anything: 1 } };
    const newer: AnyAction = { ...save("mem_y", "y"), format: ENTRY_FORMAT + 1 };
    const bad: AnyAction = { ...save("mem_z", "z"), payload: { memory: { id: "../../z" } } };
    const poison = save("mem_poison", "poison");
    await send(log, unknown, newer, bad, poison, save("mem_after", "Still here."));
    const p = await page(log);
    const torn: LogPage = { ...p, entries: [{ seq: 0, receivedAt: 0, action: "not an entry" }, ...p.entries] };
    const handlers: Partial<Handlers> = {
      ...HANDS,
      save: (ctx) => {
        const out = HANDS.save!(ctx);
        if (ctx.payload.memory.id === "mem_poison") throw new TypeError("no");
        return out;
      },
    };
    const r = applied(s, torn, handlers);
    expect(r.counts).toMatchObject({ applied: 1, aside: 5 });
    expect(bodies(s)).toEqual(["Still here."]);
    expect(r.cursor).toBe(5);
    expect(s.syncRead((t) => t.aside().map((x) => [x.reason, x.retry]))).toEqual([
      ["unreadable:not-an-object", 0], ["unknown-kind", 1], ["newer-format", 1], ["payload:memory", 1], ["threw:TypeError", 1],
    ]);
    // What a better build can manage lands; the same build isn't asked twice.
    expect(retryAside(s, { handlers: HANDS })).toEqual([]);
    expect(retryAside(s, { handlers: HANDS, again: true })).toEqual([poison.id]);
    expect(bodies(s)).toEqual(["Still here.", "poison"]);
  });

  test("an action before the memory it changes waits, and lands before whatever came after that memory", async () => {
    const log = new FakeLog(() => clock);
    const s = await synced(log);
    const early = revise("mem_late", "second");
    await send(log, early);
    expect(applied(s, await page(log)).counts.waiting).toBe(1);
    expect(s.has("mem_late")).toBe(false);
    await send(log, save("mem_late", "first"), revise("mem_late", "third"));
    const r = applied(s, await page(log, cursor(s)));
    expect(r.landed).toEqual([early.id]);
    expect(s.readProse("mem_late").body).toBe("third");
    expect(s.versions("mem_late").map((v) => v.body).sort()).toEqual(["first", "second"]);
    expect(s.syncRead((t) => t.waiting())).toEqual([]);
    expect(applied(s, await page(log)).counts).toMatchObject({ applied: 0, already: 3 });
  });

  test("past the limit an entry that waits is kept and said, and lands by itself when what it needs arrives", async () => {
    const log = new FakeLog(() => clock);
    const s = await synced(log);
    const never = Array.from({ length: MAX_WAITING }, (_, i) => revise(`mem_never${String(i)}`, "nobody has it"));
    const last = revise("mem_late", "second");
    for (let i = 0; i < never.length; i += 200) await send(log, ...never.slice(i, i + 200));
    await send(log, last);
    for (let at = 0; at < MAX_WAITING + 1; at = cursor(s)) applied(s, await page(log, at));
    const stands = () => s.syncRead((t) => [t.waiting().length, t.aside().map((x) => [x.action_id, x.reason])]);
    expect(stands()).toEqual([MAX_WAITING, [[last.id, OVERFLOW]]]);
    expect(syncNotes(syncState(s), s).join()).toContain(`${String(MAX_WAITING + 1)} changes from your other computers wait`);
    await send(log, save("mem_late", "first"));
    expect(applied(s, await page(log, cursor(s))).landed).toEqual([last.id]);
    expect(s.readProse("mem_late").body).toBe("second");
    expect(stands()).toEqual([MAX_WAITING, []]);
  });

  test("one memory that many wait for lets them in a part at a time, and all of them, in order", async () => {
    const log = new FakeLog(() => clock);
    const s = await synced(log);
    const all = Array.from({ length: MAX_WAITING + 300 }, (_, i) => revise("mem_late", `wording ${String(i)}`));
    for (let i = 0; i < all.length; i += 200) await send(log, ...all.slice(i, i + 200));
    while (cursor(s) < all.length) applied(s, await page(log, cursor(s)));
    await send(log, save("mem_late", "first"));
    const r = applied(s, await page(log, cursor(s)));
    expect([r.landed.length, r.more]).toEqual([MAX_LANDED, true]);
    const landed = [...r.landed];
    for (let n = -1; n !== 0; ) {
      const more = retryAside(s, { handlers: HANDS });
      n = more.length;
      expect(n).toBeLessThanOrEqual(MAX_LANDED);
      landed.push(...more);
    }
    expect(landed).toEqual(all.map((a) => a.id));
    expect(s.syncRead((t) => [t.waiting().length, t.aside().length])).toEqual([0, 0]);
  });

  test("a change to a memory on a delete's 24 hours waits; to an erased one it is finished with", async () => {
    const log = new FakeLog(() => clock);
    const s = await synced(log);
    const id = s.put({ type: "memory", kind: "fact", body: "The old door code." });
    expect(holdForRemoval(s, id).ok).toBe(true);
    await send(log, revise(id, "The new door code."));
    expect(applied(s, await page(log)).counts.waiting).toBe(1);
    s.appendRemovalRecord({ memoryId: id, stage: "dark", actor: "self" });
    chaseRemoved(s, id);
    // Its words left the kept entry with it.
    expect(s.syncRead((t) => t.waiting().map((x) => [x.action.includes("door code"), x.blanked_at !== null]))).toEqual([[false, true]]);
    await send(log, revise(id, "Another door code."));
    const r = applied(s, await page(log, cursor(s)));
    expect(r.counts.moot).toBe(1);
  });

  test("words of a memory erased here are kept nowhere when they arrive afterwards, whatever brings them", async () => {
    const log = new FakeLog(() => clock);
    const s = await synced(log);
    const id = s.put({ type: "memory", kind: "fact", body: "The locker combination." });
    s.appendRemovalRecord({ memoryId: id, stage: "dark", actor: "self" });
    chaseRemoved(s, id);
    const other = s.put({ type: "memory", kind: "fact", body: "Something else." });
    const settle = { pair: "ctr_1", a: other, b: id };
    const late: AnyAction[] = [
      save(id, "The locker combination."),
      { ...save(id, "The locker combination."), id: newActionId(), kind: "hologram" },
      { ...save(id, "The locker combination."), id: newActionId(), format: ENTRY_FORMAT + 1 },
      { ...save(id, "x"), id: newActionId(), payload: { memory: "The locker combination." } },
      { ...save("mem_new", "x"), id: newActionId(), kind: "settle", needs: [other, id], words: [other, id], payload: { ...settle, note: "The locker combination." } },
    ];
    await send(log, ...late);
    const p = await page(log);
    const torn: LogPage = { ...p, entries: [...p.entries, { seq: 6, receivedAt: 0, action: { body: "The locker combination." } }], through: 6 };
    expect(applied(s, torn, {}).counts).toMatchObject({ moot: 5, aside: 1, applied: 0 });
    const d = new Database(paths.operational(join(root, "here")), { readonly: true });
    for (const t of SYNC_TABLES) expect(JSON.stringify(d.query(`SELECT * FROM ${t}`).all())).not.toContain("locker");
    d.close();
  });

  test("a page cut off halfway leaves nothing, and is read again whole", async () => {
    const log = new FakeLog(() => clock);
    const s = await synced(log);
    await send(log, save("mem_a", "a"), save("mem_b", "b"), save("mem_c", "c"));
    const full = Object.assign(new Error("full"), { code: "SQLITE_FULL" });
    const handlers: Partial<Handlers> = { ...HANDS, save: (ctx) => { if (ctx.payload.memory.id === "mem_b") throw full; return HANDS.save!(ctx); } };
    const p = await page(log);
    expect(() => applyIncoming(s, p, { handlers })).toThrow("full");
    expect([bodies(s), cursor(s)]).toEqual([[], 0]);
    expect(applied(s, await page(log, 0, 2)).counts.applied).toBe(2);
    expect(applied(s, await page(log, cursor(s))).counts.applied).toBe(1);
    expect(bodies(s)).toEqual(["a", "b", "c"]);
  });

  test("it takes nothing with sync off, in a read-only session, from another log, or past its place", async () => {
    const log = new FakeLog(() => clock);
    await send(log, save("mem_a", "a"));
    const p = await page(log);
    expect(applyIncoming(store("off"), p)).toEqual({ ok: false, reason: "off" });
    const s = await synced(log);
    expect(applyIncoming(s, { ...p, after: 4 })).toEqual({ ok: false, reason: "gap" });
    expect(applyIncoming(s, { ...p, log: "log_other" })).toEqual({ ok: false, reason: "other-log" });
    expect(applyIncoming(store("here", { observer: true }), p)).toEqual({ ok: false, reason: "stands-down" });
    expect(bodies(s)).toEqual([]);
  });

  test("a kind nobody has built a handler for is kept for the build that has one", async () => {
    const log = new FakeLog(() => clock);
    const s = await synced(log);
    await send(log, save("mem_a", "a"));
    expect(applied(s, await page(log), { save: notBuilt }).counts.aside).toBe(1);
    expect(retryAside(s, { handlers: HANDS, again: true })).toHaveLength(1);
    expect(bodies(s)).toEqual(["a"]);
  });
});

describe("recording what a door did", () => {
  const door = (s: Store, body: string, meta: Record<string, unknown> = {}): string =>
    s.withAction(
      () => s.put({ type: "memory", kind: "fact", body }),
      (id) => [{ kind: "save", payload: { memory: { ...asWritten(id, body), meta } } }],
    );

  test("with sync off the door writes as it did, and nothing is described or kept", () => {
    const s = store();
    let asked = 0;
    s.withAction(() => s.put({ type: "memory", kind: "fact", body: "Plain." }), () => { asked += 1; return []; });
    expect(asked).toBe(0);
    expect(bodies(s)).toEqual(["Plain."]);
    expect(s.syncRead((t) => t.unsent())).toEqual([]);
  });

  test("with sync on the change and its action land together, or neither does", async () => {
    const s = await synced(new FakeLog(() => clock));
    const id = door(s, "Together.");
    const [q] = s.syncRead((t) => t.unsent()) ?? [];
    expect(JSON.parse(q?.action ?? "{}")).toMatchObject({ kind: "save", at: clock, format: ENTRY_FORMAT, words: [id], computer: s.syncRead((t) => t.computer()) });
    expect(() => s.withAction(() => s.put({ type: "memory", kind: "fact", body: "Neither." }), () => { throw new Error("cut"); })).toThrow("cut");
    expect(bodies(s)).toEqual(["Together."]);
    expect(s.syncRead((t) => t.unsent())).toHaveLength(1);
  });

  test("a write that returns a promise doesn't compile", () => {
    const s = store();
    // @ts-expect-error it would commit before it wrote
    const never = (): unknown => s.withAction(async () => s.put({ type: "memory", kind: "fact", body: "Late." }), () => []);
    expect(typeof never).toBe("function");
  });

  test("what arrives is not recorded as done here, and what was done here comes back as nothing", async () => {
    const log = new FakeLog(() => clock);
    const s = await synced(log);
    door(s, "Mine.");
    const [q] = s.syncRead((t) => t.unsent()) ?? [];
    await send(log, JSON.parse(q!.action) as AnyAction, save("mem_theirs", "Theirs."));
    const r = applied(s, await page(log), { ...HANDS, save: (ctx) => { door(ctx.store, ctx.payload.memory.body); return { is: "applied" }; } });
    expect(r.counts).toMatchObject({ already: 1, applied: 1 });
    expect(s.syncRead((t) => t.unsent())).toHaveLength(1);
  });

  test("a receipt for an entry that changed since marks nothing; a sent one keeps its place and not its words", async () => {
    const s = await synced(new FakeLog(() => clock));
    const id = door(s, "The spare key is under the pot.");
    const read = s.syncRead((t) => t.unsent())![0]!;
    s.appendRemovalRecord({ memoryId: id, stage: "dark", actor: "self" });
    chaseRemoved(s, id);
    expect(s.syncStep((t) => t.markSent(read.action_id, read.rev, 1, clock))).toBe(false);
    const now = s.syncRead((t) => t.unsent())![0]!;
    expect(now.action).not.toContain("spare key");
    expect(s.syncStep((t) => t.markSent(now.action_id, now.rev, 1, clock))).toBe(true);
    const kept = door(s, "The gate sticks.");
    const gate = s.syncRead((t) => t.unsent())![0]!;
    s.syncStep((t) => t.markSent(gate.action_id, gate.rev, 2, clock));
    expect(s.syncRead((t) => t.unsent())).toEqual([]);
    expect(s.readProse(kept).body).toBe("The gate sticks.");
  });

  test("a folder's path or a lived day in a draft stops the action, never the memory", async () => {
    const s = await synced(new FakeLog(() => clock));
    door(s, "Saved all the same.", { scope: "/work/shop" });
    expect(bodies(s)).toEqual(["Saved all the same."]);
    expect(s.syncRead((t) => t.unsent())).toEqual([]);
    const meta = { writtenDay: 4, usedDay: 2, scope: "/work/shop", origin: { scope: "/work/shop", session: "s1" }, topic: "the shop", files: ["/work/a", "b"], craftBornDay: 1, eventDay: "2026-10-01" };
    expect(travelMeta(meta)).toEqual({ origin: { session: "s1" }, topic: "the shop", files: ["b"], eventDay: "2026-10-01" });
    expect(strayIn({ memory: { body: "/etc/hosts", meta: travelMeta(meta) } })).toBeNull();
    expect(strayIn({ memory: { meta } })).toBe("memory.meta.writtenDay");
  });

  test("what stays on this computer keeps every later change to it here too, and only the named settings travel", async () => {
    const s = await synced(new FakeLog(() => clock));
    const id = s.put({ type: "memory", kind: "fact", body: "Fenced." });
    s.syncStep((t) => t.keepHere(id, "fenced", clock));
    s.withAction(() => s.revise(id, { body: "Fenced still." }), () => [
      { kind: "revise", payload: { id, saw: "", body: "Fenced still.", model: null, reason: "corrected" } },
      { kind: "setting", payload: { key: "dream.setting", value: "auto" } },
      { kind: "setting", payload: { key: "onboarding.done", value: "1" } },
    ]);
    expect(s.syncRead((t) => t.unsent().map((q) => q.kind))).toEqual(["setting"]);
  });

  test("an older build writing to a synced store leaves the moment it began, once; off or alike it leaves nothing", async () => {
    const s = await synced(new FakeLog(() => clock));
    const gap = (): string | undefined => s.syncRead((t) => t.get(STATE.GAP_SINCE)) ?? undefined;
    s.put({ type: "memory", kind: "fact", body: "Alike." });
    expect(gap()).toBeUndefined();
    s.syncStep((t) => t.set(STATE.WRITER_LEVEL, "9"));
    s.setMeta("anything", "1");
    expect(gap()).toBeUndefined();
    s.put({ type: "memory", kind: "fact", body: "Unrecorded." });
    clock += HOUR;
    s.put({ type: "memory", kind: "fact", body: "Again." });
    expect(gap()).toBe(String(NOON));
  });
});

describe("use marks", () => {
  test("one mark per memory per day, the strongest, whatever order they come in", () => {
    const marks = [
      { date: "2026-11-30", tier: "shown", at: 5, computer: "cmp_a" },
      { date: "2026-11-30", tier: "referenced", at: 9, computer: "cmp_b" },
      { date: "2026-11-30", tier: "referenced", at: 7, computer: "cmp_a" },
      { date: "2026-12-01", tier: "engaged", at: 8, computer: "cmp_a" },
    ] as const;
    const end = (name: string, order: readonly number[]): unknown => {
      const s = store(name);
      s.put({ id: "mem_used", type: "memory", kind: "fact", body: "Used." });
      for (const i of [...order, ...order]) expect(s.creditMark({ memoryId: "mem_used", ...marks[i]! }).credited).toBeNull();
      expect(s.physicsOf("mem_used").uses).toBe(0);
      return s.syncRead((t) => [t.use("mem_used", "2026-11-30"), t.use("mem_used", "2026-12-01")]);
    };
    const one = end("one", [0, 1, 2, 3]);
    expect(one).toMatchObject([{ tier: "referenced", at: 7 }, { tier: "engaged" }]);
    expect(end("two", [3, 2, 1, 0])).toEqual(one);
  });
});

describe("the log, as the fake keeps it", () => {
  test("a number is never given twice, a blanked entry keeps its place, and a reset is a new log", async () => {
    const log = new FakeLog(() => clock);
    const { log: id } = await log.identity();
    await send(log, save("mem_a", "secret words"), save("mem_b", "b"));
    expect(await log.blank(id, ["mem_a"])).toEqual({ ok: true, blanked: 1 });
    const p = await page(log);
    expect(p.entries.map((e) => e.seq)).toEqual([1, 2]);
    expect(JSON.stringify(p)).not.toContain("secret words");
    const s = await synced(log);
    expect(applied(s, p).counts).toMatchObject({ blank: 1, applied: 1 });
    expect(await log.append(id, [revise("mem_a", "secret again")])).toMatchObject({ receipts: [{ state: "refused", reason: "erased" }] });
    const next = await log.reset("asked");
    expect(next.log).not.toBe(id);
    expect(await log.read(id, 2)).toEqual({ ok: false, reason: "other-log", log: next.log });
  });

  test("an undo counts when it reaches the account inside the 24 hours, and not after", async () => {
    const log = new FakeLog(() => clock);
    const { log: id } = await log.identity();
    await send(log, action("hold", { id: "mem_a", heldAt: clock, with: null, unnamed: false }), action("hold", { id: "mem_b", heldAt: clock, with: null, unnamed: false }));
    clock += 23 * HOUR;
    expect(await log.append(id, [action("release", { id: "mem_a", heldAt: NOON })])).toMatchObject({ receipts: [{ state: "accepted" }] });
    clock += 2 * HOUR;
    expect(await log.append(id, [action("release", { id: "mem_b", heldAt: NOON })])).toMatchObject({ receipts: [{ state: "refused", reason: "too-late" }] });
  });

  test("a night is one computer's: first come, kept by asking again, taken over once it lapses, never run twice", async () => {
    const log = new FakeLog(() => clock);
    const { log: id } = await log.identity();
    await send(log, save("mem_a", "a"));
    const ask = (computer: string, at = 1): ReturnType<FakeLog["claimNight"]> => log.claimNight(id, { date: "2026-12-01", computer, cursor: at, forMs: HOUR });
    expect(await ask("cmp_a", 0)).toMatchObject({ won: false, why: "behind" });
    const a = await ask("cmp_a");
    expect(a).toMatchObject({ won: true, again: false });
    expect(await ask("cmp_b")).toMatchObject({ won: false, why: "held", by: "cmp_a" });
    expect(await ask("cmp_a")).toMatchObject({ won: true, again: true });
    clock += 2 * HOUR;
    const b = await ask("cmp_b");
    expect(b).toMatchObject({ won: true, again: false });
    const token = (c: unknown): string => (c as { token: string }).token;
    expect(await log.endNight(id, { date: "2026-12-01", token: token(a), how: "done" })).toBe(false);
    expect(await log.endNight(id, { date: "2026-12-01", token: token(b), how: "done" })).toBe(true);
    clock += 24 * HOUR;
    expect(await ask("cmp_a")).toMatchObject({ won: false, why: "done" });
    // The one that takes over mints the same ids, so what the first had sent is not sent again.
    const step = { ...save("mem_gist", "gist"), id: nightActionId("2026-12-01", "gist-1") };
    await send(log, step, { ...step, computer: "cmp_b" });
    expect((await page(log, 1)).entries).toHaveLength(1);
  });
});

describe("a memory as its door wrote it", () => {
  test("it carries everything on the row that travels, reads on arrival, and leaves the folder behind", async () => {
    const s = await synced(new FakeLog(() => clock));
    const id = s.put({
      type: "memory", kind: "fact", title: "The stall", body: "The stall opens on Saturdays.", eventDate: "2026-12-05", occurredOn: "2026-11", saidBy: "owner", status: "planned",
      about: "work", source: "authored", origin: { session: "s1", scope: "/work/stall", ref: "prp_1", spanHash: "abc" }, meta: { remind: "day", usedDay: 3 }, tags: ["market"],
    });
    s.addFeelings(id, [{ whose: "owner", core: "happy", emotion: "hopeful", strength: 0.5, carriedBy: "the first stall" }], { provenance: [{ id: "fel_theirs" }] });
    s.syncStep((t) => t.setAddress("/work/stall", "github.com/ab/stall", clock));
    const m = asWrittenOf(s, id)!;
    expect(m).toMatchObject({ eventDate: "2026-12-05", saidBy: "owner", status: "planned", about: "work", project: "github.com/ab/stall", origin: { session: "s1", spanHash: "abc" }, tags: [{ tag: "market", via: "write" }], feelings: [{ id: "fel_theirs", carriedBy: "the first stall" }] });
    expect(JSON.stringify(m)).not.toContain("/work/stall");
    expect(JSON.stringify(m)).not.toContain("usedDay");
    expect([payloadFault("save", JSON.parse(JSON.stringify({ memory: m }))), strayIn({ memory: m })]).toEqual([null, null]);
    // The same feeling again is refused by its id, so an action applied twice can't double it.
    expect(() => s.addFeelings(id, [{ whose: "owner", core: "happy", emotion: "hopeful", strength: 0.5 }], { provenance: [{ id: "fel_theirs" }] })).toThrow();
    expect(s.feelingsFor(id)).toHaveLength(1);
  });

  test("every column of a memory either travels or says why it stays", () => {
    store();
    const d = new Database(paths.operational(join(root, "here")), { readonly: true });
    const columns = (d.query("PRAGMA table_info(memories)").all() as { name: string }[]).map((c) => c.name).sort();
    d.close();
    expect([...SENT_COLUMNS, ...Object.keys(COLUMNS_THAT_STAY)].sort()).toEqual(columns);
  });
});

describe("the lists", () => {
  test("every reason a memory is archived for has a merge-day answer", () => {
    expect(Object.keys(MERGE_DAY_ARCHIVES).sort()).toEqual(Object.keys(LEAVING).sort());
  });

  test("a payload is checked field by field, and a field it doesn't know is let through", () => {
    const good = save("mem_a", "a").payload as Record<string, unknown>;
    expect(payloadFault("save", good)).toBeNull();
    expect(payloadFault("save", { ...good, later: 1 })).toBeNull();
    expect(payloadFault("use", { id: "mem_a", on: "yesterday", tier: "engaged", session: null, cued: false })).toBe("on");
  });
});
