/**
 * `counterparts import <file.sqlite>` (OWN2, 2026-12-02): a hosted "Download my
 * memory" file taken in as a local install's memory, in one command.
 *
 * The file is made the way hosted makes it (`export-home.test.ts`'s
 * `hostedDownload`): the memory server as claude.ai's host opens it, memories
 * through `remember`, then the core's plaintext export — the function
 * `hosted/src/app.ts` calls. Then the console runs as a child, in a scratch
 * HOME with `COUNTERPARTS_REQUIRE_EXPLICIT_DIR=1`, and every store is named.
 *
 * Checked: the swap (old store set aside whole, with its backups; 700/600 on a
 * 644 download; `ask`/`recall` find the memory with no `verify --rebuild`);
 * no store at all; the refusal while a session holds the store; a newer file's
 * sentence (here and from `ask`/`doctor` on a store that is ahead); an older
 * file upgraded; a `--passphrase` copy named for what it is.
 *
 * Hermetic (CLAUDE.md): one temp dir per test, removed after it.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { exportStore } from "../src/adapters/cli/export.js";
import { CLAUDE_AI_HOST } from "../src/adapters/hosts.js";
import { openServer } from "../src/adapters/mcp/index.js";
import type { SpawnPlan } from "../src/adapters/spawn.js";
import { SCHEMA_VERSION } from "../src/core/store/index.js";
import { plantTold } from "../src/core/told.js";

const CLI = resolve(import.meta.dir, "../src/adapters/cli/bin/counterparts.ts");

let root = "";

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "cp-import-")));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/** A hosted store written through the memory server, then downloaded: the `.sqlite` alone, mode 644 as a browser saves it. */
async function hostedDownload(): Promise<{ file: string; kayak: string }> {
  const dir = join(root, "hosted", "store");
  const server = openServer({
    dir,
    host: CLAUDE_AI_HOST,
    env: {},
    toldSurface: "hosted",
    lifecycle: { spawner: (_plan: SpawnPlan) => ({ pid: 4242 }) },
    manifestVersion: () => null,
  });
  try {
    const store = server.counterpart.store;
    plantTold(store, "hosted");
    const r = await server.call("remember", { session: "h1", title: "The blue kayak", text: "The owner keeps a blue kayak in the boathouse by the lake." });
    const kayak = String((r.structuredContent as Record<string, unknown>)["id"]);
    const target = join(root, "hosted", "out");
    expect(exportStore(store, { target, plaintext: true }).ok).toBe(true);
    const name = readdirSync(target).find((n) => n.endsWith(".sqlite"))!;
    const file = join(root, "Downloads", "counterparts-2026-12-02.sqlite");
    mkdirSync(join(root, "Downloads"), { recursive: true });
    copyFileSync(join(target, name), file);
    chmodSync(file, 0o644);
    return { file, kayak };
  } finally {
    server.counterpart.close();
  }
}

/** The console, as a child, in a scratch HOME. */
function cli(args: string[]): { status: number | null; out: string; err: string } {
  const home = join(root, "home");
  mkdirSync(home, { recursive: true });
  const r = spawnCli(args, home);
  return { status: r.status, out: r.stdout, err: r.stderr };
}

function spawnCli(args: string[], home: string): { status: number | null; stdout: string; stderr: string } {
  const r = Bun.spawnSync([process.execPath, "run", CLI, ...args], {
    cwd: root,
    env: {
      PATH: process.env["PATH"] ?? "/usr/bin:/bin",
      HOME: home,
      COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1",
      COUNTERPARTS_UPDATE_CHECK: "off",
    },
  });
  return { status: r.exitCode, stdout: r.stdout.toString(), stderr: r.stderr.toString() };
}

/** A local install's layout: `<base>/store` with a memory in it, `<base>/snapshots`, the configuration beside. */
function localInstall(): { base: string; store: string } {
  const base = join(root, "local");
  const store = join(base, "store");
  expect(cli(["init", "--dir", store]).status).toBe(0);
  const noted = cli(["note", "The red bicycle lives in the garage.", "--dir", store]);
  expect(noted.status).toBe(0);
  mkdirSync(join(base, "snapshots"), { recursive: true });
  writeFileSync(join(base, "snapshots", "marker.txt"), "the old memory's backups\n");
  writeFileSync(join(base, "claude-code.json"), JSON.stringify({ dataDir: store }), "utf8");
  return { base, store };
}

function modeOf(path: string): number {
  return statSync(path).mode & 0o777;
}

function stamp(path: string, value: string): void {
  const db = new Database(path);
  try {
    db.run("UPDATE meta SET value = ? WHERE key = 'schemaVersion'", [value]);
  } finally {
    db.close();
  }
}

describe("counterparts import", () => {
  test("a hosted download replaces the local memory: the old store and its backups set aside whole, 700/600, and ask and recall find the memory at once", async () => {
    const ex = await hostedDownload();
    const { base, store } = localInstall();
    const downloaded = readFileSync(ex.file);

    const r = cli(["import", ex.file, "--dir", store]);
    expect(r.status).toBe(0);
    // The dated name is today's; find it rather than assume the clock.
    const parked = readdirSync(base).filter((n) => n.startsWith("store.parked-"));
    expect(parked.length).toBe(1);
    const asideStore = join(base, parked[0]!);
    expect(r.out).toContain(`The memory that was here is set aside, whole: ${asideStore}`);
    expect(r.out).toContain("Its backups went with it:");
    expect(r.out).toContain("Next: start a Claude Code or Claude Desktop session");
    expect(r.out).toContain("To go back to the memory that was here");
    expect(r.out).toMatch(/Done: \d+ memor(y|ies) in place, word index built\./);

    // The old memory, untouched, where the output says.
    expect(existsSync(join(asideStore, "counterparts.sqlite"))).toBe(true);
    const old = cli(["ask", "red bicycle garage", "--dir", asideStore]);
    expect(old.out).toContain("red bicycle");
    expect(readdirSync(base).some((n) => n.startsWith("snapshots.parked-"))).toBe(true);

    // The new one: private, whatever the download's mode was, and no staging left behind.
    expect(modeOf(store)).toBe(0o700);
    expect(modeOf(join(store, "counterparts.sqlite"))).toBe(0o600);
    expect(readdirSync(base).some((n) => n.startsWith("store.new-"))).toBe(false);

    // A question finds the hosted memory with no verify --rebuild; the old one is gone from it.
    const ask = cli(["ask", "what kayak does the owner keep", "--dir", store]);
    expect(ask.status).toBe(0);
    expect(ask.out).toContain(ex.kayak);
    expect(ask.out).not.toContain("word index is empty");
    expect(cli(["recall", "red bicycle garage", "--dir", store]).out).not.toContain("red bicycle");
    expect(cli(["recall", "blue kayak boathouse", "--dir", store]).out).toContain(ex.kayak);
    // The download is left where it was, byte for byte, with nothing beside it.
    expect(readFileSync(ex.file).equals(downloaded)).toBe(true);
    expect(readdirSync(join(root, "Downloads"))).toEqual(["counterparts-2026-12-02.sqlite"]);
  }, 60_000);

  test("the door a person uses: no --dir, the configuration names the store; start-fresh --undo is the way back", async () => {
    const ex = await hostedDownload();
    const { base, store } = localInstall();
    const config = join(base, "claude-code.json");
    const r = cli(["import", ex.file, "--config", config]);
    expect(r.status).toBe(0);
    expect(r.out).toContain(`Store: ${store}`);
    expect(r.out).toContain("run: counterparts start-fresh --undo");
    expect(cli(["ask", "blue kayak boathouse", "--dir", store]).out).toContain(ex.kayak);

    // The way back it names, run: the old memory is in use again, the import set aside.
    // At a terminal it asks for the parked name; a pipe says the two sentences.
    const undo = cli(["start-fresh", "--undo", "--config", config, "--yes", "--nothing-is-open"]);
    expect(undo.status).toBe(0);
    expect(cli(["ask", "red bicycle garage", "--dir", store]).out).toContain("red bicycle");
    expect(readdirSync(base).some((n) => n.startsWith("store.blank-"))).toBe(true);

    // A configuration whose dataDir isn't absolute is refused, never resolved against this shell.
    writeFileSync(config, JSON.stringify({ dataDir: "~/.counterparts/store" }), "utf8");
    const rel = cli(["import", ex.file, "--config", config]);
    expect(rel.status).toBe(2);
    expect(rel.err).toContain("not an absolute path");
    expect(existsSync(join(root, "~"))).toBe(false);
  }, 60_000);

  test("a file that won't open as a memory after the swap: the copy goes and the old memory comes back", async () => {
    const ex = await hostedDownload();
    const { base, store } = localInstall();
    // An older file, whose upgrade needs a copy first, into a snapshots folder that can't be made.
    const older = join(root, "older.sqlite");
    copyFileSync(ex.file, older);
    stamp(older, String(SCHEMA_VERSION - 1));
    writeFileSync(join(root, "not-a-folder"), "x");
    writeFileSync(join(base, "claude-code.json"), JSON.stringify({ dataDir: store, snapshots: { dir: join(root, "not-a-folder") } }), "utf8");
    const before = readdirSync(base).sort();
    const r = cli(["import", older, "--dir", store]);
    expect(r.status).toBe(3);
    expect(r.err).toContain("stopped: the file would not open as a memory");
    expect(r.err).toContain("The memory that was here is back where it was.");
    expect(readdirSync(base).sort()).toEqual(before);
    expect(cli(["ask", "red bicycle garage", "--dir", store]).out).toContain("red bicycle");
  }, 60_000);

  test("no store yet: the file lands where named, nothing is set aside, and the next step is install", async () => {
    const ex = await hostedDownload();
    const store = join(root, "fresh", "store");
    const r = cli(["import", ex.file, "--dir", store]);
    expect(r.status).toBe(0);
    expect(r.out).not.toContain("set aside, whole");
    expect(r.out).toContain("Run: counterparts install --dir");
    expect(readdirSync(join(root, "fresh"))).toEqual(["store"]);
    expect(cli(["ask", "blue kayak", "--dir", store]).out).toContain(ex.kayak);
  }, 60_000);

  test("refused while a session holds the store, and nothing moves", async () => {
    const ex = await hostedDownload();
    const { base, store } = localInstall();
    mkdirSync(join(store, "sessions"), { recursive: true });
    const now = Date.now();
    writeFileSync(
      join(store, "sessions", "sess-live.json"),
      JSON.stringify({ sessionId: "sess-live", scope: "/work/here", startedAt: now, lastBoundaryAt: now, endedAt: null }),
    );
    const before = readdirSync(base).sort();
    const r = cli(["import", ex.file, "--dir", store]);
    expect(r.status).toBe(2);
    expect(r.err).toContain("refused: this store is open in:");
    expect(r.err).toContain("session sess-live");
    expect(r.err).toContain("Nothing has changed.");
    expect(readdirSync(base).sort()).toEqual(before);
    expect(cli(["ask", "red bicycle garage", "--dir", store]).out).toContain("red bicycle");
  }, 60_000);

  test("a file from a newer Counterparts is refused in a sentence with the update; ask and doctor on such a store say the same, not JSON", async () => {
    const ex = await hostedDownload();
    const { base, store } = localInstall();
    const ahead = join(root, "ahead.sqlite");
    copyFileSync(ex.file, ahead);
    stamp(ahead, String(SCHEMA_VERSION + 1));
    const before = readdirSync(base).sort();

    const r = cli(["import", ahead, "--dir", store]);
    expect(r.status).toBe(2);
    expect(r.err).toContain("this memory was written by a newer version of Counterparts");
    expect(r.err).toContain("counterparts@latest");
    expect(r.err).not.toContain("{");
    expect(readdirSync(base).sort()).toEqual(before);

    // The same store-ahead fault met by the everyday doors.
    const aheadStore = join(root, "ahead-store");
    mkdirSync(aheadStore);
    copyFileSync(ahead, join(aheadStore, "counterparts.sqlite"));
    for (const args of [["ask", "kayak"], ["doctor"], ["status"]]) {
      const said = cli([...args, "--dir", aheadStore]);
      const text = `${said.out}\n${said.err}`;
      expect(text, args[0]).toContain("newer version of Counterparts");
      expect(text, args[0]).not.toContain('{"path"');
    }
  }, 60_000);

  test("a file from an older Counterparts is upgraded as any open upgrades it", async () => {
    const ex = await hostedDownload();
    const older = join(root, "older.sqlite");
    copyFileSync(ex.file, older);
    stamp(older, String(SCHEMA_VERSION - 1));
    const store = join(root, "o", "store");
    const r = cli(["import", older, "--dir", store]);
    expect(r.status).toBe(0);
    expect(r.out).toContain(`upgraded from memory format v${String(SCHEMA_VERSION - 1)}`);
    const db = new Database(join(store, "counterparts.sqlite"), { readonly: true });
    try {
      expect(db.query<{ value: string }, []>("SELECT value FROM meta WHERE key = 'schemaVersion'").get()?.value).toBe(String(SCHEMA_VERSION));
    } finally {
      db.close();
    }
    expect(cli(["ask", "blue kayak", "--dir", store]).out).toContain(ex.kayak);
  }, 60_000);

  test("a --passphrase export, a non-store and the store's own database are each refused for what they are", async () => {
    const { store } = localInstall();
    const cpx = join(root, "counterparts-export.cpx");
    writeFileSync(cpx, "CPX1 not sqlite");
    expect(cli(["import", cpx, "--dir", store]).err).toContain("counterparts export --passphrase");
    const text = join(root, "notes.sqlite");
    writeFileSync(text, "hello");
    expect(cli(["import", text, "--dir", store]).err).toContain("not a Counterparts memory");
    expect(cli(["import", join(store, "counterparts.sqlite"), "--dir", store]).err).toContain("inside the store it would replace");
    // A store's database copied without its non-empty write-ahead file.
    const loose = join(root, "loose.sqlite");
    copyFileSync(join(store, "counterparts.sqlite"), loose);
    writeFileSync(`${loose}-wal`, "uncheckpointed");
    expect(cli(["import", loose, "--dir", store]).err).toContain("write-ahead file beside it");
  }, 60_000);
});
