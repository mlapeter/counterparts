/**
 * A MOVE-IN INTO AN ONLINE MEMORY THAT HAS BEEN LIVED IN (sync, 2027-01-01):
 * the two are put together. The real path both ways: a local store written
 * through its memory server, `export --move-up`'s own function, the account
 * page's upload, and the online side written and read through `/mcp`.
 *
 * Hermetic: a temp data root per test, removed after; no network, no live
 * store. Invented text only.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";

import { run } from "../../src/adapters/cli/commands.js";
import { moveUpExport } from "../../src/adapters/cli/move-up.js";
import { sweepHeldRemovals } from "../../src/adapters/cli/removal.js";
import { holdForRemoval } from "../../src/core/removal-hold.js";
import { openServer } from "../../src/adapters/mcp/index.js";
import { scriptArgs } from "../../src/adapters/runtime.js";
import type { McpServer } from "../../src/adapters/mcp/index.js";
import { DATABASE_FILE, Store, vacuumInto } from "../../src/core/store/index.js";
import { openDb } from "../../src/core/store/db.js";
import { importCommand } from "../src/main.js";
import { MOVE_IN_DOING, MOVE_IN_WORDS, MoveIn, mergeLimitMs } from "../src/move-in.js";
import type { MoveInResult } from "../src/move-in.js";
import { BEFORE_MERGE, BEFORE_MERGE_MS, MAY_DIFFER, beforeOf, changedSince, copyBefore, keepFirst, sweepBefore } from "../src/move-in-merge.js";
import { MOVE_IN_SCRIPT } from "../src/pages.js";
import { tenantDir } from "../src/tenants.js";
import { tempRoot, tool } from "./helpers.js";
import { bearer, connect, csrfOf, rig } from "./oauth-rig.js";
import type { Browser, Rig } from "./oauth-rig.js";

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("sync-c");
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

/** A memory kept on a computer. */
class Laptop {
  readonly dir = join(tmp.root, "laptop", "store");
  readonly server: McpServer;
  private n = 0;
  readonly files: string[] = [];
  /** `off`: how far its clock is from right, in ms. */
  constructor(off = 0) {
    this.server = openServer({ dir: this.dir, host: "claude-code", env: {}, scopesFile: join(tmp.root, "laptop", "scopes.json"), lifecycle: { spawner: () => ({ pid: 4242 }) }, manifestVersion: () => null, ...(off === 0 ? {} : { storeNow: () => Date.now() + off }) });
    closers.push(() => this.server.counterpart.close());
  }
  async remember(args: Record<string, unknown>): Promise<string> {
    const r = (await this.server.call("remember", { session: "s1", ...args })).structuredContent as Record<string, unknown>;
    return String(r["id"]);
  }
  /** A chat's delete: hidden now, erased in a day. */
  async remove(id: string): Promise<void> {
    await this.server.call("recall", { session: "s1", handle: id });
    const r = (await this.server.call("remember", { session: "s1", remove: { id } })).structuredContent;
    assert.notEqual(this.server.counterpart.store.holdState(id), null, JSON.stringify(r));
  }
  async exported(): Promise<Buffer> {
    const store = Store.open({ dir: this.dir, observer: true });
    try {
      const r = await moveUpExport(store, { file: join(tmp.root, "up", `mine-${String((this.n += 1))}`), version: "0.0.1" });
      assert.equal(r.reason, "");
      this.files.push(r.file);
      return readFileSync(r.file);
    } finally {
      store.close();
    }
  }
}

class Online {
  readonly r: Rig;
  readonly browser: Browser;
  readonly access: string;
  readonly personId: string;
  readonly storeId: string;
  private session = "";
  private constructor(r: Rig, c: { browser: Browser; access: string }) {
    this.r = r;
    [this.browser, this.access] = [c.browser, c.access];
    this.personId = r.app.accounts.sessionPerson([...c.browser.jar].find(([k]) => k.startsWith("cp_session|"))?.[1].v ?? null)!;
    this.storeId = r.app.accounts.person(this.personId)!.storeId!;
  }
  static async open(sync = true): Promise<Online> {
    const r = await rig(tmp.root, { moveIn: true, sync });
    closers.push(() => r.close());
    return new Online(r, await connect(r, { email: "owner@example.com", invite: r.app.accounts.createInvite().code }));
  }
  get tenant(): string {
    return tenantDir(this.r.app.tenants.root, this.storeId);
  }
  get db(): string {
    return join(this.tenant, "store", DATABASE_FILE);
  }
  async call(name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
    const mcp = `${this.r.origin}/mcp`;
    if (this.session === "") this.session = String((await tool(mcp, "wake", {}, bearer(this.access)))["session"]);
    return tool(mcp, name, { session: this.session, ...args }, bearer(this.access));
  }
  async remember(args: Record<string, unknown>): Promise<string> {
    return String((await this.call("remember", args))["id"]);
  }
  async recall(question: string): Promise<string> {
    return JSON.stringify(await this.call("recall", { question, mode: "facts" }));
  }
  /** Through the account page with hosted's sync on, the person having pressed "Put the two together". */
  async bring(file: Buffer): Promise<{ status: number; body: Record<string, unknown> }> {
    return this.byPage(file, { "x-put-together": "1" });
  }
  async byPage(file: Buffer, more: Record<string, string> = {}): Promise<{ status: number; body: Record<string, unknown> }> {
    const token = csrfOf(await (await this.browser.go("/account")).text());
    const res = await this.browser.go("/account/import", { method: "POST", headers: { origin: this.r.origin, "content-type": "application/octet-stream", "x-csrf-token": token, ...more }, body: new Uint8Array(file) });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  }
  /** The same door with no page in front, for what the page has no button for yet. */
  door(opts: { merging?: boolean; mergeTimeoutMs?: number; now?: () => number; quota?: number } = {}): MoveIn {
    return new MoveIn({ dataRoot: join(tmp.root, "data"), accounts: this.r.app.accounts, tenants: this.r.app.tenants, backups: null, defaultQuota: opts.quota ?? 100 * 1024 * 1024, freeBytes: () => 1e12, merging: true, ...opts });
  }
  async rows(): Promise<{ said: string[]; live: number }> {
    await this.r.app.tenants.close(this.storeId);
    const db = openDb(this.db);
    try {
      return {
        said: db.all<{ b: string }>("SELECT body AS b FROM memories UNION SELECT body FROM versions").map((x) => x.b).sort(),
        live: db.get<{ n: number }>("SELECT COUNT(*) AS n FROM memories WHERE type = 'memory' AND archived = 0")!.n,
      };
    } finally {
      db.close();
    }
  }
}
const sha = (p: string): string => createHash("sha256").update(readFileSync(p)).digest("hex");
async function* bytes(b: Buffer): AsyncGenerator<Buffer> {
  yield b;
}

const KEY = "The spare key is with the neighbour at number nine.";
async function twoLives(sync = true, off = 0): Promise<{ laptop: Laptop; online: Online; kiln: string; choir: string }> {
  const laptop = new Laptop(off);
  const online = await Online.open(sync);
  const kiln = await laptop.remember({ title: "The kiln flue", text: "The glaze kiln needs a new flue; the landlord said yes in writing." });
  await laptop.remember({ title: "Spare key", text: KEY });
  const choir = await online.remember({ title: "Choir on Thursdays", text: "Choir practice moved to Thursdays at the old library." });
  await online.remember({ title: "Where the spare key is", text: KEY });
  return { laptop, online, kiln, choir };
}

describe("a memory brought into an online one that has been lived in", () => {
  test("both are there after, the one in both is there once, and the computer's own is untouched", async () => {
    const { laptop, online, kiln, choir } = await twoLives();
    const was = await online.rows();
    const file = await laptop.exported();
    const local = sha(join(laptop.dir, DATABASE_FILE));
    const res = await online.bring(file);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.ok((await online.recall("glaze kiln flue landlord")).includes(kiln));
    assert.ok((await online.recall("choir practice library")).includes(choir));
    const now = await online.rows();
    assert.deepEqual(was.said.filter((w) => !now.said.includes(w)), []);
    assert.equal(now.live, was.live + 1, "the kiln; the key was in both");
    assert.equal(sha(join(laptop.dir, DATABASE_FILE)), local);
    // Sync is as it was: off, and none of the words kept beside the memories.
    const db = openDb(online.db);
    try {
      assert.equal(db.get("SELECT 1 AS x FROM sync_state WHERE key IN ('on', 'computer', 'log', 'cursor')"), undefined);
      assert.equal(db.get<{ n: number }>("SELECT (SELECT COUNT(*) FROM sync_queue) + (SELECT COUNT(*) FROM sync_aside) AS n")!.n, 0);
    } finally {
      db.close();
    }
  });

  test("the same file again, or a fresh one from the same computer, adds only what is new", async () => {
    const { laptop, online } = await twoLives();
    const file = await laptop.exported();
    await online.bring(file);
    const once = await online.rows();
    assert.equal((await online.bring(file)).status, 200);
    assert.deepEqual(await online.rows(), once);
    await laptop.remember({ title: "New bicycle", text: "Bought a green touring bicycle from the shop by the canal." });
    await online.bring(await laptop.exported());
    assert.equal((await online.rows()).live, once.live + 1);
  });

  test("a memory's folder and a handoff come under the folder they had, and no made-up address stays", async () => {
    const { laptop, online } = await twoLives();
    const store = laptop.server.counterpart.store;
    const NEXT = "Next: test the draught; the collar is on.";
    const inFolder = openServer({ dir: laptop.dir, session: "sess_kiln", scope: "/work/kiln", env: {}, scopesFile: join(tmp.root, "laptop", "scopes.json") });
    await inFolder.call("session_end", { handoff: "Next: refit the flue collar." });
    await inFolder.call("session_end", { handoff: NEXT });
    const filed = String((await inFolder.call("remember", { title: "Collar size", text: "The flue collar is six inches across." })).structuredContent["id"]);
    inFolder.counterpart.close();
    const first = store.list().find((id) => store.row(id)?.body === NEXT)!;
    const scope = (JSON.parse(String(store.row(first)?.meta)) as { scope: string }).scope;
    assert.ok(scope.startsWith("/"));
    const res = await online.bring(await laptop.exported());
    assert.equal(res.status, 200, JSON.stringify(res.body));
    await online.r.app.tenants.close(online.storeId);
    const there = Store.open({ dir: join(online.tenant, "store"), observer: true });
    try {
      assert.equal(there.row(first)?.body, NEXT);
      assert.equal((JSON.parse(String(there.row(first)?.meta)) as Record<string, unknown>)["scope"], scope);
      assert.equal(there.row(filed)?.origin_scope, store.row(filed)?.origin_scope);
      assert.equal(there.row(filed)?.origin_scope, scope);
      const db = openDb(online.db);
      try {
        for (const t of ["memories", "versions", "sync_folders", "sync_state"]) assert.ok(!JSON.stringify(db.all(`SELECT * FROM ${t}`)).includes("same-person.invalid"), t);
      } finally {
        db.close();
      }
    } finally {
      there.close();
    }
  });

  test("a handoff comes from a folder where nothing else was ever saved", async () => {
    const { laptop, online } = await twoLives();
    const NEXT = "Next: ask the quarry for the smaller stones before Friday.";
    const quarry = openServer({ dir: laptop.dir, session: "sess_quarry", scope: join(tmp.root, "quarry"), host: "claude-code", env: {}, scopesFile: join(tmp.root, "laptop", "scopes.json"), lifecycle: { spawner: () => ({ pid: 4242 }) }, manifestVersion: () => null });
    const r = (await quarry.call("session_end", { handoff: NEXT, noDeposits: "nothing new" })).structuredContent;
    quarry.counterpart.close();
    assert.equal((r["handoff"] as { written: boolean }).written, true, JSON.stringify(r));
    const res = await online.bring(await laptop.exported());
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(/couldn't be brought/.test(JSON.stringify(res.body)), false, JSON.stringify(res.body));
    assert.ok((await online.rows()).said.includes(NEXT));
  });

  test("two pages and two nights on one date: both nights are there, the later page stands, and the other is in its history", async () => {
    const { laptop, online } = await twoLives();
    const night = (store: Store, n: string): void => {
      store.openDream({ id: `drm_${n.repeat(12)}`, day: store.livedDay(), date: "2026-12-01", shown: [] });
      store.updateDream(`drm_${n.repeat(12)}`, { state: "journaled", title: `A night of ${n}`, journal: `The pond was still, over at ${n}.` });
    };
    const page = async (dir: string, body: string): Promise<void> => {
      const s = openServer({ dir, session: "sess_page", scope: "/work/kiln", env: {}, scopesFile: join(tmp.root, "laptop", "scopes.json") });
      await s.call("self_page", {});
      const r = (await s.call("self_page", { body, reason: "kept up" })).structuredContent as Record<string, unknown>;
      assert.equal(r["stored"], true, JSON.stringify(r));
      s.counterpart.close();
    };
    await page(laptop.dir, "I keep the garden notes.");
    night(laptop.server.counterpart.store, "a");
    await online.r.app.tenants.close(online.storeId);
    await page(join(online.tenant, "store"), "I keep the kitchen accounts.");
    const own = Store.open({ dir: join(online.tenant, "store") });
    night(own, "b");
    own.close();
    const res = await online.bring(await laptop.exported());
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.ok(!String(res.body["words"]).includes("couldn't be brought"), String(res.body["words"]));
    await online.r.app.tenants.close(online.storeId);
    const s = openServer({ dir: join(online.tenant, "store"), session: "sess_look", scope: "/work/kiln", env: {}, scopesFile: join(tmp.root, "laptop", "scopes.json") });
    try {
      assert.deepEqual(s.counterpart.store.dreams({ limit: 9 }).map((d) => d.title).sort(), ["A night of a", "A night of b"]);
      assert.equal(s.counterpart.self.page()?.body, "I keep the kitchen accounts.");
      assert.ok(s.counterpart.self.pageVersions().some((v) => v.body === "I keep the garden notes."));
    } finally {
      s.counterpart.close();
    }
  });

  test("stopped part way, nothing has changed, and sending it again does the whole of it", async () => {
    const { laptop, online, kiln } = await twoLives();
    const file = await laptop.exported();
    await online.r.app.tenants.close(online.storeId);
    const was = sha(online.db);
    // Killed at the start, somewhere in the middle, and near the end of putting the two together.
    for (const mergeTimeoutMs of [1, 120, 300]) {
      const r = await online.door({ mergeTimeoutMs }).take(online.personId, bytes(file), file.length, { together: true });
      if (r.ok) {
        assert.ok(mergeTimeoutMs > 1);
        break;
      }
      assert.equal(r.why, "merge:timeout");
      assert.equal(r.words, MOVE_IN_WORDS.tooLong);
      assert.equal(sha(online.db), was);
      assert.equal(existsSync(join(online.tenant, BEFORE_MERGE)), false);
    }
    assert.equal((await online.bring(file)).status, 200);
    assert.ok((await online.recall("glaze kiln flue landlord")).includes(kiln));
  });

  test("bigger together than the account's limit: refused in words, and nothing has changed", async () => {
    const { laptop, online } = await twoLives();
    const file = await laptop.exported();
    await online.r.app.tenants.close(online.storeId);
    const was = sha(online.db);
    const quota = statSync(online.db).size - 1;
    const door = online.door({ quota });
    const r = await door.take(online.personId, bytes(file), file.length, { together: true });
    assert.equal(r.ok, false);
    assert.ok(!r.ok && r.status === 413 && [MOVE_IN_WORDS.tooBig(quota), MOVE_IN_WORDS.tooBigTogether(quota)].includes(r.words), JSON.stringify(r));
    assert.equal(sha(online.db), was);
  });
});

describe("the online memory stays in use while the two are put together", () => {
  /** Done through a door of its own, `meanwhile` called at each thing it says it is doing, as it starts on it. */
  async function watched(online: Online, go: (door: MoveIn) => Promise<MoveInResult>, meanwhile: (doing: string, scratch: string[]) => Promise<void> | void): Promise<{ r: MoveInResult; said: string[]; again: number }> {
    const door = online.door();
    const said: string[] = [];
    let going = true;
    const all = go(door).finally(() => (going = false));
    const root = join(tmp.root, "data", "scratch");
    while (going) {
      const doing = door.doing(online.personId);
      if (doing !== null && doing !== said.at(-1)) {
        said.push(doing);
        const mine = existsSync(root) ? readdirSync(root).filter((n) => n.startsWith("import-")) : [];
        await meanwhile(doing, mine.flatMap((n) => readdirSync(join(root, n))));
      }
      await new Promise((ok) => setTimeout(ok, 2));
    }
    const control = openDb(join(tmp.root, "data", "control", "accounts.sqlite"));
    const again = control.get<{ n: number }>("SELECT COUNT(*) AS n FROM audit WHERE action = 'store.import.again'")!.n;
    control.close();
    return { r: await all, said, again };
  }
  const RAIN = "It rained on the allotment all Saturday.";
  /** The store has been copied, and what is done from now on is not in the copy. */
  const copied = async (): Promise<void> => {
    const root = join(tmp.root, "data", "scratch");
    for (let n = 0; n < 5000; n += 1) {
      if (readdirSync(root).some((d) => d.startsWith("import-") && existsSync(join(root, d, "merged", DATABASE_FILE)))) return;
      await new Promise((ok) => setTimeout(ok, 1));
    }
    assert.fail("no copy was made");
  };

  test("questions are answered all the while, and it is done the first time", async () => {
    const { laptop, online, kiln, choir } = await twoLives();
    const file = await laptop.exported();
    let answered = "";
    const { r, said, again } = await watched(online, (d) => d.take(online.personId, bytes(file), file.length, { together: true }), async (doing) => {
      if (doing !== MOVE_IN_DOING.together) return;
      await copied();
      answered = await online.recall("choir practice library");
      await tool(`${online.r.origin}/mcp`, "wake", {}, bearer(online.access));
      // What the backup beside it writes, with nobody there.
      const db = openDb(online.db);
      db.exec("CREATE TABLE IF NOT EXISTS _litestream_seq (id INTEGER PRIMARY KEY, seq INTEGER)");
      db.exec("INSERT INTO _litestream_seq (id, seq) VALUES (1, 1) ON CONFLICT (id) DO UPDATE SET seq = seq + 1");
      db.close();
    });
    assert.ok(r.ok, JSON.stringify(r));
    assert.ok(answered.includes(choir));
    assert.equal(again, 0);
    assert.deepEqual(said, [MOVE_IN_DOING.checking, MOVE_IN_DOING.together, MOVE_IN_DOING.swapping]);
    assert.ok((await online.recall("glaze kiln flue landlord")).includes(kiln));
  });

  test("something saved meanwhile is never lost: it is done again with it, and what the first try made is gone at once", async () => {
    const { laptop, online, kiln } = await twoLives();
    const file = await laptop.exported();
    let rain = "";
    const { r, again } = await watched(online, (d) => d.take(online.personId, bytes(file), file.length, { together: true }), async (doing, scratch) => {
      if (doing === MOVE_IN_DOING.together) {
        await copied();
        rain = await online.remember({ title: "Rain", text: RAIN });
      }
      if (doing === MOVE_IN_DOING.again) assert.deepEqual(scratch.filter((n) => /^(?:merged|other|as-copied\.sqlite)$/.test(n)), []);
    });
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal(again, 1);
    for (const [q, id] of [["rained allotment Saturday", rain], ["glaze kiln flue landlord", kiln]] as const) assert.ok((await online.recall(q)).includes(id));
  });

  test("something erased meanwhile stays erased, and its words are in nothing kept", async () => {
    const { laptop, online } = await twoLives();
    const rain = await online.remember({ title: "Rain", text: RAIN });
    const file = await laptop.exported();
    const { r, again } = await watched(online, (d) => d.take(online.personId, bytes(file), file.length, { together: true }), async (doing) => {
      if (doing !== MOVE_IN_DOING.together) return;
      await copied();
      await online.r.app.tenants.withTenant(online.storeId, {}, async (_t, server) => {
        const store = server.counterpart.store;
        assert.equal(holdForRemoval(store, rain, { actor: "chat" }).ok, true);
        assert.deepEqual(sweepHeldRemovals(store, { now: Date.now() + BEFORE_MERGE_MS + 60_000 }).failed, []);
        assert.equal(store.isErased(rain), true);
      });
    });
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal(again, 1);
    await online.r.app.tenants.close(online.storeId);
    for (const db of [online.db, join(online.tenant, BEFORE_MERGE, DATABASE_FILE)]) assert.equal(readFileSync(db).includes("rained on the allotment"), false, db);
  });

  test("a memory that keeps changing: after two tries it is shut for it, it says so, and nothing said meanwhile is lost", async () => {
    const { laptop, online, kiln } = await twoLives();
    const file = await laptop.exported();
    const saved: string[] = [];
    const { r, said, again } = await watched(online, (d) => d.take(online.personId, bytes(file), file.length, { together: true }), async (doing) => {
      if (doing !== MOVE_IN_DOING.together && doing !== MOVE_IN_DOING.again) return;
      await copied();
      saved.push(await online.remember({ title: `Rain ${String(saved.length)}`, text: `${RAIN} Week ${String(saved.length)}.` }));
    });
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal(again, 2);
    assert.equal(said.at(-1), MOVE_IN_DOING.shut(1));
    assert.equal(saved.length, 2);
    for (const id of [...saved, kiln]) assert.ok(JSON.stringify(await online.call("recall", { handle: id })).includes(id));
  });

  test("the way back is made the same way, and keeps what is said while it is", async () => {
    const { laptop, online, kiln } = await twoLives();
    assert.equal((await online.bring(await laptop.exported())).status, 200);
    let rain = "";
    const { r, again } = await watched(online, (d) => d.undo(online.personId), async (doing) => {
      if (doing === MOVE_IN_DOING.together) {
        await copied();
        rain = await online.remember({ title: "Rain", text: RAIN });
      }
    });
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal(again, 1);
    assert.ok((await online.recall("rained allotment Saturday")).includes(rain));
    assert.ok(!(await online.recall("glaze kiln flue landlord")).includes(kiln));
  });

  test("the account page is told what is being done with the person's own file, and nobody else is", async () => {
    const { laptop, online } = await twoLives();
    const file = await laptop.exported();
    const other = await connect(online.r, { email: "other@example.com", invite: online.r.app.accounts.createInvite().code });
    const doing = async (b: Browser): Promise<unknown> => {
      const res = await b.go("/account/import/doing");
      assert.deepEqual([res.status, res.headers.get("cache-control")], [200, "no-store"]);
      return ((await res.json()) as { words: unknown }).words;
    };
    assert.equal(await doing(online.browser), null);
    let going = true;
    const all = online.bring(file).finally(() => (going = false));
    const said = new Set<unknown>();
    while (going) {
      const [mine, theirs] = [await doing(online.browser), await doing(other.browser)];
      assert.equal(theirs, null);
      if (mine !== null) said.add(mine);
    }
    assert.equal((await all).status, 200);
    assert.ok(said.has(MOVE_IN_DOING.together), JSON.stringify([...said]));
    for (const w of said) assert.ok(Object.values(MOVE_IN_DOING).includes(w as never), String(w));
    assert.equal(await doing(online.browser), null);
    const out = await fetch(`${online.r.origin}/account/import/doing`);
    assert.deepEqual([out.status, await out.json()], [401, {}]);
  });

  test("with move-ins off there is no such address", async () => {
    const r = await rig(tmp.root, { sync: true });
    closers.push(() => r.close());
    const c = await connect(r, { email: "owner@example.com", invite: r.app.accounts.createInvite().code });
    const [a, b] = [await c.browser.go("/account/import/doing"), await c.browser.go("/account/import/no-such")];
    assert.deepEqual([a.status, b.status], [404, 404]);
  });

  test("the page's script asks while the file is being worked on, one question at a time, and stops at the answer", () => {
    interface El {
      textContent: string;
      files: unknown[];
      on: Record<string, (e: unknown) => void>;
    }
    const el = (): El & Record<string, unknown> => {
      const e: El & Record<string, unknown> = { textContent: "", files: [], on: {}, getAttribute: () => "t", addEventListener: (n: string, f: (x: unknown) => void) => void (e.on[n] = f), querySelector: (q: string) => (q === "button" ? button : input) };
      return e;
    };
    const [form, button, input, said] = [el(), el(), el(), el()];
    input.files = [{}];
    const sent: Record<string, unknown>[] = [];
    class Xhr {
      upload: Record<string, () => void> = {};
      open(method: string, path: string): void {
        Object.assign(this, { method, path });
      }
      setRequestHeader(): void {}
      send(): void {
        sent.push(this as never);
      }
    }
    let tick: (() => void) | null = null;
    new Function("document", "XMLHttpRequest", "setInterval", "clearInterval", MOVE_IN_SCRIPT)(
      { getElementById: (id: string) => ({ "cp-move-in": form, "cp-move-in-said": said })[id] ?? null, createElement: el }, Xhr, (f: () => void) => ((tick = f), 1), () => (tick = null),
    );
    const now = (): (() => void) | null => tick;
    form.on["submit"]!({ preventDefault: () => undefined });
    const up = sent[0] as { upload: { onload: () => void }; onload: () => void; onerror: () => void; responseText: string };
    assert.equal(now(), null, "not while it is still being sent");
    up.upload.onload();
    now()!();
    now()!();
    assert.deepEqual(sent.slice(1).map((x) => x["path"]), ["/account/import/doing"]);
    const answer = (x: Record<string, unknown>, status: number, body: string): void => {
      Object.assign(x, { status, responseText: body });
      (x["onloadend"] as () => void)();
    };
    answer(sent[1]!, 200, JSON.stringify({ words: MOVE_IN_DOING.together }));
    assert.equal(said.textContent, MOVE_IN_DOING.together);
    now()!();
    answer(sent[2]!, 503, "not json");
    assert.equal(said.textContent, MOVE_IN_DOING.together, "a question that fails changes nothing");
    now()!();
    up.responseText = JSON.stringify({ ok: true, words: "Done." });
    up.onload();
    answer(sent[3]!, 200, JSON.stringify({ words: MOVE_IN_DOING.swapping }));
    assert.deepEqual([said.textContent, now()], ["Done.", null]);
    // Cut off after the file arrived, it may be going on: nothing is claimed.
    form.on["submit"]!({ preventDefault: () => undefined });
    const again = sent.at(-1) as typeof up;
    again.upload.onload();
    again.onerror();
    assert.ok(!said.textContent.includes("Nothing was changed"), said.textContent);
  });

  test("the time it may take goes by the size of the two", () => {
    assert.equal(mergeLimitMs(1), 6 * 60_000);
    assert.equal(mergeLimitMs(100 * 1024 * 1024), 15 * 60_000);
  });
});

describe("what counts as changed while two memories are put together (`MAY_DIFFER`)", () => {
  /** Every other table of a store. A new one goes here, or in `MAY_DIFFER` with what is lost when it is dropped. */
  const COUNTS = ["belief_support", "contradiction_settles", "contradictions", "core_events", "cue_edges", "derivations", "dream_asks", "dream_changes", "dreams", "edges", "events", "feelings", "folder_projects", "memories", "memory_subjects", "memory_tags", "meta", "prospective", "recall_turns", "reflections", "removal_record", "removal_tombstone", "returns", "sync_applied", "sync_aside", "sync_clashes", "sync_computers", "sync_folders", "sync_local", "sync_log", "sync_nights", "sync_queue", "sync_refs", "sync_same", "sync_state", "sync_uses", "tag_merges", "traits", "versions", "wake_display"];

  test("every table is placed on one side, and a line more, a line less or another value in one that counts is seen", () => {
    const dir = join(tmp.root, "placed");
    Store.open({ dir }).close();
    const live = join(dir, DATABASE_FILE);
    const db = openDb(live);
    db.exec("PRAGMA foreign_keys = OFF");
    db.exec("PRAGMA ignore_check_constraints = ON");
    const tables = db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").map((t) => t.name);
    assert.deepEqual(tables, [...COUNTS, ...MAY_DIFFER.tables.filter((t) => !t.startsWith("_litestream"))].sort());
    let n = 0;
    const then = (): string => {
      const to = join(tmp.root, `then-${String((n += 1))}.sqlite`);
      assert.ok(vacuumInto(live, to).ok);
      return to;
    };
    const add = (t: string, v: number, over: Record<string, unknown> = {}): void => {
      const cols = db.all<{ name: string; type: string; hidden: number }>(`PRAGMA table_xinfo("${t}")`).filter((c) => c.hidden === 0);
      db.run(`INSERT INTO "${t}" (${cols.map((c) => `"${c.name}"`).join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`, ...cols.map((c) => (over[c.name] !== undefined ? over[c.name] : /INT|REAL/i.test(c.type) ? v : `x${String(v)}`)) as never[]);
    };
    for (const t of COUNTS) {
      const empty = then();
      add(t, 900);
      assert.deepEqual(changedSince(empty, live), [t], `${t}: a line more`);
      const one = then();
      assert.deepEqual(changedSince(one, live), []);
      const last = db.all<{ name: string; pk: number }>(`PRAGMA table_info("${t}")`).sort((a, b) => a.pk - b.pk)[0]!.name;
      db.run(`UPDATE "${t}" SET "${last}" = '901' WHERE rowid = (SELECT MAX(rowid) FROM "${t}")`);
      assert.deepEqual(changedSince(one, live), [t], `${t}: another value in ${last}`);
      db.run(`DELETE FROM "${t}" WHERE rowid = (SELECT MAX(rowid) FROM "${t}")`);
      assert.deepEqual(changedSince(one, live), [t], `${t}: a line less`);
    }
    // In the log, only a new look-up may be passed over; in the settings, only the count of background processes.
    const was = then();
    add("events", 950, { name: "mcp.recall", dedup_key: null });
    add("meta", 1, { key: "adapter.spawn.started.count" });
    add("gate_session", 1);
    assert.deepEqual(changedSince(was, live), []);
    add("events", 951, { name: "mcp.recall", dedup_key: "once" });
    assert.deepEqual(changedSince(was, live), ["events"]);
    db.exec("DELETE FROM events WHERE seq = 951");
    const one = then();
    db.exec("DELETE FROM events WHERE seq = 950");
    add("events", 952, { name: "mcp.recall", dedup_key: null });
    assert.deepEqual(changedSince(one, live), ["events"], "one gone and one new is not nothing");
    db.close();
    assert.throws(() => changedSince(join(tmp.root, "not-there.sqlite"), live));
  });
});

describe("a memory that has been lived in is never merged into by accident", () => {
  /** Refused in the words from before there was sync, and not a byte has changed. */
  async function refusedAsBefore(online: Online, go: () => Promise<{ ok: boolean; words: string; status: number }>, words: string = MOVE_IN_WORDS.notEmpty): Promise<void> {
    await online.r.app.tenants.close(online.storeId);
    const was = sha(online.db);
    const r = await go();
    assert.deepEqual([r.ok, r.status, r.words], [false, 409, words]);
    await online.r.app.tenants.close(online.storeId);
    assert.equal(sha(online.db), was);
    assert.equal(existsSync(join(online.tenant, BEFORE_MERGE)), false);
  }
  const both = async (d: MoveIn, online: Online, file: Buffer, together: boolean, pre: boolean): Promise<{ ok: boolean; words: string; status: number }> => {
    const r = pre ? await d.precheck(online.personId, file.length, { together }) : await d.take(online.personId, bytes(file), file.length, { together });
    assert.ok(r !== null && !r.ok, JSON.stringify(r));
    return r;
  };

  test("the account page: sync off, even with the button's own header; and sync on, without it", async () => {
    for (const [sync, more, words] of [[false, { "x-put-together": "1" }, MOVE_IN_WORDS.notEmpty], [true, {}, MOVE_IN_WORDS.chooseTogether]] as const) {
      const { laptop, online } = await twoLives(sync);
      const file = await laptop.exported();
      await refusedAsBefore(online, async () => {
        const r = await online.byPage(file, more);
        return { ok: r.body["ok"] === true, status: r.status, words: String(r.body["words"]) };
      }, words);
      await online.r.close();
      laptop.server.counterpart.close();
      tmp.remove();
      tmp = tempRoot("sync-c");
    }
  });

  test("sync off: before a byte is read and after, even for someone who asked for it", async () => {
    const { laptop, online } = await twoLives();
    const file = await laptop.exported();
    for (const pre of [true, false]) await refusedAsBefore(online, () => both(online.door({ merging: false }), online, file, true, pre));
  });

  test("sync on, and the person hasn't chosen: nothing is done, and they are told they can", async () => {
    const { laptop, online } = await twoLives();
    const file = await laptop.exported();
    for (const pre of [true, false]) await refusedAsBefore(online, () => both(online.door(), online, file, false, pre), MOVE_IN_WORDS.chooseTogether);
  });

  test("the operator's import, sync off", async () => {
    const { laptop, online } = await twoLives();
    await laptop.exported();
    await online.r.app.close();
    const was = sha(online.db);
    const out = await importCommand(join(tmp.root, "data"), null, ["owner@example.com", laptop.files[0]!], null);
    assert.equal(out.ok, false);
    assert.equal(out.text, `refused: ${MOVE_IN_WORDS.notEmpty}`);
    assert.equal(sha(online.db), was);
  });

  test("a resident's, whatever is on and whoever asks", async () => {
    const { laptop, online } = await twoLives();
    const file = await laptop.exported();
    const real = online.r.app.accounts.residents.list.bind(online.r.app.accounts.residents);
    online.r.app.accounts.residents.list = () => [{ ...real()[0], personId: online.personId } as ReturnType<typeof real>[number]];
    assert.equal(online.door().mayMerge(online.personId), false);
    for (const pre of [true, false]) await refusedAsBefore(online, () => both(online.door(), online, file, true, pre));
  });
});

describe("a file in the format everyone has today (15), to a service on 16", () => {
  /** What a build on format 15 exports: the same tables without sync's, and its number. */
  async function today(laptop: Laptop, stamp = "15"): Promise<Buffer> {
    const file = join(tmp.root, `of-${stamp}.sqlite`);
    const bytes = await laptop.exported();
    writeFileSync(file, bytes[0] === 0x1f ? gunzipSync(bytes) : bytes);
    const db = openDb(file);
    db.exec("PRAGMA journal_mode = DELETE");
    for (const { name } of db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'sync_%'")) db.exec(`DROP TABLE ${name}`);
    db.run("UPDATE meta SET value = ? WHERE key = 'schemaVersion'", stamp);
    db.close();
    return readFileSync(file);
  }

  for (const sync of [false, true])
    test(`into an empty online memory, sync ${sync ? "on" : "off"}: as it always was`, async () => {
      const laptop = new Laptop();
      const kiln = await laptop.remember({ title: "The kiln flue", text: "The glaze kiln needs a new flue; the landlord said yes in writing." });
      const online = await Online.open(sync);
      const res = await online.byPage(await today(laptop));
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.ok((await online.recall("glaze kiln flue landlord")).includes(kiln));
    });

  test("put together with one that was lived in; and one older than that is still refused", async () => {
    const { laptop, online, kiln, choir } = await twoLives();
    const old = await online.bring(await today(laptop, "14"));
    assert.deepEqual([old.status, old.body["words"] ?? old.body["error"]], [422, MOVE_IN_WORDS.older], JSON.stringify(old.body));
    const res = await online.bring(await today(laptop));
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.ok((await online.recall("glaze kiln flue landlord")).includes(kiln));
    assert.ok((await online.recall("choir practice library")).includes(choir));
  });
});

describe("what was deleted", () => {
  test("on the computer: the same words online go too, and what was deleted online doesn't come back from the computer", async () => {
    const { laptop, online } = await twoLives();
    const MOVE = "Odile is moving to the coast in the spring.";
    const local = await laptop.remember({ title: "Odile's move", text: MOVE });
    const there = await online.remember({ title: "Odile and the coast", text: MOVE });
    const BOAT = "The blue rowing boat was sold to a family from the next village.";
    await laptop.remember({ title: "The rowing boat", text: BOAT });
    const sold = await online.remember({ title: "Boat sold", text: BOAT });
    await laptop.remove(local);
    await online.recall("blue rowing boat sold");
    assert.equal((await online.call("delete_memory", { id: sold }))["ok"], true);

    const res = await online.bring(await laptop.exported());
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.ok(!(await online.recall("Odile moving coast spring")).includes("moving to the coast"));
    assert.ok(!(await online.recall("blue rowing boat sold family")).includes("sold to a family"));
    await online.r.app.tenants.close(online.storeId);
    const store = Store.open({ dir: join(online.tenant, "store"), observer: true });
    try {
      assert.equal(store.holdState(there)?.at, laptop.server.counterpart.store.holdState(local)?.at, "by the first ask's clock");
    } finally {
      store.close();
    }
    // The copy from before goes when the online delete is due, not a day after the merge.
    assert.ok(online.door().wayBack(online.personId)! < Date.now() + BEFORE_MERGE_MS);
  });
});

describe("a delete brought by a merge, then taken back on the computer, and the computer brought again", () => {
  const MOVE = "Odile is moving to the coast in the spring.";
  const LATER = 25 * 3_600_000;
  for (const [both, when] of [[true, "before its day is over"], [true, "after it was erased"], [false, "before its day is over"], [false, "after it was erased"]] as const)
    test(`${both ? "the same words online under another name" : "only the computer's"}, ${when}: it is back online, and stays`, async () => {
      const { laptop, online } = await twoLives();
      const local = await laptop.remember({ title: "Odile's move", text: MOVE });
      // Brought once before: the online memory has it, or has the delete of it only.
      if (both) await online.remember({ title: "Odile and the coast", text: MOVE });
      else assert.equal((await online.bring(await laptop.exported())).status, 200);
      const inside = async <T>(fn: (s: Store) => T): Promise<T> => {
        await online.r.app.tenants.close(online.storeId);
        const s = Store.open({ dir: join(online.tenant, "store") });
        try {
          return fn(s);
        } finally {
          s.close();
        }
      };
      const said = (): Promise<boolean> => inside((s) => s.list({ type: "memory", archived: false }).some((id) => s.row(id)?.body === MOVE && s.holdState(id) === null));
      await laptop.remove(local);
      assert.equal((await online.bring(await laptop.exported())).status, 200);
      assert.equal(await said(), false);
      if (when.startsWith("after")) {
        await inside((s) => sweepHeldRemovals(s, { now: Date.now() + LATER }));
        assert.equal(await inside((s) => s.isErased(local)), true);
      }
      await laptop.server.call("remember", { session: "s1", remove: { id: local, undo: true } });
      assert.equal(laptop.server.counterpart.store.holdState(local), null);
      for (let twice = 0; twice < 2; twice += 1) {
        const res = await online.bring(await laptop.exported());
        assert.equal(res.status, 200, JSON.stringify(res.body));
        assert.ok(await said());
      }
      await inside((s) => assert.deepEqual(sweepHeldRemovals(s, { now: Date.now() + LATER }).failed, []));
      assert.ok(await said());
      assert.ok((await online.recall("Odile moving coast spring")).includes("moving to the coast"));
    });

  for (const undo of [true, false])
    test(`deleted online, corrected on the computer, brought: ${undo ? "the correction lands once the delete is taken back and the computer is brought again" : "erased, no word of it is left"}`, async () => {
      const { laptop, online } = await twoLives();
      const id = await laptop.remember({ title: "The ferry", text: "The ferry leaves at nine." });
      assert.equal((await online.bring(await laptop.exported())).status, 200);
      await online.call("recall", { handle: id });
      const gone = await online.call("delete_memory", { id });
      const NEW = "The ferry leaves at ten, since the summer.";
      laptop.server.counterpart.store.revise(id, { body: NEW, reason: "corrected" });
      const inside = async <T>(fn: (s: Store) => T): Promise<T> => {
        await online.r.app.tenants.close(online.storeId);
        const s = Store.open({ dir: join(online.tenant, "store") });
        try {
          return fn(s);
        } finally {
          s.close();
        }
      };
      const res = await online.bring(await laptop.exported());
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.ok(await inside((s) => s.holdState(id) !== null), `a move-in takes no delete back: ${JSON.stringify(gone)}`);
      if (undo) {
        await online.call("recall", { handle: "deleted" });
        const back = await online.call("delete_memory", { id, undo: true });
        assert.equal(back["reason"], "released", JSON.stringify(back));
        for (let twice = 0; twice < 2; twice += 1) {
          assert.equal((await online.bring(await laptop.exported())).status, 200);
          assert.deepEqual(await inside((s) => [s.holdState(id), s.row(id)?.body, s.versions(id).length]), [null, NEW, 1]);
        }
      } else {
        await inside((s) => sweepHeldRemovals(s, { now: Date.now() + LATER }));
        assert.ok(await inside((s) => s.isErased(id)));
        const db = openDb(online.db);
        try {
          for (const t of ["memories", "versions", "sync_aside", "sync_queue"]) assert.ok(!JSON.stringify(db.all(`SELECT * FROM ${t}`)).includes("The ferry leaves"), t);
        } finally {
          db.close();
        }
      }
    });

  test("one erased at once online stays erased: that was final", async () => {
    const { laptop, online } = await twoLives();
    const local = await laptop.remember({ title: "Odile's move", text: MOVE });
    await laptop.remove(local);
    assert.equal((await online.bring(await laptop.exported())).status, 200);
    await online.r.app.tenants.close(online.storeId);
    const store = Store.open({ dir: join(online.tenant, "store") });
    store.appendRemovalRecord({ memoryId: local, stage: "dark", actor: "owner", reason: "asked for at the console" });
    store.appendRemovalRecord({ memoryId: local, stage: "complete", actor: "owner", reason: "asked for at the console" });
    assert.equal(store.isErased(local), true);
    store.close();
    await laptop.server.call("remember", { session: "s1", remove: { id: local, undo: true } });
    assert.equal((await online.bring(await laptop.exported())).status, 200);
    assert.ok(!(await online.rows()).said.includes(MOVE));
  });
});

describe("what was deleted, and is an earlier version online", () => {
  test("the memory corrected from those words stays, and the person is told", async () => {
    const { laptop, online } = await twoLives();
    const OLD = "The bakery on the corner opens at eight.";
    const id = await laptop.remember({ title: "Bakery", text: OLD });
    const there = await online.remember({ title: "The bakery", text: OLD });
    await online.r.app.tenants.close(online.storeId);
    const store = Store.open({ dir: join(online.tenant, "store") });
    store.revise(there, { body: "The bakery on the corner opens at seven." } as never);
    store.close();
    await laptop.remove(id);
    const res = await online.bring(await laptop.exported());
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.ok(JSON.stringify(res.body).includes("also an earlier version of a memory here"), JSON.stringify(res.body));
    assert.ok((await online.recall("bakery corner opens")).includes("opens at seven"));
  });
});

describe("a correction taken back on the computer after a move-in, and the computer brought again", () => {
  const [NINE, TEN] = ["The ferry leaves at nine in the morning.", "The ferry leaves at ten in the morning."];
  /** One correction made on the computer and brought; `id`s are the same online. */
  const corrected = async (): Promise<{ laptop: Laptop; online: Online; nine: string; pair: string }> => {
    const { laptop, online } = await twoLives();
    const nine = await laptop.remember({ title: "Ferry time", text: NINE });
    const ten = await laptop.remember({ title: "Ferry time now", text: TEN });
    for (const id of [nine, ten]) await laptop.server.call("recall", { session: "s1", handle: id });
    await laptop.server.call("remember", { session: "s1", settle: { holds: ten, over: nine, how: "corrected", why: "the board at the pier" } });
    const pair = laptop.server.counterpart.store.contradictions()[0]!;
    assert.deepEqual([pair.state, laptop.server.counterpart.store.row(nine)!.archived], ["settled", 1]);
    assert.equal((await online.bring(await laptop.exported())).status, 200);
    assert.deepEqual(await live(online, nine), { nine: false, state: "settled" });
    return { laptop, online, nine, pair: pair.id };
  };
  const live = async (online: Online, nine: string): Promise<{ nine: boolean; state: string }> => {
    await online.r.app.tenants.close(online.storeId);
    const s = Store.open({ dir: join(online.tenant, "store") });
    try {
      return { nine: s.row(nine)!.archived === 0, state: s.contradictions()[0]?.state ?? "none" };
    } finally {
      s.close();
    }
  };
  /** The person's own command. */
  const settle = async (dir: string, ...args: string[]): Promise<void> => {
    const said: string[] = [];
    const code = await run(["settle", ...args, "--dir", dir], { io: { out: (l: string) => void said.push(l), err: (l: string) => void said.push(l) } as never, env: { HOME: tmp.root } });
    assert.equal(code, 0, said.join("\n"));
  };
  const onlineSettle = async (online: Online, ...args: string[]): Promise<void> => {
    await online.r.app.tenants.close(online.storeId);
    await settle(join(online.tenant, "store"), ...args);
  };

  test("`counterparts settle --undo` reaches the online memory: the first is in recall again there, and a third time changes nothing", async () => {
    const { laptop, online, nine, pair } = await corrected();
    await settle(laptop.dir, "--undo", pair);
    assert.equal(laptop.server.counterpart.store.row(nine)!.archived, 0);
    for (let i = 0; i < 2; i += 1) {
      const r = await online.bring(await laptop.exported());
      assert.equal(r.status, 200, JSON.stringify(r.body));
      const now = await live(online, nine);
      assert.equal(now.nine, true);
      assert.notEqual(now.state, "settled");
    }
    assert.ok((await online.recall("when does the ferry leave in the morning")).includes("leaves at nine"));
  });

  test("one that only weakened the older: as weak online as on the computer, once, and as strong again when it is taken back", async () => {
    const { laptop, online } = await twoLives();
    const nine = await laptop.remember({ title: "Ferry time", text: NINE });
    await laptop.remember({ title: "Ferry time now", text: TEN, updates: nine });
    const store = laptop.server.counterpart.store;
    const fade = async (): Promise<number[]> => {
      await online.r.app.tenants.close(online.storeId);
      const s = Store.open({ dir: join(online.tenant, "store"), observer: true });
      try {
        return [store.row(nine)!.fade, s.row(nine)!.fade];
      } finally {
        s.close();
      }
    };
    assert.equal((await online.bring(await laptop.exported())).status, 200);
    assert.deepEqual(await fade(), [0.5, 0.5]);
    await settle(laptop.dir, "--undo", store.contradictions()[0]!.id);
    assert.equal((await online.bring(await laptop.exported())).status, 200);
    assert.deepEqual(await fade(), [1, 1]);
  });

  test("what the online side settled by itself since stands, also when it was the same answer", async () => {
    const { laptop, online, nine, pair } = await corrected();
    await onlineSettle(online, "--undo", pair);
    const store = laptop.server.counterpart.store;
    const ten = store.list({ type: "memory" }).find((id) => store.row(id)!.body === TEN)!;
    assert.equal((await live(online, nine)).nine, true);
    await onlineSettle(online, "--holds", ten, "--against", nine, "--how", "corrected", "--why", "asked at the harbour");
    assert.deepEqual(await live(online, nine), { nine: false, state: "settled" });
    await settle(laptop.dir, "--undo", pair);
    assert.equal((await online.bring(await laptop.exported())).status, 200);
    assert.deepEqual(await live(online, nine), { nine: false, state: "settled" });
  });

  test("what the online side had settled by itself before the computer's answer came stands as well", async () => {
    const { laptop, online } = await twoLives();
    const nine = await laptop.remember({ title: "Ferry time", text: NINE });
    const ten = await laptop.remember({ title: "Ferry time now", text: TEN });
    assert.equal((await online.bring(await laptop.exported())).status, 200);
    const answer = ["--holds", ten, "--against", nine, "--how", "corrected", "--why", "the board at the pier"];
    await onlineSettle(online, ...answer);
    await settle(laptop.dir, ...answer);
    assert.equal((await online.bring(await laptop.exported())).status, 200);
    await settle(laptop.dir, "--undo", laptop.server.counterpart.store.contradictions()[0]!.id);
    assert.equal(laptop.server.counterpart.store.row(nine)!.archived, 0);
    assert.equal((await online.bring(await laptop.exported())).status, 200);
    assert.deepEqual(await live(online, nine), { nine: false, state: "settled" });
  });

  test("taken back and answered the other way: the new answer is the online one too", async () => {
    const { laptop, online, nine, pair } = await corrected();
    const store = laptop.server.counterpart.store;
    const ten = store.list({ type: "memory" }).find((id) => store.row(id)!.body === TEN)!;
    await settle(laptop.dir, "--undo", pair);
    await settle(laptop.dir, "--holds", nine, "--against", ten, "--how", "corrected", "--why", "the new board says nine");
    assert.equal(store.row(ten)!.archived, 1);
    assert.equal((await online.bring(await laptop.exported())).status, 200);
    assert.deepEqual(await live(online, nine), { nine: true, state: "settled" });
    assert.equal((await online.recall("when does the ferry leave in the morning")).includes("leaves at nine"), true);
  });

  test("one taken back online between two move-ins stays taken back after an undo of them", async () => {
    const { laptop, online } = await twoLives();
    const nine = await online.remember({ title: "Ferry time", text: NINE });
    const ten = await online.remember({ title: "Ferry time now", text: TEN });
    for (const id of [nine, ten]) await online.call("recall", { handle: id });
    await online.call("remember", { settle: { holds: ten, over: nine, how: "corrected", why: "the board at the pier" } });
    assert.deepEqual(await live(online, nine), { nine: false, state: "settled" });
    assert.equal((await online.bring(await laptop.exported())).status, 200);
    const s = Store.open({ dir: join(online.tenant, "store"), observer: true });
    const pair = s.contradictions()[0]!.id;
    s.close();
    await onlineSettle(online, "--undo", pair);
    assert.equal((await online.bring(await laptop.exported())).status, 200);
    assert.ok((await online.door().undo(online.personId)).ok);
    assert.equal((await live(online, nine)).nine, true);
  });
});

test("what use had linked on the computer isn't brought, and the page says so; with none, it says nothing of it", async () => {
  const { laptop, online, kiln } = await twoLives();
  const said = "isn't brought over; that is learned again online";
  const none = await online.bring(await laptop.exported());
  assert.ok(!JSON.stringify(none.body).includes(said), JSON.stringify(none.body));
  const store = laptop.server.counterpart.store;
  const other = store.list({ type: "memory", archived: false }).find((id) => id !== kiln)!;
  const db = openDb(join(laptop.dir, DATABASE_FILE));
  db.run("INSERT INTO edges (src, dst, weight, last_day) VALUES (?, ?, 0.5, 1)", kiln, other);
  db.close();
  const some = await online.bring(await laptop.exported());
  assert.ok(JSON.stringify(some.body).includes(said), JSON.stringify(some.body));
});

describe("the way back", () => {
  test("a delete taken back after the merge stays taken back", async () => {
    const { laptop, online } = await twoLives();
    const dentist = await online.remember({ title: "Dentist", text: "The dentist is on the second floor above the bakery." });
    await online.recall("dentist floor bakery");
    assert.equal((await online.call("delete_memory", { id: dentist }))["ok"], true);
    assert.equal((await online.bring(await laptop.exported())).status, 200);
    await online.call("recall", { handle: "deleted" });
    const back = await online.call("delete_memory", { id: dentist, undo: true });
    const r = await online.door().undo(online.personId);
    assert.ok(r.ok, JSON.stringify(r));
    await online.r.app.tenants.close(online.storeId);
    const store = Store.open({ dir: join(online.tenant, "store"), observer: true });
    try {
      assert.equal(store.holdState(dentist), null, JSON.stringify(back));
      assert.equal(store.row(dentist)?.body, "The dentist is on the second floor above the bakery.");
    } finally {
      store.close();
    }
  });

  test("for a day the online memory can be put back as it was, with what was said and deleted since", async () => {
    const { laptop, online, kiln, choir } = await twoLives();
    const dentist = await online.remember({ title: "Dentist", text: "The dentist is on the second floor above the bakery." });
    const was = await online.rows();
    assert.equal((await online.bring(await laptop.exported())).status, 200);
    assert.notEqual(online.door().wayBack(online.personId), null);

    const since = await online.remember({ title: "Lighthouse", text: "The lighthouse keeper on the north point is called Ada." });
    await online.recall("dentist floor bakery");
    const gone = await online.call("delete_memory", { id: dentist });
    const held = gone["ok"] === true;

    const r = await online.door().undo(online.personId);
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal(r.words, MOVE_IN_WORDS.unmerged());
    const now = await online.rows();
    assert.ok(!(await online.recall("glaze kiln flue landlord")).includes(kiln), "the computer's is out again");
    assert.ok((await online.recall("choir practice library")).includes(choir));
    assert.ok((await online.recall("lighthouse keeper north point")).includes(since), "said since: kept");
    assert.deepEqual(was.said.filter((w) => !now.said.includes(w)), []);
    assert.equal(held, true, JSON.stringify(gone));
    assert.ok(!(await online.recall("dentist floor bakery")).includes("second floor"), "deleted since: still deleted");
    assert.equal(online.door().wayBack(online.personId), null, "used once");
    const again = await online.door().undo(online.personId);
    assert.ok(!again.ok && again.words === MOVE_IN_WORDS.noWayBack);
  });

  test("after a second move-in, what the computer wrote between the two goes as well; what was said or changed online since stays, and so does a delete", async () => {
    const { laptop, online, kiln } = await twoLives();
    const BINS = "The bins go out on Monday night.";
    const bins = await laptop.remember({ title: "Bins", text: BINS });
    await online.remember({ title: "Bin day", text: BINS });
    const was = await online.rows();
    await online.bring(await laptop.exported());
    // On the computer, between the two: one of its own, one of its own corrected, one in both corrected, one in both deleted.
    const bicycle = await laptop.remember({ title: "New bicycle", text: "Bought a green touring bicycle from the shop by the canal." });
    const tent = await laptop.remember({ title: "Tent", text: "The tent is in the attic behind the trunk." });
    const store = laptop.server.counterpart.store;
    store.revise(kiln, { body: "The glaze kiln has its new flue.", reason: "corrected" });
    const key = store.list({ type: "memory" }).find((id) => store.row(id)!.body === KEY)!;
    store.revise(key, { body: "The spare key is in the blue tin now.", reason: "corrected" });
    await laptop.remove(bins);
    const lighthouse = await online.remember({ title: "Lighthouse", text: "The lighthouse keeper on the north point is called Ada." });
    assert.equal((await online.bring(await laptop.exported())).status, 200);
    const both = await online.rows();
    for (const w of ["The glaze kiln has its new flue.", "The spare key is in the blue tin now.", "The tent is in the attic behind the trunk."]) assert.ok(both.said.includes(w), w);
    // Online, after: one of the computer's corrected there.
    await online.recall("tent attic trunk");
    const fixed = await online.call("remember", { title: "Tent", text: "The tent is in the cellar, not the attic.", updates: tent });
    assert.equal(fixed["stored"], true, JSON.stringify(fixed));

    const r = await online.door().undo(online.personId);
    assert.ok(r.ok, JSON.stringify(r));
    const now = await online.rows();
    for (const w of ["Bought a green touring bicycle from the shop by the canal.", "The glaze kiln has its new flue.", "The spare key is in the blue tin now."]) assert.equal(now.said.includes(w), false, w);
    for (const w of ["The lighthouse keeper on the north point is called Ada.", "The tent is in the cellar, not the attic.", KEY]) assert.ok(now.said.includes(w), w);
    assert.deepEqual(was.said.filter((w) => w !== BINS && !now.said.includes(w)), []);
    assert.ok((await online.recall("lighthouse keeper north point")).includes(lighthouse));
    assert.ok(!(await online.recall("green touring bicycle canal")).includes(bicycle));
    assert.ok(!(await online.recall("spare key neighbour")).includes("blue tin"));
    assert.ok(!(await online.recall("bins Monday night")).includes("go out on Monday"), "deleted on the computer: still deleted");
  });

  const feltOnline = async (online: Online, id: string): Promise<void> => {
    await online.recall("glaze kiln flue landlord");
    const r = await online.call("remember", { feelingsNow: [{ id, emotion: "relieved", core: "joy", strength: 0.7, carried_by: "the landlord's yes", whose: "owner" }] });
    assert.equal((r["feelingsNow"] as { recorded: number }).recorded, 1, JSON.stringify(r));
  };
  const inside = async <T>(online: Online, f: (s: Store) => T): Promise<T> => {
    await online.r.app.tenants.close(online.storeId);
    const s = Store.open({ dir: join(online.tenant, "store") });
    try {
      return f(s);
    } finally {
      s.close();
    }
  };

  for (const both of [false, true]) {
    test(`a feeling said online between two move-ins stays, though the computer changed that memory later; ${both ? "the online memory had it before them" : "the first brought it"}`, async () => {
      const { laptop, online, kiln } = await twoLives();
      if (both) {
        // There before the copy that an undo goes back to is made.
        assert.equal((await online.bring(await laptop.exported())).status, 200);
        await online.r.app.tenants.close(online.storeId);
        sweepBefore(join(tmp.root, "data"), Date.now() + BEFORE_MERGE_MS + 1);
        await laptop.remember({ title: "Shelf", text: "The shelf in the hall needs two screws." });
      }
      assert.equal((await online.bring(await laptop.exported())).status, 200);
      await feltOnline(online, kiln);
      const store = laptop.server.counterpart.store;
      await laptop.server.call("recall", { session: "s1", handle: kiln });
      const proud = (await laptop.server.call("remember", { session: "s1", feelingsNow: [{ id: kiln, emotion: "proud", core: "joy", strength: 0.6, carried_by: "fitted it", whose: "owner" }] })).structuredContent;
      assert.equal((proud["feelingsNow"] as { recorded: number }).recorded, 1, JSON.stringify(proud));
      store.revise(kiln, { body: "The glaze kiln has its new flue.", reason: "corrected" });
      assert.equal((await online.bring(await laptop.exported())).status, 200);
      const felt = (s: Store): string[] => s.feelingsFor(kiln).map((f) => f.emotion).sort();
      assert.deepEqual(await inside(online, felt), ["proud", "relieved"]);
      assert.ok((await online.door().undo(online.personId)).ok);
      assert.deepEqual(await inside(online, felt), ["relieved"], "what was said online, and nothing the computer said");
      const now = await online.rows();
      assert.ok(now.said.includes("The glaze kiln needs a new flue; the landlord said yes in writing."));
      assert.equal(now.said.includes("The glaze kiln has its new flue."), false);
    });
  }

  test("two the computer brought that were both spoken of online stay, and what was settled between them stays too", async () => {
    const { laptop, online } = await twoLives();
    const nine = await laptop.remember({ title: "Ferry time", text: "The ferry leaves at nine in the morning." });
    const ten = await laptop.remember({ title: "Ferry time now", text: "The ferry leaves at ten in the morning.", updates: nine });
    assert.equal((await online.bring(await laptop.exported())).status, 200);
    for (const id of [nine, ten]) {
      await online.call("recall", { handle: id });
      const r = await online.call("remember", { feelingsNow: [{ id, emotion: "amused", core: "joy", strength: 0.4, carried_by: "the old board", whose: "owner" }] });
      assert.equal((r["feelingsNow"] as { recorded: number }).recorded, 1, JSON.stringify(r));
    }
    const see = (s: Store): unknown => [s.row(nine)?.fade, s.row(ten)?.archived, s.contradictions()[0]?.state, s.feelingsFor(nine).length];
    const was = await inside(online, see);
    assert.deepEqual(was, [0.5, 0, "settled", 1]);
    assert.ok((await online.door().undo(online.personId)).ok);
    assert.deepEqual(await inside(online, see), was);
  });

  for (const min of [10, -10]) {
    test(`the computer's clock ${Math.abs(min)} minutes ${min > 0 ? "ahead" : "behind"}: after an undo what it brought is gone, its delete stands, and what was said online is there`, async () => {
      const { laptop, online, kiln, choir } = await twoLives(true, min * 60_000);
      const ODILE = "Odile is moving to the coast in the spring.";
      const odile = await laptop.remember({ title: "Odile", text: ODILE });
      const same = await online.remember({ title: "Odile and the coast", text: ODILE });
      assert.equal((await online.bring(await laptop.exported())).status, 200);
      const lighthouse = await online.remember({ title: "Lighthouse", text: "The lighthouse keeper on the north point is called Ada." });
      await laptop.remove(odile);
      await laptop.remember({ title: "New bicycle", text: "Bought a green touring bicycle from the shop by the canal." });
      assert.equal((await online.bring(await laptop.exported())).status, 200);
      assert.ok((await online.door().undo(online.personId)).ok);
      const see = await inside(online, (s) => ({ kiln: s.row(kiln) === undefined, choir: s.row(choir)?.archived, lighthouse: s.row(lighthouse)?.archived, deleted: s.holdState(same) !== null || s.isErased(same) }));
      assert.deepEqual(see, { kiln: true, choir: 0, lighthouse: 0, deleted: true });
      assert.equal((await online.rows()).said.includes("Bought a green touring bicycle from the shop by the canal."), false);
      assert.equal((await online.recall("Odile coast spring")).includes("moving to the coast"), false);
    });
  }

  for (const how of ["corrected", "changed", "settled"] as const) {
    test(`a memory the first move-in brought was ${how} online before the second: an undo still takes the second one back`, async () => {
      const { laptop, online, kiln } = await twoLives();
      assert.equal((await online.bring(await laptop.exported())).status, 200);
      await online.call("recall", { ids: [kiln] });
      const FITTED = "The glaze kiln flue was fitted on Tuesday by Odile.";
      if (how === "settled") {
        const newer = await online.remember({ title: "Flue fitted", text: FITTED });
        await online.call("recall", { ids: [newer, kiln] });
        const r = await online.call("remember", { settle: { holds: newer, over: kiln, how: "corrected", why: "fitted now" } });
        assert.ok((r["settle"] as { pair?: string } | undefined)?.pair, JSON.stringify(r));
      } else await online.remember({ title: "Kiln flue", text: FITTED, updates: kiln, how, why: "fitted now" });
      const CANOE = "A purple canoe was rented from the lakeside hut for August.";
      await laptop.remember({ title: "Canoe", text: CANOE });
      assert.equal((await online.bring(await laptop.exported())).status, 200);
      assert.ok((await online.rows()).said.includes(CANOE));

      const r = await online.door().undo(online.personId);
      assert.ok(r.ok, JSON.stringify(r));
      assert.equal(/couldn't be kept|stayed/.test(JSON.stringify(r)), false, JSON.stringify(r));
      const now = await online.rows();
      assert.ok(now.said.includes(FITTED), "what was said online");
      assert.equal(now.said.includes(CANOE), false, "what only the second move-in brought");
    });
  }

  test("what a night linked to a memory the computer brought is no reason to keep it, and goes with it", async () => {
    const { laptop, online, kiln, choir } = await twoLives();
    assert.equal((await online.bring(await laptop.exported())).status, 200);
    await inside(online, (s) => assert.equal(s.linkSame(choir, kiln, "night"), true));
    await laptop.remember({ title: "Canoe", text: "A purple canoe was rented from the lakeside hut for August." });
    assert.equal((await online.bring(await laptop.exported())).status, 200);
    const r = await online.door().undo(online.personId);
    assert.ok(r.ok);
    assert.equal(/couldn't/.test(JSON.stringify(r)), false, JSON.stringify(r));
    await inside(online, (s) => assert.deepEqual([s.row(kiln), s.row(choir)?.archived], [undefined, 0]));
  });

  test("what couldn't go into the copy, or couldn't be told apart, is said when it is undone", async () => {
    const { laptop, online } = await twoLives();
    assert.equal((await online.bring(await laptop.exported())).status, 200);
    const info = join(online.tenant, "before-merge", "merge.json");
    writeFileSync(info, JSON.stringify({ ...(JSON.parse(readFileSync(info, "utf8")) as object), short: 2, whole: true }));
    const r = await online.door().undo(online.personId);
    assert.match(JSON.stringify(r), /2 small things from since then couldn't be kept.*between your two move-ins is still there/);
  });

  test("handoffs: after a second move-in and an undo, the online one stands and neither of the computer's is there", async () => {
    const { laptop, online } = await twoLives();
    const next = (what: string): string => `Next on the kiln, ${what}: sweep the shelf under the window and check the burner hose before anybody lights it again on Saturday.`;
    const write = (c: { handoffs: { write: (h: { scope: string; body: string; session: string }) => { written: boolean } } }, session: string, body: string): void => assert.equal(c.handoffs.write({ scope: "/work/kiln", body, session }).written, true);
    laptop.server.counterpart.store.put({ type: "memory", kind: "fact", title: "Cones", body: "The cones are in the red tin.", source: "authored", origin: { scope: "/work/kiln" } });
    write(laptop.server.counterpart, "s1", next("first at the computer"));
    assert.equal((await online.bring(await laptop.exported())).status, 200);
    await online.r.app.tenants.close(online.storeId);
    const there = openServer({ dir: join(online.tenant, "store"), host: "claude-code", env: {}, scopesFile: join(tmp.root, "there.json"), lifecycle: { spawner: () => ({ pid: 4242 }) }, manifestVersion: () => null });
    write(there.counterpart, "o1", next("said online"));
    there.counterpart.close();
    write(laptop.server.counterpart, "s2", next("second at the computer"));
    assert.equal((await online.bring(await laptop.exported())).status, 200);
    assert.ok((await online.rows()).said.includes(next("second at the computer")));
    assert.ok((await online.door().undo(online.personId)).ok);
    const said = (await online.rows()).said.filter((w) => w.startsWith("Next on the kiln"));
    assert.deepEqual(said, [next("said online")]);
  });

  test("something erased since is out of the note the way back goes by, too", async () => {
    const { laptop, online, kiln } = await twoLives();
    assert.equal((await online.bring(await laptop.exported())).status, 200);
    const noted = (): string => readFileSync(beforeOf(online.tenant, Date.now())!.noted!, "utf8");
    assert.ok(noted().includes(kiln));
    assert.equal(noted().includes("landlord"), false, "no words in it");
    await inside(online, (s) => {
      holdForRemoval(s, kiln);
      sweepHeldRemovals(s, { now: Date.now() + 25 * 3_600_000 });
      assert.equal(s.isErased(kiln), true);
    });
    assert.equal(sweepBefore(online.r.app.tenants.root, Date.now()), 0, "the copy from before never had it, and stays");
    assert.equal(Object.keys((JSON.parse(noted()) as { rows: Record<string, unknown> }).rows).includes(kiln), false);
  });

  test("something erased at once since then isn't kept in the copy: the copy goes at the next look", async () => {
    const { laptop, online, choir } = await twoLives();
    await online.bring(await laptop.exported());
    const root = online.r.app.tenants.root;
    assert.equal(sweepBefore(root, Date.now()), 0);
    await online.r.app.tenants.close(online.storeId);
    const store = Store.open({ dir: join(online.tenant, "store") });
    holdForRemoval(store, choir);
    sweepHeldRemovals(store, { now: Date.now() + 25 * 3_600_000 });
    assert.equal(store.isErased(choir), true);
    store.close();
    assert.equal(sweepBefore(root, Date.now()), 1);
    assert.equal(existsSync(join(online.tenant, BEFORE_MERGE)), false);
  });

  test("an erase the file brought itself, of something still online: nothing keeps its words, and the page doesn't promise a way back", async () => {
    const MOVE = "Odile is moving to the coast in the spring.";
    const { laptop, online } = await twoLives();
    const id = await laptop.remember({ title: "Odile's move", text: MOVE });
    assert.equal((await online.bring(await laptop.exported())).status, 200);
    assert.ok((await online.recall("Odile moving coast spring")).includes(id));
    // That day over, so the next merge has a copy of its own.
    assert.equal(sweepBefore(online.r.app.tenants.root, Date.now() + BEFORE_MERGE_MS + 1), 1);
    await laptop.remove(id);
    assert.deepEqual(sweepHeldRemovals(laptop.server.counterpart.store, { now: Date.now() + 25 * 3_600_000 }).failed, []);
    const res = await online.bring(await laptop.exported());
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.ok(String(res.body["words"]).includes("This can't be undone: something you had deleted for good"), JSON.stringify(res.body));
    assert.equal(existsSync(join(online.tenant, BEFORE_MERGE)), false);
    await online.r.app.tenants.close(online.storeId);
    // The online memory's own removal, which its worker runs every few minutes.
    const store = Store.open({ dir: join(online.tenant, "store") });
    assert.deepEqual(sweepHeldRemovals(store, { now: Date.now() }).failed, []);
    store.close();
    assert.equal(readFileSync(online.db).includes("moving to the coast"), false);
  });

  test("a copy kept for a swap that never came isn't offered: nothing was put together", async () => {
    const { online } = await twoLives();
    await online.r.app.tenants.close(online.storeId);
    keepFirst(online.tenant, online.db, Date.now(), 0);
    assert.equal(online.door().wayBack(online.personId), null);
    assert.equal(existsSync(join(online.tenant, BEFORE_MERGE)), false);
    assert.ok((await online.recall("choir practice library")).includes("Thursdays"));
  });

  test("not while a computer keeps in step with it: that would bring the same things in again", async () => {
    const { laptop, online } = await twoLives();
    await online.bring(await laptop.exported());
    await online.r.app.tenants.close(online.storeId);
    const register = (left: number | null): void => {
      const db = openDb(online.db);
      try {
        db.run("INSERT OR REPLACE INTO sync_computers (id, name, level, first_at, seen_at, left_at) VALUES ('cmp_invented', NULL, 1, 1, 1, ?)", left);
      } finally {
        db.close();
      }
    };
    register(null);
    const r = await online.door().undo(online.personId);
    assert.ok(!r.ok && r.words === MOVE_IN_WORDS.syncing, JSON.stringify(r));
    assert.notEqual(online.door().wayBack(online.personId), null, "still there for after it is disconnected");
    await online.r.app.tenants.close(online.storeId);
    register(2);
    assert.ok((await online.door().undo(online.personId)).ok);
  });

  test("the copy goes after a day, and by the time a delete in it is due", async () => {
    const { laptop, online } = await twoLives();
    const at = Date.now();
    await online.bring(await laptop.exported());
    const root = online.r.app.tenants.root;
    assert.equal(sweepBefore(root, at + BEFORE_MERGE_MS - 60_000), 0);
    assert.ok(beforeOf(online.tenant, at)!.until <= Date.now() + BEFORE_MERGE_MS);
    assert.equal(sweepBefore(root, Date.now() + BEFORE_MERGE_MS), 1);
    assert.equal(existsSync(join(online.tenant, BEFORE_MERGE)), false);
  });

  test("a server killed while it makes the copy leaves nothing that is taken for one; the next time makes it whole", async () => {
    const tenant = join(tmp.root, "t");
    const store = Store.open({ dir: join(tenant, "store") });
    closers.push(() => store.close());
    store.put({ type: "memory", kind: "fact", body: "The invented ferry leaves at nine.", salience: { novelty: null, relevance: 0.5, emotional: 0, predictive: 0 } });
    const db = openDb(join(store.dir, DATABASE_FILE));
    db.exec("CREATE TABLE padding (x BLOB)");
    db.exec("WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 300) INSERT INTO padding SELECT randomblob(1000000) FROM n");
    db.close();
    const script = join(tmp.root, "copy.ts");
    const from = (path: string): string => JSON.stringify(pathToFileURL(join(import.meta.dirname, path)).href);
    writeFileSync(script, `import { Store } from ${from("../../src/core/store/index.ts")};\nimport { copyBefore } from ${from("../src/move-in-merge.ts")};\nconst [tenant, dir] = process.argv.slice(2) as [string, string];\ncopyBefore(tenant, Store.open({ dir }), Date.now());\n`);
    const child = spawn(process.execPath, [...scriptArgs(script), tenant, store.dir], { stdio: "ignore", env: { ...process.env, COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1" } });
    const gone = new Promise((done) => child.once("exit", (_code, signal) => done(signal)));
    const dir = join(tenant, BEFORE_MERGE);
    const most = (): number => (existsSync(dir) ? Math.max(0, ...readdirSync(dir).map((f) => statSync(join(dir, f), { throwIfNoEntry: false })?.size ?? 0)) : 0);
    while (most() < 1_000_000 && child.exitCode === null) await new Promise((r) => setTimeout(r, 1));
    child.kill("SIGKILL");
    assert.equal(await gone, "SIGKILL");
    assert.ok(most() < statSync(join(store.dir, DATABASE_FILE)).size, "it was cut short");

    assert.equal(beforeOf(tenant, Date.now()), null);
    assert.equal(copyBefore(tenant, store, Date.now()), true);
    const copy = openDb(beforeOf(tenant, Date.now())!.db);
    try {
      assert.equal(copy.get<{ n: number }>("SELECT COUNT(*) AS n FROM padding")?.n, 300);
      assert.equal(copy.get<{ n: number }>("SELECT COUNT(*) AS n FROM memories")?.n, store.list().length);
    } finally {
      copy.close();
    }
  });
});
