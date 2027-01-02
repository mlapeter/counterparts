/**
 * DELETES ON TWO COMPUTERS (`core/sync/deletes.ts`, builder E): on real stores, through the memory server's own
 * `remember` remove and undo, the worker's own sweep and the console's `remove --confirm`. Invented words only.
 * Hermetic: fresh folders per test, no network.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { run } from "../src/adapters/cli/index.js";
import { runDedup } from "../src/core/sleep/dedup.js";
import { sweepHeldRemovals, sweepSteps } from "../src/adapters/cli/removal.js";
import type { Io } from "../src/adapters/cli/index.js";
import { runOnce } from "../src/adapters/claude-code/bin/runner.js";
import { openServer } from "../src/adapters/mcp/index.js";
import { ROUND, syncRound, turnOn } from "../src/adapters/sync/round.js";
import { AGAIN_WORDS, ERASED_ONCE_ONLINE, deleteNews } from "../src/core/sync/deletes.js";
import { SyncStopped } from "../src/adapters/sync/http-log.js";
import { syncNotes, syncState } from "../src/adapters/sync/state.js";
import { MADE_OF_KEPT, MADE_OF_ONLY_HERE, ONLY_HERE } from "../src/core/sync/made-from.js";
import { FakeLog } from "../src/core/sync/fake-log.js";
import { claimHold, holdForRemoval, releaseHold, wordsAgain } from "../src/core/removal-hold.js";
import { contentHashCandidates } from "../src/core/sleep/dedup.js";
import { REDACTED_REFLECTION } from "../src/core/store/reflection-words.js";
import { asWritten } from "../src/core/sync/as-written.js";
import { DELETE_KEY, ROUND_DONE, TAKEN_OUT, owesFiles } from "../src/core/sync/delete-state.js";
import { computerOf, mergeStores } from "../src/core/sync/merge/stores.js";
import type { LogEntry } from "../src/core/sync/log.js";
import type { AnyAction, Ref } from "../src/core/sync/types.js";
import { computer } from "./sync-d-fixture.js";
import type { Computer } from "./sync-d-fixture.js";

const NOON = Date.UTC(2026, 11, 1, 12);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const MINUTES = 5 * 60_000;
const WORDS = "Odile keeps the spare greenhouse key under the blue watering can.";
const MARK = "blue watering can";
const OTHER = "Odile repaints the garden gate every third spring.";

let root: string;
let log: FakeLog;
let open: Computer[];
/** The account's own clock. */
let clock: number;
let priorEnv: string | undefined;

beforeEach(() => {
  priorEnv = process.env["COUNTERPARTS_DATA_DIR"];
  root = mkdtempSync(join(tmpdir(), "counterparts-sync-e-"));
  process.env["COUNTERPARTS_DATA_DIR"] = join(root, "never");
  clock = NOON;
  log = new FakeLog(() => clock);
  open = [];
});
afterEach(() => {
  for (const c of open) c.server.counterpart.close();
  if (priorEnv === undefined) delete process.env["COUNTERPARTS_DATA_DIR"];
  else process.env["COUNTERPARTS_DATA_DIR"] = priorEnv;
  rmSync(root, { recursive: true, force: true });
});

async function add(name: string): Promise<Computer> {
  const c = await computer(root, name, log, clock);
  open.push(c);
  return c;
}
/** Time passes, for everyone and the account. */
function pass(ms: number): void {
  clock += ms;
  for (const c of open) c.now = clock;
}

/** The worker's own pass: with no account of its own here, its local half, the erase sweep included. */
async function worker(c: Computer): Promise<void> {
  await runOnce({ config: { dataDir: c.dir, injectionBudgetBytes: 9000, snapshots: { daily: false } }, embedder: null, build: null, now: () => c.now } as Parameters<typeof runOnce>[0]);
}
/** One round with the account, as the worker runs it, and then the worker's own pass. */
async function round(c: Computer): Promise<void> {
  expect((await syncRound(c.store, () => log, { between: () => void sweepHeldRemovals(c.store, { now: c.now }) })).stopped).toBeNull();
  await worker(c);
}
async function rounds(...cs: Computer[]): Promise<void> {
  for (let i = 0; i < 2; i += 1) for (const c of cs) await round(c);
}

const sc = (r: { structuredContent?: Record<string, unknown> }): Record<string, unknown> => r.structuredContent ?? {};
async function save(c: Computer, text: string, more: Record<string, unknown> = {}): Promise<Ref> {
  return String((await c.remember({ text, ...more }))["id"]);
}
/** The delete and its undo, asked as a chat does: after seeing the memory. */
async function remove(c: Computer, id: Ref, undo = false): Promise<Record<string, unknown>> {
  await c.server.call("recall", undo ? { handle: "deleted" } : { ids: [id] });
  return sc(await c.server.call("remember", { remove: { id, ...(undo ? { undo: true } : {}) } }))["remove"] as Record<string, unknown>;
}
/** What a person finds when they look. */
async function found(c: Computer, id: Ref): Promise<boolean> {
  const ids = JSON.stringify(sc(await c.server.call("recall", { ids: [id] }))["memories"]);
  const asked = JSON.stringify(sc(await c.server.call("recall", { question: "Where is the spare greenhouse key?" }))["answer"] ?? "");
  const row = c.store.row(id);
  expect(asked.includes(MARK)).toBe(ids.includes(MARK));
  return ids.includes(MARK) && row !== undefined && row.body !== "";
}
async function confirm(c: Computer, id: Ref): Promise<string> {
  const lines: string[] = [];
  const io: Io = { out: (x) => lines.push(x), err: (x) => lines.push(x), prompt: async () => id };
  const code = await run(["remove", id, "--confirm", "--dir", c.dir], { io, now: () => c.now });
  if (code !== 0) throw new Error(lines.join("\n"));
  return lines.join("\n");
}

/** Every file of a store that still holds these words, in any case, as plain bytes. */
function holding(dir: string, words: string): string[] {
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (readFileSync(p).toString("latin1").toLowerCase().includes(words.toLowerCase())) out.push(p.slice(dir.length + 1));
    }
  };
  walk(dir);
  return out.sort();
}
async function entries(): Promise<LogEntry[]> {
  const page = await log.read((await log.identity()).log, 0, 10_000);
  if (!page.ok) throw new Error(page.reason);
  return [...page.entries];
}
const kinds = async (): Promise<string[]> => (await entries()).map((e) => (e.action as AnyAction).kind);
const inLog = async (words: string): Promise<boolean> => JSON.stringify(await entries()).toLowerCase().includes(words.toLowerCase());
/** In place: the row goes on with its words changed, and the old ones are a version of it. */
function reword(c: Computer, id: Ref, body: string): void {
  c.did(() => c.store.revise(id, { body, reason: "said better" }));
}
const news = (c: Computer): string => deleteNews(c.store).lines.join("\n");

describe("a delete on one computer", () => {
  test("hides the memory on the other as soon as it hears, and each erases its own after the first ask's 24 hours", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = await save(a, WORDS);
    const other = await save(a, OTHER);
    await rounds(a, b);
    expect(await found(b, id)).toBe(true);

    expect(await remove(a, id)).toMatchObject({ ok: true, reason: "held" });
    const at = a.store.holdState(id)!.at;
    await rounds(a, b);
    expect(await found(b, id)).toBe(false);
    expect(b.store.holdState(id)).toMatchObject({ at, claims: 0 });

    // Asked for again on the other, half a day on: no second day.
    pass(12 * HOUR);
    expect(await remove(b, id)).toMatchObject({ ok: true, reason: "already-held" });
    await rounds(a, b);
    expect(b.store.holdState(id)!.at).toBe(at);

    pass(12 * HOUR + 60_000);
    await rounds(a, b);
    for (const c of [a, b]) {
      expect(c.store.isErased(id)).toBe(true);
      expect(holding(c.dir, MARK)).toEqual([]);
      expect(c.store.row(other)!.body).toContain("garden gate");
    }
    expect(await inLog(MARK)).toBe(false);
    expect(await inLog("garden gate")).toBe(true);
  });

  test("the erased words are in no file of either store, no queue, nothing set aside, and not in the log", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    // Long enough to fill pages of its own, which an update alone leaves behind in the file.
    const long = `${WORDS} ${Array.from({ length: 900 }, (_, i) => `Shelf ${String(i)} holds seed tray ${String(i * 7)}.`).join(" ")} The last tray is marked saffron thistle.`;
    const id = await save(a, long, { tags: ["greenhouse"], feelings: [{ whose: "owner", feeling: "joyful", strength: 0.5, carriedBy: "smiling about the saffron thistle" }] });
    await rounds(a, b);
    // A correction that the other can't take yet sits aside there; one of its own sits in its queue.
    await a.remember({ text: `${WORDS} Since June it hangs by the saffron thistle.`, updates: id });
    await a.send();
    await remove(b, id);
    await b.receive();
    for (const w of [MARK, "saffron thistle"]) expect(holding(b.dir, w).length).toBeGreaterThan(0);
    await rounds(b, a);
    pass(DAY + HOUR);
    await rounds(b, a);
    for (const c of [a, b]) {
      expect(c.store.isErased(id)).toBe(true);
      expect(c.store.syncRead((t) => t.db.all("SELECT action FROM sync_queue UNION ALL SELECT action FROM sync_aside"))!.map((r) => String(r["action"])).filter((x) => x.includes("thistle") || x.includes(MARK))).toEqual([]);
    }
    const left = [a, b].flatMap((c) => c.store.list({ type: "memory", archived: false }).filter((x) => c.store.row(x)!.body.includes("thistle")));
    // The correction is a memory of its own when the door keeps both: it goes by its own delete.
    for (const x of new Set(left)) await remove(a, x);
    await rounds(a, b);
    pass(DAY + HOUR);
    await rounds(a, b);
    for (const c of [a, b]) for (const w of [MARK, "saffron thistle", "seed tray 2093"]) expect({ where: c.name, w, in: holding(c.dir, w) }).toEqual({ where: c.name, w, in: [] });
    for (const w of [MARK, "saffron thistle", "seed tray 2093"]) expect(await inLog(w)).toBe(false);
  });

  test("the console's own erase goes everywhere at once, and the other finishes it though the first never comes back", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = await save(a, WORDS);
    await rounds(a, b);
    await confirm(a, id);
    await a.send();
    // The laptop is never on again.
    await round(b);
    await round(b);
    expect(b.store.isErased(id)).toBe(true);
    expect(holding(b.dir, MARK)).toEqual([]);
    expect(await inLog(MARK)).toBe(false);
    expect(await found(b, id)).toBe(false);
  });

  test("an erase or a delete for a memory not here yet bars it", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = await save(a, WORDS);
    await remove(a, id);
    // The desk reads the delete alone, before the save.
    const queue = a.store.syncRead((t) => t.unsent(100))!.map((q) => JSON.parse(q.action) as AnyAction);
    const at = (await log.identity()).log;
    await log.append(at, queue.filter((x) => x.kind === "hold"));
    await b.receive();
    expect(b.store.holdState(id)).not.toBeNull();
    await rounds(a, b);
    expect(b.store.row(id)).toBeUndefined();
    pass(DAY + HOUR);
    await rounds(b, a);
    expect(a.store.isErased(id) && b.store.isErased(id)).toBe(true);
    expect([...holding(a.dir, MARK), ...holding(b.dir, MARK)]).toEqual([]);
    expect(await inLog(MARK)).toBe(false);
  });

  test("delete beats a correction in both orders", async () => {
    for (const first of ["delete", "correction"] as const) {
      const [a, b] = [await add(`laptop-${first}`), await add(`desk-${first}`)];
      const id = await save(a, `${first}: ${WORDS}`);
      await rounds(a, b);
      pass(HOUR);
      const correct = (): unknown => b.store.withAction(() => b.store.revise(id, { body: `${first}: the key moved to the amber lantern.`, reason: "corrected" }), () => [{ kind: "revise", payload: { id, saw: "x", body: `${first}: the key moved to the amber lantern.`, model: null, reason: "corrected" } }]);
      await remove(a, id);
      correct();
      if (first === "delete") await a.send();
      await b.send();
      await rounds(a, b);
      pass(DAY + HOUR);
      await rounds(a, b);
      for (const c of [a, b]) {
        expect(c.store.isErased(id)).toBe(true);
        expect(holding(c.dir, `${first}: the key`)).toEqual([]);
        expect(holding(c.dir, `${first}: Odile`)).toEqual([]);
      }
      expect(await inLog(`${first}: the key`)).toBe(false);
    }
  });
});

describe("what the delete meets on other computers", () => {
  test("a tag put on by itself: its word goes with the erase, from sync's own keys too, and from the log", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const [id, other] = [await save(a, WORDS), await save(a, OTHER)];
    await rounds(a, b);
    for (const c of [a, b]) c.did(() => c.store.tagMemory(id, [`quillfern ${c.name}`, "gatepost"], "said"));
    a.did(() => a.store.tagMemory(other, ["gatepost"], "said"));
    await rounds(a, b);
    expect(a.store.syncRead((t) => t.db.all("SELECT 1 FROM sync_state WHERE key LIKE '%quillfern%'"))).toHaveLength(1);
    await remove(a, id);
    await rounds(a, b);
    pass(DAY + HOUR);
    await rounds(a, b);
    for (const c of [a, b]) {
      expect([c.name, c.store.isErased(id), holding(c.dir, "quillfern")]).toEqual([c.name, true, []]);
      expect(c.store.tagsOf(other).map((t) => t.tag)).toEqual(["gatepost"]);
      expect(c.store.syncRead((t) => t.db.all("SELECT 1 FROM sync_state WHERE substr(key, 1, ?) = ?", `last.mark.tags.${id}`.length, `last.mark.tags.${id}`))).toEqual([]);
    }
    expect(await inLog("quillfern")).toBe(false);
  });

  for (const undoes of ["the other", "the same"] as const) {
    test(`corrected and deleted while sync was off, and undone on ${undoes} computer: the correction, its tag and its feeling come back everywhere`, async () => {
      const [a, b] = [await add("laptop"), await add("desk")];
      const id = await save(a, WORDS);
      await rounds(a, b);
      a.store.syncStep((t) => t.turnOff());
      const NEW = "Odile keeps the spare greenhouse key under the amber lantern, not the blue watering can.";
      a.store.revise(id, { body: NEW, reason: "corrected" });
      a.store.tagMemory(id, ["lantern"], "said");
      a.store.addFeelings(id, [{ whose: "owner", core: "calm", emotion: "relieved", strength: 0.5, carriedBy: "it was where she said" }]);
      pass(MINUTES);
      await remove(a, id);
      turnOn(a.store, (await log.identity()).log);
      await rounds(a, b);
      pass(HOUR);
      const c = undoes === "the other" ? b : a;
      await remove(c, id, true);
      await rounds(c, a, b);
      const late = await add("attic");
      await rounds(late, a, b);
      for (const x of [a, b, late]) {
        expect([x.name, x.store.isHeld(id), x.store.row(id)?.body, x.store.tagsOf(id).map((t) => t.tag), x.store.feelingsFor(id).map((f) => f.emotion)]).toEqual([x.name, false, NEW, ["lantern"], ["relieved"]]);
      }
      // Once: nothing is owed again.
      const n = (await entries()).length;
      await rounds(a, b);
      expect((await entries()).length).toBe(n);
    });
  }

  for (const by of ["said so at once", "settled after, with a reason"] as const) for (const first of ["the delete", "the correction"] as const) for (const then of ["kept", "let go"] as const) {
    test(`corrected on a computer that hadn't heard of the delete (${by}), ${first} in the log first, and ${then}: it stays, the person is told once where they asked, and none of the deleted words stay with it`, async () => {
      const [a, b] = [await add("laptop"), await add("desk")];
      const id = await save(a, WORDS);
      await rounds(a, b);
      pass(MINUTES);
      await remove(a, id);
      await b.server.call("recall", { ids: [id] });
      const next = String((await b.remember({ text: "The spare greenhouse key hangs at the neighbour's.", ...(by === "said so at once" ? { updates: id, how: "corrected" } : {}) }))["id"]);
      if (by !== "said so at once") {
        await b.server.call("recall", { ids: [id, next] });
        await b.server.call("remember", { settle: { holds: next, over: id, how: "corrected", why: "Ines moved it: it is no longer under the blue watering can." } });
        expect(JSON.stringify(b.store.contradictionSettles({ limit: 10 }))).toContain("under the blue watering can");
      }
      for (const c of first === "the delete" ? [a, b] : [b, a]) await c.send();
      await rounds(a, b);
      const line = `written on another computer on 2026-12-01, is still here: ${next}. Ask whether to let it go too, or keep it.`;
      const said = JSON.stringify(sc(await a.server.call("recall", { question: "Where is the spare greenhouse key?" }))["deleteNews"]);
      expect(said).toContain(line);
      expect(said).toContain(id);
      expect([news(a), news(b)]).toEqual(["", ""]);
      if (then === "let go") expect(sc(await a.server.call("remember", { remove: { id: next } }))["remove"]).toMatchObject({ ok: true });
      await rounds(a, b);
      pass(DAY + HOUR);
      await rounds(a, b);
      for (const c of [a, b]) {
        expect([c.name, c.store.isErased(id), c.store.isErased(next), news(c)]).toEqual([c.name, true, then === "let go", ""]);
        expect([c.name, holding(c.dir, MARK)]).toEqual([c.name, []]);
      }
      expect(await inLog(MARK)).toBe(false);
    });
  }

  test("a correction of a deleted one isn't told of when the delete has been undone, or the correction is gone too, by then", async () => {
    for (const by of ["undone", "gone"] as const) {
      log = new FakeLog(() => clock);
      const [a, b] = [await add(`laptop-${by}`), await add(`desk-${by}`)];
      const id = await save(a, WORDS);
      await rounds(a, b);
      pass(MINUTES);
      await remove(a, id);
      await b.server.call("recall", { ids: [id] });
      const next = String((await b.remember({ text: "The spare greenhouse key hangs at the neighbour's.", updates: id, how: "corrected" }))["id"]);
      await b.send();
      await rounds(a, b);
      if (by === "undone") releaseHold(a.store, id);
      else holdForRemoval(a.store, next);
      await rounds(a, b);
      expect(news(a)).not.toContain("correction");
    }
  });

  test("an erase that comes in while the files are folded for another: they are still owed to it", async () => {
    const a = await add("laptop");
    a.store.syncStep((t) => owesFiles(t));
    const steps = sweepSteps(a.store, { now: clock });
    expect(steps.next().done).toBe(false);
    a.store.syncStep((t) => owesFiles(t));
    while (steps.next().done !== true);
    const owed = (): unknown => a.store.syncRead((t) => t.get(DELETE_KEY.RECLAIM));
    expect(owed()).toBeString();
    sweepHeldRemovals(a.store, { now: clock });
    expect(owed()).toBeUndefined();
  });
});

describe("an undo", () => {
  test("of a delete that never left this computer is done at once, and nobody else hears of the delete", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = await save(a, WORDS);
    await rounds(a, b);
    await remove(a, id);
    expect(await remove(a, id, true)).toMatchObject({ ok: true, reason: "released" });
    await rounds(a, b);
    pass(2 * DAY);
    await rounds(a, b);
    for (const c of [a, b]) expect(await found(c, id)).toBe(true);
    expect(await kinds()).not.toContain("hold");
  });

  test("of a delete made offline, before it left: no status says that a change couldn't be sent", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = await save(a, WORDS);
    await rounds(a, b);
    await remove(a, id);
    await remove(a, id, true);
    await rounds(a, b);
    expect(await found(a, id) && await found(b, id)).toBe(true);
    expect(syncNotes(syncState(a.store), a.store, true).join("\n")).not.toContain("couldn't be sent");
  });

  test("offline and inside the 24 hours: not called done until the account has it, then back on both", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = await save(a, WORDS);
    await rounds(a, b);
    await remove(a, id);
    await rounds(a, b);
    pass(20 * HOUR);
    const said = await remove(a, id, true);
    expect(said).toMatchObject({ ok: false, reason: "waits-for-account" });
    expect(await found(a, id)).toBe(false);
    pass(2 * HOUR);
    await rounds(a, b);
    expect(news(a)).toContain("in time");
    for (const c of [a, b]) expect(await found(c, id)).toBe(true);
    deleteNews(a.store).told();
    expect(news(a)).toBe("");
    pass(3 * DAY);
    await rounds(a, b);
    for (const c of [a, b]) expect(await found(c, id)).toBe(true);
  });

  test("that reaches the account after the 24 hours: it stays deleted, goes everywhere, and the person hears so", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = await save(a, WORDS);
    await rounds(a, b);
    await remove(a, id);
    await rounds(a, b);
    pass(20 * HOUR);
    expect(await remove(a, id, true)).toMatchObject({ ok: false, reason: "waits-for-account" });
    // Offline past the end of it. Its own sweep waits for the account's answer.
    pass(5 * HOUR);
    await worker(a);
    expect(a.store.isErased(id)).toBe(false);
    await rounds(a, b);
    for (const c of [a, b]) {
      expect(c.store.isErased(id)).toBe(true);
      expect(holding(c.dir, MARK)).toEqual([]);
    }
    expect(news(a)).toContain("too late");
    expect(await inLog(MARK)).toBe(false);
  });

  test("a first merge sent the delete and no words: the undo brings the memory to the other computer", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    a.store.syncStep((t) => t.turnOff());
    const id = await save(a, WORDS);
    a.store.syncStep((t) => void t.turnOn());
    await remove(a, id);
    await rounds(a, b);
    expect(b.store.row(id)).toBeUndefined();
    expect(await inLog(MARK)).toBe(false);
    pass(HOUR);
    expect(await remove(a, id, true)).toMatchObject({ reason: "waits-for-account" });
    await rounds(a, b);
    for (const c of [a, b]) expect(await found(c, id)).toBe(true);
  });

  test("made on another computer in time: one that was offline has kept the memory, hidden, until it heard; a later delete still erases it everywhere", async () => {
    const [laptop, phone] = [await add("laptop"), await add("phone")];
    const id = await save(laptop, WORDS, { title: "The greenhouse key", tags: ["greenhouse"] });
    await rounds(laptop, phone);
    await remove(laptop, id);
    await laptop.send();
    // The laptop is offline from here on.
    await round(phone);
    pass(10 * HOUR);
    expect(await remove(phone, id, true)).toMatchObject({ reason: "waits-for-account" });
    await rounds(phone);
    expect(await found(phone, id)).toBe(true);
    await phone.remember({ text: OTHER });
    await round(phone);

    pass(15 * HOUR);
    await worker(laptop);
    expect(laptop.store.isErased(id)).toBe(false);
    expect(await found(laptop, id)).toBe(false);

    await rounds(laptop, phone);
    expect(await kinds()).not.toContain("erase");
    for (const c of [laptop, phone]) {
      expect(c.store.isErased(id)).toBe(false);
      expect(await found(c, id)).toBe(true);
    }
    expect(laptop.store.row(id)).toMatchObject({ title: "The greenhouse key", archived: 0 });
    expect(await inLog(MARK)).toBe(true);
    pass(3 * DAY);
    await rounds(laptop, phone);
    for (const c of [laptop, phone]) expect(await found(c, id)).toBe(true);

    expect(await remove(laptop, id)).toMatchObject({ ok: true, reason: "held" });
    await rounds(laptop, phone);
    pass(DAY + HOUR);
    await rounds(laptop, phone);
    for (const c of [laptop, phone]) {
      expect(c.store.isErased(id)).toBe(true);
      expect(holding(c.dir, MARK)).toEqual([]);
    }
    expect(await inLog(MARK)).toBe(false);
  });

  test("deleted on both before either heard: an undo of one leaves the other's standing, and says so", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = await save(a, WORDS);
    await rounds(a, b);
    await remove(a, id);
    pass(HOUR);
    await remove(b, id);
    await a.send();
    expect(await remove(a, id, true)).toMatchObject({ reason: "waits-for-account" });
    await b.send();
    await rounds(a, b);
    expect(news(a)).toContain("also deleted on another computer");
    for (const c of [a, b]) expect(await found(c, id)).toBe(false);
    expect(await remove(a, id, true)).toMatchObject({ reason: "waits-for-account" });
    await rounds(a, b);
    for (const c of [a, b]) expect(await found(c, id)).toBe(true);
  });
});

describe("each delete has a name of its own", () => {
  const back = async (cs: readonly Computer[], id: Ref): Promise<readonly boolean[]> => {
    const out: boolean[] = [];
    for (const c of cs) out.push(await found(c, id));
    return out;
  };
  const gone = (cs: readonly Computer[], id: Ref): readonly boolean[] => cs.map((c) => c.store.isErased(id));
  /** Asked again of one that is hidden already, as a chat does that was shown its id by the first delete's answer. */
  const again = async (c: Computer, id: Ref): Promise<Record<string, unknown>> => {
    await c.server.call("recall", { handle: "deleted" });
    return sc(await c.server.call("remember", { remove: { id } }))["remove"] as Record<string, unknown>;
  };

  test("deleted again after an undo made elsewhere that hasn't come here: the undo ends the first delete only, and the second has 24 hours of its own", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = await save(a, WORDS);
    await rounds(a, b);
    await remove(a, id);
    await rounds(a, b);
    pass(10 * HOUR);
    await remove(b, id, true);
    await round(b);
    pass(10 * HOUR);
    // The laptop hasn't heard of the undo, and the person says it again there.
    expect(await again(a, id)).toMatchObject({ ok: true, reason: "already-held" });
    await rounds(a, b);
    expect(await back([a, b], id)).toEqual([false, false]);
    // Past the first one's day, and inside the second's.
    pass(23 * HOUR);
    await rounds(a, b);
    expect(gone([a, b], id)).toEqual([false, false]);
    pass(2 * HOUR);
    await rounds(a, b);
    expect(gone([a, b], id)).toEqual([true, true]);
    for (const c of [a, b]) expect(holding(c.dir, MARK)).toEqual([]);
    expect(await inLog(MARK)).toBe(false);
  });

  test("the second ask's own answer says when it goes: with the first, and if the first is undone, 24 hours from now", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = await save(a, WORDS);
    await rounds(a, b);
    await remove(a, id);
    const first = a.store.holdState(id)!.at;
    await rounds(a, b);
    pass(20 * HOUR);
    const out = holdForRemoval(a.store, id);
    expect(out).toMatchObject({ ok: true, reason: "already-held", heldAt: first });
    const until = out.ok ? (out.again?.erasableAt ?? 0) : 0;
    expect(until - (clock + DAY)).toBeGreaterThanOrEqual(0);
    expect(until - (clock + DAY)).toBeLessThan(1_000);
    // Undone nowhere, it goes 24 hours after the first time.
    await rounds(a, b);
    pass(5 * HOUR);
    await rounds(a, b);
    expect(gone([a, b], id)).toEqual([true, true]);
  });

  test("what the person reads: a second ask, an undo of two, and a computer that can't reach the account", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = await save(a, WORDS);
    await rounds(a, b);
    const plain = String((await remove(a, id))["note"]);
    expect(plain).toContain("erased at the first session after 24 hours");
    expect(plain).not.toContain("deleted already");
    await rounds(a, b);
    pass(HOUR);
    const second = String((await again(b, id))["note"]);
    expect(second).toContain(AGAIN_WORDS);
    await rounds(b, a);
    const undo = String((await remove(a, id, true))["detail"]);
    expect(undo).toContain("That is 2 deletes of it: one from ");
    expect([undo.includes("one from this computer on 2026-12-01"), undo.includes("one from another computer on 2026-12-01")]).toEqual([true, true]);
    await rounds(a, b);
    expect(await back([a, b], id)).toEqual([true, true]);

    // Heard by the others, and then the line goes down.
    await remove(a, id);
    await rounds(a, b);
    await syncRound(a.store, () => { throw new SyncStopped("offline"); });
    expect(String((await again(a, id))["note"])).toContain(ERASED_ONCE_ONLINE);
    const notes = syncNotes(syncState(a.store), a.store, true).join("\n");
    expect(notes).toContain(`1 deleted memory is hidden here and not erased yet. ${ERASED_ONCE_ONLINE}`);
    await rounds(a, b);
    expect(syncNotes(syncState(a.store), a.store, true).join("\n")).not.toContain("not erased yet");
  });

  test("an undo after a delete on each says it took back both, and everything comes back, for a computer that joins later too", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = await save(a, WORDS);
    await rounds(a, b);
    await remove(a, id);
    await rounds(a, b);
    pass(HOUR);
    await again(b, id);
    await rounds(b, a);
    pass(HOUR);
    const out = releaseHold(a.store, id);
    expect(out).toMatchObject({ ok: false, reason: "waits-for-account" });
    expect((out as { undid?: { elsewhere: boolean }[] }).undid?.map((u) => u.elsewhere).sort()).toEqual([false, true]);
    await rounds(a, b);
    expect(await back([a, b], id)).toEqual([true, true]);
    const late = await add("attic");
    await rounds(late, a, b);
    expect(await back([a, b, late], id)).toEqual([true, true, true]);
    pass(3 * DAY);
    await rounds(a, b, late);
    expect(await back([a, b, late], id)).toEqual([true, true, true]);
  });

  test("deleted and undone three times over: each time the words land again, and a last delete still takes them everywhere", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = await save(a, WORDS);
    await rounds(a, b);
    for (let i = 0; i < 3; i += 1) {
      await remove(a, id);
      await rounds(a, b);
      pass(3 * HOUR);
      await remove(i % 2 === 0 ? a : b, id, true);
      await rounds(a, b);
      expect(await back([a, b], id)).toEqual([true, true]);
      pass(3 * HOUR);
    }
    const late = await add("attic");
    await rounds(late);
    expect(await back([late], id)).toEqual([true]);
    await remove(a, id);
    await rounds(a, b, late);
    pass(DAY + HOUR);
    await rounds(a, b, late);
    expect(gone([a, b, late], id)).toEqual([true, true, true]);
    expect(await inLog(MARK)).toBe(false);
  });

  test("undone a second time, when the log has let go of its words: they are sent again, and a computer that had erased it by itself has it back", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = await save(b, WORDS);
    await rounds(a, b);
    await remove(b, id);
    await rounds(b, a);
    await remove(b, id, true);
    await rounds(b, a);
    await remove(b, id);
    await rounds(b, a);
    const said = (await entries()).filter((e) => JSON.stringify(e).includes(MARK)).map((e) => (e.action as AnyAction).id);
    expect((await log.blank((await log.identity()).log, [], said)).ok).toBe(true);
    expect(await inLog(MARK)).toBe(false);
    // The laptop is away from here on, for longer than it keeps what was deleted.
    pass(HOUR);
    await remove(b, id, true);
    await rounds(b);
    pass(16 * DAY);
    await worker(a);
    expect(a.store.isErased(id)).toBe(true);
    await rounds(a, b);
    expect(await back([a, b], id)).toEqual([true, true]);
  });

  test("two deletes asked at the same moment on two computers are two, and an undo of one leaves the other", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = await save(a, WORDS);
    await rounds(a, b);
    for (const c of [a, b]) {
      await c.server.call("recall", { ids: [id] });
      c.now = clock;
      await c.server.call("remember", { remove: { id } });
    }
    const [x, y] = [a.store.holdState(id)!.at, b.store.holdState(id)!.at];
    expect(x).not.toBe(y);
    for (const at of [x, y]) expect([at >= clock, at < clock + 1_000]).toEqual([true, true]);
    await remove(a, id, true);
    await rounds(a, b);
    expect(await back([a, b], id)).toEqual([false, false]);
    pass(DAY + HOUR);
    await rounds(a, b);
    expect(gone([a, b], id)).toEqual([true, true]);
  });

  test("two memories deleted in the same second are two deletes by name, and an undo of one leaves the other deleted", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const [id, other] = [await save(a, WORDS), await save(a, OTHER)];
    await rounds(a, b);
    for (const x of [id, other]) {
      await a.server.call("recall", { ids: [x] });
      a.now = clock;
      await a.server.call("remember", { remove: { id: x } });
    }
    expect(a.store.holdState(id)!.at).not.toBe(a.store.holdState(other)!.at);
    await rounds(a, b);
    await remove(b, id, true);
    await rounds(b, a);
    expect([...(await back([a, b], id)), a.store.isHeld(other), b.store.isHeld(other)]).toEqual([true, true, true, true]);
  });

  test("a clock set back a day: the later delete has the earlier moment, and the undo of the first still doesn't take it back", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = await save(a, WORDS);
    await rounds(a, b);
    await remove(a, id);
    await rounds(a, b);
    pass(HOUR);
    await remove(b, id, true);
    await round(b);
    a.now = clock - DAY;
    expect(await again(a, id)).toMatchObject({ ok: true, reason: "already-held" });
    const held = a.store.removalRecord(id).filter((r) => r.stage === "held").map((r) => r.at);
    expect(Math.min(...held)).toBeLessThan(clock - 20 * HOUR);
    a.now = clock;
    await rounds(a, b);
    expect(await back([a, b], id)).toEqual([false, false]);
    expect(gone([a, b], id)).toEqual([false, false]);
    pass(DAY + HOUR);
    await rounds(a, b);
    expect(gone([a, b], id)).toEqual([true, true]);
  });

  test("a computer that can't reach the account keeps it hidden, not for ever: erased 14 days after its 24 hours, and at once when asked outright", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const [id, other] = [await save(a, WORDS), await save(a, OTHER)];
    await rounds(a, b);
    await remove(a, id);
    await a.send();
    pass(14 * DAY);
    await worker(a);
    expect([a.store.isErased(id), await found(a, id)]).toEqual([false, false]);
    pass(DAY + HOUR);
    await worker(a);
    expect(a.store.isErased(id)).toBe(true);
    expect(holding(a.dir, MARK)).toEqual([]);
    await remove(a, other);
    await a.send();
    await confirm(a, other);
    expect(a.store.isErased(other)).toBe(true);
    await rounds(a, b);
    expect([...gone([a, b], id), ...gone([a, b], other)]).toEqual([true, true, true, true]);
  });

  test("erased outright at the console and killed before it began: the next turn finishes it, offline too, and everywhere for good", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = await save(a, WORDS);
    await rounds(a, b);
    await remove(a, id);
    await rounds(a, b);
    pass(HOUR);
    // What the console leaves when it dies right after the id was typed.
    expect(claimHold(a.store, id, clock, { actor: "owner", console: true })).toBe(true);
    expect(await remove(a, id, true)).toMatchObject({ ok: false });
    // An undo asked for on the other computer, in time for the chat's delete, doesn't bring it back either.
    await remove(b, id, true);
    pass(2 * HOUR);
    await worker(a);
    expect(a.store.isErased(id)).toBe(true);
    expect(holding(a.dir, MARK)).toEqual([]);
    await rounds(b, a, b);
    expect(gone([a, b], id)).toEqual([true, true]);
    expect(await inLog(MARK)).toBe(false);
  });

  test("back after the 24 hours with no undo anywhere: erased in that very round", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = await save(a, WORDS);
    await rounds(a, b);
    await remove(a, id);
    await a.send();
    pass(3 * DAY);
    await worker(a);
    expect(a.store.isErased(id)).toBe(false);
    await round(a);
    expect(a.store.isErased(id)).toBe(true);
    expect(holding(a.dir, MARK)).toEqual([]);
  });

  for (const how of ["another deletes, and a third undoes", "only the one with sync off", "another deletes and undoes", "another deletes and undoes, heard by the third first"]) for (const first of [true, false]) {
    test(`deleted with sync off, and undone once it is on (${how}; it is ${first ? "first" : "last"} to sync): back everywhere, and nowhere erased later`, async () => {
      const [a, b, c] = [await add("laptop"), await add("desk"), await add("phone")];
      const id = await save(a, WORDS);
      await rounds(a, b, c);
      pass(3 * DAY);
      await rounds(a, b, c);
      if (how.startsWith("another")) {
        await remove(c, id);
        await round(c);
        await round(b);
        pass(60_000);
        if (how.includes("and undoes")) await remove(c, id, true);
        if (how.endsWith("first")) for (const x of [c, b]) await round(x);
      }
      a.store.syncStep((t) => t.turnOff());
      await remove(a, id);
      turnOn(a.store, (await log.identity()).log);
      pass(60_000);
      if (how.includes("third undoes")) await remove(b, id, true);
      pass(60_000);
      await remove(a, id, true);
      const all = first ? [a, b, c] : [b, c, a];
      await rounds(...all, ...all);
      pass(25 * HOUR);
      await rounds(...all, ...all);
      expect(gone(all, id)).toEqual([false, false, false]);
      expect(await back(all, id)).toEqual([true, true, true]);
    });
  }

  test("the key the last round is noted under is the round's own", () => {
    expect(ROUND_DONE).toBe(ROUND.DONE_AT);
  });
});

describe("what goes along, and what else says it", () => {
  test("two memories felt about in one breath, with the same words: erasing one takes them off what came from it, on every computer, and off nothing else", async () => {
    const felt = { core: "calm", emotion: "relieved", strength: 0.5, carriedBy: "the lamp was still burning" };
    // The rows come in another order on each: the laptop felt the one that goes first, the desk reads it last.
    for (const goes of ["first", "last"] as const) {
      log = new FakeLog(() => clock);
      const [a, b] = [await add(`laptop-${goes}`), await add(`desk-${goes}`)];
      const ids = [await save(a, WORDS), await save(a, OTHER)] as const;
      const [id, other] = goes === "first" ? ids : [ids[1], ids[0]];
      await rounds(a, b);
      await a.server.call("recall", { ids: [...ids] });
      const now = sc(await a.server.call("remember", { feelingsNow: ids.map((x) => ({ id: x, ...felt })) }));
      expect(JSON.stringify(now)).not.toContain("refused");
      // An update that sends no feelings takes them over, and so does an update of that one.
      const next = String((await a.remember({ text: goes === "first" ? "Odile keeps the spare greenhouse key in the boathouse since June." : "Odile repaints the garden gate every fourth spring.", updates: id, how: "changed" }))["id"]);
      const last = String((await a.remember({ text: goes === "first" ? "Odile keeps the spare greenhouse key in the boathouse, on the left hook." : "Odile repaints the garden gate every fifth spring.", updates: next, how: "changed" }))["id"]);
      const late = await add(`attic-${goes}`);
      await rounds(a, b, late);
      const words = (c: Computer, x: Ref): string[] => c.store.feelingsFor(x).map((f) => f.carried_by.replace(/^looking back, awake, [\d-]+: /, ""));
      for (const c of [a, b, late]) expect([c.name, ...[id, other, next, last].map((x) => words(c, x))]).toEqual([c.name, ...Array.from({ length: 4 }, () => [felt.carriedBy])]);
      await remove(a, id);
      await rounds(a, b, late);
      pass(DAY + HOUR);
      await rounds(a, b, late);
      for (const c of [a, b, late]) expect([c.name, c.store.isErased(id), ...[other, next, last].map((x) => words(c, x))]).toEqual([c.name, true, [felt.carriedBy], [""], [""]]);
    }
  });

  for (const later of [false, true]) {
    test(`felt about and updated on one, and deleted on another that hadn't heard${later ? "; updated once more" : ""}: the feeling's words go from the later memory too, everywhere`, async () => {
      const [a, b] = [await add("laptop"), await add("desk")];
      const id = await save(a, WORDS);
      await rounds(a, b);
      b.did(() => b.store.addFeelings(id, [{ whose: "self", core: "happy", emotion: "proud", strength: 0.7, carriedBy: "what the quince brought back" }]));
      let y = await save(b, "The spare key went to the neighbour.", { updates: id, how: "changed" });
      if (later) y = await save(b, "The neighbour gave the key to her son.", { updates: y, how: "changed" });
      expect(b.store.feelingsFor(y).map((f) => f.carried_by)).toEqual(["what the quince brought back"]);
      await remove(a, id);
      await rounds(a, b);
      const c = await add("attic");
      await rounds(c);
      pass(DAY + HOUR);
      await rounds(a, b, c);
      for (const x of [a, b, c]) {
        expect([x.store.isErased(id), holding(x.dir, "quince")]).toEqual([true, []]);
        expect(x.store.feelingsFor(y).map((f) => [f.emotion, f.carried_by])).toEqual([["proud", ""]]);
      }
    });
  }

  test("the same feeling words, written in either order on a store of its own: what goes is decided by the link alone", () => {
    for (const first of ["erased", "other"] as const) {
      const c = openServer({ dir: join(root, `alone-${first}`), session: "s", scope: "/work/alone", storeNow: () => clock, timeZone: "UTC" });
      const store = c.counterpart.store;
      const put = (body: string, meta: Record<string, unknown> = {}): Ref => store.put({ type: "memory", kind: "fact", body, meta });
      const [id, other] = [put(WORDS), put(OTHER)];
      const [updated, merged] = [put("The key moved to the boathouse.", { updates: id }), put("Two notes on the key.", { mergedFrom: [id, other] })];
      const feel = (x: Ref): unknown => store.addFeelings(x, [{ whose: "self", core: "calm", emotion: "relieved", strength: 0.5, carriedBy: "the lamp was still burning" }], { provenance: [{ createdAt: clock }] });
      for (const x of first === "erased" ? [id, other, updated, merged] : [merged, updated, other, id]) feel(x);
      c.counterpart.close();
      const again = openServer({ dir: join(root, `alone-${first}`), session: "s", scope: "/work/alone", storeNow: () => clock, timeZone: "UTC" });
      holdForRemoval(again.counterpart.store, id);
      sweepHeldRemovals(again.counterpart.store, { now: clock + 2 * DAY });
      const words = (x: Ref): string[] => again.counterpart.store.feelingsFor(x).map((f) => f.carried_by);
      expect([first, again.counterpart.store.isErased(id), words(other), words(updated), words(merged)]).toEqual([first, true, ["the lamp was still burning"], [""], [""]]);
      again.counterpart.close();
    }
  });

  test("the same sentence saved on each before they met: a delete of one takes both, everywhere, and the undo brings both back", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const mine = await save(a, WORDS);
    pass(HOUR);
    const theirs = await save(b, WORDS);
    await rounds(a, b);
    const says = (c: Computer): Ref[] => c.store.list({ type: "memory" }).filter((x) => c.store.row(x)?.body === WORDS);
    await remove(a, mine);
    await rounds(a, b);
    for (const c of [a, b]) expect(says(c).filter((x) => !c.store.deniedIds().includes(x))).toEqual([]);
    await remove(a, mine, true);
    await rounds(a, b);
    for (const c of [a, b]) expect({ there: says(c).length > 0, denied: c.store.deniedIds() }).toEqual({ there: true, denied: [] });
    expect(await found(b, says(b)[0]!)).toBe(true);
    await remove(a, mine);
    await rounds(a, b);
    pass(DAY + HOUR);
    await rounds(a, b);
    for (const c of [a, b]) {
      expect(holding(c.dir, MARK)).toEqual([]);
      for (const x of [mine, theirs]) expect(c.store.row(x)?.body ?? "").toBe("");
    }
    expect(await inLog(MARK)).toBe(false);
  });

  test("a copy one computer's night had joined, saved there in another folder, goes with it on both", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = await save(b, WORDS);
    const again = openServer({ dir: b.dir, session: "sess_desk2", scope: "/work/elsewhere", storeNow: () => b.now, timeZone: "UTC" });
    b.now += 1_000;
    const copy = String(sc(await again.call("remember", { text: WORDS }))["id"]);
    again.counterpart.close();
    expect(copy).not.toBe(id);
    // The night that joins the two.
    await worker(b);
    const [stays, went] = [id, copy].sort((x, y) => b.store.row(x)!.archived - b.store.row(y)!.archived) as [Ref, Ref];
    expect(b.store.row(went)!.archived).toBe(1);
    await rounds(b, a);
    await remove(a, stays);
    await rounds(a, b);
    expect([stays, went].map((x) => b.store.holdState(x) !== null)).toEqual([true, true]);
    pass(DAY + HOUR);
    await rounds(a, b);
    for (const c of [a, b]) expect(holding(c.dir, MARK)).toEqual([]);
    expect(await inLog(MARK)).toBe(false);
  });

  test("the same fact saved on both, deleted on one: its twin is hidden and brought back where the deleted one never was", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const mine = `mem_${"a".repeat(12)}`;
    const twin = await save(b, WORDS);
    const at = clock;
    // As a first merge tells it (`merge/meet.ts`).
    a.did(() => a.store.syncStep((t) => t.join(twin, mine, "merge", at)), () => [
      { kind: "hold", at, payload: { id: mine, heldAt: at, with: null, unnamed: false } },
      { kind: "hold", at, payload: { id: twin, heldAt: at, with: mine, unnamed: false } },
    ]);
    await rounds(a, b);
    expect(await found(b, twin)).toBe(false);
    a.did(() => undefined, () => [{ kind: "release", payload: { id: mine, heldAt: at } }]);
    await rounds(a, b);
    expect(await found(b, twin)).toBe(true);
  });

  test("what only the other computer's night wrote from it is found there, and the person who deleted it hears", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = await save(a, WORDS);
    await rounds(a, b);
    const gist = b.store.syncStep(() => b.store.put({ type: "memory", kind: "semantic", body: "Odile hides keys near water.", salience: { novelty: null, relevance: 0.5, emotional: 0, predictive: 0 }, meta: { dreamed: true, dream: "drm_x", sources: [id] } } as never), { applying: true }) as unknown as string;
    await remove(a, id);
    await rounds(a, b);
    expect(await kinds()).toContain("delete.found");
    expect(news(a)).toContain(gist);
    expect(news(a)).not.toContain("Odile");
    expect(deleteNews(a.store).ids).toEqual([gist]);
    expect(news(b)).toBe("");
    deleteNews(a.store).told();
    expect(news(a)).toBe("");
  });

  for (const [when, goes] of [["made since, and nobody has heard of it", true], ["from before this computer joined", false]] as const) {
    test(`a merge that says it, ${when}: ${goes ? "goes with it, and comes back with its undo" : "stays, and the person hears of it"}`, async () => {
      const [a, b] = [await add("laptop"), await add("desk")];
      const id = await save(a, WORDS);
      await rounds(a, b);
      const put = (): Ref => a.store.put({ type: "memory", kind: "semantic", body: `By the gate: ${WORDS}`, salience: { novelty: null, relevance: 0.5, emotional: 0, predictive: 0 }, meta: { dreamed: true, dream: "drm_x", sources: [id] } } as never) as unknown as Ref;
      const made = goes ? a.did(put) : (a.store.syncStep(put, { applying: true }) as Ref);
      if (!goes) a.did(() => undefined, () => wordsAgain(a.store, [{ id: made, asks: [] }]));
      await remove(b, id);
      await rounds(b, a, b);
      expect(a.store.holdState(made) !== null).toBe(goes);
      if (goes) {
        expect((await remove(b, id, true))["reason"]).toBe("waits-for-account");
        await rounds(b, a, b);
        expect([a, b].map((c) => c.store.holdState(made))).toEqual([null, null]);
      } else expect(news(b)).toContain(made);
      expect(b.store.readProse(made)?.body).toBe(`By the gate: ${WORDS}`);
    });
  }
});

describe("a handoff", () => {
  test("goes with its earlier versions, on both computers, and none of their words stay anywhere", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    for (const c of [a, b]) c.store.syncStep((t) => t.setAddress(`/work/${c.name}`, "git.invented.example/odile/garden", c.now));
    const write = async (words: string): Promise<void> => {
      const r = sc(await a.server.call("session_end", { handoff: words }));
      if (JSON.stringify(r).includes('"stored":false')) throw new Error(JSON.stringify(r));
      a.now += 1_000;
    };
    await write("Next: oil the hinge on the saffron gate, then lift the last dahlias.");
    await rounds(a, b);
    await write("Next: lift the last dahlias; the hinge of the cobalt shed is oiled.");
    await rounds(a, b);
    const id = a.store.list({ type: "schema", archived: false }).find((x) => a.store.row(x)!.meta.includes('"handoff"'))!;
    for (const c of [a, b]) for (const w of ["saffron gate", "cobalt shed"]) expect(holding(c.dir, w).length).toBeGreaterThan(0);
    expect(await confirm(a, id)).not.toContain("NOT chased");
    await rounds(a, b);
    for (const c of [a, b]) {
      expect(c.store.isErased(id)).toBe(true);
      for (const w of ["saffron gate", "cobalt shed"]) expect({ where: c.name, w, in: holding(c.dir, w) }).toEqual({ where: c.name, w, in: [] });
    }
    for (const w of ["saffron gate", "cobalt shed"]) expect(await inLog(w)).toBe(false);
  });
});

/** In the account's log: `hosted/test/sync-e-quoted.test.ts`. */
describe("what quotes an erased memory under another name", () => {
  test("what was still to send goes too, before there is any line to the account", async () => {
    const a = await add("laptop");
    const id = await save(a, WORDS);
    const other = await save(a, `A note on the garden. ${WORDS}`);
    reword(a, other, "A note on the garden: the gate sticks in winter.");
    await remove(a, id);
    pass(DAY + HOUR);
    await worker(a);
    expect(a.store.isErased(id)).toBe(true);
    expect(JSON.stringify(a.store.syncRead((t) => t.db.all("SELECT action FROM sync_queue")))).not.toContain(MARK);
    await rounds(a);
    expect(await inLog(MARK)).toBe(false);
    expect(await inLog("the gate sticks in winter")).toBe(true);
  });
});

describe("a computer that had sync off while the others went on", () => {
  /** Known to both, then the desk turns sync off. Everything that hangs on it comes along. */
  async function known(): Promise<{ a: Computer; b: Computer; id: Ref; later: Ref }> {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = await save(a, WORDS, { title: "The spare key", tags: ["greenhouse"], feelings: [{ whose: "self", core: "happy", emotion: "proud", strength: 0.7, carriedBy: "she told me by the rain butt" }] });
    const later = await save(a, "The spare key went to the neighbour.", { updates: id, how: "changed" });
    await rounds(a, b);
    return { a, b, id, later };
  }
  const off = (c: Computer): void => c.store.syncStep((t) => t.turnOff());
  const on = async (c: Computer): Promise<void> => void turnOn(c.store, (await log.identity()).log);

  /** One the person has about the later memory itself, on a computer whose clock is behind, looks older than that memory. */
  test("it felt about the old one and updated it meanwhile, and hears of the delete before it tells of either: the copied feeling's words go everywhere, and one about the later memory stays", async () => {
    const [a, b, c] = [await add("laptop"), await add("desk"), await add("attic")];
    const id = await save(a, WORDS);
    await rounds(a, b, c);
    off(b);
    b.did(() => b.store.addFeelings(id, [{ whose: "self", core: "happy", emotion: "proud", strength: 0.7, carriedBy: "what the quince brought back" }]));
    const y = await save(b, "The spare key went to the neighbour.", { updates: id, how: "changed" });
    await remove(a, id);
    await rounds(a, c);
    await on(b);
    await rounds(b, a, c);
    expect(a.store.feelingsFor(id)).toEqual([]);
    expect(a.store.feelingsFor(y).map((f) => f.carried_by)).toEqual(["what the quince brought back"]);
    c.now = clock - 3 * DAY;
    c.did(() => c.store.addFeelings(y, [{ whose: "self", core: "calm", emotion: "relieved", strength: 0.5, carriedBy: "the neighbour waving from the porch" }]));
    expect(c.store.feelingsFor(y).find((f) => f.emotion === "relieved")!.created_at).toBeLessThan(a.store.row(y)!.created_at ?? 0);
    c.now = clock;
    await rounds(c, a);
    // The desk is never heard from again.
    const d = await add("cellar");
    await rounds(d);
    pass(DAY + HOUR);
    await rounds(a, c, d);
    for (const x of [a, c, d]) {
      expect([x.name, x.store.isErased(id), holding(x.dir, "quince")]).toEqual([x.name, true, []]);
      expect(Object.fromEntries(x.store.feelingsFor(y).map((f) => [f.emotion, f.carried_by]))).toEqual({ proud: "", relieved: "the neighbour waving from the porch" });
    }
  });

  test("an undo answered as done, while a delete made before it elsewhere wasn't heard of: days later too, the person is told that one stands", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = await save(a, WORDS);
    await rounds(a, b);
    await remove(a, id);
    pass(60_000);
    await remove(b, id);
    pass(60_000);
    expect(await remove(a, id, true)).toMatchObject({ reason: "released" });
    for (let i = 0; i < 5; i += 1) {
      pass(DAY);
      await rounds(b);
    }
    await rounds(a);
    expect(a.store.isErased(id)).toBe(true);
    expect(deleteNews(a.store).lines).toEqual([expect.stringContaining("that delete stands")]);
  });

  test("three due at once, and an undo of one asked for while the sweep is at the first: it is left until the account has answered", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const all = [await save(a, WORDS), await save(a, "The boat shed has a new lock."), await save(a, "The lantern hangs by the stairs.")];
    await rounds(a, b);
    for (const id of all) await remove(a, id);
    await rounds(a, b);
    pass(DAY + HOUR);
    expect((await syncRound(a.store, () => log, {})).stopped).toBeNull();
    const steps = sweepSteps(a.store, { now: a.now });
    // An erase is done in several steps, and others get in between any two.
    while (!all.some((id) => a.store.isErased(id))) expect(steps.next().done).not.toBe(true);
    const gone = all.filter((id) => a.store.isErased(id));
    expect(gone.length).toBe(1);
    const asked = all.find((id) => !a.store.isErased(id))!;
    expect(await remove(a, asked, true)).toMatchObject({ reason: "waits-for-account" });
    while (steps.next().done !== true);
    expect(all.map((id) => a.store.isErased(id))).toEqual(all.map((id) => id !== asked));
    await rounds(a, b);
    // Asked too late for the account: it goes, and that is told.
    expect([a.store.isErased(asked), deleteNews(a.store).lines]).toEqual([true, [expect.stringContaining("too late")]]);
  });

  test("taken back here after the others had erased it: it stays, whole and only here, that is said at once and once more, and saying it again reaches the others", async () => {
    const { a, b, id, later } = await known();
    const c = await add("attic");
    await rounds(c);
    await remove(b, id);
    await rounds(b, a, c);
    off(b);
    pass(2 * DAY);
    await rounds(a, c);
    expect([a, c].map((x) => x.store.isErased(id))).toEqual([true, true]);
    const was = (x: Computer): unknown => [x.store.row(id)?.body, x.store.row(id)?.title, x.store.tagsOf(id).map((t) => t.tag), x.store.feelingsFor(id).map((f) => f.carried_by)];
    expect(await remove(b, id, true)).toMatchObject({ reason: "released", note: expect.stringMatching(/^Back on this computer\. Sync is off here, and your other computers may have erased it already\./) });
    const whole = was(b);
    expect(whole).toEqual([WORDS, "The spare key", ["greenhouse"], [expect.stringContaining("rain butt")]]);
    expect(deleteNews(b.store).lines).toEqual([]);
    const told = async (): Promise<readonly unknown[]> => ((await log.read((await log.identity()).log, 0, 1000)) as { entries: readonly unknown[] }).entries;
    const had = (await told()).length;
    await on(b);
    await rounds(b, a, c);
    // Once, with the way out.
    const news = deleteNews(b.store);
    expect(news.lines).toEqual([expect.stringMatching(/only on this computer\. .* say it again/)]);
    news.told();
    const queue = (): unknown[] => b.store.syncRead((t) => t.db.all("SELECT action_id, state, tries FROM sync_queue ORDER BY action_id")) ?? [];
    const before = queue();
    // Something new on it stays with it; the update of it, which the others have, goes on as before.
    b.did(() => b.store.addFeelings(id, [{ whose: "self", core: "calm", emotion: "relieved", strength: 0.5, carriedBy: "it was behind the barrel" }]));
    b.did(() => b.store.tagMemory(id, ["shed"], "write"));
    expect(queue()).toEqual(before);
    b.did(() => b.store.tagMemory(later, ["neighbour"], "write"));
    for (let i = 0; i < 3; i += 1) {
      pass(DAY);
      await rounds(b, a, c);
    }
    expect(queue().length).toBe(before.length + 1);
    expect(deleteNews(b.store).lines).toEqual([]);
    expect([b.store.isErased(id), b.store.row(id)?.body, b.store.feelingsFor(id).length, b.store.tagsOf(id).length]).toEqual([false, WORDS, 2, 2]);
    for (const x of [a, c]) expect([x.store.isErased(id), holding(x.dir, "rain butt"), x.store.tagsOf(later).map((t) => t.tag)]).toEqual([true, [], expect.arrayContaining(["neighbour"])]);
    expect(JSON.stringify((await told()).slice(had))).not.toContain("rain butt");
    // Off and on again: still only here.
    off(b);
    await on(b);
    await rounds(b, a);
    expect(a.store.list({ type: "memory" }).filter((x) => a.store.row(x)?.body === WORDS)).toEqual([]);
    const again = await save(b, WORDS);
    expect(again).not.toBe(id);
    await rounds(b, a, c);
    for (const x of [a, c]) expect(x.store.list({ type: "memory" }).map((m) => x.store.row(m)?.body)).toContain(WORDS);
  });

  for (const how of ["with sync off", "away for 17 days"]) {
    test(`undone in time, and erased alone by one that was ${how}: it is everybody's as before, nobody says it is only here, and what is added to it reaches all`, async () => {
      const [a, b, c] = [await add("laptop"), await add("desk"), await add("attic")];
      const id = await save(a, WORDS);
      await rounds(a, b, c);
      await remove(b, id);
      await rounds(b, a, c);
      if (how === "with sync off") off(c);
      pass(HOUR);
      await remove(a, id, true);
      await rounds(a, b);
      pass(17 * DAY);
      sweepHeldRemovals(c.store, { now: c.now });
      expect(c.store.isErased(id)).toBe(true);
      if (how === "with sync off") await on(c);
      await rounds(c, a, b, c);
      const marks = (): unknown => [a, b, c].map((x) => [x.store.isErased(id), x.store.syncRead((t) => t.whyHere(id))]);
      expect(marks()).toEqual([[false, null], [false, null], [false, null]]);
      expect([a, b, c].flatMap((x) => deleteNews(x.store).lines)).toEqual([expect.stringMatching(/reached the account in time: it's a memory again, on every computer/)]);
      for (const x of [a, b, c]) {
        pass(1000);
        x.did(() => x.store.addFeelings(id, [{ whose: "self", core: "calm", emotion: "relieved", strength: 0.5, carriedBy: `said at the ${x.name}` }]));
      }
      await rounds(a, b, c, a, b);
      for (const x of [a, b, c]) expect(x.store.feelingsFor(id).map((f) => f.carried_by).sort()).toEqual(["said at the attic", "said at the desk", "said at the laptop"]);
      expect(marks()).toEqual([[false, null], [false, null], [false, null]]);
    });
  }

  test("only here, and then it turns out that others have it: it is everybody's again", async () => {
    const [a, b, c] = [await add("laptop"), await add("desk"), await add("attic")];
    const id = await save(a, WORDS);
    await rounds(a, b, c);
    off(c);
    await remove(b, id);
    await rounds(b, a);
    off(b);
    pass(2 * DAY);
    await rounds(a);
    await remove(b, id, true);
    await on(b);
    await rounds(b);
    expect(b.store.syncRead((t) => t.whyHere(id))).toBe(ONLY_HERE);
    b.did(() => b.store.addFeelings(id, [{ whose: "self", core: "calm", emotion: "relieved", strength: 0.5, carriedBy: "it was behind the barrel" }]));
    await rounds(b);
    // The account was lost, and another takes its place: the attic, which never heard of the delete, is there first.
    off(b);
    log = new FakeLog(() => clock);
    await on(c);
    await rounds(c);
    await on(b);
    await rounds(b, c, b);
    expect(b.store.syncRead((t) => t.whyHere(id))).toBeNull();
    expect(c.store.feelingsFor(id).map((f) => f.carried_by)).toEqual(["it was behind the barrel"]);
    expect(deleteNews(b.store).lines).toEqual([]);
  });

  /** The copy that goes in place of an emptied entry is taken out by hand: whatever may lose it one day, the memory isn't lost with it. */
  for (const when of ["before anything was sent", "once the empty one has gone"]) {
    test(`an erase empties the entry of a memory that only quotes what it takes, and the one sent in its place is lost (${when}): the rows are read again, and the memory reaches the others`, async () => {
      const [a, b] = [await add("laptop"), await add("desk")];
      const id = await save(a, WORDS);
      await rounds(a, b);
      const QUOTES = `On Sunday she said it again: ${WORDS} And then we laughed.`;
      const other = await save(a, QUOTES);
      await confirm(a, id);
      pass(1000);
      const waits = (): { id: string; payload: unknown }[] =>
        (a.store.syncRead((t) => t.db.all<{ action: string }>("SELECT action FROM sync_queue WHERE state = 'queued' AND kind = 'save' AND instr(action, ?) > 0", other)) ?? []).map((r) => JSON.parse(r.action) as { id: string; payload: unknown });
      const [empty, whole] = [waits().filter((x) => x.payload === null), waits().filter((x) => x.payload !== null)];
      expect([empty.length, whole.length]).toEqual([1, 1]);
      const lose = (): void => a.store.syncStep((t) => void t.db.run("DELETE FROM sync_queue WHERE action_id = ?", whole[0]!.id));
      if (when.startsWith("before")) lose();
      else {
        // Nothing left to look at from the erase itself: only the empty one's leaving says so.
        lose();
        a.store.syncStep((t) => t.set("delete.look", null));
      }
      await rounds(a, b);
      await rounds(a, b);
      expect(b.store.row(other)?.body).toBe(a.store.row(other)?.body as string);
      expect(a.store.syncRead((t) => t.get("delete.look")) ?? null).toBeNull();
    });
  }

  /** Deleted on the desk, erased everywhere else, and taken back on the desk, whose sync was off. `meanwhile`: done there before sync is on again. */
  async function onlyOn(b: Computer, id: Ref, others: Computer[], meanwhile: () => Promise<void> = async () => {}): Promise<void> {
    await remove(b, id);
    await rounds(b, ...others);
    off(b);
    pass(2 * DAY);
    await rounds(...others);
    await remove(b, id, true);
    await meanwhile();
    await on(b);
    await rounds(b, ...others);
    expect(b.store.syncRead((t) => t.whyHere(id))).toBe(ONLY_HERE);
  }
  /** As a night's merge writes it. */
  const byNight = (c: Computer, from: readonly Ref[], body: string, scope?: string): Ref =>
    c.did(() => c.store.put({ type: "memory", kind: "fact", body, source: "dreamed", salience: { novelty: null, relevance: 0.5, emotional: 0, predictive: 0.5 }, meta: { mergedFrom: [...from], dream: "drm_0123456789ab" }, ...(scope === undefined ? {} : { origin: { scope } }) }));

  for (const when of ["once sync is on again", "before it is on again"]) {
    test(`a newer wording of one that is only here, said in a conversation ${when}: it reaches the others as a memory of its own`, async () => {
      const { a, b, id } = await known();
      const NEW = "Odile gave that key to the harbour master.";
      let now = "";
      const say = async (): Promise<void> => {
        now = await save(b, NEW, { updates: id, how: "changed" });
      };
      await onlyOn(b, id, [a], when.startsWith("before") ? say : undefined);
      if (when.startsWith("once")) await say();
      await rounds(b, a);
      expect(a.store.row(now)?.body).toBe(NEW);
      expect([a.store.readProse(now).meta["updates"], a.store.readProse(now).meta["updatesMethod"]]).toEqual([undefined, undefined]);
      // It takes over no title and no tag from one that is gone there, whenever it was said, and is the same on both.
      for (const x of [a, b]) expect([x.store.row(now)?.title ?? null, x.store.tagsOf(now).map((t) => t.tag)]).toEqual([null, []]);
      expect(a.store.feelingsFor(now).map((f) => f.carried_by).filter((x) => x !== "")).toEqual([]);
      expect(b.store.readProse(now).meta["updates"]).toBe(id);
      expect(a.store.isErased(id)).toBe(true);
      expect(holding(a.dir, MARK)).toEqual([]);
      // And what is said of that one in turn.
      const then = await save(b, "The harbour master lost it again.", { updates: now, how: "changed" });
      await rounds(b, a);
      expect([a.store.row(then)?.body, a.store.readProse(then).meta["updates"]]).toEqual(["The harbour master lost it again.", now]);
    });
  }

  test("and where that newer wording is on a delete itself by then, the erase is done all the same, and an undo brings it back without them", async () => {
    const { a, b } = await known();
    const id = await save(a, "Tamsin hid the brass lantern behind the cellar stairs.", { title: "The brass lantern", tags: ["cellar"] });
    await rounds(a, b);
    await remove(b, id);
    await rounds(b);
    pass(20 * HOUR);
    const next = await save(a, "Tamsin gave it to the harbour master.", { updates: id, how: "changed" });
    await remove(a, next);
    pass(5 * HOUR);
    await rounds(b);
    await rounds(a, b);
    expect([a.store.isErased(id), b.store.isErased(id), holding(a.dir, "brass lantern")]).toEqual([true, true, []]);
    expect(a.store.syncRead((t) => t.db.all("SELECT kind, reason FROM sync_aside WHERE reason LIKE 'threw%'"))).toEqual([]);
    expect(await remove(a, next, true)).toMatchObject({ reason: "waits-for-account" });
    await rounds(a, b);
    for (const x of [a, b]) expect([x.name, x.store.row(next)?.title, x.store.tagsOf(next), x.store.row(next)?.body]).toEqual([x.name, null, [], "Tamsin gave it to the harbour master."]);
    expect(a.store.search("harbour master").map((h) => h.id)).toEqual([next]);
  });

  test("a newer wording said offline, before its erase elsewhere was heard of: the title, tags and trigger it took over go nowhere, and its own stay", async () => {
    const { a, b } = await known();
    const id = await save(a, "Tamsin hid the brass lantern behind the cellar stairs.", { title: "The brass lantern", tags: ["cellar"] });
    await rounds(a, b);
    const said = { updates: id, how: "changed" };
    await remove(b, id);
    await rounds(b);
    // The laptop is away, and hears of nothing.
    const first = await save(a, "Tamsin gave it to the harbour master.", said);
    const second = await save(a, "The harbour master hung it up by the tide table.", { updates: first, how: "changed" });
    const own = await save(a, "A smith on the quay made a second one.", { ...said, title: "A second lamp", tags: ["quay"] });
    const shown = (c: Computer, x: Ref): unknown => [c.store.row(x)?.title ?? null, c.store.tagsOf(x).map((t) => t.tag)];
    expect([first, second, own].map((x) => shown(a, x))).toEqual([["The brass lantern", ["cellar"]], ["The brass lantern", ["cellar"]], ["A second lamp", ["quay"]]]);
    pass(2 * DAY);
    await rounds(b);
    expect(b.store.isErased(id)).toBe(true);
    await rounds(a, b);
    await rounds(a, b);
    for (const x of [a, b]) {
      expect([x.name, ...[first, second, own].map((m) => shown(x, m))]).toEqual([x.name, [null, []], [null, []], ["A second lamp", ["quay"]]]);
      for (const words of ["brass lantern", "cellar"]) expect([x.name, words, holding(x.dir, words)]).toEqual([x.name, words, []]);
    }
    expect(a.store.search("lantern").map((h) => h.id)).toEqual([]);
  });

  /** Two that don't agree, answered with a reason that says the deleted one. */
  const reasonOf = (c: Computer, pair: string): unknown => c.store.contradictionSettles({ pairId: pair }).map((s) => [s.action, s.why]);
  const answer = async (c: Computer, holds: Ref, over: Ref): Promise<string> => {
    await c.server.call("recall", { ids: [holds, over] });
    const r = sc(await c.server.call("remember", { settle: { holds, over, how: "corrected", why: `I asked her, and she said: ${WORDS} So ten it is.` } }))["settle"] as Record<string, unknown>;
    expect(r).toMatchObject({ ok: true });
    return String(r["pair"]);
  };
  for (const when of ["before the delete", "where nobody had heard of it, after the others erased", "before, and it is erased with sync off"] as const)
    test(`a reason somebody gave for an answer about two others goes where it says the deleted one (${when}), on every computer, and the answer stands`, async () => {
      const [a, b] = [await add("laptop"), await add("desk")];
      const id = await save(a, WORDS);
      const [nine, ten] = [await save(a, "The mill closes at nine on Fridays."), await save(a, "The mill closes at ten on Fridays.")];
      await rounds(a, b);
      const late = when.startsWith("where");
      let pair = late ? "" : await answer(a, ten, nine);
      if (!late) await rounds(a, b);
      const alone = when.endsWith("off");
      if (alone) off(a);
      await remove(alone ? a : b, id);
      if (!late && !alone) await rounds(b, a);
      if (!alone) await rounds(b);
      // One that never had the memory, and hears the answer.
      const c = await add("attic");
      if (!alone) await rounds(c);
      pass(DAY + HOUR);
      await (alone ? worker(a) : rounds(b, c));
      expect((alone ? a : b).store.isErased(id)).toBe(true);
      if (late) pair = await answer(a, ten, nine);
      if (alone) {
        expect(holding(a.dir, MARK)).toEqual([]);
        await on(a);
      }
      await rounds(a, b, c);
      await rounds(a, b, c);
      for (const x of [a, b, c]) {
        expect([x.name, reasonOf(x, pair)]).toEqual([x.name, [["settle", TAKEN_OUT]]]);
        expect([x.name, holding(x.dir, MARK)]).toEqual([x.name, []]);
        expect([x.name, x.store.row(nine)?.archived, x.store.row(ten)?.archived]).toEqual([x.name, 1, 0]);
      }
    });

  test("and so does any other reason: of an earlier wording, of one put away, and why one is mine, whose mark stays", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = await save(a, WORDS);
    const [one, two, three] = [await save(a, "The mill closes at nine on Fridays."), await save(a, "The bus stop has moved to the quay."), await save(a, "I like the sound of the weir.")];
    const why = `She told me that ${WORDS}`;
    a.did(() => a.store.revise(one, { body: "The mill closes at ten on Fridays.", reason: why }));
    a.did(() => a.store.archive(two, why));
    a.did(() => a.store.setAbout(three, "me", { by: "owner", why }));
    await rounds(a, b);
    await remove(a, id);
    await rounds(a, b);
    pass(DAY + HOUR);
    await rounds(a, b);
    for (const x of [a, b]) expect([x.name, holding(x.dir, MARK)]).toEqual([x.name, []]);
    expect([a.store.versions(one)[0]?.reason, a.store.row(two)?.archived_reason]).toEqual([TAKEN_OUT, TAKEN_OUT]);
    expect(a.store.syncRead((t) => t.db.all("SELECT reason FROM core_events WHERE memory_id = ?", three))).toEqual([{ reason: `me (was unmarked): ${TAKEN_OUT}` }]);
  });

  test("a reflection another computer names with its erase goes here too: where the erased memory still is and nothing ties the two, and when the reflection comes after the erase", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = await save(a, WORDS);
    const entry = (n: string) => a.store.put({ type: "memory", kind: "fact", title: `Reflected: ${n}`, body: `It stayed with me all week, ${n}, in words of its own.`, meta: { reflection: `rfl_${n}`, cites: [] }, source: "reflection", learnedOn: "2026-12-01" });
    const its = (x: string) => [{ kind: "save" as const, payload: { memory: asWritten(a.store, x)! } }];
    const first = a.did(() => entry("first"), its);
    const late = entry("late");
    await rounds(a, b);
    expect([b.store.row(id)?.body, b.store.row(first)?.body.includes("first"), b.store.row(late)]).toEqual([WORDS, true, undefined]);
    a.did(() => null, () => [{ kind: "erase", payload: { id, heldAt: null, rows: [first, late] } }]);
    await a.send();
    await rounds(b);
    expect([b.store.isErased(id), b.store.row(first)?.body]).toEqual([true, REDACTED_REFLECTION]);
    a.did(() => null, () => its(late));
    await a.send();
    await rounds(b);
    expect(b.store.row(late)?.body).toBe(REDACTED_REFLECTION);
  });

  test("an emptied reflection names none of the erased any more, and doesn't wait for a night that was taken out with it", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const [id, second] = [await save(a, WORDS), await save(a, "Wendel waxed the blue door twice before the frost came.")];
    const entry = a.did(() => a.store.put({ type: "memory", kind: "fact", title: "Reflected: both", body: "The two of them stayed with me all week.", meta: { reflection: "rfl_both", cites: [id, second] }, source: "reflection", learnedOn: "2026-12-01" }), (x) => [{ kind: "save", payload: { memory: asWritten(a.store, x)! } }]);
    await rounds(a, b);
    for (const x of [id, second]) {
      await remove(a, x);
      await rounds(a, b);
      pass(DAY + HOUR);
      await rounds(a, b);
    }
    for (const c of [a, b]) expect([c.name, c.store.row(entry)?.body, (JSON.parse(c.store.row(entry)!.meta) as { cites: unknown }).cites]).toEqual([c.name, REDACTED_REFLECTION, []]);
    const night = { id: "rfl_late", dream: "drm_taken_out", date: "2026-12-01", startedAt: NOON, finishedAt: NOON, questions: [], shown: [], entry: REDACTED_REFLECTION, entryId: null, cites: [], share: null, shareCites: [], shareState: "none" as const, model: null };
    a.did(() => null, () => [{ kind: "reflection", needs: ["drm_taken_out"], payload: night }, { kind: "reflection", needs: ["drm_not_yet"], payload: { ...night, id: "rfl_words", dream: "drm_not_yet", entry: "It was a quiet day." } }]);
    await a.send();
    await b.receive();
    expect([b.store.reflection("rfl_late")?.entry, b.store.reflection("rfl_words"), b.store.syncRead((t) => t.waiting().length)]).toEqual([REDACTED_REFLECTION, undefined, 1]);
  });

  for (const [sent, undone] of [[false, false], [true, false], [true, true]] as const)
    test(`a reflection that was shown the memory and doesn't say it, ${sent ? "sent" : "still to send"} when sync goes off, and the delete ${undone ? "is undone elsewhere in time: whole everywhere but where it was erased" : "stands: it goes whole on every computer"}`, async () => {
      const [a, b] = [await add("laptop"), await add("desk")];
      const [id, other] = [await save(a, WORDS), await save(a, "Wendel waxed the blue door twice before the frost came.")];
      await rounds(a, b);
      const call = async (args: Record<string, unknown>): Promise<Record<string, unknown>> => (await a.server.call("reflect", args)).structuredContent ?? {};
      const SAYS = "Wendel waxed it twice, and I like him for it.";
      const reflection = String((await call({ phase: "begin" }))["reflection"]);
      await call({ phase: "finish", reflection, entry: SAYS, cites: [other], share: null });
      const r = a.store.reflection(reflection)!;
      const entry = r.entry_id!;
      expect([r.shown.includes(id), r.cites.includes(id), a.store.row(entry)?.body]).toEqual([true, false, SAYS]);
      if (sent) await rounds(a, b);
      if (undone) await remove(b, id);
      if (undone) await rounds(b, a);
      off(a);
      if (!undone) await remove(a, id);
      if (undone) {
        await remove(b, id, true);
        await rounds(b);
      }
      pass(DAY + HOUR);
      await worker(a);
      expect([a.store.isErased(id), a.store.reflection(reflection)?.entry, a.store.row(entry)?.body]).toEqual([true, REDACTED_REFLECTION, REDACTED_REFLECTION]);
      await on(a);
      const c = await add("attic");
      for (let i = 0; i < 3; i += 1) {
        await rounds(a, b, c);
        pass(13 * HOUR);
      }
      // Undone in time: whole for everybody else, also who joins now.
      for (const x of [a, b, c]) {
        const whole = undone && x !== a;
        expect([x.name, x.store.reflection(reflection)?.entry, x.store.row(entry)?.body, x.store.isErased(id)]).toEqual([x.name, whole ? SAYS : REDACTED_REFLECTION, whole ? SAYS : REDACTED_REFLECTION, !undone]);
      }
    });

  for (const first of ["the one undone", "the one that stands"] as const)
    test(`one reflection says two deleted memories, and only one of the deletes is undone elsewhere: it goes on every computer for the other; ${first} was erased first`, async () => {
      const [a, b] = [await add("laptop"), await add("desk")];
      const OTHER = "Wendel keeps the brass sextant beneath the chapel organ.";
      const id = await save(a, WORDS);
      const two = a.did(() => a.store.put({ type: "memory", kind: "fact", body: OTHER, learnedOn: "2026-12-01" }), (x) => [{ kind: "save", payload: { memory: asWritten(a.store, x)! } }]);
      const entry = a.did(() => a.store.put({ type: "memory", kind: "fact", title: "Reflected: both", body: `The two stay with me: ${WORDS} ${OTHER}`, meta: { reflection: "rfl_two", cites: [] }, source: "reflection", learnedOn: "2026-12-01" }), (x) => [{ kind: "save", payload: { memory: asWritten(a.store, x)! } }]);
      await rounds(a, b);
      expect([b.store.row(entry)?.body.includes("sextant"), b.store.row(two)?.body]).toEqual([true, OTHER]);
      await remove(b, id);
      await rounds(b, a);
      off(a);
      if (first === "the one that stands") {
        // Asked for outright, so it goes at once.
        await confirm(a, two);
      }
      await remove(b, id, true);
      await rounds(b);
      if (first === "the one undone") await remove(a, two);
      pass(DAY + HOUR);
      await worker(a);
      await worker(a);
      expect([a.store.isErased(id), a.store.isErased(two)]).toEqual([true, true]);
      await on(a);
      const c = await add("attic");
      for (let i = 0; i < 4; i += 1) {
        await rounds(a, b, c);
        pass(13 * HOUR);
      }
      for (const x of [a, b, c]) expect([x.name, x.store.row(id)?.body, x.store.isErased(two), holding(x.dir, "sextant")]).toEqual([x.name, WORDS, true, []]);
    });

  for (const when of ["is hidden by then", "is deleted after that"] as const)
    for (const more of [1, 2] as const)
      test(`one row says the memory and ${String(more)} nobody else ever got: an erase here whose delete was undone elsewhere empties it first, and ${more === 1 ? "the other" : "each of the others"} ${when}; its words go everywhere`, async () => {
        const [a, b] = [await add("laptop"), await add("desk")];
        const others = ["Wendel keeps the brass sextant beneath the chapel organ.", "Old Ottoline buried a sextant case behind the smithy wall."].slice(0, more);
        const id = await save(a, WORDS);
        await rounds(a, b);
        const entry = a.did(() => a.store.put({ type: "memory", kind: "fact", title: "Reflected: all of it", body: `These stay with me: ${WORDS} ${others.join(" ")}`, meta: { reflection: "rfl_all", cites: [] }, source: "reflection", learnedOn: "2026-12-01" }), (x) => [{ kind: "save", payload: { memory: asWritten(a.store, x)! } }]);
        await rounds(a, b);
        expect(b.store.row(entry)?.body.includes("sextant")).toBe(true);
        await remove(b, id);
        await rounds(b, a);
        off(a);
        // Written down with sync off, as what a row read late is.
        const unknown = others.map((body) => a.store.put({ type: "memory", kind: "fact", body, learnedOn: "2026-12-01" }));
        await remove(b, id, true);
        await rounds(b);
        if (when === "is hidden by then") for (const x of unknown) await remove(a, x);
        pass(DAY + HOUR);
        await worker(a);
        expect([a.store.isErased(id), a.store.row(entry)?.body]).toEqual([true, REDACTED_REFLECTION]);
        if (when === "is deleted after that") {
          expect(a.store.syncRead((t) => t.db.all<{ value: string }>("SELECT value FROM sync_state WHERE key LIKE 'delete.also.%'").map((r) => r.value.includes(entry)))).toEqual(unknown.map(() => true));
          for (const x of unknown) await remove(a, x);
          pass(DAY + HOUR);
          await worker(a);
        }
        expect(unknown.map((x) => a.store.isErased(x))).toEqual(unknown.map(() => true));
        expect(a.store.syncRead((t) => t.db.all("SELECT key FROM sync_state WHERE key LIKE 'delete.also.%'"))).toEqual([]);
        await on(a);
        const c = await add("attic");
        for (let i = 0; i < 4; i += 1) {
          await rounds(a, b, c);
          pass(13 * HOUR);
        }
        for (const x of [a, b, c]) expect([x.name, x.store.row(id)?.body, holding(x.dir, "sextant")]).toEqual([x.name, WORDS, []]);
      });

  test("the same of the reason my page was written for, which every store knows by another id", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const OTHER = "Wendel keeps the brass sextant beneath the chapel organ.";
    const id = await save(a, WORDS);
    await rounds(a, b);
    const version = ((await a.server.call("self_page", {})).structuredContent ?? {})["version"];
    expect(((await a.server.call("self_page", { body: "I look after the garden notes.", reason: `Odile told me: ${WORDS} And: ${OTHER}`, ifVersion: version })).structuredContent ?? {})["stored"]).toBe(true);
    await rounds(a, b);
    await rounds(b, a);
    expect(holding(b.dir, "sextant")).not.toEqual([]);
    await remove(b, id);
    await rounds(b, a);
    off(a);
    const two = a.store.put({ type: "memory", kind: "fact", body: OTHER, learnedOn: "2026-12-01" });
    await remove(b, id, true);
    await rounds(b);
    await remove(a, two);
    pass(DAY + HOUR);
    await worker(a);
    expect([a.store.isErased(id), a.store.isErased(two)]).toEqual([true, true]);
    await on(a);
    const c = await add("attic");
    for (let i = 0; i < 4; i += 1) {
      await rounds(a, b, c);
      pass(13 * HOUR);
    }
    for (const x of [a, b, c]) expect([x.name, x.store.row(id)?.body, holding(x.dir, "sextant")]).toEqual([x.name, WORDS, []]);
  });

  for (const carrier of ["why two others were settled", "why my page was written", "a reflection"] as const)
    for (const went of ["waits to go with the delete", "had gone before the memory was saved", "is written after the delete, before a round", "is written after the delete had gone out"] as const)
      for (const end of ["the computer is lost", "the delete is undone in time"] as const)
        test(`a memory nobody else ever got, and ${carrier} says it and ${went}; ${end}`, async () => {
          const [a, b] = [await add("laptop"), await add("desk")];
          const QUOTE = "Wendel keeps the brass sextant beneath the chapel organ.";
          const [one, other] = [await save(a, "The blue boat is moored at the mill."), await save(a, "The blue boat is moored at the lock.")];
          await rounds(a, b);
          const call = async (tool: string, args: Record<string, unknown>): Promise<Record<string, unknown>> => (await a.server.call(tool, args)).structuredContent ?? {};
          const quote = async (): Promise<void> => {
            if (carrier === "why two others were settled") await call("remember", { settle: { holds: other, over: one, how: "changed", why: `Odile said so. ${QUOTE}` } });
            else if (carrier === "why my page was written") await call("self_page", { body: "I look after the garden notes.", reason: `Odile told me: ${QUOTE}`, ifVersion: (await call("self_page", {}))["version"] });
            else await call("reflect", { phase: "finish", reflection: (await call("reflect", { phase: "begin" }))["reflection"], entry: `I keep thinking of it. ${QUOTE}`, cites: [one], share: null });
          };
          if (went.startsWith("had")) {
            await quote();
            await rounds(a, b);
          }
          const id = await save(a, QUOTE);
          if (went.startsWith("waits")) await quote();
          expect(holding(a.dir, "sextant")).not.toEqual([]);
          await remove(a, id);
          if (went.endsWith("had gone out")) await round(a);
          if (went.startsWith("is written")) await quote();
          await round(a);
          await round(b);
          expect(b.store.row(id)).toBeUndefined();
          const c = await add("attic");
          if (end === "the delete is undone in time") {
            await remove(a, id, true);
            await rounds(a, b, c);
            await rounds(a, b, c);
          }
          for (let i = 0; i < 4; i += 1) {
            pass(13 * HOUR);
            if (end !== "the computer is lost") await rounds(a);
            await rounds(b, c);
          }
          if (end === "the computer is lost") {
            for (const x of [b, c]) expect([x.name, holding(x.dir, "sextant")]).toEqual([x.name, []]);
            // And it is found after all.
            await rounds(a, b, c);
            await rounds(a, b, c);
            for (const x of [a, b, c]) expect([x.name, x.store.isErased(id), holding(x.dir, "sextant")]).toEqual([x.name, true, []]);
          } else {
            const says = (x: Computer): unknown => [
              x.store.row(id)?.body,
              carrier === "why two others were settled" ? x.store.contradictionSettles({}).map((s) => s.why) : carrier === "a reflection" ? x.store.reflections({ limit: 1 })[0]?.entry : x.server.counterpart.self.page()?.body,
              x.store.syncRead((t) => t.db.all("SELECT key FROM sync_state WHERE key LIKE 'delete.rows.%'")),
            ];
            expect(JSON.stringify(says(a)).includes("sextant")).toBe(true);
            for (const x of [b, c]) expect([x.name, says(x)]).toEqual([x.name, says(a)]);
          }
        });

  test("one reason says two, the one that was emptied for is undone elsewhere, and the other, which all may have, is erased at once: who reads it all only then never says complete with the words there", async () => {
    const [a, b, c] = [await add("laptop"), await add("desk"), await add("attic")];
    const OTHER = "Wendel keeps the brass sextant beneath the chapel organ.";
    const [id, one, two] = [await save(a, WORDS), await save(a, "The blue boat is moored at the mill."), await save(a, "The blue boat is moored at the lock.")];
    await rounds(a, b, c);
    const other = await save(a, OTHER);
    await a.server.call("remember", { settle: { holds: two, over: one, how: "changed", why: `Odile said so. ${WORDS} And: ${OTHER}` } });
    await remove(a, id);
    await rounds(a, c);
    off(a);
    await remove(c, id, true);
    await rounds(c);
    pass(DAY + HOUR);
    await worker(a);
    expect(a.store.isErased(id)).toBe(true);
    await confirm(a, other);
    await on(a);
    await round(a);
    for (let i = 0; i < 3; i += 1) {
      await round(b);
      if (b.store.removalRecord(other).some((x) => x.stage === "complete")) expect(holding(b.dir, "sextant")).toEqual([]);
    }
    await rounds(a, b, c);
    for (const x of [a, b, c]) expect([x.name, x.store.isErased(other), holding(x.dir, "sextant")]).toEqual([x.name, true, []]);
  });

  for (const how of ["more waits than one request takes, and the line drops after the first", "it is written while a round is sending"] as const)
    test(`a memory nobody else ever got, and what says it was written after its delete: ${how}, and the computer is lost`, async () => {
      const [a, b] = [await add("laptop"), await add("desk")];
      const QUOTE = "Wendel keeps the brass sextant beneath the chapel organ.";
      const [one, other] = [await save(a, "The blue boat is moored at the mill."), await save(a, "The blue boat is moored at the lock.")];
      await rounds(a, b);
      const id = await save(a, QUOTE);
      await remove(a, id);
      await round(a);
      const quote = async (): Promise<void> => void (await a.server.call("remember", { settle: { holds: other, over: one, how: "changed", why: `Odile said so. ${QUOTE}` } }));
      const drops = how.startsWith("more");
      if (drops) await quote();
      for (let i = 0; i < 4; i += 1) await save(a, `The ferry left the ${["north", "south", "east", "west"][i]!} pier at ${String(i + 3)}.`);
      const sent: string[][] = [];
      const line = Object.assign(Object.create(log) as FakeLog, {
        append: async (to: Parameters<FakeLog["append"]>[0], batch: readonly AnyAction[]) => {
          if (drops && sent.length === 1) throw new Error("the line dropped");
          const out = await log.append(to, batch);
          sent.push(batch.map((x) => x.kind));
          if (!drops && sent.length === 1) await quote();
          return out;
        },
      });
      await syncRound(a.store, () => line, { batch: 2 }).catch(() => undefined);
      expect(await inLog("sextant")).toBe(true);
      // The delete that names it, and then what it names.
      expect(sent.flat().filter((k) => k === "hold" || k === "settle")).toEqual(["hold", "settle"]);
      for (let i = 0; i < 4; i += 1) {
        await rounds(b);
        pass(13 * HOUR);
      }
      await rounds(b);
      expect(holding(b.dir, "sextant")).toEqual([]);
    });

  test("an answer about two others, heard after this computer erased what its reason quotes, isn't told again from here", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const [one, two] = [await save(a, "The blue boat is moored at the mill."), await save(a, "The blue boat is moored at the lock.")];
    const id = await save(a, WORDS);
    await rounds(a, b);
    off(b);
    await remove(b, id);
    pass(DAY + HOUR);
    await worker(b);
    expect(b.store.isErased(id)).toBe(true);
    const why = `Odile said so. ${WORDS}`;
    await a.server.call("remember", { settle: { holds: two, over: one, how: "changed", why } });
    await round(a);
    await on(b);
    await round(b);
    // Its rows are read once more before anybody could tell it what quotes the memory.
    off(b);
    await on(b);
    await round(b);
    expect((await entries()).map((e) => e.action as AnyAction).filter((e) => e.computer === b.store.syncRead((t) => t.computer()) && JSON.stringify(e).includes(MARK)).map((e) => e.id)).toEqual([]);
    for (let i = 0; i < 3; i += 1) await rounds(a, b);
    pass(DAY + HOUR);
    await rounds(a, b);
    for (const x of [a, b]) expect([x.name, x.store.isErased(id), holding(x.dir, MARK)]).toEqual([x.name, true, []]);
  });

  test("a reflection an erase emptied while it waited for its night waits for nothing any more", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = await save(a, WORDS);
    const night = { id: "rfl_waits", dream: "drm_never_comes", date: "2026-12-01", startedAt: NOON, finishedAt: NOON, questions: [], shown: [id], entry: `I read it again: ${WORDS}`, entryId: null, cites: [id], share: null, shareCites: [], shareState: "none" as const, model: null, detail: {} };
    a.did(() => null, () => [{ kind: "reflection", needs: ["drm_never_comes", id], payload: night as never }]);
    await rounds(a, b);
    expect(b.store.syncRead((t) => t.waiting().length)).toBe(1);
    await remove(a, id);
    await rounds(a, b);
    pass(DAY + HOUR);
    await rounds(a, b);
    await rounds(a, b);
    expect([b.store.isErased(id), b.store.syncRead((t) => [t.waiting().length, t.aside().length]), holding(b.dir, MARK)]).toEqual([true, [0, 0], []]);
  });

  test("a name whose wording can't be read empties the whole row, and isn't passed over", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = await save(a, WORDS);
    const entry = a.did(() => a.store.put({ type: "memory", kind: "fact", title: "Reflected: one", body: "It stayed with me all week, in words of its own.", meta: { reflection: "rfl_one", cites: [] }, source: "reflection", learnedOn: "2026-12-01" }), (x) => [{ kind: "save", payload: { memory: asWritten(a.store, x)! } }]);
    await rounds(a, b);
    a.did(() => null, () => [{ kind: "erase", payload: { id, heldAt: null, parts: [{ id: entry, what: "text", at: 1.5, by: "cmp one", said: -1 }] } }]);
    await a.send();
    await rounds(b);
    expect([b.store.isErased(id), b.store.row(entry)?.body]).toEqual([true, REDACTED_REFLECTION]);
  });

  for (const how of ["erased with sync off", "erased with sync on, and its rows are read again"] as const)
    test(`a reflection only one computer ties to the erased memory is emptied on the others too: ${how}`, async () => {
      const [a, b] = [await add("laptop"), await add("desk")];
      const id = await save(a, WORDS);
      // Tied on the laptop alone: what the desk was told of it names nothing.
      const entry = a.did(
        () => a.store.put({ type: "memory", kind: "fact", title: "Reflected: the week", body: "It stayed with me all week, in words of its own.", meta: { reflection: "rfl_week", cites: [id] }, source: "reflection", learnedOn: "2026-12-01" }),
        (x) => [{ kind: "save", payload: { memory: ((m) => ({ ...m, meta: { ...m.meta, cites: [] } }))(asWritten(a.store, x)!) } }],
      );
      await rounds(a, b);
      expect([b.store.row(entry)?.body, b.store.row(id)?.body]).toEqual(["It stayed with me all week, in words of its own.", WORDS]);
      if (how === "erased with sync off") off(a);
      await remove(a, id);
      if (how !== "erased with sync off") await rounds(a);
      pass(DAY + HOUR);
      await worker(a);
      if (how !== "erased with sync off") {
        await rounds(a);
        off(a);
      }
      await on(a);
      await rounds(a, b);
      await rounds(a, b);
      expect([a, b].map((c) => [c.name, c.store.isErased(id), c.store.row(entry)?.body])).toEqual([a, b].map((c) => [c.name, true, REDACTED_REFLECTION]));
    });

  test("a reflection put away for a reason that says it loses the reason alone, on every computer", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = await save(a, WORDS);
    const entry = a.did(() => a.store.put({ type: "memory", kind: "fact", title: "Reflected: the weir", body: "The weir was loud all week, and I liked it.", meta: { reflection: "rfl_weir", cites: [] }, source: "reflection", learnedOn: "2026-12-01" }), (x) => [{ kind: "save", payload: { memory: asWritten(a.store, x)! } }]);
    a.did(() => a.store.archive(entry, `Because ${WORDS}`));
    await rounds(a, b);
    const c = await add("attic");
    await remove(a, id);
    await rounds(a, b, c);
    pass(DAY + HOUR);
    await rounds(a, b, c);
    for (const x of [a, b, c]) expect([x.name, x.store.row(entry)?.title, x.store.row(entry)?.body, x.store.row(entry)?.archived_reason, holding(x.dir, MARK)]).toEqual([x.name, "Reflected: the weir", "The weir was loud all week, and I liked it.", TAKEN_OUT, []]);
  });

  test("the rows an erase names are found under a computer's own ids for them, and a reflection reworded since loses what it said before, and not what it says", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const same = "The boathouse gets its new door in spring.";
    const [theirs, mine] = [await save(a, same), await save(b, same)];
    await rounds(a, b);
    expect([mine === theirs, b.store.syncRead((t) => t.here(theirs))]).toEqual([false, mine]);
    // The desk never gets the memory: it reads on once the delete is there.
    const id = await save(a, WORDS);
    const calm = "It was a mild week, and I walked a lot.";
    const entry = a.did(() => a.store.put({ type: "memory", kind: "fact", title: "Reflected: the week", body: `It stays with me: ${WORDS}`, meta: { reflection: "rfl_week", cites: [] }, source: "reflection", learnedOn: "2026-12-01" }), (x) => [{ kind: "save", payload: { memory: asWritten(a.store, x)! } }]);
    a.did(() => a.store.revise(entry, { title: "Reflected: a mild week", body: calm, reason: "said better" }));
    a.did(() => a.store.archive(theirs, `Because ${WORDS}`));
    await remove(a, id);
    await rounds(a, b);
    pass(DAY + HOUR);
    await rounds(a, b);
    await rounds(a, b);
    for (const c of [a, b]) {
      const its = c === a ? theirs : mine;
      expect([c.name, c.store.row(its)?.archived_reason, c.store.row(entry)?.title, c.store.row(entry)?.body]).toEqual([c.name, TAKEN_OUT, "Reflected: a mild week", calm]);
      expect([c.name, holding(c.dir, MARK), c.store.removalRecord(id).at(-1)?.stage]).toEqual([c.name, [], "complete"]);
    }
  });

  for (const linked of [true, false])
    test(`what hangs on an emptied reflection goes with its text: the words of a feeling and its tags (${linked ? "it cites the memory" : "nothing ties them"})`, async () => {
      const [a, b] = [await add("laptop"), await add("desk")];
      const id = await save(a, WORDS);
      const entry = a.did(
        () => a.store.put({ type: "memory", kind: "fact", title: "Reflected: the key", body: `It stays with me: ${WORDS}`, meta: { reflection: "rfl_key", cites: linked ? [id] : [] }, source: "reflection", learnedOn: "2026-12-01", tags: [`${MARK} key`] }),
        (x) => [{ kind: "save", payload: { memory: asWritten(a.store, x)! } }],
      );
      a.did(() => a.store.addFeelings(entry, [{ whose: "self", core: "happy", emotion: "proud", strength: 0.5, carriedBy: `because ${WORDS}` }]));
      await rounds(a, b);
      expect(holding(b.dir, MARK)).not.toEqual([]);
      await remove(a, id);
      await rounds(a, b);
      pass(DAY + HOUR);
      await rounds(a, b);
      for (const c of [a, b]) expect([c.name, c.store.row(entry)?.body, c.store.feelingsFor(entry).map((f) => [f.emotion, f.carried_by]), holding(c.dir, MARK)]).toEqual([c.name, REDACTED_REFLECTION, [["proud", ""]], []]);
    });

  test("the saved wake lets go of what was taken out too, on a computer that never had the memory and can't ask it", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    off(a);
    const id = await save(a, WORDS);
    const entry = a.store.withAction(() => a.store.put({ type: "memory", kind: "fact", title: "Reflected: the key", body: `It stays with me: ${WORDS}`, meta: { reflection: "rfl_key", cites: [] }, source: "reflection", learnedOn: "2026-12-01" }));
    await remove(a, id);
    await on(a);
    await rounds(a, b);
    expect([b.store.row(id), b.store.getMeta("self.briefing")?.includes(MARK)]).toEqual([undefined, true]);
    pass(DAY + HOUR);
    await rounds(a);
    await b.receive();
    await worker(b);
    expect([b.store.row(entry)?.body, b.store.removalRecord(id).at(-1)?.stage, holding(b.dir, MARK)]).toEqual([REDACTED_REFLECTION, "complete", []]);
  });

  for (const who of ["another computer, while the first was off", "the first itself, after its erase"] as const)
    test(`an erase names a wording, not a row: what was written since by ${who} stays on every computer, and what it was goes`, async () => {
      const [a, b, c] = [await add("laptop"), await add("desk"), await add("attic")];
      const entry = a.did(() => a.store.put({ type: "memory", kind: "fact", title: "Reflected: the key", body: `It stays with me: ${WORDS}`, meta: { reflection: "rfl_key", cites: [] }, source: "reflection", learnedOn: "2026-12-01" }), (x) => [{ kind: "save", payload: { memory: asWritten(a.store, x)! } }]);
      a.did(() => a.store.addFeelings(entry, [{ whose: "self", core: "happy", emotion: "proud", strength: 0.5, carriedBy: `because ${WORDS}` }]));
      a.did(() => a.store.tagMemory(entry, ["blue watering can"], "self"));
      await rounds(a, b, c);
      expect(c.store.tagsOf(entry).map((t) => t.tag)).toEqual(["blue watering can"]);
      // The memory itself never leaves the first one.
      off(a);
      const id = await save(a, WORDS);
      const calm = { title: "Reflected: a mild week", body: "It was a mild week, and I walked a lot.", reason: "said better" };
      if (who.startsWith("another")) b.did(() => b.store.revise(entry, calm));
      await remove(a, id);
      pass(DAY + HOUR);
      await worker(a);
      expect([a.store.isErased(id), a.store.row(entry)?.body]).toEqual([true, REDACTED_REFLECTION]);
      if (who.startsWith("the first")) a.store.withAction(() => a.store.revise(entry, calm));
      await rounds(b, c);
      await on(a);
      for (let i = 0; i < 3; i += 1) {
        await rounds(a, b, c);
        pass(13 * HOUR);
      }
      for (const x of [a, b, c]) expect([x.name, x.store.row(entry)?.title, x.store.row(entry)?.body, x.store.feelingsFor(entry).map((f) => f.carried_by), x.store.tagsOf(entry), holding(x.dir, MARK)]).toEqual([x.name, calm.title, calm.body, [""], [], []]);
    });

  test("nor do they come back under the name another computer gave the same reflection, and nobody is asked which of the two is right", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = await save(a, WORDS);
    await rounds(a, b);
    const put = (c: typeof a): string => c.store.put({ type: "memory", kind: "fact", title: "Reflected: the key", body: `It stays with me: ${WORDS}`, meta: { reflection: `rfl_${c.name}`, cites: [id] }, source: "reflection", learnedOn: "2026-12-01" });
    const mine = put(b);
    const theirs = a.did(() => put(a), (x) => [{ kind: "save", payload: { memory: asWritten(a.store, x)! } }]);
    await a.send();
    await b.receive();
    expect([b.store.syncRead((t) => t.here(theirs)), b.store.row(theirs)]).toEqual([mine, undefined]);
    await remove(b, id);
    await rounds(b);
    pass(DAY + HOUR);
    await rounds(b);
    expect(b.store.row(mine)?.body).toBe(REDACTED_REFLECTION);
    a.did(() => null, () => [{ kind: "save", payload: { memory: asWritten(a.store, theirs)! } }]);
    await a.send();
    await b.receive();
    expect([b.store.row(mine)?.body, b.store.versions(mine).filter((v) => v.body.includes(MARK))]).toEqual([REDACTED_REFLECTION, []]);
    await rounds(a, b);
    for (const c of [a, b]) expect([c.name, c.store.row(c === a ? theirs : mine)?.body, holding(c.dir, MARK), c.store.syncRead((t) => t.db.all("SELECT what FROM sync_clashes WHERE what LIKE 'two-%'"))]).toEqual([c.name, REDACTED_REFLECTION, [], []]);
  });

  test("the line an erase leaves of a reflection is no earlier wording of it: one sent again by a computer that still has the words doesn't bring them back", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = await save(a, WORDS);
    const reflect = (n: string): string => a.did(() => a.store.put({ type: "memory", kind: "fact", title: `Reflected: the key ${n}`, body: `What stays with me, ${n}: ${WORDS}`, meta: { reflection: `rfl_${n}`, cites: [id] }, source: "reflection", learnedOn: "2026-12-01" }), (x) => [{ kind: "save", payload: { memory: asWritten(a.store, x)! } }]);
    const [said, other] = [reflect("one"), reflect("two")];
    await rounds(a, b);
    await remove(b, id);
    await rounds(b);
    pass(DAY + HOUR);
    await rounds(b);
    expect([b.store.row(said)?.body, b.store.row(other)?.body, holding(b.dir, MARK)]).toEqual([REDACTED_REFLECTION, REDACTED_REFLECTION, []]);
    // The same line in both says nothing of the two: a night lets neither go. One out of recall for another reason is no other case.
    expect(contentHashCandidates({ store: b.store, liveIds: [said, other], day: b.store.livedDay() } as unknown as Parameters<typeof contentHashCandidates>[0])).toEqual([]);
    b.store.archive(other, "merged");
    // The laptop hears of it: cut short before its own erase, it has the words still, and not as something they gave way to.
    await a.receive();
    expect([a.store.row(said)?.body.includes(MARK), a.store.versions(said).map((v) => v.body)]).toEqual([true, []]);
    // On its way from an older build: the words, with that line as what they were written over.
    const its = asWritten(a.store, said)!;
    const line = { title: "Reflected: [redacted]", body: REDACTED_REFLECTION, meta: {}, learnedOn: its.learnedOn, happenedOn: null, eventDate: null, occurredOn: null, saidBy: null, status: null, model: null, writtenAt: NOON, archivedAt: a.now, reason: "sync" };
    a.did(() => null, () => [its, asWritten(a.store, other)!].map((memory) => ({ kind: "save" as const, payload: { memory, earlier: [line] } })));
    await a.send();
    await b.receive();
    for (const x of [said, other]) expect([b.store.row(x)?.body, b.store.versions(x).some((v) => v.body.includes(MARK))]).toEqual([REDACTED_REFLECTION, false]);
    await rounds(a, b);
    for (const x of [a, b]) expect([x.name, x.store.row(said)?.body, holding(x.dir, MARK)]).toEqual([x.name, REDACTED_REFLECTION, []]);
  });

  test("cut short while it looks for what still says it, an erase has done nothing and doesn't say it is complete; the next turn does all of it", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = await save(a, WORDS);
    const [nine, ten] = [await save(a, "The mill closes at nine on Fridays."), await save(a, "The mill closes at ten on Fridays.")];
    const pair = await answer(a, ten, nine);
    await rounds(a, b);
    await remove(a, id);
    await rounds(a, b);
    const ops = a.store["ops"];
    ops.run("CREATE TRIGGER stopped_here BEFORE UPDATE OF why ON contradiction_settles BEGIN SELECT RAISE(ABORT, 'stopped here'); END");
    pass(DAY + HOUR);
    await rounds(a);
    const stages = (): string[] => a.store.removalRecord(id).map((r) => r.stage);
    expect([stages().includes("erasing"), stages().includes("complete"), a.store.row(id)?.body]).toEqual([true, false, WORDS]);
    expect(reasonOf(a, pair)).toEqual([["settle", expect.stringContaining(MARK)]]);
    expect(await found(a, id)).toBe(false);
    ops.run("DROP TRIGGER stopped_here");
    // The steps of an erase are noted by the wall clock, and one cut short is taken up an hour later.
    sweepHeldRemovals(a.store, { now: Date.now() + 2 * HOUR });
    await rounds(a, b);
    expect([stages().at(-1), reasonOf(a, pair), holding(a.dir, MARK), holding(b.dir, MARK)]).toEqual(["complete", [["settle", TAKEN_OUT]], [], []]);
  });

  test("and why my page was written, which comes where the memory is erased already: the page is the same page on both, and the reason goes", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = await save(a, WORDS);
    await rounds(a, b);
    await remove(b, id);
    await rounds(b);
    pass(DAY + HOUR);
    await rounds(b);
    expect(b.store.isErased(id)).toBe(true);
    // The laptop hasn't heard. Its page goes out as it had written it.
    await a.server.call("self_page", {});
    expect(sc(await a.server.call("self_page", { body: "I look after the garden notes.", reason: `Odile told me: ${WORDS}` }))["stored"]).toBe(true);
    await a.send();
    await b.receive();
    expect(holding(b.dir, MARK)).not.toEqual([]);
    await rounds(a, b);
    await rounds(a, b);
    for (const x of [a, b]) {
      expect([x.name, x.server.counterpart.self.page()?.body]).toEqual([x.name, "I look after the garden notes."]);
      expect([x.name, holding(x.dir, MARK)]).toEqual([x.name, []]);
    }
  });

  test("what a night makes of one that is only here stays there, is counted, and goes if it is said", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = await save(a, WORDS);
    const other = await save(a, "The rain butt is by the shed.");
    await rounds(a, b);
    await onlyOn(b, id, [a]);
    const made = byNight(b, [id, other], "Keys and rain belong together at the shed.");
    await rounds(b, a);
    expect([a.store.row(made), b.store.heldBack(made)]).toEqual([undefined, MADE_OF_ONLY_HERE]);
    expect(syncNotes(syncState(b.store), b.store).join("\n")).toMatch(/2 memories are only on this computer/);
    expect(syncState(b.store).madeHeld).toBe(0);
    const said = await save(b, "Keys belong at the shed, she says.", { updates: made, how: "changed" });
    await rounds(b, a);
    expect([a.store.row(said)?.body, a.store.row(made)]).toEqual(["Keys belong at the shed, she says.", undefined]);
  });

  /** first <- merged by a night <- a newer wording of that, and a merge of the newer one. The same chain twice. */
  test("the look back for one that is only here stops at the first memory the others have; for a folder that keeps its own it goes all the way", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const KEPT = "/work/boathouse";
    b.store.fenceWith((f) => f === KEPT);
    const first = await save(a, WORDS);
    await rounds(a, b);
    const merged = byNight(b, [first], "Keys want to be near water.");
    await rounds(b, a);
    expect(a.store.row(merged)?.body).toBe("Keys want to be near water.");
    await onlyOn(b, first, [a]);
    const said = await save(b, "Keys want to be near a door.", { updates: merged, how: "changed" });
    const again = byNight(b, [merged], "Water first, then the key.");
    await rounds(b, a);
    expect([said, again].map((x) => [a.store.row(x)?.body, b.store.heldBack(x)])).toEqual([["Keys want to be near a door.", null], ["Water first, then the key.", null]]);
    // Directly of it, it stays, though one that they have is beside it.
    const direct = byNight(b, [first, merged], "The can, and the water in it.");
    await rounds(b, a);
    expect([a.store.row(direct), b.store.heldBack(direct)]).toEqual([undefined, MADE_OF_ONLY_HERE]);

    const own = b.did(() => b.store.put({ type: "memory", kind: "fact", body: "The boathouse lock sticks in the cold.", salience: { novelty: null, relevance: 0.5, emotional: 0, predictive: 0.5 }, origin: { scope: KEPT } }));
    const ownMerged = byNight(b, [own], "Cold makes locks stubborn.");
    const ownSaid = await save(b, "Cold makes every lock stubborn.", { updates: ownMerged, how: "changed" });
    const ownAgain = byNight(b, [ownSaid], "Stubborn things are often only cold.");
    await rounds(b, a);
    expect([own, ownMerged, ownSaid, ownAgain].map((x) => [a.store.row(x), b.store.heldBack(x)])).toEqual([[undefined, "fenced"], [undefined, MADE_OF_KEPT], [undefined, MADE_OF_KEPT], [undefined, MADE_OF_KEPT]]);
    expect(await inLog("stubborn")).toBe(false);
  });

  test("one that is only here, and then its folder keeps its own: what is made of it stays for the folder, also a newer wording said in a conversation", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = b.did(() => b.store.put({ type: "memory", kind: "fact", body: WORDS, salience: { novelty: null, relevance: 0.5, emotional: 0, predictive: 0.5 }, origin: { scope: "/work/shed" } }));
    await rounds(b, a);
    expect(a.store.row(id)?.body).toBe(WORDS);
    await onlyOn(b, id, [a]);
    b.store.fenceWith((f) => f === "/work/shed");
    const made = byNight(b, [id], "Cold makes cans stubborn.");
    // The row a session in that folder writes.
    const said = b.did(() => b.store.put({ type: "memory", kind: "fact", body: "Cold makes every can stubborn.", source: "authored", salience: { novelty: null, relevance: 0.5, emotional: 0, predictive: 0.5 }, meta: { updates: id, updatesMethod: "declared" }, origin: { scope: "/work/elsewhere" } }));
    await rounds(b, a);
    expect([made, said].map((x) => [a.store.row(x), b.store.heldBack(x)])).toEqual([[undefined, MADE_OF_KEPT], [undefined, MADE_OF_KEPT]]);
    expect(await inLog("stubborn")).toBe(false);
  });

  test("only here, and the others have the same words by another name: what is added here goes out by theirs, also what was added while alone, and a late erase of the old one doesn't mark it again", async () => {
    const [a, b, c] = [await add("laptop"), await add("desk"), await add("attic")];
    const id = await save(b, WORDS);
    await rounds(b, a, c);
    off(c);
    await remove(b, id);
    await rounds(b, a);
    off(b);
    pass(2 * DAY);
    await rounds(a);
    await remove(b, id, true);
    await on(b);
    await rounds(b);
    const mark = (): unknown => b.store.syncRead((t) => t.whyHere(id)) ?? null;
    expect(mark()).toBe(ONLY_HERE);
    const feel = (x: Computer, at: Ref, core: "calm" | "happy", emotion: string, carriedBy: string): void => void x.did(() => x.store.addFeelings(at, [{ whose: "self", core, emotion, strength: 0.5, carriedBy }]));
    feel(b, id, "calm", "relieved", "it was behind the barrel");
    await rounds(b);
    const theirs = await save(a, WORDS);
    expect(theirs).not.toBe(id);
    await rounds(a, b);
    expect(mark()).toBeNull();
    // The attic had the old delete, and erases that one by its own clock only now.
    await on(c);
    await rounds(c, b, a, c, b);
    expect(mark()).toBeNull();
    feel(b, id, "happy", "proud", "and nobody else had looked there");
    await rounds(b, a, c);
    for (const x of [a, c]) expect(x.store.feelingsFor(theirs).map((f) => f.carried_by)).toEqual(expect.arrayContaining(["it was behind the barrel", "and nobody else had looked there"]));
    // Deleted here, it goes there too, by their name.
    await remove(b, id);
    await rounds(b, a, c);
    for (const x of [a, c]) expect(x.store.holdState(theirs)).not.toBeNull();
  });

  test("the same where it was written on that computer: said again in the same words it is no repeat, and stays with the others when this one joins its two", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = await save(b, WORDS);
    await rounds(b, a);
    await remove(b, id);
    await rounds(b, a);
    off(b);
    pass(2 * DAY);
    await rounds(a);
    expect(await remove(b, id, true)).toMatchObject({ reason: "released" });
    await on(b);
    await rounds(b, a);
    const said = sc(await b.server.call("remember", { text: WORDS }));
    expect(said).toMatchObject({ stored: true });
    const again = String(said["id"]);
    expect(again).not.toBe(id);
    // Said a third time it is a repeat like any other.
    expect(sc(await b.server.call("remember", { text: WORDS }))["reason"]).toBe("duplicate-content");
    await rounds(b, a);
    b.did(() => runDedup({ store: b.store, day: b.store.livedDay(), budget: 100, apply: true, event: () => {}, step: () => {} } as unknown as Parameters<typeof runDedup>[0]));
    expect([id, again].map((x) => b.store.row(x)?.archived).sort()).toEqual([0, 1]);
    await rounds(b, a);
    expect([a.store.row(again)?.body, a.store.row(again)?.archived, a.store.isErased(id)]).toEqual([WORDS, 0, true]);
    // That one deleted from the other computer: the one that is only here still says it, and whoever deleted hears so.
    deleteNews(b.store).told();
    await remove(a, again);
    await rounds(a, b, a);
    expect(b.store.isHeld(id)).toBe(false);
    expect(deleteNews(a.store).lines).toEqual([expect.stringMatching(new RegExp(`still says what the deleted ${again} did: ${id}\\..* can only be deleted there`))]);
  });

  test("taken back here with sync off, inside the 24 hours: what the others will do is said, and turned on in time it is back everywhere", async () => {
    const { a, b, id } = await known();
    await remove(b, id);
    await rounds(b, a);
    off(b);
    pass(HOUR);
    expect(await remove(b, id, true)).toMatchObject({ reason: "released", note: expect.stringMatching(/^Back on this computer\. .*Turn sync on before then/) });
    await on(b);
    await rounds(b, a);
    pass(2 * DAY);
    await rounds(b, a);
    for (const x of [a, b]) expect([x.store.row(id)?.body, x.store.holdState(id), deleteNews(x.store).lines]).toEqual([WORDS, null, []]);
  });

  for (const [who, first] of [["the undo's", true], ["its own", false]] as const) {
    test(`it heard the delete and never the undo, and erased by itself: ${who} round first, it has the memory back whole, and nobody loses it`, async () => {
      const { a, b, id } = await known();
      const c = await add("attic");
      await rounds(c);
      const was = JSON.stringify([b.store.row(id)?.body, b.store.tagsOf(id).map((t) => t.tag), b.store.feelingsFor(id).map((f) => f.carried_by)]);
      await remove(a, id);
      await rounds(a, b, c);
      off(b);
      pass(HOUR);
      expect(await remove(a, id, true)).toMatchObject({ reason: "waits-for-account" });
      await rounds(a);
      pass(DAY);
      await worker(b);
      expect(b.store.isErased(id)).toBe(true);
      pass(3 * DAY);
      await on(b);
      await rounds(...(first ? [a, b, c] : [b, a, c]));
      for (const x of [a, b, c]) {
        expect([x.store.isErased(id), x.store.holdState(id), x.store.row(id)?.superseded_by]).toEqual([false, null, null]);
        expect(JSON.stringify(sc(await x.server.call("recall", { ids: [id] }))["memories"])).toContain(MARK);
        expect(JSON.stringify([x.store.row(id)?.body, x.store.tagsOf(id).map((t) => t.tag), x.store.feelingsFor(id).map((f) => f.carried_by)])).toBe(was);
      }
    });
  }

  test("a handoff with an earlier version, and a memory with its twin: both back whole, and no earlier version is lost to anybody", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    for (const c of [a, b]) c.store.syncStep((t) => t.setAddress(`/work/${c.name}`, "git.invented.example/odile/garden", c.now));
    for (const words of ["Next: oil the hinge on the saffron gate, then lift the last dahlias.", "Next: lift the last dahlias; the hinge of the cobalt shed is oiled."]) {
      await a.server.call("session_end", { handoff: words });
      a.now += 1_000;
    }
    const twins = [await save(a, WORDS), await save(b, WORDS)];
    await rounds(a, b);
    const handoff = a.store.list({ type: "schema", archived: false }).find((x) => a.store.row(x)!.meta.includes('"handoff"'))!;
    const ids = [handoff, ...a.store.earlierHandoffs(handoff).map((e) => e.id), ...twins];
    expect(ids).toHaveLength(4);
    const all = (c: Computer): unknown => ids.map((id) => [c.store.isErased(id), c.store.holdState(id), c.store.row(id)?.body, c.store.row(id)?.archived]);
    const was = [all(a), all(b)];
    await remove(a, handoff);
    await remove(a, twins[0]!);
    await rounds(a, b);
    off(b);
    pass(HOUR);
    for (const id of [handoff, twins[0]!]) expect(await remove(a, id, true)).toMatchObject({ reason: "waits-for-account" });
    await rounds(a);
    expect(all(a)).toEqual(was[0]);
    pass(DAY);
    await worker(b);
    // The twin goes by one id there.
    expect(ids.filter((id) => b.store.row(id) !== undefined).map((id) => b.store.isErased(id))).toEqual([true, true, true]);
    await on(b);
    await rounds(b, a);
    expect([all(a), all(b)]).toEqual(was);
    expect(b.store.syncRead((t) => t.db.all("SELECT key FROM sync_state WHERE key LIKE 'delete.back.%'"))).toEqual([]);
  });

  test("its whole store taken into the one where it was undone (a move between stores): the undo stands", async () => {
    const { a, b, id } = await known();
    await remove(a, id);
    await rounds(a, b);
    off(b);
    pass(HOUR);
    await remove(a, id, true);
    await rounds(a);
    pass(DAY);
    await worker(b);
    expect(b.store.isErased(id)).toBe(true);
    expect(mergeStores(b.store, a.store, { computer: computerOf(b.store), backup: () => true }).ok).toBe(true);
    await worker(a);
    expect([a.store.isErased(id), a.store.holdState(id), a.store.row(id)?.body]).toEqual([false, null, WORDS]);
  });

  test("never undone, or asked to go for good at the console: what it erased meanwhile is erased everywhere", async () => {
    const { a, b, id, later } = await known();
    await remove(a, id);
    await rounds(a, b);
    off(b);
    await confirm(b, later);
    pass(DAY + HOUR);
    await worker(b);
    await on(b);
    await rounds(b, a);
    expect((await entries()).flatMap((e) => ((e.action as AnyAction).kind === "erase" ? [(e.action as AnyAction).payload as { id: Ref; heldAt: number | null }] : [])).map((x) => [x.id, x.heldAt === null])).toEqual(expect.arrayContaining([[id, false], [later, true]]));
    for (const x of [a, b]) expect([x.store.isErased(id), x.store.isErased(later)]).toEqual([true, true]);
  });

  for (const days of [3, 13, 20]) {
    test(`deleted only on the other, and on again after ${String(days)} days: nothing of it is sent, and none of it is in a file here once the erase is complete`, async () => {
      const { a, b, id, later } = await known();
      off(b);
      await remove(a, id);
      pass(DAY + HOUR);
      await rounds(a);
      const before = new Set((await entries()).map((e) => e.seq));
      pass(days * DAY - DAY - HOUR);
      await on(b);
      for (let i = 0; i < 2; i += 1) {
        await syncRound(b.store, () => log, {
          between: () => {
            sweepHeldRemovals(b.store);
            if (b.store.removalRecord(id).at(-1)?.stage !== "complete") return;
            expect(b.store.syncRead((t) => t.db.all("SELECT action FROM sync_queue WHERE action LIKE ? OR action LIKE ?", `%${MARK}%`, "%rain butt%"))).toEqual([]);
            for (const w of [MARK, "rain butt"]) expect(holding(b.dir, w)).toEqual([]);
          },
        });
      }
      await rounds(b, a);
      expect(b.store.removalRecord(id).at(-1)?.stage).toBe("complete");
      const sent = JSON.stringify((await entries()).filter((e) => !before.has(e.seq)));
      for (const w of [MARK, "rain butt"]) expect([sent.includes(w), holding(a.dir, w), holding(b.dir, w)]).toEqual([false, [], []]);
      // The other memory goes on, with its feeling.
      for (const x of [a, b]) expect([x.store.row(later)?.body, x.store.feelingsFor(later).length]).toEqual(["The spare key went to the neighbour.", 1]);
    });
  }

  test("an undo answered here, and then another computer's own delete: the person hears that it is deleted after all", async () => {
    const { a, b, id } = await known();
    off(b);
    await remove(b, id);
    pass(HOUR);
    expect(await remove(b, id, true)).toMatchObject({ ok: true, reason: "released" });
    pass(HOUR);
    await remove(a, id);
    await rounds(a);
    await on(b);
    await rounds(b);
    expect(b.store.holdState(id)).not.toBeNull();
    expect(news(b)).toContain(id);
  });
});

describe("an erase cut short, and what is said of one", () => {
  test("another computer's erase, claimed here and killed before it began: the next turns finish it", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = await save(a, WORDS);
    await rounds(a, b);
    await remove(a, id);
    await rounds(a, b);
    pass(DAY + HOUR);
    await rounds(a);
    // The desk hears of it, and dies right after its claim; and then once more.
    await syncRound(b.store, () => log);
    expect(b.store.removalRecord(id).map((r) => r.reason)).toContain("erased on another computer");
    for (let i = 0; i < 2; i += 1) {
      expect(claimHold(b.store, id, clock)).toBe(true);
      // Somebody else may be on it still.
      sweepHeldRemovals(b.store);
      expect(b.store.isErased(id)).toBe(false);
      pass(6 * HOUR);
    }
    await round(b);
    expect([b.store.isErased(id), holding(b.dir, MARK)]).toEqual([true, []]);
  });

  test("of a memory that never was here: complete only once the files are folded over what had waited for it", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = await save(a, WORDS);
    a.did(() => a.store.tagMemory(id, ["watering can lore"], "write"));
    const at = (await log.identity()).log;
    const said = (kind: string): AnyAction[] => a.store.syncRead((t) => t.unsent(100))!.map((q) => JSON.parse(q.action) as AnyAction).filter((x) => x.kind === kind);
    await log.append(at, said("mark.tags"));
    await b.receive();
    expect(holding(b.dir, "watering can lore")).not.toEqual([]);
    await confirm(a, id);
    await log.append(at, said("erase"));
    await b.receive();
    expect(b.store.removalRecord(id).map((r) => r.stage)).toEqual(["dark"]);
    sweepHeldRemovals(b.store);
    expect(b.store.removalRecord(id).map((r) => r.stage)).toEqual(["dark", "chased", "complete"]);
    expect(holding(b.dir, "watering can lore")).toEqual([]);
  });

  test("the list of what is deleted gives no day for one that waits to be online, an undo says its day once, and a belief that rests on it is named", async () => {
    const [a, b] = [await add("laptop"), await add("desk")];
    const id = await save(a, WORDS);
    let belief = "";
    a.did(() => {
      belief = a.store.put({ type: "schema", kind: "fact", title: "Keys", body: "Keys want a dry place.", meta: { role: "element", groundedIn: [id] } } as Parameters<typeof a.store.put>[0]);
    });
    await rounds(a, b);
    expect(String((await remove(a, id))["note"])).toContain(belief);
    await rounds(a, b);
    expect((await syncRound(a.store, () => { throw new SyncStopped("offline"); })).stopped).not.toBeNull();
    pass(3 * DAY);
    const list = sc(await a.server.call("recall", { handle: "deleted" }));
    expect((list["items"] as Record<string, unknown>[])[0]).toMatchObject({ id, waitsToBeOnline: true });
    expect(JSON.stringify(list["items"])).not.toContain("erasedAfter");
    expect(String(list["note"])).toContain(ERASED_ONCE_ONLINE);
    const undo = await remove(a, id, true);
    expect(String(undo["detail"])).toMatch(/before \w{3} \d+ Dec 2026, [^,]*, the memory/);
  });
});

describe("with sync off", () => {
  test("an erase that keeps failing stops neither its own copy's nor the next memory's", async () => {
    const a = await add("laptop");
    const [one, next] = [await save(a, WORDS), await save(a, OTHER)];
    const again = openServer({ dir: a.dir, session: "sess_again", scope: "/work/elsewhere", storeNow: () => a.now, timeZone: "UTC" });
    a.now += 1_000;
    const two = String(sc(await again.call("remember", { text: WORDS }))["id"]);
    again.counterpart.close();
    await worker(a); // The night that joins the two.
    const [id, copy] = [one, two].sort((x, y) => a.store.row(x)!.archived - a.store.row(y)!.archived) as [Ref, Ref];
    await remove(a, id);
    await remove(a, next);
    expect(a.store.holdState(copy)).not.toBeNull();
    a.store["ops"].run(`CREATE TRIGGER stuck BEFORE INSERT ON removal_record WHEN NEW.memory_id = '${id}' AND NEW.stage = 'dark' BEGIN SELECT RAISE(ABORT, 'stuck'); END`);
    pass(DAY + HOUR);
    const out = sweepHeldRemovals(a.store);
    expect(out.failed.map((f) => f.id)).toEqual([id]);
    expect([id, copy, next].map((x) => a.store.isErased(x))).toEqual([false, true, true]);
    a.store["ops"].run("DROP TRIGGER stuck");
    pass(2 * HOUR);
    expect(sweepHeldRemovals(a.store).failed).toEqual([]);
    expect(a.store.isErased(id)).toBe(true);
  });

  for (const before of ["never on", "on before"] as const) {
    test(`${before}: a delete, its undo and its erase leave nothing in sync's tables${before === "on before" ? " but when it was undone, for a delete still to be heard of" : ""}`, async () => {
      const a = before === "on before" ? await add("laptop") : await computer(root, "laptop", log, clock, { keep: true });
      if (before === "on before") a.store.syncStep((t) => t.turnOff());
      else open.push(a);
      const [id, two] = [await save(a, WORDS), await save(a, OTHER)];
      await remove(a, id);
      expect(await remove(a, id, true)).toMatchObject({ ok: true, reason: "released" });
      await remove(a, two);
      pass(DAY + HOUR);
      await worker(a);
      expect(a.store.isErased(two)).toBe(true);
      for (const t of ["sync_queue", "sync_aside", "sync_refs", "sync_clashes"]) expect(a.store.syncRead((x) => x.db.all(`SELECT * FROM ${t}`))).toEqual([]);
      expect(a.store.syncRead((t) => t.db.all<{ key: string }>("SELECT key FROM sync_state WHERE key LIKE 'delete.%'").map((r) => r.key))).toEqual(before === "on before" ? [`delete.undid.${id}`] : []);
    });
  }

});
