/**
 * The round (`adapters/sync/round.ts`): several computers over one log, in the
 * order real ones meet. Each has its own store and memory server; the log is
 * the in-memory one. Invented text; hermetic.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openServer } from "../src/adapters/mcp/index.js";
import { gitAddress, noteFolder, normalAddress } from "../src/adapters/sync/folders.js";
import { foldersFenced } from "../src/adapters/scopes.js";
import { SyncStopped } from "../src/adapters/sync/http-log.js";
import { run } from "../src/adapters/cli/index.js";
import { snapshot } from "../src/adapters/cli/snapshot.js";
import { Store } from "../src/core/store/index.js";
import { sweepHeldRemovals } from "../src/adapters/cli/removal.js";
import { ROUND, clearSync, syncRound, turnOn } from "../src/adapters/sync/round.js";
import type { RoundOptions, RoundReport } from "../src/adapters/sync/round.js";
import { syncLine, syncNotes, syncState } from "../src/adapters/sync/state.js";
import { MAX_WAITING } from "../src/core/sync/apply.js";
import { asWritten } from "../src/core/sync/as-written.js";
import { FakeLog } from "../src/core/sync/fake-log.js";
import type { AccountLog } from "../src/core/sync/log.js";
import { envelope } from "../src/core/sync/merge/queue.js";
import { newActionId } from "../src/core/sync/record.js";
import type { Action, ActionDraft, AnyAction, MemoryAsWritten, Ref } from "../src/core/sync/types.js";
import { STATE, SYNC_TABLES } from "../src/core/sync/tables.js";
import { MAX_ENTRY_BYTES } from "../src/core/sync/wire.js";
import { computer, picture } from "./sync-d-fixture.js";
import type { Computer } from "./sync-d-fixture.js";

const NOON = Date.UTC(2026, 11, 1, 12);
const DAY = 86_400_000;
let root: string;
let log: FakeLog;
let open: Computer[];

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-d-round-"));
  open = [];
  log = new FakeLog(() => Math.max(NOON, ...open.map((c) => c.now)));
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
const round = (c: Computer, opts: RoundOptions = {}, over: Partial<AccountLog> = {}): Promise<RoundReport> =>
  syncRound(c.store, () => ({ ...through(log), ...over }), opts);
function through(l: FakeLog): AccountLog {
  return {
    identity: () => l.identity(),
    append: (...x) => l.append(...x),
    read: (...x) => l.read(...x),
    blank: (...x) => l.blank(...x),
    reset: (...x) => l.reset(...x),
    claimNight: (...x) => l.claimNight(...x),
    endNight: (...x) => l.endNight(...x),
  };
}
const save = async (c: Computer, text: string): Promise<Ref> => String((await c.remember({ text }))["id"]);
const correct = (c: Computer, id: Ref, body: string): unknown => c.did(() => c.store.revise(id, { body, reason: "correction" }));
const logged = async (): Promise<unknown[]> => {
  const page = await log.read((await log.identity()).log, 0, 1_000);
  return page.ok ? page.entries.map((e) => e.action) : [];
};
const unsent = (c: Computer): AnyAction[] => (c.store.syncRead((t) => t.unsent(10_000)) ?? []).map((q) => JSON.parse(q.action) as AnyAction);
const state = (c: Computer, key: string): string | undefined => c.store.syncRead((t) => t.get(key)) ?? undefined;
const notes = (c: Computer): string => syncNotes(syncState(c.store), c.store).join("\n");
const same = (...cs: Computer[]): void => {
  for (const c of cs.slice(1)) expect({ who: c.name, holds: picture(c) }).toEqual({ who: c.name, holds: picture(cs[0]!) });
};

test("with folder settings that can't be read nothing of a folder is sent, it says so, and it goes once they can", async () => {
  const [a, b] = [await add("a"), await add("b")];
  a.store.fenceWith(() => null);
  const id = await save(a, "The kiln needs two hours to cool.");
  await round(a);
  await round(b);
  expect(b.store.row(id)).toBeUndefined();
  // None there, and some that won't read.
  expect(notes(a)).toContain("1 memory waits on this computer: this memory has no settings beside it");
  writeFileSync(join(root, "scopes.json"), "{");
  expect(notes(a)).toContain("1 memory waits on this computer: the folder settings");
  // The round got to its end, and the first line doesn't read as if everything went.
  const line = (): string => syncLine(syncState(a.store), a.store);
  expect(line()).toMatch(/last up to date .+, but for 1 memory that waits here\.$/);
  a.store.fenceWith(() => false);
  await round(a);
  await round(b);
  expect(b.store.row(id)).toBeDefined();
  expect(notes(a)).not.toContain("waits on this computer");
  expect(line()).not.toContain("waits");
});

test("status, with one folder off and another's setting unreadable: each says what waits and why, and none of it reads as about to go", async () => {
  const a = await add("a");
  writeFileSync(join(root, "scopes.json"), "{");
  const said = syncNotes({ ...syncState(a.store), signedIn: true, toSend: 4, heldForFolders: 1, heldForOffFolders: 2 }, a.store);
  expect(said).toEqual([
    "4 changes on this computer haven't been sent, what waits for its folder included.",
    `1 memory waits on this computer: the folder settings (${join(root, "scopes.json")}) can't be read, so which folders keep theirs here can't be told. Nothing new of it was sent. Once that file is right, it goes, or stays if its folder keeps its memories here.`,
    "2 memories that your account already has were changed here, in a folder that is off or read only now. What is new about them stays on this computer, and goes if the folder is turned on again. What was shared before stays shared.",
  ]);
  expect(syncNotes({ ...syncState(a.store), signedIn: true, toSend: 1, heldForFolders: 0, heldForOffFolders: 0 }, a.store)).toEqual(["1 change on this computer still to send."]);
});

/** Laptop and desk have X; the laptop corrects it while off, the desk deletes it; the laptop is on again. */
async function correctedAndDeleted(): Promise<{ a: Computer; b: Computer; old: Ref; next: Ref; from: number }> {
  const [a, b] = [await add("a"), await add("b")];
  const old = await save(a, "The quill kettle is in the attic.");
  for (const c of [a, b, a]) await round(c);
  a.store.syncStep((t) => t.turnOff());
  await a.server.call("recall", { ids: [old] });
  const said = (await a.server.call("remember", { text: "The quill kettle is in the hall.", updates: old, how: "corrected" })).structuredContent;
  const next = String(said["id"]);
  expect(a.store.row(old)?.archived).toBe(1);
  await b.server.call("recall", { ids: [old] });
  expect((await b.server.call("remember", { remove: { id: old } })).structuredContent["remove"]).toMatchObject({ ok: true });
  await round(b);
  const from = (await log.identity()).head;
  turnOn(a.store, (await log.identity()).log);
  return { a, b, old, next, from };
}
const undone = async ({ a, b, old, next }: Awaited<ReturnType<typeof correctedAndDeleted>>): Promise<void> => {
  // Everybody is level while it is on its delete.
  for (const c of [a, b, a]) await round(c);
  await b.server.call("remember", { remove: { id: old, undo: true } });
  for (const c of [b, a, b, a]) await round(c);
  for (const c of [a, b]) expect([c.name, c.store.row(old)?.archived, c.store.row(next)?.archived]).toEqual([c.name, 1, 0]);
};

test("what waited is not dropped because the other side is on a delete: it goes, and holds once that is undone", async () => {
  await undone(await correctedAndDeleted());
});

test("cut short while the rows are read anew, nothing that waited is lost", async () => {
  const w = await correctedAndDeleted();
  for (let i = 0; i < 40; i += 1) await save(w.a, `The quill shelf ${String(i)} was oiled.`);
  // But for the note that the correction still says most of the deleted one, which the delete brings as it is heard here.
  const ids = (): string[] => w.a.store.syncRead((t) => t.db.all<{ k: string }>("SELECT kind || json_extract(action, '$.needs') AS k FROM sync_queue WHERE state = 'queued' AND kind <> 'delete.found' ORDER BY k").map((r) => r.k)) ?? [];
  // The rows are queued, and the log read; then each write in turn is the last there is.
  await round(w.a, {}, { read: () => Promise.reject(new SyncStopped("offline")) });
  const was = ids();
  let cuts = 0;
  for (let at = 1; at < 60; at += 1) {
    let n = 0;
    const step = w.a.store.syncStep.bind(w.a.store);
    w.a.store.syncStep = ((f: never, o: never) => {
      // Only the writes of the second reading, in `freshRows`.
      if (new Error().stack?.includes("queueingRows") === true && ++n === at) throw new Error("cut");
      return step(f, o);
    }) as never;
    const r = await round(w.a, {}, { append: () => Promise.reject(new SyncStopped("offline")) });
    w.a.store.syncStep = step as never;
    if (r.stopped === "offline") break;
    expect(r.stopped).toBe("here");
    cuts += 1;
    expect(ids()).toEqual(was);
  }
  expect(cuts).toBeGreaterThan(1);
  await undone(w);
});

for (const when of ["between the reading and the sending", "between the first batch and the second"] as const)
  describe(`${when}: a batch goes by how things are when it is sent`, () => {
    /** Eight memories from before sync, and `did` at that moment of their first round. Answers which went, as each batch had them. */
    const first = async (did: (a: Computer, ids: readonly Ref[]) => unknown): Promise<{ a: Computer; ids: Ref[]; sent: string[]; stopped: RoundReport["stopped"] }> => {
      const a = await computer(root, "a", log, NOON, { keep: true });
      open.push(a);
      const ids: Ref[] = [];
      // The last two in a folder of their own.
      const shut = openServer({ dir: a.dir, session: "sess_shut", scope: "/work/shut", storeNow: () => a.now, timeZone: "UTC" });
      for (let i = 0; i < 8; i += 1) {
        a.now += 1_000;
        const r = (await (i < 6 ? a.server : shut).call("remember", { text: `The quill${String(i)}feather ferry left the harbour late.` })).structuredContent;
        ids.push(String(r["id"]));
      }
      shut.counterpart.close();
      turnOn(a.store, (await log.identity()).log);
      const sent: string[] = [];
      let once = false;
      const now = async (): Promise<void> => {
        if (!once) await ((once = true), did(a, ids));
      };
      const between = when.startsWith("between the reading");
      const append: AccountLog["append"] = async (at, batch) => {
        sent.push(JSON.stringify(batch));
        const answer = await log.append(at, batch);
        if (!between) await now();
        return answer;
      };
      // The reading of the log ends before anything is sent, and comes after the rows were queued.
      const read: AccountLog["read"] = async (...x) => {
        const page = await log.read(...x);
        if (between) await now();
        return page;
      };
      const { stopped } = await round(a, { batch: 2 }, { append, read });
      expect(once).toBe(true);
      return { a, ids, sent, stopped };
    };
    const last = "quill7feather";

    test("a memory deleted: none of its words go, its delete does, and an undo sends it whole", async () => {
      const { a, ids, sent, stopped } = await first(async (x, all) => {
        await x.server.call("recall", { ids: [all[7]!] });
        const r = (await x.server.call("remember", { remove: { id: all[7] } })).structuredContent as { remove: { ok: boolean } };
        expect(r.remove.ok).toBe(true);
      });
      expect(stopped).toBeNull();
      expect(sent.join()).not.toContain(last);
      expect(sent.join()).toContain("quill6feather");
      expect(sent.join()).toContain('"kind":"hold"');
      await round(a);
      expect(JSON.stringify(await logged())).not.toContain(last);
      const b = await add("b");
      await round(b);
      expect(b.store.row(ids[7]!)).toBeUndefined();
      await a.server.call("remember", { remove: { id: ids[7], undo: true } });
      for (const c of [a, a, b]) await round(c);
      expect(b.store.row(ids[7]!)?.body).toContain(last);
      expect(unsent(a)).toEqual([]);
    });

    test("its folder turned off: none of it goes, and the rest does", async () => {
      const { sent, stopped } = await first((x) => {
        x.store.fenceWith((f) => f === "/work/shut");
      });
      expect(stopped).toBeNull();
      expect(sent.join()).not.toMatch(/quill[67]feather/);
      expect(sent.join()).toContain("quill5feather");
    });

    test("sync turned off: no batch goes after it", async () => {
      const { sent, stopped } = await first((x) => x.store.syncStep((t) => t.turnOff()));
      expect(stopped).toBe("off");
      expect(sent).toHaveLength(when.startsWith("between the reading") ? 0 : 1);
    });
  });

test("a folder turned off while what it holds waits to be sent: that stays; what may have gone already is followed, until the account is a new one", async () => {
  const a = await add("a");
  const off = (folder: boolean): void => a.store.fenceWith((f) => folder && f === "/work/a");
  const sent = async (): Promise<string> => {
    const { log: id } = await log.identity();
    const page = await log.read(id, 0, 1_000);
    return page.ok ? JSON.stringify(page.entries.map((e) => e.action)) : "";
  };
  off(false);
  await round(a);
  await a.remember({ text: "The zanzibar kiln needs two hours to cool.", tags: ["zanzitag"], people: ["Zanziquill"] });
  expect(unsent(a).map((x) => x.kind)).toContain("save");
  off(true);
  await round(a);
  await round(a);
  expect(await sent()).not.toMatch(/zanz/i);
  expect(unsent(a)).toEqual([]);

  // Sent, and no answer came: the account may have it, so it goes on, and so does what is done to it.
  off(false);
  const tried = await save(a, "The awning sticks when it rains.");
  const dropped = { append: () => Promise.reject(new SyncStopped("offline")) };
  expect((await round(a, {}, dropped)).stopped).toBe("offline");
  off(true);
  await round(a);
  expect(await sent()).toContain("awning");
  a.store.reinforce(tried, a.store.livedDay(), "referenced", { session: "s" });
  expect(unsent(a).length).toBeGreaterThan(0);
  await round(a);

  // The same, and then the account begins again: the new one never had it.
  off(false);
  await save(a, "The gutter hums in a north wind.");
  await round(a, {}, dropped);
  off(true);
  log = new FakeLog(() => NOON);
  for (let i = 0; i < 2; i += 1) expect((await round(a)).stopped).toBeNull();
  expect(await sent()).not.toMatch(/gutter|awning|zanz/i);
});

test("a delete beats a correction made apart, whichever reaches the account first, and both end erased", async () => {
  for (const first of ["delete", "correction"] as const) {
    const [a, b] = [await add(`a-${first}`), await add(`b-${first}`)];
    const swept = (c: Computer): Promise<RoundReport> => round(c, { between: () => void sweepHeldRemovals(c.store, { now: c.now }) });
    const id = await save(a, `The kiln needs two hours to cool, ${first}.`);
    for (const c of [a, b]) await swept(c);
    await a.server.call("recall", { ids: [id] });
    await a.server.call("remember", { remove: { id } });
    expect(a.store.holdState(id)).not.toBeNull();
    correct(b, id, `The kiln needs three hours to cool, ${first}.`);
    for (const c of first === "delete" ? [a, b, a] : [b, a, b]) expect((await swept(c)).stopped).toBeNull();
    for (const c of open) c.now += DAY + 3_600_000;
    for (const c of [a, b, a, b]) await swept(c);
    for (const c of [a, b]) expect([c.name, c.store.isErased(id)]).toEqual([c.name, true]);
    const page = await log.read((await log.identity()).log, 0, 10_000);
    expect(JSON.stringify(page)).not.toContain(`hours to cool, ${first}`);
  }
});

test("a replacement that waits, here or set aside, keeps no print of the old words once they are erased", async () => {
  const [a, b] = [await add("a"), await add("b")];
  const [old, by] = [await save(a, "The kiln needs two hours to cool."), await save(a, "The kiln needs a whole night to cool.")];
  const print = a.store.row(old)!.content_hash;
  await round(a);
  await round(b);
  a.did(() => a.store.supersedeInto(old, by, "replaced"));
  const keeps = (c: Computer): boolean => JSON.stringify(c.store.syncRead((t) => ["sync_queue", "sync_aside", "sync_state", "sync_clashes"].map((x) => t.db.all(`SELECT * FROM ${x}`)))).includes(print);
  expect(keeps(a)).toBe(true);
  // On the other it is set aside: it came with a newer format.
  const sent = unsent(a).find((x) => x.kind === "supersede")!;
  await log.append((await log.identity()).log, [{ ...sent, id: "act_newer", format: 99 }]);
  await round(b);
  expect(keeps(b)).toBe(true);
  for (const c of [a, b]) {
    const io = { out: () => undefined, err: () => undefined, prompt: async () => old };
    expect(await run(["remove", old, "--confirm", "--dir", c.dir], { io, now: () => c.now })).toBe(0);
    expect([c.name, keeps(c)]).toEqual([c.name, false]);
  }
});

test("gone back to the copy from before sync, and turned on again: what was deleted since is deleted again", async () => {
  const a = await add("a");
  const id = await save(a, "The kiln needs two hours to cool.");
  const copy = join(root, "copy");
  expect(snapshot(a.store, copy).ok).toBe(true);
  await round(a);
  const io = { out: () => undefined, err: () => undefined, prompt: async () => id };
  expect(await run(["remove", id, "--confirm", "--dir", a.dir], { io, now: () => a.now })).toBe(0);
  await round(a);
  const was = Store.open({ dir: copy });
  expect(was.row(id)).toBeDefined();
  was.syncStep((t) => clearSync(t)); // The real one is made before sync is ever on.
  turnOn(was, (await log.identity()).log);
  for (let i = 0; i < 2; i += 1) expect((await syncRound(was, () => through(log))).stopped).toBeNull();
  // As any delete from another computer: put away at once, and its words gone a day later.
  expect(was.holdState(id)).not.toBeNull();
  sweepHeldRemovals(was, { now: was.now() + DAY + 3_600_000 });
  expect(was.isErased(id)).toBe(true);
  was.close();
});

test("a memory put away for a reason in somebody's own words reaches a computer that joins once the log's words are gone", async () => {
  const [a, b] = [await add("a"), await add("b")];
  const [old, by, away] = [await save(a, "The kiln needs two hours to cool."), await save(a, "The kiln needs a whole night to cool."), await save(a, "The blue glaze runs when it is put on too thick.")];
  a.did(() => a.store.supersedeInto(old, by, "I measured it again"));
  a.did(() => a.store.archive(away, "we stopped using it"));
  await round(a);
  await round(b);
  same(a, b);
  // As the account does a day later: the words leave the log, and its rows go in again for who comes next.
  const { log: id } = await log.identity();
  const page = await log.read(id, 0, 1_000);
  if (!page.ok) throw new Error(page.reason);
  await log.blank(id, [], page.entries.map((e) => e.action as AnyAction).filter((x) => x.words.length > 0).map((x) => x.id));
  b.store.syncStep((t) => t.set(ROUND.ROWS_OWED, "again"));
  await round(b);
  const late = await add("late");
  await round(late);
  same(a, late);
  expect(late.store.row(old)!.superseded_by).toBe(by);
  expect(late.store.syncRead((t) => [t.waiting(), t.aside()])).toEqual([[], []]);
});

describe("a memory two computers each had goes by two ids, and a later computer is told both", () => {
  const Y = "mem_00000000000y";
  const WORDS = "The kiln needs two hours to cool.";
  /** The row as it is sent again, and what was done to it under its other id. */
  async function row(): Promise<{ readonly id: Ref; readonly late: Computer; readonly again: AnyAction; give(...of: AnyAction[]): Promise<void> }> {
    const [a, late] = [await add(`a${String(open.length)}`), await add(`late${String(open.length)}`)];
    const id = await save(a, WORDS);
    const again = entry({ kind: "save", payload: { memory: asWritten(a.store, id)!, names: [Y] } });
    return { id, late, again, give: async (...of) => {
      expect((await log.append((await log.identity()).log, of)).ok).toBe(true);
      expect((await round(late)).stopped).toBeNull();
    } };
  }
  const entry = (draft: ActionDraft): AnyAction => envelope({ id: newActionId(), ...draft }, "cmp_elsewhere", NOON + 1);
  const revised = (): AnyAction => entry({ kind: "revise", payload: { id: Y, saw: "", body: "The kiln needs three hours to cool.", model: null, reason: "correction" } });
  const hold = { kind: "hold", payload: { id: Y, heldAt: NOON, with: null, unnamed: false } } as const;
  const everything = (c: Computer): string => JSON.stringify([...SYNC_TABLES, "memories", "versions"].map((t) => c.store.syncRead((x) => x.db.all(`SELECT * FROM ${t}`))));

  test("a correction under the other id lands, before the memory and after it", async () => {
    for (const first of [true, false]) {
      const { id, late, again, give } = await row();
      await give(...(first ? [revised(), again] : [again, revised()]));
      expect([first, late.store.row(id)?.body]).toEqual([first, "The kiln needs three hours to cool."]);
      expect(late.store.syncRead((t) => t.waiting())).toEqual([]);
      log = new FakeLog(() => NOON + 2);
    }
  });

  test("known here by its other id it is that memory; two that are both here stay two", async () => {
    const { id, late, again, give } = await row();
    await give(entry({ kind: "save", payload: { memory: { ...(again.payload as { memory: MemoryAsWritten }).memory, id: Y, body: "The kiln cools in two hours." } } }));
    await give(again);
    expect([late.store.row(id), late.store.syncRead((t) => t.here(id))]).toEqual([undefined, Y]);
    const Z = "mem_00000000000z";
    await give(entry({ kind: "save", payload: { memory: { ...(again.payload as { memory: MemoryAsWritten }).memory, id: Z, body: "The glaze is blue." } } }));
    await give(entry({ kind: "save", payload: { memory: (again.payload as { memory: MemoryAsWritten }).memory, names: [Z] } }));
    expect(late.store.row(Z)?.body).toBe("The glaze is blue.");
    expect(late.store.syncRead((t) => t.here(Z))).toBe(Z);
  });

  test("a delete under the other id holds and erases it, before the memory and after it", async () => {
    for (const first of [true, false]) for (const way of ["hold", "erase"] as const) {
      const { id, late, again, give } = await row();
      const del = way === "hold" ? entry(hold) : entry({ kind: "erase", payload: { id: Y, heldAt: null } });
      await give(...(first ? [del, again] : [again, del]));
      const out = (): boolean => late.store.row(id) === undefined || late.store.holdState(id) !== null || late.store.isErased(id);
      expect([first, way, out()]).toEqual([first, way, true]);
      late.now += DAY + 3_600_000;
      await round(late, { between: () => void sweepHeldRemovals(late.store, { now: late.now }) });
      if (way === "hold") await give(entry({ kind: "erase", payload: { id: Y, heldAt: NOON } }));
      late.now += DAY + 3_600_000;
      await round(late, { between: () => void sweepHeldRemovals(late.store, { now: late.now }) });
      expect([first, way, everything(late).includes("two hours to cool")]).toEqual([first, way, false]);
      // Sent once more by a computer that hadn't heard: it stays gone.
      await give({ ...again, id: newActionId() });
      expect([first, way, everything(late).includes("two hours to cool")]).toEqual([first, way, false]);
      log = new FakeLog(() => NOON + 2);
    }
  });

  test("its delete undone under the other id, the memory that waited for that comes in", async () => {
    const { id, late, again, give } = await row();
    await give(entry(hold), again);
    expect(late.store.row(id)).toBeUndefined();
    await give(entry({ kind: "release", payload: { id: Y, heldAt: NOON } }));
    expect([late.store.row(id)?.body, late.store.syncRead((t) => t.here(Y))]).toEqual([WORDS, id]);
  });
});

test("an entry read with its words gone, and sent again with them, lands", async () => {
  const [a, b] = [await add("a"), await add("b")];
  const id = await save(a, "The kiln needs two hours to cool.");
  await round(a);
  const gone = { read: async (...x: Parameters<FakeLog["read"]>) => {
    const page = await log.read(...x);
    return page.ok ? { ...page, entries: page.entries.map((e) => ({ ...e, action: { ...(e.action as AnyAction), payload: null } as AnyAction })) } : page;
  } };
  await round(b, {}, gone);
  expect(b.store.row(id)).toBeUndefined();
  // The same entries once more, now whole.
  b.store.syncStep((t) => t.db.run("DELETE FROM sync_state WHERE key = ?", STATE.CURSOR));
  await round(b);
  expect(b.store.row(id)).toBeDefined();
});

describe("a round", () => {
  test("brings two computers to the same memory, in small pages, and again changes nothing", async () => {
    const [a, b] = [await add("a"), await add("b")];
    const ids = [await save(a, "The kiln needs two hours to cool."), await save(a, "The glaze is kept under the stairs."), await save(b, "The tide table hangs by the door.")];
    correct(a, ids[0]!, "The kiln needs three hours to cool.");
    for (const c of [a, b, a]) expect((await round(c, { batch: 1 })).stopped).toBeNull();
    expect(Object.keys(picture(a)).sort()).toEqual(expect.arrayContaining([...ids].sort()));
    same(a, b);
    for (const c of [a, b]) expect(await round(c)).toMatchObject({ stopped: null, landed: 0, sent: 0 });
  });

  test("off, or with no account to reach, leaves everything as it was and catches up later", async () => {
    const [a, b] = [await add("a"), await add("b")];
    const id = await save(a, "The kiln needs two hours to cool.");
    const offline = { read: () => Promise.reject(new SyncStopped("offline")) };
    expect((await round(a, {}, offline)).stopped).toBe("offline");
    const first = JSON.parse(state(a, ROUND.TROUBLE)!) as { since: number };
    a.now += DAY;
    expect((await round(a, {}, offline)).stopped).toBe("offline");
    // How long it has been going on, not when it was last tried.
    expect(JSON.parse(state(a, ROUND.TROUBLE)!)).toMatchObject({ code: "offline", since: first.since, at: a.now });
    expect(unsent(a)).toHaveLength(1);
    a.store.syncStep((t) => t.turnOff());
    expect((await round(a)).stopped).toBe("off");
    a.store.syncStep((t) => t.turnOn());
    expect((await round(a)).stopped).toBeNull();
    expect(state(a, ROUND.TROUBLE)).toBeUndefined();
    await round(b);
    expect(b.store.row(id)).toBeDefined();
  });

  test("an answer that never came: sent again, it is one entry", async () => {
    const [a, b] = [await add("a"), await add("b")];
    await save(a, "The kiln needs two hours to cool.");
    const lost = { append: async (l: string, x: readonly AnyAction[]) => (await log.append(l, x), Promise.reject(new SyncStopped("offline"))) as never };
    expect((await round(a, {}, lost)).stopped).toBe("offline");
    // It may have arrived, and the queue says so.
    expect(a.store.syncRead((t) => t.unsent())?.[0]?.tried_at).toBe(a.now);
    expect(await round(a)).toMatchObject({ stopped: null, sent: 1 });
    expect((await log.identity()).head).toBe(1);
    await round(b);
    same(a, b);
  });

  test("one too big stays with its reason, and the ones after it go", async () => {
    const [a, b] = [await add("a"), await add("b")];
    const big = a.store.put({ type: "memory", kind: "fact", body: "The long list of glazes." });
    a.did(() => undefined, () => [{ kind: "save", payload: { memory: { ...asWritten(a.store, big)!, body: "x".repeat(MAX_ENTRY_BYTES) } } }]);
    const id = await save(a, "The glaze is kept under the stairs.");
    expect(await round(a)).toMatchObject({ stopped: null, sent: 1, refused: 1 });
    expect(a.store.syncStep((t) => t.db.all("SELECT reason FROM sync_queue WHERE state = 'refused'"))).toEqual([{ reason: "too-big" }]);
    expect(notes(a)).toContain("1 change is too big to send (over 1 MB), and only on this computer.");
    await round(b);
    expect(b.store.row(id)).toBeDefined();
    expect(a.store.row(big)).toBeDefined();
  });

  test("a full account still takes a delete, and the rest waits", async () => {
    const a = await add("a");
    const id = await save(a, "The glaze is kept under the stairs.");
    await round(a);
    await save(a, "The tide table hangs by the door.");
    a.did(() => undefined, () => [{ kind: "hold", payload: { id, heldAt: a.now, with: null, unnamed: false } }]);
    const full = { append: (l: string, x: readonly AnyAction[]) => (x.every((e) => e.kind === "hold") ? log.append(l, x) : Promise.reject(new SyncStopped("full"))) };
    expect(await round(a, {}, full)).toMatchObject({ stopped: "full", sent: 1 });
    expect(unsent(a).map((q) => q.kind)).toEqual(["save"]);
    expect(notes(a)).toContain("your online memory is full, so new changes wait on this computer (deletes still go through)");
    expect(await round(a)).toMatchObject({ stopped: null, sent: 1 });
  });

  test("two at once: the second stands aside, and a lease left by a killed one runs out", async () => {
    const a = await add("a");
    await save(a, "The glaze is kept under the stairs.");
    const [x, y] = await Promise.all([round(a), round(a)]);
    expect([x.stopped, y.stopped]).toEqual([null, "busy"]);
    a.store.syncStep((t) => t.set(ROUND.LEASE, `gone ${String(Date.now() + 1_000)}`));
    expect((await round(a)).stopped).toBe("busy");
    a.store.syncStep((t) => t.set(ROUND.LEASE, `gone ${String(Date.now() - 1)}`));
    expect((await round(a)).stopped).toBeNull();
  });

  test("an entry nobody here can read is set aside, a broken one too, and the rest carry on", async () => {
    const [a, b] = [await add("a"), await add("b")];
    const raw = (id: string, kind: string, payload: unknown): AnyAction => ({ id, computer: "cmp_later", at: NOON, format: 1, kind, needs: [], words: [], payload }) as never;
    await log.append((await log.identity()).log, [raw("act_new", "hologram", { any: 1 }), raw("act_bad", "save", { memory: { id: 7 } })]);
    const id = await save(a, "The tide table hangs by the door.");
    await round(a);
    expect((await round(b)).stopped).toBeNull();
    expect(b.store.row(id)).toBeDefined();
    expect(b.store.syncRead((t) => t.aside().map((x) => [x.action_id, x.reason.split(":")[0]]))).toEqual([["act_new", "unknown-kind"], ["act_bad", "payload"]]);
    expect(notes(b)).toContain("1 change was made by a newer Counterparts. It is kept,");
    expect(notes(b)).toContain("1 change from your other computers couldn't be used here.");
  });
});

test("a server that never follows its own log stops the round, and doesn't hold it", async () => {
  const a = await add("a");
  const odd = { read: async () => ({ ok: false, reason: "other-log", log: `log_${String(Math.random()).slice(2)}` }) as never };
  expect((await round(a, {}, odd)).stopped).toBe("unreadable");
});

describe("computers that come and go", () => {
  test("a week offline, both writing: caught up in one round each", async () => {
    const [a, b] = [await add("a"), await add("b")];
    const id = await save(a, "The kiln needs two hours to cool.");
    await round(a);
    await round(b);
    for (let d = 0; d < 7; d += 1) {
      a.now += DAY;
      b.now = a.now + 60_000;
      await save(a, `On day ${String(d)} the harbour was full of ${["herring", "cod", "crab", "mackerel", "squid", "plaice", "eels"][d]!}.`);
      await save(b, `The ${["first", "second", "third", "fourth", "fifth", "sixth", "seventh"][d]!} letter to the boatyard went out.`);
      await round(a);
    }
    correct(a, id, "The kiln needs three hours to cool.");
    correct(b, id, "The kiln needs four hours to cool.");
    await round(a);
    await round(b);
    await round(a);
    same(a, b);
    expect(a.store.readProse(id).body).toContain("four");
    expect(a.store.versions(id).map((v) => v.body).join()).toContain("three");
    // A third, from the log alone.
    const c = await add("c", a.now + DAY);
    await round(c, { batch: 3 });
    same(a, c);
  });

  test("a computer put back from an older backup takes back what it had itself sent since", async () => {
    const [a, b] = [await add("a"), await add("b")];
    await save(a, "The kiln needs two hours to cool.");
    await round(a);
    a.server.counterpart.close();
    cpSync(a.dir, join(root, "backup"), { recursive: true });
    open = open.filter((c) => c !== a);
    const later = await reopen("a", a.now);
    const since = await save(later, "The glaze is kept under the stairs.");
    await round(later);
    later.server.counterpart.close();
    open = open.filter((c) => c !== later);
    rmSync(a.dir, { recursive: true, force: true });
    cpSync(join(root, "backup"), a.dir, { recursive: true });
    const back = await reopen("a", later.now);
    expect(back.store.row(since)).toBeUndefined();
    await round(back);
    await round(b);
    expect(back.store.row(since)).toBeDefined();
    same(back, b);
  });
  async function reopen(name: string, now: number): Promise<Computer> {
    const c = await computer(root, name, log, now, { keep: true });
    open.push(c);
    return c;
  }

  test("sync turned on over a memory that was already lived in, then the account's log emptied: nothing is lost", async () => {
    const [a, b] = [await add("a"), await add("b")];
    a.store.syncStep((t) => t.turnOff());
    const old = String((await a.remember({ text: "The kiln was bought at an auction in spring." }))["id"]);
    expect(unsent(a)).toEqual([]);
    turnOn(a.store, (await log.identity()).log);
    await round(a);
    await round(b);
    expect(b.store.row(old)).toBeDefined();
    const since = await save(b, "The tide table hangs by the door.");
    await round(b);
    await log.reset("restored");
    await round(a);
    await round(b);
    await round(a);
    same(a, b);
    expect(a.store.row(since)).toBeDefined();
    const c = await add("c");
    await round(c);
    for (const id of [old, since]) expect(c.store.row(id)).toBeDefined();
  });

  test("what an older build wrote without recording it is sent by the next round", async () => {
    const [a, b] = [await add("a"), await add("b")];
    const id = a.store.put({ type: "memory", kind: "fact", body: "The flue was swept in spring." });
    await round(a);
    await round(b);
    expect(b.store.row(id)).toBeUndefined();
    a.store.syncStep((t) => t.set("gapSince", String(a.now)));
    await round(a);
    await round(b);
    expect(b.store.row(id)).toBeDefined();
    expect(state(a, "gapSince")).toBeUndefined();
  });
});

describe("a folder by its git address", () => {
  const repo = (name: string, config: string): string => {
    const at = join(root, name);
    mkdirSync(join(at, ".git"), { recursive: true });
    writeFileSync(join(at, ".git", "config"), config);
    return at;
  };

  test("a short name only this computer knows is spelled out, a token in the path is no address, and a home folder kept in git names no folder", () => {
    const was = process.env["HOME"];
    const home = join(root, "me");
    mkdirSync(join(home, ".ssh"), { recursive: true });
    process.env["HOME"] = home;
    try {
      writeFileSync(join(home, ".gitconfig"), '[user]\n\tname = Somebody\n[url "https://github.com/"]\n\tinsteadOf = gh:\n');
      writeFileSync(join(home, ".ssh", "config"), "Host other github-work\n  User git\n  HostName github.com\nHost github.com\n  User git\n");
      ["gh:someone/kiln", "git@github-work:Someone/Kiln.git", "ssh://git@github-work/someone/kiln.git", "git@github.com:someone/kiln.git"].forEach((url, i) => expect([url, gitAddress(repo(`short${String(i)}`, `[remote "origin"]\n\turl = ${url}\n`))]).toEqual([url, "github.com/someone/kiln"]));
      mkdirSync(join(home, ".git"));
      writeFileSync(join(home, ".git", "config"), '[remote "origin"]\n\turl = https://github.com/someone/dotfiles\n');
      expect(gitAddress(home)).toBe("github.com/someone/dotfiles");
      expect(gitAddress(join(home, "clients", "kiln"))).toBeNull();
    } finally {
      if (was === undefined) delete process.env["HOME"];
      else process.env["HOME"] = was;
    }
    for (const path of ["token/abc/me/kiln", "me/q1w2e3r4t5y6u7i8o9p0a1s2d3f4g5h6j7/kiln", `ghp_${"a1B2".repeat(9)}/me/kiln`]) expect([path, normalAddress(`https://host.example/${path}`)]).toEqual([path, null]);
    expect(normalAddress("https://host.example/token-service/kiln")).toBe("host.example/token-service/kiln");
  });

  test("every way of writing one remote is one address, and a secret in it is dropped", () => {
    for (const url of ["git@github.com:Someone/Kiln.git", "https://github.com/someone/kiln", "https://me:s3cret@github.com/someone/kiln.git", "ssh://git@github.com:22/someone/kiln.git/"]) expect(normalAddress(url)).toBe("github.com/someone/kiln");
    for (const url of ["/srv/git/kiln.git", "file:///srv/git/kiln.git", "../kiln", "C:\\work\\kiln"]) expect(normalAddress(url)).toBeNull();
    // No piece of a password, and no name a path on somebody's server says.
    for (const url of ["https://me:pa/ss@word@host.example/o/r", "https://me:12/ss@host.example/o/r", "https://me:12/x?y@host.example/o/r", "https://me:p@ss/word@host.example/o/r", "me:pa/ss@word@host.example:o/r", "https://host.example/me;token=s3cret/kiln.git", "https://host.example/me/kiln.git;token=s3cret"]) expect(normalAddress(url)).toBeNull();
    for (const url of ["me@host.example:/home/me/kiln.git", "me@host.example:~/kiln.git", "ssh://host.example/~me/kiln", "ssh://me@host.example/Users/me/kiln", "host.example:/export/home/me/kiln"]) expect(normalAddress(url)).toBeNull();
    expect(normalAddress("git@github.com:home/assistant.git")).toBe("github.com/home/assistant");
    expect(normalAddress("git@host.example:team/kiln.git")).toBe("host.example/team/kiln");
  });

  test("a repository, a folder inside one, a worktree of one, and one with no remote", () => {
    const at = repo("kiln", '[core]\n\tbare = false\n[remote "upstream"]\n\turl = https://github.com/other/kiln\n[remote "origin"]\n\turl = git@github.com:someone/kiln.git\n');
    mkdirSync(join(at, "packages", "glaze"), { recursive: true });
    mkdirSync(join(at, ".git", "worktrees", "second"), { recursive: true });
    writeFileSync(join(at, ".git", "worktrees", "second", "commondir"), "../..\n");
    mkdirSync(join(root, "second"));
    writeFileSync(join(root, "second", ".git"), `gitdir: ${join(at, ".git", "worktrees", "second")}\n`);
    expect(gitAddress(at)).toBe("github.com/someone/kiln");
    expect(gitAddress(join(at, "packages", "glaze"))).toBe("github.com/someone/kiln#packages/glaze");
    expect(gitAddress(join(root, "second"))).toBe("github.com/someone/kiln");
    expect(gitAddress(repo("alone", "[core]\n"))).toBeNull();
  });

  test("a handoff that waited for its project lands once the folder is known", async () => {
    const [a, b] = [await add("a"), await add("b")];
    const [there, here] = ["there", "here"].map((n) => repo(n, '[remote "origin"]\n\turl = https://github.com/someone/kiln\n')) as [string, string];
    expect(noteFolder(a.store, there)).toBe(true);
    a.did(() => a.server.counterpart.handoffs.write({ scope: there, body: "The flue is half done.", session: "s1" }));
    await round(a);
    await round(b);
    expect(b.server.counterpart.handoffs.readAll(here)).toEqual([]);
    expect(noteFolder(b.store, here)).toBe(true);
    await round(b);
    expect(b.server.counterpart.handoffs.readAll(here).map((x) => x.body)).toEqual(["The flue is half done."]);
  });
});

test("handoffs of a project never opened here keep nothing else out, and end after 30 days", async () => {
  const [a, b] = [await add("a"), await add("b")];
  const at = (name: string): string => {
    mkdirSync(join(root, name, ".git"), { recursive: true });
    writeFileSync(join(root, name, ".git", "config"), '[remote "origin"]\n\turl = https://github.com/someone/kiln\n');
    return join(root, name);
  };
  noteFolder(a.store, at("there"));
  a.did(() => a.server.counterpart.handoffs.write({ scope: join(root, "there"), body: "The flue is half done.", session: "s1" }));
  await round(a);
  await round(b);
  // One real entry, as often as the limit on what may wait.
  const one = JSON.parse(b.store.syncRead((t) => t.waiting())![0]!.action) as Action<"handoff.write">;
  const many = Array.from({ length: MAX_WAITING }, (_, i) => ({ ...one, id: `act_many${String(i)}`, words: [`mem_many${String(i)}`], payload: { ...one.payload!, memory: { ...one.payload!.memory, id: `mem_many${String(i)}` } } }) as AnyAction);
  const to = (await log.identity()).log;
  for (let i = 0; i < many.length; i += 200) await log.append(to, many.slice(i, i + 200));
  // A change to a memory that comes only after it.
  const late = { ...one, id: "act_late", kind: "mark.tags", needs: ["mem_late"], words: ["mem_late"], payload: { id: "mem_late", added: [{ tag: "kiln", via: "said" }], removed: [] } } as unknown as AnyAction;
  await log.append(to, [late]);
  await round(b);
  const waits = (): readonly (string | null)[] => b.store.syncRead((t) => [...t.waiting(), ...t.aside()])!.map((r) => r.reason);
  expect(waits().filter((r) => r === "no-folder-for-project")).toHaveLength(MAX_WAITING + 1);
  expect(waits().filter((r) => r !== "no-folder-for-project")).toEqual(["not-here-yet"]);
  const notes = syncNotes({ ...syncState(b.store), signedIn: true }, b.store).join(" ");
  expect(notes).toContain("handoffs wait for a project you haven't opened on this computer.");

  b.now += 31 * 86_400_000;
  await round(b);
  expect(waits()).toEqual(["not-here-yet"]);
  noteFolder(b.store, at("here"));
  await round(b);
  expect(b.server.counterpart.handoffs.readAll(join(root, "here"))).toEqual([]);
}, 60_000);

describe("rows read anew before they are sent", () => {
  /** Two that share, then `a` off, something new there meanwhile, and a change on `b` so that the log brings something. */
  async function offMeanwhile(): Promise<{ a: Computer; b: Computer; kept: Ref; fresh: Ref }> {
    const [a, b] = [await add("a"), await add("b")];
    const kept = await save(a, "The kiln needs two hours to cool.");
    await round(a);
    await round(b);
    a.store.syncStep((t) => t.turnOff());
    const fresh = await save(a, "The awning sticks when it rains.");
    a.store.tagMemory(kept, ["workshop"], "write");
    b.did(() => b.store.archive(kept, "no longer so"));
    await round(b);
    return { a, b, kept, fresh };
  }
  const on = async (c: Computer): Promise<void> => void turnOn(c.store, (await log.identity()).log);

  test("cut when the old ones had gone and the new weren't there yet: the next round reads them, and nothing is missing", async () => {
    const { a, b, kept, fresh } = await offMeanwhile();
    await on(a);
    // Up to the cut: the rows queued, the log read, the rows taken out.
    await round(a, {}, { append: () => Promise.reject(new SyncStopped("offline")), read: () => Promise.reject(new SyncStopped("offline")) });
    expect(state(a, ROUND.ROWS_AT)).toBeDefined();
    a.store.syncStep((t) => t.takeOut(t.allUnsent().map((q) => ({ action_id: q.action_id, night: null })), a.now));
    expect(unsent(a)).toEqual([]);
    expect((await round(a)).stopped).toBeNull();
    await round(b);
    expect([state(a, ROUND.ROWS_AT), state(a, STATE.GAP_SINCE)]).toEqual([undefined, undefined]);
    expect([a, b].map((c) => [c.store.row(kept)!.archived, c.store.row(fresh)?.archived])).toEqual([[1, 0], [1, 0]]);
    same(a, b);
  });

  test("more old rows than one write lets go", async () => {
    const { a, b } = await offMeanwhile();
    a.store.syncStep(() => {
      for (let i = 0; i < 700; i += 1) a.store.put({ type: "memory", kind: "fact", body: `Invented note ${String(i)} about the ferry.`, salience: { novelty: null, relevance: 0.5, emotional: 0, predictive: 0 } });
    });
    await on(a);
    expect((await round(a)).stopped).toBeNull();
    await round(b);
    expect(b.store.list({ type: "memory" })).toHaveLength(702);
    expect(unsent(a)).toEqual([]);
  }, 60_000);

  test("its folder was turned off while sync was off: what is new there stays", async () => {
    const { a, b, fresh } = await offMeanwhile();
    a.store.fenceWith(foldersFenced(join(root, "scopes.json")));
    writeFileSync(join(root, "scopes.json"), JSON.stringify({ version: 1, scopes: { "/work/a": { mode: "off", since: "2026-12-01T00:00:00.000Z" } } }));
    await on(a);
    for (let i = 0; i < 2; i += 1) await round(a);
    await round(b);
    const page = await log.read((await log.identity()).log, 0, 1_000);
    expect(JSON.stringify(page)).not.toMatch(/awning|workshop/);
    expect(b.store.row(fresh)).toBeUndefined();
  });
});
