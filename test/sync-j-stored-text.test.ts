/**
 * MASTER'S NEW READINGS AND SYNC, where the two meet (builder J, 2027-01-02):
 * WHAT IS SENT IS THE STORED TEXT, never what is shown (`Store#asShown` leaves a deleted memory's words out of a night
 * for the 24 hours of an undo, and sent so they would be gone on every other computer after one); AN ERASE EMPTIES WHAT
 * IT NAMES and nothing besides; A FORGOTTEN MEMORY SAID AGAIN is back everywhere. Real stores and rounds; invented text;
 * hermetic.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ownerRemoval, sweepHeldRemovals } from "../src/adapters/cli/removal.js";
import { syncRound, turnOn } from "../src/adapters/sync/round.js";
import { mayBeSaidIn } from "../src/core/store/night-quotes.js";
import { likeThese } from "../src/core/sync/says-it.js";
import { STATE } from "../src/core/sync/tables.js";
import { FakeLog } from "../src/core/sync/fake-log.js";
import { computer } from "./sync-d-fixture.js";
import type { AnyAction, Ref } from "../src/core/sync/types.js";
import type { Computer } from "./sync-d-fixture.js";

const TODAY = "2026-12-01";
let root: string;
let log: FakeLog;
let open: Computer[];
let clock: number;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-j-stored-"));
  clock = Date.UTC(2026, 11, 1, 12);
  log = new FakeLog(() => clock);
  open = [];
});
afterEach(() => {
  for (const c of open) c.server.counterpart.close();
  rmSync(root, { recursive: true, force: true });
});
async function add(name: string, keep = false): Promise<Computer> {
  const c = await computer(root, name, log, clock, { keep });
  for (const d of ["2026-11-29", "2026-11-30", TODAY]) c.store.advanceClock(d);
  open.push(c);
  return c;
}
async function rounds(...cs: Computer[]): Promise<void> {
  for (let i = 0; i < 3; i += 1) for (const c of cs) expect((await syncRound(c.store, () => log, { between: () => void sweepHeldRemovals(c.store) })).stopped).toBeNull();
}
const on = async (c: Computer): Promise<void> => void turnOn(c.store, (await log.identity()).log);
const save = async (c: Computer, text: string): Promise<Ref> => String((await c.remember({ text }))["id"]);
const logged = async (): Promise<AnyAction[]> => {
  const page = await log.read((await log.identity()).log, 0, 1_000);
  if (!page.ok) throw new Error(page.reason);
  return page.entries.map((e) => e.action as AnyAction);
};
/** A dream of last night, as a night leaves it, that was shown `seen`. */
const dreamt = (c: Computer, id: Ref, text: string, seen: Ref): void =>
  void c.store["ops"].run("INSERT INTO dreams (id, day, date, state, started_at, finished_at, title, journal, shown) VALUES (?, 1, ?, 'journaled', ?, ?, 'A frame', ?, ?)", id, TODAY, clock, clock, text, JSON.stringify([seen]));
const journal = (c: Computer, id: Ref): string => c.store["ops"].get<{ journal: string }>("SELECT journal FROM dreams WHERE id = ?", id)?.journal ?? "";

const SECRET = "The copper lantern under the mill stairs belongs to Orsolya.";
const NIGHT = `I rowed along a quiet canal. ${SECRET} Then the light went out.`;

describe("what is sent is the stored text", () => {
  test("no sync code reads through the shown store", () => {
    const at = join(import.meta.dir, "..");
    const files = ["src/core/sync", "src/core/sync/handlers", "src/core/sync/merge", "src/adapters/sync", "hosted/src"].flatMap((d) => readdirSync(join(at, d)).filter((f) => f.endsWith(".ts") && (d !== "hosted/src" || f.startsWith("sync-"))).map((f) => join(d, f)));
    expect(files.length).toBeGreaterThan(40);
    expect(files.filter((f) => /asShown|shownStore|SeenNights|SeenReasons|store\/shown/.test(readFileSync(join(at, f), "utf8")))).toEqual([]);
  });

  test("a night that says a memory in its 24 hours waits for the end of them, and after an undo it goes as it is stored", async () => {
    const a = await add("laptop", true);
    const ids = [await save(a, SECRET), await save(a, "The canal froze over in the second week.")] as const;
    dreamt(a, "drm_early", NIGHT, ids[1]);
    await a.server.call("recall", { ids: [ids[0]] });
    await a.server.call("remember", { remove: { id: ids[0] } });
    expect(a.store.holdState(ids[0])).not.toBeNull();
    // Shown without it, and stored with it: or this test asks nothing.
    expect(a.store.asShown().dream("drm_early")?.journal).not.toContain("copper lantern");
    expect(journal(a, "drm_early")).toBe(NIGHT);

    const shown = a.store.asShown.bind(a.store);
    a.store.asShown = (): never => {
      throw new Error("sync read the store as it is shown");
    };
    await on(a);
    await rounds(a);
    const told = async (): Promise<unknown[]> => (await logged()).filter((x) => x.kind === "night").map((x) => (x.payload as { journal: unknown }).journal);
    expect(await told()).toEqual([]);
    a.store.asShown = shown;
    await a.server.call("recall", { handle: "deleted" });
    await a.server.call("remember", { remove: { id: ids[0], undo: true } });
    await rounds(a);
    expect(a.store.holdState(ids[0])).toBeNull();
    expect(await told()).toEqual([NIGHT]);
  });
});

describe("an erase empties what it names, and nothing else", () => {
  /** What it says; whether an erase of `gone` finds it there. */
  const NIGHTS: readonly (readonly [string, boolean])[] = [
    [NIGHT, true],
    // Nearly: half a sentence's words of meaning.
    ["I dreamt that Orsolya's copper lantern hung beneath the stairs of a mill.", true],
    ["The canal was wide, and nobody spoke of light.", false],
    // Six words in a row that are everybody's: three others have them.
    ["As I said to them at the gate, the boat was late.", false],
  ];
  test("dreams and a reason, by one measure", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const gone = await save(a, `${SECRET} She told me so at the gate.`);
    const other = await save(a, "The canal froze over in the second week.");
    for (const x of ["baker", "miller", "ferryman"]) await save(a, `The ${x} waited; he told me so at the gate.`);
    NIGHTS.forEach(([text], i) => dreamt(a, `drm_n${String(i)}`, text, other));
    dreamt(a, "drm_plain", "Somebody told me so at the gate, and I woke.", other);
    await a.server.call("remember", { settle: { holds: other, over: await save(a, "The canal never freezes."), how: "changed", why: "Orsolya saw it from the mill stairs, by the copper lantern." } });
    a.store.syncStep((t) => t.set(STATE.ROWS_OWED, "new"));
    await rounds(a, b);
    const dreams = [...NIGHTS.map((_, i) => `drm_n${String(i)}`), "drm_plain"];
    const was = new Map(dreams.map((d) => [d, journal(a, d)]));
    expect(dreams.map((d) => journal(b, d) === was.get(d))).toEqual(dreams.map(() => true));

    ownerRemoval(a.store, { targetId: gone, actor: "owner", reason: "asked", requestedAt: clock });
    const emptied = dreams.filter((d) => journal(a, d) !== was.get(d));
    expect(emptied).toEqual(NIGHTS.flatMap(([, found], i) => (found ? [`drm_n${String(i)}`] : [])));
    await rounds(a, b);
    const erase = (await logged()).filter((x) => x.kind === "erase").map((x) => x.payload as { rows?: readonly string[]; parts?: readonly string[] });
    expect(erase.length).toBeGreaterThan(0);
    for (const e of erase) expect((e.rows ?? []).filter((r) => r.startsWith("drm_")).sort()).toEqual(emptied);
    // Whole, as on every other computer: nobody can cut there what never came.
    for (const d of emptied) expect([journal(a, d), journal(b, d)]).toEqual([journal(b, d), journal(a, d)]);
    for (const d of emptied) expect(journal(a, d)).toStartWith("[This dream's journal was redacted");
    expect(JSON.stringify(a.store["ops"].all("SELECT why FROM contradiction_settles"))).not.toContain("copper");
  });

  test("what could be said in a text is never missed by the quick look before the slow one", async () => {
    const a = await add("laptop");
    const said = [SECRET, "Orsolya", "9471", "I hate him", "灯笼在磨坊的楼梯下面放着", "It was late."];
    const texts = [NIGHT, "I dreamt that Orsolya's copper lantern hung beneath the stairs of a mill.", "Orsolya wrote 9471 on the wall, and I hate him.", "昨夜我梦见灯笼在磨坊的楼梯下面放着，很安静。", "Nothing at all."];
    let found = 0;
    for (const s of said) {
      const says = likeThese(a.store, [a.did(() => a.store.put({ type: "memory", kind: "fact", body: s }))]);
      for (const t of texts) if (says(t)) ((found += 1), expect([s, t, mayBeSaidIn([t])(s)]).toEqual([s, t, true]));
    }
    expect(found).toBeGreaterThan(4);
  });
});

describe("a forgotten memory said again", () => {
  const WORDS = "The herring nets are mended in the long shed.";
  const forget = (c: Computer, id: Ref): void => void c.did(() => c.store.archive(id, "pruned"));
  const live = (c: Computer, id: Ref): boolean => c.store.row(id)?.archived === 0;

  test("is back on a computer that had forgotten it too, as strong as said today", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = await save(a, WORDS);
    await rounds(a, b);
    for (const c of [a, b]) forget(c, id);
    b.did(() => b.store.updatePhysics(id, { fade: 0.25 }));
    for (const d of ["2026-12-02", "2026-12-03"]) for (const c of [a, b]) c.store.advanceClock(d);
    await rounds(a, b);
    expect([live(a, id), live(b, id)]).toEqual([false, false]);
    expect((await a.server.call("remember", { text: WORDS })).structuredContent).toMatchObject({ id });
    await rounds(a, b);
    expect([live(a, id), live(b, id)]).toEqual([true, true]);
    expect([b.store.physicsOf(id).fade, b.store.physicsOf(id).lastUsedDay]).toEqual([1, b.store.livedDay()]);
    expect(b.store.list({ type: "memory", archived: false }).filter((x) => b.store.row(x)?.body === WORDS)).toEqual([id]);
  });

  test("forgotten before sync was on, nobody had it: now they do", async () => {
    const a = await add("laptop", true);
    const id = await save(a, WORDS);
    forget(a, id);
    await on(a);
    const b = await add("desk");
    await rounds(a, b);
    expect(b.store.row(id)).toBeUndefined();
    await a.server.call("remember", { text: WORDS, title: "Where the nets are mended" });
    await rounds(a, b);
    expect([live(a, id), live(b, id), b.store.row(id)?.title]).toEqual([true, true, "Where the nets are mended"]);
  });

  test("a write that fails takes it back to forgotten, and says it was not kept", async () => {
    const a = await add("laptop");
    const id = await save(a, WORDS);
    forget(a, id);
    const real = a.store.restoreSuperseded.bind(a.store);
    a.store.restoreSuperseded = (): never => {
      throw new Error("the disk is full");
    };
    await a.server.call("remember", { text: WORDS, title: "Nets" }).catch(() => undefined);
    a.store.restoreSuperseded = real;
    expect([live(a, id), a.store.row(id)?.title]).toEqual([false, null]);
    expect((await a.server.call("remember", { text: WORDS })).structuredContent).toMatchObject({ id });
    expect(live(a, id)).toBe(true);
  });
});
