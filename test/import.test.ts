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
 * file upgraded; a `--passphrase` export read back (its own describe, PX1).
 *
 * Hermetic (CLAUDE.md): one temp dir per test, removed after it.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { SCRYPT_MAXMEM, exportStore, openEnvelope, readEnvelope, scryptMemory } from "../src/adapters/cli/export.js";
import { run } from "../src/adapters/cli/index.js";
import type { Io } from "../src/adapters/cli/index.js";
import type { RunOptions } from "../src/adapters/cli/commands-shared.js";
import { storeId } from "../src/adapters/store-id.js";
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

/**
 * A `ps` of our own, first on the child's PATH: it lists nothing (or, with
 * `fails`, exits 1). The child never sees the machine's real processes, so it
 * never asks a real dashboard anything on a real port (second review L4).
 */
function stubPs(fails = false): string {
  const bin = join(root, fails ? "stub-bin-failing" : "stub-bin");
  if (!existsSync(bin)) {
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, "ps"), fails ? "#!/bin/sh\nexit 1\n" : "#!/bin/sh\nexit 0\n");
    chmodSync(join(bin, "ps"), 0o755);
  }
  return bin;
}

/** The child's own temp dir, so what a run leaves in it can be looked at. */
function childTmp(): string {
  const dir = join(root, "tmp");
  mkdirSync(dir, { recursive: true });
  return dir;
}

function spawnCli(args: string[], home: string, psFails = false): { status: number | null; stdout: string; stderr: string } {
  const r = Bun.spawnSync([process.execPath, "run", CLI, ...args], {
    cwd: root,
    env: {
      PATH: `${stubPs(psFails)}:${process.env["PATH"] ?? "/usr/bin:/bin"}`,
      HOME: home,
      TMPDIR: childTmp(),
      COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1",
      COUNTERPARTS_UPDATE_CHECK: "off",
    },
  });
  return { status: r.exitCode, stdout: r.stdout.toString(), stderr: r.stderr.toString() };
}

/** `counterparts import`, as a script runs it: `--yes`, and nothing else is open. */
function imp(args: string[]): { status: number | null; out: string; err: string } {
  return cli(["import", ...args, "--yes", "--nothing-is-open"]);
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

    const r = imp([ex.file, "--dir", store]);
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
    const r = imp([ex.file, "--config", config]);
    expect(r.status).toBe(0);
    expect(r.out).toContain(`Store: ${store}`);
    expect(r.out).toContain("run: counterparts start-fresh --undo");
    expect(cli(["ask", "blue kayak boathouse", "--dir", store]).out).toContain(ex.kayak);

    // The way back it names, run: the old memory is in use again, the import set aside.
    // At a terminal it asks for the parked name; a pipe says the two sentences.
    const undo = cli(["start-fresh", "--undo", "--config", config, "--yes", "--nothing-is-open"]);
    expect(undo.status).toBe(0);
    expect(cli(["ask", "red bicycle garage", "--dir", store]).out).toContain("red bicycle");
    expect(readdirSync(base).some((n) => n.startsWith("store.imported-"))).toBe(true);
    expect(undo.out).toContain("The imported memory is set aside as");
    expect(readFileSync(join(base, "snapshots", "marker.txt"), "utf8")).toContain("old memory's backups");

    // A configuration whose dataDir isn't absolute is refused, never resolved against this shell.
    writeFileSync(config, JSON.stringify({ dataDir: "~/.counterparts/store" }), "utf8");
    const rel = imp([ex.file, "--config", config]);
    expect(rel.status).toBe(2);
    expect(rel.err).toContain("not an absolute path");
    expect(existsSync(join(root, "~"))).toBe(false);
  }, 60_000);

  test("snapshots.dir set elsewhere: an older file's upgrade copy is kept apart from the old memory's backups, and stays out of rollback after --undo", async () => {
    const ex = await hostedDownload();
    const { base, store } = localInstall();
    const config = join(base, "claude-code.json");
    const older = join(root, "older.sqlite");
    copyFileSync(ex.file, older);
    stamp(older, String(SCHEMA_VERSION - 1));
    const elsewhere = join(root, "backups");
    mkdirSync(elsewhere);
    writeFileSync(join(elsewhere, "old.txt"), "the old memory's\n");
    writeFileSync(config, JSON.stringify({ dataDir: store, snapshots: { dir: elsewhere } }), "utf8");
    const r = imp([older, "--config", config]);
    expect(r.status).toBe(0);
    expect(readdirSync(elsewhere)).toEqual(["old.txt"]);
    const beside = readdirSync(root).find((n) => n.startsWith("backups.imported-"))!;
    expect(readdirSync(join(root, beside)).some((n) => n.includes("pre-migration"))).toBe(true);
    expect(r.out).toContain(`The copy taken before the upgrade is at ${join(root, beside)}`);

    const undo = cli(["start-fresh", "--undo", "--config", config, "--yes", "--nothing-is-open"]);
    expect(undo.status).toBe(0);
    expect(cli(["ask", "red bicycle garage", "--dir", store]).out).toContain("red bicycle");
    const rb = cli(["rollback", "--config", config, "--dry-run"]);
    expect(`${rb.out}\n${rb.err}`).not.toContain("pre-migration");
  }, 60_000);

  test("no store yet: the file lands where named, nothing is set aside, and the next step is install", async () => {
    const ex = await hostedDownload();
    const store = join(root, "fresh", "store");
    const r = imp([ex.file, "--dir", store]);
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
    const r = imp([ex.file, "--dir", store]);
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

    const r = imp([ahead, "--dir", store]);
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
    const r = imp([older, "--dir", store]);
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

  test("a .cpx name that isn't an export, a non-store and the store's own database are each refused for what they are", async () => {
    const { store } = localInstall();
    // Known by its bytes, not its name: a `.cpx` of junk is just junk.
    const cpx = join(root, "counterparts-export.cpx");
    writeFileSync(cpx, "CPX1 not sqlite");
    expect(imp([cpx, "--dir", store]).err).toContain("not a Counterparts memory");
    const text = join(root, "notes.sqlite");
    writeFileSync(text, "hello");
    expect(imp([text, "--dir", store]).err).toContain("not a Counterparts memory");
    expect(imp([join(store, "counterparts.sqlite"), "--dir", store]).err).toContain("inside the store it would replace");
    // A store's database copied without its non-empty write-ahead file.
    const loose = join(root, "loose.sqlite");
    copyFileSync(join(store, "counterparts.sqlite"), loose);
    writeFileSync(`${loose}-wal`, "uncheckpointed");
    expect(imp([loose, "--dir", store]).err).toContain("write-ahead file beside it");
  }, 60_000);
});

/** A console in this process, with the seams a child can't take. */
function inProcess(answers: string[] | null = null): { io: Io; out: string[]; err: string[]; asked: string[] } {
  const out: string[] = [];
  const err: string[] = [];
  const asked: string[] = [];
  const io: Io = {
    out: (l) => out.push(l),
    err: (l) => err.push(l),
    ...(answers === null
      ? {}
      : {
          tty: { stdin: true, stdout: true },
          prompt: async (q: string): Promise<string> => {
            asked.push(q);
            return answers.shift() ?? "";
          },
        }),
  };
  return { io, out, err, asked };
}

function runImport(args: string[], c: { io: Io }, more: Partial<RunOptions> = {}): Promise<number> {
  return run(["import", ...args], {
    io: c.io,
    env: { COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1", COUNTERPARTS_UPDATE_CHECK: "off" },
    home: join(root, "home"),
    processes: () => ({ looked: true, processes: [] }),
    dashboard: { storeAt: async () => null } as unknown as RunOptions["dashboard"],
    ...more,
  });
}

/** Every file under `dir`, relative, sorted. */
function tree(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string, rel: string): void => {
    for (const n of readdirSync(d).sort()) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p, `${rel}${n}/`);
      else out.push(`${rel}${n}`);
    }
  };
  walk(dir, "");
  return out;
}

describe("counterparts import, after review", () => {
  test("a terminal asks for a typed yes; a script without --yes is refused; nothing moves on either no", async () => {
    const ex = await hostedDownload();
    const { base, store } = localInstall();
    const before = readdirSync(base).sort();

    const piped = cli(["import", ex.file, "--dir", store, "--nothing-is-open"]);
    expect(piped.status).toBe(2);
    expect(piped.err).toContain("Pass --yes");

    const no = inProcess(["no"]);
    expect(await runImport([ex.file, "--dir", store], no)).toBe(2);
    expect(no.asked[0]).toBe(`This sets your current memory aside (start-fresh --undo brings it back) and uses ${ex.file}. Type yes: `);
    expect(readdirSync(base).sort()).toEqual(before);

    const yes = inProcess(["yes"]);
    expect(await runImport([ex.file, "--dir", store], yes)).toBe(0);
    expect(readdirSync(base).some((n) => n.startsWith("store.parked-"))).toBe(true);
  }, 60_000);

  test("a damaged download — pages flipped, or cut short — is named damaged, and nothing moves", async () => {
    const ex = await hostedDownload();
    const { base, store } = localInstall();
    const before = readdirSync(base).sort();
    const bytes = readFileSync(ex.file);

    const flipped = join(root, "flipped.sqlite");
    const f = Buffer.from(bytes);
    for (let i = 4096 * 2; i < Math.min(f.length, 4096 * 6); i += 1) f[i] = f[i]! ^ 0xa5;
    writeFileSync(flipped, f);
    const r1 = imp([flipped, "--dir", store]);
    expect(r1.status).toBe(2);
    expect(r1.err).toContain("is damaged");
    expect(r1.err).toContain("download it again");

    const cut = join(root, "cut.sqlite");
    writeFileSync(cut, bytes.subarray(0, Math.floor(bytes.length / 2)));
    const r2 = imp([cut, "--dir", store]);
    expect(r2.status).toBe(2);
    expect(r2.err).toContain("is damaged");
    expect(r2.err).not.toContain("not a Counterparts memory");

    expect(readdirSync(base).sort()).toEqual(before);
    // Read immutable: nothing written beside either file.
    expect(readdirSync(root).filter((n) => /^(flipped|cut)\.sqlite-/.test(n))).toEqual([]);
  }, 60_000);

  test("a trigger or view the schema doesn't make is refused", async () => {
    const ex = await hostedDownload();
    const { store } = localInstall();
    const odd = join(root, "odd.sqlite");
    copyFileSync(ex.file, odd);
    const db = new Database(odd);
    db.run("CREATE TRIGGER sneaky AFTER INSERT ON meta BEGIN DELETE FROM meta; END");
    db.close();
    const r = imp([odd, "--dir", store]);
    expect(r.status).toBe(2);
    expect(r.err).toContain('trigger "sneaky"');
  }, 60_000);

  test("an older file in the usual layout: its upgrade copy stays with it — start-fresh --undo takes it aside, and rollback on the old memory doesn't see it", async () => {
    const ex = await hostedDownload();
    const { base, store } = localInstall();
    const config = join(base, "claude-code.json");
    const older = join(root, "older.sqlite");
    copyFileSync(ex.file, older);
    stamp(older, String(SCHEMA_VERSION - 1));

    const r = imp([older, "--config", config]);
    expect(r.status).toBe(0);
    // The old memory's backups went aside with it; the new snapshots folder holds only the import's copy.
    const parkedSnaps = readdirSync(base).find((n) => n.startsWith("snapshots.parked-"))!;
    expect(readdirSync(join(base, parkedSnaps))).toContain("marker.txt");
    expect(readdirSync(join(base, "snapshots")).some((n) => n.includes("pre-migration"))).toBe(true);
    expect(readdirSync(join(base, "snapshots"))).not.toContain("marker.txt");
    expect(readdirSync(base).some((n) => n.includes(".new-"))).toBe(false);

    // Positive control: on the import, rollback offers the import's own copy.
    const rbBefore = cli(["rollback", "--config", config, "--dry-run"]);
    expect(rbBefore.out).toContain("pre-migration");

    const undo = cli(["start-fresh", "--undo", "--config", config, "--yes", "--nothing-is-open"]);
    expect(undo.status).toBe(0);
    expect(readdirSync(join(base, "snapshots"))).toEqual(["marker.txt"]);
    const importedSnaps = readdirSync(base).find((n) => n.startsWith("snapshots.imported-"))!;
    expect(readdirSync(join(base, importedSnaps)).some((n) => n.includes("pre-migration"))).toBe(true);
    expect(cli(["ask", "red bicycle garage", "--dir", store]).out).toContain("red bicycle");
    const rb = cli(["rollback", "--config", config, "--dry-run"]);
    expect(`${rb.out}\n${rb.err}`).not.toContain("pre-migration");
  }, 60_000);

  test("an older file, the usual layout, a failure after each rename: everything back, the snapshots folder as it was", async () => {
    const ex = await hostedDownload();
    const { base, store } = localInstall();
    const older = join(root, "older.sqlite");
    copyFileSync(ex.file, older);
    stamp(older, String(SCHEMA_VERSION - 1));
    const before = tree(base);
    for (const step of ["parked", "placed"] as const) {
      const c = inProcess();
      const code = await runImport([older, "--dir", store, "--yes"], c, {
        importFault: (at) => {
          if (at === step) throw new Error(`fault at ${at}`);
        },
      });
      expect(code, step).toBe(3);
      expect(c.err.join("\n"), step).toContain("Everything is back where it was.");
      expect(tree(base), step).toEqual(before);
    }
    expect(cli(["ask", "red bicycle garage", "--dir", store]).out).toContain("red bicycle");
  }, 60_000);

  test("killed after the parks: a rerun refuses and names where the memory is; start-fresh --undo puts it back", async () => {
    const ex = await hostedDownload();
    const { base, store } = localInstall();
    const config = join(base, "claude-code.json");
    // The ground a kill leaves between the parks and the rename.
    const original = join(base, "store.parked-2026-12-02");
    renameSync(store, original);
    renameSync(join(base, "snapshots"), join(base, "snapshots.parked-2026-12-02"));
    const staged = join(base, "store.new-99999");
    mkdirSync(staged);
    copyFileSync(ex.file, join(staged, "counterparts.sqlite"));
    writeFileSync(`${store}.imported-in-progress.json`, JSON.stringify({ original, originalSnapshots: join(base, "snapshots.parked-2026-12-02"), staged, at: Date.now() }));

    const again = imp([ex.file, "--config", config]);
    expect(again.status).toBe(2);
    expect(again.err).toContain("stopped part way");
    expect(again.err).toContain(`The memory that was here is at ${original}`);
    expect(again.err).toContain(`${staged} (and any .snapshots beside it) is that run's copy`);
    expect(existsSync(store)).toBe(false);

    const undo = cli(["start-fresh", "--undo", "--config", config, "--yes", "--nothing-is-open"]);
    expect(undo.status).toBe(0);
    expect(cli(["ask", "red bicycle garage", "--dir", store]).out).toContain("red bicycle");
    expect(readdirSync(join(base, "snapshots"))).toEqual(["marker.txt"]);
    expect(existsSync(`${store}.imported-in-progress.json`)).toBe(false);
  }, 60_000);

  test("killed after the marker, before the first rename: nothing moved, so a rerun clears the note and goes on; --undo doesn't call the original an import", async () => {
    const ex = await hostedDownload();
    const { base, store } = localInstall();
    const config = join(base, "claude-code.json");
    const staged = join(base, "store.new-99999");
    mkdirSync(staged);
    copyFileSync(ex.file, join(staged, "counterparts.sqlite"));
    const notYet = join(base, "store.parked-2026-12-02");
    writeFileSync(`${store}.imported-in-progress.json`, JSON.stringify({ original: notYet, originalSnapshots: null, staged, at: Date.now(), date: "2026-12-02" }));

    // --undo first: nothing parked, so nothing to put back, and never an "imported" name on the original.
    const undo = cli(["start-fresh", "--undo", "--config", config, "--yes", "--nothing-is-open"]);
    expect(`${undo.out}${undo.err}`).not.toContain("imported memory");
    expect(readdirSync(base).some((n) => n.startsWith("store.imported-") && !n.endsWith(".json"))).toBe(false);
    expect(cli(["ask", "red bicycle garage", "--dir", store]).out).toContain("red bicycle");

    const again = imp([ex.file, "--config", config]);
    expect(again.status).toBe(0);
    expect(again.out).toContain("stopped before it moved anything");
    expect(again.out).toContain(`${staged} (and any .snapshots beside it)`);
    expect(existsSync(`${store}.imported-in-progress.json`)).toBe(false);
    expect(cli(["ask", "blue kayak boathouse", "--dir", store]).out).toContain(ex.kayak);
  }, 60_000);

  test("killed after the rename: a rerun refuses; start-fresh --undo sets the import aside as imported and clears the marker", async () => {
    const ex = await hostedDownload();
    const { base, store } = localInstall();
    const config = join(base, "claude-code.json");
    expect(imp([ex.file, "--config", config]).status).toBe(0);
    const original = join(base, readdirSync(base).find((n) => n.startsWith("store.parked-"))!);
    // A kill before the marker went: the marker still there.
    writeFileSync(`${store}.imported-in-progress.json`, JSON.stringify({ original, originalSnapshots: null, staged: join(base, "store.new-1"), at: Date.now() }));
    const again = imp([ex.file, "--config", config]);
    expect(again.status).toBe(2);
    expect(again.err).toContain(`The memory that was here is at ${original}`);

    const undo = cli(["start-fresh", "--undo", "--config", config, "--yes", "--nothing-is-open"]);
    expect(undo.status).toBe(0);
    expect(readdirSync(base).some((n) => n.startsWith("store.imported-"))).toBe(true);
    expect(existsSync(`${store}.imported-in-progress.json`)).toBe(false);
    expect(cli(["ask", "red bicycle garage", "--dir", store]).out).toContain("red bicycle");
  }, 60_000);

  test("a dashboard that may be on the store refuses unless --nothing-is-open; one that serves this store refuses outright", async () => {
    const ex = await hostedDownload();
    const { base, store } = localInstall();
    const before = readdirSync(base).sort();
    const processes = () => ({ looked: true, processes: [{ pid: 4321, what: "a dashboard", command: "counterparts dashboard --port 4800" }] });

    const maybe = inProcess();
    expect(await runImport([ex.file, "--dir", store, "--yes"], maybe, { processes })).toBe(2);
    expect(maybe.err.join("\n")).toContain("--nothing-is-open");

    const ours = storeId(store, { mint: true })!;
    const asked: number[] = [];
    const serving = inProcess();
    const dashboard = { storeAt: async (port: number) => (asked.push(port), ours) } as unknown as RunOptions["dashboard"];
    expect(await runImport([ex.file, "--dir", store, "--yes", "--nothing-is-open"], serving, { processes, dashboard })).toBe(2);
    expect(asked).toContain(4800);
    expect(serving.err.join("\n")).toContain("it serves this store on port 4800");
    expect(readdirSync(base).sort()).toEqual(before);

    const elsewhere = inProcess();
    const other = { storeAt: async () => "st_0000000000000000" } as unknown as RunOptions["dashboard"];
    expect(await runImport([ex.file, "--dir", store, "--yes"], elsewhere, { processes, dashboard: other })).toBe(0);
  }, 60_000);

  test("the file changed while the question waited: the staged copy is checked again, and nothing moves", async () => {
    const ex = await hostedDownload();
    const { base, store } = localInstall();
    const before = readdirSync(base).sort();
    const out: string[] = [];
    const err: string[] = [];
    const io: Io = {
      out: (l) => out.push(l),
      err: (l) => err.push(l),
      tty: { stdin: true, stdout: true },
      prompt: async () => {
        // Swapped for a damaged one while the person reads the question.
        const bytes = readFileSync(ex.file);
        writeFileSync(ex.file, bytes.subarray(0, Math.floor(bytes.length / 2)));
        return "yes";
      },
    };
    expect(await runImport([ex.file, "--dir", store], { io })).toBe(2);
    expect(err.join("\n")).toContain("is damaged");
    expect(readdirSync(base).sort()).toEqual(before);
    expect(cli(["ask", "red bicycle garage", "--dir", store]).out).toContain("red bicycle");
  }, 60_000);

  test("a hostile trigger wearing a schema trigger's name doesn't survive: the open makes the schema's own", async () => {
    const ex = await hostedDownload();
    const store = join(root, "t", "store");
    const odd = join(root, "odd.sqlite");
    copyFileSync(ex.file, odd);
    const db = new Database(odd);
    db.run("DROP TRIGGER memories_next_change_era");
    db.run("CREATE TRIGGER memories_next_change_era AFTER INSERT ON memories BEGIN DELETE FROM meta WHERE key = 'hostile-marker'; END");
    db.close();
    expect(imp([odd, "--dir", store]).status).toBe(0);
    const after = new Database(join(store, "counterparts.sqlite"), { readonly: true });
    try {
      const sql = after.query<{ sql: string }, []>("SELECT sql FROM sqlite_master WHERE type = 'trigger' AND name = 'memories_next_change_era'").get()?.sql ?? "";
      expect(sql.length).toBeGreaterThan(0);
      expect(sql).not.toContain("hostile-marker");
    } finally {
      after.close();
    }
  }, 60_000);

  test("a dashboard with no --port that answers for another store on the default port is still a maybe", async () => {
    const ex = await hostedDownload();
    const { base, store } = localInstall();
    const before = readdirSync(base).sort();
    const processes = () => ({ looked: true, processes: [{ pid: 4322, what: "a dashboard", command: "counterparts dashboard --no-open" }] });
    const other = { storeAt: async () => "st_0000000000000000" } as unknown as RunOptions["dashboard"];
    const c = inProcess();
    expect(await runImport([ex.file, "--dir", store, "--yes"], c, { processes, dashboard: other })).toBe(2);
    expect(c.err.join("\n")).toContain("--nothing-is-open");
    expect(readdirSync(base).sort()).toEqual(before);
  }, 60_000);

  test("a process list that couldn't be read is a maybe: refused unless --nothing-is-open", async () => {
    const ex = await hostedDownload();
    const { base, store } = localInstall();
    const before = readdirSync(base).sort();
    const r = spawnCli(["import", ex.file, "--dir", store, "--yes"], join(root, "home"), true);
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("couldn't be read");
    expect(readdirSync(base).sort()).toEqual(before);
    const c = inProcess();
    expect(await runImport([ex.file, "--dir", store, "--yes", "--nothing-is-open"], c, { processes: () => ({ looked: false, processes: [] }) })).toBe(0);
  }, 60_000);

  test("an older file into a folder not named store with no snapshots.dir is refused up front", async () => {
    const ex = await hostedDownload();
    const older = join(root, "older.sqlite");
    copyFileSync(ex.file, older);
    stamp(older, String(SCHEMA_VERSION - 1));
    const mem = join(root, "elsewhere", "mem");
    const r = imp([older, "--dir", mem]);
    expect(r.status).toBe(2);
    expect(r.err).toContain("snapshots.dir");
    expect(existsSync(join(root, "elsewhere"))).toBe(false);
  }, 60_000);

  test("--dir beside a configuration naming another store says which one the hooks open", async () => {
    const ex = await hostedDownload();
    const { base, store } = localInstall();
    const other = join(root, "other", "store");
    const r = imp([ex.file, "--dir", other, "--config", join(base, "claude-code.json")]);
    expect(r.status).toBe(0);
    expect(r.out).toContain(`has the hooks open ${store}, not this store`);
  }, 60_000);

  test("a store set aside with no word index isn't recorded as the memory to go back to", async () => {
    const ex = await hostedDownload();
    const { base, store } = localInstall();
    rmSync(join(store, "cache"), { recursive: true, force: true });
    const r = imp([ex.file, "--config", join(base, "claude-code.json")]);
    expect(r.status).toBe(0);
    expect(r.out).toContain("doesn't record it by name");
    expect(r.out).not.toContain("run: counterparts start-fresh --undo");
    const db = new Database(join(store, "counterparts.sqlite"), { readonly: true });
    try {
      expect(db.query("SELECT value FROM meta WHERE key = 'store.previous.parked'").get()).toBeNull();
    } finally {
      db.close();
    }
  }, 60_000);
});

/**
 * PX1 (2026-12-03): a `counterparts export --passphrase` copy read back by
 * `counterparts import`. Every export here is made by the console, as a person
 * makes one; the child's TMPDIR is the test's own, so a scratch file left
 * behind would be seen.
 */
describe("counterparts import, an encrypted export", () => {
  const PASS = "correct horse battery staple";

  /** A local store with a memory in it, exported with a passphrase by the console. */
  function encryptedExport(): { out: string; blob: string } {
    const { store } = localInstall();
    const out = join(root, "export-out");
    const r = cli(["export", "--dir", store, "--out", out, "--passphrase", PASS]);
    expect(r.status).toBe(0);
    return { out, blob: join(out, "counterparts-export.cpx") };
  }

  function passFile(value: string): string {
    const f = join(root, "pass.txt");
    writeFileSync(f, value, { mode: 0o600 });
    return f;
  }

  /** What a run left in the child's temp dir under import's prefix. */
  function scratchLeft(): string[] {
    return readdirSync(childTmp()).filter((n) => n.startsWith("counterparts-import-"));
  }

  /** Every file under `dir`, with a hash of its bytes. */
  function snapshot(dir: string): Record<string, string> {
    const out: Record<string, string> = {};
    for (const rel of tree(dir)) out[rel] = new Bun.CryptoHasher("sha256").update(readFileSync(join(dir, rel))).digest("hex");
    return out;
  }

  test("the right passphrase from a file: the memory lands in a fresh store, nothing decrypted is left behind", async () => {
    const { out, blob } = encryptedExport();
    const before = readFileSync(blob);
    const fresh = join(root, "fresh", "store");

    const r = imp([out, "--dir", fresh, "--passphrase-file", passFile(`${PASS}\n`)]);
    expect(r.status).toBe(0);
    expect(r.out).toMatch(/Done: \d+ memor(y|ies) in place, word index built/);
    expect(r.out).toContain(`The encrypted file you imported is still at ${blob}`);
    expect(r.out + r.err).not.toContain(PASS);
    expect(cli(["recall", "red bicycle garage", "--dir", fresh]).out).toContain("red bicycle");
    expect(modeOf(join(fresh, "counterparts.sqlite"))).toBe(0o600);
    expect(scratchLeft()).toEqual([]);
    expect(readdirSync(join(root, "fresh")).some((n) => n.includes(".new-"))).toBe(false);
    expect(readFileSync(blob).equals(before)).toBe(true);
  }, 60_000);

  test("known by its first bytes: the .cpx renamed to anything imports the same", async () => {
    const { blob } = encryptedExport();
    const renamed = join(root, "Downloads", "memory-backup.sqlite");
    mkdirSync(join(root, "Downloads"), { recursive: true });
    copyFileSync(blob, renamed);
    const fresh = join(root, "fresh", "store");
    const r = imp([renamed, "--dir", fresh, "--passphrase-file", passFile(PASS)]);
    expect(r.status).toBe(0);
    expect(cli(["recall", "red bicycle garage", "--dir", fresh]).out).toContain("red bicycle");
  }, 60_000);

  test("a wrong passphrase: one sentence, exit 1, every file of the store as it was, nothing in temp", async () => {
    const { out } = encryptedExport();
    // The store imported INTO is another install with its own memory.
    const target = join(root, "other");
    mkdirSync(target, { recursive: true });
    const store = join(target, "store");
    expect(cli(["init", "--dir", store]).status).toBe(0);
    expect(cli(["note", "The green canoe is at the dock.", "--dir", store]).status).toBe(0);
    const before = snapshot(target);

    const wrong = "Tr0ub4dor&3 not it";
    const r = imp([out, "--dir", store, "--passphrase-file", passFile(wrong)]);
    expect(r.status).toBe(1);
    const lines = r.err.split("\n").filter((l) => l.trim().length > 0);
    expect(lines).toEqual([`refused: that passphrase doesn't open ${join(out, "counterparts-export.cpx")}, so nothing has changed.`]);
    expect(r.out + r.err).not.toContain(wrong);
    expect(snapshot(target)).toEqual(before);
    expect(scratchLeft()).toEqual([]);
    expect(cli(["recall", "green canoe dock", "--dir", store]).out).toContain("green canoe");
  }, 60_000);

  test("no passphrase source and no terminal: a plain refusal, not a hang, and the no-echo reader is never called", async () => {
    const { out } = encryptedExport();
    const fresh = join(root, "fresh", "store");
    const piped = imp([out, "--dir", fresh]);
    expect(piped.status).toBe(2);
    expect(piped.err).toContain("Pass --passphrase-file <path>");
    expect(existsSync(fresh)).toBe(false);

    // In process: a console that has a no-echo reader but no terminal.
    let called = 0;
    const c = inProcess();
    c.io.promptHidden = async () => {
      called += 1;
      return PASS;
    };
    expect(await runImport([out, "--dir", fresh, "--yes", "--nothing-is-open"], c)).toBe(2);
    expect(called).toBe(0);
    expect(existsSync(fresh)).toBe(false);
  }, 60_000);

  test("at a terminal it asks without echo, then for the typed yes; the passphrase is never an argument", async () => {
    const { out } = encryptedExport();
    const fresh = join(root, "fresh", "store");
    const c = inProcess(["yes"]);
    const hidden: string[] = [];
    c.io.promptHidden = async (q: string) => {
      hidden.push(q);
      return PASS;
    };
    expect(await runImport([out, "--dir", fresh, "--nothing-is-open"], c)).toBe(0);
    expect(hidden.length).toBe(1);
    expect(hidden[0]).toContain("Passphrase for");
    expect(c.asked[0]).toContain("Type yes");
    expect(c.out.join("\n") + c.err.join("\n")).not.toContain(PASS);
    expect(cli(["recall", "red bicycle garage", "--dir", fresh]).out).toContain("red bicycle");

    const arg = imp([out, "--dir", join(root, "fresh2", "store"), "--passphrase", "sekrit-value"]);
    expect(arg.status).not.toBe(0);
    expect(arg.err).toContain("unknown flag --passphrase");
    expect(arg.out + arg.err).not.toContain("sekrit-value");
  }, 60_000);

  test("an encrypted --markdown export is named for what it is, after the passphrase, and nothing moves", async () => {
    const { store } = localInstall();
    const out = join(root, "md-out");
    expect(cli(["export", "--dir", store, "--out", out, "--passphrase", PASS, "--markdown"]).status).toBe(0);
    const fresh = join(root, "fresh", "store");
    const r = imp([out, "--dir", fresh, "--passphrase-file", passFile(PASS)]);
    expect(r.status).toBe(2);
    expect(r.err).toContain("encrypted --markdown export");
    expect(existsSync(fresh)).toBe(false);
    expect(scratchLeft()).toEqual([]);
  }, 60_000);

  // ── after review (#931) ───────────────────────────────────────────────────

  test("key settings too costly for scrypt here are said as such, before any passphrase, and never as a wrong one", async () => {
    const { blob } = encryptedExport();
    const envelope = JSON.parse(readFileSync(blob, "utf8")) as Record<string, unknown>;
    // Well formed, and far past 32 MiB: 128 · 8 · (2^20 + 3) ≈ 1 GiB.
    (envelope["kdf"] as Record<string, unknown>)["N"] = 2 ** 20;
    expect(scryptMemory(2 ** 20, 8, 1)).toBeGreaterThan(SCRYPT_MAXMEM);
    const costly = join(root, "costly.cpx");
    writeFileSync(costly, JSON.stringify(envelope));
    const fresh = join(root, "fresh", "store");
    const r = imp([costly, "--dir", fresh, "--passphrase-file", passFile(PASS)]);
    expect(r.status).toBe(2);
    expect(r.err).toContain("this export can't be opened here (its key settings are too costly)");
    expect(r.err).not.toContain("passphrase doesn't open");
    expect(existsSync(fresh)).toBe(false);

    // And the derive's own try, reached past the envelope check: scrypt's
    // refusal is "costly", not "passphrase".
    const read = readEnvelope(readFileSync(blob));
    if (!read.ok) throw new Error("the real export should read");
    const opened = openEnvelope({ ...read.envelope, kdf: { ...read.envelope.kdf, N: 2 ** 20 } }, PASS);
    expect(opened.ok ? "ok" : opened.why).toBe("costly");
    // This module's own settings sit well inside the bound.
    expect(scryptMemory(read.envelope.kdf.N, read.envelope.kdf.r, read.envelope.kdf.p)).toBeLessThan(SCRYPT_MAXMEM);
  }, 60_000);

  test("settings that fit in memory but cost TIME (p multiplies work) are costly too, refused before the question", async () => {
    const { blob } = encryptedExport();
    const base = JSON.parse(readFileSync(blob, "utf8")) as Record<string, unknown>;
    const withKdf = (kdf: Record<string, number>): Buffer =>
      Buffer.from(JSON.stringify({ ...base, kdf: { ...(base["kdf"] as Record<string, unknown>), ...kdf } }));
    // The review's case: 128 · 2 · (2^16 + 2 + 1024) ≈ 17 MiB, under maxmem, and ~20 s of CPU.
    expect(scryptMemory(2 ** 16, 2, 1024)).toBeLessThan(SCRYPT_MAXMEM);
    for (const kdf of [{ N: 2 ** 16, r: 2, p: 1024 }, { N: 2 ** 10, r: 64, p: 1 }, { N: 2 ** 10, r: 8, p: 17 }, { N: 2 ** 15, r: 16, p: 16 }]) {
      const read = readEnvelope(withKdf(kdf));
      expect(read.ok ? "ok" : read.why).toBe("costly");
    }
    // Ours, and a dearer one inside every bound (work 2^21, ~16 MiB), still read.
    expect(readEnvelope(withKdf({ N: 2 ** 14, r: 8, p: 1 })).ok).toBe(true);
    expect(readEnvelope(withKdf({ N: 2 ** 14, r: 8, p: 16 })).ok).toBe(true);

    // Through the console at a terminal: refused, and the question never asked.
    const crafted = join(root, "slow.cpx");
    writeFileSync(crafted, withKdf({ N: 2 ** 16, r: 2, p: 1024 }));
    const c = inProcess(["yes"]);
    let asked = 0;
    c.io.promptHidden = async () => {
      asked += 1;
      return PASS;
    };
    const fresh = join(root, "fresh", "store");
    const started = Date.now();
    expect(await runImport([crafted, "--dir", fresh, "--nothing-is-open"], c)).toBe(2);
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(asked).toBe(0);
    expect(c.err.join("\n")).toContain("this export can't be opened here (its key settings are too costly)");
    expect(existsSync(fresh)).toBe(false);
  }, 60_000);

  test("export takes --passphrase-file too, and import reads it back; a group-readable file is noted, not refused", async () => {
    const { store } = localInstall();
    const out = join(root, "export-file-out");
    const loose = join(root, "loose-pass.txt");
    writeFileSync(loose, `${PASS}\n`);
    chmodSync(loose, 0o644);
    const ex = cli(["export", "--dir", store, "--out", out, "--passphrase-file", loose]);
    expect(ex.status).toBe(0);
    expect(ex.out).toContain("Mode: encrypted");
    expect(ex.err).toContain("can be read by other users of this machine (mode 644)");
    expect(ex.out + ex.err).not.toContain(PASS);

    const fresh = join(root, "fresh", "store");
    const r = imp([out, "--dir", fresh, "--passphrase-file", passFile(PASS)]);
    expect(r.status).toBe(0);
    expect(r.err).not.toContain("can be read by other users");
    expect(cli(["recall", "red bicycle garage", "--dir", fresh]).out).toContain("red bicycle");

    // Both at once is a usage error; nothing written.
    const both = cli(["export", "--dir", store, "--out", join(root, "both-out"), "--passphrase", PASS, "--passphrase-file", loose]);
    expect(both.status).toBe(1);
    expect(existsSync(join(root, "both-out"))).toBe(false);
    // With nothing to ask and no source, the refusal names the file door.
    const none = cli(["export", "--dir", store, "--out", join(root, "none-out")]);
    expect(none.status).toBe(2);
    expect(none.err).toContain("--passphrase-file <path>");
  }, 60_000);

  test("export at a terminal asks twice without echo; two different answers write nothing", async () => {
    const { store } = localInstall();
    const exportAt = async (answers: string[], out: string): Promise<{ code: number; asked: string[]; said: string }> => {
      const c = inProcess([]);
      const asked: string[] = [];
      c.io.promptHidden = async (q: string) => {
        asked.push(q);
        return answers.shift() ?? "";
      };
      const code = await run(["export", "--dir", store, "--out", out], {
        io: c.io,
        env: { COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1", COUNTERPARTS_UPDATE_CHECK: "off" },
        home: join(root, "home"),
      });
      return { code, asked, said: c.out.join("\n") + c.err.join("\n") };
    };

    const differ = await exportAt([PASS, "not the same"], join(root, "differ-out"));
    expect(differ.code).toBe(2);
    expect(differ.asked.length).toBe(2);
    expect(differ.said).toContain("the two passphrases differ");
    expect(existsSync(join(root, "differ-out"))).toBe(false);

    const out = join(root, "tty-out");
    const same = await exportAt([PASS, PASS], out);
    expect(same.code).toBe(0);
    expect(same.asked[0]).toContain("Passphrase to encrypt this export");
    expect(same.said).not.toContain(PASS);
    const fresh = join(root, "fresh", "store");
    expect(imp([out, "--dir", fresh, "--passphrase-file", passFile(PASS)]).status).toBe(0);
    expect(cli(["recall", "red bicycle garage", "--dir", fresh]).out).toContain("red bicycle");
  }, 60_000);
});
