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
import { syncRound, turnOn } from "../../src/adapters/sync/round.js";
import { placeHold } from "../../src/core/removal-hold.js";
import { finishDeletes, settleDeletes } from "../../src/core/sync/deletes.js";
import { openServer } from "../../src/adapters/mcp/index.js";
import { BRIEFING_KEY } from "../../src/core/self/index.js";
import { Store } from "../../src/core/store/index.js";
import { hashText } from "../../src/core/store/prose.js";
import { findPageRow, readStoredPage } from "../../src/core/self/page.js";
import { pagesApart, pagesToJoin } from "../../src/core/sync/page.js";
import type { AccountLog, LogEntry } from "../../src/core/sync/log.js";
import type { ActionDraft, AnyAction, Ref } from "../../src/core/sync/types.js";
import { computer } from "../../test/sync-d-fixture.js";
import type { Computer } from "../../test/sync-d-fixture.js";
import { drain, sendAgain, settle } from "../src/sync-copy.js";
import { asWritten } from "../../src/core/sync/as-written.js";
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
    // As the door notes it: this one has read some, and not yet all, so the log goes on holding its words. One that never
    // read is waited for a day only, and these tests are about what a search takes out, not about age.
    log.seen(`cmp_${c.name}`, 1);
    sweepHeldRemovals(c.store, { now: c.now });
    // As the round does before it sends (`adapters/sync/round.ts`): my page, cut by an erase, is told anew there.
    c.store.settleHeldFolders();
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
async function page(c: Computer, body: string, reason = "kept up"): Promise<void> {
  await c.server.call("self_page", {});
  const r = sc(await c.server.call("self_page", { body, reason }));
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

  test("what was felt about it, and newer words for it, from a computer that hadn't heard of the delete: what has them from it loses them, online too (K-5)", () =>
    world(async (w) => {
      const [a, b] = [await w.add("laptop"), await w.add("desk")];
      const id = await save(a, WORDS);
      await w.rounds(a, b);
      reword(b, id, "Odile moved the spare greenhouse key into the hollow oak stump.");
      const list = await save(b, "The walk on Sunday. Odile moved the spare greenhouse key into the hollow oak stump.");
      reword(b, list, "The walk on Sunday: boots and a flask.");
      b.did(() => void b.store.addFeelings(id, [{ whose: "self", core: "happy", emotion: "proud", strength: 0.7, carriedBy: "what the quince brought back" }]));
      const next = String((await b.remember({ text: "The neighbour has the spare greenhouse key now.", updates: id, how: "changed" }))["id"]);
      await removeIt(a, id);
      await w.rounds(a, b);
      assert.equal((await w.inLog("quince")) && (await w.inLog("hollow oak")), true);
      w.pass(DAY + HOUR);
      await w.turn();
      await w.rounds(a, b);
      await w.turn();
      assert.deepEqual([await w.inLog("quince"), await w.inLog("hollow oak")], [false, false]);
      for (const c of [w.online, a.store, b.store]) {
        assert.equal(c.isErased(id), true);
        assert.deepEqual(c.feelingsFor(next).map((f) => [f.emotion, f.carried_by]), [["proud", ""]]);
        assert.deepEqual(holding(c.dir, "quince"), []);
      }
    }));

  test("the online memory's saved wake, with its first wording or its last, goes when the delete arrives (K-4)", () =>
    world(async (w) => {
      const [a, b] = [await w.add("laptop"), await w.add("desk")];
      const open = async (text: string): Promise<Ref> => String((await a.remember({ text, settles: "when a second key is cut" }))["id"]);
      const wake = (): string => {
        const server = openServer({ dir: w.online.dir, session: "sess_online", scope: "claude-ai:home", storeNow: () => a.now, timeZone: "UTC" });
        server.counterpart.rebrief({ budgetBytes: 9000, at: "2026-12-01" });
        server.counterpart.close();
        return w.online.getMeta(BRIEFING_KEY) ?? "";
      };
      const [first, last] = [await open(WORDS), await open("Tomas lends the saffron kettle to nobody at all.")];
      await w.rounds(a, b);
      reword(a, last, "Tomas lends the indigo kettle to nobody at all.");
      await w.rounds(a, b);
      const saved = wake();
      assert.ok(saved.includes(MARK) && saved.includes("indigo kettle"), saved);
      reword(a, first, "Odile keeps the spare greenhouse key on a nail in the porch.");
      await w.rounds(a, b);
      assert.ok((w.online.getMeta(BRIEFING_KEY) ?? "").includes(MARK));
      await removeIt(a, first);
      await removeIt(b, last);
      await w.rounds(a, b);
      assert.doesNotMatch(w.online.getMeta(BRIEFING_KEY) ?? "", /watering can|kettle/);
      w.pass(DAY + HOUR);
      await w.turn();
      await w.rounds(a, b);
      for (const words of [MARK, "indigo kettle", "saffron kettle", "nail in the porch"]) for (const dir of [w.online.dir, a.dir, b.dir]) assert.deepEqual([words, holding(dir, words)], [words, []]);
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

  test("my page says it: the erase cuts the sentence from it everywhere, where the memory never was too, and its entry goes", () =>
    world(async (w) => {
      const [a, b] = [await w.add("laptop"), await w.add("desk")];
      const id = await save(a, WORDS);
      await page(a, `I look after the garden notes. ${WORDS}`);
      a.store.syncStep((t) => (t.keepHere(id, "test", a.now), t.takeBack(id, a.now)));
      await w.rounds(a, b);
      assert.equal(b.store.row(id), undefined);
      await removeIt(a, id);
      await w.rounds(a, b);
      assert.ok(await w.inLog(MARK));
      w.pass(DAY + HOUR);
      await w.turn();
      await w.rounds(a, b);
      const pages = (): (string | undefined)[] => [a.store, b.store, w.online].map((s) => readStoredPage(s)?.body);
      assert.deepEqual(pages(), ["I look after the garden notes.", "I look after the garden notes.", "I look after the garden notes."]);
      await w.rounds(b, a);
      assert.ok(!(await w.inLog(MARK)));
      const c = await w.add("third");
      await w.rounds(c);
      assert.equal(readStoredPage(c.store)?.body, "I look after the garden notes.");
      for (const s of [a.store, b.store, c.store, w.online]) assert.deepEqual(pagesApart(s), []);
    }));

  test("my page and the memory it says are only online: its computers get the page as the erase left it", () =>
    world(async (w) => {
      const a = await w.add("laptop");
      await page(a, "I look after the garden notes.");
      await w.rounds(a);
      const id = w.online.door(() => w.online.put({ type: "memory", kind: "fact", body: WORDS }));
      w.online.syncStep((t) => t.keepHere(id, "test", 0));
      w.online.door(() => w.online.revise(findPageRow(w.online) ?? "", { body: `I look after the garden notes. ${WORDS}`, reason: "kept up" }));
      await w.rounds(a);
      assert.ok(readStoredPage(a.store)?.body.includes(MARK));
      placeHold(w.online, id, { at: a.now, actor: "owner", why: "asked" });
      w.pass(DAY + HOUR);
      await w.turn();
      await w.rounds(a);
      assert.ok(w.online.isErased(id));
      for (const s of [a.store, w.online]) assert.equal(readStoredPage(s)?.body, "I look after the garden notes.");
      assert.ok(!(await w.inLog(MARK)));
    }));

  test("why my page was written says it: the page and its versions stay and the reason goes, in the log too and on one that joined meanwhile", () =>
    world(async (w) => {
      const [a, b] = [await w.add("laptop"), await w.add("desk")];
      const id = await save(a, WORDS);
      const why = `Odile told me: ${WORDS}`;
      await page(a, "I look after the garden notes.", why);
      await page(a, "I look after the garden notes, gladly.", why);
      await page(a, "I look after the garden notes, and the gate.", why);
      await w.rounds(a, b);
      await removeIt(a, id);
      await w.rounds(a, b);
      const c = await w.add("attic");
      await w.rounds(c);
      w.pass(DAY + HOUR);
      await w.turn();
      await w.rounds(a, b, c);
      assert.ok(!(await w.inLog(MARK)));
      for (const x of [a, b, c]) {
        assert.equal(x.server.counterpart.self.page()?.body, "I look after the garden notes, and the gate.");
        assert.deepEqual([x.name, holding(x.dir, MARK)], [x.name, []]);
      }
    }));

  test("my page and its earlier versions say it: none of them does after the erase, here or in the log", () =>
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
      assert.equal(await w.inLog(MARK), false);
      for (const s of [a.store, b.store, w.online]) {
        assert.equal(readStoredPage(s)?.body, "I look after the garden notes, gladly.");
        assert.equal(JSON.stringify(s.versions(findPageRow(s) ?? "")).includes(MARK), false);
      }
      assert.equal(await w.inLog("gladly"), true);
      // Kept until the page had gone again: the number of that entry. Now not even that.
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
        // My page's are cut where they stand, so that there is nothing to keep back.
        assert.equal(s.versions(mine).length, 1);
        assert.deepEqual(of(s, mine), []);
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

  for (const sent of [true, false]) {
    test(`a reflection that cites it and tells it in other words, ${sent ? "already sent" : "still to be sent"}: nothing of that is left anywhere`, () =>
      world(async (w) => {
        const OTHER = "sixpence doorway";
        const [a, b] = [await w.add("laptop"), await w.add("desk")];
        for (const c of [a, b]) for (const d of ["2026-11-29", "2026-11-30", "2026-12-01"]) c.store.advanceClock(d);
        const ids = [await save(a, WORDS), await save(a, GATE)];
        await real(w, a, b);
        const reflection = String((await call(a, "reflect", { phase: "begin" }))["reflection"]);
        const done = await call(a, "reflect", { phase: "finish", reflection, title: `The ${OTHER}`, entry: `Hers is a ${OTHER}, and I like it.`, cites: [ids[0]!] });
        assert.equal(a.store.reflection(reflection)?.entry?.includes(OTHER), true, JSON.stringify(done));
        const holds = (): string[] => [a.store, b.store, w.online].filter((s) => holding(s.dir, OTHER).length > 0).map((s) => s.dir.split("/").at(-1)!);
        if (sent) {
          await real(w, a, b);
          assert.deepEqual(holds(), ["laptop", "desk", "online"]);
        } else assert.deepEqual(holds(), ["laptop"]);
        assert.equal(await cli(["remove", ids[0]!, "--confirm", "--dir", a.dir], { io: { out: () => undefined, err: () => undefined, prompt: async () => ids[0]! }, now: () => a.now }), 0);
        const waits = JSON.stringify(a.store.syncRead((t) => t.db.all("SELECT kind, action FROM sync_queue")) ?? []).toLowerCase();
        assert.equal(waits.includes(OTHER), false, waits);
        await real(w, a, b);
        await w.turn();
        await real(w, a, b);
        assert.deepEqual(holds(), []);
        assert.equal(await w.inLog(OTHER), false);
      }));
  }

  for (const undone of [false, true]) {
    test(`the same, where the reflection itself was deleted in chat since${undone ? ", and is taken back after that" : ""}`, () =>
      world(async (w) => {
        const OTHER = "sixpence doorway";
        const [a, b] = [await w.add("laptop"), await w.add("desk")];
        for (const c of [a, b]) for (const d of ["2026-11-29", "2026-11-30", "2026-12-01"]) c.store.advanceClock(d);
        const ids = [await save(a, WORDS), await save(a, GATE)];
        await real(w, a, b);
        const reflection = String((await call(a, "reflect", { phase: "begin" }))["reflection"]);
        await call(a, "reflect", { phase: "finish", reflection, title: `The ${OTHER}`, entry: `Hers is a ${OTHER}, and I like it.`, cites: [ids[0]!] });
        await real(w, a, b);
        const entry = a.store.reflection(reflection)!.entry_id!;
        const remove = (undo: boolean): Promise<Record<string, unknown>> => call(a, "remember", { remove: { id: entry, ...(undo ? { undo: true } : {}) } });
        await call(a, "recall", { ids: [entry] });
        await remove(false);
        await real(w, a, b);
        assert.ok(w.online.isHeld(entry));
        assert.equal(await cli(["remove", ids[0]!, "--confirm", "--dir", a.dir], { io: { out: () => undefined, err: () => undefined, prompt: async () => ids[0]! }, now: () => a.now }), 0);
        await real(w, a, b);
        await w.turn();
        await real(w, a, b);
        if (undone) {
          await call(a, "recall", { handle: "deleted" });
          await remove(true);
          await real(w, a, b);
          assert.deepEqual([a.store, b.store, w.online].map((x) => x.isHeld(entry)), [false, false, false]);
        }
        assert.deepEqual([a.store, b.store, w.online].map((x) => [x.dir.split("/").at(-1), holding(x.dir, OTHER)]), [["laptop", []], ["desk", []], ["online", []]]);
        assert.equal(await w.inLog(OTHER), false);
        // A computer that reads it all from the start has it as the others do, taken back before that or after.
        const c = await w.add("new");
        await real(w, a, b, c);
        if (!undone) {
          await call(a, "recall", { handle: "deleted" });
          await remove(true);
          await real(w, a, b, c);
        }
        for (const x of [a.store, b.store, w.online, c.store]) assert.deepEqual([x.isHeld(entry), x.row(entry)?.body], [false, "[This reflection was redacted: it was shown, cited or quoted a memory the owner removed.]"]);
      }));
  }

  /** The log as the server's door gives it (`hosted/src/sync-door.ts`). */
  const door = (w: World, c: Computer): AccountLog => {
    const me = `cmp_${c.name}`;
    const read: AccountLog["read"] = async (...x) => {
      if (x[3]?.looking !== true) {
        w.log.seen(me, x[1]);
        if (w.log.owesRows(x[1])) await sendAgain(w.online);
      }
      await drain(w.online);
      return w.log.read(...x);
    };
    return new Proxy(w.log as AccountLog, { get: (l, k) => (k === "read" ? read : (l[k as keyof AccountLog] as (...x: unknown[]) => unknown).bind(l)) });
  };
  const asTheDoor = async (w: World, ...cs: Computer[]): Promise<void> => {
    for (const c of [...cs, ...cs]) {
      const r = await syncRound(c.store, () => door(w, c), { between: () => void sweepHeldRemovals(c.store, { now: c.now }) });
      assert.equal(r.stopped, null);
      await w.turn();
    }
  };

  for (const [how, rewritten] of [["joins", ""], ["is back, away since before it was written", ""], ["joins", "there, and no longer quotes it"], ["joins", "before that, and still quotes it"], ["joins", "nowhere, and lists it"], ["is back, away since before it was written", "nowhere, and lists it"]] as const) {
    test(`a computer that ${how} within the 24 hours${rewritten === "" ? "" : ` (the reflection was rewritten ${rewritten})`} has no row of it: what hangs on it goes there too, what only quotes it once that is told, and it is called complete no sooner; sync off and on sends none of it`, () =>
      world(async (w) => {
        const [a, b] = [await w.add("laptop"), await w.add("desk")];
        let c = how === "joins" ? null : await w.add("attic");
        for (const x of [a, b]) for (const d of ["2026-11-29", "2026-11-30", "2026-12-01"]) x.store.advanceClock(d);
        if (c !== null) await asTheDoor(w, c);
        const ids = [await save(a, WORDS), await save(a, GATE)];
        a.did(() => a.store.addFeelings(ids[0]!, [{ whose: "self", core: "happy", emotion: "proud", strength: 0.7, carriedBy: "my aunt's pencil marks" }]));
        const later = String((await a.remember({ text: "The neighbour has the key to the glasshouse now.", updates: ids[0], how: "changed" }))["id"]);
        await call(a, "dream", { phase: "begin" });
        await asTheDoor(w, a, b);
        const dream = String((await call(a, "dream", { phase: "begin" }))["dream"]);
        await call(a, "dream", { phase: "journal", dream, title: "An errand", text: "I ran the moon's own errand, twice." });
        // One that lists it is held back from who joins; its own memory goes there all the same.
        const lists = rewritten.startsWith("nowhere");
        const reflection = String((await call(a, "reflect", { phase: "begin", dream }))["reflection"]);
        await call(a, "reflect", { phase: "finish", reflection, entry: `I read it again: ${WORDS} It makes me laugh.`, cites: [ids[1]!], share: null });
        // As one written by a night that doesn't say what it was shown.
        if (lists) assert.ok(a.store.reflection(reflection)!.shown.includes(ids[0]!));
        else a.store.syncStep((t) => {
          t.db.run("UPDATE reflections SET shown = '[]' WHERE id = ?", reflection);
          t.db.run("UPDATE sync_queue SET action = json_set(action, '$.payload.shown', json('[]')) WHERE kind = 'reflection' AND json_extract(action, '$.payload.id') = ?", reflection);
        });
        const entry = a.store.reflection(reflection)!.entry_id!;
        const AGAIN = "I read something again, and it still makes me laugh.";
        if (rewritten.startsWith("before")) reword(a, entry, `Once more: ${WORDS}`);
        await asTheDoor(w, a, b);
        const ITS = ["aunt's pencil", "moon's own errand", MARK];
        const has = (x: { dir: string }): string[] => ITS.filter((m) => holding(x.dir, m).length > 0);
        // The log's old words are emptied, and who reads from before that is sent the rows, which a deleted one isn't in.
        w.pass(DAY + HOUR);
        if (lists) await asTheDoor(w, a, b);
        await w.turn();
        await removeIt(a, ids[0]!);
        await asTheDoor(w, a, b);
        w.pass(3 * HOUR);
        c ??= await w.add("attic");
        await asTheDoor(w, c);
        // A dream that lists it is held back with the reflection.
        assert.deepEqual([c.store.row(ids[0]!), c.store.isHeld(ids[0]!), has(c)], [undefined, true, lists ? [ITS[0], MARK] : ITS]);
        if (lists) assert.equal(c.store.reflection(reflection), undefined);
        if (rewritten.startsWith("there")) reword(c, entry, AGAIN);

        // Its own clock first: nobody who had the words has spoken yet.
        w.pass(25 * HOUR);
        const stages = (): string[] => c!.store.removalRecord(ids[0]!).map((r) => r.stage);
        assert.equal((await syncRound(c.store, () => door(w, c!), { between: () => void sweepHeldRemovals(c!.store, { now: c!.now }) })).stopped, null);
        sweepHeldRemovals(c.store, { now: c.now });
        assert.equal(c.store.isErased(ids[0]!), true);
        assert.deepEqual(has(c), [MARK]);
        assert.equal(stages().includes("complete"), false, stages().join());

        await w.turn();
        await asTheDoor(w, a, b, c);
        for (const x of [w.online, a.store, b.store, c.store]) {
          assert.deepEqual([x.dir.split("/").at(-1), has(x)], [x.dir.split("/").at(-1), []]);
          assert.deepEqual([x.feelingsFor(later).map((f) => [f.emotion, f.carried_by]), /redacted/.test(x.dream(dream)?.journal ?? ""), /redacted/.test(x.reflection(reflection)?.entry ?? "")], [[["proud", ""]], !(lists && x === c.store), !(lists && x === c.store)]);
        }
        for (const x of [w.online, a.store, b.store, c.store]) assert.equal(x.row(entry)?.body === AGAIN, rewritten.startsWith("there"), `${x.dir.split("/").at(-1)}: ${x.row(entry)?.body}`);
        assert.equal(stages().at(-1), "complete");
        const from = (await w.entries()).length;
        c.store.syncStep((t) => t.turnOff());
        w.pass(HOUR);
        turnOn(c.store, (await w.log.identity()).log);
        await asTheDoor(w, c, a);
        const since = JSON.stringify((await w.entries()).slice(from)).toLowerCase();
        assert.deepEqual(ITS.filter((m) => since.includes(m)), []);
      }));
  }

  test("two deleted memories quoted in one reflection, rewritten in between: each erase takes its own, also where the first had redacted the reflection", () =>
    world(async (w) => {
      const [a, b] = [await w.add("laptop"), await w.add("desk")];
      for (const x of [a, b]) for (const d of ["2026-11-29", "2026-11-30", "2026-12-01"]) x.store.advanceClock(d);
      const OTHER = "Bram painted the boathouse door by the jetty in June.";
      const [one, two, other] = [await save(a, WORDS), await save(a, OTHER), await save(a, GATE)];
      const reflection = String((await call(a, "reflect", { phase: "begin" }))["reflection"]);
      await call(a, "reflect", { phase: "finish", reflection, title: "Two doorways", entry: `I read it again this morning, and something in me went quiet, the way a house does after guests. ${WORDS} And then the other one. ${OTHER} It makes me laugh, and I would like to ask her why she chose that one.`, cites: [other], share: null });
      // As one written by a night that doesn't say what it was shown.
      a.store.syncStep((t) => {
        t.db.run("UPDATE reflections SET shown = '[]' WHERE id = ?", reflection);
        t.db.run("UPDATE sync_queue SET action = json_set(action, '$.payload.shown', json('[]')) WHERE kind = 'reflection'");
      });
      const entry = a.store.reflection(reflection)!.entry_id!;
      await asTheDoor(w, a, b);
      w.pass(HOUR);
      const AGAIN = `I still think of it: ${OTHER}`;
      reword(a, entry, AGAIN);
      await asTheDoor(w, a, b);
      await removeIt(a, one);
      await asTheDoor(w, a, b);
      w.pass(25 * HOUR);
      await asTheDoor(w, a, b);
      for (const x of [w.online, a.store, b.store]) assert.deepEqual([x.isErased(one), x.row(entry)?.body, holding(x.dir, MARK)], [true, AGAIN, []]);
      await removeIt(b, two);
      await asTheDoor(w, b, a);
      w.pass(25 * HOUR);
      await asTheDoor(w, b, a);
      for (const x of [w.online, a.store, b.store]) assert.deepEqual([x.dir.split("/").at(-1), x.isErased(two), holding(x.dir, "boathouse door")], [x.dir.split("/").at(-1), true, []]);
      assert.equal(await w.inLog("boathouse door"), false);
    }));

  test("a reflection that quotes it and stays on its computer is redacted there, and named to nobody", () =>
    world(async (w) => {
      const [a, b] = [await w.add("laptop"), await w.add("desk")];
      for (const x of [a, b]) for (const d of ["2026-11-29", "2026-11-30", "2026-12-01"]) x.store.advanceClock(d);
      a.store.fenceWith((folder) => folder === "/work/boathouse");
      const id = await save(a, WORDS);
      let kept = "";
      a.did(() => {
        kept = a.store.put({ type: "memory", kind: "fact", title: "Boats", body: "The boathouse roof leaks over the red canoe.", origin: { scope: "/work/boathouse" } } as unknown as Parameters<typeof a.store.put>[0]);
      });
      assert.equal(a.store.heldBack(kept), "fenced");
      const reflection = String((await call(a, "reflect", { phase: "begin" }))["reflection"]);
      a.store.syncStep((t) => t.db.run("UPDATE reflections SET shown = ? WHERE id = ?", JSON.stringify([kept]), reflection));
      await call(a, "reflect", { phase: "finish", reflection, entry: `I read it again: ${WORDS} It makes me laugh.`, cites: [], share: null });
      await real(w, a, b);
      assert.equal(b.store.reflection(reflection), undefined);
      assert.match(a.store.reflection(reflection)?.entry ?? "", /blue watering can/);
      await removeIt(a, id);
      await real(w, a, b);
      w.pass(DAY + HOUR);
      await w.turn();
      await real(w, a, b);
      assert.match(a.store.reflection(reflection)?.entry ?? "", /redacted/);
      const erases = (await w.entries()).filter((e) => (e.action as AnyAction).kind === "erase");
      assert.ok(erases.length > 0);
      assert.equal(JSON.stringify(erases).includes(reflection) || JSON.stringify(erases).includes(String(a.store.reflection(reflection)?.entry_id)), false);
    }));

  test("a memory that never came online, and a reflection quoting it that did: nothing is complete online while the words are in the file's freed pages", () =>
    world(async (w) => {
      const a = await w.add("laptop");
      const id = await save(a, WORDS);
      const entry = a.did(() => a.store.put({ type: "memory", kind: "fact", title: "Reflected: the key", body: `It stays with me: ${WORDS}`, meta: { reflection: "rfl_key", cites: [] }, source: "reflection", learnedOn: "2026-12-01" }), (x) => [{ kind: "save", payload: { memory: asWritten(a.store, x)! } }]);
      // Deleted before any of it was sent: of the memory itself the others hear the delete alone.
      await removeIt(a, id);
      await asTheDoor(w, a);
      assert.deepEqual([w.online.row(id), w.online.row(entry)?.body.toLowerCase().includes(MARK)], [undefined, true]);
      w.pass(DAY + HOUR);
      // The account takes what is sent as it comes, and folds its file then; the sweep that empties the reflection is the
      // store's own turn, later.
      await syncRound(a.store, () => door(w, a), { between: () => void sweepHeldRemovals(a.store, { now: a.now }) });
      await settle(w.online);
      w.pass(HOUR);
      await settle(w.online);
      for (let i = 0; i < 4; i += 1) {
        await asTheDoor(w, a);
        if (w.online.removalRecord(id).at(-1)?.stage === "complete") assert.deepEqual(holding(w.online.dir, MARK), []);
        w.pass(11 * HOUR);
      }
      assert.match(w.online.row(entry)?.body ?? "", /redacted/);
      assert.deepEqual([w.online.removalRecord(id).at(-1)?.stage, a.store.removalRecord(id).at(-1)?.stage, holding(a.dir, MARK), await w.inLog(MARK)], ["complete", "complete", [], false]);
    }));

  test("a feeling and a tag that reach an emptied reflection from a computer that hadn't heard come in without the words, and the log keeps none", () =>
    world(async (w) => {
      const [a, b] = [await w.add("laptop"), await w.add("desk")];
      const id = await save(a, WORDS);
      const entry = a.did(() => a.store.put({ type: "memory", kind: "fact", title: "Reflected: the key", body: `It stays with me: ${WORDS}`, meta: { reflection: "rfl_key", cites: [id] }, source: "reflection", learnedOn: "2026-12-01" }), (x) => [{ kind: "save", payload: { memory: asWritten(a.store, x)! } }]);
      await asTheDoor(w, a, b);
      await removeIt(a, id);
      // Away the whole time, and it says more of the reflection.
      b.did(() => b.store.addFeelings(entry, [{ whose: "self", core: "happy", emotion: "proud", strength: 0.5, carriedBy: `because ${WORDS}` }]));
      b.did(() => b.store.tagMemory(entry, [`${MARK} key`], "session"));
      for (let i = 0; i < 5; i += 1) {
        await asTheDoor(w, a);
        w.pass(11 * HOUR);
      }
      assert.deepEqual([a.store.isErased(id), w.online.isErased(id), w.online.row(entry)?.body.includes("redacted")], [true, true, true]);
      for (let i = 0; i < 3; i += 1) {
        await asTheDoor(w, b, a);
        for (const s of [w.online, a.store]) assert.deepEqual([s.feelingsFor(entry).filter((f) => f.carried_by !== ""), JSON.stringify(s.syncRead((t) => t.db.all("SELECT tag FROM memory_tags WHERE memory_id = ?", entry)))], [[], "[]"]);
        w.pass(11 * HOUR);
      }
      for (const s of [w.online, a.store, b.store]) assert.deepEqual([s.dir.split("/").at(-1), s.feelingsFor(entry).map((f) => [f.emotion, f.carried_by]), holding(s.dir, MARK)], [s.dir.split("/").at(-1), [["proud", ""]], []]);
      assert.equal(await w.inLog(MARK), false);
    }));

  test("online, a delete of a memory that never came takes what quotes it at the end of the 24 hours, though who had its words is away: the delete named it", () =>
    world(async (w) => {
      const a = await w.add("laptop");
      const id = await save(a, WORDS);
      const other = await save(a, GATE);
      a.did(() => a.store.archive(other, `Because ${WORDS}`));
      await removeIt(a, id);
      await asTheDoor(w, a);
      w.pass(DAY + HOUR);
      for (let i = 0; i < 3; i += 1) {
        await w.turn();
        w.pass(HOUR);
      }
      // Something nobody has named yet may still be on its way: not complete before it is heard of, or the days are over.
      assert.deepEqual([w.online.isErased(id), holding(w.online.dir, MARK), w.online.removalRecord(id).some((r) => r.stage === "complete")], [true, [], false]);
      for (let i = 0; i < 3; i += 1) {
        await asTheDoor(w, a);
        w.pass(11 * HOUR);
      }
      assert.deepEqual([w.online.row(other)?.archived_reason, holding(w.online.dir, MARK), w.online.removalRecord(id).at(-1)?.stage], ["(taken out with a deleted memory)", [], "complete"]);
    }));

  test("why a memory was reworded quoted one that was erased with sync off: who joins later doesn't make that earlier wording two", () =>
    world(async (w) => {
      const [a, b] = [await w.add("laptop"), await w.add("desk")];
      const [boat, id] = [await save(a, "The blue boat leaks a little at the stern."), await save(a, WORDS)];
      await asTheDoor(w, a, b);
      b.did(() => b.store.revise(boat, { body: "The blue boat leaks at the stern and was tarred.", reason: `So that it stands beside: ${WORDS}` }));
      b.store.syncStep((t) => t.turnOff());
      await removeIt(b, id);
      w.pass(DAY + HOUR);
      sweepHeldRemovals(b.store, { now: b.now });
      assert.equal(b.store.isErased(id), true);
      turnOn(b.store, (await w.log.identity()).log);
      await asTheDoor(w, b, a);
      const c = await w.add("attic");
      for (let i = 0; i < 4; i += 1) {
        await asTheDoor(w, a, b, c);
        w.pass(11 * HOUR);
      }
      for (const x of [a, b, c]) assert.deepEqual([x.name, x.store.row(boat)?.body, x.store.versions(boat).map((v) => v.body), holding(x.dir, MARK)], [x.name, "The blue boat leaks at the stern and was tarred.", ["The blue boat leaks a little at the stern."], []]);
    }));

  for (const cited of [true, false])
    test(`erased by its own clock with sync off, and taken back in time elsewhere: who joins later has the reflection that ${cited ? "named" : "quoted"} it whole`, () =>
      world(async (w) => {
        const [a, b] = [await w.add("laptop"), await w.add("desk")];
        for (const x of [a, b]) for (const d of ["2026-11-29", "2026-11-30", "2026-12-01"]) x.store.advanceClock(d);
        const id = await save(b, WORDS);
        const entry = b.did(() => b.store.put({ type: "memory", kind: "fact", title: "Reflected: once more", body: `I read it again: ${WORDS}`, meta: { reflection: "rfl_again", cites: cited ? [id] : [] }, source: "reflection", learnedOn: "2026-12-01" }), (x) => [{ kind: "save", payload: { memory: asWritten(b.store, x)! } }]);
        // And a night as the tools write it, on the one that will empty it, or on the other.
        const n = cited ? a : b;
        await call(n, "dream", { phase: "begin" });
        await asTheDoor(w, b, a);
        const dream = String((await call(n, "dream", { phase: "begin" }))["dream"]);
        await call(n, "dream", { phase: "journal", dream, title: "A key", text: `I stood in the greenhouse: ${WORDS}` });
        const night = String((await call(n, "reflect", { phase: "begin", dream }))["reflection"]);
        await call(n, "reflect", { phase: "finish", reflection: night, entry: `Again and again: ${WORDS}`, cites: cited ? [id] : [], share: null });
        await asTheDoor(w, b, a);
        const wrote = (x: { dream(d: string): { journal: string | null } | undefined; reflection(d: string): { entry: string | null } | undefined }): unknown[] => [x.dream(dream)?.journal, x.reflection(night)?.entry];
        for (const x of [a, b]) assert.deepEqual(wrote(x.store), [`I stood in the greenhouse: ${WORDS}`, `Again and again: ${WORDS}`]);
        await removeIt(b, id);
        await asTheDoor(w, b, a);
        a.store.syncStep((t) => t.turnOff());
        w.pass(2 * HOUR);
        await b.server.call("remember", { remove: { id, undo: true } });
        await asTheDoor(w, b);
        w.pass(2 * DAY);
        sweepHeldRemovals(a.store, { now: a.now });
        assert.equal(a.store.isErased(id), true);
        turnOn(a.store, (await w.log.identity()).log);
        for (let i = 0; i < 3; i += 1) {
          await asTheDoor(w, a, b);
          w.pass(11 * HOUR);
        }
        const c = await w.add("attic");
        for (let i = 0; i < 3; i += 1) {
          await asTheDoor(w, c, a, b);
          w.pass(11 * HOUR);
        }
        // On the laptop it stays empty (CONTRACT 13, known differences); the memory itself is back.
        assert.deepEqual([a.store.row(id)?.body, a.store.row(entry)?.body.startsWith("[This reflection was redacted")], [WORDS, true]);
        for (const s of [w.online, b.store, c.store]) assert.deepEqual([s.dir.split("/").at(-1), s.row(id)?.body, s.row(entry)?.body, ...wrote(s)], [s.dir.split("/").at(-1), WORDS, `I read it again: ${WORDS}`, `I stood in the greenhouse: ${WORDS}`, `Again and again: ${WORDS}`]);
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
