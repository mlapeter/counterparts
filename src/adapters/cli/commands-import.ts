/**
 * `counterparts import <file.sqlite>` — take a memory file in as this install's
 * memory (OWN2, 2026-12-02). The file it is for is Counterparts Online's
 * "Download my memory"; a store's database copied with `counterparts backup`
 * works the same way.
 *
 * It REPLACES, it does not merge, and it deletes nothing of the person's: the
 * store in use is set aside beside itself under `start-fresh`'s dated name
 * (`store.parked-<date>`, its `snapshots` folder with it), and the file goes in
 * its place. The moves are `start-fresh`'s — the same plan, the same guard
 * ring, the same renames — and `start-fresh --undo` is the way back.
 *
 * THE ORDER IS THE SAFETY (review of #909):
 *   1. every refusal first, nothing moved: an import that stopped part way
 *      (its marker), a store folder that is missing with parked ones beside it,
 *      the store held (a session, a memory server, a dashboard serving it —
 *      and anything that MAY be on it, unless `--nothing-is-open`); a file that
 *      is damaged (`quick_check`), not a Counterparts memory, carries a trigger
 *      or view the schema doesn't define, is too old, or was written by a newer
 *      Counterparts. The file is read only `immutable=1`: nothing is written
 *      beside it.
 *   2. a typed yes at a terminal, `--yes` from a script; then the plan is made
 *      again and the holders asked again.
 *   3. the file is COPIED to `store.new-<pid>` (700/600 whatever the
 *      download's mode) and opened THERE: an older file is upgraded with its
 *      pre-migration copy kept in `store.new-<pid>.snapshots`, the word index is
 *      built, the record of what it replaced is written. A failure here moves
 *      nothing: the copies go.
 *   4. a marker beside the store names where the original will be, then the
 *      renames: the old store and snapshots aside, the staged folder in, the
 *      staged snapshots into the snapshots folder. A failure puts everything
 *      back; success removes the marker.
 *
 * AN ENCRYPTED EXPORT (PX1, 2026-12-03). A `counterparts export --passphrase`
 * file (or the folder holding it) is known by its first bytes, never its name.
 * Its envelope is checked before the passphrase is asked for; the passphrase
 * comes from a no-echo question at a terminal or `--passphrase-file`, never an
 * argument value; the GCM tag is checked before a decrypted byte is used, so a
 * wrong one is one sentence, exit 1, nothing written. The database is held in
 * memory: written only for the length of step 1's look (a private temp
 * folder, removed in a `finally`, swept after an hour if a kill left it) and
 * then into the staged folder in step 3, in place of the copy.
 */
import {
  chmodSync,
  copyFileSync,
  closeSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  rmdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

import { CREATED_TRIGGERS, DATABASE_FILE, SCHEMA_VERSION, Store, dropTriggersAndViews, readImmutable } from "../../core/store/index.js";
import { defaultSnapshotsDir } from "../../core/store/paths.js";
import { CONFIG_FLAG, defaultConfigPath } from "../config-path.js";
import type { ConfigChoice } from "../config-path.js";
import { installRoute } from "../plugin.js";
import { zoneBeside } from "../config.js";
import { storeId } from "../store-id.js";
import { BIN, CONFIG_FILE, installLayout } from "./install.js";
import { BLOB_NAME, ENCRYPTED_EXPORT_HEAD, openEnvelope, readEnvelope, sweepStaleExportScratch } from "./export.js";
import { readHolders } from "./rollback.js";
import type { Holder } from "./rollback.js";
import {
  IMPORTED_INFIX,
  OPEN_WINDOW_MS,
  STORE_IMPORTED_KEY,
  guardedMove,
  importMarkerPath,
  park,
  planStartFresh,
  readImportMarker,
  realpathDeep,
} from "./start-fresh.js";
import type { ParkStep, StartFreshPlan } from "./start-fresh.js";
import { isInteractive, typed } from "./ui.js";
import { passphraseFor } from "./passphrase.js";
import { realProcessLister } from "./wire.js";
import { ROUND, clearSync } from "../sync/round.js";
import { syncCommand } from "./commands-sync.js";
import { WENT_BACK, leaves, leavesWords, noteWentBack, unsent } from "../sync/went-back.js";
import { inTheirWords } from "../sync/state.js";
import type { Leaves } from "../sync/went-back.js";
import { WAY_BACK, carryWayBacks, wayBacks } from "../sync/way-back.js";
import type { WayBack } from "../sync/way-back.js";
import { readableDate } from "../../core/time.js";
import { EXIT, customConfigPath, hostConfigFor, newerMemoryLine, q, snapshotsDirBeside } from "./commands-shared.js";
import type { Io, Parsed, RunOptions } from "./commands-shared.js";
import { DASHBOARD_DEFAULT_PORT } from "./commands-dashboard.js";
import { STORE_PREVIOUS_PARKED_KEY } from "./commands-start-fresh.js";

/** The oldest memory format a writer open still upgrades (`upgradePending`'s floor). */
const OLDEST_READABLE = 6;

const SQLITE_MAGIC = "SQLite format 3\u0000";

/** What the file is, read without changing it. */
type Source =
  | { readonly ok: true; readonly path: string; readonly found: number }
  /** `encrypted`: the path of a `counterparts export --passphrase` file, known
   *  by its header; the caller asks for the passphrase and reads it back. */
  | { readonly ok: false; readonly why: string; readonly encrypted?: string };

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

const DAMAGED = "is damaged (a download cut short, most likely): download it again, then run this again.";

/** What the read-only look found. */
interface Look {
  readonly check: string;
  readonly stamp: string | null;
  readonly hasMemories: boolean;
  readonly hasBody: boolean;
  readonly triggers: readonly string[];
  readonly views: readonly string[];
}

export function inspectSource(file: string, storeDir: string, env: Record<string, string | undefined> = process.env): Source {
  let path = resolve(file);
  if (!existsSync(path)) return { ok: false, why: `refused: there is no file at ${path}.` };
  if (statSync(path).isDirectory()) {
    // The folder an encrypted export was written into: the one file in it
    // that is the export, which the header below still has to confirm.
    if (!existsSync(join(path, BLOB_NAME)) || statSync(join(path, BLOB_NAME)).isDirectory()) {
      return { ok: false, why: `refused: ${path} is a folder. Name the .sqlite file itself.` };
    }
    path = join(path, BLOB_NAME);
  }
  // The store's own database, or anything else inside the store: it would be
  // set aside with the folder it sits in before it could be copied.
  const store = realOrSelf(storeDir);
  const real = realOrSelf(path);
  if (real === store || real.startsWith(`${store}${sep}`)) {
    return { ok: false, why: `refused: ${path} is inside the store it would replace (${storeDir}). Copy it somewhere else first, or name another store with --dir.` };
  }
  // What the file IS, from its first bytes, never from its name: a renamed
  // export is still an export, and a `.cpx` of anything else is not one.
  const head = firstBytes(path, Math.max(SQLITE_MAGIC.length, ENCRYPTED_EXPORT_HEAD.length)).toString("latin1");
  if (head.startsWith(ENCRYPTED_EXPORT_HEAD)) return { ok: false, encrypted: path, why: `${path} is an encrypted export.` };
  if (!head.startsWith(SQLITE_MAGIC)) {
    return { ok: false, why: `refused: ${path} is not a Counterparts memory (it isn't a SQLite database or an encrypted export).` };
  }
  // A database copied without its write-ahead file is missing what that file
  // still holds. A download never has one; a store copied by hand may.
  const wal = `${path}-wal`;
  if (existsSync(wal) && statSync(wal).size > 0) {
    return { ok: false, why: `refused: ${path} has a write-ahead file beside it (${basename(wal)}) holding changes not yet in the database. Copy that store with counterparts backup and import the copy.` };
  }
  return checkDatabase(path, path, env);
}

/**
 * The checks that read the database itself, on `path`, naming it `shown`:
 * integrity, the stamp, the version, and code the schema doesn't make. Run on
 * the file before the question and on the staged copy before it is opened
 * (second review H1: the file can change while the question waits).
 */
export function checkDatabase(path: string, shown: string, env: Record<string, string | undefined> = process.env): Source {
  let look: Look;
  try {
    look = readImmutable(path, (ask) => {
      const check = ask("PRAGMA quick_check").map((r) => String(Object.values(r)[0] ?? "")).join("; ");
      const tables = new Set(ask("SELECT name FROM sqlite_master WHERE type = 'table'").map((r) => String(r["name"])));
      const stamp = tables.has("meta")
        ? (ask("SELECT value FROM meta WHERE key = 'schemaVersion'")[0]?.["value"] as string | undefined) ?? null
        : null;
      const hasMemories = tables.has("memories");
      const hasBody = hasMemories && ask("PRAGMA table_info(memories)").some((c) => c["name"] === "body");
      const triggers = ask("SELECT name FROM sqlite_master WHERE type = 'trigger'").map((r) => String(r["name"]));
      const views = ask("SELECT name FROM sqlite_master WHERE type = 'view'").map((r) => String(r["name"]));
      return { check, stamp: stamp === null ? null : String(stamp), hasMemories, hasBody, triggers, views };
    });
  } catch {
    return { ok: false, why: `refused: ${shown} ${DAMAGED}` };
  }
  if (look.check !== "ok") return { ok: false, why: `refused: ${shown} ${DAMAGED}` };
  const found = look.stamp === null ? Number.NaN : Number.parseInt(look.stamp, 10);
  if (!Number.isFinite(found) || !look.hasMemories) {
    return { ok: false, why: `refused: ${shown} is a SQLite database but not a Counterparts memory (it has no memory format stamp).` };
  }
  if (found > SCHEMA_VERSION) return { ok: false, why: `refused: ${newerMemoryLine(String(found), String(SCHEMA_VERSION), env)} Nothing has changed.` };
  if (!look.hasBody) {
    return { ok: false, why: `refused: ${shown} is a memory from a Counterparts before 0.1.0, which this version can't read.` };
  }
  if (found < OLDEST_READABLE) {
    return { ok: false, why: `refused: ${shown} is on memory format v${String(found)}, older than this version can upgrade (v${String(OLDEST_READABLE)} and up).` };
  }
  // Code that would run inside this memory: only what the schema itself makes.
  const strange = [
    ...look.triggers.filter((t) => !CREATED_TRIGGERS.includes(t)).map((t) => `trigger "${t}"`),
    ...look.views.map((v) => `view "${v}"`),
  ];
  if (strange.length > 0) {
    return { ok: false, why: `refused: ${shown} carries ${strange.join(", ")}, which no Counterparts makes. It wasn't made by Counterparts as it stands; nothing has changed.` };
  }
  return { ok: true, path: shown, found };
}

// ── an encrypted export, read back (PX1, 2026-12-03) ─────────────────────────

/** The prefix of the one short-lived scratch folder a read-back makes, in the OS temp dir. */
export const IMPORT_SCRATCH_PREFIX = "counterparts-import-";

/** An envelope whose key settings ask more memory than scrypt is allowed here. */
const COSTLY = (blob: string): string => `this export can't be opened here (its key settings are too costly): ${blob}. Nothing has changed.`;

/**
 * Read an encrypted export back to the database it holds, IN MEMORY. The
 * envelope is checked before the passphrase is asked for, and the tag before
 * one decrypted byte is used: a wrong passphrase writes nothing anywhere.
 */
async function readEncrypted(
  blob: string,
  parsed: Parsed,
  io: Io,
  env: Record<string, string | undefined>,
): Promise<Buffer | number> {
  const read = readEnvelope(readFileSync(blob));
  if (!read.ok) {
    io.err(
      read.why === "newer"
        ? `refused: ${blob} is an encrypted export from a newer Counterparts (${read.format ?? "?"}). Update first: npm install -g counterparts@latest (or bun add -g counterparts@latest). Nothing has changed.`
        : read.why === "costly"
          ? `refused: ${COSTLY(blob)}`
          : `refused: ${blob} starts like an encrypted export but the rest of it can't be read (cut short or changed). Nothing has changed.`,
    );
    return EXIT.refused;
  }
  const phrase = await passphraseFor(
    parsed.flags["passphrase-file"],
    {
      question: `for ${blob}`,
      noSource: `refused: ${blob} is encrypted, and nothing here can type its passphrase. Pass --passphrase-file <path>, a file holding only the passphrase. Nothing has changed.`,
    },
    io,
    env,
  );
  if (typeof phrase === "number") return phrase;
  const opened = openEnvelope(read.envelope, phrase);
  if (!opened.ok) {
    if (opened.why === "costly") {
      io.err(`refused: ${COSTLY(blob)}`);
      return EXIT.refused;
    }
    if (opened.why === "passphrase") {
      // One sentence, exit 1, as the brief has it: GCM can't tell a wrong
      // passphrase from a changed file, so the sentence names the likely one.
      io.err(`refused: that passphrase doesn't open ${blob}, so nothing has changed.`);
      return 1;
    }
    io.err(`refused: ${blob} opened with that passphrase but what it holds is damaged. Nothing has changed.`);
    return EXIT.refused;
  }
  const db = opened.bundle.get(DATABASE_FILE);
  if (db === undefined) {
    io.err(`refused: ${blob} is an encrypted --markdown export, a readable tree rather than a memory database. Import takes an export made without --markdown. Nothing has changed.`);
    return EXIT.refused;
  }
  return db;
}

/**
 * `checkDatabase` on decrypted bytes. SQLite reads a path, so the bytes are
 * written for the length of the look and no longer: a private folder
 * (`mkdtemp`, 700), the file 600, both gone in the `finally` whatever the look
 * did. The staged copy is later written from the same bytes, so no plaintext
 * waits on disk while the typed yes does. A process killed inside the look
 * (signal handlers can't run inside synchronous SQLite) leaves the folder;
 * the next encrypted import sweeps one over an hour old, as export does its own.
 */
function checkDecrypted(plain: Buffer, shown: string, env: Record<string, string | undefined>): Source {
  sweepStaleExportScratch(Date.now(), IMPORT_SCRATCH_PREFIX);
  const dir = mkdtempSync(join(tmpdir(), IMPORT_SCRATCH_PREFIX));
  try {
    const file = join(dir, DATABASE_FILE);
    writeFileSync(file, plain, { mode: 0o600 });
    return checkDatabase(file, shown, env);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** What the account of the memory in use hasn't heard from it. One that can't be read says nothing, and is set aside whole. */
function leftBehind(storeDir: string): { readonly leaves: Leaves | null; readonly copies: readonly WayBack[] } | null {
  try {
    if (!everInAnAccount(storeDir)) return null;
    const store = Store.open({ dir: storeDir, observer: true });
    try {
      return { leaves: leaves(store), copies: wayBacks(store) };
    } finally {
      store.close();
    }
  } catch {
    return null;
  }
}

/** Asked of the file alone: opening a store can write beside it (its word index), and one that never synced is left as it is. */
function everInAnAccount(storeDir: string): boolean {
  const file = join(storeDir, DATABASE_FILE);
  // What a crash left in the log isn't seen by this look.
  const log = statSync(`${file}-wal`, { throwIfNoEntry: false });
  if (log !== undefined && log.size > 0) return true;
  return readImmutable(file, (ask) =>
    ask("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sync_state'").length > 0
    && ask(`SELECT 1 FROM sync_state WHERE key IN ('${ROUND.ACCOUNT}', '${WENT_BACK}', '${WAY_BACK}')`).length > 0);
}

/** The port a dashboard's command line names, else the default (and that it was a guess). */
function dashboardPort(command: string): { port: number; named: boolean } {
  const m = /--port[= ](\d+)/.exec(command);
  return m === null ? { port: DASHBOARD_DEFAULT_PORT, named: false } : { port: Number.parseInt(m[1]!, 10), named: true };
}

/** Is `dir` a memory that was in use: a database and a word index beside it? */
function wasInUse(dir: string): boolean {
  return existsSync(join(dir, DATABASE_FILE)) && existsSync(join(dir, "cache"));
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
    io.err(`usage: ${BIN.cli} import <file> [--yes] [--dir <store>] [--passphrase-file <path>]`);
    io.err("The file is Counterparts Online's \"Download my memory\", a copy made with counterparts backup, or a counterparts export --passphrase (it asks for the passphrase).");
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

  // `--dir` and the configuration the hooks read can name different stores:
  // say which one sessions will open (review M3).
  if (dirFlag !== undefined) {
    const hooksConfig = named === undefined ? defaultConfigPath(home) : resolve(named.path);
    for (const path of new Set([configPath, hooksConfig])) {
      if (!existsSync(path)) continue;
      const host = hostConfigFor(path);
      const theirs = host.reason === "loaded" ? host.config.dataDir?.trim() : undefined;
      if (theirs !== undefined && theirs.length > 0 && isAbsolute(theirs) && resolve(theirs) !== storeDir) {
        io.out(`  Note: ${path} has the hooks open ${resolve(theirs)}, not this store. Sessions will keep using that one.`);
      }
    }
  }

  // ── an import that stopped part way ──────────────────────────────────────
  let marker = readImportMarker(storeDir);
  if (marker !== null && marker !== "unreadable") {
    // Stopped after the marker and before the first rename: nothing moved.
    // The store there (if any) is not an import, and the original is not aside.
    // The staged copy still there, and neither the store nor its snapshots
    // aside: the renames never started (second review L1).
    const originalAside =
      (marker.original !== null && existsSync(marker.original)) ||
      (marker.originalSnapshots !== null && existsSync(marker.originalSnapshots));
    if (existsSync(marker.staged) && !originalAside) {
      io.out(`  An earlier import stopped before it moved anything; its note (${importMarkerPath(storeDir)}) is cleared.`);
      if (existsSync(marker.staged)) io.out(`  ${marker.staged} (and any .snapshots beside it) is that run's copy of its file; it can be deleted.`);
      rmSync(importMarkerPath(storeDir), { force: true });
      marker = null;
    }
  }
  if (marker !== null) {
    io.err(`refused: an earlier import into ${storeDir} stopped part way (${importMarkerPath(storeDir)}).`);
    if (marker === "unreadable") {
      io.err("Its marker can't be read. Look beside the store for store.parked-<date>: that is the memory that was here.");
    } else {
      if (marker.original !== null) io.err(`  The memory that was here is at ${marker.original}${existsSync(marker.original) ? "" : " (not there now)"}.`);
      if (existsSync(marker.staged)) io.err(`  ${marker.staged} (and any .snapshots beside it) is that run's copy of the file it was importing; it can be deleted.`);
      if (marker.original !== null && existsSync(marker.original)) {
        io.err(configPresent && dirFlag === undefined ? `  Put it back: ${BIN.cli} start-fresh --undo — or by hand:` : "  Put it back by hand:");
        if (existsSync(storeDir)) io.err(guardedMove(storeDir, `${storeDir}.${IMPORTED_INFIX}-${marker.date}`));
        io.err(guardedMove(marker.original, storeDir));
        if (marker.originalSnapshots !== null && existsSync(marker.originalSnapshots)) {
          const snaps = join(dirname(storeDir), "snapshots");
          if (existsSync(snaps)) io.err(guardedMove(snaps, `${snaps}.${IMPORTED_INFIX}-${marker.date}`));
          io.err(guardedMove(marker.originalSnapshots, snaps));
        }
      }
    }
    io.err(`Then remove ${importMarkerPath(storeDir)} and run this again. Nothing has changed.`);
    return EXIT.refused;
  }

  // ── what holds the store ─────────────────────────────────────────────────
  const nothingIsOpen = parsed.flags["nothing-is-open"] === true;
  const thisStoreId = storeId(storeDir);
  const holdersRefusal = async (at: number, say: boolean): Promise<number | null> => {
    // One look at the process table, for this whole check.
    const sighting = lister();
    const holders = readHolders({ storeDir, configPath, now: at, lister: () => sighting });
    const refusing: Holder[] = holders.filter((h) => h.refuse);
    const maybe: Holder[] = [];
    // A look that didn't happen (no `ps`, as on Windows; a `ps` that failed)
    // found nothing because it saw nothing (second review M3).
    if (!sighting.looked) {
      maybe.push({ what: "anything", detail: "the list of running programs couldn't be read, so a dashboard or background run can't be ruled out", refuse: false });
    }
    // A dashboard whose command line doesn't say which store: ask it (review M1).
    for (const h of holders.filter((x) => !x.refuse)) {
      if (h.what === "a dashboard") {
        const { port, named } = dashboardPort(h.detail);
        let serves: string | null = null;
        try {
          serves = opts.dashboard?.storeAt !== undefined ? await opts.dashboard.storeAt(port) : await (await import("../dashboard/web/probe.js")).dashboardStoreAt(port);
        } catch {
          serves = null;
        }
        if (serves !== null && thisStoreId !== null && serves === thisStoreId) {
          refusing.push({ ...h, detail: `${h.detail} (it serves this store on port ${String(port)})`, refuse: true });
          continue;
        }
        // "Another store" clears it only when the port was its own --port: a
        // dashboard on another port (an environment setting) may be this one's,
        // with something else answering on the default (second review M2).
        if (named && serves !== null && thisStoreId !== null) continue;
      }
      maybe.push(h);
    }
    // Sessions read again after the probes, which wait (second review L5).
    for (const h of readHolders({ storeDir, configPath, now: now() })) {
      if (h.refuse && !refusing.some((r) => r.detail === h.detail)) refusing.push(h);
    }
    if (refusing.length > 0) {
      io.err("refused: this store is open in:");
      for (const h of refusing) io.err(`  ${h.what} — ${h.detail}`);
      io.err("Quit Claude Code and Claude Desktop, stop the dashboard (and wait for a background run to finish), then run this again. Nothing has changed.");
      io.err(`A session that crashed or whose terminal was closed counts for ${String(Math.round(OPEN_WINDOW_MS / 60_000))} minutes after its last hook.`);
      return EXIT.refused;
    }
    if (maybe.length > 0 && !nothingIsOpen) {
      io.err("refused: running, and maybe on this store (nothing says which store it is on):");
      for (const h of maybe) io.err(`  ${h.what} — ${h.detail}`);
      io.err("Stop them and run this again, or, if none of them is on this store, say so: --nothing-is-open. Nothing has changed.");
      return EXIT.refused;
    }
    if (say && maybe.length > 0) io.out(`  Running, and said not to be on this store (--nothing-is-open): ${maybe.map((h) => h.what).join(", ")}.`);
    return null;
  };

  {
    const stop = await holdersRefusal(now(), true);
    if (stop !== null) return stop;
  }

  let source = inspectSource(file, storeDir, env);
  // An encrypted export: read back in memory, checked as any file is, and
  // staged later from the same bytes. `source.path` stays the file the person
  // named, for every sentence; the bytes are what gets copied.
  let decrypted: Buffer | null = null;
  if (!source.ok && source.encrypted !== undefined) {
    const read = await readEncrypted(source.encrypted, parsed, io, env);
    if (typeof read === "number") return read;
    decrypted = read;
    source = checkDecrypted(decrypted, source.encrypted, env);
  }
  if (!source.ok) {
    io.err(source.why);
    return EXIT.refused;
  }

  // ── the plan: `start-fresh`'s ────────────────────────────────────────────
  const makePlan = (): StartFreshPlan =>
    planStartFresh({ configPath, configPresent: true, dataDir: storeDir, snapshotsConfigured, now: now(), home });
  const plan = makePlan();
  if (plan.refusal !== null) {
    io.err(plan.refusal);
    io.err("Nothing has changed.");
    return EXIT.refused;
  }
  if (plan.shape === "resume") {
    // The store folder is gone and parked ones sit beside it: something stopped
    // between its renames. Not this command's to guess at.
    io.err(`refused: ${storeDir} is missing, and parked stores sit beside it — an earlier start-fresh or import stopped part way:`);
    for (const p of plan.alreadyParked) io.err(`  ${p}`);
    if (plan.alreadyParked.length === 1) {
      io.err("Put it back first:");
      io.err(guardedMove(plan.alreadyParked[0]!, storeDir));
    }
    io.err("Nothing has changed.");
    return EXIT.refused;
  }
  for (const stray of plan.strayTempStores) {
    io.out(`  Beside the store: ${stray}, left by a run that stopped part way. It is a copy of a file a run was importing (its .snapshots beside it too, if any) and can be deleted once nothing names it.`);
  }

  // Where the upgrade's copy will live. A store folder outside the usual
  // layout, with no snapshots.dir, has nowhere of its own (review M2).
  const finalSnapshots =
    snapshotsConfigured !== undefined && snapshotsConfigured.trim().length > 0 ? resolve(snapshotsConfigured) : defaultSnapshotsDir(storeDir);
  if (source.found < SCHEMA_VERSION && finalSnapshots === null) {
    io.err(
      `refused: this file is on memory format v${String(source.found)} and is upgraded as it comes in, after a copy — but ${storeDir} isn't named "store" ` +
        `and no snapshots.dir is set, so the copy has nowhere of its own. Name snapshots.dir in ${configPath}, then run this again. Nothing has changed.`,
    );
    return EXIT.refused;
  }

  // ── the yes ──────────────────────────────────────────────────────────────
  const settingAside = plan.parks.some((s) => s.label === "store");
  // Only of a memory that is in an account, or was.
  let left = settingAside ? leftBehind(storeDir) : null;
  // What its account hasn't heard of goes there first, as `sync --now` sends it. It changes nothing that this is about.
  if (left !== null && left.leaves !== null && unsent(left.leaves) && (parsed.flags["yes"] === true || isInteractive(io, env))) {
    io.out("Sending what your online account hasn't heard of yet …");
    const quiet: Io = { out: () => undefined, err: () => undefined };
    try {
      await syncCommand(storeDir, quiet, { command: "sync", positional: [], flags: { now: true } }, false, false, env, opts.sync, configPresent ? { path: configPath, snapshots: snapshotsConfigured, named: false } : undefined);
    } catch {
      // What didn't get through is said below.
    }
    left = leftBehind(storeDir) ?? left;
  }
  for (const line of left === null || left.leaves === null ? [] : leavesWords(left.leaves)) io.out(inTheirWords(line, installRoute(env)));
  if (parsed.flags["yes"] !== true) {
    if (!isInteractive(io, env)) {
      io.err("refused: this isn't an interactive console and nothing was confirmed. Pass --yes. Nothing has changed.");
      return EXIT.refused;
    }
    const line = settingAside
      ? `This sets your current memory aside (start-fresh --undo brings it back) and uses ${source.path}. Type yes: `
      : `This puts ${source.path} in place as your memory. Type yes: `;
    const said = await typed(io, "yes", line);
    if (said !== "typed") {
      io.out("Stopped. Nothing has changed.");
      return said === "cancelled" ? EXIT.ok : EXIT.refused;
    }
  }

  const asideStore = plan.parks.find((s) => s.label === "store")?.to ?? null;
  const asideSnaps = plan.parks.find((s) => s.label === "snapshots")?.to ?? null;
  // One of the backups that go aside, and where it is then.
  const afterwards = (path: string): string => {
    if (left === null || asideSnaps === null || plan.snapshotsDir === null) return path;
    const inside = relative(realpathDeep(plan.snapshotsDir), realpathDeep(path));
    return inside.startsWith("..") || isAbsolute(inside) ? path : join(asideSnaps, inside);
  };

  // ── stage the copy and open it THERE ─────────────────────────────────────
  // Known for an older copy of this memory: the one from before sync, or one of its backups.
  const backups = plan.snapshotsDir ?? plan.snapshotsElsewhere;
  const ownCopy = left !== null && (left.copies.some((w) => realpathDeep(w.where) === realpathDeep(dirname(source.path))) || (backups !== null && dirname(realpathDeep(dirname(source.path))) === realpathDeep(backups)));
  const parent = dirname(storeDir);
  mkdirSync(parent, { recursive: true, mode: 0o700 });
  let staged = join(parent, `${basename(storeDir)}.new-${String(process.pid)}`);
  for (let n = 2; existsSync(staged) || existsSync(`${staged}.snapshots`); n += 1) staged = join(parent, `${basename(storeDir)}.new-${String(process.pid)}-${String(n)}`);
  const stagedSnaps = `${staged}.snapshots`;
  const dropStaged = (): void => {
    rmSync(staged, { recursive: true, force: true });
    rmSync(stagedSnaps, { recursive: true, force: true });
  };
  let memories: number;
  let recorded: string | null = null;
  let wasSynced = false;
  try {
    mkdirSync(staged, { mode: 0o700 });
    if (decrypted !== null) writeFileSync(join(staged, DATABASE_FILE), decrypted, { mode: 0o600 });
    else copyFileSync(source.path, join(staged, DATABASE_FILE));
    // A copy keeps the download's own mode (often 644); a memory is private.
    chmodSync(join(staged, DATABASE_FILE), 0o600);
    chmodSync(staged, 0o700);
    const copy = checkDatabase(join(staged, DATABASE_FILE), source.path, env);
    if (!copy.ok || copy.found !== source.found) {
      dropStaged();
      io.err(copy.ok ? `refused: ${source.path} changed while this waited (memory format v${String(source.found)}, now v${String(copy.found)}). Run it again. Nothing has changed.` : `${copy.why}${copy.why.endsWith("Nothing has changed.") ? "" : " Nothing has changed."}`);
      return EXIT.refused;
    }
    // Triggers and views are checked by name, and a same-named one would be
    // kept by CREATE TRIGGER IF NOT EXISTS: every one goes, and the open
    // makes the schema's own (second review M1).
    dropTriggersAndViews(join(staged, DATABASE_FILE));
    const timeZone = zoneBeside(staged);
    const store = Store.open({ dir: staged, snapshotsDir: stagedSnaps, ...(timeZone === undefined ? {} : { timeZone }) });
    try {
      // `verify --rebuild --keep-vectors`: the download carries no cache, so
      // this builds the word index whole; vectors come at the first session.
      store.rebuildCache({ keepVectors: true });
      memories = store.countMemories({ type: "memory", archived: false });
      // The file may come from a computer that syncs, or from the online memory: what says so is theirs, its id first of
      // all. Two computers under one id would each take the other's changes for its own. This one starts with sync off.
      wasSynced = store.syncStep((t) => {
        const was = clearSync(t);
        noteWentBack(t, ownCopy ? left?.leaves ?? null : null);
        carryWayBacks(t, left?.copies ?? [], afterwards);
        return was;
      });
      store.setMeta(STORE_IMPORTED_KEY, plan.date);
      // Which store this one replaced, as `start-fresh` records it, so
      // `start-fresh --undo` is the way back — only a memory that was in use;
      // and always set or cleared, never a record the file carried in.
      recorded = asideStore !== null && storeDir !== null && wasInUse(storeDir) ? asideStore : null;
      store.updateMeta(STORE_PREVIOUS_PARKED_KEY, () => recorded);
    } finally {
      store.close();
    }
  } catch (err) {
    dropStaged();
    io.err(`refused: ${source.path} would not open as a memory (${String((err as Error).message ?? err)}). Download it again and retry. Nothing has changed.`);
    return EXIT.failed;
  }

  // ── the ground and the holders again, right before the first rename ─────
  // The open above can take minutes on a large memory: a session started in
  // that time must not have its store moved from under it.
  const final = makePlan();
  if (final.refusal !== null || JSON.stringify(final.parks) !== JSON.stringify(plan.parks)) {
    dropStaged();
    io.err(`refused: the folders beside the store changed while this worked${final.refusal === null ? "" : ` (${final.refusal})`}. Run it again. Nothing has changed.`);
    return EXIT.refused;
  }
  {
    const stop = await holdersRefusal(now(), false);
    if (stop !== null) {
      dropStaged();
      return stop;
    }
  }

  // ── the marker, then the swap ────────────────────────────────────────────
  const markerPath = importMarkerPath(storeDir);
  writeFileSync(
    markerPath,
    `${JSON.stringify({ original: asideStore, originalSnapshots: asideSnaps, staged, at: now(), date: final.date })}\n`,
    { mode: 0o600 },
  );
  const failedSnaps = `${finalSnapshots ?? join(parent, "snapshots")}.new-failed-import-${String(process.pid)}`;
  const putBack = (done: readonly ParkStep[], placed: boolean, snapsPlaced: boolean): boolean => {
    let ok = true;
    try {
      if (placed) renameSync(storeDir, staged);
      if (snapsPlaced && finalSnapshots !== null && existsSync(finalSnapshots)) renameSync(finalSnapshots, failedSnaps);
    } catch {
      ok = false;
      io.err(`  The imported copy is at ${storeDir}; move it away before putting the old memory back.`);
    }
    for (const step of [...done].reverse()) {
      try {
        renameSync(step.to, step.from);
      } catch {
        ok = false;
        io.err(`  ${step.label} is at ${step.to}; put it back with:`);
        io.err(guardedMove(step.to, step.from));
      }
    }
    if (ok) {
      dropStaged();
      rmSync(failedSnaps, { recursive: true, force: true });
      rmSync(markerPath, { force: true });
    }
    return ok;
  };

  const outcome = park(final.parks);
  if (outcome.failed !== null) {
    io.err(`stopped: could not move ${outcome.failed.from} aside (${outcome.error ?? "?"}).`);
    if (putBack(outcome.done, false, false)) io.err("Everything is back where it was.");
    return EXIT.failed;
  }
  try {
    // An empty store folder was not parked: it goes, so the rename can land.
    opts.importFault?.("parked");
    if (existsSync(storeDir) && readdirSync(storeDir).length === 0) rmdirSync(storeDir);
    renameSync(staged, storeDir);
  } catch (err) {
    io.err(`stopped: could not put the file in place (${String((err as Error).message ?? err)}).`);
    if (putBack(outcome.done, false, false)) io.err("Everything is back where it was.");
    return EXIT.failed;
  }
  let snapsPlaced = false;
  // Where the upgrade's copy ended up when it couldn't be the snapshots folder.
  let copyBeside: string | null = null;
  try {
    if (existsSync(stagedSnaps) && finalSnapshots !== null) {
      if (!existsSync(finalSnapshots)) {
        renameSync(stagedSnaps, finalSnapshots);
        snapsPlaced = true;
      } else {
        // A snapshots folder that stayed (configured elsewhere, or left) is
        // the OLD memory's: never mixed into (review H2). The import's copy
        // goes beside it under its own name, and is said.
        let beside = `${finalSnapshots}.${IMPORTED_INFIX}-${final.date}`;
        for (let n = 2; existsSync(beside); n += 1) beside = `${finalSnapshots}.${IMPORTED_INFIX}-${final.date}-${String(n)}`;
        renameSync(stagedSnaps, beside);
        copyBeside = beside;
      }
    }
    opts.importFault?.("placed");
  } catch (err) {
    io.err(`stopped: could not put the upgrade's copy in place (${String((err as Error).message ?? err)}).`);
    if (copyBeside !== null) {
      try {
        renameSync(copyBeside, stagedSnaps);
      } catch {
        io.err(`  ${copyBeside} is the imported file's pre-upgrade copy, not the old memory's; it can be deleted.`);
      }
    }
    if (putBack(outcome.done, true, snapsPlaced)) io.err("Everything is back where it was.");
    return EXIT.failed;
  }
  rmSync(markerPath, { force: true });

  io.out("");
  io.out(`Done: ${String(memories)} ${memories === 1 ? "memory" : "memories"} in place, word index built${source.found < SCHEMA_VERSION ? `, upgraded from memory format v${String(source.found)}` : ""}.`);
  if (asideStore !== null) io.out(`The memory that was here is set aside, whole: ${asideStore}`);
  if (asideStore !== null && recorded === null) io.out("  (It had no word index beside its database, so this memory doesn't record it by name: start-fresh --undo puts it back only while it is the one parked store beside this one. The lines below always do.)");
  if (asideSnaps !== null) io.out(`Its backups went with it: ${asideSnaps}`);
  if (final.snapshotsLeft !== null || final.snapshotsElsewhere !== null) {
    io.out(`Backups in ${final.snapshotsElsewhere ?? final.snapshotsDir ?? "the snapshots folder"} were left where they are; the ones from before today belong to the memory set aside.`);
  }
  if (copyBeside !== null) {
    io.out(`The copy taken before the upgrade is at ${copyBeside}, kept apart from the backups in ${String(finalSnapshots)} (they belong to the memory set aside), so rollback won't offer it.`);
  }
  const fileNow = afterwards(source.path);
  const goes = left?.copies.find((w) => realpathDeep(afterwards(w.where)) === realpathDeep(dirname(fileNow)))?.until;
  io.out(
    decrypted !== null
      ? `The encrypted file you imported is still at ${fileNow}, as it was; nothing decrypted was left on disk.`
      : `The file you imported is ${fileNow === source.path ? "still" : "now"} at ${fileNow}. It isn't encrypted: ${goes === undefined ? "delete it once you're happy" : `it is removed on ${readableDate(goes)}, as before, or when Counterparts next runs after that day`}.`,
  );
  if (wasSynced) io.out("It was syncing where it came from. Here sync is off: `counterparts sync --on` turns it on for this computer.");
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
    const undoWorks = dirFlag === undefined && configPresent && recorded !== null;
    if (undoWorks) {
      io.out(`To go back to the memory that was here: quit Claude Code and Claude Desktop, then run: ${BIN.cli} start-fresh --undo`);
      io.out(`(It sets this one aside as ${basename(storeDir)}.${IMPORTED_INFIX}-<date> and puts the old one back, backups too, nothing deleted.) Or by hand:`);
    } else {
      io.out("To go back to the memory that was here: quit Claude Code and Claude Desktop, then:");
    }
    io.out(guardedMove(storeDir, `${storeDir}.${IMPORTED_INFIX}-${final.date}`));
    io.out(guardedMove(asideStore, storeDir));
    if (finalSnapshots !== null && (asideSnaps !== null || snapsPlaced)) {
      if (snapsPlaced || existsSync(finalSnapshots)) io.out(guardedMove(finalSnapshots, `${finalSnapshots}.${IMPORTED_INFIX}-${final.date}`));
      if (asideSnaps !== null) io.out(guardedMove(asideSnaps, finalSnapshots));
    }
  }
  return EXIT.ok;
}
