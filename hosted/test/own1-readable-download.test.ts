/**
 * OWN1 (2026-12-02): "Download as readable files" on /account — the tree
 * `counterparts export --markdown --plaintext` writes, zipped, one file.
 *
 * Through the real door: sign up and connect by OAuth, write memories and a
 * self page through `/mcp`, press the button, unzip the answer in the test (and
 * with the system's `unzip -t` when there is one, a reader we did not write).
 * The live database is unchanged, no scratch is left behind, the CSRF check and
 * a pending delete refuse, and the audit and the log name the store by tag.
 *
 * Hermetic: a temp data root per test, removed after; in-memory mail; a stub
 * spawner. No network, no live store.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { connect as netConnect } from "node:net";
import type { Socket } from "node:net";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";
import { inflateRawSync } from "node:zlib";

import { openDb } from "../../src/core/store/db.js";
import { storeTag, tenantDir } from "../src/tenants.js";
import { EXPORT_BUSY_WORDS, EXPORT_WAITING_WORDS, READABLE_EXPORT_WORDS } from "../src/pages.js";
import { Downloads } from "../src/downloads.js";
import type { DownloadPlace } from "../src/downloads.js";
import { ZipTooLarge, crc32, zipDirectory } from "../src/zip.js";
import { tempRoot, tool } from "./helpers.js";
import { bearer, connect, csrfOf, rig } from "./oauth-rig.js";
import type { Browser, Rig } from "./oauth-rig.js";

/** For the tests that fill a store: bun's own limit of 5 s is too short for them on a busy computer. */
const LONG = { timeout: 60_000 };

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("own1");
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

/** A zip's entries by name, read from its central directory (stored or DEFLATE), CRCs checked. */
function unzip(buf: Buffer): Map<string, string> {
  let end = buf.length - 22;
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  assert.ok(end >= 0, "an end-of-central-directory record");
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  const out = new Map<string, string>();
  for (let i = 0; i < count; i++) {
    assert.equal(buf.readUInt32LE(at), 0x02014b50);
    const method = buf.readUInt16LE(at + 10);
    const crc = buf.readUInt32LE(at + 16);
    const size = buf.readUInt32LE(at + 20);
    const nameLen = buf.readUInt16LE(at + 28);
    const extra = buf.readUInt16LE(at + 30);
    const comment = buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.subarray(at + 46, at + 46 + nameLen).toString("utf8");
    assert.equal(buf.readUInt32LE(local), 0x04034b50);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + size);
    const data = method === 0 ? raw : inflateRawSync(raw);
    assert.equal(crc32(data), crc, `crc of ${name}`);
    out.set(name, data.toString("utf8"));
    at += 46 + nameLen + extra + comment;
  }
  return out;
}

const sha = (p: string): string => (existsSync(p) ? createHash("sha256").update(readFileSync(p)).digest("hex") : "absent");

/** Every file under `dir`, relative, with its size and mtime: what "unchanged" means for a folder. */
function listing(dir: string, prefix = ""): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...listing(full, `${prefix}${name}/`));
    else out.push(`${prefix}${name} ${String(st.size)} ${String(st.mtimeMs)}`);
  }
  return out;
}

async function connected(events: string[] = [], exportSendMs?: number, exportIdleMs?: number): Promise<{ r: Rig; access: string; browser: Browser; storeId: string; personId: string; session: string }> {
  const r = await rig(tmp.root, { onEvent: (name, store) => events.push(`${name} ${store}`), ...(exportSendMs === undefined ? {} : { exportSendMs }), ...(exportIdleMs === undefined ? {} : { exportIdleMs }) });
  closers.push(() => r.close());
  const c = await connect(r, { email: "owner@example.com", invite: r.app.accounts.createInvite().code });
  const personId = r.app.accounts.sessionPerson([...c.browser.jar].find(([k]) => k.startsWith("cp_session|"))?.[1].v ?? null)!;
  const storeId = r.app.accounts.person(personId)!.storeId!;
  const woke = await tool(`${r.origin}/mcp`, "wake", {}, bearer(c.access));
  return { r, access: c.access, browser: c.browser, storeId, personId, session: String(woke["session"]) };
}

/** Hold the tenant door's FIRST call until `release()`; later calls pass straight through. */
function gateFirstDoor(r: Rig): { entered: Promise<void>; release: () => void; done: Promise<void>; restore: () => void } {
  const tenants = r.app.tenants as unknown as { withTenant: (...a: unknown[]) => Promise<unknown> };
  const real = tenants.withTenant.bind(tenants);
  let release!: () => void;
  let enteredNow!: () => void;
  let doneNow!: () => void;
  const gate = new Promise<void>((g) => (release = g));
  const entered = new Promise<void>((e) => (enteredNow = e));
  const done = new Promise<void>((d) => (doneNow = d));
  let first = true;
  tenants.withTenant = async (...a: unknown[]) => {
    if (!first) return real(...a);
    first = false;
    enteredNow();
    await gate;
    try {
      return await real(...a);
    } finally {
      doneNow();
    }
  };
  return { entered, release, done, restore: () => (tenants.withTenant = real) };
}

const exportedRows = (personId: string): string[] => {
  const audit = openDb(join(tmp.root, "data", "control", "accounts.sqlite"));
  try {
    return audit.all<{ detail: string | null }>("SELECT detail FROM audit WHERE person_id = ? AND action = 'account.exported'", personId).map((row) => String(row.detail));
  } finally {
    audit.close();
  }
};

/** POST a form on a raw TCP socket with the browser's cookies; the caller destroys it to hang up. */
function rawPost(origin: string, path: string, browser: Browser, fields: Record<string, string>): Socket {
  const url = new URL(origin);
  const body = new URLSearchParams(fields).toString();
  const cookies = [...browser.jar].filter(([, c]) => path.startsWith(c.path)).map(([k, c]) => `${k.split("|")[0]}=${c.v}`).join("; ");
  const socket = netConnect(Number(url.port), url.hostname);
  socket.on("error", () => undefined);
  socket.write(
    `POST ${path} HTTP/1.1\r\nHost: ${url.host}\r\nOrigin: ${origin}\r\nCookie: ${cookies}\r\n` +
      `Content-Type: application/x-www-form-urlencoded\r\nContent-Length: ${String(Buffer.byteLength(body))}\r\n\r\n${body}`,
  );
  return socket;
}

/** About 8 MB of zip: more than the sockets hold between them. Braille patterns: random, and no words to index. */
const fill = (me: { r: Rig; storeId: string }): Promise<unknown> =>
  me.r.app.tenants.withTenant(me.storeId, {}, (t, server) =>
    t.serial(async () => {
      for (let i = 0; i < 20; i++) {
        const dots = Array.from(randomBytes(400_000), (b) => String.fromCharCode(0x2800 + b)).join("");
        server.counterpart.store.put({ type: "memory", kind: "fact", body: `Walk ${String(i)}: ${dots}` });
      }
    }),
  );

/** A download begun and then not read: its first bytes have come. */
async function slowReader(me: { r: Rig; browser: Browser }, csrf: string, path = "/account/export-readable"): Promise<{ socket: Socket; closed: Promise<void> }> {
  const socket = rawPost(me.r.origin, path, me.browser, { csrf });
  const closed = new Promise<void>((done) => socket.once("close", () => done()));
  const head = await new Promise<string>((got) => socket.once("data", (b: Buffer) => got(b.toString("latin1"))));
  socket.pause();
  assert.match(head, /^HTTP\/1\.1 200/);
  return { socket, closed };
}

const underWay = (): number => readdirSync(join(tmp.root, "data", "scratch")).length;

async function scratchEmpty(): Promise<string[]> {
  const scratch = join(tmp.root, "data", "scratch");
  for (let i = 0; i < 100 && existsSync(scratch) && readdirSync(scratch).length > 0; i++) await new Promise((r) => setTimeout(r, 20));
  return existsSync(scratch) ? readdirSync(scratch) : [];
}

describe("OWN1: the readable download", () => {
  test("a handoff the person deleted is not in it, nor on their dashboard, nor any text its session wrote over (2026-12-26)", async () => {
    const me = await connected();
    const mcp = `${me.r.origin}/mcp`;
    const call = (name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> => tool(mcp, name, { session: me.session, ...args }, bearer(me.access));
    const texts = ["Next: the heron count is due on Friday.", "Next: the heron count is sent; ask about the pond."];
    let id = "";
    for (const handoff of texts) id = String(((await call("session_end", { handoff }))["handoff"] as Record<string, unknown>)["id"]);
    const files = async (): Promise<string> => {
      const page = await (await me.browser.go("/account")).text();
      const res = await me.browser.form("/account/export-readable", { csrf: csrfOf(page) });
      assert.equal(res.status, 200);
      return [...unzip(Buffer.from(await res.arrayBuffer())).values()].join("\n");
    };
    const listed = async (): Promise<string> => (await me.browser.go("/dashboard/api/memories/list?state=all")).text();
    const before = await files();
    for (const t of texts) assert.ok(before.includes(t), t);
    const read = ((await call("recall", { ids: [id] }))["memories"] as Record<string, unknown>[])[0]!;
    const earlier = /the version before this one: (sch_\w+)/.exec(String(read["standing"]))![1]!;
    const card = async (): Promise<string> => (await me.browser.go(`/dashboard/api/memory?id=${earlier}`)).text();
    assert.match(await card(), /due on Friday/);
    assert.equal((await call("delete_memory", { id }))["ok"], true);
    const after = (await files()) + (await listed()) + (await card());
    assert.ok(!after.includes("heron count"), "nothing of it, now or before");
  });

  test("the button sits beside the SQLite one and says what it is; the zip holds the README, the self page and one file per memory; the live store is untouched and nothing is left behind", async () => {
    const events: string[] = [];
    const me = await connected(events);
    const mcp = `${me.r.origin}/mcp`;
    const kept = await tool(mcp, "remember", { session: me.session, text: "The heron nests by the mill pond every April.", title: "Heron by the mill pond", about: "owner", saidBy: "owner" }, bearer(me.access));
    const id = String(kept["id"]);
    assert.match(id, /\S/);
    await tool(mcp, "self_page", { session: me.session, body: "## Core\nI keep the mill pond's notes.\n\n## Lately\nWatching for the heron." }, bearer(me.access));

    const page = await (await me.browser.go("/account")).text();
    assert.match(page, /action="\/account\/export"/);
    assert.match(page, /action="\/account\/export-readable"/);
    assert.match(page, /Download as readable files/);
    assert.ok(page.includes(READABLE_EXPORT_WORDS));
    assert.match(READABLE_EXPORT_WORDS, /readable files, one per memory/);
    assert.match(READABLE_EXPORT_WORDS, /any text editor/);

    // The live store, before: its database (and WAL) by hash, its folder by listing.
    const storeDir = join(tenantDir(me.r.app.tenants.root, me.storeId), "store");
    const db = join(storeDir, "counterparts.sqlite");
    const before = { db: sha(db), wal: sha(`${db}-wal`), files: listing(storeDir) };

    const res = await me.browser.form("/account/export-readable", { csrf: csrfOf(page) });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "application/zip");
    const disposition = String(res.headers.get("content-disposition"));
    const name = /attachment; filename="(counterparts-\d{4}-\d{2}-\d{2})\.zip"/.exec(disposition)?.[1];
    assert.ok(name !== undefined, disposition);
    assert.equal(res.headers.get("cache-control"), "no-store");
    const bytes = Buffer.from(await res.arrayBuffer());
    assert.equal(bytes.readUInt32LE(0), 0x04034b50, "a zip");

    const files = unzip(bytes);
    for (const path of files.keys()) assert.ok(path.startsWith(`${name}/`), `${path} under one folder`);
    const readme = files.get(`${name}/README.md`);
    assert.ok(readme !== undefined, `README.md in ${[...files.keys()].join(", ")}`);
    assert.match(readme, /# Counterparts export \(markdown\)/);
    const memory = [...files].find(([p]) => p.startsWith(`${name}/memories/`) && p.endsWith(`/${id}.md`));
    assert.ok(memory !== undefined, `the memory's own file, memories/<kind>/${id}.md`);
    assert.match(memory[1], /heron nests by the mill pond/);
    const self = files.get(`${name}/self-page.md`);
    assert.ok(self !== undefined, "self-page.md");
    assert.match(self, /mill pond's notes/);
    // Filenames are ids, never titles.
    assert.ok(![...files.keys()].some((p) => /Heron/.test(p)));

    // A reader we did not write agrees, when the system has one.
    if (spawnSync("unzip", ["-v"]).status === 0) {
      const zipPath = join(tmp.root, "download.zip");
      writeFileSync(zipPath, bytes);
      const t = spawnSync("unzip", ["-tq", zipPath], { encoding: "utf8" });
      assert.equal(t.status, 0, `${t.stdout}${t.stderr}`);
    }

    // The live store: unchanged.
    assert.deepEqual({ db: sha(db), wal: sha(`${db}-wal`), files: listing(storeDir) }, before);
    // No scratch left (the cleanup runs as the response finishes).
    const scratch = join(tmp.root, "data", "scratch");
    for (let i = 0; i < 50 && existsSync(scratch) && readdirSync(scratch).length > 0; i++) await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(existsSync(scratch) ? readdirSync(scratch) : [], []);

    // The audit row, the SQLite download's style; the log line by tag, never an address.
    const audit = openDb(join(tmp.root, "data", "control", "accounts.sqlite"));
    try {
      const rows = audit.all<{ action: string; detail: string | null }>("SELECT action, detail FROM audit WHERE person_id = ? AND action = 'account.exported'", me.personId);
      assert.deepEqual(rows.map((row) => `${row.action} ${String(row.detail)}`), ["account.exported readable"]);
    } finally {
      audit.close();
    }
    assert.ok(events.includes(`export.readable ${storeTag(me.storeId)}`), events.join("\n"));
    assert.ok(!events.some((e) => e.includes("owner@example.com")));

    // The SQLite download still answers as it did.
    const sqlite = await me.browser.form("/account/export", { csrf: csrfOf(page) });
    assert.equal(sqlite.status, 200);
    assert.equal(sqlite.headers.get("content-type"), "application/vnd.sqlite3");
    assert.equal(Buffer.from(await sqlite.arrayBuffer()).subarray(0, 15).toString("latin1"), "SQLite format 3");
  });

  test("no CSRF token, a wrong one, or no session: refused, and nothing is made", async () => {
    const me = await connected();
    const page = await (await me.browser.go("/account")).text();
    assert.equal((await me.browser.form("/account/export-readable", {})).status, 403);
    assert.equal((await me.browser.form("/account/export-readable", { csrf: "x".repeat(40) })).status, 403);
    const stranger = await fetch(`${me.r.origin}/account/export-readable`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ csrf: csrfOf(page) }).toString(), redirect: "manual" });
    assert.equal(stranger.status, 403);
    const scratch = join(tmp.root, "data", "scratch");
    assert.deepEqual(existsSync(scratch) ? readdirSync(scratch) : [], []);
  });

  test("a failure after the copy was made removes the scratch copy and logs by tag", async () => {
    const events: string[] = [];
    const me = await connected(events);
    const page = await (await me.browser.go("/account")).text();
    // Something already in the scratch root, so "nothing left" means "only that".
    const scratch = join(tmp.root, "data", "scratch");
    mkdirSync(scratch, { recursive: true });
    writeFileSync(join(scratch, "marker"), "");
    // The real door makes the copy; then a pre-rows marker planted beside it makes the copy's open refuse.
    const tenants = me.r.app.tenants as unknown as { withTenant: (...a: unknown[]) => Promise<unknown> };
    const real = tenants.withTenant.bind(tenants);
    let copied = false;
    tenants.withTenant = async (...a: unknown[]) => {
      const out = await real(...a);
      for (const d of readdirSync(scratch).filter((n) => n.startsWith("export-"))) {
        const copy = join(scratch, d, "copy");
        if (existsSync(join(copy, "counterparts.sqlite"))) {
          writeFileSync(join(copy, "operational.sqlite"), "");
          copied = true;
        }
      }
      return out;
    };
    try {
      const res = await me.browser.form("/account/export-readable", { csrf: csrfOf(page) });
      assert.ok(res.status >= 500, String(res.status));
    } finally {
      tenants.withTenant = real;
    }
    assert.ok(copied, "the copy was made before the failure");
    assert.deepEqual(readdirSync(scratch), ["marker"]);
    assert.ok(events.includes(`export.readable.failed ${storeTag(me.storeId)}`), events.join("\n"));
  });

  test("a hang-up while the export is being made: nothing left on disk, no audit row, and the next download works", async () => {
    // A short send deadline: bun never reports a hang-up that comes after the form was read, so there the
    // deadline is what ends the send (Node sees the close at once).
    const me = await connected([], 500);
    await tool(`${me.r.origin}/mcp`, "remember", { session: me.session, text: "The hang-up test's memory." }, bearer(me.access));
    const page = await (await me.browser.go("/account")).text();
    for (const route of ["/account/export-readable", "/account/export"]) {
      const gate = gateFirstDoor(me.r);
      // A raw socket, so the hang-up is a real TCP close in every runtime (a fetch abort may keep the socket).
      const socket = rawPost(me.r.origin, route, me.browser, { csrf: csrfOf(page) });
      await gate.entered;
      socket.destroy();
      await new Promise((r) => setTimeout(r, 100)); // the server sees the socket close
      gate.release();
      await gate.done;
      gate.restore();
      assert.deepEqual(await scratchEmpty(), [], `${route}: no scratch left`);
      assert.deepEqual(exportedRows(me.personId), [], `${route}: not audited`);
    }
    // The single-flight slot was given back.
    const res = await me.browser.form("/account/export-readable", { csrf: csrfOf(page) });
    assert.equal(res.status, 200);
    await res.arrayBuffer();
    // The audit row is written as the response finishes, a moment after the client has the bytes.
    for (let i = 0; i < 100 && exportedRows(me.personId).length === 0; i++) await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(exportedRows(me.personId), ["readable"]);
  });

  test("one readable download at a time: a second while the first is being made is told to try again; the SQLite one isn't held", async () => {
    const me = await connected();
    const page = await (await me.browser.go("/account")).text();
    const gate = gateFirstDoor(me.r);
    const first = me.browser.form("/account/export-readable", { csrf: csrfOf(page) });
    await gate.entered;
    const second = await me.browser.form("/account/export-readable", { csrf: csrfOf(page) });
    assert.equal(second.status, 429);
    assert.ok((await second.text()).includes(EXPORT_BUSY_WORDS));
    const sqlite = await me.browser.form("/account/export", { csrf: csrfOf(page) });
    assert.equal(sqlite.status, 200);
    await sqlite.arrayBuffer();
    gate.release();
    const done = await first;
    assert.equal(done.status, 200);
    assert.equal(Buffer.from(await done.arrayBuffer()).readUInt32LE(0), 0x04034b50);
    gate.restore();
    // And after it, the next one goes through.
    const third = await me.browser.form("/account/export-readable", { csrf: csrfOf(page) });
    assert.equal(third.status, 200);
    await third.arrayBuffer();
  });

  test("one account's slow reader keeps no other account waiting; asked again by the same person, the earlier one is let go", LONG, async () => {
    const me = await connected();
    await fill(me);
    const other = await connect(me.r, { email: "bert@example.com" });
    await tool(`${me.r.origin}/mcp`, "wake", {}, bearer(other.access));
    const mine = csrfOf(await (await me.browser.go("/account")).text());
    const theirs = csrfOf(await (await other.browser.go("/account")).text());
    const slow = await slowReader(me, mine);
    const res = await other.browser.form("/account/export-readable", { csrf: theirs });
    assert.equal(res.status, 200);
    await res.arrayBuffer();
    for (let i = 0; i < 100 && underWay() > 1; i++) await new Promise((r) => setTimeout(r, 20));
    assert.equal(underWay(), 1, "the slow one is still being sent");
    // The same person again, twice in a row, each read whole.
    for (let i = 0; i < 2; i++) {
      const again = await me.browser.form("/account/export-readable", { csrf: mine });
      assert.equal(again.status, 200);
      assert.equal((await again.arrayBuffer()).byteLength, Number(again.headers.get("content-length")));
    }
    assert.deepEqual(await scratchEmpty(), [], "the slow one's file is gone too");
    slow.socket.destroy();
  });

  test("a hang-up while it is being sent: its file and its place are free at once on Node, after a while of nothing taken on bun", LONG, async () => {
    const onBun = process.versions.bun !== undefined;
    const me = await connected([], undefined, onBun ? 400 : undefined);
    await fill(me);
    const slow = await slowReader(me, csrfOf(await (await me.browser.go("/account")).text()));
    assert.equal(underWay(), 1);
    slow.socket.destroy();
    assert.deepEqual(await scratchEmpty(), []);
    assert.deepEqual(exportedRows(me.personId), [], "not audited: it never went whole");
  });

  test("a reader that takes nothing is let go and the file with it; one that is only slow gets all of it", LONG, async () => {
    const me = await connected([], undefined, 1_000);
    await fill(me);
    const csrf = csrfOf(await (await me.browser.go("/account")).text());
    await slowReader(me, csrf).then((s) => s.socket.on("error", () => undefined));
    assert.equal(underWay(), 1);
    const t0 = Date.now();
    assert.deepEqual(await scratchEmpty(), []);
    assert.ok(Date.now() - t0 < 1_900, "let go after a second of nothing");
    assert.deepEqual(exportedRows(me.personId), []);

    // A tenth of it every 250 ms: longer than a second in all, and never a second of nothing.
    const began = Date.now();
    const socket = rawPost(me.r.origin, "/account/export-readable", me.browser, { csrf });
    let got = 0;
    let whole = Infinity;
    let pause = 0;
    await new Promise<void>((done, no) => {
      socket.once("close", () => no(new Error(`cut off at ${String(got)} of ${String(whole)}`)));
      socket.on("data", (b: Buffer) => {
        if (whole === Infinity) {
          const head = b.subarray(0, b.indexOf("\r\n\r\n") + 4);
          whole = head.length + Number(/content-length: (\d+)/i.exec(head.toString("latin1"))![1]);
        }
        got += b.length;
        if (got >= whole) return done();
        if (got < pause) return;
        pause = got + whole / 10;
        socket.pause();
        setTimeout(() => socket.resume(), 250);
      });
    });
    assert.ok(Date.now() - began > 1_500, "it took longer than a second in all");
    assert.equal(got, whole);
    socket.destroy();
  });

  test("the SQLite file: asked for again and again and never read, one copy is kept; and another account has its own", LONG, async () => {
    const me = await connected();
    await fill(me);
    const other = await connect(me.r, { email: "bert@example.com" });
    await tool(`${me.r.origin}/mcp`, "wake", {}, bearer(other.access));
    const mine = csrfOf(await (await me.browser.go("/account")).text());
    const theirs = csrfOf(await (await other.browser.go("/account")).text());
    const slow: Socket[] = [];
    for (let i = 0; i < 4; i++) slow.push((await slowReader(me, mine, "/account/export")).socket);
    for (let i = 0; i < 100 && underWay() > 1; i++) await new Promise((r) => setTimeout(r, 20));
    assert.equal(underWay(), 1, "the last one's copy");
    // And a store's size is counted from the start.
    const sizes: number[] = [];
    const begin = Downloads.prototype.begin;
    Downloads.prototype.begin = function (...a) {
      sizes.push(a[2]);
      return begin.apply(this, a);
    };
    const res = await other.browser.form("/account/export", { csrf: theirs }).finally(() => (Downloads.prototype.begin = begin));
    assert.equal(res.status, 200);
    const length = (await res.arrayBuffer()).byteLength;
    assert.equal(length, Number(res.headers.get("content-length")));
    assert.ok(sizes.length === 1 && sizes[0]! >= length / 2, `${String(sizes[0])} of ${String(length)}`);
    for (const s of slow) s.destroy();
  });

  test("deleting everything now ends the downloads under way, and their files are gone when it says so; another account's goes on", LONG, async () => {
    const me = await connected();
    await fill(me);
    const other = await connect(me.r, { email: "bert@example.com" });
    await tool(`${me.r.origin}/mcp`, "wake", {}, bearer(other.access));
    const otherId = me.r.app.accounts.sessionPerson([...other.browser.jar].find(([k]) => k.startsWith("cp_session|"))?.[1].v ?? null)!;
    await fill({ r: me.r, storeId: me.r.app.accounts.person(otherId)!.storeId! });
    const csrf = csrfOf(await (await me.browser.go("/account")).text());
    const closed = [await slowReader(me, csrf), await slowReader(me, csrf, "/account/export")];
    const theirs = await slowReader({ r: me.r, browser: other.browser }, csrfOf(await (await other.browser.go("/account")).text()));
    assert.equal(underWay(), 3);
    await me.r.app.deleteAccount(me.personId);
    assert.equal(underWay(), 1, "only the other's");
    for (const c of closed) c.socket.resume();
    await Promise.all(closed.map((c) => c.closed));
    assert.deepEqual(exportedRows(me.personId), []);
    theirs.socket.resume();
    assert.deepEqual(await scratchEmpty(), []);
    assert.deepEqual(exportedRows(otherId), ["readable"], "it got all of it");
  });

  test("an account deleted while its download is being made: nothing is sent and nothing is left", LONG, async () => {
    const me = await connected();
    const csrf = csrfOf(await (await me.browser.go("/account")).text());
    for (const route of ["/account/export-readable", "/account/export"]) assert.equal((await me.browser.form(route, { csrf })).status, 200);
    assert.deepEqual(await scratchEmpty(), []);
    const gate = gateFirstDoor(me.r);
    const asked = me.browser.form("/account/export", { csrf });
    await gate.entered;
    await me.r.app.deleteAccount(me.personId);
    gate.release();
    assert.ok((await asked).status >= 400);
    gate.restore();
    assert.deepEqual(await scratchEmpty(), []);
  });

  test("how much is kept for the readers: one an account, and not too much together, however many accounts", () => {
    const d = new Downloads({ readable: 100, sqlite: 100 });
    const gone: string[] = [];
    const begin = (who: string, kind: "readable" | "sqlite" = "readable", size = 0): DownloadPlace => {
      const place = d.begin(who, kind, size);
      assert.ok(typeof place !== "string", `${who}: ${String(place)}`);
      return place;
    };
    const send = (who: string, bytes: number, kind: "readable" | "sqlite" = "readable"): DownloadPlace => {
      const place = begin(who, kind, bytes);
      if (kind === "readable") assert.equal(d.begin("z", kind, 1), "making");
      place.made();
      place.send(bytes, () => gone.push(who), () => gone.push(`${who}'s file`));
      return place;
    };
    const a = send("a", 10);
    const a2 = send("a", 20);
    assert.deepEqual(gone, ["a"]);
    a.done(); // the earlier one's end doesn't free the newer one's place
    assert.equal(d.underWay, 1);
    const b = send("b", 80);
    assert.equal(d.begin("c", "readable", 1), "waiting", "too much together");
    const a3 = send("a", 90); // but a's own can be replaced, and then ends
    a2.done();
    a3.done();
    b.done();

    // Many accounts that never read and ask again and again: nobody else is refused for it (review of #1258).
    for (const kind of ["readable", "sqlite"] as const) {
      for (let round = 0; round < 3; round++) for (let i = 0; i < 40; i++) send(`idle ${String(i)}`, 1, kind);
      begin("somebody", kind, 50).done();
    }

    // The SQLite one: several are made at a time, and a store counts from the start. Asked for many times at once, it counts once.
    const e = new Downloads({ readable: 100, sqlite: 100 });
    for (let i = 0; i < 12; i++) e.begin("c", "sqlite", 40);
    const f = e.begin("f", "sqlite", 60);
    assert.ok(typeof f !== "string");
    assert.equal(e.begin("g", "sqlite", 1), "waiting");
    f.done();
    assert.notEqual(e.begin("g", "sqlite", 1), "waiting");

    // An account deleted: its files go, one being made is told, and nobody else's is touched.
    gone.length = 0;
    send("h", 10);
    const [k, l] = [begin("h", "sqlite"), begin("k", "sqlite")];
    d.end("h");
    assert.deepEqual([gone, k.ended, l.ended], [["h", "h's file"], true, false]);
  });

  test("where enough downloads wait for their readers, the answer says so", async () => {
    const me = await connected();
    const csrf = csrfOf(await (await me.browser.go("/account")).text());
    const real = Downloads.prototype.begin;
    Downloads.prototype.begin = () => "waiting";
    try {
      const res = await me.browser.form("/account/export", { csrf });
      assert.equal(res.status, 429);
      assert.ok((await res.text()).includes(EXPORT_WAITING_WORDS));
    } finally {
      Downloads.prototype.begin = real;
    }
  });

  test("zip limits: at a ZIP64 sentinel (entries or bytes) it refuses by name and leaves no half-written file", () => {
    const dir = join(tmp.root, "tree");
    mkdirSync(join(dir, "memories"), { recursive: true });
    for (const n of ["a", "b", "c"]) writeFileSync(join(dir, "memories", `${n}.md`), `memory ${n}\n`);
    const out = (name: string): string => join(tmp.root, name);
    assert.throws(() => zipDirectory(dir, out("entries.zip"), "t", new Date(), { entries: 3, bytes: 0xffffffff }), ZipTooLarge);
    assert.equal(existsSync(out("entries.zip")), false);
    assert.equal(zipDirectory(dir, out("ok.zip"), "t", new Date(), { entries: 4, bytes: 0xffffffff }), 3);
    const size = statSync(out("ok.zip")).size;
    assert.throws(() => zipDirectory(dir, out("bytes.zip"), "t", new Date(), { entries: 4, bytes: size }), ZipTooLarge);
    assert.equal(existsSync(out("bytes.zip")), false);
    assert.equal(zipDirectory(dir, out("just.zip"), "t", new Date(), { entries: 4, bytes: size + 1 }), 3);
  });
});
