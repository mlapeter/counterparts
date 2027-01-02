/**
 * ERASED WORDS LEAVE THE FILE BESIDE A STORE WHILE BACKUPS READ IT (`side-file.ts`, `clear-file.ts`): through a real
 * server and a real erase, and each limit on a store of its own. A connection that keeps a read open stands in for
 * Litestream; the real one was run by hand (`hosted/NOTES.md`). Invented words only. Hermetic.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

import { holdForRemoval } from "../../src/core/removal-hold.js";
import { openDb } from "../../src/core/store/db.js";
import { REMOVAL_HOLD_MS } from "../../src/core/store/index.js";
import { DATABASE_FILE } from "../../src/core/store/paths.js";
import { Accounts } from "../src/accounts.js";
import { BOUNDS, roundOf, startHelper } from "../src/clear-file.js";
import type { Bounds, Overwritten } from "../src/clear-file.js";
import { LOOK_APART_MS, RESTS_MS, SAY_AFTER_MS, SideFiles } from "../src/side-file.js";
import { tenantDir } from "../src/tenants.js";
import type { AppOptions } from "../src/app.js";
import { bearer, connect, filesAnew, rig } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";
import { tempRoot, tool } from "./helpers.js";

const WORDS = "The heron stands by the slip. ";
const LATER = LOOK_APART_MS + 4_000;
const MINUTE = 60_000;
/** Apple's own SQLite, which Bun uses on a Mac, cuts the file where it begins again, so there is nothing behind that. */
const cutsIt = "Bun" in globalThis && process.platform === "darwin";
const whole = cutsIt ? test.skip : test;

const holds = (file: string): boolean => existsSync(file) && readFileSync(file).includes(WORDS);

/** One overwrite, in a process of its own. */
async function overwrite(file: string, round: string, bounds?: Bounds): Promise<Overwritten> {
  const helper = await startHelper();
  try {
    return await helper.overwrite(file, round, bounds);
  } finally {
    helper.end();
  }
}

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

interface Bench {
  readonly file: string;
  readonly db: ReturnType<typeof openDb>;
  readonly backup: ReturnType<typeof backupOf>;
  readonly accounts: Accounts;
  readonly id: string;
  readonly clock: { at: number };
  readonly faults: string[];
  readonly cleared: string[];
  side(bounds?: Bounds): SideFiles;
}

/** One store's file with a backup reading it, and words in it that were just taken out. */
async function bench(run: (b: Bench) => Promise<void>, much = 400): Promise<void> {
  const { root, remove } = tempRoot("side-file");
  const clock = { at: Date.now() };
  const accounts = new Accounts({ path: join(root, "accounts.sqlite"), now: () => clock.at });
  const file = join(root, "a.sqlite");
  const db = openDb(file, { wal: true });
  try {
    const made = accounts.signUpWithIdentity({ kind: "test", value: "ann" }).storeId!;
    db.exec("CREATE TABLE t (id INTEGER PRIMARY KEY, x TEXT)");
    const backup = backupOf(file);
    db.run("INSERT INTO t (x) VALUES ('kept')");
    db.run("INSERT INTO t (x) VALUES (?)", WORDS.repeat(much));
    db.exec("DELETE FROM t WHERE x <> 'kept'");
    db.exec("VACUUM");
    const faults: string[] = [];
    const cleared: string[] = [];
    const side = (bounds?: Bounds): SideFiles =>
      new SideFiles({
        accounts,
        databaseOf: () => file,
        aside: (_id, fn) => fn(),
        now: () => clock.at,
        onError: (_id, err) => faults.push((err as Error).message),
        onClear: (id) => void cleared.push(id),
        ...(bounds === undefined ? {} : { bounds }),
      });
    await run({ file, db, backup, accounts, id: made, clock, faults, cleared, side });
    assert.equal(db.get("SELECT 1 FROM sqlite_master WHERE name LIKE 'clearing%'"), undefined, "nothing of the large write is in the store");
    assert.equal(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM t WHERE x = 'kept'")!.n, 1);
    backup.close();
  } finally {
    db.close();
    accounts.close();
    remove();
  }
}

/** A real server, and a memory of somebody's erased in it a day after they deleted it, while a backup reads. */
async function served(
  extra: Partial<AppOptions>,
  run: (s: { r: Rig; who: Awaited<ReturnType<typeof connect>>; storeId: string; file: string; backup: ReturnType<typeof backupOf>; clock: { at: number } }) => Promise<void>,
  /** Once the database's own file is new, and before the index's. */
  between: (backup: ReturnType<typeof backupOf>) => void = () => undefined,
): Promise<void> {
  const { root, remove } = tempRoot("side-file-app");
  const clock = { at: Date.now() };
  const r = await rig(root, { now: () => clock.at, ...extra });
  try {
    const who = await connect(r, { email: "ann@example.com" });
    await tool(`${r.origin}/mcp`, "wake", {}, bearer(who.access));
    const storeId = r.app.accounts.liveStoreIds()[0]!;
    const file = join(tenantDir(r.app.tenants.root, storeId), "store", DATABASE_FILE);
    await r.app.tenants.withTenant(storeId, {}, (t, server) =>
      t.serial(async () => {
        const store = server.counterpart.store;
        const id = store.put({ type: "memory", kind: "fact", body: WORDS.repeat(400) });
        assert.equal(holdForRemoval(store, id).ok, true);
      }),
    );
    const backup = backupOf(file);
    clock.at += REMOVAL_HOLD_MS + MINUTE;
    r.app.accounts.noteRemovalDue(storeId, clock.at - 1);
    assert.equal(await r.app.finishDueHolds(), 1);
    await r.app.rewriteFiles();
    between(backup);
    await filesAnew(r.app, storeId, clock);
    await run({ r, who, storeId, file, backup, clock });
  } finally {
    await r.close();
    remove();
  }
}

describe("erased words in the write-ahead file", () => {
  test("a memory deleted in a chat and erased a day later leaves it, in use or not, and no look opens the store", { timeout: 30_000 }, async () => {
    await served({}, async ({ r, who, storeId, file, backup, clock }) => {
      assert.ok(holds(`${file}-wal`), "the erase itself can't");
      await r.app.tenants.close(storeId);
      let looks = 0;
      for (; looks < 8 && r.app.accounts.sideFile(storeId) !== null; looks += 1) {
        // A round about every two looks, as with somebody saving all the time.
        if (looks % 2 === 0) backup.begins();
        clock.at += LATER;
        await r.app.clearSideFiles();
        if (r.app.accounts.sideFile(storeId) !== null) assert.equal(r.app.tenants.isOpen(storeId), false);
      }
      assert.ok(looks <= 4, `${String(looks)} looks`);
      assert.deepEqual([holds(file), holds(`${file}-wal`)], [false, false]);
      await tool(`${r.origin}/mcp`, "wake", {}, bearer(who.access));
      backup.close();
    });
  });

  whole("a call made while its process is slow to start is answered at once; one that never starts is a fault, and nobody waited", { timeout: 60_000 }, async () => {
    let go: (() => void) | null = null;
    let never = true;
    const startClearing = async (): ReturnType<typeof startHelper> => {
      await new Promise<void>((done) => (go = done));
      if (never) throw new Error("didn't start");
      return startHelper();
    };
    await served({ startClearing }, async ({ r, who, storeId, file, backup, clock }) => {
      const call = (): Promise<unknown> => tool(`${r.origin}/mcp`, "wake", {}, bearer(who.access));
      backup.begins();
      // First with the store open, in whose queue a call would wait; then with it closed, and held shut for a look.
      for (const open of [true, false]) {
        never = open;
        clock.at += RESTS_MS[0]! + LATER;
        await r.app.clearSideFiles();
        // What a call saves isn't what it waits for.
        if (open) await call();
        else await r.app.tenants.close(storeId);
        clock.at += LATER;
        go = null;
        let over = false;
        const clearing = r.app.clearSideFiles().finally(() => (over = true));
        for (let i = 0; i < 200 && go === null; i += 1) await new Promise((done) => setTimeout(done, 10));
        assert.ok(go !== null, "it is being started");
        for (let i = 0; i < 3; i += 1) await call();
        assert.equal(over, false, "three calls were answered, and it hasn't begun");
        (go as () => void)();
        assert.equal(await clearing, open ? 0 : 1);
      }
      assert.deepEqual([r.app.accounts.sideFile(storeId), holds(`${file}-wal`)], [null, false]);
      backup.close();
    });
  });

  whole("the file begins again between the two writings anew, and nobody begins it again after: complete all the same", { timeout: 60_000 }, () =>
    served(
      {},
      async ({ r, storeId, file, backup, clock }) => {
        for (let i = 0; i < 3 && r.app.accounts.sideFile(storeId) !== null; i += 1) ((clock.at += LATER), await r.app.clearSideFiles());
        assert.deepEqual([r.app.accounts.sideFile(storeId), holds(file), holds(`${file}-wal`)], [null, false, false]);
        const stage = await r.app.tenants.withTenant(storeId, {}, (_t, server) => Promise.resolve(server.counterpart.store.removalRecord(server.counterpart.store.tombstones().at(-1)!.id).at(-1)?.stage));
        assert.equal(stage, "complete");
        backup.close();
      },
      (backup) => backup.begins(),
    ));

  whole("cleared by a server that stopped before the erase's record said so: the next one's look at every store says it", { timeout: 60_000 }, () =>
    served({}, async ({ r, storeId, file, backup, clock }) => {
      const { accounts } = r.app;
      backup.begins();
      const stopped = new SideFiles({ accounts, databaseOf: () => file, aside: (id, fn) => r.app.tenants.aside(id, fn), now: () => clock.at, onError: (_id, err) => assert.fail(err as Error) });
      for (let i = 0; i < 2; i += 1) ((clock.at += LATER), await stopped.run());
      assert.deepEqual([accounts.sideFile(storeId), holds(`${file}-wal`)], [null, false]);
      const last = (): Promise<string | undefined> =>
        r.app.tenants.withTenant(storeId, {}, (_t, server) => Promise.resolve(server.counterpart.store.removalRecord(server.counterpart.store.tombstones().at(-1)!.id).at(-1)?.stage));
      assert.equal(await last(), "chased");
      // As a start notes a store nothing is owed for (`SideFiles#start`).
      accounts.sideFileOwed(storeId, "", clock.at);
      for (let i = 0; i < 2; i += 1) ((clock.at += LATER), await r.app.clearSideFiles());
      assert.equal(await last(), "complete");
      backup.close();
    }));

  whole("an erase that waits, whose time was lost, in a store nobody opens: found by the first look after a start", { timeout: 60_000 }, () =>
    served({}, async ({ r, storeId, file, backup, clock }) => {
      const { accounts } = r.app;
      await r.app.tenants.close(storeId);
      accounts.setRemovalDue(storeId, null);
      backup.begins();
      // What a start notes, in a server that hasn't looked at it yet.
      accounts.sideFileOwed(storeId, "", clock.at);
      clock.at += LATER;
      await r.app.clearSideFiles();
      assert.equal(accounts.removalDueAt(storeId), clock.at, "given a time again, with the store still shut");
      assert.equal(r.app.tenants.isOpen(storeId), false);
      for (let i = 0; i < 3 && accounts.sideFile(storeId) !== null; i += 1) ((clock.at += LATER), await r.app.clearSideFiles());
      assert.equal(holds(`${file}-wal`), false);
      const stage = await r.app.tenants.withTenant(storeId, {}, (_t, server) => Promise.resolve(server.counterpart.store.removalRecord(server.counterpart.store.tombstones().at(-1)!.id).at(-1)?.stage));
      assert.equal(stage, "complete");
      backup.close();
    }));

  whole("the erase's own record ends once its words have left the file, and not before; another sweep meanwhile doesn't begin the wait anew; a start opens no store that waits for nothing", { timeout: 60_000 }, () =>
    served({}, async ({ r, storeId, file, backup, clock }) => {
      const { accounts } = r.app;
      const last = async (): Promise<string | undefined> => {
        const open = r.app.tenants.isOpen(storeId);
        const stage = await r.app.tenants.withTenant(storeId, {}, (_t, server) => {
          const store = server.counterpart.store;
          return Promise.resolve(store.removalRecord(store.tombstones().at(-1)!.id).at(-1)?.stage);
        });
        if (!open) await r.app.tenants.close(storeId);
        return stage;
      };
      const look = async (): Promise<number> => ((clock.at += LATER), r.app.clearSideFiles());
      const owed = accounts.sideFile(storeId)!;
      assert.equal(await last(), "chased");
      assert.equal(await look(), 0);
      backup.begins();
      await look();
      const due = accounts.removalDueAt(storeId)!;
      assert.ok(due > clock.at, "the sweep comes back for it");
      accounts.noteRemovalDue(storeId, clock.at - 1);
      assert.equal(await r.app.finishDueHolds(), 0);
      assert.deepEqual([accounts.sideFile(storeId)!.round, await last()], [owed.round, "chased"]);
      await r.app.tenants.close(storeId);
      for (let i = 0; i < 3 && accounts.sideFile(storeId) !== null; i += 1) await look();
      assert.equal(holds(`${file}-wal`), false);
      assert.equal(await last(), "complete");
      // Nothing waits any more: the sweep looks once, and then has no reason to come.
      clock.at += 2 * 60 * MINUTE;
      await r.app.finishDueHolds();
      assert.equal(accounts.removalDueAt(storeId), null);
      // A start looks at the store, and opens it for nobody.
      await r.app.tenants.close(storeId);
      accounts.sideFileOwed(storeId, "", clock.at);
      await look();
      await look();
      assert.deepEqual([accounts.sideFile(storeId), r.app.tenants.isOpen(storeId)], [null, false]);
      backup.close();
    }));

  whole("written over only in a round after theirs, that two looks found the same; then said to be clear, once", () =>
    bench(async ({ file, backup, accounts, id, clock, cleared, side }) => {
      const s = side();
      s.owe(id);
      const look = async (): Promise<number> => ((clock.at += LATER), s.run());
      for (let i = 0; i < 3; i += 1) assert.equal(await look(), 0, "as long as it is all still in use");
      backup.begins();
      assert.equal(await look(), 0, "one look is not enough");
      backup.begins();
      assert.equal(await look(), 0, "it began again between the two: they count from there");
      assert.ok(holds(`${file}-wal`));
      const size = statSync(`${file}-wal`).size;
      assert.equal(await s.run(), 0, "nothing is due so soon");
      assert.equal(await look(), 1);
      assert.equal(holds(`${file}-wal`), false);
      assert.ok(statSync(`${file}-wal`).size >= size, "written over, not cut");
      assert.deepEqual([accounts.sideFile(id), cleared], [null, [id]]);
    }));

  whole("a restart forgets nothing, and looks once at a store that nothing was noted for", () =>
    bench(async ({ file, backup, accounts, id, clock, side }) => {
      const before = side();
      before.owe(id);
      backup.begins();
      clock.at += LATER;
      await before.run();
      await before.stop();
      const s = side();
      s.start([id]);
      assert.ok(accounts.sideFile(id)!.round !== "", "the round they were written in is still waited out");
      for (let i = 0; i < 2; i += 1) ((clock.at += LATER), await s.run());
      assert.equal(holds(`${file}-wal`), false);
      await s.stop();
      // An erase by a server that stopped right after it.
      const again = side();
      again.start([id]);
      assert.equal(accounts.sideFile(id)!.round, "");
      for (let i = 0; i < 2; i += 1) ((clock.at += LATER), await again.run());
      assert.equal(accounts.sideFile(id), null);
      await again.stop();
    }));

  test("a file with nothing old in it isn't touched, though it could be emptied: the backup would take a whole new copy", () =>
    bench(async ({ file, db, backup, accounts, id, clock, side }) => {
      backup.close();
      db.get("PRAGMA wal_checkpoint(TRUNCATE)");
      db.run("INSERT INTO not_ours VALUES (1)");
      // Folded before the backup starts, as `wal.ts` leaves it: it reads only the store's own, and keeps nobody from emptying this one.
      db.get("PRAGMA wal_checkpoint(PASSIVE)");
      const started = openDb(file);
      started.exec("BEGIN");
      started.get("SELECT COUNT(*) FROM sqlite_master");
      const before = readFileSync(`${file}-wal`);
      const s = side();
      s.start([id]);
      clock.at += LATER;
      await s.run();
      await s.stop();
      assert.equal(accounts.sideFile(id), null);
      assert.ok(readFileSync(`${file}-wal`).equals(before) && before.length > 0);
      // It could have been, with that read still open.
      assert.equal(db.get<{ busy: number }>("PRAGMA wal_checkpoint(TRUNCATE)")?.busy, 0);
      started.exec("COMMIT");
      started.close();
      Object.assign(backup, { close: () => undefined });
    }));

  whole("another erase while one is owed: its words are waited out too", () =>
    bench(async ({ file, db, backup, id, clock, side }) => {
      const s = side();
      s.owe(id);
      const look = async (): Promise<number> => ((clock.at += LATER), s.run());
      backup.begins();
      await look();
      db.run("INSERT INTO t (x) VALUES (?)", WORDS.repeat(50));
      db.exec("DELETE FROM t WHERE x <> 'kept'");
      s.owe(id);
      for (let i = 0; i < 3; i += 1) assert.equal(await look(), 0);
      backup.begins();
      await look();
      assert.equal(await look(), 1);
      assert.equal(holds(`${file}-wal`), false);
    }));

  whole("what can't be done is said and tried again after a minute, later after longer; words still there after a day are said once a day", () =>
    bench(async ({ file, backup, id, clock, faults, side }) => {
      const s = side({ ...BOUNDS, bytes: 8_192 });
      s.owe(id);
      const look = async (ms = LATER): Promise<number> => ((clock.at += ms), s.run());
      backup.begins();
      await look();
      await look();
      assert.deepEqual(faults, ["more than is done at once"]);
      assert.ok(holds(`${file}-wal`));
      for (const [i, rest] of [...RESTS_MS, RESTS_MS.at(-1)!].entries()) {
        await look(rest - 1);
        await look(0);
        assert.equal(faults.length, i + 1, "not before its rest is over");
        await look(1);
        await look();
        assert.equal(faults.length, i + 2, "tried again");
      }
      assert.ok(holds(`${file}-wal`));
      await look(SAY_AFTER_MS);
      assert.equal(faults.at(-1), "a day after an erase");
      await look();
      await look(RESTS_MS.at(-1));
      assert.equal(faults.filter((f) => f === "a day after an erase").length, 1);
      // With room for it, the next try does it.
      const able = side();
      for (let i = 0; i < 2; i += 1) ((clock.at += RESTS_MS.at(-1)!), await able.run());
      assert.equal(holds(`${file}-wal`), false);
    }));

  whole("not in another round than the one looked at, nor while somebody writes; nobody's save is lost to it, nor does one taken back stop it", () =>
    bench(async ({ file, db, backup }) => {
      backup.begins();
      const round = roundOf(file)!;
      const other = openDb(file);
      other.exec("BEGIN IMMEDIATE");
      other.run("INSERT INTO not_ours VALUES ('saved')");
      assert.deepEqual(await overwrite(file, round), { is: "busy" });
      other.exec("COMMIT");
      backup.begins();
      assert.deepEqual(await overwrite(file, round), { is: "busy" });
      assert.deepEqual(await overwrite(file, roundOf(file)!, { ...BOUNDS, ms: 0 }), { is: "limit" });
      assert.ok(holds(`${file}-wal`));
      // A large write of this round that was taken back leaves pages behind, which are this round's by their mark.
      other.exec("PRAGMA cache_size = 1");
      other.exec("BEGIN IMMEDIATE");
      for (let i = 0; i < 40; i += 1) other.run("INSERT INTO not_ours VALUES (?)", "y".repeat(3_600));
      other.exec("ROLLBACK");
      const clearing = overwrite(file, roundOf(file)!);
      let [saves, done] = [0, false];
      void clearing.finally(() => (done = true));
      while (!done) {
        other.run("INSERT INTO not_ours VALUES ('saved')");
        saves += 1;
        await new Promise((r) => setTimeout(r, 2));
      }
      assert.deepEqual(await clearing, { is: "clear" });
      assert.equal(holds(`${file}-wal`), false);
      assert.equal(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM not_ours WHERE x = 'saved'")!.n, saves + 1);
      other.close();
    }, 20_000));
});
