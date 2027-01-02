/**
 * ONE COPY OF THE WHOLE VOLUME, IN ONE FILE ON IT, for the worst case after a push (2027-01-02). Plain Node 24, nothing of
 * the app's imported: it goes in on stdin, whatever build is live (`server-copy.sh`; the list is in `server-copy.md`).
 *
 *   copy    makes <root>/whole-copy.tar (0600) beside the running server
 *   check   opens every database in it and compares it with the live one
 *   back    puts it all back. Only with the server stopped (`hold`)
 *
 * Databases are copied by SQLite (`VACUUM INTO` on a read-only connection: one moment of it, every rowid kept, nothing of
 * what was erased before), one at a time with a pause between. Left out: `store/cache` (made again from the rows),
 * Litestream's own state (wrong for an older database), its generated configuration, `scratch/`, copies set aside.
 *
 * It prints counts, sizes, times and a checksum. An error is its code and nothing else: SQLite's and Node's texts hold paths.
 */
"use strict";
const fs = require("node:fs");
const { join, dirname, basename } = require("node:path");
const { createHash } = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");

const ROOT = process.env.HOSTED_DATA_ROOT || "";
const WHAT = process.argv[2];
const FINAL = join(ROOT, "whole-copy.tar");
const PART = `${FINAL}.part`;
/** One database at a time, on its way into the file or out of it for a look. */
const WORK = join(ROOT, "whole-copy.db");
/** `back`: unpacked here, then moved into place by renames; what was live goes to ASIDE, which the app's own sweep takes after a day (`app.ts#sweepAside`). */
const UNPACKED = join(ROOT, "whole-copy.back");
const ASIDE = join(ROOT, "control.aside-before-the-way-back");
const LIST = "whole-copy.json";
/** Free space never goes under this. */
const KEEP_FREE = Number(process.env.COPY_KEEP_FREE_GB || "2") * 1e9;
const PAUSE_MS = 200;
const CHUNK = 1 << 20;

const say = (s) => fs.writeSync(1, `${s}\n`);
const mb = (n) => `${(n / 1e6).toFixed(1)} MB`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
class Stop extends Error {}
const began = Date.now();
const took = () => `${((Date.now() - began) / 1000).toFixed(0)} s`;
const there = (p) => fs.lstatSync(p, { throwIfNoEntry: false });

/** This script's own working files, by name, one by one. Never the finished copy. */
function clean() {
  for (const p of [PART, WORK, `${WORK}-journal`, `${WORK}-wal`, `${WORK}-shm`]) if (there(p)) fs.unlinkSync(p);
}
let working = false;
function end(err) {
  try {
    if (working) clean();
  } catch {
    say("its own working files could not be removed: run it again");
  }
  say(err instanceof Stop ? `STOPPED: ${err.message}` : `STOPPED: error ${/^[A-Z_0-9]{1,40}$/.test(String(err?.code)) ? err.code : "without a code"}${err?.errcode === undefined ? "" : ` ${Number(err.errcode)}`}`);
  process.exit(1);
}
process.on("uncaughtException", end);
process.on("unhandledRejection", end);
for (const s of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(s, () => end(new Stop("told to stop")));

/** As the server's own user, never as root beside it: a `-shm` made by root would lock the server out. */
function asServer() {
  if (ROOT === "" || !ROOT.startsWith("/")) throw new Stop("HOSTED_DATA_ROOT isn't set here");
  const owner = there(join(ROOT, "control", "accounts.sqlite"));
  if (!owner) throw new Stop("no accounts database under HOSTED_DATA_ROOT");
  process.umask(0o077);
  if (process.getuid() === 0 && owner.uid !== 0) {
    process.setgroups([]);
    process.setgid(owner.gid);
    process.setuid(owner.uid);
  }
  if (process.getuid() !== owner.uid) throw new Stop("not the user the server runs as");
  require("node:os").setPriority(10);
}

function room(next) {
  const s = fs.statfsSync(ROOT);
  if (s.bavail * s.bsize - next < KEEP_FREE) throw new Stop(`free space would fall under ${KEEP_FREE / 1e9} GB`);
}

const SIDE = /-(wal|shm|journal)$/;
/** Is this path (from the root) left out? */
function leftOut(rel, name) {
  if (!rel.includes("/")) return /^(whole-copy\.|control\.aside|saved-|litestream|scratch$|lost\+found$|serving\.heartbeat$)/.test(rel);
  return name.startsWith("litestream-") || /^\..*-litestream$/.test(name) || name.includes(".pre-restore-") || /^tenants\/[^/]+\/store\/cache$/.test(rel);
}

/** Every file to take, the accounts first and then the keys: whoever is in the accounts has their key and folder in what comes after. */
function* walk(rel, skipped) {
  const first = ["control", "keys", "tenants"];
  const rank = (n) => (rel === "" && first.includes(n) ? first.indexOf(n) : 9);
  let names;
  try {
    names = fs.readdirSync(join(ROOT, rel)).sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1));
  } catch (err) {
    if (err.code === "ENOENT") return; // an account deleted meanwhile
    throw err;
  }
  for (const name of names) {
    const at = rel === "" ? name : `${rel}/${name}`;
    if (leftOut(at, name)) continue;
    const s = there(join(ROOT, at));
    if (!s) continue;
    if (s.isDirectory()) yield* walk(at, skipped);
    else if (!s.isFile()) skipped.links += 1;
    else if (!(SIDE.test(name) && names.includes(name.replace(SIDE, "")))) yield at;
  }
}

/** The first bytes, by a plain read: this process has no SQLite connection open on any file then. */
function head(path) {
  const fd = fs.openSync(path, "r");
  try {
    const b = Buffer.alloc(20);
    return b.subarray(0, fs.readSync(fd, b, 0, 20, 0));
  } finally {
    fs.closeSync(fd);
  }
}
const isDatabase = (path) => head(path).subarray(0, 15).toString("latin1") === "SQLite format 3";

/** One nobody has open (WAL, and no `-wal` beside it) is read as it lies: a usual open would leave two new files beside it. */
function openLive(path) {
  const alone = head(path)[18] === 2 && !there(`${path}-wal`);
  const url = require("node:url").pathToFileURL(path);
  if (alone) url.searchParams.set("immutable", "1");
  const s = there(path);
  const db = new DatabaseSync(url, { readOnly: true });
  db.exec("PRAGMA busy_timeout = 5000");
  const still = () => {
    const n = there(path);
    return n && n.mtimeMs === s.mtimeMs && n.size === s.size && !there(`${path}-wal`);
  };
  return { db, alone, still };
}
function counts(db) {
  const out = {};
  for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND sql NOT LIKE 'CREATE VIRTUAL%' ORDER BY name").all())
    out[name] = db.prepare(`SELECT COUNT(*) AS n FROM "${name.replaceAll('"', '""')}"`).get().n;
  return out;
}
const sound = (db) => db.prepare("PRAGMA integrity_check").all().every((r) => r.integrity_check === "ok");
const version = (db) => db.prepare("PRAGMA data_version").get().data_version;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** WORK made from a live database, proven: sound, and the live one's rows at a moment nobody wrote. Its counts. */
async function takeDatabase(path) {
  for (let i = 0; i < 6; i += 1) {
    clean1();
    const { db, alone, still } = openLive(path);
    let rows;
    let live;
    let quiet;
    try {
      const v = version(db);
      db.prepare("VACUUM INTO ?").run(WORK);
      live = counts(db);
      quiet = alone ? still() : version(db) === v;
    } finally {
      db.close();
    }
    const copy = new DatabaseSync(WORK, { readOnly: true });
    try {
      if (!sound(copy)) throw new Stop("a copied database isn't sound");
      rows = counts(copy);
    } finally {
      copy.close();
    }
    if (quiet && same(rows, live)) return rows;
    if (quiet) throw new Stop("a copied database has other rows than the live one");
    await sleep(500 * (i + 1)); // written meanwhile: once more
  }
  throw new Stop("a database was written to at every try");
}
function clean1() {
  for (const p of [WORK, `${WORK}-journal`]) if (there(p)) fs.unlinkSync(p);
}

/** A tar header (ustar; a path too long for it goes before it in a pax record). */
function header(name, size, mode, mtimeMs, type = "0") {
  const bytes = Buffer.from(name);
  if (bytes.length > 100 || bytes.length !== name.length) {
    if (type === "x") throw new Stop("a name that doesn't fit");
    let len = bytes.length + 7;
    while (String(len).length + bytes.length + 7 !== len) len = String(len).length + bytes.length + 7;
    const pax = Buffer.from(`${len} path=${name}\n`);
    return Buffer.concat([header("long-name", pax.length, 0o600, mtimeMs, "x"), pax, pad(pax.length), header("long-name", size, mode, mtimeMs)]);
  }
  const h = Buffer.alloc(512);
  const oct = (n, at, len) => h.write(`${n.toString(8).padStart(len - 1, "0")}\0`, at, "latin1");
  bytes.copy(h, 0);
  oct(mode & 0o777, 100, 8);
  oct(process.getuid(), 108, 8);
  oct(process.getgid(), 116, 8);
  oct(size, 124, 12);
  oct(Math.floor(mtimeMs / 1000), 136, 12);
  h.write(type, 156, "latin1");
  h.write("ustar\x0000", 257, "latin1");
  h.fill(" ", 148, 156);
  h.write(`${h.reduce((a, b) => a + b, 0).toString(8).padStart(6, "0")}\0 `, 148, "latin1");
  return h;
}
const pad = (size) => Buffer.alloc((512 - (size % 512)) % 512);

async function copy() {
  if (there(FINAL)) throw new Stop("there is a finished copy already: remove it first");
  const other = there(PART);
  if (other && Date.now() - other.mtimeMs < 30_000) throw new Stop("another run was writing in the last 30 s: wait, then run it again");
  working = true;
  clean();
  const out = fs.openSync(PART, "wx", 0o600);
  const whole = createHash("sha256");
  const put = (b) => {
    whole.update(b);
    for (let at = 0; at < b.length; ) at += fs.writeSync(out, b, at);
  };
  const buf = Buffer.alloc(CHUNK);
  /** One file into the copy, whole or not at all: its size is fixed first (a log that grows meanwhile is cut there). Its checksum. */
  const add = (from, as, mode, mtimeMs) => {
    const fd = fs.openSync(from, "r");
    try {
      const size = fs.fstatSync(fd).size;
      room(size);
      put(header(as, size, mode, mtimeMs));
      const sum = createHash("sha256");
      for (let left = size; left > 0; ) {
        const n = fs.readSync(fd, buf, 0, Math.min(CHUNK, left));
        if (n === 0) throw new Stop("a file got shorter while it was read: run it again");
        const b = Buffer.from(buf.subarray(0, n));
        sum.update(b);
        put(b);
        left -= n;
      }
      put(pad(size));
      return { bytes: size, sha: sum.digest("hex") };
    } finally {
      fs.closeSync(fd);
    }
  };
  const list = { at: new Date(began).toISOString(), databases: {}, files: {} };
  const skipped = { links: 0 };
  const sizes = { control: 0, keys: 0, tenants: 0, other: 0 };
  let gone = 0;
  for (const rel of walk("", skipped)) {
    const path = join(ROOT, rel);
    try {
      const s = fs.statSync(path);
      let one;
      if (isDatabase(path)) {
        room(2 * (s.size + (there(`${path}-wal`)?.size ?? 0)));
        const rows = await takeDatabase(path);
        one = { ...add(WORK, rel, s.mode, s.mtimeMs), rows };
        clean1();
        list.databases[rel] = one;
        await sleep(PAUSE_MS);
      } else list.files[rel] = one = add(path, rel, s.mode, s.mtimeMs);
      const top = rel.split("/")[0];
      sizes[top in sizes ? top : "other"] += one.bytes;
    } catch (err) {
      if (!(err instanceof Stop) && !there(path)) gone += 1; // an account deleted meanwhile
      else throw err;
    }
  }
  const text = Buffer.from(JSON.stringify(list));
  put(header(LIST, text.length, 0o600, Date.now()));
  put(text);
  put(pad(text.length));
  put(Buffer.alloc(1024));
  fs.fsyncSync(out);
  fs.closeSync(out);
  fs.linkSync(PART, FINAL); // never over a finished one
  clean();
  const dbs = Object.keys(list.databases);
  say(`copied ${dbs.length} databases (${dbs.filter((d) => /^tenants\/[^/]+\/store\/counterparts\.sqlite$/.test(d)).length} memories) and ${Object.keys(list.files).length} other files in ${took()}`);
  say(`in them: accounts ${mb(sizes.control)}, keys ${mb(sizes.keys)}, memories ${mb(sizes.tenants)}, other ${mb(sizes.other)}${gone + skipped.links > 0 ? `; gone meanwhile ${gone}, links left out ${skipped.links}` : ""}`);
  say(`one file of ${mb(fs.statSync(FINAL).size)}, mode ${(fs.statSync(FINAL).mode & 0o777).toString(8)}, sha256 ${whole.digest("hex")}`);
  say(`IT HAS TO BE GONE BY ${new Date(began + 24 * 3_600_000).toISOString().slice(0, 16)} UTC, 24 hours after it began`);
  const s = fs.statfsSync(ROOT);
  say(`free on the volume: ${mb(s.bavail * s.bsize)}`);
}

/** Every file of the copy in turn: `take(name, mode, mtime)` gives a path to write it to, or null. Ends with its checksum and its list, every file held against it. */
function read(take) {
  const fd = fs.openSync(FINAL, "r");
  const whole = createHash("sha256");
  const get = (n) => {
    const b = Buffer.alloc(n);
    for (let at = 0; at < n; ) {
      const got = fs.readSync(fd, b, at, n - at);
      if (got === 0) throw new Stop("the copy is cut short");
      at += got;
    }
    whole.update(b);
    return b;
  };
  const seen = {};
  let list;
  let long;
  try {
    for (;;) {
      const h = get(512);
      if (h[0] === 0) break;
      const size = parseInt(h.toString("latin1", 124, 135), 8);
      if (h.toString("latin1", 156, 157) === "x") {
        long = get(size).toString("utf8").replace(/^\d+ path=/, "").slice(0, -1);
        get(pad(size).length);
        continue;
      }
      const name = long ?? h.toString("latin1", 0, 100).replace(/\0.*$/s, "");
      long = undefined;
      if (name.startsWith("/") || name.split("/").includes("..")) throw new Stop("a path that leaves the folder");
      const to = name === LIST ? null : take(name);
      const keep = [];
      const sum = createHash("sha256");
      const out = to === null ? null : fs.openSync(to, "w", parseInt(h.toString("latin1", 100, 107), 8));
      for (let left = size; left > 0; ) {
        const b = get(Math.min(CHUNK, left));
        sum.update(b);
        if (name === LIST) keep.push(b);
        if (out !== null) for (let at = 0; at < b.length; ) at += fs.writeSync(out, b, at);
        left -= b.length;
      }
      if (out !== null) {
        fs.fsyncSync(out);
        fs.closeSync(out);
      }
      get(pad(size).length);
      if (name === LIST) list = JSON.parse(Buffer.concat(keep).toString("utf8"));
      else seen[name] = { bytes: size, sha: sum.digest("hex") };
      take.done?.(name);
    }
    get(512);
  } finally {
    fs.closeSync(fd);
  }
  const all = { ...list?.databases, ...list?.files };
  if (list === undefined || Object.keys(all).length !== Object.keys(seen).length) throw new Stop("the copy isn't whole");
  for (const [name, { bytes, sha }] of Object.entries(all)) if (seen[name]?.sha !== sha || seen[name].bytes !== bytes) throw new Stop("a file in the copy isn't what was put in");
  return { list, sha: whole.digest("hex") };
}

function check() {
  if (!there(FINAL)) throw new Stop("there is no copy");
  if (there(PART) && Date.now() - there(PART).mtimeMs < 30_000) throw new Stop("a copy is being made");
  working = true;
  clean();
  room(200e6);
  const rows = {};
  let bad = 0;
  const take = () => WORK;
  take.done = (name) => {
    if (name === LIST || !isDatabase(WORK)) return;
    const db = new DatabaseSync(WORK, { readOnly: true });
    try {
      if (!sound(db)) bad += 1;
      rows[name] = counts(db);
    } finally {
      db.close();
    }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
  };
  const { list, sha } = read(take);
  clean();
  const n = { same: 0, moved: 0, gone: 0, wrong: 0 };
  let more = 0;
  for (const [name, d] of Object.entries(list.databases)) {
    if (!same(rows[name], d.rows)) bad += 1;
    const path = join(ROOT, name);
    if (!there(path)) {
      n.gone += 1;
      continue;
    }
    const { db } = openLive(path);
    let live;
    try {
      live = counts(db);
    } finally {
      db.close();
    }
    const at = Math.max(...[path, `${path}-wal`].map((p) => there(p)?.mtimeMs ?? 0));
    if (same(live, rows[name])) n.same += 1;
    else if (at >= Date.parse(list.at)) {
      n.moved += 1;
      for (const t of new Set([...Object.keys(live), ...Object.keys(rows[name])])) more += Math.abs((live[t] ?? 0) - (rows[name][t] ?? 0));
    } else n.wrong += 1;
  }
  say(`opened ${Object.keys(rows).length} of ${Object.keys(list.databases).length} databases in ${took()}: ${bad} not sound`);
  say(`against the live ones: ${n.same} the same rows, ${n.moved} written to since the copy (${more} rows apart), ${n.gone} gone since, ${n.wrong} WRONG`);
  say(`made ${list.at.slice(0, 16)} UTC, sha256 ${sha}`);
  if (bad + n.wrong > 0) throw new Stop("DON'T RELY ON THIS COPY");
  say("GOOD");
}

function back() {
  const mark = there(join(ROOT, "serving.heartbeat"));
  if (mark && Date.now() - mark.mtimeMs < 60_000) throw new Stop("the server is running (or stopped under a minute ago): hold it first. Nothing was changed");
  if (there(ASIDE) && !there(UNPACKED)) throw new Stop("this was done already: what was live before is in control.aside-before-the-way-back");
  if (!there(ASIDE)) {
    if (!there(FINAL)) throw new Stop("there is no copy");
    room(2 * fs.statSync(FINAL).size);
    const { list } = read((name) => {
      const to = join(UNPACKED, name);
      fs.mkdirSync(dirname(to), { recursive: true, mode: 0o700 });
      return to;
    });
    for (const d of Object.keys(list.databases)) {
      const m = /^(tenants\/[^/]+)\/store\/counterparts\.sqlite$/.exec(d);
      // The word index and the vectors are made again at each memory's first opening (`tenants.ts#RESTORED_MARKER`).
      if (m) fs.writeFileSync(join(UNPACKED, m[1], "restored.marker"), `${new Date().toISOString()}\n`, { mode: 0o600 });
    }
    say(`unpacked and held against its list: ${Object.keys(list.databases).length} databases, ${Object.keys(list.files).length} other files, ${took()}`);
    fs.mkdirSync(ASIDE, { mode: 0o700 }); // from here on, a second run goes on with the moves
  }
  const tops = fs.readdirSync(UNPACKED);
  for (const top of tops) {
    if (there(join(ROOT, top))) fs.renameSync(join(ROOT, top), join(ASIDE, top));
    fs.renameSync(join(UNPACKED, top), join(ROOT, top));
  }
  fs.rmdirSync(UNPACKED);
  say(`put back: ${tops.sort().map((t) => (["control", "keys", "tenants", "demo", "resident-work", "overrides"].includes(t) ? t : "another")).join(", ")}, ${took()}`);
  say("what was live is in control.aside-before-the-way-back: the first start after a day removes it. The copy itself is still there");
}

(async () => {
  if (!["copy", "check", "back"].includes(WHAT)) throw new Stop("say copy, check or back");
  asServer();
  await { copy, check, back }[WHAT]();
})().catch(end);
