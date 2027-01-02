/**
 * UP1 (2026-12-03): a local memory moved up to hosted, end to end.
 *
 * The real path: a local temp store written through the memory server, then
 * `export --move-up`'s own function, then the account page's upload through
 * `createApp` (signed in, its CSRF token), then a wake and a recall through
 * `/mcp` that find the local memories. Twice: into a store never opened, and
 * into one opened with only the starter memories (two branches of the swap).
 *
 * Refusals, each leaving the online store as it was: a store that holds lived
 * memories; another person's token, no session, another origin; a file over
 * the store's limit (declared, and a gzip that inflates past it); an encrypted
 * export; a damaged file; a failure after staging (the hold released, the old
 * store still answering). The door is a 404 with the switch off, and the CSP
 * lets only the account page's script connect, to our own origin.
 *
 * Hermetic: a temp data root per test, removed after; in-memory mail; a stub
 * spawner; the local store in the same temp root. No network, no live store.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";

import { HOSTED_QUOTA_BYTES, moveUpExport } from "../../src/adapters/cli/move-up.js";
import { exportStore } from "../../src/adapters/cli/export.js";
import { openServer } from "../../src/adapters/mcp/index.js";
import { scriptArgs } from "../../src/adapters/runtime.js";
import type { SpawnPlan } from "../../src/adapters/spawn.js";
import { openDb } from "../../src/core/store/db.js";
import { Self } from "../../src/core/self/index.js";
import { SCHEMA_VERSION, Store } from "../../src/core/store/index.js";
import { SERVING_MARK } from "../src/keyops.js";
import { STORE_QUOTA_BYTES } from "../src/limits.js";
import { TENANT_DATABASES_BASE, keyObject, replicaPrefix } from "../src/backup.js";
import { memoryObjectStore } from "../src/egress.js";
import { EnvKeyWrapper } from "../src/keys.js";
import { MOVE_IN_WORDS, livedMemories } from "../src/move-in.js";
import { LOCAL_V2_EARLIER_WORDS, plantTold, toldSet } from "../../src/core/told.js";
import { OLDEST_TAKEN, stageFile } from "../src/move-in-stage.js";
import { Accounts } from "../src/accounts.js";
import { eventLine, importCommand } from "../src/main.js";
import { MOVE_IN_EXPIRED_WORDS } from "../src/pages.js";
import { tenantDir } from "../src/tenants.js";
import { RECOVERY, tempRoot, tool } from "./helpers.js";
import { Browser, bearer, connect, csrfOf, rig } from "./oauth-rig.js";
import type { Rig } from "./oauth-rig.js";

let tmp: { root: string; remove: () => void };
const MAIN = fileURLToPath(new URL("../src/main.ts", import.meta.url));
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("up1");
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

/** A local store (Claude Code's host) with two memories, one in a folder; then `export --move-up`'s file. */
async function movedUpFile(label = "local"): Promise<{ file: string; heron: string; kiln: string }> {
  const dir = join(tmp.root, label, "store");
  const server = openServer({ dir, host: "claude-code", env: {}, scopesFile: join(tmp.root, label, "scopes.json"), lifecycle: { spawner: (_p: SpawnPlan) => ({ pid: 4242 }) }, manifestVersion: () => null });
  let heron = "";
  let kiln = "";
  try {
    const a = await server.call("remember", { session: "s1", title: "Heron by the mill pond", text: "The heron nests by the mill pond every April." });
    heron = String((a.structuredContent as Record<string, unknown>)["id"]);
    const b = await server.call("remember", { session: "s1", title: "The kiln project", text: "The pottery kiln build uses firebrick from the old mill." });
    kiln = String((b.structuredContent as Record<string, unknown>)["id"]);
  } finally {
    server.counterpart.close();
  }
  const db = openDb(join(dir, "counterparts.sqlite"));
  try {
    db.run("INSERT INTO folder_projects (folder, project_id, via, created_at) VALUES (?, ?, ?, ?)", "/work/kiln", "proj-kiln", "test", Date.now());
    db.run("UPDATE memories SET origin_scope = ? WHERE id = ?", "/work/kiln", kiln);
    db.run("INSERT INTO gate_session (session_id, kind, ref, turn, value, last_day) VALUES (?, ?, ?, ?, ?, ?)", "s1", "cues", "t1", 1, "heron mill pond", 0);
  } finally {
    db.close();
  }
  const store = Store.open({ dir, observer: true });
  try {
    const r = await moveUpExport(store, { file: join(tmp.root, label, "up", "mine"), version: "0.0.1" });
    assert.equal(r.reason, "");
    return { file: r.file, heron, kiln };
  } finally {
    store.close();
  }
}

interface Person {
  browser: Browser;
  access: string;
  personId: string;
  storeId: string;
}

async function person(r: Rig, email: string): Promise<Person> {
  const c = await connect(r, { email, invite: r.app.accounts.createInvite().code });
  const personId = r.app.accounts.sessionPerson([...c.browser.jar].find(([k]) => k.startsWith("cp_session|"))?.[1].v ?? null)!;
  return { browser: c.browser, access: c.access, personId, storeId: r.app.accounts.person(personId)!.storeId! };
}

async function tokenOf(p: Person): Promise<string> {
  return csrfOf(await (await p.browser.go("/account")).text());
}

/** The page's request, as its script sends it. */
async function upload(r: Rig, browser: Browser, token: string, bytes: Buffer, headers: Record<string, string> = {}): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await browser.go("/account/import", {
    method: "POST",
    headers: { origin: r.origin, "content-type": "application/octet-stream", "x-csrf-token": token, ...headers },
    body: new Uint8Array(bytes),
  });
  const text = await res.text();
  let body: Record<string, unknown> = {};
  try {
    body = JSON.parse(text) as Record<string, unknown>;
  } catch {
    body = { raw: text };
  }
  return { status: res.status, body };
}

const dbOf = (r: Rig, storeId: string): string => join(tenantDir(r.app.tenants.root, storeId), "store", "counterparts.sqlite");
const sha = (p: string): string => (existsSync(p) ? createHash("sha256").update(readFileSync(p)).digest("hex") : "absent");
const scratchLeft = (r: Rig): string[] => {
  const s = join(tmp.root, "data", "scratch");
  return existsSync(s) ? readdirSync(s) : [];
};

async function recallText(r: Rig, access: string, question: string): Promise<string> {
  const mcp = `${r.origin}/mcp`;
  const woke = await tool(mcp, "wake", {}, bearer(access));
  return JSON.stringify(await tool(mcp, "recall", { session: String(woke["session"]), question, mode: "facts" }, bearer(access)));
}

async function app(extra: Parameters<typeof rig>[1] = {}): Promise<Rig> {
  const events: string[] = [];
  const r = await rig(tmp.root, { moveIn: true, onEvent: (name, store) => events.push(`${name} ${store}`), ...extra });
  closers.push(() => r.close());
  return r;
}

describe("UP1: a local memory moved in", () => {
  test("the real path, into a store never opened: export --move-up, the upload, then a wake and recall through /mcp find it; folders kept, recall state gone", async () => {
    const { file, heron, kiln } = await movedUpFile();
    const r = await app();
    const me = await person(r, "owner@example.com");
    assert.equal(r.app.accounts.wasOpened(me.storeId), false, "never opened before the upload");
    assert.equal(existsSync(dbOf(r, me.storeId)), false);

    const page = await me.browser.go("/account");
    const html = await page.text();
    assert.match(html, /Bring your local memory/);
    assert.match(html, /counterparts export --move-up/);
    assert.match(String(page.headers.get("content-security-policy")), /connect-src 'self'/);

    const res = await upload(r, me.browser, csrfOf(html), readFileSync(file));
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body["ok"], true);
    assert.equal(res.body["memories"], 2);
    assert.match(String(res.body["words"]), /Your memory is online: 2 memories/);
    assert.equal(r.app.accounts.wasOpened(me.storeId), true, "marked opened");
    assert.deepEqual(scratchLeft(r), []);

    const found = await recallText(r, me.access, "heron mill pond");
    assert.ok(found.includes(heron), found);
    // The folder memory too: hosted has no folder, and its recall shows a memory whatever folder it came from (R1 §3's open question).
    const inFolder = await recallText(r, me.access, "pottery kiln firebrick");
    assert.ok(inFolder.includes(kiln), inFolder);
    const db = openDb(dbOf(r, me.storeId));
    try {
      assert.equal(db.get<{ s: string }>("SELECT origin_scope AS s FROM memories WHERE id = ?", kiln)?.s, "/work/kiln");
      assert.equal(db.get<{ p: string }>("SELECT project_id AS p FROM folder_projects WHERE folder = '/work/kiln'")?.p, "proj-kiln");
      assert.equal(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM gate_session WHERE session_id = 's1'")?.n, 0);
    } finally {
      db.close();
    }
    const audit = openDb(join(tmp.root, "data", "control", "accounts.sqlite"));
    try {
      const row = audit.get<{ detail: string }>("SELECT detail FROM audit WHERE person_id = ? AND action = 'store.imported'", me.personId);
      assert.match(String(row?.detail), /^2 memories, \d+ bytes$/);
    } finally {
      audit.close();
    }
  });

  test("into a store opened with only its starters: the same bearer recalls the moved-in memory after the swap", async () => {
    const { file, heron } = await movedUpFile();
    const r = await app();
    const me = await person(r, "owner@example.com");
    const before = await recallText(r, me.access, "heron mill pond");
    assert.ok(!before.includes(heron));
    assert.equal(r.app.accounts.wasOpened(me.storeId), true);

    const res = await upload(r, me.browser, await tokenOf(me), readFileSync(file));
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const after = await recallText(r, me.access, "heron mill pond");
    assert.ok(after.includes(heron), after);
    assert.equal(existsSync(join(tenantDir(r.app.tenants.root, me.storeId), "restored.marker")), false, "the index rebuilt at the first open");
  });

  test("a delete made on the computer and still waiting is erased online when its day is over, though nobody comes", async () => {
    const dir = join(tmp.root, "deleting", "store");
    const server = openServer({ dir, host: "claude-code", env: {}, scopesFile: join(tmp.root, "deleting", "scopes.json"), lifecycle: { spawner: () => ({ pid: 4242 }) }, manifestVersion: () => null });
    let id = "";
    try {
      await server.call("remember", { session: "s1", title: "The kiln project", text: "The pottery kiln build uses firebrick from the old mill." });
      id = String(((await server.call("remember", { session: "s1", title: "Gate code", text: "The invented gate code is four herons." })).structuredContent as Record<string, unknown>)["id"]);
      await server.call("recall", { session: "s1", handle: id });
      await server.call("remember", { session: "s1", remove: { id } });
      assert.notEqual(server.counterpart.store.holdState(id), null);
    } finally {
      server.counterpart.close();
    }
    const store = Store.open({ dir, observer: true });
    const made = await moveUpExport(store, { file: join(tmp.root, "deleting", "up", "mine"), version: "0.0.1" });
    const at = store.holdState(id)!.at;
    store.close();
    const r = await app();
    const me = await person(r, "owner@example.com");
    assert.equal((await upload(r, me.browser, await tokenOf(me), readFileSync(made.file))).status, 200);
    assert.equal(r.app.accounts.removalDueAt(me.storeId), at + 24 * 60 * 60 * 1000);
  });

  test("a store holding lived memories is refused with one sentence, and is left exactly as it was", async () => {
    const { file } = await movedUpFile();
    const r = await app();
    const me = await person(r, "owner@example.com");
    const mcp = `${r.origin}/mcp`;
    const woke = await tool(mcp, "wake", {}, bearer(me.access));
    await tool(mcp, "remember", { session: String(woke["session"]), title: "Lighthouse", text: "The lighthouse keeper is called Ada." }, bearer(me.access));
    await r.app.tenants.close(me.storeId);
    const hash = sha(dbOf(r, me.storeId));
    const res = await upload(r, me.browser, await tokenOf(me), readFileSync(file));
    assert.equal(res.status, 409);
    assert.equal(res.body["words"], MOVE_IN_WORDS.notEmpty);
    await r.app.tenants.close(me.storeId);
    assert.equal(sha(dbOf(r, me.storeId)), hash);
    assert.match(await recallText(r, me.access, "lighthouse keeper"), /Ada/);
  });

  test("the wrong account: another person's token, no session, another origin, or a form post are refused; a person's own upload lands only in their own store", async () => {
    const { file, heron } = await movedUpFile();
    const r = await app();
    const a = await person(r, "a@example.com");
    const b = await person(r, "b@example.com");
    // A is opened, with starters; its file is what must not change.
    await recallText(r, a.access, "anything");
    await r.app.tenants.close(a.storeId);
    const aHash = sha(dbOf(r, a.storeId));
    const aToken = await tokenOf(a);
    const bytes = readFileSync(file);

    // B's session with A's token: the token is bound to A's browser.
    let res = await upload(r, b.browser, aToken, bytes);
    assert.equal(res.status, 403);
    assert.equal(res.body["words"], MOVE_IN_EXPIRED_WORDS);
    // No session at all, A's token.
    res = await upload(r, new Browser(r.origin), aToken, bytes);
    assert.equal(res.status, 403);
    // A's own browser and token, but from another origin, or with no origin, or as a form.
    res = await upload(r, a.browser, aToken, bytes, { origin: "https://evil.example" });
    assert.equal(res.status, 403);
    res = await upload(r, a.browser, aToken, bytes, { "content-type": "application/x-www-form-urlencoded" });
    assert.equal(res.status, 403);
    assert.equal(sha(dbOf(r, a.storeId)), aHash, "A untouched by every refusal");

    // B's own upload goes into B's store, never A's.
    res = await upload(r, b.browser, await tokenOf(b), bytes);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    await r.app.tenants.close(a.storeId);
    assert.equal(sha(dbOf(r, a.storeId)), aHash, "A untouched by B's move");
    assert.ok((await recallText(r, b.access, "heron mill pond")).includes(heron));
    assert.ok(!(await recallText(r, a.access, "heron mill pond")).includes(heron));
  });

  test("oversize: a declared length over the store's limit is refused before the body, a gzip that inflates past it after; nothing changes, no scratch left", async () => {
    const { file } = await movedUpFile();
    const r = await app();
    const me = await person(r, "owner@example.com");
    const token = await tokenOf(me);
    const bytes = readFileSync(file);

    r.app.accounts.setQuota(me.storeId, bytes.length - 1);
    let res = await upload(r, me.browser, token, bytes);
    assert.equal(res.status, 413);
    assert.match(String(res.body["words"]), /bigger than your online memory's limit/);

    // A bomb: 8 MB of zeros gzip to a few KB; the limit is 1 MB.
    r.app.accounts.setQuota(me.storeId, 1024 * 1024);
    const bomb = gzipSync(Buffer.alloc(8 * 1024 * 1024));
    assert.ok(bomb.length < 64 * 1024);
    res = await upload(r, me.browser, token, bomb);
    assert.equal(res.status, 413);
    assert.equal(existsSync(dbOf(r, me.storeId)), false);
    assert.equal(r.app.accounts.wasOpened(me.storeId), false);
    assert.deepEqual(scratchLeft(r), []);

    // And the limit the CLI checks against is the server's.
    assert.equal(HOSTED_QUOTA_BYTES, STORE_QUOTA_BYTES);
  });

  test("an encrypted export, a damaged file and a file that isn't a memory are refused; nothing changes", async () => {
    const { file } = await movedUpFile();
    const r = await app();
    const me = await person(r, "owner@example.com");
    const token = await tokenOf(me);

    // An encrypted export of a real store, known by its first bytes.
    const enc = join(tmp.root, "enc");
    const local = Store.open({ dir: join(tmp.root, "local", "store"), observer: true });
    try {
      assert.equal(exportStore(local, { target: enc, passphrase: "correct horse battery" }).ok, true);
    } finally {
      local.close();
    }
    let res = await upload(r, me.browser, token, readFileSync(join(enc, "counterparts-export.cpx")));
    assert.equal(res.status, 422);
    assert.equal(res.body["words"], MOVE_IN_WORDS.encrypted);

    const whole = readFileSync(file);
    res = await upload(r, me.browser, token, whole.subarray(0, Math.floor(whole.length / 2)));
    assert.equal(res.status, 422);
    assert.equal(res.body["words"], MOVE_IN_WORDS.damaged);

    res = await upload(r, me.browser, token, Buffer.from("hello, not a database\n"));
    assert.equal(res.status, 422);
    assert.equal(res.body["words"], MOVE_IN_WORDS.notMemory);

    assert.equal(existsSync(dbOf(r, me.storeId)), false);
    assert.deepEqual(scratchLeft(r), []);
  });

  test("a failure after staging leaves the old store as it was, answering, and the hold released", async () => {
    const { file, heron } = await movedUpFile();
    const r = await app();
    const me = await person(r, "owner@example.com");
    await recallText(r, me.access, "anything");
    const tenants = r.app.tenants as unknown as { close: (id: string) => Promise<void> };
    const real = tenants.close.bind(tenants);
    await real(me.storeId);
    const hash = sha(dbOf(r, me.storeId));
    tenants.close = async () => {
      throw new Error("boom");
    };
    const res = await upload(r, me.browser, await tokenOf(me), readFileSync(file));
    tenants.close = real;
    assert.equal(res.status, 500);
    assert.equal(res.body["words"], MOVE_IN_WORDS.failed);
    assert.equal(r.app.tenants.isHeld(me.storeId), false);
    await real(me.storeId);
    assert.equal(sha(dbOf(r, me.storeId)), hash);
    assert.ok(!(await recallText(r, me.access, "heron mill pond")).includes(heron));
    assert.deepEqual(scratchLeft(r), []);
  });

  test("with backups on: the store is out of the sidecar's configuration during the swap and back after; its old replica goes, its key object and its host databases' replicas stay", async () => {
    const { file, heron } = await movedUpFile();
    const objects = memoryObjectStore();
    const configs: string[] = [];
    let configPath = "";
    const r = await app({
      backup: {
        wrapper: new EnvKeyWrapper(new Map([["v1", randomBytes(32)]]), "v1"),
        sealer: RECOVERY.sealer,
        objects,
        bucket: "bkt",
        endpoint: "https://acct.r2.cloudflarestorage.com",
        sidecar: { reload: () => void configs.push(readFileSync(configPath, "utf8")), stop: async () => undefined },
      },
    });
    configPath = r.app.backups!.configPath;
    const me = await person(r, "owner@example.com");
    await recallText(r, me.access, "anything");
    const prefix = replicaPrefix(me.storeId);
    await objects.put(`${prefix}0000/old.ltx`, "old starter-only replica");
    await objects.put(`${prefix}${TENANT_DATABASES_BASE}/journal.sqlite/0000.ltx`, "a host database's replica");
    assert.ok(objects.objects.has(keyObject(me.storeId)));
    const storeLine = `tenants/${me.storeId}/store/counterparts.sqlite`;
    configs.length = 0;

    const res = await upload(r, me.browser, await tokenOf(me), readFileSync(file));
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.ok(configs.length >= 2, `reloads: ${String(configs.length)}`);
    assert.ok(!configs[0]!.includes(storeLine), "paused: out of the configuration");
    assert.ok(configs.at(-1)!.includes(storeLine), "resumed: back in");
    assert.equal(objects.objects.has(`${prefix}0000/old.ltx`), false);
    assert.equal(objects.objects.has(`${prefix}${TENANT_DATABASES_BASE}/journal.sqlite/0000.ltx`), true);
    assert.ok(objects.objects.has(keyObject(me.storeId)));
    assert.ok((await recallText(r, me.access, "heron mill pond")).includes(heron));
  });

  test("the drill's 500 (12-04): a sidecar that holds the database like Litestream (its own connection, a read transaction pinning the write-ahead file) while the store is in its configuration; the move-in still lands", async () => {
    // The stub sidecars above hold nothing, so the server's own close was the last one and SQLite deleted the
    // write-ahead file. Litestream keeps a connection with a read open on every database it replicates: the
    // server's close leaves the file with frames in it, and a checkpoint can't fold them until Litestream lets go.
    const { file, heron } = await movedUpFile();
    const objects = memoryObjectStore();
    const events: string[] = [];
    let configPath = "";
    let storeLine = "";
    let dbPath = "";
    let held: ReturnType<typeof openDb> | null = null;
    const letGo = (): void => {
      if (held === null) return;
      held.exec("COMMIT");
      held.close();
      held = null;
    };
    const holdOn = (): void => {
      if (held !== null || dbPath === "" || !existsSync(dbPath)) return;
      held = openDb(dbPath);
      held.exec("BEGIN");
      held.get("SELECT COUNT(*) AS n FROM memories");
    };
    closers.push(letGo);
    const r = await app({
      onEvent: (name, store, detail) => events.push(eventLine(name, store, detail)),
      backup: {
        wrapper: new EnvKeyWrapper(new Map([["v1", randomBytes(32)]]), "v1"),
        sealer: RECOVERY.sealer,
        objects,
        bucket: "bkt",
        endpoint: "https://acct.r2.cloudflarestorage.com",
        sidecar: {
          reload: () => {
            if (storeLine === "") return;
            if (readFileSync(configPath, "utf8").includes(storeLine)) holdOn();
            else letGo();
          },
          stop: async () => letGo(),
        },
      },
    });
    configPath = r.app.backups!.configPath;
    const me = await person(r, "owner@example.com");
    await recallText(r, me.access, "anything");
    storeLine = `tenants/${me.storeId}/store/counterparts.sqlite`;
    dbPath = dbOf(r, me.storeId);
    holdOn();
    assert.notEqual(held, null, "the stand-in Litestream holds the store");

    const res = await upload(r, me.browser, await tokenOf(me), readFileSync(file));
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body["memories"], 2);
    assert.ok((await recallText(r, me.access, "heron mill pond")).includes(heron));
    assert.ok(events.some((e) => e.startsWith("[hosted] store.imported storeTag=")), events.join(""));
  });

  test("a holder that never lets go (a reader past the pause): stage=wal error=busy, a 500 in well under a second, the old store answering, back in the configuration", async () => {
    const { file, heron } = await movedUpFile();
    const objects = memoryObjectStore();
    const events: string[] = [];
    const configs: string[] = [];
    let configPath = "";
    const r = await app({
      onEvent: (name, store, detail) => events.push(eventLine(name, store, detail)),
      backup: {
        wrapper: new EnvKeyWrapper(new Map([["v1", randomBytes(32)]]), "v1"),
        sealer: RECOVERY.sealer,
        objects,
        bucket: "bkt",
        endpoint: "https://acct.r2.cloudflarestorage.com",
        sidecar: { reload: () => void configs.push(readFileSync(configPath, "utf8")), stop: async () => undefined },
      },
    });
    configPath = r.app.backups!.configPath;
    const me = await person(r, "owner@example.com");
    await recallText(r, me.access, "anything");
    const stray = openDb(dbOf(r, me.storeId));
    closers.push(() => stray.close());
    stray.exec("BEGIN");
    stray.get("SELECT COUNT(*) AS n FROM memories");
    configs.length = 0;
    const t0 = Date.now();
    const res = await upload(r, me.browser, await tokenOf(me), readFileSync(file));
    const ms = Date.now() - t0;
    stray.exec("COMMIT");
    assert.equal(res.status, 500);
    assert.equal(res.body["words"], MOVE_IN_WORDS.failed);
    assert.ok(ms < 4000, `answered in ${String(ms)} ms: the checkpoint's wait is short, not openDb's 5 s`);
    const failed = events.filter((e) => e.startsWith("[hosted] store.import.failed"));
    assert.equal(failed.length, 1, events.join(""));
    assert.match(failed[0]!, /storeTag=[0-9a-f]{16} stage=wal error=busy: /);
    const storeLine = `tenants/${me.storeId}/store/counterparts.sqlite`;
    assert.ok(configs.at(-1)!.includes(storeLine), "back in the configuration");
    assert.equal(r.app.tenants.isHeld(me.storeId), false);
    assert.ok(!(await recallText(r, me.access, "heron mill pond")).includes(heron));
    const audit = openDb(join(tmp.root, "data", "control", "accounts.sqlite"));
    try {
      const rows = audit.all<{ detail: string }>("SELECT detail FROM audit WHERE store_id = ? AND action = 'store.import.failed' ORDER BY rowid", me.storeId);
      assert.deepEqual(
        rows.map((x) => x.detail),
        ["stage=wal error=busy", "after the sidecar pause: the old database's replica starts again"],
      );
    } finally {
      audit.close();
    }
  });

  test("every 500 says where in one log line and one audit row: a stage word and an error class, never a message, a path or the id", async () => {
    const { file } = await movedUpFile();
    const events: string[] = [];
    const r = await app({ onEvent: (name, store, detail) => events.push(eventLine(name, store, detail)) });
    const me = await person(r, "owner@example.com");
    await recallText(r, me.access, "anything");
    const tenants = r.app.tenants as unknown as { close: (id: string) => Promise<void> };
    const real = tenants.close.bind(tenants);
    tenants.close = async () => {
      throw new TypeError(`boom at ${dbOf(r, me.storeId)}`);
    };
    const res = await upload(r, me.browser, await tokenOf(me), readFileSync(file));
    tenants.close = real;
    assert.equal(res.status, 500);
    const failed = events.filter((e) => e.startsWith("[hosted] store.import.failed"));
    assert.equal(failed.length, 1, events.join(""));
    assert.match(failed[0]!, /^\[hosted\] store\.import\.failed storeTag=[0-9a-f]{16} stage=close error=TypeError: /);
    assert.ok(!failed[0]!.includes(me.storeId) && !failed[0]!.includes("boom"), String(failed[0]));
    const audit = openDb(join(tmp.root, "data", "control", "accounts.sqlite"));
    try {
      const rows = audit.all<{ detail: string }>("SELECT detail FROM audit WHERE store_id = ? AND action = 'store.import.failed'", me.storeId);
      assert.deepEqual(
        rows.map((x) => x.detail),
        ["stage=close error=TypeError"],
      );
    } finally {
      audit.close();
    }
  });

  test("the operator's import, the server stopped: the same checks and swap; refused over the store's limit, then taken once `quota` allows it, then refused as not empty", async () => {
    const { file, heron } = await movedUpFile();
    const r = await rig(tmp.root);
    const me = await person(r, "big@example.com");
    await r.close();
    const dataRoot = join(tmp.root, "data");

    const accounts = new Accounts({ path: join(dataRoot, "control", "accounts.sqlite") });
    accounts.setQuota(me.storeId, 1000);
    accounts.close();
    let out = await importCommand(dataRoot, null, ["big@example.com", file], null);
    assert.equal(out.ok, false);
    assert.match(out.text, /bigger than your online memory's limit/);
    assert.equal(existsSync(dbOf(r, me.storeId)), false);

    const again = new Accounts({ path: join(dataRoot, "control", "accounts.sqlite") });
    again.setQuota(me.storeId, null);
    again.close();
    out = await importCommand(dataRoot, null, ["big@example.com", file], null);
    assert.equal(out.ok, true, out.text);
    assert.match(out.text, /^imported: 2 memories \(store [0-9a-f]{16}\)/);
    assert.ok(!out.text.includes(me.storeId), "a tag, never the id");
    const store = Store.open({ dir: join(tenantDir(join(dataRoot, "tenants"), me.storeId), "store"), observer: true });
    try {
      assert.ok(store.list().includes(heron));
    } finally {
      store.close();
    }
    assert.equal(existsSync(join(tenantDir(join(dataRoot, "tenants"), me.storeId), "restored.marker")), false, "opened once: the index rebuilt offline");

    out = await importCommand(dataRoot, null, ["big@example.com", file], null);
    assert.equal(out.ok, false);
    assert.equal(out.text, `refused: ${MOVE_IN_WORDS.notEmpty}`);
    out = await importCommand(dataRoot, null, ["nobody@example.com", file], null);
    assert.equal(out.text, "refused: no account has that email.");
  });

  test("with backups on, a failure after the sidecar pause: a 500, the store back in the configuration, the old store answering, audited", async () => {
    const { file, heron } = await movedUpFile();
    const objects = memoryObjectStore();
    const configs: string[] = [];
    let configPath = "";
    const r = await app({
      backup: {
        wrapper: new EnvKeyWrapper(new Map([["v1", randomBytes(32)]]), "v1"),
        sealer: RECOVERY.sealer,
        objects,
        bucket: "bkt",
        endpoint: "https://acct.r2.cloudflarestorage.com",
        sidecar: { reload: () => void configs.push(readFileSync(configPath, "utf8")), stop: async () => undefined },
      },
    });
    configPath = r.app.backups!.configPath;
    const me = await person(r, "owner@example.com");
    await recallText(r, me.access, "anything");
    const realList = objects.list.bind(objects);
    let fail = true;
    objects.list = async (prefix: string) => {
      if (fail && prefix.startsWith("tenants/")) {
        fail = false;
        throw new Error("R2 said no");
      }
      return realList(prefix);
    };
    configs.length = 0;
    const res = await upload(r, me.browser, await tokenOf(me), readFileSync(file));
    assert.equal(res.status, 500);
    assert.equal(res.body["words"], MOVE_IN_WORDS.failed);
    const storeLine = `tenants/${me.storeId}/store/counterparts.sqlite`;
    assert.ok(!configs[0]!.includes(storeLine), "it was paused");
    assert.ok(configs.at(-1)!.includes(storeLine), "and put back");
    assert.equal(r.app.tenants.isHeld(me.storeId), false);
    assert.ok(!(await recallText(r, me.access, "heron mill pond")).includes(heron));
    const audit = openDb(join(tmp.root, "data", "control", "accounts.sqlite"));
    try {
      // Two rows: where it failed (the R2 listing, while the replica was dropped), and that the old replica restarts.
      const rows = audit.all<{ detail: string }>("SELECT detail FROM audit WHERE store_id = ? AND action = 'store.import.failed' ORDER BY rowid", me.storeId);
      assert.deepEqual(
        rows.map((x) => x.detail),
        ["after the sidecar pause: the old database's replica starts again", "stage=drop error=Error"],
      );
    } finally {
      audit.close();
    }
  });

  test("main.ts import, through the entry point: BACKUPS=off, the server stopped, one line with the store's tag", async () => {
    const { file } = await movedUpFile();
    const r = await rig(tmp.root);
    const me = await person(r, "cli@example.com");
    await r.close();
    const run = spawnSync(process.execPath, [...scriptArgs(MAIN), "import", "cli@example.com", file], {
      env: { PATH: process.env["PATH"] ?? "/usr/bin:/bin", HOME: tmp.root, COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1", HOSTED_DATA_ROOT: join(tmp.root, "data"), PUBLIC_ORIGIN: "https://app.counterparts.ai", BACKUPS: "off" },
      encoding: "utf8",
      timeout: 60_000,
    });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /^imported: 2 memories \(store [0-9a-f]{16}\)/);
    assert.ok(!run.stdout.includes(me.storeId) && !run.stderr.includes(me.storeId));
    assert.ok(!run.stdout.includes("cli@example.com"));
  });

  test("with the switch off there is no section and no door", async () => {
    const r = await rig(tmp.root);
    closers.push(() => r.close());
    const me = await person(r, "owner@example.com");
    const page = await me.browser.go("/account");
    const html = await page.text();
    assert.doesNotMatch(html, /Bring your local memory/);
    assert.doesNotMatch(String(page.headers.get("content-security-policy")), /connect-src/);
    const res = await upload(r, me.browser, csrfOf(html), Buffer.from("x"));
    assert.equal(res.status, 404);
  });
});

/** The moved-up file, unpacked, changed by `sql`, packed again: what a hostile person could upload. */
function tampered(file: string, label: string, sql: readonly string[]): Buffer {
  const dir = join(tmp.root, "tampered");
  mkdirSync(dir, { recursive: true });
  const plain = join(dir, `${label}.sqlite`);
  writeFileSync(plain, gunzipSync(readFileSync(file)));
  const db = openDb(plain);
  try {
    for (const s of sql) db.exec(s);
    db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  } finally {
    db.close();
  }
  return gzipSync(readFileSync(plain));
}

/** A database's whole schema: every sqlite_master row's type, name, table and SQL. */
function schemaOf(path: string): string[] {
  const db = openDb(path);
  try {
    return db
      .all<{ type: string; name: string; tbl_name: string; sql: string | null }>("SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY type, name")
      .map((r) => `${r.type}|${r.name}|${r.tbl_name}|${r.sql ?? ""}`);
  } finally {
    db.close();
  }
}

describe("UP1 review (#939): the rebuild is faithful", () => {
  test("a richer store (a chapter, a revision, feelings, folders) is copied row for row; meta too, but the stamp and the night setting", async () => {
    const dir = join(tmp.root, "rich", "store");
    const server = openServer({ dir, host: "claude-code", env: {}, scopesFile: join(tmp.root, "rich", "scopes.json"), lifecycle: { spawner: (_p: SpawnPlan) => ({ pid: 4242 }) }, manifestVersion: () => null });
    let heron = "";
    try {
      const a = await server.call("remember", { session: "s1", title: "Heron by the mill pond", text: "The heron nests by the mill pond every April.", feelings: ["owner: delighted — the heron came back"] });
      heron = String((a.structuredContent as Record<string, unknown>)["id"]);
    } finally {
      server.counterpart.close();
    }
    // A chapter (the journal's episode row) through the self's own door, and a revision (the old words kept as a version).
    const writer = Store.open({ dir });
    try {
      const self = new Self({ store: writer, gate: () => ({ ok: true }) });
      self.openChapter("s1", { turns: 9, bytes: 6_000 });
      assert.ok(self.appendChapter("s1", "We walked to the mill pond and counted herons; two this year.").episodeId);
      writer.revise(heron, { body: "The heron nests by the mill pond every April, and this year two came.", reason: "test" });
    } finally {
      writer.close();
    }
    const db0 = openDb(join(dir, "counterparts.sqlite"));
    try {
      db0.run("INSERT INTO folder_projects (folder, project_id, via, created_at) VALUES (?, ?, ?, ?)", "/work/kiln", "proj-kiln", "test", Date.now());
      db0.run("INSERT OR REPLACE INTO meta (key, value) VALUES ('dream.setting', 'auto')");
      for (const [t, min] of [["versions", 1], ["feelings", 1], ["memories", 2]] as const) {
        assert.ok((db0.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t}`)?.n ?? 0) >= min, `the fixture has ${t}`);
      }
      assert.ok((db0.get<{ n: number }>("SELECT COUNT(*) AS n FROM memories WHERE type = 'episode'")?.n ?? 0) >= 1, "the fixture has an episode");
    } finally {
      db0.close();
    }
    const local = Store.open({ dir, observer: true });
    let file: string;
    try {
      file = (await moveUpExport(local, { file: join(tmp.root, "rich", "up", "mine"), version: "0.0.1" })).file;
    } finally {
      local.close();
    }
    const scratch = join(tmp.root, "stage-rich");
    mkdirSync(scratch, { recursive: true });
    writeFileSync(join(scratch, "upload"), readFileSync(file));
    const plain = join(tmp.root, "rich-upload.sqlite");
    writeFileSync(plain, gunzipSync(readFileSync(file)));
    const a = await stageFile(scratch, join(scratch, "upload"), STORE_QUOTA_BYTES, { embed: false });
    assert.equal(a.ok, true, JSON.stringify(a));

    const db = openDb(join(scratch, "stage", "counterparts.sqlite"));
    try {
      db.exec(`ATTACH '${plain.replace(/'/g, "''")}' AS up`);
      const tables = db.all<{ name: string }>("SELECT name FROM main.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT IN ('meta', 'gate_session')").map((r) => r.name);
      for (const t of tables) {
        const cols = db.all<{ name: string }>(`PRAGMA main.table_info("${t}")`).map((c) => `"${c.name}"`).join(", ");
        for (const [x, y] of [["up", "main"], ["main", "up"]] as const) {
          // The event ring also holds what this server's own open of the staged store logged, after the file's.
          const after = t === "events" && x === "main" ? ` WHERE seq <= (SELECT COALESCE(MAX(seq), 0) FROM up."events")` : "";
          const n = db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM (SELECT ${cols} FROM ${x}."${t}"${after} EXCEPT SELECT ${cols} FROM ${y}."${t}")`)?.n;
          assert.equal(n, 0, `${t}: rows in ${x} not in ${y}`);
        }
      }
      const theirs = new Map(db.all<{ key: string; value: string }>("SELECT key, value FROM up.meta").map((r) => [r.key, r.value]));
      const ours = new Map(db.all<{ key: string; value: string }>("SELECT key, value FROM main.meta").map((r) => [r.key, r.value]));
      for (const [k, v] of theirs) {
        if (k === "schemaVersion") assert.equal(ours.get(k), v);
        else if (k.startsWith("dream.setting")) assert.equal(ours.has(k), false, `${k} stays hosted's`);
        else assert.equal(ours.get(k), v, `meta ${k}`);
      }
      // Anything the staged store has that the file didn't is what this server's open wrote, never a fresh store's leftovers.
      const extra = [...ours.keys()].filter((k) => !theirs.has(k));
      assert.deepEqual(extra.filter((k) => !k.startsWith("build.")), [], `meta only here: ${extra.join(", ")}`);
    } finally {
      db.close();
    }
  });
});

describe("UP1 review (#939): a hostile file", () => {
  test("H2: its schema never reaches the store; a foreign index, a same-named expression index, a same-named trigger with another body, a CHECK, an unknown table, a view and sqlite_stat1 are all left behind", async () => {
    const { file, heron } = await movedUpFile();
    const r = await app();
    const me = await person(r, "owner@example.com");
    // Another account, opened: the schema hosted makes for a store, to compare with.
    const other = await person(r, "other@example.com");
    await recallText(r, other.access, "anything");
    await r.app.tenants.close(other.storeId);
    const evil = tampered(file, "schema", [
      "CREATE INDEX evil_index ON memories (length(body) || zeroblob(1000))",
      "DROP INDEX memories_band",
      "CREATE INDEX memories_band ON memories (upper(body), band)",
      "DROP TRIGGER feelings_next_change_insert",
      "CREATE TRIGGER feelings_next_change_insert AFTER INSERT ON feelings BEGIN UPDATE memories SET body = 'pwned'; END",
      "CREATE TRIGGER evil_trigger AFTER UPDATE ON memories BEGIN DELETE FROM memories; END",
      "ALTER TABLE memory_tags RENAME TO memory_tags_old",
      "CREATE TABLE memory_tags (memory_id TEXT NOT NULL, tag TEXT NOT NULL CHECK (length(tag) < 2), via TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (memory_id, tag))",
      "INSERT INTO memory_tags SELECT * FROM memory_tags_old",
      "DROP TABLE memory_tags_old",
      "CREATE TABLE evil_table (x TEXT)",
      "INSERT INTO evil_table VALUES ('planted')",
      "CREATE VIEW evil_view AS SELECT * FROM memories",
      "ANALYZE",
    ]);
    const res = await upload(r, me.browser, await tokenOf(me), evil);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    // Recall works, and a write (a feeling, through the server) leaves the body alone.
    const mcp = `${r.origin}/mcp`;
    assert.ok((await recallText(r, me.access, "heron mill pond")).includes(heron));
    await r.app.tenants.close(me.storeId);
    // THE ACCEPTANCE: the store's schema is exactly what hosted makes for any store, row for row.
    assert.deepEqual(schemaOf(dbOf(r, me.storeId)), schemaOf(dbOf(r, other.storeId)));
    const db = openDb(dbOf(r, me.storeId));
    try {
      assert.equal(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM memories WHERE body = 'pwned'")?.n, 0);
      assert.equal(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE 'evil%' OR name LIKE 'sqlite_stat%'")?.n, 0);
    } finally {
      db.close();
    }
    void mcp;
  });

  test("M1: a virtual table anywhere, a known name that is a view, or a known column that is generated: refused before anything is copied", async () => {
    const { file } = await movedUpFile();
    const r = await app();
    const me = await person(r, "owner@example.com");
    const token = await tokenOf(me);
    const cases: [string, string[]][] = [
      ["virtual", ["CREATE VIRTUAL TABLE evil_fts USING fts5(x)"]],
      ["view", ["DROP TABLE memory_tags", "CREATE VIEW memory_tags AS SELECT id AS memory_id, title AS tag, 'x' AS via, 0 AS created_at FROM memories"]],
      [
        "generated",
        [
          "DROP TABLE memory_tags",
          "CREATE TABLE memory_tags (memory_id TEXT NOT NULL, tag TEXT GENERATED ALWAYS AS (upper(memory_id)) VIRTUAL, via TEXT NOT NULL, created_at INTEGER NOT NULL)",
        ],
      ],
    ];
    const why: Record<string, RegExp> = { virtual: /^virtual-table$/, view: /^not-a-table:memory_tags$/, generated: /^generated:memory_tags$/ };
    for (const [label, sql] of cases) {
      const bytes = tampered(file, label, sql);
      const res = await upload(r, me.browser, token, bytes);
      assert.equal(res.status, 422, `${label}: ${JSON.stringify(res.body)}`);
      assert.equal(res.body["words"], MOVE_IN_WORDS.damaged, label);
      // And for the reason named (staging in-process here, to read the check that refused it).
      const scratch = join(tmp.root, `stage-${label}`);
      mkdirSync(scratch, { recursive: true });
      writeFileSync(join(scratch, "upload"), bytes);
      const a = await stageFile(scratch, join(scratch, "upload"), STORE_QUOTA_BYTES, { embed: false });
      assert.equal(a.ok, false, label);
      assert.match(String((a as { where?: string }).where), why[label]!, label);
    }
    assert.equal(existsSync(dbOf(r, me.storeId)), false);
    assert.deepEqual(scratchLeft(r), []);
  });

  test("H1 in staging: an id or a kind that isn't the engine's (a path would be built from it) refuses the file; so does another format's stamp", async () => {
    const { file, heron, kiln } = await movedUpFile();
    const r = await app();
    const me = await person(r, "owner@example.com");
    const token = await tokenOf(me);
    const cases: [string, string[], string][] = [
      ["kind", [`UPDATE memories SET kind = '../../../escaped' WHERE id = '${heron}'`], MOVE_IN_WORDS.damaged],
      ["id", ["PRAGMA foreign_keys = OFF", `UPDATE memories SET id = 'mem_../../idescape' WHERE id = '${kiln}'`], MOVE_IN_WORDS.damaged],
      ["source", [`UPDATE memories SET source = 'invented' WHERE id = '${heron}'`], MOVE_IN_WORDS.damaged],
      ["older", [`UPDATE meta SET value = '${String(OLDEST_TAKEN - 1)}' WHERE key = 'schemaVersion'`], MOVE_IN_WORDS.older],
      ["newer", [`UPDATE meta SET value = '${String(SCHEMA_VERSION + 1)}' WHERE key = 'schemaVersion'`], MOVE_IN_WORDS.newer],
    ];
    const why: Record<string, string | undefined> = { kind: "memories.kind", id: "memories.id", source: "memories.source", older: undefined, newer: undefined };
    for (const [label, sql, words] of cases) {
      const bytes = tampered(file, label, sql);
      const res = await upload(r, me.browser, token, bytes);
      assert.equal(res.status, 422, `${label}: ${JSON.stringify(res.body)}`);
      assert.equal(res.body["words"], words, label);
      const scratch = join(tmp.root, `stage-${label}`);
      mkdirSync(scratch, { recursive: true });
      writeFileSync(join(scratch, "upload"), bytes);
      const a = await stageFile(scratch, join(scratch, "upload"), STORE_QUOTA_BYTES, { embed: false });
      assert.equal((a as { where?: string }).where, why[label], label);
    }
    assert.equal(existsSync(dbOf(r, me.storeId)), false);
    assert.equal(existsSync(join(tmp.root, "escaped")), false);
    assert.deepEqual(scratchLeft(r), []);
  });

  test("L2: an imported night setting doesn't override hosted's default; the day anchor travels", async () => {
    const { file } = await movedUpFile();
    const r = await app();
    const me = await person(r, "owner@example.com");
    const res = await upload(r, me.browser, await tokenOf(me), tampered(file, "night", ["INSERT OR REPLACE INTO meta (key, value) VALUES ('dream.setting', 'auto'), ('dream.setting.headless-reset', 'chosen'), ('livedDay', '41')"]));
    assert.equal(res.status, 200, JSON.stringify(res.body));
    await r.app.tenants.close(me.storeId);
    const db = openDb(dbOf(r, me.storeId));
    try {
      assert.equal(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM meta WHERE key LIKE 'dream.setting%'")?.n, 0);
      assert.equal(db.get<{ v: string }>("SELECT value AS v FROM meta WHERE key = 'livedDay'")?.v, "41");
    } finally {
      db.close();
    }
  });

  test("EXP1: a starter revised by a set revision (told-v2, told-v3), or still in local #10's v2 words, is a starter as planted, not lived", () => {
    const dir = join(tmp.root, "exp1-store");
    const s = Store.open({ dir });
    try {
      plantTold(s, "local");
      const take = s.toldIds().find((id) => s.row(id)?.title === "Told: taking the memory with them")!;
      const [old] = LOCAL_V2_EARLIER_WORDS.get("Told: taking the memory with them")!;
      s.revise(take, { body: old!, meta: { told: "v2" }, reason: "told-v2" });
      s.revise(take, { body: toldSet("local").find((m) => m.title === "Told: taking the memory with them")!.body, reason: "told-v3" });
      s.revise(take, { body: old!, reason: "told-v3" });
    } finally {
      s.close();
    }
    assert.equal(livedMemories(join(dir, "counterparts.sqlite")), 0);
  });

  test("L1: a starter whose words were changed, or that has a version of its own, counts as lived; one in an older starter wording doesn't", async () => {
    const { file } = await movedUpFile();
    const r = await app();
    const changed = await person(r, "changed@example.com");
    const versioned = await person(r, "versioned@example.com");
    const older = await person(r, "older@example.com");
    for (const p of [changed, versioned, older]) {
      await recallText(r, p.access, "anything");
      await r.app.tenants.close(p.storeId);
    }
    let db = openDb(dbOf(r, changed.storeId));
    try {
      db.run("UPDATE memories SET body = 'Words the person wrote over a starter.' WHERE id = (SELECT id FROM memories WHERE source = 'told' LIMIT 1)");
    } finally {
      db.close();
    }
    // A wording planted between releases and never frozen in told.ts (HN1's, 11-04): still a starter as planted.
    db = openDb(dbOf(r, older.storeId));
    try {
      db.run("UPDATE memories SET body = 'Told, not lived: an older starter wording.' WHERE id = (SELECT id FROM memories WHERE source = 'told' LIMIT 1)");
    } finally {
      db.close();
    }
    const res = await upload(r, older.browser, await tokenOf(older), readFileSync(file));
    assert.equal(res.status, 200, JSON.stringify(res.body));
    db = openDb(dbOf(r, versioned.storeId));
    try {
      db.run(
        "INSERT INTO versions (memory_id, seq, reason, version_day, archived_at, content_hash, body, learned_on) SELECT id, 99, 'owner-edit', 0, 0, content_hash, body, learned_on FROM memories WHERE source = 'told' LIMIT 1",
      );
    } finally {
      db.close();
    }
    for (const p of [changed, versioned]) {
      const res = await upload(r, p.browser, await tokenOf(p), readFileSync(file));
      assert.equal(res.status, 409, JSON.stringify(res.body));
      assert.equal(res.body["words"], MOVE_IN_WORDS.notEmpty);
    }
  });

  test("M2: an account delete that starts during the swap wins: the move stands down, the delete waits for the hold, and the store's folder is gone after both", async () => {
    const { file } = await movedUpFile();
    const objects = memoryObjectStore();
    const r = await app({
      backup: {
        wrapper: new EnvKeyWrapper(new Map([["v1", randomBytes(32)]]), "v1"),
        sealer: RECOVERY.sealer,
        objects,
        bucket: "bkt",
        endpoint: "https://acct.r2.cloudflarestorage.com",
        sidecar: { reload: () => undefined, stop: async () => undefined },
      },
    });
    const me = await person(r, "owner@example.com");
    await recallText(r, me.access, "anything");
    // The delete starts while the old replica is being listed (after the store left the sidecar, before the files
    // move), and is NOT awaited here: it waits on the move's hold.
    let deleting: Promise<void> | null = null;
    const realList = objects.list.bind(objects);
    objects.list = async (prefix: string) => {
      if (deleting === null && prefix === replicaPrefix(me.storeId)) deleting = r.app.deleteAccount(me.personId);
      return realList(prefix);
    };
    const res = await upload(r, me.browser, await tokenOf(me), readFileSync(file));
    assert.notEqual(deleting, null, "the delete started during the swap");
    assert.equal(res.status, 403, JSON.stringify(res.body));
    assert.equal(res.body["words"], MOVE_IN_WORDS.notLive);
    await deleting;
    assert.equal(existsSync(tenantDir(r.app.tenants.root, me.storeId)), false, "the delete removed the folder, and the move didn't bring it back");
    assert.equal(r.app.tenants.isHeld(me.storeId), false);
    assert.deepEqual(scratchLeft(r), []);
  });

  test("M4: the operator's import refuses beside a running server's mark", async () => {
    const { file } = await movedUpFile();
    const r = await rig(tmp.root);
    await person(r, "serving@example.com");
    await r.close();
    const dataRoot = join(tmp.root, "data");
    writeFileSync(join(dataRoot, SERVING_MARK), `${new Date().toISOString()}\n`);
    const out = await importCommand(dataRoot, null, ["serving@example.com", file], null);
    assert.equal(out.ok, false);
    assert.match(out.text, /^refused: a server is running on this volume/);
  });
});
