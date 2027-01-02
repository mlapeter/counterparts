/**
 * THE CHECK OF EVERY BACKUP AGAINST ITS STORE (`src/backup-check.ts`), run as an operator runs it: its own process, beside
 * the live files. A stand-in for Litestream makes the copies here; the real one is asked in `backup-restart.test.ts`.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";

import { openDb } from "../../src/core/store/db.js";
import type { Db } from "../../src/core/store/db.js";
import { storeTag } from "../src/tenants.js";
import { tempRoot } from "./helpers.js";

const HOOKS = new URL("../../src/adapters/node-hooks.mjs", import.meta.url).pathname;
const CHECK = new URL("../src/backup-check.ts", import.meta.url).pathname;
// The server runs on Node, and the check with it: its SQLite is node's.
const onNode = (process.versions as { bun?: string }).bun === undefined ? test : test.skip;

let tmp: { root: string; remove: () => void };
const closers: (() => unknown)[] = [];
beforeEach(() => {
  tmp = tempRoot("check");
  mkdirSync(join(tmp.root, "tmp"));
  mkdirSync(join(tmp.root, "data"));
});
afterEach(() => {
  for (const c of closers.splice(0).reverse()) {
    try {
      c();
    } catch {
      /* closed */
    }
  }
  tmp.remove();
});
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const WORD = "xylophone";

/** A store's database with rows in it, held open as Litestream holds every one (so its `-wal` stays), unless `closed`. */
function store(id: string, closed = false): { path: string; db: Db } {
  const dir = join(tmp.root, "data", "tenants", id, "store");
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "counterparts.sqlite");
  const db = openDb(path, { wal: true });
  db.exec("CREATE TABLE memories (id TEXT PRIMARY KEY, body TEXT, n INTEGER); CREATE TABLE facts (k TEXT PRIMARY KEY, v BLOB) WITHOUT ROWID");
  db.transaction(() => {
    for (let i = 0; i < 1_200; i++) db.run("INSERT INTO memories VALUES (?, ?, 0)", `mem_${String(i)}`, `${WORD} ${String(i)}`);
    db.run("INSERT INTO facts VALUES ('a', x'00ff')");
  });
  if (closed) db.close();
  else closers.push(() => db.close());
  return { path, db };
}
const id = (n: number): string => String(n).repeat(32);
type Copy = { do: "copy" | "fail" | "hang"; then?: string };
/** The configuration as `Backups.config` writes its databases, and a Litestream whose restore is a copy of the live file, changed by `then` (SQL). */
function streamed(stores: { path: string; copy: Copy | Copy[] }[]): void {
  writeFileSync(join(tmp.root, "data", "litestream.yml"), `dbs:\n${stores.map((s) => `  - path: ${JSON.stringify(s.path)}\n    replica:\n      type: s3\n`).join("")}`);
  writeFileSync(join(tmp.root, "plan.json"), JSON.stringify(Object.fromEntries(stores.map((s) => [s.path, [s.copy].flat()]))));
  const js = join(tmp.root, "stand-in.mjs");
  writeFileSync(
    js,
    `import { DatabaseSync } from "node:sqlite"; import { copyFileSync, readFileSync, writeFileSync, existsSync } from "node:fs";
const args = process.argv.slice(2), out = args[args.indexOf("-o") + 1], db = args.at(-1), plan = ${JSON.stringify(join(tmp.root, "plan.json"))};
const all = JSON.parse(readFileSync(plan, "utf8")), mine = all[db], now = mine.length > 1 ? mine.shift() : mine[0]; writeFileSync(plan, JSON.stringify(all));
console.error("time=now db=" + db); console.log(db);
if (now.do === "fail") process.exit(1);
if (now.do === "hang") { writeFileSync(out + ".tmp", "half a copy"); setTimeout(() => {}, 20_000); } // killed with its parent, or over by itself
else { if (!existsSync(db + "-wal")) copyFileSync(db, out); else { const live = new DatabaseSync(db, { readOnly: true }); live.prepare("VACUUM INTO ?").run(out); live.close(); } if (now.then) { const c = new DatabaseSync(out); c.exec(now.then); c.close(); } }
`,
  );
  const bin = join(tmp.root, "litestream");
  writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" --disable-warning=ExperimentalWarning "${js}" "$@"\n`);
  chmodSync(bin, 0o755);
}
function run(args: string[], more: Record<string, string> = {}): { child: ChildProcess; done: Promise<{ code: number | null; text: string }> } {
  const child = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "--import", HOOKS, CHECK, ...args], {
    stdio: ["ignore", "pipe", "pipe"],
    env: { PATH: process.env["PATH"] ?? "/usr/bin:/bin", HOME: tmp.root, TMPDIR: join(tmp.root, "tmp"), HOSTED_DATA_ROOT: join(tmp.root, "data"), LITESTREAM_BIN: join(tmp.root, "litestream"), BACKUP_CHECK_SYNC_MS: "50", ...more },
  });
  closers.push(() => child.kill("SIGKILL"));
  let text = "";
  for (const s of [child.stdout, child.stderr]) s.on("data", (d: Buffer) => void (text += d.toString("utf8")));
  return { child, done: new Promise((r) => child.once("close", (code) => r({ code, text }))) };
}
const left = (): string[] => readdirSync(join(tmp.root, "tmp"));
const beside = (path: string): string[] => readdirSync(join(path, "..")).sort();

describe("is every backup what its store is?", () => {
  onNode("a whole copy, one with an old row that passes SQLite's own check, one with a row that was erased, and none at all: said by tag, and nothing left behind", async () => {
    const [whole, old, erased, none, closed] = [store(id(1)), store(id(2)), store(id(3)), store(id(4)), store(id(5), true)];
    old.db.run("UPDATE memories SET body = 'new' WHERE id = 'mem_700'");
    streamed([
      { path: whole.path, copy: { do: "copy" } },
      { path: old.path, copy: { do: "copy", then: "UPDATE memories SET body = 'old' WHERE id = 'mem_700'" } },
      { path: erased.path, copy: { do: "copy", then: "INSERT INTO memories VALUES ('mem_gone', 'erased', 1)" } },
      { path: none.path, copy: { do: "fail" } },
      { path: closed.path, copy: { do: "copy" } },
    ]);
    const before = [whole, closed].map((s) => ({ files: beside(s.path), bytes: readFileSync(s.path), wal: existsSync(`${s.path}-wal`) ? readFileSync(`${s.path}-wal`) : null, at: statSync(s.path).mtimeMs }));
    const r = await run(["--all"]).done;
    const said = (n: number): string => new RegExp(`store ${storeTag(id(n))}: (.*)`).exec(r.text)?.[1] ?? r.text;
    assert.deepEqual([1, 2, 3, 4, 5].map(said), ["same", "differs", "differs", "couldn't be restored", "same"]);
    assert.equal(r.code, 1);
    assert.match(r.text, /2 same, 2 differs, 1 couldn't be restored\. Longest single read of a live database: [\d.]+ ms/);
    for (const never of [WORD, tmp.root, ...[1, 2, 3, 4, 5].map(id)]) assert.ok(!r.text.includes(never), never);
    assert.deepEqual(left(), []);
    for (const [i, s] of [whole, closed].entries()) {
      assert.deepEqual(beside(s.path), before[i]!.files, "no -wal or -shm of its own");
      assert.ok(readFileSync(s.path).equals(before[i]!.bytes) && statSync(s.path).mtimeMs === before[i]!.at);
      if (before[i]!.wal !== null) assert.ok(readFileSync(`${s.path}-wal`).equals(before[i]!.wal!));
    }
  });

  onNode("one store only, by its id or its tag; a copy that was behind for a moment is asked again", async () => {
    const [mine, other] = [store(id(1)), store(id(2))];
    streamed([{ path: mine.path, copy: [{ do: "copy", then: "DELETE FROM memories WHERE id = 'mem_3'" }, { do: "copy" }] }, { path: other.path, copy: { do: "fail" } }]);
    for (const name of [id(1), storeTag(id(1))]) {
      const r = await run(["--store", name]).done;
      assert.equal(r.code, 0, r.text);
      assert.match(r.text, /^1\/1 store [0-9a-f]{16}: same$/m);
    }
    assert.equal((await run(["--store", id(7)]).done).code, 2);
    assert.equal((await run([]).done).code, 2, "never every store unasked");
  });

  onNode("a store in use is the same too, and no save of its waits", async () => {
    const s = store(id(1));
    streamed([{ path: s.path, copy: { do: "copy" } }]);
    const r = run(["--all"]);
    let over = false;
    void r.done.then(() => (over = true));
    let worst = 0;
    let n = 0;
    while (!over) {
      const t = performance.now();
      s.db.run("INSERT INTO memories VALUES (?, 'said just now', 0)", `mem_new_${String(n)}`);
      s.db.run("UPDATE memories SET n = n + 1 WHERE id = 'mem_5'");
      if (n % 3 === 0) s.db.run("DELETE FROM memories WHERE id = ?", `mem_${String(1_000 + (n % 200))}`);
      worst = Math.max(worst, performance.now() - t);
      n += 1;
      await sleep(5);
    }
    const { text, code } = await r.done;
    assert.match(text, /: same$/m);
    assert.equal(code, 0);
    assert.ok(n > 20 && worst < 1_000, `${String(n)} saves, the slowest ${worst.toFixed(0)} ms`);
  });

  onNode("stopped in the middle it takes its folder with it; killed outright, the next run does, and touches no other folder", async () => {
    const s = store(id(1));
    streamed([{ path: s.path, copy: { do: "hang" } }]);
    const half = async (): Promise<ReturnType<typeof run>> => {
      const r = run(["--all"]);
      for (let i = 0; i < 400 && !left().some((f) => existsSync(join(tmp.root, "tmp", f, "back.sqlite.tmp"))); i++) await sleep(25);
      const [dir] = left();
      assert.ok(dir !== undefined, "at work");
      assert.equal(statSync(join(tmp.root, "tmp", dir)).mode & 0o777, 0o700);
      return r;
    };
    for (const signal of ["SIGTERM", "SIGHUP"] as const) {
      const r = await half();
      r.child.kill(signal);
      await r.done;
      assert.deepEqual(left(), [], signal);
    }
    const r = await half();
    r.child.kill("SIGKILL");
    await new Promise((done) => r.child.once("exit", done));
    assert.equal(left().length, 1);
    // Somebody else's, whatever their name.
    const others = ["counterparts-backup-check-mine", "counterparts-backup-check-noted", "elsewhere"].map((n) => join(tmp.root, "tmp", n));
    for (const o of others) mkdirSync(o);
    writeFileSync(join(others[0]!, "back.sqlite"), "not ours: no marker");
    writeFileSync(join(others[1]!, "made-by-backup-check"), "1");
    writeFileSync(join(others[1]!, "notes.txt"), "and something we never make");
    streamed([{ path: s.path, copy: { do: "copy" } }]);
    const next = await run(["--all"]).done;
    assert.equal(next.code, 0, next.text);
    assert.match(next.text, /1 folder\(s\) an earlier run left: removed/);
    assert.deepEqual(left().sort(), ["counterparts-backup-check-mine", "counterparts-backup-check-noted", "elsewhere"]);
    assert.equal(readdirSync(others[1]!).length, 2);
  });

  onNode("without room for the largest store twice over it does nothing", async () => {
    const s = store(id(1));
    streamed([{ path: s.path, copy: { do: "copy" } }]);
    const r = await run(["--all"], { BACKUP_CHECK_FREE: String(Math.round(1.5 * statSync(s.path).size)) }).done;
    assert.equal(r.code, 2);
    assert.match(r.text, /not enough room/);
    assert.deepEqual(left(), []);
  });
});
