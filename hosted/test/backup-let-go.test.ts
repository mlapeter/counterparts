/**
 * THE BACKUP LETS GO OF WHAT WAS ERASED, when nobody comes back (`backup.ts#LET_GO_STEPS`). Litestream takes no new
 * snapshot of a database that doesn't change, and so never removes the files an erase left behind: the server makes a
 * store up to three writes that change nothing, an hour under the interval apart, after anything that may have erased.
 *
 * Here: the real app over a temp data root with an injected clock and a stand-in sidecar; a write is seen from outside, by
 * a connection of the test's own (`PRAGMA data_version`). What the real Litestream then does: `hosted/scripts/backup-let-go.ts`.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, renameSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { openDb } from "../../src/core/store/db.js";
import type { Db } from "../../src/core/store/db.js";
import { DATABASE_FILE } from "../../src/core/store/paths.js";
import type { App } from "../src/app.js";
import { LET_GO_EVERY_MS, LET_GO_STEPS, SNAPSHOT_HOURS, SNAPSHOT_KEPT_HOURS } from "../src/backup.js";
import { memoryObjectStore } from "../src/egress.js";
import { EnvKeyWrapper } from "../src/keys.js";
import { tenantDir } from "../src/tenants.js";
import { RECOVERY, tempRoot } from "./helpers.js";
import { Browser, rig, signInByLink } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

const HOUR = 3_600_000;
let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("let-go");
});
afterEach(async () => {
  for (const c of closers.splice(0).reverse()) {
    try {
      await c();
    } catch {
      /* closed */
    }
  }
  tmp.remove();
});

interface Place {
  clock: { at: number };
  start: () => Promise<Rig>;
}
function place(): Place {
  const clock = { at: Date.now() };
  const wrapper = new EnvKeyWrapper(new Map([["v1", randomBytes(32)]]), "v1");
  const objects = memoryObjectStore();
  return {
    clock,
    start: async () => {
      const r = await rig(tmp.root, {
        now: () => clock.at,
        storeClock: () => clock.at,
        // The tests tick by hand.
        finishEveryMs: HOUR,
        backup: { wrapper, sealer: RECOVERY.sealer, objects, bucket: "bkt", endpoint: "https://acct.r2.cloudflarestorage.com", sidecar: { reload: () => undefined, stop: async () => undefined }, tenantDatabases: ["app/app.sqlite"] },
      });
      closers.push(r.close);
      await r.app.start();
      return r;
    },
  };
}

const fileOf = (app: App, id: string): string => join(tenantDir(app.tenants.root, id), "store", DATABASE_FILE);

/** How many times somebody else's commit moved this file, each asked for once. */
function watch(path: string): { moved: () => boolean; db: Db } {
  const db = openDb(path);
  closers.push(() => db.close());
  const version = (): number => db.get<{ data_version: number }>("PRAGMA data_version")!.data_version;
  let last = version();
  return {
    db,
    moved: () => {
      const v = version();
      const did = v !== last;
      last = v;
      return did;
    },
  };
}

/** Everything in a database, as text: a write that changes nothing leaves it as it was. */
const rows = (db: Db): string =>
  JSON.stringify(
    db
      .all<{ name: string; sql: string | null }>("SELECT name, sql FROM sqlite_master ORDER BY name")
      .map((t) => [t, /^CREATE TABLE/.test(t.sql ?? "") ? db.all(`SELECT * FROM "${t.name}"`) : null]),
  );

let n = 0;
const tool = (app: App, storeId: string, name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> =>
  app.tenants.withTenant(storeId, {}, (t, server) =>
    t.serial(async () => ((await server.handle({ jsonrpc: "2.0", id: ++n, method: "tools/call", params: { name, arguments: args } })) as unknown as { result: { structuredContent: Record<string, unknown> } }).result.structuredContent),
  );

async function person(r: Rig, email: string): Promise<{ personId: string; storeId: string }> {
  await signInByLink(r, new Browser(r.origin), email, r.app.accounts.createInvite().code, "/account");
  const personId = r.app.accounts.personByIdentity("email", email)!;
  return { personId, storeId: r.app.accounts.person(personId)!.storeId! };
}

/** One memory saved, and deleted in chat. */
async function savedAndDeleted(app: App, storeId: string): Promise<void> {
  const session = String((await tool(app, storeId, "wake", {}))["session"]);
  const id = String((await tool(app, storeId, "remember", { session, text: "The shed's code is four seven one one.", title: "The shed" }))["id"]);
  await tool(app, storeId, "recall", { session, ids: [id] });
  assert.equal((await tool(app, storeId, "delete_memory", { session, id }))["ok"], true);
}

describe("a store nobody comes back to", () => {
  test("after an erase it gets a write in each of the next snapshot intervals, three in all, across restarts, and nothing takes it for a use", async () => {
    const p = place();
    let r = await p.start();
    const { personId, storeId } = await person(r, "quiet@example.com");
    await savedAndDeleted(r.app, storeId);
    await r.app.tenants.close(storeId);

    // A day on: the app's own timer erases it, and the store closes.
    p.clock.at += 24 * HOUR + 60_000;
    await r.app.letGo();
    assert.equal(await r.app.finishDueHolds(), 1);
    await r.app.tenants.close(storeId);
    const erased = p.clock.at;

    const file = fileOf(r.app, storeId);
    const seen = watch(file);
    const before = rows(seen.db);
    const lastSeen = r.app.accounts.lastSeenOn(personId);
    const audits = (app: App): number => openCount(app, "audit");
    const auditsBefore = audits(r.app);
    const writes: number[] = [];
    // Ten minutes at a time for four days, with a restart in the middle of it.
    for (let i = 1; i <= 4 * 24 * 6; i++) {
      p.clock.at = erased + i * 600_000;
      if (i === 100) {
        await r.close();
        r = await p.start();
      }
      await r.app.letGo();
      assert.equal(r.app.tenants.isOpen(storeId), false, "the store is never opened for it");
      if (seen.moved()) writes.push((p.clock.at - erased) / HOUR);
    }
    // Every snapshot interval after the erase has one, whatever moment of an interval the erase fell on.
    assert.equal(writes.length, LET_GO_STEPS, `writes at ${writes.join(", ")} h`);
    const gaps = writes.map((at, i) => at - (writes[i - 1] ?? 0));
    assert.ok(gaps.every((g) => g < SNAPSHOT_HOURS), `never a whole interval without one: ${writes.join(", ")} h`);

    assert.equal(rows(seen.db), before, "not a row, a day lived or a night owed is different");
    assert.equal(r.app.accounts.lastSeenOn(personId), lastSeen);
    assert.equal(audits(r.app), auditsBefore);
  });

  test("an erase long after the store was opened still gets its writes: a store that stays open is counted as in use", async () => {
    const p = place();
    const r = await p.start();
    const { storeId } = await person(r, "long@example.com");
    await savedAndDeleted(r.app, storeId);
    for (let i = 0; i < 3 * 24 * 6; i++) {
      p.clock.at += 600_000;
      await r.app.letGo();
    }
    assert.equal(r.app.tenants.isOpen(storeId), true);
    await r.app.tenants.close(storeId);
    assert.equal(r.app.accounts.letGoOwed(storeId)!.owed, LET_GO_STEPS);
  });

  test("what a build from before this erased, and what was erased while the server was stopped, get the same, once", async () => {
    const p = place();
    let r = await p.start();
    const { storeId } = await person(r, "before@example.com");
    await savedAndDeleted(r.app, storeId);
    await r.app.tenants.close(storeId);
    const accounts = openDb(join(tmp.root, "data", "control", "accounts.sqlite"));
    closers.push(() => accounts.close());
    await r.close();
    // As that build left it: no row, and no table either.
    accounts.exec("DROP TABLE backup_let_go");
    const file = fileOf(r.app, storeId);

    r = await p.start();
    const seen = watch(file);
    await r.app.letGo();
    assert.equal(seen.moved(), true, "the first at the first tick");
    const run = async (hours: number): Promise<number> => {
      let count = 0;
      for (let i = 0; i < hours * 6; i++) {
        p.clock.at += 600_000;
        await r.app.letGo();
        if (seen.moved()) count += 1;
      }
      return count;
    };
    assert.equal(await run(72), LET_GO_STEPS - 1);
    await r.close();
    r = await p.start();
    assert.equal(await run(72), 0, "a restart alone owes nothing more");

    // Something else wrote to it while the server was stopped (the clock here runs ahead of the disk's: put it back).
    await r.close();
    p.clock.at = Date.now();
    accounts.run("UPDATE backup_let_go SET owed = 0, next_at = ?", p.clock.at - 24 * HOUR);
    const other = openDb(file);
    other.run("DELETE FROM meta WHERE key = 'no such key'");
    other.exec("CREATE TABLE IF NOT EXISTS let_go_test (x); DROP TABLE let_go_test");
    other.close();
    r = await p.start();
    seen.moved();
    assert.equal(await run(72), LET_GO_STEPS);
  });
});

describe("a deploy", () => {
  test("owes nothing to a store nobody used: Litestream moves its file's time as it stops, which is no change", async () => {
    const wrapper = new EnvKeyWrapper(new Map([["v1", randomBytes(32)]]), "v1");
    const objects = memoryObjectStore();
    let file = "";
    const start = async (): Promise<Rig> => {
      const stop = async (): Promise<void> => {
        if (file !== "") utimesSync(file, new Date(), new Date());
      };
      const r = await rig(tmp.root, { finishEveryMs: HOUR, backup: { wrapper, sealer: RECOVERY.sealer, objects, bucket: "bkt", endpoint: "https://acct.r2.cloudflarestorage.com", sidecar: { reload: () => undefined, stop } } });
      closers.push(r.close);
      await r.app.start();
      return r;
    };
    let r = await start();
    const { storeId } = await person(r, "idle@example.com");
    await savedAndDeleted(r.app, storeId);
    await r.app.tenants.close(storeId);
    file = fileOf(r.app, storeId);
    const accounts = openDb(join(tmp.root, "data", "control", "accounts.sqlite"));
    closers.push(() => accounts.close());
    // Its writes made, a day ago.
    accounts.run("UPDATE backup_let_go SET owed = 0, next_at = ?", Date.now() - 24 * HOUR);
    for (let i = 0; i < 2; i++) {
      await r.close();
      r = await start();
      assert.equal(r.app.accounts.letGoOwed(storeId)!.owed, 0);
    }
  });
});

describe("the snapshots' two numbers", () => {
  test("a snapshot is kept under two whole intervals, with room, so what it holds never waits a third; and over one, so there is always one to go back to", () => {
    assert.ok(SNAPSHOT_KEPT_HOURS <= 2 * SNAPSHOT_HOURS - 1);
    assert.ok(SNAPSHOT_KEPT_HOURS > SNAPSHOT_HOURS);
    // To the first snapshot after an erase, and two more: then the files from before it go.
    const gone = 3 * SNAPSHOT_HOURS;
    assert.ok(gone <= 24 - 4, "the account email: within 24 hours, with room for the upload");
    assert.ok(24 + gone <= 48 - 4, "a chat's delete, its day of waiting included: within about two days");
  });
});

describe("what the write never touches", () => {
  test("a missing database is not made, a store set to be deleted and one being replaced wait, and the host's own database beside a store gets one too", async () => {
    const p = place();
    const r = await p.start();
    const { personId, storeId } = await person(r, "still@example.com");
    await savedAndDeleted(r.app, storeId);
    await r.app.tenants.close(storeId);
    const dir = tenantDir(r.app.tenants.root, storeId);
    mkdirSync(join(dir, "app"));
    const hostFile = join(dir, "app", "app.sqlite");
    const made = openDb(hostFile, { wal: true });
    made.exec("CREATE TABLE t (x); PRAGMA user_version = 7");
    made.close();
    const host = watch(hostFile);
    const file = fileOf(r.app, storeId);

    p.clock.at += LET_GO_EVERY_MS;
    renameSync(file, `${file}.away`);
    for (const side of ["-wal", "-shm"]) if (existsSync(`${file}${side}`)) renameSync(`${file}${side}`, `${file}.away${side}`);
    assert.equal(await r.app.letGo(), 0);
    assert.equal(existsSync(file), false, "an empty database would be streamed over the backup");
    for (const side of ["", "-wal", "-shm"]) if (existsSync(`${file}.away${side}`)) renameSync(`${file}.away${side}`, `${file}${side}`);

    await r.app.backups!.pauseStore(storeId);
    assert.equal(await r.app.letGo(), 0);
    await r.app.backups!.resumeStore(storeId);

    await r.app.scheduleDelete(personId);
    assert.equal(await r.app.letGo(), 0);
    assert.equal(r.app.keepAccount(personId), true);

    const seen = watch(file);
    // A worker holding the store: later, not lost.
    seen.db.exec("BEGIN IMMEDIATE");
    assert.equal(await r.app.letGo(), 0);
    seen.db.exec("ROLLBACK");
    assert.equal(r.app.accounts.letGoOwed(storeId)!.owed, LET_GO_STEPS);
    assert.equal(await r.app.letGo(), 1);
    assert.equal(seen.moved(), true);
    assert.equal(host.moved(), true);
    assert.equal(host.db.get<{ user_version: number }>("PRAGMA user_version")!.user_version, 7, "its own number is as it was");
    assert.equal(await r.app.letGo(), 0, "once per step");
  });
});

/** Rows in one table of the accounts database, read from outside. */
function openCount(app: App, table: string): number {
  const db = openDb(join(app.tenants.root, "..", "control", "accounts.sqlite"));
  try {
    return db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`)!.n;
  } finally {
    db.close();
  }
}
