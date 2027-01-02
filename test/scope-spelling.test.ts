/**
 * A FOLDER THAT IS OFF IS OFF HOWEVER ITS PATH IS WRITTEN (2027-01-01). Windows and macOS usually take `c:\work` for
 * `C:\Work` and `~/work` for `~/Work`; the setting went by the letters, so a session in the other spelling was recorded.
 *
 * Through the doors: the setting is made by the console (`counterparts scope`), and every session is the real hook, a
 * child process, under bun and under Node: on macOS only Node's `realpathSync` handed the typed spelling back, so bun
 * alone would have shown nothing. Node is the one on PATH; too old or none, and its half is skipped, which is said.
 * `windows.yml` runs this file on Windows too. Hermetic: a fresh temp folder, removed after.
 */
import { spawnSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, parse } from "node:path";
import { fileURLToPath } from "node:url";

import { canonicalScopePath, lookupScope, ownEntry, readScopes, setScope } from "../src/adapters/scopes.js";

const WINDOWS = process.platform === "win32";
const SECRET = "the violet kettle is for the harbour master";
const src = (name: string): string => fileURLToPath(new URL(`../src/adapters/${name}`, import.meta.url));

const NODE = Bun.which("node") ?? "";
const NODE_RUNS = NODE !== "" && spawnSync(NODE, ["-e", "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=15)?0:1)"]).status === 0;
if (!NODE_RUNS) console.log("SKIPPED under Node: none on PATH, or older than 22.15");
const RUNTIMES: readonly (readonly string[])[] = [[process.execPath], ...(NODE_RUNS ? [[NODE, "--import", new URL("../src/adapters/node-hooks.mjs", import.meta.url).href]] : [])];

let root: string;
let work: string;
let config: string;
let store: string;
let sessions = 0;

beforeAll(() => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), "counterparts-spelling-")));
  work = join(root, "Work");
  mkdirSync(join(work, "Sub"), { recursive: true });
  mkdirSync(join(root, "Other"));
  store = join(root, "store");
  config = join(root, "conf", "claude-code.json");
  mkdirSync(dirname(config));
  writeFileSync(config, JSON.stringify({ dataDir: store, injectionBudgetBytes: 9_000, timeZone: "UTC" }));
});
afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

const env = (): NodeJS.ProcessEnv => ({ ...process.env, COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1", COUNTERPARTS_DATA_DIR: store, COUNTERPARTS_CONFIG: config, HOME: join(root, "home"), USERPROFILE: join(root, "home") });

/** `bun <file>`, or `node --import … <file>`. */
const run = (runtime: readonly string[], file: string, args: readonly string[], opts: { input?: string } = {}): { status: number | null; stdout: string; stderr: string } =>
  spawnSync(runtime[0] as string, [...runtime.slice(1), file, ...args], { encoding: "utf8", env: env(), ...opts });

function set(folder: string, flag: string, runtime = RUNTIMES.at(-1) as readonly string[]): void {
  const r = run(runtime, src("cli/bin/counterparts.ts"), ["scope", folder, flag]);
  expect([r.status, r.stderr]).toEqual([0, ""]);
}

/** One session in `cwd` under each runtime, by the real hook: was it shown anything, and were the person's words kept? */
function session(cwd: string): { shown: boolean; kept: boolean } {
  const each = RUNTIMES.map((runtime) => one(cwd, runtime));
  const first = each[0] as { shown: boolean; kept: boolean };
  for (const [i, e] of each.entries()) expect([cwd, RUNTIMES[i]?.[0], e]).toEqual([cwd, RUNTIMES[i]?.[0], first]);
  return first;
}

function one(cwd: string, runtime: readonly string[]): { shown: boolean; kept: boolean } {
  const id = `dddd4444-0000-4000-8000-${String(++sessions).padStart(12, "0")}`;
  const words = `${SECRET} ${id}`;
  const fire = (event: string, more: object): string => {
    const r = run(runtime, src("claude-code/bin/hook.ts"), [], { input: JSON.stringify({ session_id: id, hook_event_name: event, cwd, ...more }) });
    expect([r.status, r.status === 0 ? "" : r.stderr]).toEqual([0, ""]);
    return r.stdout;
  };
  const shown = fire("SessionStart", { source: "startup" }) !== "";
  fire("UserPromptSubmit", { prompt: words });
  const transcript = join(root, `${id}.jsonl`);
  const line = (role: string, content: unknown): string => JSON.stringify({ type: role, uuid: `${role}-${id}`, sessionId: id, cwd, timestamp: new Date().toISOString(), message: { role, content } });
  writeFileSync(transcript, `${line("user", words)}\n${line("assistant", [{ type: "text", text: "Noted." }])}\n`);
  fire("Stop", { transcript_path: transcript });
  return { shown, kept: holds(store, words) };
}

function holds(dir: string, words: string): boolean {
  if (!existsSync(dir)) return false;
  return readdirSync(dir, { withFileTypes: true }).some((e) => {
    const at = join(dir, e.name);
    return e.isDirectory() ? holds(at, words) : e.isFile() && readFileSync(at).includes(words);
  });
}

/** Does this disk take `work` for `Work`? Windows and macOS: usually. */
const sameLetters = (): boolean => existsSync(join(root, "wORK")) && statSync(join(root, "wORK")).ino === statSync(work).ino;

function spellings(): string[] {
  const all = [work, work + (WINDOWS ? "\\" : "/"), join(work, "Sub"), join(work, "not there yet")];
  if (sameLetters()) all.push(join(root, "work"), join(root, "WORK") + "/", join(root, "work", "sub"), join(root, "work", "not there yet"));
  if (WINDOWS) {
    const small = work.replace(/^[A-Z]/, (c) => c.toLowerCase());
    all.push(small, small.toLowerCase(), small.toLowerCase().replaceAll("\\", "/"), `${small.toLowerCase()}\\sub\\`, `\\\\?\\${work}`);
  }
  return all;
}

describe("a folder's setting, whatever the spelling", () => {
  test("off: nothing shown, nothing kept; paused (which says so) and observer: nothing kept; another folder is as it was", () => {
    // That the words are found when they are kept, or nothing below would mean anything.
    expect(session(join(root, "Other"))).toEqual({ shown: true, kept: true });
    for (const [flag, shown] of [["--off", false], ["--pause", true], ["--observer", true]] as const) {
      set(work, flag);
      for (const at of flag === "--off" ? spellings() : spellings().slice(-2)) expect([flag, at, session(at)]).toEqual([flag, at, { shown, kept: false }]);
    }
    expect(session(join(root, "Other"))).toEqual({ shown: true, kept: true });
  }, 240_000);

  test("set under another spelling, it holds for the folder, and is one entry", () => {
    if (!sameLetters()) return;
    set(join(root, "work"), "--on");
    set(join(root, "WORK"), "--off");
    expect(session(work)).toEqual({ shown: false, kept: false });
    expect(Object.keys(readScopes(join(dirname(config), "scopes.json")).registry?.scopes ?? {})).toEqual([work]);
  }, 60_000);

  test("an entry written under another spelling before this holds too", () => {
    if (!sameLetters()) return;
    writeFileSync(join(dirname(config), "scopes.json"), JSON.stringify({ version: 1, scopes: { [join(root, "work")]: { mode: "off", since: "2026-12-01T00:00:00.000Z" } } }));
    expect(session(work)).toEqual({ shown: false, kept: false });
  }, 60_000);

  test("two entries from before, one per spelling: the more private one holds in either order, a pause goes back to it, and the next setting replaces both", () => {
    if (!sameLetters()) return;
    const file = join(dirname(config), "scopes.json");
    const since = "2026-12-01T00:00:00.000Z";
    const entry = { on: { mode: "on", since }, observer: { mode: "observer", since }, paused: { mode: "paused", since }, off: { mode: "off", since }, back: { mode: "paused", since, resumeTo: "observer" } };
    const write = (first: object, second: object): void => writeFileSync(file, JSON.stringify({ version: 1, scopes: { [join(root, "work")]: first, [work]: second } }));
    const order = [entry.on, entry.observer, entry.paused, entry.back, entry.off];
    for (const [i, less] of order.entries()) {
      for (const more of order.slice(i + 1)) {
        for (const [first, second] of [[less, more], [more, less]] as const) {
          write(first, second);
          const { registry } = readScopes(file);
          expect(lookupScope(registry, work).entry).toMatchObject(more);
          expect(ownEntry(registry, join(root, "WORK"))).toMatchObject(more);
          expect(Object.entries(setScope(registry, join(root, "wORK"), "on", { at: since }).scopes).map(([k, e]) => [k, e.mode])).toEqual([[work, "on"]]);
        }
      }
    }
    write(entry.on, entry.observer);
    set(work, "--pause");
    set(join(root, "work"), "--resume");
    expect(Object.entries(readScopes(file).registry?.scopes ?? {}).map(([k, e]) => [k, e.mode])).toEqual([[work, "observer"]]);
    for (const [first, second] of [[entry.off, entry.on], [entry.on, entry.off]] as const) {
      write(first, second);
      for (const at of [work, join(root, "work")]) expect([at, session(at)]).toEqual([at, { shown: false, kept: false }]);
    }
    set(join(root, "WORK"), "--on");
    expect(session(work)).toEqual({ shown: true, kept: true });
  }, 120_000);

  test("where the disk tells `work` from `Work`, they stay two folders", () => {
    if (sameLetters()) return;
    mkdirSync(join(root, "work"));
    set(work, "--off");
    expect(session(join(root, "work"))).toEqual({ shown: true, kept: true });
    expect(canonicalScopePath(join(root, "WORK"))).toBe(join(root, "WORK"));
  }, 60_000);

  // Windows shares its own disk as `\\localhost\C$`, so a share can be tried without a second computer.
  const share = (p: string): string => `\\\\localhost\\${parse(p).root[0]}$\\${p.slice(3)}`;
  test.skipIf(!WINDOWS)("a folder on a share, which was read as no path at all", () => {
    if (!existsSync(share(work))) return console.log("SKIPPED: this machine doesn't share its own disk");
    const file = join(dirname(config), "scopes.json");
    writeFileSync(file, JSON.stringify({ version: 1, scopes: {} }));
    set(share(work), "--off");
    expect(readScopes(file).refused).toEqual([]);
    for (const at of [share(work), share(work).toLowerCase(), `${share(work)}\\Sub`]) expect([at, session(at)]).toEqual([at, { shown: false, kept: false }]);
  }, 60_000);

  test("a share's name is a whole path, on every system that reads the file", () => {
    const file = join(root, "shares.json");
    const key = "\\\\server\\plans";
    writeFileSync(file, JSON.stringify({ version: 1, scopes: { [key]: { mode: "off", since: "2026-12-01T00:00:00.000Z" }, "plans": { mode: "off", since: "2026-12-01T00:00:00.000Z" } } }));
    const read = readScopes(file);
    expect(read.refused.map((r) => r.key)).toEqual(["plans"]);
    if (WINDOWS) expect(lookupScope(read.registry, "\\\\server\\plans\\inner").mode).toBe("off");
  });
});
