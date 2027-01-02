/**
 * IS EVERY BACKUP WHAT ITS STORE IS? (2027-01-01.) Run by an operator, by hand, beside the running server; nothing here
 * runs by itself. It brings each store's backup back into a folder of its own, one store at a time, compares it with the
 * live file row by row, and deletes it. A copy a restart of Litestream damaged can pass SQLite's integrity check
 * (`wal.ts`), so only the rows tell.
 *
 *   node --import ./src/adapters/node-hooks.mjs hosted/src/backup-check.ts --store <id or tag>   # one store: begin with a test account
 *   node --import ./src/adapters/node-hooks.mjs hosted/src/backup-check.ts --all [--control]     # every store; --control: and the accounts' databases
 *
 * WHAT IT SAYS: a store's tag (`tenants.ts#storeTag`) and "same", "differs" or "couldn't be restored", and the counts.
 * Never a word of a memory, an address, an id or a path; Litestream's own messages, which name the path, are dropped.
 *
 * THE LIVE FILE is opened read-only and read 500 rows at a time, each a read of its own, so a save waits for nothing and
 * a fold for milliseconds. With no `-wal` beside it nobody has it open: it is read as it lies there (`immutable=1`), since
 * an ordinary read-only open would leave a `-wal` and a `-shm`.
 *
 * A STORE IN USE: the live rows are read before the restore and after it. A row that was the same both times has to be in
 * the backup, and a row in neither must not be; one that changed meanwhile says nothing. What still differs is asked a
 * second time, after Litestream's next syncs.
 *
 * THE FOLDER (mode 700, under TMPDIR) goes after each store, and at a signal. A kill that can't be caught leaves it: the next run
 * removes what an earlier one left, by its marker and by name, and nothing else.
 */
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdtempSync, readFileSync, readdirSync, rmdirSync, statSync, statfsSync, unlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { constants, setPriority, tmpdir } from "node:os";
import { join, sep } from "node:path";

import { STORE_ID, storeTag } from "./tenants.js";

const PREFIX = "counterparts-backup-check-";
const MARKER = "made-by-backup-check";
const OUT = "back.sqlite";
/** Every name that can be in a folder of this one's: nothing else is ever deleted. */
const NAMES = [OUT, `${OUT}.tmp`, ...["-wal", "-shm", "-journal"].flatMap((x) => [`${OUT}${x}`, `${OUT}.tmp${x}`]), MARKER];
const ROWS = 500;
/** Litestream syncs every second: what was written before the first look is in the bucket after this. */
const SYNC_MS = Number(process.env["BACKUP_CHECK_SYNC_MS"] ?? 3_000);
const RESTORE_MS = 5 * 60_000;

const say = (line: string): void => void process.stdout.write(`${line}\n`);
const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

interface Reader {
  all(sql: string, ...p: unknown[]): Record<string, unknown>[];
  close(): void;
}
function openReader(path: string, immutable: boolean): Reader {
  const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
  const db = new DatabaseSync(`file:${encodeURI(path).replace(/\?/g, "%3F").replace(/#/g, "%23")}?mode=ro${immutable ? "&immutable=1" : ""}`, { readOnly: true });
  return { all: (sql, ...p) => db.prepare(sql).all(...(p as never[])) as Record<string, unknown>[], close: () => db.close() };
}

/** Each table's rows: its key and a hash of it. */
type Rows = Map<string, Map<string, string>>;
let longest = 0;
const plain = (_k: string, v: unknown): unknown => (typeof v === "bigint" ? `${v.toString()}n` : v instanceof Uint8Array ? Buffer.from(v).toString("base64") : v);
const hash = (v: unknown): string => createHash("sha256").update(JSON.stringify(v, plain)).digest("base64").slice(0, 22);
async function readRows(db: Reader, live: boolean): Promise<Rows> {
  const ask = (sql: string, ...p: unknown[]): Record<string, unknown>[] => {
    const t = performance.now();
    const rows = db.all(sql, ...p);
    if (live) longest = Math.max(longest, performance.now() - t);
    return rows;
  };
  const out: Rows = new Map();
  // Litestream's own two tables say where it is, not what the store holds.
  const tables = ask("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '\\_litestream\\_%' ESCAPE '\\' ORDER BY name");
  out.set("", new Map(ask("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE '\\_litestream\\_%' ESCAPE '\\'").map((r) => [`${String(r["type"])} ${String(r["name"])}`, hash(r)])));
  for (const t of tables) {
    const name = `"${String(t["name"]).replace(/"/g, '""')}"`;
    const rows = new Map<string, string>();
    if (/WITHOUT\s+ROWID/i.test(String(t["sql"]))) for (const r of ask(`SELECT * FROM ${name}`)) rows.set(hash(r), "");
    else
      for (let after: unknown = null; ; ) {
        const some = after === null ? ask(`SELECT rowid AS "the rowid", * FROM ${name} ORDER BY rowid LIMIT ${String(ROWS)}`) : ask(`SELECT rowid AS "the rowid", * FROM ${name} WHERE rowid > ? ORDER BY rowid LIMIT ${String(ROWS)}`, after);
        for (const r of some) rows.set(String(r["the rowid"]), hash(r));
        // A signal is heard between two reads.
        await new Promise((done) => setImmediate(done));
        if (some.length < ROWS) break;
        after = some.at(-1)!["the rowid"];
      }
    out.set(String(t["name"]), rows);
  }
  return out;
}
/** The live database's rows now. */
async function liveRows(path: string): Promise<Rows> {
  for (let go = 0; ; go++) {
    const open = existsSync(`${path}-wal`);
    const was = statSync(path).mtimeMs;
    try {
      const db = openReader(path, !open);
      try {
        const rows = await readRows(db, true);
        // Opened by somebody while it was read as if nobody would: read again.
        if (open || (!existsSync(`${path}-wal`) && statSync(path).mtimeMs === was)) return rows;
      } finally {
        db.close();
      }
    } catch (err) {
      if (go >= 2) throw err;
    }
    await sleep(200);
  }
}
/** Rows the backup should have and hasn't, and rows it has that were in neither look. */
function wrong(before: Rows, after: Rows, back: Rows): number {
  let n = 0;
  for (const name of new Set([...before.keys(), ...after.keys(), ...back.keys()])) {
    const [b, a, r] = [before, after, back].map((x) => x.get(name) ?? new Map<string, string>()) as [Map<string, string>, Map<string, string>, Map<string, string>];
    for (const [key, h] of b) if (a.get(key) === h && r.get(key) !== h) n += 1;
    for (const key of r.keys()) if (!b.has(key) && !a.has(key)) n += 1;
  }
  return n;
}

let folder: string | null = null;
let child: ChildProcess | null = null;
/** One folder of ours away: its own files by name, then the folder itself, which fails when anything else is in it. */
function clear(dir: string): boolean {
  for (const name of NAMES) {
    try {
      unlinkSync(join(dir, name));
    } catch {
      /* not there */
    }
  }
  try {
    rmdirSync(dir);
    return true;
  } catch {
    return false;
  }
}
function newFolder(): string {
  folder = mkdtempSync(join(tmpdir(), PREFIX)); // mkdtemp's mode is 700
  writeFileSync(join(folder, MARKER), String(process.pid), { mode: 0o600 });
  return folder;
}
/** What earlier runs left: folders of this name, this user's, with our marker in them (or empty: killed before it was written). Returns how many are still there. */
function clearEarlier(): { cleared: number; left: number } {
  let cleared = 0;
  let left = 0;
  for (const name of readdirSync(tmpdir())) {
    if (!name.startsWith(PREFIX)) continue;
    const dir = join(tmpdir(), name);
    try {
      const st = lstatSync(dir);
      if (!st.isDirectory() || st.uid !== process.getuid?.()) continue;
      const inside = readdirSync(dir);
      if (inside.length > 0 && (!inside.includes(MARKER) || inside.some((f) => !NAMES.includes(f)))) continue;
      if (inside.length > 0 && running(Number(readFileSync(join(dir, MARKER), "utf8")))) left += 1;
      else if (clear(dir)) cleared += 1;
      else left += 1;
    } catch {
      left += 1;
    }
  }
  return { cleared, left };
}
/** Is that process another run of this? Where `/proc` can't say, any live process with that number counts. */
function running(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) return false;
  try {
    process.kill(pid, 0);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ESRCH") return false;
  }
  try {
    return readFileSync(`/proc/${String(pid)}/cmdline`, "utf8").includes("backup-check");
  } catch {
    return !existsSync("/proc/self");
  }
}

const env = (name: string): string | undefined => process.env[name];
/** Litestream's restore of one database's newest state into `out`. Its output is dropped: it names the path. */
function restore(config: string, db: string, out: string): Promise<boolean> {
  return new Promise((done) => {
    const key = env("R2_ACCESS_KEY_ID") ?? env("LITESTREAM_ACCESS_KEY_ID");
    const secret = env("R2_SECRET_ACCESS_KEY") ?? env("LITESTREAM_SECRET_ACCESS_KEY");
    child = spawn(env("LITESTREAM_BIN") ?? "litestream", ["restore", "-config", config, "-parallelism", "2", "-o", out, db], {
      stdio: "ignore",
      timeout: RESTORE_MS,
      killSignal: "SIGKILL",
      env: { PATH: env("PATH") ?? "/usr/local/bin:/usr/bin:/bin", ...(key === undefined ? {} : { LITESTREAM_ACCESS_KEY_ID: key }), ...(secret === undefined ? {} : { LITESTREAM_SECRET_ACCESS_KEY: secret }), ...(env("SSL_CERT_FILE") === undefined ? {} : { SSL_CERT_FILE: env("SSL_CERT_FILE")! }) },
    });
    child.once("error", () => done(false));
    child.once("close", (code) => done(code === 0 && existsSync(out)));
  });
}

type Said = "same" | "differs" | "couldn't be restored";
async function look(config: string, db: string): Promise<Said> {
  const before = await liveRows(db);
  await sleep(SYNC_MS);
  const dir = newFolder();
  const out = join(dir, OUT);
  try {
    if (!(await restore(config, db, out))) return "couldn't be restored";
    const after = await liveRows(db);
    try {
      const copy = openReader(out, true);
      try {
        if (copy.all("PRAGMA integrity_check(1)")[0]?.["integrity_check"] !== "ok") return "differs";
        return wrong(before, after, await readRows(copy, false)) === 0 ? "same" : "differs";
      } finally {
        copy.close();
      }
    } catch {
      // Too damaged to be read at all.
      return "differs";
    }
  } finally {
    child = null;
    clear(dir);
    folder = null;
  }
}

/** The databases the server's own configuration streams now, with what to call each. */
function streamed(dataRoot: string): { path: string; store: string | null; called: string }[] {
  const yml = readFileSync(join(dataRoot, "litestream.yml"), "utf8");
  return [...yml.matchAll(/^ {2}- path: (".*")$/gm)].map((m) => {
    const path = JSON.parse(m[1]!) as string;
    const parts = path.split(sep);
    const at = parts.lastIndexOf("tenants");
    const id = at < 0 ? undefined : parts[at + 1];
    if (id === undefined || !STORE_ID.test(id)) return { path, store: null, called: "a server database" };
    return { path, store: id, called: `store ${storeTag(id)}${parts[at + 2] === "store" ? "" : " (a product's database)"}` };
  });
}

async function main(args: string[]): Promise<number> {
  const at = args.indexOf("--store");
  const one = at < 0 ? undefined : args[at + 1];
  const known = new Set(["--all", "--control", "--store"]);
  if (args.some((a, i) => !known.has(a) && !(at >= 0 && i === at + 1)) || (one === undefined) === !args.includes("--all") || (at >= 0 && one === undefined)) {
    say("backup-check --store <id or tag>, or --all [--control]");
    return 2;
  }
  const dataRoot = env("HOSTED_DATA_ROOT");
  if (dataRoot === undefined || !existsSync(join(dataRoot, "litestream.yml"))) {
    say("no litestream.yml under HOSTED_DATA_ROOT: nothing is backed up from here");
    return 2;
  }
  try {
    setPriority(constants.priority.PRIORITY_LOW); // Litestream's restore inherits it
  } catch {
    /* as it is */
  }
  const earlier = clearEarlier();
  if (earlier.cleared > 0) say(`${String(earlier.cleared)} folder(s) an earlier run left: removed`);
  if (earlier.left > 0) {
    say("another run is at work, or an earlier run's folder can't be removed yet: nothing done. Try again in some minutes");
    return 2;
  }
  const all = streamed(dataRoot);
  const todo = all.filter((d) => (one !== undefined ? d.store !== null && (d.store === one || storeTag(d.store) === one) : d.store !== null || args.includes("--control"))).filter((d) => existsSync(d.path));
  if (todo.length === 0) {
    say("no such store in the backups' configuration (one left out for now, `backups: waits`, isn't either)");
    return 2;
  }
  const size = (d: { path: string }): number => [d.path, `${d.path}-wal`].reduce((n, p) => n + (existsSync(p) ? statSync(p).size : 0), 0);
  const need = 2 * Math.max(...todo.map(size));
  const disk = statfsSync(tmpdir());
  const free = disk.bavail * disk.bsize;
  const least = Number(env("BACKUP_CHECK_FREE") ?? free); // tests: as if only this much were free
  if (Math.min(free, least) < need) {
    say(`not enough room for the largest store twice over (${String(Math.ceil(need / 1e6))} MB needed in the temp folder): nothing done`);
    return 2;
  }
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
    process.on(signal, () => {
      const end = (): void => {
        if (folder !== null) clear(folder);
        process.exit(130);
      };
      if (child === null || child.exitCode !== null || child.signalCode !== null) end();
      else {
        child.removeAllListeners("close");
        child.once("close", end);
        child.kill("SIGKILL");
      }
    });
  const counts = new Map<Said | "couldn't be read", number>();
  for (const [i, d] of todo.entries()) {
    let said: Said | "couldn't be read";
    try {
      said = await look(join(dataRoot, "litestream.yml"), d.path);
      if (said !== "same" && existsSync(d.path)) {
        await sleep(2 * SYNC_MS);
        said = await look(join(dataRoot, "litestream.yml"), d.path);
      }
    } catch {
      // The live file: deleted meanwhile, or held whole.
      said = "couldn't be read";
    }
    counts.set(said, (counts.get(said) ?? 0) + 1);
    say(`${String(i + 1)}/${String(todo.length)} ${d.called}: ${said}`);
  }
  say(`${[...counts].map(([what, n]) => `${String(n)} ${what}`).join(", ")}. Longest single read of a live database: ${longest.toFixed(1)} ms`);
  return counts.size === 1 && counts.has("same") ? 0 : 1;
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (err: unknown) => {
    // Its message may name a path.
    say(`stopped: ${err instanceof Error ? ((err as NodeJS.ErrnoException).code ?? err.name) : "an error"}`);
    if (folder !== null) clear(folder);
    process.exit(2);
  },
);
