/**
 * `counterparts import <file.sqlite>` — take a memory file in as this install's
 * memory (OWN2, 2026-12-02). The file it is for is Counterparts Online's
 * "Download my memory"; any Counterparts store's database works the same way.
 *
 * It REPLACES, it does not merge, and it deletes nothing: the store in use is
 * set aside beside itself under `start-fresh`'s dated name
 * (`store.parked-<date>`, its `snapshots` folder with it), and the file goes in
 * its place. So the moves are `start-fresh`'s — the same plan, the same guard
 * ring, the same renames — and what is new here is only the file.
 *
 * THE ORDER IS THE SAFETY:
 *   1. every refusal first — the store held by a session, a memory server or
 *      the dashboard (`rollback.ts#readHolders`); a file that is not a
 *      Counterparts memory, is the store's own database, is a `--passphrase`
 *      export, is too old, or was written by a newer Counterparts. The file is
 *      only peeked at on a read connection (`peekMeta`); nothing is written
 *      beside it.
 *   2. the file is COPIED to a staging folder beside the store
 *      (`store.new-<pid>`, the name `start-fresh` uses), 700/600 whatever the
 *      download's own mode was. Not opened: a database opened and then moved in
 *      one process is refused by SQLite afterwards (`test/rollback.test.ts`).
 *   3. the holders are asked again, then the renames: the old store (and its
 *      snapshots) aside, the staged folder into place. A failed second rename
 *      puts the first back.
 *   4. only then a writer open at the final path: an older file is upgraded
 *      as any open upgrades it (a copy first, to the snapshots folder), and the
 *      word index is built, as `verify --rebuild` builds it.
 *
 * No question is asked: typing the command is the yes, as for `connect`, and
 * nothing is lost by it — the way back is printed.
 */
import { chmodSync, closeSync, copyFileSync, existsSync, mkdirSync, openSync, readSync, readdirSync, realpathSync, renameSync, rmSync, rmdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";

import {
  DATABASE_FILE,
  SCHEMA_VERSION,
  Store,
  dateOf,
  isPreRowsDatabase,
  peekMeta,
} from "../../core/store/index.js";
import { defaultSnapshotsDir } from "../../core/store/paths.js";
import { CONFIG_FLAG, defaultConfigPath } from "../config-path.js";
import type { ConfigChoice } from "../config-path.js";
import { zoneBeside } from "../config.js";
import { BIN, CONFIG_FILE, installLayout } from "./install.js";
import { BLOB_NAME } from "./export.js";
import { readHolders } from "./rollback.js";
import { OPEN_WINDOW_MS, PARKED_INFIX, guardedMove, park, parkedPath, planStartFresh } from "./start-fresh.js";
import { realProcessLister } from "./wire.js";
import { EXIT, customConfigPath, describeDirRefusal, hostConfigFor, newerMemoryLine, snapshotsDirBeside } from "./commands-shared.js";
import type { Io, Parsed, RunOptions } from "./commands-shared.js";
import { STORE_PREVIOUS_PARKED_KEY } from "./commands-start-fresh.js";

/** The oldest memory format a writer open still upgrades (`upgradePending`'s floor). */
const OLDEST_READABLE = 6;

const SQLITE_MAGIC = "SQLite format 3\u0000";

/** What the file is, read without changing it. */
type Source =
  | { readonly ok: true; readonly path: string; readonly found: number }
  | { readonly ok: false; readonly why: string };

function firstBytes(path: string, n: number): Buffer {
  const fd = openSync(path, "r");
  try {
    const buf = Buffer.alloc(n);
    const got = readSync(fd, buf, 0, n, 0);
    return buf.subarray(0, got);
  } finally {
    closeSync(fd);
  }
}

function realOrSelf(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

const PASSPHRASE_WORDS =
  "is a `counterparts export --passphrase` copy. Reading one back isn't built yet; " +
  "the file this command takes is a plain .sqlite (Counterparts Online's \"Download my memory\", or a store's counterparts.sqlite).";

export function inspectSource(file: string, storeDir: string, env: Record<string, string | undefined> = process.env): Source {
  const path = resolve(file);
  if (!existsSync(path)) return { ok: false, why: `refused: there is no file at ${path}.` };
  const st = statSync(path);
  if (st.isDirectory()) {
    if (existsSync(join(path, BLOB_NAME))) return { ok: false, why: `refused: ${path} ${PASSPHRASE_WORDS}` };
    return { ok: false, why: `refused: ${path} is a folder. Name the .sqlite file itself.` };
  }
  // The store's own database, or anything else inside the store: it would be
  // set aside with the folder it sits in before it could be copied.
  const store = realOrSelf(storeDir);
  const real = realOrSelf(path);
  if (real === store || real.startsWith(`${store}${sep}`)) {
    return { ok: false, why: `refused: ${path} is inside the store it would replace (${storeDir}). Copy it somewhere else first, or name another store with --dir.` };
  }
  const head = firstBytes(path, SQLITE_MAGIC.length).toString("latin1");
  if (head !== SQLITE_MAGIC) {
    if (basename(path) === BLOB_NAME || path.endsWith(".cpx")) return { ok: false, why: `refused: ${path} ${PASSPHRASE_WORDS}` };
    return { ok: false, why: `refused: ${path} is not a Counterparts memory (it isn't a SQLite database).` };
  }
  // A database copied without its write-ahead file is missing what that file
  // still holds. A download never has one; a store copied by hand may. Asked
  // before anything opens the file, since an open may fold or drop that file.
  const wal = `${path}-wal`;
  if (existsSync(wal) && statSync(wal).size > 0) {
    return { ok: false, why: `refused: ${path} has a write-ahead file beside it (${basename(wal)}) holding changes not yet in the database. Copy that store with counterparts backup and import the copy.` };
  }
  if (isPreRowsDatabase(path)) {
    return { ok: false, why: `refused: ${path} is a memory from a Counterparts before 0.1.0, which this version can't read.` };
  }
  const stamp = peekMeta(path, "schemaVersion");
  const found = stamp === null ? Number.NaN : Number.parseInt(stamp, 10);
  if (!Number.isFinite(found)) {
    return { ok: false, why: `refused: ${path} is a SQLite database but not a Counterparts memory (it has no memory format stamp).` };
  }
  if (found > SCHEMA_VERSION) return { ok: false, why: `refused: ${newerMemoryLine(String(found), String(SCHEMA_VERSION), env)} Nothing has changed.` };
  if (found < OLDEST_READABLE) {
    return { ok: false, why: `refused: ${path} is on memory format v${String(found)}, older than this version can upgrade (v${String(OLDEST_READABLE)} and up).` };
  }
  return { ok: true, path, found };
}

/** `"…"`, for a path printed to be pasted. */
function q(path: string): string {
  return `"${path.replace(/(["\\$`])/g, "\\$1")}"`;
}

export async function importCommand(
  parsed: Parsed,
  io: Io,
  env: Record<string, string | undefined>,
  opts: RunOptions,
  named: ConfigChoice | undefined,
  now: () => number,
): Promise<number> {
  const home = opts.home ?? homedir();
  const file = parsed.positional[0];
  if (file === undefined || parsed.positional.length > 1) {
    io.err(`usage: ${BIN.cli} import <file.sqlite> [--dir <store>]`);
    io.err("The file is Counterparts Online's \"Download my memory\" (or any store's counterparts.sqlite).");
    return EXIT.usage;
  }

  // ── which store ──────────────────────────────────────────────────────────
  // As `rollback` resolves it: `--dir` names it (the configuration consulted
  // is the one beside it, where `install` puts it); else the configuration's
  // `dataDir`; else — no install yet — where `install` would put the store, so
  // that `install` afterwards finds it there and keeps it.
  const dirFlag = typeof parsed.flags["dir"] === "string" ? parsed.flags["dir"] : undefined;
  let storeDir: string;
  let configPath: string;
  let snapshotsConfigured: string | undefined;
  if (dirFlag !== undefined) {
    storeDir = resolve(dirFlag);
    configPath = join(dirname(storeDir), CONFIG_FILE);
    snapshotsConfigured = snapshotsDirBeside(storeDir);
  } else {
    configPath = named === undefined ? defaultConfigPath(home) : resolve(named.path);
    if (existsSync(configPath)) {
      const host = hostConfigFor(configPath);
      const dataDir = host.reason === "loaded" ? host.config.dataDir?.trim() : undefined;
      if (dataDir === undefined || dataDir.length === 0) {
        io.err(`refused: ${configPath} names no store this can read, so there is no telling where the memory goes. Name it: --dir <absolute path to the store>.`);
        return EXIT.refused;
      }
      // As written, never resolved against this shell's directory: a relative
      // or `~` path means a different folder in every process (start-fresh's M5).
      if (!isAbsolute(dataDir)) {
        io.err(`refused: ${configPath}'s "dataDir" is "${dataDir}", not an absolute path, so there is no telling which folder the hooks open. Fix it (install writes an absolute one), or name the store: --dir <absolute path>.`);
        return EXIT.refused;
      }
      storeDir = resolve(dataDir);
      snapshotsConfigured = host.config.snapshots?.dir;
    } else {
      // From the configuration's own directory and an EMPTY environment, as
      // `start-fresh`'s cold arm does: `$COUNTERPARTS_DATA_DIR` must not move it.
      storeDir = installLayout(undefined, {}, home, customConfigPath(named, home)).store;
    }
  }
  const configPresent = existsSync(configPath);
  const lister = opts.processes ?? realProcessLister(env);

  io.out(`${BIN.cli} import — this file becomes the memory in use; the current one is set aside, not deleted.`);
  io.out(`Store: ${storeDir}`);

  const held = (at: number, sayMaybe: boolean): number | null => {
    const holders = readHolders({ storeDir, configPath, now: at, lister });
    const refusing = holders.filter((h) => h.refuse);
    const maybe = holders.filter((h) => !h.refuse);
    // `rollback`'s words for what runs and may be on this store: its command
    // line doesn't say which, so it is said, not refused.
    if (sayMaybe && maybe.length > 0) {
      io.out("  Running, and maybe on this store (its command line does not say which):");
      for (const h of maybe) io.out(`    ${h.what} — ${h.detail}`);
      io.out("  If one of them is on this store, stop it and run this again: it would keep the memory being set aside open.");
    }
    if (refusing.length === 0) return null;
    io.err("refused: this store is open in:");
    for (const h of refusing) io.err(`  ${h.what} — ${h.detail}`);
    io.err(
      "Quit Claude Code and Claude Desktop, stop the dashboard (and wait for a background run to finish), then run this again. Nothing has changed.",
    );
    io.err(
      `A session that crashed or whose terminal was closed counts for ${String(Math.round(OPEN_WINDOW_MS / 60_000))} minutes after its last hook.`,
    );
    return EXIT.refused;
  };

  const first = held(now(), true);
  if (first !== null) return first;

  const source = inspectSource(file, storeDir, env);
  if (!source.ok) {
    io.err(source.why);
    return EXIT.refused;
  }

  // The plan: `start-fresh`'s, so the guard ring, the dated names and the
  // snapshots folder are decided by the one function that already decides them.
  const at = now();
  const plan = planStartFresh({
    configPath,
    configPresent: true,
    dataDir: storeDir,
    snapshotsConfigured,
    now: at,
    home,
  });
  if (plan.refusal !== null) {
    io.err(plan.refusal);
    io.err("Nothing has changed.");
    return EXIT.refused;
  }

  // ── stage the copy ─────────────────────────────────────────────────────────
  const parent = dirname(storeDir);
  mkdirSync(parent, { recursive: true, mode: 0o700 });
  // `store.new-<pid>`, `start-fresh`'s staging name; never one that is there.
  let staged = join(parent, `${basename(storeDir)}.new-${String(process.pid)}`);
  for (let n = 2; existsSync(staged); n += 1) staged = join(parent, `${basename(storeDir)}.new-${String(process.pid)}-${String(n)}`);
  mkdirSync(staged, { mode: 0o700 });
  try {
    copyFileSync(source.path, join(staged, DATABASE_FILE));
    // A copy keeps the download's own mode (often 644); a memory is private.
    chmodSync(join(staged, DATABASE_FILE), 0o600);
    chmodSync(staged, 0o700);
  } catch (err) {
    rmSync(staged, { recursive: true, force: true });
    io.err(`refused: could not copy ${source.path} beside the store (${String((err as Error).message ?? err)}). Nothing has changed.`);
    return EXIT.failed;
  }

  // ── the swap ───────────────────────────────────────────────────────────────
  const again = held(now(), false);
  if (again !== null) {
    rmSync(staged, { recursive: true, force: true });
    return again;
  }
  const outcome = park(plan.parks);
  if (outcome.failed !== null) {
    rmSync(staged, { recursive: true, force: true });
    io.err(`stopped: could not move ${outcome.failed.from} aside (${outcome.error ?? "?"}).`);
    for (const step of [...outcome.done].reverse()) {
      try {
        renameSync(step.to, step.from);
      } catch {
        io.err(`  ${step.label} is at ${step.to}; put it back with:`);
        io.err(guardedMove(step.to, step.from));
      }
    }
    return EXIT.failed;
  }
  // An empty store folder (or none) was not parked: an empty one goes, so the rename can land.
  try {
    if (existsSync(storeDir) && readdirSync(storeDir).length === 0) rmdirSync(storeDir);
  } catch {
    /* the rename below says what went wrong */
  }
  try {
    renameSync(staged, storeDir);
  } catch (err) {
    rmSync(staged, { recursive: true, force: true });
    for (const step of [...outcome.done].reverse()) {
      try {
        renameSync(step.to, step.from);
      } catch {
        io.err(`  ${step.label} is at ${step.to}; put it back with:`);
        io.err(guardedMove(step.to, step.from));
      }
    }
    io.err(`stopped: could not put the file in place (${String((err as Error).message ?? err)}). The old store is back where it was.`);
    return EXIT.failed;
  }
  const asideStore = outcome.done.find((s) => s.label === "store")?.to ?? null;
  const asideSnaps = outcome.done.find((s) => s.label === "snapshots")?.to ?? null;

  // ── open it as a session would, and build the word index ─────────────────
  const snapshotsDir =
    snapshotsConfigured !== undefined && snapshotsConfigured.trim().length > 0
      ? resolve(snapshotsConfigured)
      : (defaultSnapshotsDir(storeDir) ?? join(parent, "snapshots"));
  let memories: number;
  try {
    const timeZone = zoneBeside(storeDir);
    const store = Store.open({ dir: storeDir, snapshotsDir, ...(timeZone === undefined ? {} : { timeZone }) });
    try {
      // `verify --rebuild --keep-vectors`: the download carries no cache, so
      // this builds the word index whole; vectors come at the first session.
      store.rebuildCache({ keepVectors: true });
      memories = store.countMemories({ type: "memory", archived: false });
      // Which store this one replaced, as `start-fresh` records it, so
      // `start-fresh --undo` is a one-command way back. Overwrites any record
      // the file carried in from wherever it was before.
      if (asideStore !== null) store.setMeta(STORE_PREVIOUS_PARKED_KEY, asideStore);
    } finally {
      store.close();
    }
  } catch (err) {
    // A FILE THAT WOULD NOT OPEN (a download cut short, most likely) must not
    // leave the person on it: the copy goes, and the memory that was here
    // comes back. The copy is ours; the downloaded file is untouched.
    io.err(`stopped: the file would not open as a memory (${describeDirRefusal(err, storeDir)}).`);
    try {
      renameSync(storeDir, staged);
      rmSync(staged, { recursive: true, force: true });
    } catch {
      io.err(`  The copy is still at ${storeDir}; move it away before putting the old memory back.`);
    }
    let back = true;
    for (const step of [...outcome.done].reverse()) {
      try {
        renameSync(step.to, step.from);
      } catch {
        back = false;
        io.err(`  ${step.label} is at ${step.to}; put it back with:`);
        io.err(guardedMove(step.to, step.from));
      }
    }
    if (back) io.err("The memory that was here is back where it was. Download the file again and retry.");
    return EXIT.failed;
  }

  io.out("");
  io.out(`Done: ${String(memories)} ${memories === 1 ? "memory" : "memories"} in place, word index built${source.found < SCHEMA_VERSION ? `, upgraded from memory format v${String(source.found)}` : ""}.`);
  if (asideStore !== null) io.out(`The memory that was here is set aside, whole: ${asideStore}`);
  if (asideSnaps !== null) io.out(`Its backups went with it: ${asideSnaps}`);
  if (plan.snapshotsLeft !== null || plan.snapshotsElsewhere !== null) {
    io.out(`Backups in ${plan.snapshotsElsewhere ?? plan.snapshotsDir ?? "the snapshots folder"} were left where they are; the ones from before today belong to the memory set aside.`);
  }
  io.out(`The file you imported is still at ${source.path}. It isn't encrypted: delete it once you're happy.`);
  io.out("");
  if (configPresent) {
    io.out("Next: start a Claude Code or Claude Desktop session. Search by meaning is built at that first session.");
  } else {
    const dirArg = dirFlag === undefined ? "" : ` --dir ${q(storeDir)}`;
    io.out(`Next: nothing is set up to use this memory yet. Run: ${BIN.cli} install${dirArg} — it keeps the memory and connects Claude Code.`);
    if (named !== undefined && named.source !== "default") io.out(`(With the same ${CONFIG_FLAG} you gave here.)`);
  }
  if (asideStore !== null) {
    io.out("");
    // `start-fresh --undo` reads the configuration, never `--dir`: offered
    // only when the store is the one the configuration names.
    if (dirFlag === undefined && configPresent) {
      io.out(`To go back to the memory that was here: quit Claude Code and Claude Desktop, then run: ${BIN.cli} start-fresh --undo`);
      io.out("(It sets this one aside and puts the old one back, nothing deleted.) Or by hand:");
    }
    io.out(wayBack(storeDir, asideStore, asideSnaps, plan.snapshotsDir, at, dirFlag === undefined && configPresent));
  }
  return EXIT.ok;
}

/** The way back, as lines to paste: the imported store aside, the old one back. */
function wayBack(storeDir: string, asideStore: string, asideSnaps: string | null, snapshotsDir: string | null, at: number, saidAbove: boolean): string {
  const out = saidAbove ? [] : ["To go back to the memory that was here: quit Claude Code and Claude Desktop, then:"];
  const date = dateOf(at);
  out.push(guardedMove(storeDir, parkedPath(storeDir, PARKED_INFIX, date)));
  out.push(guardedMove(asideStore, storeDir));
  if (asideSnaps !== null && snapshotsDir !== null) {
    out.push(guardedMove(snapshotsDir, parkedPath(snapshotsDir, PARKED_INFIX, date)));
    out.push(guardedMove(asideSnaps, snapshotsDir));
  }
  return out.join("\n");
}

