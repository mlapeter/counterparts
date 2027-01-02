/**
 * THE ACCOUNT'S LOG, its promises (`src/core/sync/log.ts`), held to by both
 * that exist: the one over a person's store (`sync-log.ts`) and the in-memory
 * one the other builders test with. One suite, so they can't drift apart.
 * Then what only the real one has: its file, its size, its restarts.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

import { Store } from "../../src/core/store/index.js";
import { hashText } from "../../src/core/store/prose.js";
import { openDb } from "../../src/core/store/db.js";
import { paths } from "../../src/core/store/paths.js";
import { FakeLog } from "../../src/core/sync/fake-log.js";
import type { AccountLog, LogPage, NightClaim, Receipt } from "../../src/core/sync/log.js";
import type { AnyAction } from "../../src/core/sync/types.js";
import { MAX_ENTRY_BYTES, MAX_PAGE_BYTES } from "../../src/core/sync/wire.js";
import { BOUNDS, overwrite, rebuild, roundOf } from "../src/clear-file.js";
import { FOLD_KEY, LOOK_REST_MS, settle } from "../src/sync-copy.js";
import { DELETE_KEY } from "../../src/core/sync/delete-state.js";
import { RECLAIM_KEY, StoreLog } from "../src/sync-log.js";
import { tempRoot } from "./helpers.js";
import { HOUR, action, hold, release, save } from "./sync-b-kit.js";

const NOON = Date.UTC(2026, 11, 1, 12);

interface Bench {
  readonly log: AccountLog;
  readonly clock: { at: number };
  readonly store: Store | null;
  readonly dir: string;
}

async function onStore(run: (b: Bench & { readonly log: StoreLog; readonly store: Store }) => Promise<void>): Promise<void> {
  const { root, remove } = tempRoot("sync-b-log");
  const clock = { at: NOON };
  const dir = join(root, "store");
  const store = Store.open({ dir, snapshotsDir: join(root, "snaps"), now: () => clock.at, timeZone: "UTC" });
  try {
    const log = new StoreLog(store);
    log.register({ computer: "cmp_laptop", name: "Laptop", level: 1 });
    await run({ log, clock, store, dir });
  } finally {
    store.close();
    remove();
  }
}

const LOGS: readonly [string, (run: (b: Bench) => Promise<void>) => Promise<void>][] = [
  ["over a person's store", onStore],
  ["in memory", async (run) => {
    const clock = { at: NOON };
    await run({ log: new FakeLog(() => clock.at), clock, store: null, dir: "" });
  }],
];

const idOf = async (l: AccountLog): Promise<string> => (await l.identity()).log;
async function add(l: AccountLog, ...batch: AnyAction[]): Promise<readonly Receipt[]> {
  const r = await l.append(await idOf(l), batch);
  assert.ok(r.ok);
  return r.receipts;
}
async function pageOf(l: AccountLog, after = 0, limit?: number): Promise<LogPage> {
  const p = await l.read(await idOf(l), after, limit);
  assert.ok(p.ok);
  return p;
}
const text = async (l: AccountLog): Promise<string> => JSON.stringify(await pageOf(l));
const states = (rs: readonly Receipt[]): string[] => rs.map((r) => (r.state === "refused" ? `refused:${r.reason}` : r.state));

for (const [name, bench] of LOGS) {
  describe(`an account's log, ${name}`, () => {
    test("one order; the same entry again adds nothing, in the same batch or a later one, and says where it stands", () =>
      bench(async ({ log, clock }) => {
        const [a, b] = [save("mem_a", "a"), save("mem_b", "b")];
        assert.deepEqual(states(await add(log, a, b, a)), ["accepted", "accepted", "already"]);
        clock.at += HOUR;
        const again = await add(log, b, save("mem_c", "c"));
        assert.deepEqual(again[0], { id: b.id, state: "already", seq: 2, receivedAt: NOON });
        assert.equal(again[1]!.state, "accepted");
        assert.deepEqual((await pageOf(log)).entries.map((e) => e.seq), [1, 2, 3]);
      }));

    test("read in pages from a cursor, and every entry comes back as it was sent, a kind this build doesn't know included", () =>
      bench(async ({ log }) => {
        const sent = [save("mem_a", "a"), { ...save("mem_b", "b"), kind: "some.later.kind", extra: { kept: true } } as unknown as AnyAction, save("mem_c", "c")];
        await add(log, ...sent);
        const first = await pageOf(log, 0, 2);
        assert.deepEqual([first.through, first.head, first.more], [2, 3, true]);
        const second = await pageOf(log, first.through, 2);
        assert.deepEqual([second.through, second.more], [3, false]);
        assert.deepEqual([...first.entries, ...second.entries].map((e) => e.action), JSON.parse(JSON.stringify(sent)));
        const none = await pageOf(log, 3);
        assert.deepEqual([none.entries.length, none.through, none.more], [0, 3, false]);
      }));

    test("blanking keeps an entry's place and number and takes its words, and no entry brings them back", () =>
      bench(async ({ log }) => {
        await add(log, save("mem_a", "heron words"), save("mem_b", "b"), action("revise", { id: "mem_a", saw: "", body: "heron again", model: null, reason: "corrected" }));
        assert.deepEqual(await log.blank(await idOf(log), ["mem_a"]), { ok: true, blanked: 2 });
        assert.deepEqual(await log.blank(await idOf(log), ["mem_a"]), { ok: true, blanked: 0 });
        const p = await pageOf(log);
        assert.deepEqual(p.entries.map((e) => e.seq), [1, 2, 3]);
        assert.ok(!JSON.stringify(p).includes("heron"));
        assert.deepEqual(states(await add(log, save("mem_a", "heron third"))), ["refused:erased"]);
      }));

    test("blanking a memory the log never had is passed over, and bars nothing; an erase of one is noted", () =>
      bench(async ({ log }) => {
        assert.deepEqual(await log.blank(await idOf(log), ["mem_new", "mem_other"]), { ok: true, blanked: 0 });
        assert.deepEqual(states(await add(log, save("mem_new", "heron"), action("erase", { id: "mem_late", heldAt: NOON }), save("mem_late", "heron"))), ["accepted", "accepted", "refused:erased"]);
      }));

    test("one entry can be blanked by its own id, which bars nothing: what quotes an erased memory without naming it", () =>
      bench(async ({ log }) => {
        const [quoting, other] = [save("mem_a", "what was said of the heron"), save("mem_a", "heron, told again")];
        await add(log, quoting, other);
        assert.deepEqual(await log.blank(await idOf(log), [], [quoting.id, "act_unknown"]), { ok: true, blanked: 1 });
        assert.deepEqual(await log.blank(await idOf(log), [], [quoting.id]), { ok: true, blanked: 0 });
        const seen = await text(log);
        assert.ok(!seen.includes("what was said") && seen.includes("told again"));
        assert.deepEqual(states(await add(log, quoting, save("mem_a", "as it stands now"))), ["already", "accepted"]);
        assert.ok(!(await text(log)).includes("what was said"));
      }));

    test("an erase takes the words out as it is accepted, though its sender never comes back", () =>
      bench(async ({ log }) => {
        await add(log, save("mem_a", "heron words"), hold("mem_a", NOON));
        assert.ok((await text(log)).includes("heron"));
        assert.deepEqual(states(await add(log, action("erase", { id: "mem_a", heldAt: NOON }))), ["accepted"]);
        assert.ok(!(await text(log)).includes("heron"));
        assert.deepEqual(states(await add(log, save("mem_a", "heron words"))), ["refused:erased"]);
      }));

    test("an undo and an erase of one delete: whichever the account had first stands", () =>
      bench(async ({ log, clock }) => {
        // The undo first, in time: the erase is an entry and empties nothing.
        await add(log, save("mem_a", "heron a"), hold("mem_a", NOON));
        clock.at += 23 * HOUR;
        assert.deepEqual(states(await add(log, release("mem_a", NOON), action("erase", { id: "mem_a", heldAt: NOON }))), ["accepted", "accepted"]);
        assert.ok((await text(log)).includes("heron a"));
        // The erase first: the undo is refused, and the words are gone.
        await add(log, save("mem_b", "heron b"), hold("mem_b", clock.at));
        assert.deepEqual(states(await add(log, action("erase", { id: "mem_b", heldAt: clock.at }), release("mem_b", clock.at))), ["accepted", "refused:too-late"]);
        assert.ok(!(await text(log)).includes("heron b"));
      }));

    test("an undo that reaches the account late stops nothing, whatever time it says it was made", () =>
      bench(async ({ log, clock }) => {
        await add(log, save("mem_a", "heron a"), hold("mem_a", NOON));
        clock.at += 25 * HOUR;
        assert.deepEqual(states(await add(log, { ...release("mem_a", NOON), at: NOON + 1 })), ["refused:too-late"]);
        await add(log, action("erase", { id: "mem_a", heldAt: NOON }));
        assert.ok(!(await text(log)).includes("heron"));
      }));

    test("an undo covers its own delete: a new one after it, or an erase that doesn't say which, takes the words", () =>
      bench(async ({ log, clock }) => {
        for (const id of ["mem_a", "mem_b"]) await add(log, save(id, `heron ${id}`), hold(id, NOON), release(id, NOON));
        clock.at += HOUR;
        await add(log, hold("mem_a", clock.at), action("erase", { id: "mem_a", heldAt: clock.at }));
        assert.ok(!(await text(log)).includes("heron mem_a"));
        assert.ok((await text(log)).includes("heron mem_b"));
        await add(log, action("erase", { id: "mem_b", heldAt: null }));
        assert.ok(!(await text(log)).includes("heron"));
      }));

    test("emptied, it is another log: old cursors are refused, and what was erased, undone or dreamed still is", () =>
      bench(async ({ log }) => {
        await add(log, save("mem_a", "heron a"), save("mem_b", "heron b"), hold("mem_b", NOON), release("mem_b", NOON));
        await log.blank(await idOf(log), ["mem_a"]);
        const old = await idOf(log);
        const won = (await log.claimNight(old, { date: "2026-12-01", computer: "cmp_laptop", cursor: 4, forMs: HOUR })) as NightClaim & { won: true };
        assert.equal(await log.endNight(old, { date: "2026-12-01", token: won.token, how: "done" }), true);
        const { log: now } = await log.reset("asked");
        assert.notEqual(now, old);
        const refusal = { ok: false, reason: "other-log", log: now };
        assert.deepEqual(await log.read(old, 0), refusal);
        assert.deepEqual(await log.append(old, [save("mem_c", "c")]), refusal);
        assert.deepEqual(await log.blank(old, ["mem_b"]), refusal);
        assert.deepEqual((await pageOf(log)).entries, []);
        assert.deepEqual(states(await add(log, save("mem_a", "heron a"), save("mem_b", "heron b"), action("erase", { id: "mem_b", heldAt: NOON }))), ["refused:erased", "accepted", "accepted"]);
        assert.ok((await text(log)).includes("heron b"));
        assert.ok((await pageOf(log)).entries[0]!.seq > 4, "numbers are never given twice");
        assert.equal(((await log.claimNight(now, { date: "2026-12-01", computer: "cmp_mini", cursor: 99, forMs: HOUR })) as { why: string }).why, "done");
      }));

    test("a result of a night is taken from the computer whose night it is, and from any where nobody claimed it", () =>
      bench(async ({ log, clock }) => {
        const date = "2026-12-01";
        const result = (computer: string, night = date): AnyAction => ({ ...save("mem_n", "dreamed"), computer, night }) as AnyAction;
        const id = await idOf(log);
        const claim = async (computer: string): Promise<NightClaim> => (await log.claimNight(id, { date, computer, cursor: 1_000, forMs: HOUR })) as NightClaim;
        const early = result("cmp_a");
        assert.deepEqual(states(await add(log, early)), ["accepted"], "no claim: an account that was reset or put back");
        assert.ok((await claim("cmp_a")).won);
        clock.at += 2 * HOUR;
        const taken = await claim("cmp_b");
        assert.ok(taken.won);
        assert.deepEqual(states(await add(log, result("cmp_a"))), ["refused:night-taken"]);
        assert.deepEqual(states(await add(log, early, result("cmp_b"), result("cmp_a", "2026-12-02"))), ["already", "accepted", "accepted"]);
        await log.endNight(id, { date, token: taken.won ? taken.token : "", how: "done" });
        assert.deepEqual(states(await add(log, result("cmp_a"), result("cmp_b"))), ["refused:night-taken", "accepted"]);
      }));

    test("a night is one computer's: first come, kept by asking again, taken over once it lapses, given back or done once", () =>
      bench(async ({ log, clock }) => {
        await add(log, save("mem_a", "a"));
        const id = await idOf(log);
        const ask = async (computer: string, cursor = 1): Promise<NightClaim> => (await log.claimNight(id, { date: "2026-12-01", computer, cursor, forMs: HOUR })) as NightClaim;
        const why = (c: NightClaim): string => (c.won ? `won:${String(c.again)}` : c.why);
        const token = (c: NightClaim): string => (c.won ? c.token : "");
        assert.equal(why(await ask("cmp_a", 0)), "behind");
        const a = await ask("cmp_a");
        assert.equal(why(a), "won:false");
        assert.equal(why(await ask("cmp_b")), "held");
        const kept = await ask("cmp_a", 0);
        assert.deepEqual([why(kept), token(kept)], ["won:true", token(a)]);
        clock.at += 2 * HOUR;
        const b = await ask("cmp_b");
        assert.equal(why(b), "won:false");
        assert.equal(await log.endNight(id, { date: "2026-12-01", token: token(a), how: "done" }), false);
        assert.equal(await log.endNight(id, { date: "2026-12-01", token: token(b), how: "given-back" }), true);
        const c = await ask("cmp_a");
        assert.equal(why(c), "won:false");
        assert.equal(await log.endNight(id, { date: "2026-12-01", token: token(c), how: "done" }), true);
        assert.equal(await log.endNight(id, { date: "2026-12-01", token: token(c), how: "done" }), false);
        assert.equal(why(await ask("cmp_a")), "done");
      }));

    test("an entry that doesn't read is refused alone, and the others of its batch are taken", () =>
      bench(async ({ log }) => {
        const bad = [null, 7, [], {}, { ...save("mem_x", "x"), id: "nope" }, { ...save("mem_x", "x"), words: ["../x"] }, { ...save("mem_x", "x"), computer: "x" }] as unknown as AnyAction[];
        const got = await add(log, save("mem_a", "a"), ...bad, save("mem_b", "b"));
        assert.deepEqual(states(got), ["accepted", ...bad.map(() => "refused:malformed"), "accepted"]);
        assert.equal((await pageOf(log)).entries.length, 2);
      }));
  });
}

describe("the log in a person's store", () => {
  test("an entry over the limit is refused by name, never cut short; one just under it comes back whole", () =>
    onStore(async ({ log }) => {
      const big = save("mem_a", "x".repeat(MAX_ENTRY_BYTES));
      const fits = save("mem_b", "y".repeat(MAX_ENTRY_BYTES - 2_000));
      assert.deepEqual(states(await add(log, big, fits)), ["refused:too-big", "accepted"]);
      assert.deepEqual((await pageOf(log)).entries.map((e) => e.action), [JSON.parse(JSON.stringify(fits))]);
    }));

  test("a page stops at its bytes and says there is more, and always gives one", () =>
    onStore(async ({ log }) => {
      for (let i = 0; i < 6; i += 1) await add(log, save(`mem_${String(i)}`, "z".repeat(900_000)));
      const seen: number[] = [];
      for (let after = 0, more = true; more; ) {
        const p = await pageOf(log, after);
        assert.ok(p.entries.length > 0);
        assert.ok(p.entries.length === 1 || JSON.stringify(p.entries.map((e) => e.action)).length <= MAX_PAGE_BYTES + 200);
        seen.push(...p.entries.map((e) => e.seq));
        ({ through: after, more } = p);
      }
      assert.deepEqual(seen, [1, 2, 3, 4, 5, 6]);
    }));

  test("nested past sense, an entry is refused and the log goes on", () =>
    onStore(async ({ log }) => {
      const deep = JSON.parse(`${"[".repeat(5_000)}${"]".repeat(5_000)}`) as unknown;
      assert.deepEqual(states(await add(log, { ...save("mem_a", "a"), payload: { deep } } as unknown as AnyAction, save("mem_b", "b"))), ["refused:malformed", "accepted"]);
    }));

  test("a batch cut off half way left nothing, and sent again is whole", () =>
    onStore(async ({ log, store }) => {
      const batch = [save("mem_a", "a"), save("mem_b", "b"), save("mem_c", "c")];
      const id = await idOf(log);
      // The disk gives up on the third.
      store.syncStep((t) => t.db.run("CREATE TRIGGER cut BEFORE INSERT ON sync_log WHEN NEW.action_id = '" + batch[2]!.id + "' BEGIN SELECT RAISE(ABORT, 'cut'); END"));
      await assert.rejects(log.append(id, batch));
      assert.deepEqual((await pageOf(log)).entries, []);
      store.syncStep((t) => t.db.run("DROP TRIGGER cut"));
      assert.deepEqual(states(await add(log, ...batch)), ["accepted", "accepted", "accepted"]);
      assert.deepEqual(states(await add(log, ...batch)), ["already", "already", "already"]);
    }));

  test("erased words leave the file itself, not only the rows, at the end of the turn", () =>
    onStore(async ({ log, store, dir }) => {
      // Long enough to sit on pages of its own, which an UPDATE frees and doesn't clear.
      const words = Array.from({ length: 4_000 }, (_, i) => `heron-${String(i)}`).join(" ");
      await add(log, save("mem_a", words), save("mem_b", "b"));
      const file = (): string => [paths.operational(dir), `${paths.operational(dir)}-wal`].map((f) => { try { return readFileSync(f, "latin1"); } catch { return ""; } }).join("");
      assert.ok(file().includes("heron-2000"));
      await add(log, hold("mem_a", NOON), action("erase", { id: "mem_a", heldAt: NOON }));
      await settle(store);
      assert.ok(!/heron-\d/.test(file()), "no piece of it is left in the file or its write-ahead log");
      assert.equal((await pageOf(log)).entries.length, 4);
    }));

  test("a delete's own side asks for the file to be cleared too, and is heard", () =>
    onStore(async ({ store }) => {
      store.syncStep((t) => t.set(DELETE_KEY.RECLAIM, "1"));
      await settle(store);
      assert.equal(store.syncRead((t) => t.get(DELETE_KEY.RECLAIM)), undefined);
    }));

  test("erased words that couldn't be cleared yet are not forgotten: the store asks for a turn of its own", () =>
    onStore(async ({ log, store }) => {
      await add(log, save("mem_a", "heron one"), save("mem_b", "heron two"));
      assert.equal(await settle(store), NOON + 24 * HOUR, "otherwise only the day's look at how long words have been here");
      await log.blank(await idOf(log), ["mem_a"]);
      // The store's worker is writing.
      const busy = openDb(paths.operational(store.dir));
      busy.exec("BEGIN IMMEDIATE");
      let again: number | null;
      try {
        again = await settle(store);
      } finally {
        busy.exec("ROLLBACK");
        busy.close();
      }
      assert.equal(again, NOON + HOUR / 6);
      assert.equal(store.syncRead((t) => t.get(RECLAIM_KEY)), "1");
    }));

  /** Litestream, as SQLite sees it: a read that stays open, and now and then a fold, after which the file begins again at its start. */
  function backupOf(file: string): { begins(): void; close(): void } {
    const reader = openDb(file);
    const readOn = (): void => {
      reader.exec("BEGIN");
      reader.get("SELECT COUNT(*) FROM sqlite_master");
    };
    reader.exec("CREATE TABLE IF NOT EXISTS not_ours (x)");
    readOn();
    return {
      begins: () => {
        reader.exec("COMMIT");
        reader.get("PRAGMA wal_checkpoint(PASSIVE)");
        reader.exec("INSERT INTO not_ours VALUES (1)");
        readOn();
      },
      close: () => {
        reader.exec("COMMIT");
        assert.equal(reader.get<{ integrity_check: string }>("PRAGMA integrity_check")!.integrity_check, "ok");
        reader.close();
      },
    };
  }
  const MINUTE = HOUR / 60;
  const hasHeron = (f: string): boolean => existsSync(f) && readFileSync(f).includes("heron one");
  /** Apple's own SQLite, which Bun uses on a Mac, cuts the file where it begins again, so there is nothing behind that. */
  const cutsIt = "Bun" in globalThis && process.platform === "darwin";

  test("words in the write-ahead file, which can't be emptied while backups read from it: written over once it has begun again and stood so for two looks", () =>
    onStore(async ({ log, clock, store }) => {
      const file = paths.operational(store.dir);
      // Words that are nowhere else: a memory that was applied would hold them too.
      store.syncStep((t) => t.set("words", "heron one ".repeat(2_000)));
      await settle(store);
      const backup = backupOf(file);
      store.syncStep((t) => (t.set("words", null), t.set(RECLAIM_KEY, "1")));
      const look = async (): Promise<number> => (clock.at = (await settle(store))!);
      assert.equal(await settle(store), NOON + MINUTE);
      clock.at += MINUTE;
      for (let i = 0; i < 3; i += 1) assert.equal(await look(), NOON + (i + 2) * MINUTE, "as long as it is all still in use");
      assert.ok(hasHeron(`${file}-wal`));
      backup.begins();
      assert.ok(hasHeron(`${file}-wal`) || cutsIt, "behind the new beginning");
      await look();
      assert.ok(hasHeron(`${file}-wal`) || cutsIt, "one look is not enough");
      // It begins again between the two: they count from there.
      backup.begins();
      await look();
      assert.ok(hasHeron(`${file}-wal`) || cutsIt);
      const size = statSync(`${file}-wal`).size;
      assert.equal(await settle(store), NOON + 24 * HOUR);
      assert.deepEqual([hasHeron(file), hasHeron(`${file}-wal`)], [false, false]);
      assert.ok(statSync(`${file}-wal`).size >= size, "written over, not cut");
      assert.equal(store.syncRead((t) => t.get(FOLD_KEY)), undefined);
      // Nothing of the large write that was taken back is in the store, which is as sound as before for the one that reads along too.
      assert.equal(store.syncRead((t) => t.db.get("SELECT 1 FROM sqlite_master WHERE name LIKE 'clearing%'")), undefined);
      for (let i = 0; i < 30; i += 1) await add(log, save(`mem_on${String(i)}`, `The slip is dry. ${"Boat. ".repeat(300)}`));
      await settle(store);
      assert.equal(store.syncRead((t) => t.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM sync_log WHERE action LIKE '%slip is dry%'")!.n), 30);
      backup.close();
    }));

  /** A file whose erased words are behind its write-ahead file's new beginning, with a backup reading. */
  async function behind(store: Store, log: StoreLog, long = ""): Promise<{ file: string; backup: ReturnType<typeof backupOf> }> {
    const file = paths.operational(store.dir);
    await add(log, save("mem_a", `heron one ${long}`));
    await settle(store);
    const backup = backupOf(file);
    await log.blank(await idOf(log), ["mem_a"]);
    await settle(store);
    backup.begins();
    return { file, backup };
  }

  test("a large write somebody took back, in the same round, doesn't keep the words there", () =>
    onStore(async ({ log, store }) => {
      const { file, backup } = await behind(store, log, "The boat is on the slip. ".repeat(20_000));
      const other = openDb(file);
      other.exec("PRAGMA cache_size = 1");
      other.exec("BEGIN IMMEDIATE");
      for (let i = 0; i < 40; i += 1) other.run("INSERT INTO not_ours VALUES (?)", "y".repeat(3_600));
      other.exec("ROLLBACK");
      other.close();
      assert.ok(hasHeron(`${file}-wal`) || cutsIt);
      assert.deepEqual(await overwrite(file, roundOf(file)!), { is: "clear" });
      assert.equal(hasHeron(`${file}-wal`), false);
      backup.close();
    }));

  (cutsIt ? test.skip : test)("it is not done in another round than the one looked at, nor while somebody writes; and nobody's save is lost to it", () =>
    onStore(async ({ log, store }) => {
      const { file, backup } = await behind(store, log);
      const round = roundOf(file)!;
      const other = openDb(file);
      other.exec("BEGIN IMMEDIATE");
      other.run("INSERT INTO not_ours VALUES ('kept')");
      assert.deepEqual(await overwrite(file, round), { is: "busy" });
      other.exec("COMMIT");
      backup.begins();
      assert.deepEqual(await overwrite(file, round), { is: "busy" });
      assert.ok(hasHeron(`${file}-wal`));
      // One that saves all the while waits its turn.
      const clearing = overwrite(file, roundOf(file)!);
      let [saves, done] = [0, false];
      void clearing.finally(() => (done = true));
      while (!done) {
        other.run("INSERT INTO not_ours VALUES ('kept')");
        saves += 1;
        await new Promise((r) => setTimeout(r, 2));
      }
      assert.deepEqual(await clearing, { is: "clear" });
      assert.equal(other.get<{ n: number }>("SELECT COUNT(*) AS n FROM not_ours WHERE x = 'kept'")!.n, saves + 1);
      other.close();
      backup.close();
    }));

  (cutsIt ? test.skip : test)("more than is done at once is said once and left for hours, with the store as it was; then it is tried again", () =>
    onStore(async ({ log, clock, store }) => {
      const { file, backup } = await behind(store, log, "The boat is on the slip. ".repeat(2_000));
      const little = { ...BOUNDS, bytes: 8_192 };
      clock.at += MINUTE;
      await settle(store, little);
      clock.at += MINUTE;
      await assert.rejects(settle(store, little), /more than is done at once/);
      assert.equal(await settle(store, little), clock.at + LOOK_REST_MS);
      assert.ok(hasHeron(`${file}-wal`));
      assert.deepEqual(await overwrite(file, roundOf(file)!, { ...BOUNDS, ms: 0 }), { is: "limit" }, "nor longer than is allowed");
      clock.at += LOOK_REST_MS;
      await settle(store);
      clock.at += MINUTE;
      await settle(store);
      assert.equal(hasHeron(`${file}-wal`), false);
      backup.close();
    }));

  test("a large file is rebuilt in a process of its own, so that others get in", () =>
    onStore(async ({ log, store }) => {
      const file = paths.operational(store.dir);
      await add(log, save("mem_a", "heron one"));
      await settle(store);
      store.syncStep((t) => t.db.run("INSERT INTO sync_state (key, value) VALUES ('filler', hex(randomblob(6000000)))"));
      await log.blank(await idOf(log), ["mem_a"]);
      let ticks = 0;
      const tick = setInterval(() => (ticks += 1), 1);
      assert.deepEqual(await rebuild(file), { is: "clear" });
      clearInterval(tick);
      assert.ok(ticks > 3, String(ticks));
      assert.equal(store.syncRead((t) => t.get("filler"))!.length, 12_000_000);
    }));

  test("what only an entry says stays for good, without its reason where that is in somebody's words; a code stays", () =>
    onStore(async ({ log, clock, store }) => {
      const why = "because the heron told me so";
      const pair = { pair: "dis_1", a: "mem_a", b: "mem_b" };
      const acts: AnyAction[] = [
        action("supersede", { old: "mem_a", by: "mem_b", saw: "w", reason: why }), action("supersede.undo", { old: "mem_a", by: "mem_b", reason: why }),
        action("archive", { id: "mem_a", reason: why }), action("archive", { id: "mem_b", reason: "asked" }),
        action("settle", { ...pair, how: "moved-on", holds: "mem_a", over: "mem_b", actor: "owner", why, archived: true }), action("settle.undo", { ...pair, actor: "owner", why }),
        action("handoff.retire", { id: "mem_a", project: "git:x/y", reason: why }), action("mark.about", { id: "mem_a", about: "us", by: "self", why }),
        action("mark.core", { id: "mem_a", action: "promoted", reason: why, actor: "self" }),
      ];
      assert.ok((await add(log, ...acts)).every((x) => x.state === "accepted"));
      await settle(store);
      clock.at += 40 * 24 * HOUR;
      await settle(store);
      const page = log.readPage(await idOf(log), 0, 200);
      assert.ok(page.ok);
      const payloads = page.entries.map((e) => (e.action as AnyAction).payload as object);
      const bare = (x: object): object => ({ ...x, reason: 0, why: 0, saw: 0 });
      assert.equal(JSON.stringify(page.entries).includes("heron"), false);
      assert.deepEqual(payloads.map(bare), acts.map((a) => bare(a.payload as object)));
      assert.equal((payloads[3] as { reason: string }).reason, "asked");
      assert.equal((payloads[0] as { saw: string }).saw, "", "nor the fingerprint of what its writer had read");
      assert.equal(log.owesRows(0), false, "so nobody has missed anything");
    }));

  test("a page emptied by its entry's id leaves no fingerprint in the page written from it", () =>
    onStore(async ({ log }) => {
      const page = (body: string, saw: string | null): AnyAction => action("page.write", { title: "Me", body, saw, by: "session", reason: "", cleared: false, meta: {}, model: null });
      const [one, two] = ["I like the heron by the slip.", "I like the gull."];
      const [first, second, third] = [page(one, null), page(two, hashText(one)), page("I like both.", hashText(two))];
      await add(log, first, second, third);
      assert.ok((await log.blank(await idOf(log), [], [first.id])).ok);
      const got = log.readPage(await idOf(log), 0, 10);
      assert.ok(got.ok);
      assert.deepEqual(got.entries.map((e) => (e.action as AnyAction).payload).map((p) => (p === null ? null : (p as { saw: string }).saw)), [null, "", hashText(two)]);
    }));

  test("a computer whose sign-in ran out is waited for no more, and keeps its name until its person takes it off", () =>
    onStore(async ({ log }) => {
      log.register({ computer: "cmp_desk", name: "Desk", level: 1, connection: "con_desk" });
      log.register({ computer: "cmp_attic", name: "Attic", level: 1, connection: "con_attic" });
      log.stillSignedIn(["con_desk"], ["con_desk", "con_attic"]);
      assert.ok(!log.computers().computers.some((c) => c.id === "cmp_attic"));
      assert.equal(log.names().get("con_attic"), "Attic");
      assert.ok(log.rename("con_attic", "Loft"));
      log.stillSignedIn(["con_desk"]);
      assert.equal(log.names().has("con_attic"), false);
      assert.equal(log.names().get("con_desk"), "Desk");
    }));

  test("a thousand pages emptied at once are one look through the pages, not a thousand", () =>
    onStore(async ({ log }) => {
      const bodies = Array.from({ length: 4_000 }, (_, i) => `Page ${String(i)}: ${"the slip, the winch and the boat. ".repeat(12)}`);
      const pages = bodies.map((body, i) => action("page.write", { title: "Me", body, saw: i === 0 ? null : hashText(bodies[i - 1]!), by: "session", reason: "", cleared: false, meta: {}, model: null }));
      for (let i = 0; i < pages.length; i += 200) await add(log, ...pages.slice(i, i + 200));
      const from = performance.now();
      assert.deepEqual(await log.blank(await idOf(log), [], pages.slice(0, 1_000).map((p) => p.id)), { ok: true, blanked: 1_000 });
      const took = performance.now() - from;
      assert.ok(took < 1_500, `${took.toFixed(0)} ms`);
      const page = log.readPage(await idOf(log), 1_000, 2);
      assert.ok(page.ok);
      assert.deepEqual(page.entries.map((e) => (e.action as { payload: { saw: string } }).payload.saw), ["", hashText(bodies[1_000]!)]);
    }));

  test("long texts are applied a few at a time, and others get in between", () =>
    onStore(async ({ log, store }) => {
      const long = (i: number): AnyAction => save(`mem_long${String(i)}`, `Shelf ${String(i)}: ${"the slip, the winch and the boat. ".repeat(900)}`);
      await add(log, ...Array.from({ length: 60 }, (_, i) => long(i)));
      const here = (): number => store.list({ archived: false }).filter((id) => String(id).startsWith("mem_long")).length;
      const seen = [0];
      const done = settle(store).then(() => "done");
      while ((await Promise.race([done, new Promise((r) => setImmediate(r, "on"))])) !== "done") seen.push(here());
      assert.equal(here(), 60);
      assert.ok(seen.some((n) => n > 0 && n <= 10), String(seen));
    }));

  test("after a reset everything goes into the new log a few at a time, and its words leave the old one so too", () =>
    onStore(async ({ log, store }) => {
      for (let i = 0; i < 300; i += 1) store.put({ type: "memory", kind: "fact", body: `Shelf ${String(i)}: ${"the slip, the winch and the boat. ".repeat(500)}` });
      await settle(store);
      const meanwhile = async (work: Promise<unknown>, count: () => number): Promise<number[]> => {
        const seen = [count()];
        const done = work.then(() => "done");
        while ((await Promise.race([done, new Promise((r) => setImmediate(r, "on"))])) !== "done") seen.push(count());
        return seen;
      };
      const inLog = (): number => store.syncRead((t) => t.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM sync_log")!.n)!;
      log.empty();
      const filled = await meanwhile(settle(store), inLog);
      assert.equal(inLog(), 300);
      assert.ok(filled.some((n) => n > 0 && n <= 100), String(filled));
      const emptied = await meanwhile(log.emptyOld(() => new Promise((r) => setImmediate(r)), { all: true }), () => log.withWords());
      assert.equal(log.withWords(), 0);
      assert.ok(emptied.some((n) => n > 0 && n < 300), String(emptied));
    }));

  test("when what many entries waited for comes, they all land in that turn, however many", () =>
    onStore(async ({ log, store }) => {
      for (let i = 0; i < 1_200; i += 200) await add(log, ...Array.from({ length: 200 }, () => action("archive", { id: "mem_late", reason: "owner" })));
      await settle(store);
      const waiting = (): number => store.syncRead((t) => t.waiting().length)!;
      assert.equal(waiting(), 1_200);
      await add(log, save("mem_late", "The boat is on the slip."));
      await settle(store);
      assert.equal(waiting(), 0);
    }));

  test("the id of the online memory itself can't join as a computer", () =>
    onStore(async ({ log, store }) => {
      const mine = store.syncRead((t) => t.computer())!;
      assert.equal(log.register({ computer: mine, name: null, level: 1 }), null);
      assert.deepEqual(log.computers().computers.map((c) => c.id), ["cmp_laptop"]);
      assert.equal(log.computers().account, mine);
    }));
});
