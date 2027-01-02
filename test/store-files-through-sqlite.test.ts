/**
 * NOBODY OPENS A STORE'S DATABASE FILE EXCEPT SQLITE (2027-01-02). On macOS and Linux a process that opens and closes a
 * file gives up every lock it holds on it, also those SQLite took for another part of the program. Another process may
 * then take away the `-wal` this one still writes to, and saves that were answered "ok" are gone (measured: ten). So
 * code that may run while the store is open reads it through SQLite, or has another process read it.
 *
 * This reads the sources: each plain read, open or copy that by its words is about a database file has to be in the list
 * below, with why it may. A path in a variable with a name that says nothing of it gets past; a reviewer has to see that.
 * The `-wal` has no locks of SQLite's on it: reading that one is fine.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join, sep } from "node:path";

const ROOT = join(import.meta.dir, "..");
/** What opens a file without SQLite, and its arguments as far as the line goes. */
const OPENS = /(?<![.\w])(?:readFileSync|openSync|copyFileSync|cpSync|createReadStream|openAsBlob|sha256File|copyFile|cp)\((.*)$/;
const ABOUT_A_DATABASE = /sqlite|-shm|DATABASE_FILE|operational\(|database|dbPath|tmpDb|\bdb\b|snapshotDb|\bcopy\b|source\.path|from, to/i;
const WAL_ONLY = /^`\$\{\w+\}-wal`/;

const MAY: Record<string, string> = {
  "src/adapters/cli/export.ts: tmpDb": "a copy made for the export, closed",
  "src/adapters/cli/move-up.ts: copy": "a copy made for the move, closed",
  "src/adapters/cli/rollback.ts: plan.copy.db": "a snapshot, and the store is not open: a rollback refuses while anything uses it",
  "src/adapters/cli/rollback.ts: dbPath": "the same",
  "src/adapters/cli/rollback.ts: snapshotDb": "a snapshot",
  "src/adapters/cli/commands-import.ts: source.path": "the file the person gave, not a store in use",
  "src/adapters/cli/snapshot.ts: from": "what sits beside the database; the database goes by VACUUM INTO",
};

/** Each such call in a text, by its first argument. */
function opens(text: string): string[] {
  const found: string[] = [];
  for (const line of text.split("\n")) {
    if (/^\s*(\*|\/\/|\/\*|import |export function|function )/.test(line)) continue;
    const args = OPENS.exec(line)?.[1];
    if (args === undefined || !ABOUT_A_DATABASE.test(args) || WAL_ONLY.test(args)) continue;
    found.push(/^[\w.]+(?=[,)])/.exec(args)?.[0] ?? args);
  }
  return found;
}

describe("a store's files are opened by SQLite alone", () => {
  const found = new Set<string>();
  for (const dir of ["src", "hosted/src"]) {
    for (const f of readdirSync(join(ROOT, dir), { recursive: true }) as string[]) {
      if (!/\.m?ts$|\.mjs$/.test(f)) continue;
      for (const arg of opens(readFileSync(join(ROOT, dir, f), "utf8"))) found.add(`${dir}/${f.replaceAll(sep, "/")}: ${arg}`);
    }
  }

  test("no plain read, open or copy of a database file outside the list", () => {
    expect([...found].filter((f) => !(f in MAY))).toEqual([]);
  });

  test("the list names nothing that is gone", () => {
    expect(Object.keys(MAY).filter((f) => !found.has(f))).toEqual([]);
  });

  test("what it catches, and what it lets be", () => {
    const caught = ["const a = readFileSync(paths.operational(dir));", "  copyFileSync(join(dir, DATABASE_FILE), to);", "const fd = openSync(`${database}-shm`, \"r\");", "return createReadStream(store.dir + \"/counterparts.sqlite\");"];
    for (const line of caught) expect(opens(line)).toHaveLength(1);
    const fine = ["const fd = openSync(`${database}-wal`, \"r\");", "// readFileSync(dbPath) would do harm", "readFileSync(configPath, \"utf8\");"];
    for (const line of fine) expect(opens(line)).toEqual([]);
  });
});
