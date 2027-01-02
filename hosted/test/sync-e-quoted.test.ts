/**
 * WHAT QUOTES AN ERASED MEMORY UNDER ANOTHER NAME (`src/core/sync/quoted.ts`, builder E): the online memory finds it in
 * the account's log as it erases its own copy, while that copy still has the words. The real log over a real store, two
 * computers, the memory server's own delete, the worker's and the server's own sweep. Invented words only. Hermetic.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

import { run as cli } from "../../src/adapters/cli/index.js";
import { sweepHeldRemovals } from "../../src/adapters/cli/removal.js";
import { syncRound } from "../../src/adapters/sync/round.js";
import type { RoundReport } from "../../src/adapters/sync/round.js";
import { runNight } from "../../src/adapters/claude-code/night-run.js";
import { Counterpart } from "../../src/core/counterpart.js";
import { finishDeletes, settleDeletes } from "../../src/core/sync/deletes.js";
import { Store } from "../../src/core/store/index.js";
import { hashText } from "../../src/core/store/prose.js";
import { findPageRow, readSelfPage } from "../../src/core/self/page.js";
import { pagesApart, pagesToJoin } from "../../src/core/sync/page.js";
import type { LogEntry } from "../../src/core/sync/log.js";
import type { ActionDraft, AnyAction, Ref } from "../../src/core/sync/types.js";
import { computer } from "../../test/sync-d-fixture.js";
import type { Computer } from "../../test/sync-d-fixture.js";
import { settle } from "../src/sync-copy.js";
import { StoreLog } from "../src/sync-log.js";
import { tempRoot } from "./helpers.js";
import { HOUR } from "./sync-b-kit.js";

const DAY = 24 * HOUR;
const WORDS = "Odile keeps the spare greenhouse key under the blue watering can.";
const MARK = "blue watering can";

interface World {
  readonly online: Store;
  readonly log: StoreLog;
  add(name: string): Promise<Computer>;
  pass(ms: number): void;
  /** A turn of the online memory: what came in, its own due erases, and what those had to say. */
  turn(): Promise<void>;
  /** Each computer's round with the account, twice, in the worker's order. */
  rounds(...cs: Computer[]): Promise<void>;
  entries(): Promise<readonly LogEntry[]>;
  inLog(words: string): Promise<boolean>;
}

async function world(run: (w: World) => Promise<void>): Promise<void> {
  const { root, remove } = tempRoot("sync-e-quoted");
  const prior = process.env["COUNTERPARTS_DATA_DIR"];
  process.env["COUNTERPARTS_DATA_DIR"] = join(root, "never");
  let now = Date.UTC(2026, 11, 1, 12);
  const open: Computer[] = [];
  const online = Store.open({ dir: join(root, "online"), snapshotsDir: join(root, "snaps"), now: () => now, timeZone: "UTC" });
  const log = new StoreLog(online);
  const entries = async (): Promise<readonly LogEntry[]> => {
    const out: LogEntry[] = [];
    for (let after = 0; ; ) {
      const p = await log.read((await log.identity()).log, after);
      assert.ok(p.ok);
      out.push(...p.entries);
      if (!p.more) return out;
      after = p.through;
    }
  };
  const turn = async (): Promise<void> => {
    await settle(online);
    sweepHeldRemovals(online, { now });
    await settle(online);
  };
  const round = async (c: Computer): Promise<void> => {
    await c.receive();
    sweepHeldRemovals(c.store, { now: c.now });
    for (let k = 0; k < 2; k += 1) {
      c.store.syncStep((t) => t.db.run("UPDATE sync_queue SET tried_at = ?, tries = tries + 1 WHERE state = 'queued'", c.now));
      await c.send();
      await turn();
      settleDeletes(c.store);
    }
    await finishDeletes(c.store, log);
    await c.receive();
  };
  try {
    await run({
      online,
      log,
      add: async (name) => {
        assert.ok(log.register({ computer: `cmp_${name}`, name, level: 1 }) !== null);
        const c = await computer(root, name, log, now);
        open.push(c);
        return c;
      },
      pass: (ms) => {
        now += ms;
        for (const c of open) c.now = now;
      },
      turn,
      rounds: async (...cs) => {
        for (const c of [...cs, ...cs]) await round(c);
      },
      entries,
      inLog: async (words) => JSON.stringify(await entries()).toLowerCase().includes(words),
    });
  } finally {
    for (const c of open) c.server.counterpart.close();
    online.close();
    if (prior === undefined) delete process.env["COUNTERPARTS_DATA_DIR"];
    else process.env["COUNTERPARTS_DATA_DIR"] = prior;
    remove();
  }
}

const sc = (r: { structuredContent?: Record<string, unknown> }): Record<string, unknown> => r.structuredContent ?? {};
const save = async (c: Computer, text: string): Promise<Ref> => String((await c.remember({ text }))["id"]);
async function removeIt(c: Computer, id: Ref): Promise<void> {
  await c.server.call("recall", { ids: [id] });
  const r = sc(await c.server.call("remember", { remove: { id } }))["remove"] as Record<string, unknown>;
  assert.equal(r["ok"], true, JSON.stringify(r));
}
/** In place: the old words are a version of it. */
const reword = (c: Computer, id: Ref, body: string): void => c.did(() => void c.store.revise(id, { body, reason: "said better" }));
async function page(c: Computer, body: string): Promise<void> {
  await c.server.call("self_page", {});
  const r = sc(await c.server.call("self_page", { body, reason: "kept up" }));
  assert.equal(r["stored"], true, JSON.stringify(r));
}
/** The store's files that hold these words, as plain bytes. */
const holding = (dir: string, words: string): string[] =>
  (readdirSync(dir, { recursive: true }) as string[]).filter((f) => statSync(join(dir, f)).isFile() && readFileSync(join(dir, f)).toString("latin1").toLowerCase().includes(words));

describe("as the online memory erases its copy, the log beside it is searched", () => {
  test("an older wording of another memory goes, and what that one says now is there for the next computer", () =>
    world(async (w) => {
      const [a, b] = [await w.add("laptop"), await w.add("desk")];
      const id = await save(a, WORDS);
      const other = await save(a, `A note on the garden. ${WORDS}`);
      await w.rounds(a, b);
      reword(a, other, "A note on the garden: the gate sticks in winter.");
      await w.rounds(a, b);
      assert.equal(await w.inLog(MARK), true);
      await removeIt(a, id);
      await w.rounds(a, b);
      w.pass(DAY + HOUR);
      await w.rounds(a, b);
      assert.equal(w.online.isErased(id), true);
      assert.equal(await w.inLog(MARK), false);
      const c = await w.add("third");
      await w.rounds(c);
      assert.equal(c.store.row(other)?.body, a.store.row(other)?.body);
      assert.deepEqual(holding(c.dir, MARK), []);
    }));

  test("with every computer away when the 24 hours end, the online memory does it alone; what a laptop still had to send is emptied before it sends", () =>
    world(async (w) => {
      const [a, b] = [await w.add("laptop"), await w.add("desk")];
      const id = await save(a, WORDS);
      const other = await save(a, `A note on the garden. ${WORDS}`);
      await w.rounds(a, b);
      // Away, with an older wording in its queue.
      const late = await save(b, `The porch list. ${WORDS}`);
      reword(b, late, "The porch list: a lamp and two hooks.");
      reword(a, other, "A note on the garden: the gate sticks in winter.");
      await removeIt(a, id);
      await a.send();
      await w.turn();
      assert.equal(await w.inLog(MARK), true);
      w.pass(DAY + HOUR);
      await w.turn();
      assert.equal(w.online.isErased(id), true);
      assert.equal(await w.inLog(MARK), false);
      // Of that memory; `other`'s own earlier version is its history, and stays in it.
      await w.rounds(b, a);
      assert.equal(await w.inLog(MARK), false);
      assert.equal(await w.inLog("a lamp and two hooks"), true);
      assert.equal(a.store.row(late)?.body, "The porch list: a lamp and two hooks.");
    }));

  test("the console's erase, for good: searched at the online memory's next sweep", () =>
    world(async (w) => {
      const a = await w.add("laptop");
      const id = await save(a, WORDS);
      const other = await save(a, `A note on the garden. ${WORDS}`);
      await w.rounds(a);
      reword(a, other, "A note on the garden: the gate sticks in winter.");
      await w.rounds(a);
      assert.equal(await cli(["remove", id, "--confirm", "--dir", a.dir], { io: { out: () => undefined, err: () => undefined, prompt: async () => id }, now: () => a.now }), 0);
      await w.rounds(a);
      assert.equal(await w.inLog(MARK), false);
    }));

  test("a memory that says it of its own keeps its entry", () =>
    world(async (w) => {
      const a = await w.add("laptop");
      const id = await save(a, WORDS);
      const other = await save(a, `Odile told Ines this at dinner. ${WORDS}`);
      await w.rounds(a);
      await removeIt(a, id);
      await w.rounds(a);
      w.pass(DAY + HOUR);
      await w.rounds(a);
      const c = await w.add("third");
      await w.rounds(c);
      assert.ok(c.store.row(other)?.body.includes(MARK));
      assert.equal(c.store.row(id)?.body ?? "", "");
    }));

  test("nobody writes my page: the next night cuts the sentence from it, and its entry goes too", () =>
    world(async (w) => {
      const [a, b] = [await w.add("laptop"), await w.add("desk")];
      const id = await save(a, WORDS);
      await page(a, `I look after the garden notes. ${WORDS}`);
      await w.rounds(a, b);
      await removeIt(a, id);
      await w.rounds(a, b);
      w.pass(DAY + HOUR);
      await w.turn();
      await w.rounds(a, b);
      assert.ok(await w.inLog(MARK));
      // The nightly run of one of them, with children that do nothing.
      const seat = { name: "test", answer: async () => ({ refused: null, started: true, code: 0, timedOut: false, error: null, ms: 1 }) };
      const opened = (): Counterpart => Counterpart.open({ dir: b.dir, now: () => b.now, budgetBytes: 9_000, timeZone: "UTC" });
      const round = async (c: Counterpart): Promise<RoundReport["stopped"]> => (await syncRound(c.store, () => w.log)).stopped;
      const ran = await runNight({ open: opened, config: { dataDir: b.dir, injectionBudgetBytes: 9_000 }, run: "nrn_page", session: "s-night", scope: "/work/desk", kind: { kind: "night" }, seat, now: () => b.now, round, wait: async () => undefined });
      assert.ok(ran.children?.some((c) => c.child === "dream" && c.skipped === undefined));
      await w.rounds(b, a);
      for (const c of [a, b]) assert.equal(c.server.counterpart.self.page()?.body, "I look after the garden notes.");
      assert.ok(!(await w.inLog(MARK)));
    }));

  test("my page that says it stays until it is written without it, and then no version of it is there", () =>
    world(async (w) => {
      const [a, b] = [await w.add("laptop"), await w.add("desk")];
      const id = await save(a, WORDS);
      await page(a, `I look after the garden notes. ${WORDS}`);
      await page(a, `I look after the garden notes, gladly. ${WORDS}`);
      await w.rounds(a, b);
      await removeIt(a, id);
      await w.rounds(a, b);
      w.pass(DAY + HOUR);
      await w.rounds(a, b);
      assert.equal((await w.entries()).filter((e) => JSON.stringify(e).includes(MARK)).length, 1);
      await page(a, "I look after the garden notes, gladly.");
      await w.rounds(a, b);
      assert.equal(await w.inLog(MARK), false);
      assert.equal(await w.inLog("gladly"), true);
      // Kept meanwhile: the number of that entry, and nothing else. Now not even that.
      for (const s of [a.store, b.store, w.online]) assert.deepEqual(s.syncRead((t) => t.db.all("SELECT key FROM sync_state WHERE key LIKE 'delete.blank.%'")), []);
    }));
});

describe("the prints of words that went", () => {
  const prints = (s: Store): string => JSON.stringify(s.syncRead((t) => [t.db.all("SELECT action FROM sync_queue"), t.db.all("SELECT action FROM sync_aside"), t.db.all("SELECT key, value FROM sync_state")]));

  test("of another memory's old wording, and of a page that said it: gone from every later entry", () =>
    world(async (w) => {
      const [a, b] = [await w.add("laptop"), await w.add("desk")];
      const id = await save(a, WORDS);
      const other = await save(a, `A note on the garden. ${WORDS}`);
      await page(a, `I look after the garden notes. ${WORDS}`);
      await w.rounds(a, b);
      const old = [a.store.row(other)?.content_hash ?? "none", hashText(a.server.counterpart.self.page()?.body ?? "")];
      reword(a, other, "A note on the garden: the gate sticks in winter.");
      await page(a, "I look after the garden notes, gladly.");
      await w.rounds(a, b);
      for (const h of old) assert.equal(await w.inLog(h), true);
      await removeIt(b, id);
      await w.rounds(b, a);
      w.pass(DAY + HOUR);
      await w.turn();
      await w.rounds(a, b);
      for (const h of old) {
        assert.equal(await w.inLog(h), false);
        for (const s of [a.store, b.store, w.online]) assert.equal(prints(s).includes(h), false);
      }
      // Who comes later has them as they stand.
      const c = await w.add("attic");
      await w.rounds(c);
      assert.equal(c.store.row(other)?.body, a.store.row(other)?.body);
      assert.equal(c.server.counterpart.self.page()?.body, "I look after the garden notes, gladly.");
      assert.deepEqual(pagesApart(c.store), []);
    }));

  test("two pages to bring together, and the other one said it: the night gets the rest of it", () =>
    world(async (w) => {
      const [a, b] = [await w.add("laptop"), await w.add("desk")];
      const id = await save(a, WORDS);
      await w.rounds(a, b);
      await page(a, `The gate sticks in winter, and I mind it. ${WORDS}`);
      const h = hashText(a.server.counterpart.self.page()?.body ?? "");
      w.pass(HOUR);
      await page(b, "I look after the garden notes, gladly.");
      await w.rounds(a, b);
      for (const c of [a, b]) assert.equal(pagesApart(c.store).length, 1);
      await removeIt(b, id);
      await w.rounds(b, a);
      w.pass(DAY + HOUR);
      await w.turn();
      await w.rounds(a, b);
      assert.equal(await w.inLog(MARK), false);
      for (const c of [a, b]) {
        assert.equal(prints(c.store).includes(h), false);
        const told = pagesToJoin(c.store, "writer", true).join("\n").toLowerCase();
        assert.match(told, /the gate sticks in winter/);
        assert.equal(told.includes(MARK), false);
      }
    }));
});

describe("what the second review found", () => {
  const aside = (s: Store): string => JSON.stringify(s.syncRead((t) => t.db.all("SELECT action FROM sync_aside"))).toLowerCase();
  const queueUp = (c: Computer, drafts: readonly ActionDraft[]): void => c.did(() => undefined, () => drafts);

  test("what the online memory set aside goes too, whatever it is about: a kind it doesn't know, a change to a memory it hasn't got", () =>
    world(async (w) => {
      const [a, b] = [await w.add("laptop"), await w.add("desk")];
      const id = await save(a, WORDS);
      await w.rounds(a, b);
      const shelf = { id: "act_shelf", computer: "cmp_laptop", at: a.now, format: 1, kind: "shelf.write", needs: [], words: [], payload: { id: "mem_0123456789ac", text: `For the shelf: ${WORDS}` } } as unknown as AnyAction;
      assert.ok((await w.log.append((await w.log.identity()).log, [shelf])).ok);
      queueUp(a, [
        { kind: "revise", payload: { id: "mem_0123456789ab", saw: "", body: `The shed. ${WORDS}`, model: null, reason: "said better" } },
        { kind: "revise", payload: { id: "mem_0123456789ad", saw: "", body: "The gate sticks in winter.", model: null, reason: "said better" } },
      ]);
      await w.rounds(a, b);
      for (const s of [w.online, b.store]) assert.equal(aside(s).split(MARK).length - 1, 2);
      await removeIt(a, id);
      await w.rounds(a, b);
      w.pass(DAY + HOUR);
      await w.turn();
      await w.rounds(a, b);
      for (const s of [w.online, b.store]) {
        assert.equal(aside(s).includes(MARK), false);
        assert.ok(aside(s).includes("the gate sticks in winter"));
      }
    }));

  test("six everyday words in common take nothing from what was never about it: not a change set aside, an earlier wording, a reason, a sentence of my page or a feeling", () =>
    world(async (w) => {
      const [a, b] = [await w.add("laptop"), await w.add("desk")];
      const PHRASE = "at the end of the day it was";
      const felt = [{ whose: "owner", core: "calm", emotion: "relieved", strength: 0.5, carriedBy: `${PHRASE} done` }] as const;
      const id = await save(a, `${WORDS} I think ${PHRASE} her idea.`);
      const other = await save(a, `The gate sticks, and ${PHRASE} only the bolt.`);
      const third = await save(a, "The cellar steps want a rail.");
      a.did(() => a.store.addFeelings(id, [...felt]));
      a.did(() => a.store.addFeelings(other, [...felt]));
      await page(a, `I look after the garden notes. I was glad that ${PHRASE} only rain.`);
      await w.rounds(a, b);
      a.did(() => a.store.revise(other, { body: "The gate swings freely.", reason: `said better, because ${PHRASE} oil it wanted` }));
      a.did(() => a.store.archive(third, `we built one, and ${PHRASE} solid`));
      queueUp(a, [{ kind: "revise", payload: { id: "mem_0123456789ab", saw: "", body: `The shed roof held: ${PHRASE} dry.`, model: null, reason: "said better" } }]);
      await w.rounds(a, b);
      const said = async (): Promise<unknown> => [(await w.entries()).filter((e) => JSON.stringify(e.action).includes(PHRASE) && !JSON.stringify(e.action).includes(id)).length, aside(w.online).split(PHRASE).length, aside(b.store).split(PHRASE).length];
      const before = await said();
      await removeIt(a, id);
      await w.rounds(a, b);
      w.pass(DAY + HOUR);
      await w.turn();
      await w.rounds(a, b);
      await w.rounds(a, b);
      assert.equal(a.store.isErased(id) && b.store.isErased(id) && w.online.isErased(id), true);
      assert.equal(await w.inLog(MARK), false);
      assert.deepEqual(await said(), before);
      const c = await w.add("third");
      await w.rounds(c, a);
      for (const s of [a.store, b.store, w.online, c.store]) {
        assert.ok(readSelfPage(s)?.body.includes(PHRASE));
        assert.ok(s.versions(other).some((v) => v.body.includes(PHRASE)));
        assert.deepEqual(s.feelingsFor(other).map((f) => f.carried_by), [`${PHRASE} done`]);
      }
    }));

  test("a memory in the plainest words: a page and a note that say one of its sentences whole are searched as any other", () =>
    world(async (w) => {
      const [a, b] = [await w.add("laptop"), await w.add("desk")];
      const PLAIN = "I do not want to be with him any more";
      const id = await save(a, `${PLAIN}. He said it was all over, and that was that.`);
      const other = await save(a, `Said to Ines last night: ${PLAIN}.`);
      await w.rounds(a, b);
      reword(a, other, "Ines stayed for supper last night.");
      await w.rounds(a, b);
      assert.equal(await w.inLog(PLAIN.toLowerCase()), true);
      await removeIt(a, id);
      await w.rounds(a, b);
      w.pass(DAY + HOUR);
      await w.turn();
      await w.rounds(a, b);
      assert.equal(await w.inLog(PLAIN.toLowerCase()), false);
    }));

  test("a quote in Japanese, in Chinese and in Thai is found, and a text that only shares a common turn of phrase is left", () =>
    world(async (w) => {
      const [a, b] = [await w.add("laptop"), await w.add("desk")];
      for (const [said, quoting, now, near, mark] of [
        ["温室の予備の鍵は、青いじょうろの下に置いてあります。", "庭の覚え書き。温室の予備の鍵は青いじょうろの下に置いてあると聞いた。", "庭の覚え書き。門は冬に固くなる。", "物置の脚立は、裏口の横に置いてあります。", "青いじょうろの下"],
        ["温室的备用钥匙一直放在蓝色浇水壶的下面。", "花园笔记：温室的备用钥匙一直放在蓝色浇水壶的下面，别忘了。", "花园笔记：大门冬天很难打开。", "梯子一直放在后门旁边的角落里。", "蓝色浇水壶"],
        ["กุญแจสำรองของเรือนกระจกเก็บไว้ใต้บัวรดน้ำสีฟ้า", "บันทึกเรื่องสวน กุญแจสำรองของเรือนกระจกเก็บไว้ใต้บัวรดน้ำสีฟ้าเสมอ", "บันทึกเรื่องสวน ประตูฝืดในหน้าหนาว", "บันไดเก็บไว้ข้างประตูหลังบ้านเสมอ", "บัวรดน้ำสีฟ้า"],
      ] as const) {
        // `remember` counts words by the spaces between them, and refuses a sentence of these: a card or an import has one.
        const put = (body: string): Ref => a.did(() => a.store.put({ type: "memory", kind: "fact", body }));
        const [id, other, left] = [put(said), put(quoting), put(near)];
        await w.rounds(a, b);
        reword(a, other, now);
        await w.rounds(a, b);
        assert.equal(await w.inLog(mark), true);
        const before = (await w.entries()).find((e) => JSON.stringify(e.action).includes(left));
        await removeIt(a, id);
        await w.rounds(a, b);
        w.pass(DAY + HOUR);
        await w.turn();
        await w.rounds(a, b);
        assert.equal(await w.inLog(mark), false, mark);
        // Still whole, under the entry it always had.
        assert.ok((await w.entries()).some((e) => e.seq === before?.seq && JSON.stringify(e.action).includes(near)), near);
        assert.equal(b.store.row(other)?.body, now);
      }
    }));

  test("which earlier wordings said it is noted by number, whether or not they had an entry, so that nobody sends them from the rows later", () =>
    world(async (w) => {
      const [a, b] = [await w.add("laptop"), await w.add("desk")];
      const id = await save(a, WORDS);
      const other = await save(a, "A note on the garden: the gate sticks in winter.");
      await page(a, `I look after the garden notes. ${WORDS}`);
      await page(a, "I look after the garden notes, gladly.");
      await w.rounds(a, b);
      // Before sync had a say: a wording no entry ever had.
      a.store.syncStep(() => void a.store.revise(other, { body: `A note on the garden. ${WORDS}`, reason: "said better" }), { applying: true });
      a.store.syncStep(() => void a.store.revise(other, { body: "A note on the garden: oil the bolt.", reason: "said better" }), { applying: true });
      await removeIt(a, id);
      await w.rounds(a, b);
      w.pass(DAY + HOUR);
      await w.turn();
      await w.rounds(a, b);
      const of = (s: Store, x: Ref): string[] => s.versions(x).filter((v) => v.body.includes(MARK)).map((v) => String(v.seq));
      const noted = (s: Store, x: Ref): string | null | undefined => s.syncRead((t) => t.get(`row.cut.${x}`));
      assert.deepEqual(of(a.store, other).length, 1);
      assert.equal(noted(a.store, other), of(a.store, other).join(" "));
      for (const s of [a.store, b.store, w.online]) {
        const mine = findPageRow(s) ?? "";
        assert.equal(of(s, mine).length, 1);
        assert.equal(noted(s, mine), of(s, mine).join(" "));
      }
    }));

  for (const behind of [25, 24 * 30])
    test(`a computer whose clock is ${String(behind)} hours behind deletes: nobody erases before the 24 hours are over, and an undo in time brings it back`, () =>
      world(async (w) => {
        const [a, b] = [await w.add("laptop"), await w.add("desk")];
        const [id, other] = [await save(a, WORDS), await save(a, "Odile repaints the garden gate every third spring.")];
        await w.rounds(a, b);
        a.now -= behind * HOUR;
        await removeIt(a, id);
        await removeIt(a, other);
        await w.rounds(a, b);
        await w.turn();
        const erased = (x: Ref): boolean[] => [w.online, a.store, b.store].map((s) => s.isErased(x));
        assert.deepEqual(erased(id), [false, false, false]);
        for (const s of [w.online, b.store]) assert.ok(s.isHeld(id));
        w.pass(23 * HOUR);
        a.now -= behind * HOUR;
        await w.turn();
        await w.rounds(b);
        assert.deepEqual(erased(id), [false, false, false]);
        await a.server.call("recall", { handle: "deleted" });
        await a.server.call("remember", { remove: { id, undo: true } });
        await w.rounds(a, b);
        for (const s of [w.online, a.store, b.store]) assert.equal(s.row(id)?.body, WORDS);
        // The other, which nobody undid, goes on the account's own clock though its computer is never heard of again.
        w.pass(2 * HOUR);
        await w.turn();
        await w.rounds(b);
        assert.ok(w.online.isErased(other) && b.store.isErased(other));
      }));
});

describe("a night that was shown the memory, and says its words", () => {
  const real = async (w: World, ...cs: Computer[]): Promise<void> => {
    for (const c of [...cs, ...cs]) {
      const r = await syncRound(c.store, () => w.log, { between: () => void sweepHeldRemovals(c.store, { now: c.now }) });
      assert.equal(r.stopped, null);
      await w.turn();
    }
  };
  const call = async (c: Computer, tool: string, args: Record<string, unknown>): Promise<Record<string, unknown>> => sc(await c.server.call(tool, args));
  /** A dream that says it in a gist and its journal, and a reflection that says it. `until`: what happens before the dream is written down. */
  async function dreamed(w: World, a: Computer, ids: readonly Ref[], until: () => Promise<void> = async () => undefined): Promise<{ dream: string; reflection: string }> {
    await call(a, "dream", { phase: "begin" });
    await real(w, a);
    const dream = String((await call(a, "dream", { phase: "begin" }))["dream"]);
    assert.match(dream, /^drm_/);
    await call(a, "dream", { phase: "propose", dream, changes: [{ action: "gist", text: `Odile looks after things: ${WORDS}`, sources: ids }] });
    await until();
    await call(a, "dream", { phase: "journal", dream, title: "The blue watering can", text: `I dreamed about Odile. ${WORDS}` });
    const reflection = String((await call(a, "reflect", { phase: "begin", dream }))["reflection"]);
    await call(a, "reflect", { phase: "finish", reflection, entry: `What stays with me: ${WORDS} She trusts me with it.`, cites: [...ids], share: { text: `I dreamed about Odile. ${WORDS}`, cites: [...ids] } });
    return { dream, reflection };
  }
  /** What says it too is deleted with it, as a person would who is told of it. */
  const saying = (c: Computer): Ref[] => [...c.store.list({ type: "memory" }), ...c.store.list({ type: "episode" })].filter((id) => !c.store.isErased(id) && !c.store.isHeld(id) && JSON.stringify(c.store.readProse(id)).toLowerCase().includes(MARK));
  const GATE = "Odile repaints the garden gate every third spring, and sands it first.";

  test("deleted after the night went everywhere: no computer's journal, reflection or file says it, nor the log", () =>
    world(async (w) => {
      const [a, b] = [await w.add("laptop"), await w.add("desk")];
      for (const c of [a, b]) for (const d of ["2026-11-29", "2026-11-30", "2026-12-01"]) c.store.advanceClock(d);
      const ids = [await save(a, WORDS), await save(a, GATE)];
      await real(w, a, b);
      const night = await dreamed(w, a, ids);
      await real(w, a, b);
      assert.match(b.store.dream(night.dream)?.journal ?? "", /blue watering can/);
      assert.match(b.store.reflection(night.reflection)?.share ?? "", /blue watering can/);
      await removeIt(b, ids[0]!);
      for (const id of saying(b)) await removeIt(b, id);
      await real(w, b, a);
      w.pass(DAY + HOUR);
      await w.turn();
      await real(w, a, b);
      for (const s of [a.store, b.store, w.online]) {
        assert.equal(JSON.stringify([s.dream(night.dream), s.reflection(night.reflection)]).toLowerCase().includes(MARK), false);
        assert.deepEqual(holding(s.dir, MARK), []);
      }
      assert.equal(await w.inLog(MARK), false);
    }));

  test("erased in the middle of the night: what waited to go out doesn't say it", () =>
    world(async (w) => {
      const [a, b] = [await w.add("laptop"), await w.add("desk")];
      for (const c of [a, b]) for (const d of ["2026-11-29", "2026-11-30", "2026-12-01"]) c.store.advanceClock(d);
      const ids = [await save(a, WORDS), await save(a, GATE)];
      await real(w, a, b);
      const waits = (): string => JSON.stringify(a.store.syncRead((t) => t.db.all("SELECT kind, action FROM sync_queue WHERE state = 'night'")) ?? []).toLowerCase();
      await dreamed(w, a, ids, async () => {
        assert.ok(waits().includes(MARK));
        // "Remove it now", and what says it too.
        for (const id of [ids[0]!, ...saying(a).filter((x) => x !== ids[0])]) assert.equal(await cli(["remove", id, "--confirm", "--dir", a.dir], { io: { out: () => undefined, err: () => undefined, prompt: async () => id }, now: () => a.now }), 0);
        assert.ok(a.store.isErased(ids[0]!));
        assert.equal(waits().includes(MARK), false);
        const dream = a.store.dreams({ limit: 1 })[0]!.id;
        assert.equal((await call(a, "dream", { phase: "propose", dream, changes: [{ action: "gist", text: `Odile looks after things: ${WORDS}`, sources: ids }] }))["reason"], "erased-since");
      });
      assert.match(b.store.dreams({ limit: 1 })[0]?.journal ?? "not here yet", /not here yet/);
      // And the dreamer, who had read it, wrote it down after that.
      await real(w, a, b);
      for (const s of [a.store, b.store, w.online]) assert.deepEqual([s.dir.split("/").at(-1), holding(s.dir, MARK)], [s.dir.split("/").at(-1), []]);
      assert.equal(await w.inLog(MARK), false);
      assert.match(b.store.dreams({ limit: 1 })[0]?.journal ?? "", /^\[This dream's journal was redacted/);
    }));
});
