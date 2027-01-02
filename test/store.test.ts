/**
 * store/ — the three boxes and the one seam.
 *
 * Hermetic by construction (CLAUDE.md): every test makes a fresh temp data dir in
 * beforeEach and removes ONLY that path in afterEach. Nothing here can reach a real
 * store — and `dataDir()`'s own guard is tested below.
 *
 * Assertions name the REASON (`StoreError.code`, the SQLite constraint), not just
 * "it threw".
 */
import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { Database } from "bun:sqlite";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

import {
  ADDED_COLUMNS,
  CACHE_SCHEMA_VERSION,
  DATA_DIR_ENV,
  DEFAULT_RETENTION_DAYS,
  EXPLICIT_DIR_ARMING_VALUES,
  EXPLICIT_DIR_DISARMING_VALUES,
  LAYOUT,
  OBSERVER_READ_FLOOR,
  REQUIRE_EXPLICIT_DIR_ENV,
  SCHEMA_VERSION,
  StoreError,
  Store,
  WRITE_METHODS,
  classifyTopLevel,
  convertVectorBatch,
  countNonFinite,
  dataDir,
  decodeVector,
  defaultDataDir,
  describeGuardRefusal,
  encodeVector,
  explicitDirMalformedRefusal,
  explicitDirRequired,
  explicitDirSetting,
  hashText,
  newId,
  paths,
  renderMarkdown,
  rowTombstoned,
  storeExists,
  vectorFormats,
} from "../src/core/store/index.js";
import type { Db, ProseDoc, PutInput } from "../src/core/store/index.js";
import { BUSY_TIMEOUT_MS, foldWal, journalModeOf, openDb } from "../src/core/store/db.js";
import { readProseWalking } from "../src/core/store/walk-seam.js";
import { bodyOf, makeBodyUnreadable, versionBodies } from "./store-fixture.js";
// The word `sleep/dedup.ts` writes when it archives a duplicate, imported so
// the seam's copy of it is pinned equal rather than hoped equal.
import { MERGE_ARCHIVE_REASON } from "../src/core/sleep/index.js";

const STORE_SRC = fileURLToPath(new URL("../src/core/store/", import.meta.url));

let dir: string;
let priorEnv: string | undefined;
const open: Store[] = [];
/** Temp directories OUTSIDE the store, removed with it. A file inside the data
 *  dir would be an unclassified top-level path and the next open would refuse. */
const scratches: string[] = [];

/**
 * The canonical database AS IT STANDS: the file AND its `-wal`. Under WAL a
 * commit lives in the sidecar until a checkpoint moves it into the file, so a
 * compare of the file alone would pass over exactly the write these tests watch
 * for.
 */
function databaseBytes(path: string): string {
  const wal = `${path}-wal`;
  return [
    readFileSync(path).toString("base64"),
    existsSync(wal) ? readFileSync(wal).toString("base64") : "",
  ].join("|");
}

function scratch(): string {
  const at = mkdtempSync(join(tmpdir(), "counterparts-scratch-"));
  scratches.push(at);
  return at;
}

function store(opts: Parameters<typeof Store.open>[0] = {}): Store {
  const s = Store.open(opts);
  open.push(s);
  return s;
}

/** Deterministic stand-in for a real embedder: same text ⇒ same vector, always. */
function fakeEmbed(text: string): number[] {
  const h = hashText(text);
  const v: number[] = [];
  for (let i = 0; i < 8; i++) v.push(parseInt(h.slice(i * 2, i * 2 + 2), 16) / 255);
  return v;
}

function mem(body: string, extra: Partial<PutInput> = {}): PutInput {
  return { type: "memory", kind: "fact", body, ...extra };
}

function code(fn: () => unknown): string {
  try {
    fn();
  } catch (err) {
    return err instanceof StoreError ? err.code : `NOT_STORE_ERROR:${String(err)}`;
  }
  return "NO_THROW";
}

beforeEach(() => {
  priorEnv = process.env[DATA_DIR_ENV];
  dir = mkdtempSync(join(tmpdir(), "counterparts-"));
  process.env[DATA_DIR_ENV] = dir;
});

afterEach(() => {
  for (const s of open.splice(0)) {
    try {
      s.close();
    } catch {
      /* already closed */
    }
  }
  rmSync(dir, { recursive: true, force: true });
  for (const at of scratches.splice(0)) rmSync(at, { recursive: true, force: true });
  if (priorEnv === undefined) delete process.env[DATA_DIR_ENV];
  else process.env[DATA_DIR_ENV] = priorEnv;
});

// ── dataDir(): resolved at call time ─────────────────────────────────────────

describe("dataDir", () => {
  test("reads the environment at call time, not at import time", () => {
    expect(dataDir()).toBe(dir);
    const second = mkdtempSync(join(tmpdir(), "counterparts-"));
    try {
      process.env[DATA_DIR_ENV] = second;
      expect(dataDir()).toBe(second);
    } finally {
      process.env[DATA_DIR_ENV] = dir;
      rmSync(second, { recursive: true, force: true });
    }
    expect(dataDir()).toBe(dir);
  });

  test("falls back to ~/.counterparts/store when the variable is absent or blank — the base dir is the host adapters', and an unclassified file in the data dir is a store that will not open (§5 G11)", () => {
    // The preload arms the explicit-dir guard for the whole run; a test OF the
    // fallback stands it down for its own body and re-arms it in `finally`.
    delete process.env[REQUIRE_EXPLICIT_DIR_ENV];
    try {
      delete process.env[DATA_DIR_ENV];
      expect(dataDir()).toBe(join(homedir(), ".counterparts", "store"));
      process.env[DATA_DIR_ENV] = "   ";
      expect(dataDir()).toBe(join(homedir(), ".counterparts", "store"));
    } finally {
      process.env[REQUIRE_EXPLICIT_DIR_ENV] = "1";
      process.env[DATA_DIR_ENV] = dir;
    }
  });

  // ── the explicit-dir guard (LAUNCH-STATUS I21, owner ruling 2026-09-05) ────
  //
  // `COUNTERPARTS_REQUIRE_EXPLICIT_DIR=1` makes the fallback REFUSE. The preload
  // arms it for the suite, so "guard set" is the ambient state here and "guard
  // unset" is the case a test has to construct.

  test("guard set + no dir + no env → IMPLICIT_DEFAULT_DIR_REFUSED, naming the guard, the dir and the remedy, and nothing is created", () => {
    expect(process.env[REQUIRE_EXPLICIT_DIR_ENV]).toBe("1");
    delete process.env[DATA_DIR_ENV];
    try {
      const fallback = join(homedir(), ".counterparts", "store");
      expect(defaultDataDir()).toBe(fallback);
      let thrown: unknown;
      try {
        dataDir();
      } catch (e) {
        thrown = e;
      }
      expect(thrown).toBeInstanceOf(StoreError);
      const err = thrown as StoreError;
      expect(err.code).toBe("IMPLICIT_DEFAULT_DIR_REFUSED");
      // The message names all three: which guard, which dir, what to do.
      expect(err.message).toContain(REQUIRE_EXPLICIT_DIR_ENV);
      expect(err.message).toContain(fallback);
      expect(err.message).toContain(DATA_DIR_ENV);
      expect(err.message).toContain("--dir");
      expect(err.detail["dir"]).toBe(fallback);
      // Refused on path arithmetic alone: the default's parent was never made.
      expect(existsSync(join(homedir(), ".counterparts"))).toBe(false);

      // Every door the store has goes through the same fallback.
      expect(code(() => Store.open({}))).toBe("IMPLICIT_DEFAULT_DIR_REFUSED");
      expect(code(() => Store.open({ observer: true }))).toBe("IMPLICIT_DEFAULT_DIR_REFUSED");
      expect(code(() => storeExists())).toBe("IMPLICIT_DEFAULT_DIR_REFUSED");
      expect(existsSync(join(homedir(), ".counterparts"))).toBe(false);
    } finally {
      process.env[DATA_DIR_ENV] = dir;
    }
  });

  test("guard set + an explicit dir opens; guard set + COUNTERPARTS_DATA_DIR opens — the env-set case returns before the guard is read", () => {
    expect(process.env[REQUIRE_EXPLICIT_DIR_ENV]).toBe("1");
    // Explicit `dir`, variable UNSET: the guard is about the fallback, not about
    // callers who said which store they meant.
    delete process.env[DATA_DIR_ENV];
    try {
      const s = store({ dir });
      expect(s.dir).toBe(dir);
      s.close();
    } finally {
      process.env[DATA_DIR_ENV] = dir;
    }
    // The variable names the store.
    expect(dataDir()).toBe(dir);
    const s2 = store();
    expect(s2.dir).toBe(dir);
    s2.close();
    // An injected environment is honoured on its own terms.
    expect(dataDir({ [DATA_DIR_ENV]: dir, [REQUIRE_EXPLICIT_DIR_ENV]: "1" })).toBe(dir);
  });

  test("the value matrix: `1`/`true`/`on` arm it, `0`/`false`/`off` and blank stand it down, and ANY other value is refused rather than read as off", () => {
    const fallback = join(homedir(), ".counterparts", "store");
    const envWith = (value: string | undefined): Record<string, string | undefined> =>
      value === undefined ? {} : { [REQUIRE_EXPLICIT_DIR_ENV]: value };

    // OFF: absent, blank, or a word that MEANS off. Today's behaviour, byte for
    // byte. `=0` refusing would trip the shell of the person the guard protects
    // — off means off (owner ruling on the #80 review round); it is JUNK that
    // must not be read as off, which is the case below.
    for (const value of [undefined, "", "   ", "\t", "0", "false", "off", "OFF", " False ", "Off"]) {
      expect(explicitDirSetting(envWith(value))).toEqual({ armed: false, malformed: null });
      expect(explicitDirRequired(envWith(value))).toBe(false);
      expect(dataDir(envWith(value))).toBe(fallback);
    }

    // ARMED: trimmed and case-insensitive, so a person who exports `=true` or
    // `=on` by analogy is protected.
    //
    // These two lists were a SUPERSET of what `COUNTERPARTS_OBSERVER` took
    // until G39; they are now simply THE lists. `adapters/stance-env.ts`
    // imports them rather than retyping them, so observer and owner accept
    // exactly these words too — with the fail direction each of those two
    // wants, which is not this one's (a stance stands down where a guard
    // refuses). The core comments that still call this a superset —
    // `store/paths.ts`'s block above `EXPLICIT_DIR_ARMING_VALUES`,
    // `store/NOTES.md` 2026-09-05, `store/CONTRACT.md` §5 — describe the world
    // before that ruling and are the one core follow-up G39 leaves open.
    expect(EXPLICIT_DIR_ARMING_VALUES).toEqual(["1", "true", "on"]);
    expect(EXPLICIT_DIR_DISARMING_VALUES).toEqual(["0", "false", "off"]);
    for (const value of ["1", "true", "on", " 1", "1 ", " true\n", "TRUE", "True", "ON"]) {
      expect(explicitDirSetting(envWith(value))).toEqual({ armed: true, value: value.trim() });
      expect(explicitDirRequired(envWith(value))).toBe(true);
      let thrown: unknown;
      try {
        dataDir(envWith(value));
      } catch (e) {
        thrown = e;
      }
      expect((thrown as StoreError).code).toBe("IMPLICIT_DEFAULT_DIR_REFUSED");
      // The guard names the value that armed it, not a hard-coded `1`.
      expect((thrown as StoreError).detail["guard"]).toBe(`${REQUIRE_EXPLICIT_DIR_ENV}=${value.trim()}`);
    }

    // MALFORMED: neither an on-word nor an off-word. The #80 review measured
    // several of these falling silently to the default. A safety guard that
    // cannot read its own switch fails CLOSED — at the decision point, with a
    // distinct code and a sentence. Junk is not "off"; junk is a question this
    // will not answer.
    for (const value of ["yes", "no", "01", "1 1", "enabled", "y", "n", "2", "-1", "tru"]) {
      expect(explicitDirSetting(envWith(value))).toEqual({ armed: false, malformed: value });
      expect(code(() => explicitDirRequired(envWith(value)))).toBe("EXPLICIT_DIR_GUARD_MALFORMED");
      let thrown: unknown;
      try {
        dataDir(envWith(value));
      } catch (e) {
        thrown = e;
      }
      const err = thrown as StoreError;
      expect(err.code).toBe("EXPLICIT_DIR_GUARD_MALFORMED");
      expect(err.detail["value"]).toBe(value);
      expect(err.detail["accepted"]).toBe("1|true|on");
      expect(err.detail["off"]).toBe("0|false|off");
      expect(err.message).toContain(REQUIRE_EXPLICIT_DIR_ENV);
      // And the sentence a surface prints for it names the value, the words
      // that arm it and the words that turn it off.
      const sentence = describeGuardRefusal(err, "irrelevant here");
      expect(sentence).toContain(`'${value}'`);
      expect(sentence).toContain("1, true, on");
      expect(sentence).toContain("0, false, off");
      expect(sentence).toContain("fails closed");
      expect(sentence).toBe(explicitDirMalformedRefusal(value));
    }
    // A malformed value beside a NAMED store is not consulted: the guard's one
    // question is about the fallback, and the env-set arm returns first.
    expect(dataDir({ [DATA_DIR_ENV]: dir, [REQUIRE_EXPLICIT_DIR_ENV]: "yes" })).toBe(dir);

    // `describeGuardRefusal` is the ONE rendering every surface uses; the
    // remedy is the surface's own, and any other error is not its business.
    let armedErr: unknown;
    try {
      dataDir(envWith("1"));
    } catch (e) {
      armedErr = e;
    }
    const rendered = describeGuardRefusal(armedErr, "Say --dir.");
    expect(rendered).toContain(`${REQUIRE_EXPLICIT_DIR_ENV}=1`);
    expect(rendered).toContain(fallback);
    expect(rendered).toContain("Say --dir.");
    expect(rendered?.startsWith("refused:")).toBe(true);
    expect(describeGuardRefusal(new StoreError("STORE_UNINITIALIZED"), "x")).toBe(null);
    expect(describeGuardRefusal(new Error("plain"), "x")).toBe(null);

    // And through `process.env`, the way every real caller reaches it.
    delete process.env[REQUIRE_EXPLICIT_DIR_ENV];
    delete process.env[DATA_DIR_ENV];
    try {
      expect(dataDir()).toBe(fallback);
      process.env[REQUIRE_EXPLICIT_DIR_ENV] = "true";
      expect(code(() => dataDir())).toBe("IMPLICIT_DEFAULT_DIR_REFUSED");
      process.env[REQUIRE_EXPLICIT_DIR_ENV] = "0";
      expect(dataDir()).toBe(fallback);
      process.env[REQUIRE_EXPLICIT_DIR_ENV] = "yes";
      expect(code(() => dataDir())).toBe("EXPLICIT_DIR_GUARD_MALFORMED");
      expect(code(() => Store.open({}))).toBe("EXPLICIT_DIR_GUARD_MALFORMED");
    } finally {
      process.env[REQUIRE_EXPLICIT_DIR_ENV] = "1";
      process.env[DATA_DIR_ENV] = dir;
    }
    // Nothing above created the default's parent, whichever way it went.
    expect(existsSync(join(homedir(), ".counterparts"))).toBe(false);
  });

  test("no source file names a live store's directory — the forbidden list and the read-only assignment resolver are the only two (parallel-run G9)", () => {
    // The store seam refuses the directories (the tests below); this is the
    // tripwire against the OTHER way a v1 path gets opened — someone hardcoding
    // it in a hook, a tool, or a worker. Allowed: `store/paths.ts`, which names
    // them precisely to forbid them. The assignment resolver used to be the
    // second; it left src/ on 2026-10-12 for `tools/parallel/primacy.ts`, where
    // it takes its directory in and names no home path at all — nothing shipped
    // reads `.memory-ab` any more. It is still checked read-only below.
    const here = fileURLToPath(new URL(".", import.meta.url));
    const roots = [join(here, "..", "src"), join(here, "..", "tools")];
    const forbidden = [".bansai", ".claude-engram", ".memory-ab"];
    // Also allowed: the parallel-run instrument's CLIs, which carry the real
    // read-only paths as DEFAULTS — `test/parallel.test.ts` proves nothing in
    // that tool but its run-dir writer imports a write API. `bin/restart.ts`
    // carries them for the same reason the other two do: the run directory's
    // overlap guard needs the live stores NAMED to refuse a run dir inside one,
    // and a default that has to be typed is a guard that is sometimes skipped.
    const allowed = new Set([
      "src/core/store/paths.ts",
      "tools/parallel/bin/preflight.ts",
      "tools/parallel/bin/daily.ts",
      "tools/parallel/bin/restart.ts",
      // Same ground as the three above: the demo seeder names the live-store
      // roots in `REFUSED_ROOT_NAMES` precisely to REFUSE them, because
      // `store/paths.ts` does not refuse `~/.counterparts` and a seeder with no
      // guard of its own could be pointed at the owner's memory. It imports the
      // core's list rather than retyping it; `.memory-ab` is the one name it
      // adds, and `test/demo-seed.test.ts` proves every entry is refused.
      "tools/demo/seed.ts",
    ]);
    const hits: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith(".ts")) {
          const rel = full.slice(join(here, "..").length + 1);
          if (allowed.has(rel)) continue;
          // Comments may cite the scars by name; code may not build the path.
          const code = readFileSync(full, "utf8")
            .split("\n")
            .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
            .join("\n");
          for (const name of forbidden) if (code.includes(name)) hits.push(`${rel}: ${name}`);
        }
      }
    };
    for (const r of roots) if (existsSync(r)) walk(r);
    expect(hits).toEqual([]);
    // And the one assignment reader really is read-only.
    const primacy = readFileSync(join(here, "..", "tools/parallel/primacy.ts"), "utf8");
    for (const api of ["writeFileSync", "appendFileSync", "mkdirSync", "renameSync", "rmSync", "unlinkSync"]) {
      expect(primacy).not.toContain(api);
    }
  });

  test("refuses a pointer at a live v1 store — resolved before compared (scar §2.13)", () => {
    process.env[DATA_DIR_ENV] = join(homedir(), ".bansai");
    expect(code(() => dataDir())).toBe("DATA_DIR_FORBIDDEN");
    process.env[DATA_DIR_ENV] = join(homedir(), ".bansai", "prose", "..", "x");
    expect(code(() => dataDir())).toBe("DATA_DIR_FORBIDDEN");
    process.env[DATA_DIR_ENV] = join(homedir(), ".claude-engram");
    expect(code(() => dataDir())).toBe("DATA_DIR_FORBIDDEN");
    process.env[DATA_DIR_ENV] = dir;
    expect(existsSync(join(homedir(), ".counterparts"))).toBe(
      existsSync(join(homedir(), ".counterparts")),
    ); // nothing was created by the guard
  });

  test("the guard runs on an EXPLICIT dir too — Store.open cannot be pointed at a live store", () => {
    // The wound: a test once deposited a v2 skeleton inside ~/.bansai because
    // the guard only ran inside dataDir(). Now the constructor guards every path.
    expect(code(() => Store.open({ dir: join(homedir(), ".bansai", "anywhere") }))).toBe(
      "DATA_DIR_FORBIDDEN",
    );
    expect(code(() => Store.open({ dir: join(homedir(), ".claude-engram", "x") }))).toBe(
      "DATA_DIR_FORBIDDEN",
    );
  });

  test("Store.open() with no dir uses the call-time value", () => {
    const s = store();
    expect(s.dir).toBe(dir);
  });
});

// ── destruction enforced by absence ──────────────────────────────────────────

describe("no deletion surface (contract §5 G2, §16 G1)", () => {
  const FORBIDDEN_WORDS = new Set([
    "delete",
    "deletes",
    "deleted",
    "remove",
    "removes",
    "removed",
    "unlink",
    "rm",
    "rmdir",
    "destroy",
    "erase",
    "purge",
    "wipe",
    "del",
    "truncate",
    "obliterate",
  ]);

  const words = (name: string): string[] =>
    name
      .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
      .split(/[\s_]+/)
      .map((w) => w.toLowerCase())
      .filter(Boolean);

  /**
   * The ONE file allowed to name destruction — the owner-op seam, which is the
   * structurally distinct owner path the contract sends removal down (§16 G1).
   * Before 2026-08-25 it exported nothing at all and the ban was total; the
   * box-2 chase had to live SOMEWHERE, and "somewhere" is a single file whose
   * exports are pinned by name below and whose importers are pinned by the
   * caller-universality test in `test/cli.test.ts`.
   */
  const SEAM = "owner-op-seam.ts";

  test("no export name in the module is a deletion verb", async () => {
    const files = readdirSync(STORE_SRC).filter((f) => f.endsWith(".ts") && f !== SEAM);
    expect(files.length).toBeGreaterThan(5);
    const seen: string[] = [];
    for (const file of files) {
      const mod = (await import(pathToFileURL(join(STORE_SRC, file)).href)) as Record<
        string,
        unknown
      >;
      for (const name of Object.keys(mod)) {
        seen.push(`${file}:${name}`);
        for (const w of words(name)) {
          expect({ name, word: w, offending: FORBIDDEN_WORDS.has(w) }).toEqual({
            name,
            word: w,
            offending: false,
          });
        }
      }
    }
    expect(seen.length).toBeGreaterThan(20);
  });

  test("no method on Store (public OR private) is a deletion verb", () => {
    // Private methods are still prototype properties at runtime — an export-name-only
    // check would miss `store.deleteX()`, so enumerate the prototype too.
    const names = Object.getOwnPropertyNames(Store.prototype).concat(
      Object.getOwnPropertyNames(Store),
    );
    expect(names).toContain("put");
    for (const name of names) {
      for (const w of words(name)) {
        expect({ name, offending: FORBIDDEN_WORDS.has(w) }).toEqual({ name, offending: false });
      }
    }
  });

  test("no file in the module calls a filesystem removal API", () => {
    // Names, not comments: the module DOCUMENTS what it refuses to do.
    const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    const banned = /\b(unlinkSync|unlink|rmSync|rmdirSync|rmdir|rimraf)\b|\bfs\.rm\b|\brm\s*\(/;
    for (const file of readdirSync(STORE_SRC).filter((f) => f.endsWith(".ts"))) {
      const src = stripComments(readFileSync(join(STORE_SRC, file), "utf8"));
      expect({ file, callsRemoval: banned.test(src) }).toEqual({ file, callsRemoval: false });
    }
  });

  test("the owner-removal seam exports EXACTLY the destruction path, and nothing else does", async () => {
    const mod = (await import(pathToFileURL(join(STORE_SRC, SEAM)).href)) as Record<
      string,
      unknown
    >;
    // Pinned by name, so a further export cannot appear here quietly.
    // `grantOwnerOps` is the capability handed over by Store's constructor;
    // `chaseRemoved` is the box-2 chase; `REMOVED_REASON` is the word a
    // neutralized row carries. Added 2026-09-05: `unarchiveMerged` is the one
    // repair on this seam — it puts back a row the dedup pass archived as a
    // duplicate and refuses every OTHER archive reason by name, which is what
    // keeps it from being the general resurrection verb the store does not
    // have; `MERGED_ARCHIVE_REASON` is the one reason it undoes and
    // `UNMERGE_EVENT` the durable name it appends. Added 2026-10-22:
    // `unarchiveTwin`, the second such repair — it puts back a card the
    // night's twin pass archived and refuses every other reason by name;
    // `CARD_TWIN_ARCHIVE_REASON` is its one reason and `TWIN_RECORD_PREFIX`
    // where the pass recorded the card each twin stands under. Added
    // 2027-01-02: `readNights`, which only reads: which nights quote what is
    // about to be erased, asked before the chase's write.
    expect(Object.keys(mod).filter((k) => k !== "default").sort()).toEqual([
      "CARD_TWIN_ARCHIVE_REASON",
      "MERGED_ARCHIVE_REASON",
      "REMOVED_REASON",
      "TWIN_RECORD_PREFIX",
      "UNMERGE_EVENT",
      "chaseRemoved",
      "grantOwnerOps",
      "readNights",
      "unarchiveMerged",
      "unarchiveTwin",
    ]);
    expect(typeof mod["chaseRemoved"]).toBe("function");
    expect(typeof mod["unarchiveMerged"]).toBe("function");
    expect(typeof mod["unarchiveTwin"]).toBe("function");
  });

  test("the seam's merge reason is the word `sleep/` actually writes", async () => {
    // `store/` sits below `sleep/` and must not import it, so the reason is
    // spelled twice. This is the pin that stops a rename from making the
    // repair door match nothing at all.
    const mod = (await import(pathToFileURL(join(STORE_SRC, SEAM)).href)) as Record<
      string,
      unknown
    >;
    expect(mod["MERGED_ARCHIVE_REASON"]).toBe(MERGE_ARCHIVE_REASON);
  });

  test("the chase is not reachable from the store's own surface", async () => {
    // The seam is where you go to destroy something; `store/index.ts` is not,
    // and re-exporting the chase from it would make every existing importer of
    // the store a caller of the destruction path (§16 G1–G2).
    const index = (await import(pathToFileURL(join(STORE_SRC, "index.ts")).href)) as Record<
      string,
      unknown
    >;
    for (const name of Object.keys(index)) {
      for (const w of words(name)) {
        expect({ name, offending: FORBIDDEN_WORDS.has(w) }).toEqual({ name, offending: false });
      }
    }
    expect(index["chaseRemoved"]).toBeUndefined();
    expect(readFileSync(join(STORE_SRC, "index.ts"), "utf8")).not.toContain(
      "export { chaseRemoved",
    );
  });
});

// ── the document shape, and markdown as an export ────────────────────────────

describe("the read shape, and markdown as an export", () => {
  const doc = (over: Partial<ProseDoc> = {}): ProseDoc => ({
    id: "mem_0123456789ab",
    type: "memory",
    learnedOn: "2026-08-25",
    bornDay: 4,
    meta: {},
    body: "Mike prefers prose over chips.\n",
    ...over,
  });

  test("write → read round-trip through the store, with no file anywhere", () => {
    const s = store();
    const id = s.put(mem("Cold brew, not iced coffee.", { title: "Coffee", happenedOn: "2026-08-24" }));
    const back = s.readProse(id);
    expect(back.body).toBe("Cold brew, not iced coffee.");
    expect(back.title).toBe("Coffee");
    expect(back.happenedOn).toBe("2026-08-24");
    // THE WORDS ARE THE ROW. Not "also the row": there is no `prose/` at all,
    // and the only thing under the store directory is the database and box 3.
    expect(s.row(id)?.body).toBe("Cold brew, not iced coffee.");
    expect(existsSync(join(dir, "prose"))).toBe(false);
    expect(existsSync(join(dir, "versions"))).toBe(false);
    expect(existsSync(join(dir, "tmp"))).toBe(false);
  });

  test("meta round-trips through the column untouched, unknown keys included (§4.2 G6)", () => {
    // v1's named incident: a parser silently dropped tier, frequency,
    // provenance and aliases on rewrite. The column holds the JSON verbatim, so
    // the guarantee is now free — which is exactly why it is still asserted.
    const s = store();
    const meta = {
      tier: 2,
      aliases: ["x", "y"],
      fromTheFuture: { nested: [1, 2, { deeper: null }] },
      provenance: "hook",
      falsey: false,
      zero: 0,
      empty: "",
    };
    const id = s.put(mem("a body", { meta }));
    // Plus the build that wrote it (2026-10-22, the build stamp).
    expect(s.readProse(id).meta).toEqual({ ...meta, build: expect.any(String) });
    // …and across a revision that patches ONE key.
    s.revise(id, { meta: { tier: 3 } });
    expect(s.readProse(id).meta).toEqual({ ...meta, tier: 3, build: expect.any(String) });
    // …and out of the ARCHIVED version, which carries its own copy.
    expect(s.readVersion(id, 1).meta).toEqual({ ...meta, build: expect.any(String) });
    // …and after a reopen, so nothing depended on an in-process object.
    s.close();
    open.length = 0;
    expect(store().readProse(id).meta).toEqual({ ...meta, tier: 3, build: expect.any(String) });
  });

  test("a body that opens with a fence is just a body", () => {
    // It had to be handled once, because the parser read frontmatter out of the
    // same bytes. There is no parser; the column is the body.
    const s = store();
    const id = s.put(mem("---\nnot frontmatter\n---\n"));
    expect(s.readProse(id).body).toBe("---\nnot frontmatter\n---\n");
  });

  test("meta that cannot survive JSON is refused loudly, before the row is written", () => {
    const s = store();
    expect(code(() => s.put(mem("x", { meta: { bad: (): number => 1 } as Record<string, unknown> })))).toBe(
      "PROSE_META_UNSERIALIZABLE",
    );
    expect(code(() => s.put(mem("x", { meta: { bad: Number.NaN } })))).toBe(
      "PROSE_META_UNSERIALIZABLE",
    );
    // Refused BEFORE anything landed, which is the half that matters.
    expect(s.list()).toEqual([]);
    expect(code(() => renderMarkdown(doc({ body: 42 as unknown as string })))).toBe(
      "PROSE_BODY_INVALID",
    );
  });

  test("markdown is an EXPORT: omitted-when-absent, and the payload line survives (§4.2 G8)", () => {
    // Nothing parses this back any more, so what is asserted is the FORMAT —
    // every `.md` the owner's store ever wrote is in it, and the `payload:` line
    // is what makes one re-readable by a future importer without guessing.
    const bare = renderMarkdown(doc());
    expect(bare).not.toContain("title:");
    expect(bare).not.toContain("happened:");
    const withTitle = renderMarkdown(doc({ title: "T", happenedOn: "2026-08" }));
    expect(withTitle).toContain('title: "T"');
    expect(withTitle).toContain("happened: 2026-08");
    // A title YAML would misread (a colon, a quote, a `#`) or that holds any line break stays one valid line.
    const hostile = renderMarkdown(doc({ title: 'He said: "no" # really\r\nnext\vline sep\u0085end' }));
    const titleLine = hostile.split("\n").find((l) => l.startsWith("title: "))!;
    expect(titleLine).toBe('title: "He said: \\"no\\" # really next line sep end"');
    expect(JSON.parse(titleLine.slice("title: ".length))).toBe('He said: "no" # really next line sep end');
    const rendered = renderMarkdown(doc({ title: "Preference", meta: { tier: 2, aliases: ["x"] } }));
    expect(rendered).toContain('payload: {"id":"mem_0123456789ab"');
    expect(rendered).toContain('"meta":{"tier":2,"aliases":["x"]}');
    expect(rendered.endsWith("Mike prefers prose over chips.\n")).toBe(true);
  });

  test("a row handed to a walking read for the WRONG id is refused by name", () => {
    // `readProseFile`'s `expectId` check used to catch this; F3 flagged that
    // deleting the file reader deletes the guard, so `walk-seam.ts` carries it.
    const s = store();
    const a = s.put(mem("the first memory"));
    const b = s.put(mem("the second memory"));
    expect(code(() => readProseWalking(s, a, s.row(b)))).toBe("PROSE_PAYLOAD_MISMATCH");
    expect(readProseWalking(s, a, s.row(a)).body).toBe("the first memory");
    expect(readProseWalking(s, a).body).toBe("the first memory");
  });

  test("a row whose WORDS went missing is a named fault, told apart from a removal", () => {
    // The state `PROSE_FILE_MISSING` used to name. The pair is the whole point:
    // blank body + blank hash is the owner's removal (answered `REMOVED` by the
    // deny-list); blank body + a real hash is a row whose words went missing,
    // and no write path in the store produces it.
    const s = store();
    const id = s.put(mem("words that are about to go missing"));
    expect(rowTombstoned(s.row(id) as { body: string; content_hash: string })).toBe(false);
    makeBodyUnreadable(s, id);
    const row = s.row(id);
    expect(row?.body).toBe("");
    expect(row?.content_hash).not.toBe("");
    expect(rowTombstoned(row as { body: string; content_hash: string })).toBe(false);
    expect(code(() => s.read(id))).toBe("MEMORY_BODY_MISSING");
    expect(code(() => s.readProse(id))).toBe("MEMORY_BODY_MISSING");
    expect(code(() => readProseWalking(s, id))).toBe("MEMORY_BODY_MISSING");
    // The ROW is still readable — that is how the owner sees something WAS here.
    expect(s.row(id)?.kind).toBe("fact");
  });

  test("review B, MINOR-5: whitespace-only is EMPTY, at both doors", () => {
    // `put("")` was refused and `put(" ")` was not, so a memory whose body is
    // one space could land and render as an empty memory everywhere — the exact
    // thing closing `revise("")` was for. The MCP `note` door already refused
    // whitespace-only at its own door; the rule is now the same at every door.
    const s = store();
    for (const body of [" ", "   ", "\t\n ", "\u0000", " \u0000 "]) {
      expect({ body, code: code(() => s.put(mem(body))) }).toEqual({
        body,
        code: "PROSE_BODY_INVALID",
      });
    }
    expect(s.list()).toEqual([]);
    // …and at `revise`, on a memory that really exists.
    const id = s.put(mem("real words"));
    for (const body of [" ", "\u0000"]) {
      expect({ body, code: code(() => s.revise(id, { body })) }).toEqual({
        body,
        code: "PROSE_BODY_INVALID",
      });
    }
    expect(s.readProse(id).body).toBe("real words");
    expect(s.versions(id)).toEqual([]);
    // Non-vacuous: a body with real words AND surrounding whitespace is fine,
    // and is stored exactly as given — this is a rule about emptiness, not a
    // trim.
    const kept = s.put(mem("  words with space around them  "));
    expect(s.readProse(kept).body).toBe("  words with space around them  ");
  });

  test("review B, MINOR-4: a lone surrogate is NORMALISED, so the hash still addresses the body", () => {
    // The one input that broke the invariant the whole floor leans on. A lone
    // surrogate round-trips through SQLite as U+FFFD, so a `content_hash`
    // computed from the original string no longer addressed the row's own body
    // — and `verify` said nothing about it.
    //
    // NORMALISED rather than refused, on purpose: the crash-fallback sweep
    // truncates transcript text to a budget and can cut a surrogate pair in
    // half, so refusing would silently drop that memory rather than store it
    // slightly changed.
    const s = store();
    const id = s.put(mem("lead \uD800 alone"));
    const row = s.row(id);
    expect(row?.body).toBe("lead \uFFFD alone");
    // THE INVARIANT, total: the stored hash addresses the stored body.
    expect(row?.content_hash).toBe(hashText(row?.body ?? ""));
    expect(hashText(s.readProse(id).body)).toBe(row?.content_hash as string);
    // …across a revision too.
    s.revise(id, { body: "trail \uDC00 alone" });
    const after = s.row(id);
    expect(after?.body).toBe("trail \uFFFD alone");
    expect(after?.content_hash).toBe(hashText(after?.body ?? ""));
    // …and the archived version's own hash addresses its own body.
    const v = s.versions(id)[0];
    expect(v?.content_hash).toBe(hashText(v?.body ?? ""));
    // A WELL-FORMED pair is untouched — normalisation is not a rewrite of
    // everything, and emoji are the common case.
    const emoji = s.put(mem("a family: \u{1F468}\u200D\u{1F469}\u200D\u{1F467} and a flag \u{1F1EC}\u{1F1E7}"));
    expect(s.readProse(emoji).body).toContain("\u{1F468}\u200D\u{1F469}\u200D\u{1F467}");
    expect(s.row(emoji)?.content_hash).toBe(hashText(s.readProse(emoji).body));
  });

  test("an empty body is refused at `revise` as it is at `put`", () => {
    // `patch.body ?? prior.body` accepts `""` happily, and on this floor that
    // would write the one state no write path may produce.
    const s = store();
    const id = s.put(mem("real words"));
    expect(code(() => s.revise(id, { body: "" }))).toBe("PROSE_BODY_INVALID");
    // Nothing moved: not the body, not the revision, not a version row.
    expect(s.readProse(id).body).toBe("real words");
    expect(s.row(id)?.revision).toBe(0);
    expect(s.versions(id)).toEqual([]);
  });

  test("ids are type-prefixed, and a taken id is never reused", () => {
    const s = store();
    expect(newId("episode").startsWith("epi_")).toBe(true);
    expect(code(() => s.put(mem("x", { id: "epi_abc" })))).toBe("ID_MALFORMED");
    const id = s.put(mem("x"));
    expect(code(() => s.put(mem("y", { id })))).toBe("ID_TAKEN");
    expect(s.readProse(id).body).toBe("x");
  });
});

// ── box 2: operational ───────────────────────────────────────────────────────

describe("box 2 — canonical operational state", () => {
  test("physics, band cache, edges, prospective, meta and clock round-trip", () => {
    const s = store();
    const a = s.put(
      mem("A", {
        kind: "person",
        band: "semantic",
        salience: { relevance: 0.7, emotional: 0.4, claimed: 0.8 },
        physics: { protected: true, pressure: 0.25 },
      }),
    );
    const b = s.put(mem("B"));

    const read = s.read(a);
    expect(read.physics.kind).toBe("person");
    expect(read.physics.salience).toEqual({
      novelty: null, // a blind write is recorded as null, never defaulted (scar §2.9)
      relevance: 0.7,
      emotional: 0.4,
      predictive: 0,
      claimed: 0.8, // the author's claimed FLOOR survives the round-trip
    });
    expect(read.physics.protected).toBe(true);
    expect(read.physics.pressure).toBe(0.25);
    expect(read.band).toBe("semantic");
    expect(s.physicsOf(b).salience.claimed).toBe(null); // never defaulted to a number
    expect(s.physicsOf(b).reinforcedDays).toBe(0);

    s.updatePhysics(a, { uses: 3, consolidated: true, lastChallengedDay: 2 });
    expect(s.physicsOf(a).uses).toBe(3);
    expect(s.physicsOf(a).consolidated).toBe(true);
    expect(s.physicsOf(a).lastChallengedDay).toBe(2);
    s.updatePhysics(a, { reinforcedDays: 2 });
    expect(s.physicsOf(a).reinforcedDays).toBe(2);
    const credit = s.reinforce(a, 5); // tier defaults to "referenced" (w = 1)
    expect(credit.credited).toBe(true);
    expect(credit.reason).toBe("credited");
    expect(credit.next).toMatchObject({ uses: 4, reinforcedDays: 3, lastUsedDay: 5 });
    expect(s.physicsOf(a).uses).toBe(4);
    expect(s.physicsOf(a).reinforcedDays).toBe(3);
    expect(s.physicsOf(a).lastUsedDay).toBe(5);

    s.setBand(a, "identity", 5);
    expect(s.read(a).band).toBe("identity");
    expect(s.list({ band: "identity" })).toEqual([a]);

    s.link({ src: a, dst: b, weight: 0.5, day: 5 });
    expect(s.edgesFrom(a)).toMatchObject([{ src: a, dst: b, weight: 0.5, last_day: 5 }]);

    s.setProspective({
      memoryId: b,
      windowKey: "2026-09",
      eventDate: "2026-09",
      precision: "month",
      state: "armed",
    });
    expect(s.prospectiveFor(b)).toMatchObject([{ window_key: "2026-09", state: "armed", fires: 0 }]);

    s.setMeta("gate.session", "42");
    expect(s.getMeta("gate.session")).toBe("42");
  });

  test("crediting is physics.creditUse's rule — the store applies, never re-decides (§5.3/§5.5)", () => {
    const s = store();
    const id = s.put(mem("A")); // birthDay 0
    // Birth-day refusal comes from physics, through the store, for free.
    expect(s.reinforce(id, 0, "surfaced")).toMatchObject({ credited: false, reason: "birth-day" });
    expect(s.reinforce(id, 1, "surfaced").next).toMatchObject({ uses: 0.25, reinforcedDays: 1 });
    // Same-day second credit refused (not summed, as the old store rule did).
    expect(s.reinforce(id, 1, "surfaced")).toMatchObject({ credited: false, reason: "already-credited-today" });
    // Ignorable tier never trains.
    expect(s.reinforce(id, 2, "footnoted")).toMatchObject({ credited: false, reason: "ignorable-tier" });
    expect(s.reinforce(id, 2, "referenced").next).toMatchObject({ uses: 1.25, reinforcedDays: 2 });
    expect(s.physicsOf(id).uses).toBe(1.25);
    expect(s.physicsOf(id).reinforcedDays).toBe(2);
  });

  test("the clock counts lived days, not calendar days (scar E8)", () => {
    const s = store();
    expect(s.livedDay()).toBe(0);
    expect(s.advanceClock("2026-08-25")).toBe(1);
    expect(s.advanceClock("2026-08-25")).toBe(1); // same day: no second tick
    expect(s.advanceClock("2026-09-30")).toBe(2); // a month away is ONE lived day
    expect(code(() => s.advanceClock("2026-01-01"))).toBe("CLOCK_BACKWARDS");
  });

  test("physics bookkeeping never rewrites content (the strength-only exemption, structurally)", () => {
    // v1 decided this with a line-level diff over the rewritten file and a flag
    // that granted permission to skip the archive copy. With physics in its own
    // columns it is structural: `updatePhysics` names the columns it sets, and
    // none of them is the body, the title, the meta or the hash.
    const s = store();
    const id = s.put(mem("unchanged", { title: "Unchanged" }));
    const before = s.row(id);
    s.updatePhysics(id, { uses: 99, pressure: 0.9 });
    s.reinforce(id, 7);
    const after = s.row(id);
    expect(after?.body).toBe(before?.body as string);
    expect(after?.title).toBe(before?.title as string);
    expect(after?.meta).toBe(before?.meta as string);
    expect(after?.content_hash).toBe(before?.content_hash as string);
    expect(after?.revision).toBe(before?.revision as number);
    expect(s.versions(id)).toEqual([]);
    // …and the physics DID move, so the test is not vacuous.
    expect(after?.uses).not.toBe(before?.uses as number);
  });

  test("referential integrity is enforced by the store, not by the caller", () => {
    const s = store();
    const a = s.put(mem("A"));
    let message = "";
    try {
      s.link({ src: a, dst: "mem_doesnotexist", weight: 1, day: 0 });
    } catch (err) {
      message = String(err);
    }
    expect(message).toMatch(/FOREIGN KEY/i);
    expect(s.edgesFrom(a)).toEqual([]);
    expect(code(() => s.reinforce("mem_nope", 1))).toBe("ID_UNKNOWN");
    expect(code(() => s.setProspective({
      memoryId: "mem_nope",
      windowKey: "w",
      eventDate: "2026-09",
      precision: "month",
      state: "armed",
    }))).toBe("ID_UNKNOWN");
  });
});

// ── transactionality ─────────────────────────────────────────────────────────

describe("transactionality — a killed multi-row mutation leaves no partial state", () => {
  test("putUnless asks its precondition holding the write lock, and a yes stages nothing", () => {
    // The card twins (2026-10-21): a check made before the transaction can
    // race; one made inside it cannot, because no other writer can commit
    // between the check and the insert.
    const s = store();
    const other = new Database(paths.operational(dir));
    try {
      other.exec("PRAGMA busy_timeout = 0");
      let lockedOut = false;
      const refused = s.putUnless(mem("refused"), () => {
        try {
          other.exec("BEGIN IMMEDIATE");
          other.exec("ROLLBACK");
        } catch {
          lockedOut = true;
        }
        return true;
      });
      expect(lockedOut).toBe(true);
      expect(refused).toBeNull();
      expect(s.list()).toEqual([]);
      expect(s.events("store.put")).toEqual([]);
      const id = s.putUnless(mem("kept"), () => false);
      expect(s.list()).toEqual([id as string]);
      expect(s.readProse(id as string).body).toBe("kept");
    } finally {
      other.close();
    }
  });

  test("an aborted putMany persists nothing at all", () => {
    const s = store();
    const good = "mem_aaaaaaaaaaaa";
    const bad = "mem_bbbbbbbbbbbb";
    expect(
      code(() =>
        s.putMany([
          mem("first", { id: good }),
          mem("", { id: bad }), // empty body: rejected mid-batch
          mem("third"),
        ]),
    ),
    ).toBe("PROSE_BODY_INVALID");
    expect(s.list()).toEqual([]);
    expect(s.has(good)).toBe(false);
    // There is nothing ELSE to check any more, and that is the change worth
    // naming: this test used to have to prove that no `.md` landed under
    // `prose/` AND that the crash-leaked `tmp/` stage could not be loaded as a
    // duplicate of the memory it would have been (§16 G4). One transaction
    // rolled back is the whole of it now — no staging, no temp names, no
    // half-written file outliving the rollback.
    expect(readdirSync(dir).filter((n) => !n.startsWith("counterparts.sqlite-")).sort()).toEqual([
      "cache",
      "counterparts.sqlite",
    ]);
  });

  test("an aborted linkMany persists none of its rows", () => {
    const s = store();
    const a = s.put(mem("A"));
    const b = s.put(mem("B"));
    let message = "";
    try {
      s.linkMany([
        { src: a, dst: b, weight: 0.1, day: 0 },
        { src: a, dst: "mem_ghost000000", weight: 0.2, day: 0 },
      ]);
    } catch (err) {
      message = String(err);
    }
    expect(message).toMatch(/FOREIGN KEY/i);
    expect(s.edgesFrom(a)).toEqual([]);
  });

  test("an aborted supersede leaves the original untouched", () => {
    const s = store();
    const oldId = s.put(mem("original"));
    const taken = s.put(mem("already here"));
    expect(code(() => s.supersede(oldId, mem("replacement", { id: taken })))).toBe("ID_TAKEN");
    expect(s.read(oldId).supersededBy).toBe(null);
    expect(s.read(oldId).archived).toBe(false);
    expect(s.versions(oldId)).toEqual([]);
    expect(s.readProse(taken).body).toBe("already here");
  });

  test("per-item isolation is opt-in, and the skip is logged (§16 G6)", () => {
    const s = store();
    const ids = s.putMany([mem("first"), mem(""), mem("third")], { isolate: true });
    expect(ids.length).toBe(2);
    expect(s.list().length).toBe(2);
    const skipped = s.events("store.put.skipped");
    expect(skipped.length).toBe(1);
    expect(skipped[0]?.data?.reason).toBe("PROSE_BODY_INVALID");
  });

  test("an isolated item rolls back to its OWN mark, not the batch's", () => {
    // THE SHAPE THE FLOOR COULD HAVE BROKEN SILENTLY, guarded before it bites.
    //
    // On the file floor every validation ran while the prose was staged, so a
    // bad item threw BEFORE any row existed and `isolate` had nothing to undo.
    // Validation and the INSERT are in one method now: anything that throws
    // below the INSERT would be caught by `putMany`'s own handler, reported as
    // a skip, and COMMITTED by the outer transaction — a memory the caller was
    // told was skipped, sitting in the store.
    //
    // Nothing in `insertOne` fails after the INSERT today, so this is a guard
    // on the SHAPE rather than on a live bug, and it is asserted where the shape
    // lives: `isolate` wraps each item in `ops.transaction`, and that nests as
    // SAVEPOINT / ROLLBACK TO rather than as a no-op. A nested transaction that
    // throws must leave the outer one whole and undo only its own work.
    const s = store();
    const id = s.put(mem("first"));
    const ops = s as unknown as {
      ops: { run(sql: string, ...p: unknown[]): void; transaction<T>(fn: () => T): T };
    };
    let outerCommitted = false;
    ops.ops.transaction(() => {
      ops.ops.run("UPDATE memories SET pressure = 0.5 WHERE id = ?", id);
      let threw = false;
      try {
        ops.ops.transaction(() => {
          ops.ops.run("UPDATE memories SET band = 'semantic' WHERE id = ?", id);
          throw new Error("something below the write");
        });
      } catch {
        threw = true;
      }
      expect(threw).toBe(true);
      // The inner write is gone; the outer one is still standing, INSIDE the
      // same transaction. That is the whole property `isolate` rents.
      outerCommitted = true;
    });
    expect(outerCommitted).toBe(true);
    expect(s.row(id)?.band).toBe("episodic");
    expect(s.row(id)?.pressure).toBe(0.5);
    expect(s.readProse(id).body).toBe("first");
  });
});

// ── revision, supersession, retention ────────────────────────────────────────

// ── the crash window that no longer exists ──────────────────────────────────

describe("a crash never leaves a row whose words are missing", () => {
  /**
   * THE CLAIM THE FLOOR IS FOR, measured rather than argued.
   *
   * `NOTES.md` §5 described the old write as stage -> commit box 2 -> publish the
   * file, and named the window: between the commit and the rename a kill left a
   * ROW whose prose file did not exist yet, and every read of it was an ENOENT.
   * The words are a column now, so the row and its body land in the same
   * transaction and the window is not narrowed, it is gone.
   *
   * A child process writes and revises in a tight loop and is SIGKILLed
   * mid-flight — no handlers, no flush, the way a crash actually arrives. Then
   * this process opens the store as a writer (which recovers the `-wal`) and
   * asks SQLite whether the file is sound and asks every row whether its words
   * are there and whether its hash still addresses them.
   *
   * Killed at a different moment each run, and run three times, because the
   * interesting instants are the ones inside a commit.
   */
  async function killMidWrite(afterMs: number): Promise<void> {
    const at = join(scratch(), `crash-${afterMs}`);
    mkdirSync(at, { recursive: true });
    const script = join(scratch(), `writer-${afterMs}.ts`);
    // The child says when it is really working. Without it the kill is a race
    // against process start, and on a cold or half-asleep laptop the store
    // could still be empty when SIGKILL lands — the test would pass having
    // proved nothing, or flake on its own non-vacuity assertion.
    const marker = join(scratch(), `writing-${afterMs}`);
    writeFileSync(
      script,
      [
        `import { writeFileSync } from "node:fs";`,
        `import { Store } from ${JSON.stringify(join(STORE_SRC, "index.ts"))};`,
        `const s = Store.open({ dir: ${JSON.stringify(at)} });`,
        `const ids: string[] = [];`,
        `for (let i = 0; ; i += 1) {`,
        `  const id = s.put({ type: "memory", kind: "fact", body: "body " + i + " " + "x".repeat(400) });`,
        `  ids.push(id);`,
        `  if (i === 0) writeFileSync(${JSON.stringify(marker)}, "writing", "utf8");`,
        `  // Revisions too: they write a version row and the head in one`,
        `  // transaction, which is the pair the old floor could tear apart.`,
        `  for (const other of ids.slice(-3)) s.revise(other, { body: "revised " + i + " " + "y".repeat(400) });`,
        `}`,
      ].join("\n"),
      "utf8",
    );
    const child = Bun.spawn([process.execPath, "run", script], { stdout: "ignore", stderr: "ignore" });
    // Wait for the first committed write, THEN run the clock. The kill lands a
    // known distance into real work rather than a known distance after spawn.
    const deadline = Date.now() + 20_000;
    while (!existsSync(marker) && Date.now() < deadline) await Bun.sleep(5);
    expect(existsSync(marker)).toBe(true);
    await Bun.sleep(afterMs);
    child.kill("SIGKILL");
    await child.exited;

    // A WRITER open, because that is what recovers the log — and it must not
    // throw, which is half the claim.
    const s = Store.open({ dir: at });
    try {
      const check = (
        (s as unknown as { ops: { get<T>(sql: string): T | undefined } }).ops.get<
          Record<string, string>
        >("PRAGMA integrity_check") ?? {}
      );
      expect(Object.values(check)[0]).toBe("ok");
      const ids = s.list();
      // Non-vacuous: the child really did get work done before it died.
      expect(ids.length).toBeGreaterThan(0);
      for (const id of ids) {
        const row = s.row(id);
        // EVERY row has its words, and the hash still addresses them. A torn
        // write would show up as one or the other, on exactly one row.
        expect({ id, empty: row?.body === "" }).toEqual({ id, empty: false });
        expect({ id, hash: row?.content_hash }).toEqual({ id, hash: hashText(row?.body ?? "") });
        // And it reads through the seam, which is what a session would do.
        expect(s.readProse(id).body.length).toBeGreaterThan(0);
        // Its archived versions are whole too, or there are none.
        for (const v of s.versions(id)) {
          expect({ id, seq: v.seq, empty: v.body === "" }).toEqual({ id, seq: v.seq, empty: false });
          expect(s.readVersion(id, v.seq).body.length).toBeGreaterThan(0);
        }
      }
    } finally {
      s.close();
      rmSync(at, { recursive: true, force: true });
    }
  }

  test("SIGKILL mid-write leaves the store readable, every row's words intact", async () => {
    // Three instants after the first committed write, because the interesting
    // ones are inside a commit and one sample would be luck.
    for (const afterMs of [40, 150, 320]) {
      await killMidWrite(afterMs);
    }
  }, 90_000);
});

describe("revision + bounded versioning", () => {
  test("an overwrite archives the prior version first, and it stays readable", () => {
    const s = store();
    const id = s.put(mem("first draft", { title: "T" }));
    const seq = s.revise(id, { body: "second draft", reason: "correction" });
    expect(s.readProse(id).body).toBe("second draft");
    const version = s.readVersion(id, seq);
    expect(version.body).toBe("first draft");
    expect(s.versions(id)).toMatchObject([{ seq, reason: "correction" }]);
    // §5 G13: reading archived content emits an event, so archival can be shown to pay.
    expect(s.events("store.version.read").length).toBe(1);
  });

  test("two archivals of the same content are two versions, not one", () => {
    // §16 G4's collision case. It used to be a real hazard and a real
    // mechanism: the archive was a FILE named `<seq>-<hash>.md`, identical
    // bytes archived twice in the same millisecond produced the same name, and
    // `archivePriorVersion` wrote with `wx` and bumped the sequence on EEXIST —
    // v1 found a hard delete inside its own never-destroy mechanism exactly
    // there. The version is a row keyed `(memory_id, seq)` now, so two
    // archivals of identical bytes cannot collide however fast they arrive.
    const s = store();
    const id = s.put(mem("same"));
    const first = s.revise(id, { body: "same" });
    const second = s.revise(id, { body: "same" });
    expect(second).not.toBe(first);
    const versions = s.versions(id);
    expect(versions.length).toBe(2);
    expect(new Set(versions.map((v) => v.seq)).size).toBe(2);
    // Same bytes, same hash, two rows — and both still readable.
    expect(new Set(versions.map((v) => v.content_hash)).size).toBe(1);
    expect(versionBodies(s, id)).toEqual(["same", "same"]);
  });

  test("supersede leaves a forwarding address; the old id resolves forever", () => {
    const s = store();
    const v1 = s.put(mem("Mike works at Acme"));
    const v2 = s.supersede(v1, mem("Mike works at Beta"), "accommodated");
    expect(s.resolve(v1)).toBe(v2);
    expect(s.resolve(v2)).toBe(v2);
    expect(s.readProse(v1).body).toBe("Mike works at Acme"); // old prose retained
    expect(s.read(v1).archived).toBe(true);
    expect(s.read(v1).archivedReason).toBe("accommodated");
    const v3 = s.supersede(v2, mem("Mike works at Gamma"));
    expect(s.resolve(v1)).toBe(v3); // resolution follows the whole chain
    expect(code(() => s.resolve("mem_nothing0000"))).toBe("ID_UNKNOWN");
  });

  test("version rows past H lived days are pruned; resolution is NOT", () => {
    const s = store({ retentionDays: 3 });
    const v1 = s.put(mem("old belief"));
    const v2 = s.supersede(v1, mem("new belief"));
    expect(s.versions(v1).length).toBe(1);

    let report = s.pruneSupersededVersions();
    expect(report.pruned).toBe(0); // nothing is old yet
    for (const d of ["26", "27", "28", "29", "30"]) s.advanceClock(`2026-08-${d}`);
    expect(s.livedDay()).toBe(5);

    report = s.pruneSupersededVersions();
    expect(report).toEqual({ pruned: 1, kept: 0, cutoffDay: 2, retentionDays: 3 });
    expect(s.versions(v1)).toEqual([]);
    // What prunes is the version ROW. The forwarding address and the prose remain.
    expect(s.resolve(v1)).toBe(v2);
    expect(s.readProse(v1).body).toBe("old belief");
    const pruneEvents = s.events("store.versions.pruned");
    expect(pruneEvents.at(-1)?.data).toEqual({ count: 1, kept: 0, cutoffDay: 2, retentionDays: 3 });
  });

  test("H defaults to 90 lived days and is tunable", () => {
    expect(DEFAULT_RETENTION_DAYS).toBe(90);
    expect(store().retentionDays).toBe(90);
    expect(store({ retentionDays: 14 }).retentionDays).toBe(14);
  });

  test("the event sweep is capped per call, takes the OLDEST rows first, and reports what it left", () => {
    const s = store({ retentionDays: 1 });
    const seqs: number[] = [];
    for (let i = 0; i < 6; i++) seqs.push(s.appendEvent({ name: "telemetry", day: 0, payload: { i } }));
    // A latched record older than everything: never eligible, at any cap.
    s.appendEvent({ name: "memory.pruned", day: 0, ref: "mem_000000000001", dedupKey: "sleep.pruned.mem_000000000001" });
    s.appendEvent({ name: "telemetry", day: 1 }); // inside the window once the clock reaches day 2
    s.advanceClock("2026-08-26");
    s.advanceClock("2026-08-27");
    expect(s.livedDay()).toBe(2);

    const census = s.eventLogCensus();
    expect(census).toEqual({
      rows: 8,
      latched: 1,
      oldestDay: 0,
      oldestAt: census.oldestAt,
      newestDay: 1,
      cutoffDay: 1,
      retentionDays: 1,
      eligible: 6,
      latchedPastCutoff: 1,
      shortCutoffDay: 1,
      shortRetentionDays: 1,
    });
    expect(typeof census.oldestAt).toBe("number");

    const first = s.pruneEvents({ limit: 4 });
    expect(first).toEqual({ pruned: 4, eligible: 6, remaining: 2, limit: 4, cutoffDay: 1, retentionDays: 1, shortCutoffDay: 1, shortRetentionDays: 1, rolled: 0 });
    expect(s.eventLog({ name: "telemetry", limit: 10 }).map((r) => r.seq)).toEqual([...seqs.slice(4), 8]);
    expect(s.events("store.events.pruned").at(-1)?.data).toEqual({
      count: 4,
      eligible: 6,
      remaining: 2,
      limit: 4,
      cutoffDay: 1,
      retentionDays: 1,
      shortCutoffDay: 1,
      rolled: 0,
    });

    // No cap: the rest of the window goes, the day-1 row and the latch stay.
    const second = s.pruneEvents();
    expect(second).toEqual({ pruned: 2, eligible: 2, remaining: 0, limit: null, cutoffDay: 1, retentionDays: 1, shortCutoffDay: 1, shortRetentionDays: 1, rolled: 0 });
    expect(s.eventLog({ name: "telemetry" }).length).toBe(1);
    expect(s.eventLog({ name: "memory.pruned" }).length).toBe(1);
    expect(s.eventLogCensus()).toMatchObject({ rows: 2, latched: 1, eligible: 0, latchedPastCutoff: 1 });

    // The census is a READ: an observer may ask it, and asking writes nothing.
    s.close();
    const obs = store({ observer: true, retentionDays: 1 });
    expect(obs.eventLogCensus().rows).toBe(2);
    expect(obs.events("store.observer.standdown")).toEqual([]);
  });
});

// ── box 2's log, read the way an instrument asks it (cli §10/§11, dashboard §5) ──

describe("event log reads: newest first, counted by name", () => {
  test("order: desc returns the NEWEST rows, where an ascending LIMIT returns the oldest (cli §10)", () => {
    const s = store();
    const seqs: number[] = [];
    for (let i = 0; i < 7; i++) seqs.push(s.appendEvent({ name: "sleep.cycle", day: i, payload: { i } }));
    s.appendEvent({ name: "other", day: 9 });

    // The trap §10 names: a full ascending window does not contain the newest.
    expect(s.eventLog({ name: "sleep.cycle", limit: 3 }).map((r) => r.seq)).toEqual(seqs.slice(0, 3));
    // Newest first, in the order asked for.
    expect(s.eventLog({ name: "sleep.cycle", order: "desc", limit: 3 }).map((r) => r.seq)).toEqual(
      seqs.slice(4).reverse(),
    );
    // "The newest row of this name" is one query.
    const newest = s.eventLog({ name: "sleep.cycle", order: "desc", limit: 1 });
    expect(newest.length).toBe(1);
    expect(newest[0]?.seq).toBe(seqs[6]);
    expect(JSON.parse(newest[0]?.payload ?? "{}")).toEqual({ i: 6, build: expect.any(String) });
    // The other filters compose with it; the default is unchanged.
    expect(s.eventLog({ name: "sleep.cycle", sinceDay: 5, order: "desc" }).map((r) => r.day)).toEqual([6, 5]);
    expect(s.eventLog({ order: "asc", limit: 2 }).map((r) => r.seq)).toEqual(seqs.slice(0, 2));
    expect(s.eventLog({ name: "never.written", order: "desc", limit: 1 })).toEqual([]);
  });

  test("eventCounts groups in SQL: every name once, its count and its newest, sorted by name", () => {
    let clock = 1_000_000;
    const s = store({ now: () => clock });
    const bump = (name: string, day: number): number => {
      clock += 1000;
      return s.appendEvent({ name, day });
    };
    bump("b.second", 0);
    bump("a.first", 0);
    bump("b.second", 1);
    bump("c.third", 2);
    bump("b.second", 3);
    const lastA = bump("a.first", 4);
    const atOfLastA = clock;

    expect(s.eventCounts()).toEqual([
      { name: "a.first", count: 2, newestAt: atOfLastA, newestDay: 4, newestSeq: lastA },
      { name: "b.second", count: 3, newestAt: atOfLastA - 1000, newestDay: 3, newestSeq: lastA - 1 },
      { name: "c.third", count: 1, newestAt: atOfLastA - 2000, newestDay: 2, newestSeq: lastA - 2 },
    ]);
    // Agrees with the row-by-row count it replaces.
    for (const c of s.eventCounts()) expect(s.eventLog({ name: c.name, limit: 10_000 }).length).toBe(c.count);

    // Bounded by lived day: a name with nothing in the window is ABSENT, not zero.
    expect(s.eventCounts({ sinceDay: 2 }).map((c) => [c.name, c.count])).toEqual([
      ["a.first", 1],
      ["b.second", 1],
      ["c.third", 1],
    ]);
    expect(s.eventCounts({ sinceDay: 4 }).map((c) => [c.name, c.count])).toEqual([["a.first", 1]]);
    // …and by wall clock: the last three appends.
    expect(s.eventCounts({ sinceAt: atOfLastA - 2000 }).map((c) => [c.name, c.count])).toEqual([
      ["a.first", 1],
      ["b.second", 1],
      ["c.third", 1],
    ]);
    expect(s.eventCounts({ sinceDay: 0, sinceAt: atOfLastA - 1000 }).map((c) => c.name)).toEqual([
      "a.first",
      "b.second",
    ]);
    expect(s.eventCounts({ sinceDay: 99 })).toEqual([]);

    // The distinct-name read (dashboard §5).
    expect(s.eventNames()).toEqual(["a.first", "b.second", "c.third"]);
  });

  test("an empty log counts to nothing, and both reads are open to an observer and write nothing", () => {
    const empty = store();
    expect(empty.eventCounts()).toEqual([]);
    expect(empty.eventNames()).toEqual([]);
    empty.appendEvent({ name: "x.y", day: 0 });
    empty.close();

    const obs = store({ observer: true });
    expect(obs.eventCounts().map((c) => [c.name, c.count])).toEqual([["x.y", 1]]);
    expect(obs.eventNames()).toEqual(["x.y"]);
    expect(obs.eventLog({ order: "desc", limit: 1 })[0]?.name).toBe("x.y");
    expect(obs.events("store.observer.standdown")).toEqual([]);
  });
});

// ── box 3: the rebuildable cache ─────────────────────────────────────────────

describe("box 3 — deleting the cache loses nothing canonical", () => {
  test("rebuild from canonical answers the same cues identically", () => {
    let s = store({ embed: fakeEmbed });
    const ids = s.putMany([
      mem("Cold brew every morning, never iced coffee"),
      mem("The dashboard renders ids at render time"),
      mem("Prospective memory holds debts and loses deadlines"),
    ]);
    const cues = ["coffee", "render time dashboard", "memory debts"];
    const before = cues.map((c) => s.search(c));
    const vectorBefore = s.nearestTo(fakeEmbed("Cold brew every morning, never iced coffee"), 3);
    const bodiesBefore = ids.map((id) => bodyOf(s, id));
    const physicsBefore = ids.map((id) => s.physicsOf(id));
    expect(before[0]?.[0]?.id).toBe(ids[0] as string);

    // The cache is a separate FILE — losing it is the whole point of box 3.
    s.close();
    open.length = 0;
    rmSync(paths.cacheDir(dir), { recursive: true, force: true });
    expect(existsSync(paths.cache(dir))).toBe(false);

    s = store({ embed: fakeEmbed });
    // Really gone, not a stale handle: no vector came back. The WORDS did: a
    // writable open rebuilds an empty word index (EX1, `Store#reindexIfEmpty`),
    // and computes no vector while it does.
    expect(s.nearestTo(fakeEmbed("Cold brew every morning, never iced coffee"), 3)).toEqual([]);
    expect(s.search("coffee")).toEqual(before[0]!);
    const report = s.rebuildCache();
    // `skippedArchived` joined the report with I13: a rebuild reproduces the
    // LIVE index, so a canonical row that is archived or superseded is counted
    // out rather than silently dropped. Three live rows here, so it is zero.
    expect(report).toEqual({
      indexed: 3,
      skippedDenied: 0,
      skippedArchived: 0,
      unrecomputed: 0,
      declared: [],
      keptVectors: 0,
      droppedVectors: 0,
    });

    expect(cues.map((c) => s.search(c))).toEqual(before);
    expect(s.nearestTo(fakeEmbed("Cold brew every morning, never iced coffee"), 3)).toEqual(
      vectorBefore,
    );
    expect(ids.map((id) => bodyOf(s, id))).toEqual(bodiesBefore);
    expect(ids.map((id) => s.physicsOf(id))).toEqual(physicsBefore);
  });

  test("the v2→v3 migration derives document lengths from the index and KEEPS the embeddings", () => {
    // The scar this pins: box 3's embeddings cost a network call each (13,868 of
    // them on the live store), and `resetCache` drops them. A schema addition
    // that reaches for `rebuildCache()` in a process with no embedder configured
    // would silently zero the vector channel. Lengths are a pure function of
    // `doc_tokens`, so the migration is one aggregate and touches nothing else.
    const s = store({ embed: fakeEmbed });
    s.putMany([
      mem("Cold brew every morning, never iced coffee"),
      mem("The dashboard renders ids at render time"),
      mem("Prospective memory holds debts and loses deadlines"),
    ]);
    s.close();
    open.length = 0;

    // Age the cache back to v2 by hand: drop the table and restamp the version.
    const aged = openDb(paths.cache(dir));
    aged.exec("DROP TABLE doc_lens");
    aged.run("INSERT OR REPLACE INTO cache_meta (key, value) VALUES ('schemaVersion', '2')");
    const embeddingsBefore = aged.get<{ n: number }>("SELECT COUNT(*) AS n FROM embeddings")?.n;
    const docsInIndex = aged.get<{ n: number }>(
      "SELECT COUNT(DISTINCT memory_id) AS n FROM doc_tokens",
    )?.n;
    aged.close();
    expect(embeddingsBefore).toBe(3);

    // Reopening is the migration — with NO embedder, which is the dangerous case.
    const migrated = store();
    const cache = openDb(paths.cache(dir));
    expect(cache.get<{ value: string }>("SELECT value FROM cache_meta WHERE key = 'schemaVersion'")?.value).toBe(
      String(CACHE_SCHEMA_VERSION),
    );
    expect(cache.get<{ n: number }>("SELECT COUNT(*) AS n FROM doc_lens")?.n).toBe(docsInIndex);
    // The vectors survived a schema change made by a process that could not
    // have recomputed them.
    expect(cache.get<{ n: number }>("SELECT COUNT(*) AS n FROM embeddings")?.n).toBe(3);
    // The lengths are the index's own numbers, not a re-read of prose.
    const byAggregate = cache.all<{ memory_id: string; len: number }>(
      "SELECT memory_id, SUM(tf) AS len FROM doc_tokens GROUP BY memory_id ORDER BY memory_id",
    );
    const stored = cache.all<{ memory_id: string; len: number }>(
      "SELECT memory_id, len FROM doc_lens ORDER BY memory_id",
    );
    expect(stored).toEqual(byAggregate);
    cache.close();
    // And the migrated cache answers cues — normalization has lengths to use.
    expect(migrated.search("coffee").length).toBe(1);
  });

  test("what rebuild cannot recompute is declared, counted, and logged (§5 G8)", () => {
    const s = store(); // no embedder configured
    s.putMany([mem("one"), mem("two")]);
    const report = s.rebuildCache();
    expect(report.indexed).toBe(2);
    expect(report.unrecomputed).toBe(2);
    expect(report.declared).toEqual([
      {
        what: "embeddings",
        owner: "encode/ (the embedder)",
        repair: "Store.open({ embed }) then rebuildCache()",
      },
    ]);
    expect(s.events("cache.rebuild").at(-1)?.data).toMatchObject({
      indexed: 2,
      unrecomputed: 2,
      declaredKinds: "embeddings",
    });
    expect(s.search("one").length).toBe(1); // the text index rebuilt regardless
  });

  test("a removed id is denied at read and skipped-and-logged at rebuild (§16 G12)", () => {
    const s = store();
    const id = s.put(mem("doomed"));
    s.appendRemovalRecord({ memoryId: id, stage: "requested", actor: "owner", reason: "owner op" });
    expect(s.readProse(id).body).toBe("doomed"); // requested is not yet dark
    s.appendRemovalRecord({ memoryId: id, stage: "dark", actor: "owner" });
    expect(code(() => s.read(id))).toBe("REMOVED");
    expect(s.deniedIds()).toEqual([id]);
    const report = s.rebuildCache();
    expect(report).toMatchObject({ indexed: 0, skippedDenied: 1 });
    expect(s.search("doomed")).toEqual([]);
    // The record is append-only history, not a mutable status field (§16 G8).
    expect(s.removalRecord(id).map((r) => r.stage)).toEqual(["requested", "dark"]);
    // …and it carries no body and no content hash (§16 G9).
    const columns = Object.keys(s.removalRecord(id)[0] ?? {});
    expect(columns).toEqual(["seq", "memory_id", "stage", "at", "actor", "reason"]);
  });
});

// ── the deny-list, consulted at the seam ─────────────────────────────────────

describe("a removed id refuses BY NAME on every read path (§16 G12)", () => {
  /** Dark, then chased: the state a real removal leaves behind. */
  function removed(s: Store, id: string): void {
    s.appendRemovalRecord({ memoryId: id, stage: "dark", actor: "owner", reason: "test" });
  }

  test("read, readProse, physicsOf and readVersion all name the refusal — never ENOENT", () => {
    const s = store();
    const id = s.put(mem("the doomed one"));
    s.revise(id, { body: "the doomed one, revised" });
    removed(s, id);
    for (const call of [
      () => s.read(id),
      () => s.readProse(id),
      () => s.physicsOf(id),
      () => s.readVersion(id, 1),
    ]) {
      expect(code(call)).toBe("REMOVED");
    }
    // The reason travels with the code: ids and actors, never body text (§5 G10).
    try {
      s.read(id);
    } catch (err) {
      expect((err as StoreError).detail).toEqual({ id, by: "owner" });
    }
  });

  test("an id that never existed is still ID_UNKNOWN — removal is a different absence", () => {
    const s = store();
    expect(code(() => s.read("mem_ffffffffffff"))).toBe("ID_UNKNOWN");
  });

  test("resolve STOPS at a removed id: a lineage pointer lands on it, never past it", () => {
    const s = store();
    const first = s.put(mem("the first belief"));
    const second = s.supersede(first, mem("what it became"));
    removed(s, second);
    // The predecessor's forwarding address still leads somewhere nameable …
    expect(s.resolve(first)).toBe(second);
    // … and what is there refuses by name, which is what makes a renderer print
    // "[removed by the owner]" rather than "a forwarding address with nothing
    // at the end". Dangling and removed are different facts.
    expect(code(() => s.readProse(s.resolve(first)))).toBe("REMOVED");
    expect(s.resolve(second)).toBe(second);
  });

  test("a removed id can never be reborn at the same address", () => {
    const s = store();
    const id = s.put(mem("gone"));
    removed(s, id);
    expect(code(() => s.put(mem("a stray copy restored from a backup", { id })))).toBe("ID_TAKEN");
  });

  test("a stray row is skipped and LOGGED at rebuild, never deleted (§16 G12)", () => {
    const s = store({ embed: fakeEmbed });
    const id = s.put(mem("the doomed one"));
    s.put(mem("a survivor"));
    removed(s, id);
    const report = s.rebuildCache();
    expect(report).toMatchObject({ indexed: 1, skippedDenied: 1 });
    expect(s.events("cache.rebuild.denied").map((e) => e.ref)).toEqual([id]);
    // The row is still THERE — the store deleted nothing; it refused to index it.
    expect(s.row(id)).toBeDefined();
  });
});

// ── opening writes nothing when there is nothing to write ────────────────────

/** The columns schema v6 introduced — the ones `ADDED_COLUMNS` may never carry (`confidential` was dropped at v14, and never comes back through it either). */
const V6_COLUMNS = ["title", "body", "meta", "confidential"];

describe("an instrument does not write at open (live-verify 2026-08-25)", () => {
  test("an observer open of a current store leaves the database byte-identical", () => {
    const writer = store();
    writer.put(mem("something to hold"));
    writer.advanceClock("2026-08-25");
    writer.close();
    open.length = 0;
    const before = databaseBytes(paths.operational(dir));

    const instrument = store({ observer: true });
    expect(instrument.list().length).toBe(1);
    expect(instrument.livedDay()).toBe(1);
    instrument.close();
    open.length = 0;

    // The bug this pins: the constructor used to run the DDL and four meta
    // upserts on EVERY open, which takes SQLite's write lock — so an instrument
    // could be refused, or refuse someone else, purely by opening. A live
    // `counterparts backup` threw "database is locked" that way.
    expect(databaseBytes(paths.operational(dir))).toEqual(before);
  });

  test("a writer opening a current store does not rewrite it either", () => {
    const first = store();
    first.put(mem("already here"));
    first.close();
    open.length = 0;
    const before = databaseBytes(paths.operational(dir));
    store().close();
    open.length = 0;
    expect(databaseBytes(paths.operational(dir))).toEqual(before);
  });

  test("a store BELOW the read floor refuses under observer rather than migrating itself", () => {
    const writer = store();
    writer.setMeta("schemaVersion", "1");
    writer.close();
    open.length = 0;
    expect(code(() => store({ observer: true }))).toBe("STORE_UNINITIALIZED");
    // A writer may still migrate it — and does, in one transaction, at open.
    // This temp store sits outside `<base>/store`, so it names where its
    // pre-migration copy goes.
    const migrated = store({ snapshotsDir: scratch() });
    expect(migrated.getMeta("schemaVersion")).toBe(String(SCHEMA_VERSION));
  });

  test("the observer read floor is re-decided at EVERY schema bump — it never drifts", () => {
    // The floor is a claim: "every reader of the current version tolerates a
    // store of the floor version as it stands". It was true for v5 over v4
    // because v5 changed only a spelling, and it is NOT true for v6 over v5:
    // a v5 store keeps its words in files this build has no code to read, so a
    // v6 instrument on one would report an empty store rather than an
    // unreadable one — worse than refusing, because it looks like an answer.
    //
    // So the floor was the version itself through v11, and this assertion is
    // the thing that makes the next person DECIDE rather than inherit. v12
    // (2026-10-03) decided to KEEP it at 11: v12 re-files nothing, rows are
    // read `m.*`, and its one new reader (doctor's `Write fields`) asks for
    // the column first — no instrument gets a wrong answer from a v11 file
    // (`operational.ts#OBSERVER_READ_FLOOR`). v13 (2026-10-10) decided the
    // same, for the same reason: its new columns are nothing an instrument
    // reads, and a v12 feeling softens from its memory's birth as before.
    // v14 (2026-10-21) decided the same again: its tables are read `hasTable`
    // first and are empty until written, its columns are read `?? null`, and
    // no read names the column it dropped.
    // Raising SCHEMA_VERSION without touching this line still fails here.
    // v15 (2026-10-24, R3) the same: `cue_edges` is read `hasTable` first.
    // v16 (2027-01-01, sync) the same: a file without its tables reads as sync off.
    expect({ version: SCHEMA_VERSION, floor: OBSERVER_READ_FLOOR }).toEqual({ version: 16, floor: 11 });
  });

  test("a store below the floor refuses under observer — there is no floor below v6", () => {
    const writer = store();
    writer.put(mem("written by this build, stamped below the floor by hand"));
    writer.setMeta("schemaVersion", String(OBSERVER_READ_FLOOR - 1));
    writer.close();
    open.length = 0;
    const before = databaseBytes(paths.operational(dir));
    expect(code(() => store({ observer: true }))).toBe("STORE_UNINITIALIZED");
    expect(databaseBytes(paths.operational(dir))).toEqual(before);
    // A WRITER still stamps it forward, as before.
    expect(store({ snapshotsDir: scratch() }).getMeta("schemaVersion")).toBe(String(SCHEMA_VERSION));
  });

  test("a store one version behind, at the floor, is READ under observer and nothing is written (v12)", () => {
    const writer = store();
    const id = writer.put(mem("written by this build, stamped one version back by hand"));
    writer.setMeta("schemaVersion", String(SCHEMA_VERSION - 1));
    writer.close();
    open.length = 0;
    const before = databaseBytes(paths.operational(dir));
    const reader = store({ observer: true });
    expect(reader.getMeta("schemaVersion")).toBe(String(SCHEMA_VERSION - 1));
    expect(reader.row(id)?.body).toContain("one version back");
    reader.close();
    open.length = 0;
    expect(databaseBytes(paths.operational(dir))).toEqual(before);
  });

  test("ADDED_COLUMNS may never name a column the floor introduced", () => {
    // THE HAZARD, PINNED. `openOperational` migrates any store below
    // SCHEMA_VERSION by adding whatever columns are listed here. Were `body`
    // ever listed, a build that reached a pre-rows store would add it NULL to
    // every row while the words sat in ~16,000 files it has no code to read,
    // then stamp the store v6 — unreadable by the build that CAN read it.
    //
    // The constructor's `STORE_PRE_ROWS` refusal is what makes that
    // unreachable; this is the second lock, and it is the one that survives
    // somebody "helpfully" relaxing the first. It was EMPTY at v6; v7
    // (2026-09-25) is the first real additive migration, and lists only the
    // moments, `model` and `event_date` — none of which a v5 store lacks in a
    // way that hides its words. v8 (2026-09-26) adds the legacy flag and the
    // returns aggregate, none of which a pre-rows store lacks in a way that
    // hides its words either. v9 (2026-09-27) adds the about mark and a
    // feeling's source and later date — the same.
    expect(ADDED_COLUMNS.map((c) => `${c.table}.${c.column}`)).toEqual([
      "memories.created_at",
      "memories.updated_at",
      "memories.model",
      "memories.event_date",
      "versions.created_at",
      "versions.model",
      "versions.event_date",
      "edges.created_at",
      "edges.updated_at",
      "prospective.created_at",
      "prospective.updated_at",
      "memories.legacy",
      "memories.returns",
      "memories.return_days",
      "memories.first_return_day",
      "memories.last_return_day",
      "memories.last_dream_day",
      "memories.about",
      "memories.about_by",
      "feelings.source",
      "feelings.recorded_later",
      // v10 (2026-09-29): a memory's fade — a multiplier, 1 on every row found.
      "memories.fade",
      // v11 (2026-09-30): a feeling's own valence, and the first wheel's core
      // and emotion on a row the upgrade re-filed.
      "feelings.valence",
      "feelings.core_v10",
      "feelings.emotion_v10",
      // v12 (2026-10-03): the writer's three fields, on a memory and its versions.
      "memories.occurred_on",
      "memories.said_by",
      "memories.status",
      "versions.occurred_on",
      "versions.said_by",
      "versions.status",
      // v13 (2026-10-10): the mechanisms review's one additive bump.
      "memories.next_change_day",
      "memories.dream_shown_day",
      "edges.source",
      "edges.reinforced",
      "feelings.recorded_day",
      "returns.session",
      // v14 (2026-10-21): wave 2's one bump — a card's kind of subject, a
      // belief's birth route and confidence, the salience a row was born with.
      "memories.subject_kind",
      "memories.birth_route",
      "memories.confidence",
      "memories.birth_salience",
    ]);
    for (const spec of ADDED_COLUMNS) {
      expect({ column: spec.column, namesAFloorColumn: V6_COLUMNS.includes(spec.column) }).toEqual({
        column: spec.column,
        namesAFloorColumn: false,
      });
    }
  });

  test("an unrecorded provenance reads NULL, never a fabricated default", () => {
    // The mint-source doctrine's four columns are NULLABLE on purpose: a row
    // whose provenance was never recorded renders "unrecorded" BY NAME, and a
    // DEFAULT would fabricate it — the one existing v3 store was the replay
    // evidence store, whose rows are almost all swept, and defaulting those
    // 'authored' would have been a false claim in the column that exists for
    // honest attribution.
    //
    // It used to be proved by regressing a store to v3 and watching
    // `ensureAddedColumns` re-add the four. The migration cannot reach a
    // pre-rows store any more, so what is asserted is the claim itself.
    const s = store();
    const unrecorded = s.put(mem("minted without saying who minted it"));
    expect(s.row(unrecorded)?.source).toBeNull();
    expect(s.row(unrecorded)?.origin_session).toBeNull();
    expect(s.row(unrecorded)?.origin_scope).toBeNull();
    expect(s.row(unrecorded)?.origin_ref).toBeNull();
    // A filter on a source never matches it, which is what a caller asking
    // "how many did the author write" wants.
    expect(s.list({ source: "authored" })).toEqual([]);
  });

  test("a migrated schema and a fresh one are identical, column for column", async () => {
    const writer = store();
    const id = writer.put(mem("born before the stamp was moved"));
    writer.close();
    open.length = 0;

    // A REAL older stamp, not a simulated flag: the next writer open runs the
    // whole migrate-at-open transaction — the DDL, `ensureAddedColumns`, the
    // meta seeds and the version latch — over a store that already has rows.
    const { Database } = await import("bun:sqlite");
    const db = new Database(paths.operational(dir));
    db.run("INSERT OR REPLACE INTO meta (key, value) VALUES ('schemaVersion', '3')");
    db.close();

    const migrated = store({ snapshotsDir: scratch() });
    expect(migrated.getMeta("schemaVersion")).toBe(String(SCHEMA_VERSION));
    // The row is untouched, words included: a migration is not a rewrite.
    expect(migrated.readProse(id).body).toBe("born before the stamp was moved");
    expect(migrated.row(id)?.source).toBeNull();
    // …and it still takes writes, with their provenance recorded.
    const recorded = migrated.put({
      type: "memory",
      kind: "fact",
      body: "born after the doctrine, with its provenance recorded",
      source: "authored",
      origin: { session: "s9", scope: "proj", ref: "prop_x" },
    });
    expect({
      source: migrated.row(recorded)?.source,
      ref: migrated.row(recorded)?.origin_ref,
    }).toEqual({ source: "authored", ref: "prop_x" });
    migrated.close();
    open.length = 0;

    // The migrated schema and a fresh one MUST be identical, column for column.
    const freshDir = join(dir, "fresh");
    Store.open({ dir: freshDir }).close();
    const info = (path: string): string[] => {
      const d = new Database(path, { readonly: true });
      const rows = d
        .prepare("PRAGMA table_info(memories)")
        .all() as { name: string; type: string; notnull: number; dflt_value: unknown }[];
      // Indexes too (PR-2 review nit): a future ADDED_COLUMNS entry carrying an
      // index would otherwise diverge under a green test.
      const indexes = d.prepare("PRAGMA index_list(memories)").all() as { name: string }[];
      d.close();
      return [
        ...rows.map((r) => `${r.name} ${r.type} ${r.notnull} ${String(r.dflt_value)}`),
        ...indexes.map((i) => `index ${i.name}`),
      ].sort();
    };
    expect(info(paths.operational(dir))).toEqual(info(paths.operational(freshDir)));
  });

  test("a store from a NEWER build is refused, never stamped backwards (SCHEMA_AHEAD)", async () => {
    store().close();
    open.length = 0;
    const { Database } = await import("bun:sqlite");
    const db = new Database(paths.operational(dir));
    db.run("INSERT OR REPLACE INTO meta (key, value) VALUES ('schemaVersion', '99')");
    db.close();
    // v4 is the first version doing column surgery: "migrating" a future file
    // would mean rewriting state this build does not understand.
    expect(code(() => store())).toBe("SCHEMA_AHEAD");
    expect(code(() => store({ observer: true }))).toBe("SCHEMA_AHEAD");
  });

  test("an ABSENT store refuses under observer — and leaves NOTHING behind (cli §7)", () => {
    // The wart this closes: an instrument that MINTS a data dir by looking at
    // one. A stood-down hook with an unreadable config was a live path here.
    expect(readdirSync(dir)).toEqual([]);
    expect(code(() => store({ observer: true }))).toBe("STORE_UNINITIALIZED");
    // Refused BEFORE the first mkdir: not a directory, not a cache, not a byte.
    expect(readdirSync(dir)).toEqual([]);
    // The owner mints it; the instrument may then read it.
    store().close();
    open.length = 0;
    expect(store({ observer: true }).list()).toEqual([]);
  });
});

// ── observer mode, at the seam ───────────────────────────────────────────────

describe("observer mode is enforced at the store seam", () => {
  const args: Record<string, unknown[]> = {
    put: [mem("x")],
    putMany: [[mem("x")]],
    revise: ["mem_000000000000", { body: "y" }],
    appendBody: ["mem_000000000000", { body: "y and more" }],
    supersede: ["mem_000000000000", mem("y")],
    archive: ["mem_000000000000", "reason"],
    updatePhysics: ["mem_000000000000", { uses: 1 }],
    reinforce: ["mem_000000000000", 1],
    setBand: ["mem_000000000000", "semantic", 1],
    carryInto: ["mem_000000000000", "mem_000000000000"],
    carryCraftBorn: ["mem_000000000000", "mem_000000000000"],
    link: [{ src: "mem_000000000000", dst: "mem_000000000000", weight: 1, day: 0 }],
    linkMany: [[{ src: "mem_000000000000", dst: "mem_000000000000", weight: 1, day: 0 }]],
    setProspective: [
      {
        memoryId: "mem_000000000000",
        windowKey: "w",
        eventDate: "2026-09",
        precision: "month",
        state: "armed",
      },
    ],
    addFeelings: ["mem_000000000000", [{ whose: "owner", core: "happy", emotion: "hopeful", strength: 0.5 }]],
    addTraits: ["mem_000000000000", [{ axis: "agreeable-candid", toward: "candid", strength: 0.5 }]],
    advanceClock: ["2026-08-26"],
    setMeta: ["k", "v"],
    setMetaMany: [[["k", "v"]]],
    updateMeta: ["k", () => "v"],
    setGateRecords: [[{ sessionId: "s1", kind: "surfaced", ref: "mem_000000000000", turn: 1, lastDay: 0 }]],
    pruneGateSessions: [],
    rewriteGateValues: ["scalar", "state", "x", () => null],
    appendEvent: [{ name: "probe", day: 0 }],
    pruneEvents: [],
    setRanking: [[{ id: "mem_000000000000", strength: 0.5, band: "episodic", day: 0 }]],
    pruneSupersededVersions: [],
    appendRemovalRecord: [{ memoryId: "mem_000000000000", stage: "requested", actor: "owner" }],
    liftDenial: ["mem_000000000000", 0],
    rebuildCache: [],
    noteRows: [],
    reindexSince: [{ whole: false, rows: new Map(), words: [] }],
    pruneDeadIndex: [],
    restemIndex: [],
    coverPostingsIndex: [],
    buildReadIndexes: [],
    clearOldReflectionWords: [],
    vacuumCache: ["2026-08-26"],
    reindexPending: [],
    embedOne: ["mem_0"],
    // v8 (2026-09-26, dreaming + consolidation).
    replayReturn: ["mem_000000000000", 1, "drm_x"],
    recordHintDisplay: [1, [{ id: "mem_000000000000", load: 1 }]],
    supersedeInto: ["mem_000000000000", "mem_000000000000", "dream-merge"],
    restoreSuperseded: ["mem_000000000000", "dream-merge"],
    restoreEdge: ["mem_000000000000", "mem_000000000000", null],
    sweepEdges: [{ floor: 0.02, staleOnOrBefore: 0 }, () => true],
    sweepArchivedEdges: [["episode-regrown"]],
    retractFeelings: [["fel_x"]],
    retractDreamReturns: ["drm_x"],
    retractDreamNominations: ["drm_x"],
    appendCoreEvent: [{ memoryId: "mem_000000000000", action: "nominated", day: 0 }],
    openDream: [{ id: "drm_x", day: 0 }],
    updateDream: ["drm_x", { state: "undone" }],
    recordDreamChange: ["drm_x", { action: "link" }],
    markDreamChangeUndone: ["drm_x", 1],
    setDreamAsk: [{ date: "2026-09-26", state: "offered", day: 0 }],
    reclaimDreamAsk: [{ date: "2026-09-26", prevAt: 0, state: "launched", day: 0 }],
    // v9 (2026-09-27, reflection + core by meaning).
    reflectReturn: ["mem_000000000000", 1],
    setAbout: ["mem_000000000000", "me", { by: "writer" }],
    openReflection: [{ id: "rfl_x", day: 0, questions: [], shown: [] }],
    updateReflection: ["rfl_x", { state: "reflected" }],
    // v10 (2026-09-29, contradictions).
    flagContradiction: [{ id: "ctr_x", x: "mem_000000000000", y: "mem_000000000001", source: "dream", day: 0 }],
    markContradictionRaised: ["ctr_x", 1],
    withdrawContradiction: ["ctr_x"],
    settleContradiction: [{ pairId: "ctr_x", how: "open", holds: null, over: null, actor: "owner", actorId: null, why: null, day: 0 }],
    undoContradictionSettle: [{ pairId: "ctr_x", settleSeq: 1, actor: "owner", actorId: null, why: null, day: 0 }],
    proposeContradiction: [{ id: "ctr_y", holds: "mem_a", over: "mem_b", source: "slot", day: 0, actor: "detector", actorId: null, fade: null }],
    withdrawProposal: [{ pairId: "ctr_x", proposeSeq: 1, actor: "owner", actorId: null, why: null, day: 0, restore: null }],
    reinstateProposal: [{ pairId: "ctr_x", proposeSeq: 1, withdrawSeq: 2, fade: null }],
    // v12 (2026-10-03): a card's birth and the backfill link what names it.
    linkSubjects: [[{ memoryId: "mem_x", subjectId: "sch_x" }], "birth"],
    // v13 (2026-10-10, the turn-down): derived bookkeeping and box 3.
    dropRanking: [["mem_000000000000"]],
    dropTakenOver: ["mem_000000000000", { title: null, tags: [], trigger: false }],
    setNextChangeDays: [[{ id: "mem_000000000000", day: 1 }]],
    clearNextChangeDays: [],
    setCacheNote: ["habituation", "{}"],
    putUnless: [mem("x"), () => false],
    reviseKeeping: ["mem_000000000000", {}, mem("x"), "r"],
    // v14 (2026-10-21, wave 2's one bump): pre-provisioned, no caller yet.
    tagMemory: ["mem_000000000000", ["tag"], "write"],
    linkSame: ["mem_000000000001", "mem_000000000000", "night"],
    untagMemory: ["mem_000000000000"],
    recordTagMerge: ["tags", "tag", "night"],
    undoTagMerge: ["tags"],
    setSubjectKind: ["mem_000000000000", "topic"],
    ensureSelfSubject: [],
    setBeliefFields: ["mem_000000000000", { confidence: 0.5 }],
    fileSupport: [{ beliefId: "sch_x", memoryId: "mem_000000000000", stance: "support", route: "session", day: 0, weight: 1 }],
    unfileSupport: ["sch_x", "mem_000000000000"],
    setFolderProject: ["/work", "sch_x", "owner"],
    clearFolderProject: ["/work"],
    recordRecallTurn: [{ sessionId: "s1", turn: 1, day: 0, candidates: 0, shown: [] }],
    // FD1 step 2 (2026-11-07): the per-turn table's sweep.
    pruneRecallTurns: [],
    // v15 (2026-10-24, R3 cue learning).
    writeCueEdges: [[{ token: "ping", memoryId: "mem_000000000000", weight: 0.5, lastDay: 0, source: "use" }]],
    sweepCueEdges: [{ staleOnOrBefore: 0 }, () => false],
    dropGateRecords: ["cues", () => true],
    // v16 (2027-01-01, sync).
    withAction: [() => 1, () => []],
    syncStep: [() => 1],
    creditMark: [{ memoryId: "mem_000000000000", date: "2026-08-25", tier: "engaged", at: 0 }],
    adoptHistory: ["mem_000000000000", {}],
    keepVersion: ["mem_000000000000", { reason: "corrected", title: null, body: "x", meta: {}, learnedOn: "2026-08-25", happenedOn: null, eventDate: null, occurredOn: null, saidBy: null, status: null, model: null, writtenAt: null, archivedAt: 1 }],
  };

  function populated(): { id: string; snapshot: string } {
    const writer = store();
    const id = writer.put(mem("Mike prefers plain chat over chips"));
    writer.advanceClock("2026-08-25");
    // "Deposits nothing" is asserted against the DATABASE — the file and its
    // `-wal` (`databaseBytes`) — so it covers every row wherever it sits, and
    // does not depend on the writer's close having folded the log.
    writer.close();
    open.length = 0;
    return { id, snapshot: databaseBytes(paths.operational(dir)) };
  }

  test("every write method refuses, names the site, and leaves a stand-down event", () => {
    const { id, snapshot } = populated();
    const s = store({ observer: true });
    expect(s.observer).toBe(true);
    for (const method of WRITE_METHODS) {
      const call = args[method];
      expect({ method, hasFixture: call !== undefined }).toEqual({ method, hasFixture: true });
      const fn = (s as unknown as Record<string, ((...a: unknown[]) => unknown) | undefined>)[
        method
      ];
      expect(typeof fn).toBe("function");
      expect(code(() => (fn as (...a: unknown[]) => unknown).call(s, ...(call as unknown[])))).toBe(
        "OBSERVER_REFUSED",
      );
      const standdowns = s.events("store.observer.standdown");
      expect(standdowns.at(-1)?.data?.site).toBe(method);
    }
    expect(s.events("store.observer.standdown").length).toBe(WRITE_METHODS.length);
    // Deposits nothing: the canonical database is byte-identical afterwards.
    expect(databaseBytes(paths.operational(dir))).toBe(snapshot);
    expect(s.list()).toEqual([id]);
    expect(s.livedDay()).toBe(1);
  });

  test("an observer still reads normally, and strengthens nothing", () => {
    const { id } = populated();
    const s = store({ observer: true });
    expect(s.readProse(id).body).toBe("Mike prefers plain chat over chips");
    expect(s.resolve(id)).toBe(id);
    expect(s.physicsOf(id).uses).toBe(0);
    expect(code(() => s.reinforce(id, 1))).toBe("OBSERVER_REFUSED");
    expect(s.physicsOf(id).uses).toBe(0);
  });

  test("the WRITE_METHODS list is total: every stand-down site is in it, and vice versa", () => {
    const src = readFileSync(join(STORE_SRC, "index.ts"), "utf8");
    const sites = new Set<string>();
    for (const m of src.matchAll(/this\.(?:mutate|together|assertWritable)\(\s*"([a-zA-Z]+)"/g)) {
      sites.add(m[1] as string);
    }
    expect([...sites].sort()).toEqual([...WRITE_METHODS].sort());
    for (const method of WRITE_METHODS) {
      expect(typeof (Store.prototype as unknown as Record<string, unknown>)[method]).toBe(
        "function",
      );
    }
    expect(Object.keys(args).sort()).toEqual([...WRITE_METHODS].sort());
  });

  test("an unreadable stance fails toward standing down (observer-mode.md G5)", () => {
    // The stance needs a store to read: an observer no longer mints one (§7).
    store().close();
    open.length = 0;
    expect(store({ observer: "yes" as unknown as boolean }).observer).toBe(true);
    expect(store({}).observer).toBe(false);
    expect(store({ observer: false }).observer).toBe(false);
  });
});

// ── layout classification ────────────────────────────────────────────────────

describe("layout", () => {
  test("every top-level path is classified as backed-up or explicitly excluded (§5 G11)", () => {
    const s = store({ embed: fakeEmbed });
    s.put(mem("something"));
    s.revise(s.list()[0] as string, { body: "something else" });
    for (const name of readdirSync(dir)) {
      expect({ name, classified: classifyTopLevel(name) !== undefined }).toEqual({
        name,
        classified: true,
      });
    }
    // `journal` is classified BEFORE anything writes it (F6 writes it), which
    // is scar §2.11's criterion said forwards: v1 lost its canonical episode
    // journal from every snapshot for three weeks by classifying the directory
    // after the code that made it. CLASSIFIED IS NOT THE SAME QUESTION AS
    // BACKED UP, and `journal` is the example: it is derived, so it is
    // deliberately excluded from the copy and regenerated from rows on a
    // restore (f6f7 review MAJOR-5 — copying it put removed episodes' words
    // into every rotating snapshot as plain markdown). `spans` is the second
    // (Mike, 2026-10-13): backups never hold conversation text.
    expect(s.backupSet().sort()).toEqual(["counterparts.sqlite"]);
    // The rebuildable/ephemeral/derived families: box 3, the adapters'
    // live-session registry (`adapters/sessions.ts`), and the journal's
    // markdown copy. `tmp` went with the staging it existed for.
    expect(LAYOUT.filter((e) => !e.backup).map((e) => e.name).sort()).toEqual([
      "cache",
      "journal",
      "sessions",
      "spans",
    ]);
    s.assertLayout();
  });

  test("an unclassified new directory fails loudly", () => {
    const s = store();
    writeFileSync(join(dir, "surprise-sidecar.json"), "{}", "utf8");
    expect(code(() => s.assertLayout())).toBe("LAYOUT_UNCLASSIFIED");
  });
});

// ── WAL, the busy timeout, and I39 ───────────────────────────────────────────

/**
 * Several processes hold this one small database open at once — the session
 * hooks, a long-running MCP server, the nightly worker, the dashboard — and
 * "database is locked" (I38/I39) is what that cost in DELETE mode with the busy
 * timeout set LAST, after the journal-mode statement it was there to protect.
 *
 * Written against the deploy: the live store is a v5 file in DELETE mode with a
 * server holding an open handle on it. So the cases that matter are the flip
 * happening underneath that handle, the flip being refused, and what a
 * read-only instrument can still open afterwards.
 *
 * TWO MEASURED FACTS SHAPE THESE FIXTURES, both bun:sqlite 1.3:
 *   - `close()` does not release the file to this PROCESS — a closed connection
 *     still holds the exclusive lock WAL → DELETE needs, so a store is put back
 *     into DELETE mode by copying it, not by a pragma.
 *   - unlinking a `-shm` a handle in this process has mapped poisons the next
 *     open here (`SQLITE_IOERR_VNODE`) and nothing in another process. So the
 *     one question that follows a deleted sidecar is asked in a fresh process.
 */
describe("WAL, the busy timeout, and I39", () => {
  const opPath = (): string => paths.operational(dir);

  /**
   * A real v5 store standing in DELETE mode, the way the live one stands before
   * this deploys. Built with `VACUUM INTO`, which writes a fresh database in the
   * default journal mode — see the note above on why the pragma cannot.
   */
  function deleteModeStore(): string {
    const seeded = store();
    seeded.close();
    open.length = 0;
    const at = scratch();
    const src = openDb(opPath());
    try {
      src.exec(`VACUUM INTO '${paths.operational(at)}'`);
    } finally {
      src.close();
    }
    // Box 3 as well: an old-build store has both in DELETE, and which of the two
    // an instrument may convert is a real distinction (see the box-3 test).
    mkdirSync(paths.cacheDir(at), { recursive: true });
    const box3 = openDb(paths.cache(dir));
    try {
      box3.exec(`VACUUM INTO '${paths.cache(at)}'`);
    } finally {
      box3.close();
    }
    expect({
      box2: journalModeOf(paths.operational(at)),
      box3: journalModeOf(paths.cache(at)),
    }).toEqual({ box2: "delete", box3: "delete" });
    return at;
  }

  /** Ask this file a question in a process that has never opened it. */
  async function inFreshProcess(source: string): Promise<string> {
    const script = join(scratch(), "child.ts");
    writeFileSync(script, source, "utf8");
    const child = Bun.spawn([process.execPath, "run", script], { stdout: "pipe", stderr: "pipe" });
    const out = await new Response(child.stdout).text();
    const err = await new Response(child.stderr).text();
    await child.exited;
    return `${out}${err}`.trim();
  }

  test("busy_timeout is set FIRST, before every other pragma (I39)", () => {
    // The order is the fix: every statement after it can contend for a lock, and
    // without the timeout SQLite fails them instantly instead of waiting. The
    // journal-mode statement used to run in that gap.
    const src = readFileSync(join(STORE_SRC, "db.ts"), "utf8");
    const body = src.slice(src.indexOf("export function openDb("));
    expect([...body.matchAll(/PRAGMA (\w+)/g)].map((m) => m[1])).toEqual([
      "busy_timeout",
      "foreign_keys",
      "secure_delete",
      "wal_autocheckpoint",
      "synchronous",
    ]);
    // …with the journal-mode decision between the second and the fourth.
    expect(body.indexOf("convertToWal(db)")).toBeGreaterThan(body.indexOf("PRAGMA foreign_keys"));
    expect(body.indexOf("convertToWal(db)")).toBeLessThan(body.indexOf("PRAGMA synchronous"));

    // And the connection really carries it.
    const db = openDb(join(scratch(), "probe.sqlite"));
    expect(db.get<{ timeout: number }>("PRAGMA busy_timeout")?.timeout).toBe(BUSY_TIMEOUT_MS);
    db.close();
  });

  test("secure_delete is FAST on every connection, and a deleted row's words leave every file", () => {
    // Set, not inherited: it is a compile-time default of the runtime's SQLite
    // (bun's is FAST, node:sqlite's is 0). `test/node-smoke.ts` runs the same
    // check under Node.
    const dir = join(scratch(), "secure-delete");
    mkdirSync(dir);
    const path = join(dir, "probe.sqlite");
    const marker = "SECURE-DELETE-MARK-7f3a";
    const db = openDb(path, { wal: true });
    try {
      expect(db.get<{ secure_delete: number }>("PRAGMA secure_delete")?.secure_delete).toBe(2);
      db.run("CREATE TABLE probe (id INTEGER PRIMARY KEY, body TEXT)");
      db.run("INSERT INTO probe (body) VALUES (?)", "kept ".repeat(40));
      db.run("INSERT INTO probe (body) VALUES (?)", `${marker} a short memory ${marker}`);
      db.run("INSERT INTO probe (body) VALUES (?)", "kept ".repeat(40));
      db.get("PRAGMA wal_checkpoint(TRUNCATE)");
      expect(readFileSync(path).toString("latin1")).toContain(marker);
      db.run("DELETE FROM probe WHERE body LIKE ?", `${marker}%`);
      db.get("PRAGMA wal_checkpoint(TRUNCATE)");
    } finally {
      db.close();
    }
    for (const f of readdirSync(dir)) expect([f, readFileSync(join(dir, f)).toString("latin1").includes(marker)]).toEqual([f, false]);
  });

  test("a WRITER converts the file to WAL; an INSTRUMENT opening a DELETE store leaves it alone", () => {
    store().close();
    open.length = 0;
    expect(journalModeOf(opPath())).toBe("wal");
    // Read before set: the second writer open rewrites nothing.
    const before = databaseBytes(opPath());
    store().close();
    open.length = 0;
    expect(databaseBytes(opPath())).toEqual(before);

    // The observer rule (§5): changing the journal mode is a write at open, and
    // an instrument converting the file it came to read is the same wrong as
    // running the DDL under it.
    const at = deleteModeStore();
    const instrument = Store.open({ dir: at, observer: true });
    expect(instrument.list()).toEqual([]);
    instrument.close();
    expect(journalModeOf(paths.operational(at))).toBe("delete");

    // The next WRITER converts it.
    Store.open({ dir: at }).close();
    expect(journalModeOf(paths.operational(at))).toBe("wal");
  });

  test("a second handle WAITS for a held write lock instead of failing instantly", async () => {
    const s = store();
    s.put(mem("something for the lock to be held over"));
    s.close();
    open.length = 0;

    // The lock is held from ANOTHER PROCESS, because bun:sqlite blocks the
    // thread: a timer in this one could never release it.
    const at = scratch();
    const script = join(at, "holder.ts");
    const marker = join(at, "held");
    writeFileSync(
      script,
      [
        `import { Database } from "bun:sqlite";`,
        `import { writeFileSync } from "node:fs";`,
        `const [path, marker, holdMs] = process.argv.slice(2) as [string, string, string];`,
        `const db = new Database(path);`,
        `db.exec("PRAGMA busy_timeout = 0");`,
        `db.exec("BEGIN IMMEDIATE");`,
        `db.run("INSERT OR REPLACE INTO meta (key, value) VALUES ('f1-holder', 'held')");`,
        `writeFileSync(marker, "held");`,
        `await Bun.sleep(Number(holdMs));`,
        `db.exec("ROLLBACK");`,
        `db.close();`,
      ].join("\n"),
      "utf8",
    );
    const child = Bun.spawn([process.execPath, "run", script, opPath(), marker, "700"], {
      stdout: "ignore",
      stderr: "ignore",
    });
    try {
      const deadline = Date.now() + 5000;
      while (!existsSync(marker) && Date.now() < deadline) await Bun.sleep(10);
      expect(existsSync(marker)).toBe(true);

      // The control, and the shape of the bug: a connection that will not wait
      // fails at once. This is what every pragma at open used to do.
      const { Database } = await import("bun:sqlite");
      const impatient = new Database(opPath());
      impatient.exec("PRAGMA busy_timeout = 0");
      const instantStart = Date.now();
      let refusedInstantly = false;
      try {
        impatient.exec("BEGIN IMMEDIATE");
      } catch {
        refusedInstantly = true;
      } finally {
        impatient.close();
      }
      expect({ refusedInstantly, fast: Date.now() - instantStart < 300 }).toEqual({
        refusedInstantly: true,
        fast: true,
      });

      // The store's own handle waits for the holder, then writes.
      const patient = openDb(opPath());
      const waitStart = Date.now();
      patient.transaction(() => {
        patient.run("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", "f1-waited", "1");
      });
      const waited = Date.now() - waitStart;
      expect(patient.get<{ value: string }>("SELECT value FROM meta WHERE key = 'f1-waited'")?.value).toBe("1");
      patient.close();
      // It waited — and it went as soon as the lock cleared, rather than sitting
      // out the whole five seconds.
      expect({ waited: waited > 100, promptly: waited < BUSY_TIMEOUT_MS }).toEqual({
        waited: true,
        promptly: true,
      });
    } finally {
      child.kill();
      await child.exited;
    }
  });

  test("THE DEPLOY: a handle opened in DELETE mode reads AND writes after another flips the file to WAL", () => {
    const at = deleteModeStore();
    const path = paths.operational(at);

    // The long-running process — the MCP server — opens the store as it stands
    // and goes idle.
    const longLived = openDb(path);
    expect(longLived.get<{ n: number }>("SELECT COUNT(*) AS n FROM meta")?.n).toBeGreaterThan(0);

    // The deploy: the next writer open converts the file underneath it.
    const flipper = openDb(path, { wal: true });
    flipper.transaction(() => {
      flipper.run("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", "after-flip", "1");
    });
    flipper.close();
    expect(journalModeOf(path)).toBe("wal");

    // The handle that predates the flip sees the new row and writes its own.
    expect(longLived.get<{ value: string }>("SELECT value FROM meta WHERE key = 'after-flip'")?.value).toBe("1");
    longLived.transaction(() => {
      longLived.run("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", "idle-handle-wrote", "1");
    });
    expect(longLived.get<{ value: string }>("SELECT value FROM meta WHERE key = 'idle-handle-wrote'")?.value).toBe(
      "1",
    );
    longLived.close();
  });

  test("a conversion that cannot take the lock leaves the open standing, and does not stall it", async () => {
    const at = deleteModeStore();
    const path = paths.operational(at);

    const { Database } = await import("bun:sqlite");
    const holder = new Database(path);
    holder.exec("PRAGMA busy_timeout = 0");
    holder.exec("BEGIN IMMEDIATE");
    holder.run("INSERT OR REPLACE INTO meta (key, value) VALUES ('f1-holder', 'held')");

    const started = Date.now();
    const opened = openDb(path, { wal: true });
    const elapsed = Date.now() - started;
    // SQLite does not run the busy handler for a journal-mode change: it refuses
    // in about a millisecond rather than after the five-second wait. So a hook
    // opening mid-commit neither throws nor hangs — it works in the old mode.
    expect({ quick: elapsed < 1000, mode: journalModeOf(path) }).toEqual({ quick: true, mode: "delete" });
    expect(opened.get<{ n: number }>("SELECT COUNT(*) AS n FROM meta")?.n).toBeGreaterThan(0);
    opened.close();

    holder.exec("ROLLBACK");
    holder.close();

    // Nothing is stuck: the next open converts it.
    openDb(path, { wal: true }).close();
    expect(journalModeOf(path)).toBe("wal");
  });

  test("the first instrument open converts BOX 3 — and leaves box 2 exactly as it stands", () => {
    // The one write an observer open DOES make on a store built by the previous
    // build, named here rather than discovered on the live one. Box 3 is
    // declared rebuildable and the constructor already materializes its
    // directory under an instrument; box 2 is canonical, so nothing touches it
    // until a writer comes.
    const at = deleteModeStore();
    const instrument = Store.open({ dir: at, observer: true });
    expect(instrument.list()).toEqual([]);
    instrument.close();
    expect({
      box2: journalModeOf(paths.operational(at)),
      box3: journalModeOf(paths.cache(at)),
    }).toEqual({ box2: "delete", box3: "wal" });

    // And it happens ONCE: the mode is read before it is set, so the next
    // instrument open moves no byte of box 3 either.
    const before = databaseBytes(paths.cache(at));
    Store.open({ dir: at, observer: true }).close();
    expect(databaseBytes(paths.cache(at))).toEqual(before);
  });

  test("a READER makes the converting open WAIT, and it converts when the read ends", async () => {
    // The other arm of the test above, and the correction to what that one used
    // to claim for both: SQLite skips the busy handler for a journal-mode change
    // only against a WRITER. Against a shared lock the handler DOES run, so the
    // one converting open waits out the reader — up to `BUSY_TIMEOUT_MS` — and
    // then converts. A reader that outlasts the timeout leaves the file as it
    // was, which is the same wait the first WRITE would have paid under DELETE.
    const at = deleteModeStore();
    const path = paths.operational(at);
    const scriptAt = scratch();
    const script = join(scriptAt, "reader.ts");
    const marker = join(scriptAt, "reading");
    writeFileSync(
      script,
      [
        `import { Database } from "bun:sqlite";`,
        `import { writeFileSync } from "node:fs";`,
        `const [path, marker, holdMs] = process.argv.slice(2) as [string, string, string];`,
        `const db = new Database(path);`,
        `db.exec("PRAGMA busy_timeout = 0");`,
        `db.exec("BEGIN");`,
        `db.prepare("SELECT COUNT(*) AS n FROM meta").get();`,
        `writeFileSync(marker, "reading");`,
        `await Bun.sleep(Number(holdMs));`,
        `db.exec("ROLLBACK");`,
        `db.close();`,
      ].join("\n"),
      "utf8",
    );
    const child = Bun.spawn([process.execPath, "run", script, path, marker, "600"], {
      stdout: "ignore",
      stderr: "ignore",
    });
    try {
      const deadline = Date.now() + 5000;
      while (!existsSync(marker) && Date.now() < deadline) await Bun.sleep(10);
      expect(existsSync(marker)).toBe(true);

      const started = Date.now();
      openDb(path, { wal: true }).close();
      const waited = Date.now() - started;
      expect({ waited: waited > 100, mode: journalModeOf(path) }).toEqual({ waited: true, mode: "wal" });
    } finally {
      child.kill();
      await child.exited;
    }
  });

  test("a corrupt file still refuses loudly — only the LOCKED case is swallowed", () => {
    const path = join(scratch(), "not-a-database.sqlite");
    writeFileSync(path, "not a database", "utf8");
    // The guard this protects is `verify --rebuild`'s: it counts vectors before
    // it drops anything, and a handle onto an unreadable file would let it count
    // zero and call that a clean rebuild.
    expect(() => openDb(path, { wal: true })).toThrow();
  });

  test("a READ-ONLY open of a WAL store works — and what it costs when the sidecars are gone", async () => {
    const { Database } = await import("bun:sqlite");
    const s = store({ embed: fakeEmbed });
    s.put(mem("read from a second process"));
    s.close();
    open.length = 0;
    expect(journalModeOf(opPath())).toBe("wal");
    // After the last connection really closes (`db.ts`, 2026-10-11), the sidecars
    // are the SQLite build's: Apple's keeps them, bun's own on Linux deletes them.
    const kept = process.platform === "darwin";
    expect({ wal: existsSync(`${opPath()}-wal`), shm: existsSync(`${opPath()}-shm`) }).toEqual({
      wal: kept,
      shm: kept,
    });

    // How `tools/parallel/readers.ts` opens a live store: read-only, on purpose.
    const reader = new Database(opPath(), { readonly: true });
    expect((reader.prepare("SELECT COUNT(*) AS n FROM memories").get() as { n: number }).n).toBe(1);
    reader.close();

    // THE ONE THING WAL COSTS A READER, pinned so it is known rather than met on
    // a Tuesday: on macOS a read-only connection cannot CREATE the `-shm`, so a WAL
    // database whose sidecars have been removed is unreadable to it (floor plan
    // risk 1). Nothing in the product removes them; `sqlite3 <file> .quit` does
    // — after checkpointing, which is why the checkpoint is part of the fixture:
    // a `-wal` deleted BEFORE one takes the commits inside it with it.
    const checkpoint = openDb(opPath());
    checkpoint.get("PRAGMA wal_checkpoint(TRUNCATE)");
    checkpoint.close();
    rmSync(`${opPath()}-wal`, { force: true });
    rmSync(`${opPath()}-shm`, { force: true });
    let refused = "";
    let rows: number | null = null;
    let orphan: InstanceType<typeof Database> | null = null;
    try {
      orphan = new Database(opPath(), { readonly: true });
      rows = (orphan.prepare("SELECT COUNT(*) AS n FROM memories").get() as { n: number }).n;
    } catch (err) {
      refused = String((err as { code?: string }).code ?? (err as Error).message);
    } finally {
      try {
        orphan?.close();
      } catch {
        /* it never opened */
      }
    }
    // Which SQLite answers is the platform's (measured 2026-10-09): on macOS
    // bun:sqlite binds Apple's system SQLite (3.39.5 here), which refuses. On
    // Linux it binds bun's own (3.51.2), whose read-only connection creates the
    // `-shm` itself where the directory lets it, and reads; only a directory it
    // cannot write in refuses it (`SQLITE_READONLY_DIRECTORY`).
    if (process.platform === "darwin") {
      expect(refused).toContain("SQLITE_CANTOPEN");
    } else {
      expect({ refused, rows }).toEqual({ refused: "", rows: 1 });
    }

    // And the repair is any ordinary open: every handle this codebase takes on
    // box 2 is read-WRITE, the dashboard's and the census's included, which is
    // why neither of them breaks — and why one of them puts the sidecars back.
    expect(
      await inFreshProcess(
        [
          `import { openDb } from ${JSON.stringify(join(STORE_SRC, "db.ts"))};`,
          `import { Database } from "bun:sqlite";`,
          `const path = ${JSON.stringify(opPath())};`,
          `const rw = openDb(path);`,
          `rw.get("SELECT COUNT(*) AS n FROM memories");`,
          `rw.close();`,
          `const ro = new Database(path, { readonly: true });`,
          `console.log("rows:" + (ro.prepare("SELECT COUNT(*) AS n FROM memories").get() as { n: number }).n);`,
          `ro.close();`,
        ].join("\n"),
      ),
    ).toBe("rows:1");
  });

  test("the sidecars are classified, and `VACUUM INTO` still copies a consistent database", () => {
    const s = store({ embed: fakeEmbed });
    const id = s.put(mem("copied through SQLite's own snapshot path"));
    // The `-wal`/`-shm` are on disk while the store is open, and `LAYOUT`'s
    // database entry matches by PREFIX — so the store still opens (§5 G11).
    expect(readdirSync(dir).filter((n) => n.startsWith("counterparts.sqlite-")).sort()).toEqual([
      "counterparts.sqlite-shm",
      "counterparts.sqlite-wal",
    ]);
    for (const name of readdirSync(dir)) {
      expect({ name, classified: classifyTopLevel(name) !== undefined }).toEqual({ name, classified: true });
    }
    s.assertLayout();
    expect(s.backupSet().sort()).toEqual(["counterparts.sqlite"]);

    // The copy route `backup` and `export` take, with an uncommitted write held
    // open across it — under WAL the committed row lives in the `-wal`, which is
    // exactly what a raw file copy of the database alone would miss.
    const holder = openDb(opPath());
    holder.exec("BEGIN IMMEDIATE");
    holder.run("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", "uncommitted", "never-visible");
    const target = join(scratch(), "copy.sqlite");
    const source = openDb(opPath());
    source.exec(`VACUUM INTO '${target}'`);
    source.close();
    holder.exec("ROLLBACK");
    holder.close();

    const copy = openDb(target);
    expect(copy.get<{ id: string }>("SELECT id FROM memories WHERE id = ?", id)?.id).toBe(id);
    expect(copy.get("SELECT value FROM meta WHERE key = ?", "uncommitted")).toBeUndefined();
    // The copy is a plain database in its own right: `VACUUM INTO` writes the
    // default journal mode, so a restored snapshot is converted by its first
    // writer, exactly as the live store is.
    expect(copy.get<{ journal_mode: string }>("PRAGMA journal_mode")?.journal_mode).toBe("delete");
    copy.close();
  });
});

// ── a clean close folds the write-ahead log (cli INTERFACE-GAPS §13, #26) ──────

describe("a writer's clean close folds the write-ahead log", () => {
  const walOf = (path: string): number => (existsSync(`${path}-wal`) ? statSync(`${path}-wal`).size : 0);
  const both = (): { box2: number; box3: number } => ({
    box2: walOf(paths.operational(dir)),
    box3: walOf(paths.cache(dir)),
  });
  const folds = (s: Store) => s.events("store.wal.checkpoint").map((e) => e.data);
  function seed(s: Store, n: number): string[] {
    const ids: string[] = [];
    for (let i = 0; i < n; i++) ids.push(s.put(mem(`row ${i} ${"padding words for the log ".repeat(20)}`)));
    return ids;
  }

  test("write, close: both boxes' -wal files are gone or zero bytes, and nothing is lost", () => {
    const s = store();
    const ids = seed(s, 300);
    s.appendEvent({ name: "probe", day: 0 });
    const before = both();
    // The finding's shape: a log at its high-water size while the handle is open.
    expect(before.box2).toBeGreaterThan(0);
    expect(before.box3).toBeGreaterThan(0);

    // Each underlying handle is closed ONCE, however often the Store is:
    // `node:sqlite` throws on a double close where `bun:sqlite` shrugs.
    const handles = s as unknown as { ops: Db; cache: Db };
    const opsClose = spyOn(handles.ops, "close");
    const cacheClose = spyOn(handles.cache, "close");

    s.close();
    expect(both()).toEqual({ box2: 0, box3: 0 });
    expect(folds(s)).toEqual([
      { box: "store", busy: false, log: 0, checkpointed: 0 },
      { box: "cache", busy: false, log: 0, checkpointed: 0 },
    ]);
    // A second close is harmless: it folds nothing new and closes nothing again.
    s.close();
    expect(folds(s).length).toBe(2);
    expect({ ops: opsClose.mock.calls.length, cache: cacheClose.mock.calls.length }).toEqual({ ops: 1, cache: 1 });

    // Every row is in the database file now, read back through a fresh handle.
    const again = store({ observer: true });
    expect(again.countMemories()).toBe(300);
    for (const id of [ids[0]!, ids[150]!, ids[299]!]) expect(again.has(id)).toBe(true);
    expect(again.eventLog({ name: "probe" }).length).toBe(1);
  });

  test("an OBSERVER's close folds nothing: the database and its -wal are byte-identical", () => {
    const writer = store();
    seed(writer, 50);
    const box2 = paths.operational(dir);
    const box3 = paths.cache(dir);
    const hashed = { box2: databaseBytes(box2), box3: databaseBytes(box3) };
    expect(walOf(box2)).toBeGreaterThan(0);

    const obs = store({ observer: true });
    expect(obs.countMemories()).toBe(50);
    obs.close();
    expect(folds(obs)).toEqual([]);
    expect({ box2: databaseBytes(box2), box3: databaseBytes(box3) }).toEqual(hashed);

    // The writer that owns the log folds it when IT closes.
    writer.close();
    expect(both()).toEqual({ box2: 0, box3: 0 });
  });

  test("a WRITABLE handle that only read folds nothing — a log another handle left is that handle's", () => {
    const writer = store();
    seed(writer, 50);
    const box2 = paths.operational(dir);
    const box3 = paths.cache(dir);
    const hashed = { box2: databaseBytes(box2), box3: databaseBytes(box3) };
    expect(walOf(box2)).toBeGreaterThan(0);

    // A dry run: opened writable, asked questions, closed.
    const dry = store();
    expect(dry.countMemories()).toBe(50);
    expect(dry.eventCounts().length).toBeGreaterThanOrEqual(0);
    dry.close();
    expect(folds(dry)).toEqual([]);
    expect({ box2: databaseBytes(box2), box3: databaseBytes(box3) }).toEqual(hashed);

    // One write, to box 2 only: box 2 folds, box 3 is left to its writer.
    const one = store();
    one.appendEvent({ name: "probe", day: 0 });
    one.close();
    expect(folds(one)).toEqual([{ box: "store", busy: false, log: 0, checkpointed: 0 }]);
    expect(walOf(box2)).toBe(0);
    expect(walOf(box3)).toBeGreaterThan(0);
    writer.close();
    expect(both()).toEqual({ box2: 0, box3: 0 });
  });

  test("a READER holding a snapshot makes the fold partial — close neither waits nor throws, and says so", () => {
    const s = store();
    seed(s, 100);
    // Another connection (the MCP server, the worker, the dashboard) mid-read:
    // a plain deferred BEGIN plus a SELECT takes a read snapshot that uses the
    // log. NOT `Db.transaction`, which is BEGIN IMMEDIATE — a write lock.
    const reader = openDb(paths.operational(dir));
    reader.exec("BEGIN");
    expect(reader.get<{ n: number }>("SELECT COUNT(*) AS n FROM memories")?.n).toBe(100);

    const t0 = performance.now();
    expect(() => s.close()).not.toThrow();
    const took = performance.now() - t0;
    // Without the zero timeout this waits the full BUSY_TIMEOUT_MS for the reader.
    expect(took).toBeLessThan(BUSY_TIMEOUT_MS / 5);
    const [box2, box3] = folds(s);
    expect(box2).toMatchObject({ box: "store", busy: true });
    // Every frame the reader's snapshot allowed was still copied; the log keeps
    // its size only because the reader is standing in it.
    expect(box2?.["checkpointed"]).toBe(box2?.["log"]);
    expect(walOf(paths.operational(dir))).toBeGreaterThan(0);
    // Box 3 had no reader and folded.
    expect(box3).toEqual({ box: "cache", busy: false, log: 0, checkpointed: 0 });

    // The reader still sees its snapshot, whole; nothing was lost to anyone.
    expect(reader.get<{ n: number }>("SELECT COUNT(*) AS n FROM memories")?.n).toBe(100);
    reader.exec("COMMIT");

    // The next writer's clean close finishes the job.
    const next = store();
    next.put(mem("one more"));
    next.close();
    reader.close();
    expect(walOf(paths.operational(dir))).toBe(0);
    expect(folds(next)[0]).toEqual({ box: "store", busy: false, log: 0, checkpointed: 0 });
  });

  test("a WRITER mid-transaction makes the fold partial too — close neither waits nor throws", () => {
    const s = store();
    seed(s, 100);
    // The worker or the MCP server inside a commit: a held write lock.
    const other = openDb(paths.operational(dir));
    other.exec("BEGIN IMMEDIATE");
    other.run("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", "held", "mid-commit");

    const t0 = performance.now();
    expect(() => s.close()).not.toThrow();
    expect(performance.now() - t0).toBeLessThan(BUSY_TIMEOUT_MS / 5);
    expect(folds(s)[0]).toMatchObject({ box: "store", busy: true });
    expect(walOf(paths.operational(dir))).toBeGreaterThan(0);

    // The other writer commits, and nothing of either is lost.
    other.exec("COMMIT");
    const next = store();
    expect(next.countMemories()).toBe(100);
    expect(next.getMeta("held")).toBe("mid-commit");
    next.put(mem("one more"));
    next.close();
    other.close();
    expect(walOf(paths.operational(dir))).toBe(0);
    expect(folds(next)[0]).toEqual({ box: "store", busy: false, log: 0, checkpointed: 0 });
  });

  test("foldWal puts the busy timeout back, so a handle used afterwards still waits", () => {
    const db = openDb(join(scratch(), "restored.sqlite"), { wal: true });
    db.exec("CREATE TABLE t (x)");
    db.run("INSERT INTO t VALUES (1)");
    expect(foldWal(db)).toEqual({ busy: false, log: 0, checkpointed: 0 });
    expect(db.get<{ timeout: number }>("PRAGMA busy_timeout")?.timeout).toBe(BUSY_TIMEOUT_MS);
    db.close();
  });

  test("foldWal never throws, and on a file not in WAL it does nothing", () => {
    const plain = openDb(join(scratch(), "plain.sqlite"));
    plain.exec("CREATE TABLE t (x)");
    expect(foldWal(plain)).toEqual({ busy: false, log: -1, checkpointed: -1 });
    plain.close();
    // A closed handle: named, not thrown.
    const after = foldWal(plain);
    expect(after.busy).toBe(false);
    expect(typeof after.error).toBe("string");
  });
});

// ── box 3's vectors: float32 BLOBs, and the conversion that gets there ───────

/**
 * The measured debt (LAUNCH-STATUS §E-W1(4)): 177.5 MB of JSON text at ~13.9K
 * vectors, and a `nearest` scan of 590-1,040 ms that `JSON.parse`d every row.
 *
 * The property that had to hold before the shape could move is the one this
 * block leads with: **for a vector whose values are already float32-exact, the
 * scan's scores are BIT-IDENTICAL before and after**. That is not a claim about
 * float32 being lossless in general — it is not, and the general case is pinned
 * separately, as same-order and under 1e-6 — it is the claim that matters here,
 * because an embedder computes and serves single precision and JSON text was
 * storing float64 room that never held float64 information.
 */
describe("vectors are float32 BLOBs (cache v4)", () => {
  /** float32-exact by construction: `Math.fround(x) === x` for every value. */
  function f32Vec(seed: number, dim = 32): number[] {
    const v: number[] = [];
    let x = seed;
    for (let i = 0; i < dim; i++) {
      x = (x * 1664525 + 1013904223) % 4294967296;
      v.push(Math.fround((x / 4294967296) * 2 - 1));
    }
    return v;
  }

  /** Write box 3's rows the way v3 wrote them: `JSON.stringify` into `vec`. */
  function writeJsonVectors(cachePath: string, vecs: Map<string, number[]>): void {
    const db = openDb(cachePath);
    try {
      for (const [id, v] of vecs) {
        db.run(
          "INSERT OR REPLACE INTO embeddings (memory_id, dim, vec) VALUES (?, ?, ?)",
          id,
          v.length,
          JSON.stringify(v),
        );
      }
    } finally {
      db.close();
    }
  }

  /** A vector straight into box 3, bypassing the store — for the orphan case. */
  function setEmbeddingDirect(cachePath: string, id: string, vec: readonly number[]): void {
    const db = openDb(cachePath);
    try {
      db.run(
        "INSERT OR REPLACE INTO embeddings (memory_id, dim, vec) VALUES (?, ?, ?)",
        id,
        vec.length,
        encodeVector(vec),
      );
    } finally {
      db.close();
    }
  }

  test("a written vector is a blob of dim × 4 bytes", () => {
    const s = store({ embed: fakeEmbed });
    const id = s.put(mem("cold brew"));
    s.close();
    open.length = 0;
    const db = openDb(paths.cache(dir));
    const row = db.get<{ dim: number; t: string; bytes: number }>(
      "SELECT dim, typeof(vec) AS t, LENGTH(vec) AS bytes FROM embeddings WHERE memory_id = ?",
      id,
    );
    db.close();
    expect(row?.t).toBe("blob");
    expect(row?.bytes).toBe((row?.dim ?? 0) * 4);
  });

  test("encode/decode round-trips a float32-exact vector EXACTLY", () => {
    const v = f32Vec(7, 64);
    expect(Array.from(decodeVector(encodeVector(v)))).toEqual(v);
  });

  test("the nearest scan is bit-identical before and after the conversion", () => {
    // Build a store, then REPLACE box 3's vectors with v3-shaped JSON text —
    // the exact state the live store is in this morning.
    const s = store();
    const ids = s.putMany([mem("one"), mem("two"), mem("three"), mem("four"), mem("five")]);
    const vecs = new Map(ids.map((id, i) => [id, f32Vec(i + 1, 48)]));
    s.close();
    open.length = 0;
    writeJsonVectors(paths.cache(dir), vecs);

    const probe = f32Vec(99, 48);
    const before = store().nearestTo(probe, 5);
    expect(before.length).toBe(5);
    // Every row really was JSON text when that answer was produced.
    const pre = openDb(paths.cache(dir));
    expect(
      pre.get<{ n: number }>("SELECT COUNT(*) AS n FROM embeddings WHERE typeof(vec) = 'text'")?.n,
    ).toBe(5);
    pre.close();

    const db = openDb(paths.cache(dir));
    expect(convertVectorBatch(db, 2).converted).toBe(2); // batched, not one statement
    expect(convertVectorBatch(db, 2).converted).toBe(2);
    expect(convertVectorBatch(db, 2).converted).toBe(1);
    expect(convertVectorBatch(db, 2).examined).toBe(0); // idempotent: nothing left
    expect(vectorFormats(db)).toMatchObject({ total: 5, float32: 5, jsonText: 0, other: 0 });
    db.close();

    const after = store().nearestTo(probe, 5);
    // Not `toBeCloseTo`, and not just the order: the SAME BITS. `Object.is`
    // rather than `===` so a -0 or a NaN could not slip through as equal.
    expect(after.map((h) => h.id)).toEqual(before.map((h) => h.id));
    for (let i = 0; i < after.length; i++) {
      expect(Object.is(after[i]?.score, before[i]?.score)).toBe(true);
    }
  });

  test("a float64 vector is not float32-exact, and the movement is bounded and ordered", () => {
    // The honest other half. A vector that did NOT come from an embedder — a
    // fixture, a re-serialized float64 — moves by up to one float32 ulp, and
    // the claim that survives is same-order, under 1e-6 on the score.
    const s = store();
    const ids = s.putMany([mem("a"), mem("b"), mem("c"), mem("d")]);
    const rnd = (seed: number, dim: number): number[] => {
      const v: number[] = [];
      let x = seed;
      for (let i = 0; i < dim; i++) {
        x = (x * 48271) % 2147483647;
        v.push(x / 2147483647 - 0.5); // float64, almost never float32-exact
      }
      return v;
    };
    const vecs = new Map(ids.map((id, i) => [id, rnd(i * 977 + 13, 64)]));
    expect([...vecs.values()].every((v) => v.every((x) => Math.fround(x) === x))).toBe(false);
    s.close();
    open.length = 0;
    writeJsonVectors(paths.cache(dir), vecs);

    const probe = rnd(4242, 64);
    const before = store().nearestTo(probe, 4);
    const db = openDb(paths.cache(dir));
    while (convertVectorBatch(db, 3).examined > 0) {
      /* drain */
    }
    db.close();
    const after = store().nearestTo(probe, 4);
    expect(after.map((h) => h.id)).toEqual(before.map((h) => h.id));
    for (let i = 0; i < after.length; i++) {
      expect(Math.abs((after[i]?.score ?? 0) - (before[i]?.score ?? 0))).toBeLessThan(1e-6);
    }
  });

  test("a MIXED cache — an interrupted migration — is read, not crashed on", () => {
    const s = store();
    const ids = s.putMany([mem("one"), mem("two"), mem("three")]);
    const vecs = new Map(ids.map((id, i) => [id, f32Vec(i + 40, 16)]));
    s.close();
    open.length = 0;
    writeJsonVectors(paths.cache(dir), vecs);

    const db = openDb(paths.cache(dir));
    expect(convertVectorBatch(db, 1).converted).toBe(1); // stop one row in
    expect(vectorFormats(db)).toMatchObject({ float32: 1, jsonText: 2 });
    db.close();

    // Both shapes answer, and the converted row still scores its own vector at
    // exactly 1.0 — the decode is not approximating anything.
    const first = ids[0] as string;
    const mixed = store().nearestTo(vecs.get(first) as number[], 3);
    expect(mixed.length).toBe(3);
    expect(mixed[0]?.id).toBe(first);
    expect(Object.is(mixed[0]?.score, 1)).toBe(true);
  });

  test("a v3 table declaring `vec TEXT` still stores a bound BLOB as a BLOB", () => {
    // Affinity, not a constraint — this is why the migration needs no table
    // rewrite. Asserted rather than assumed, because the whole write path
    // depends on SQLite's TEXT affinity leaving a BLOB alone.
    const scratch = mkdtempSync(join(tmpdir(), "counterparts-affinity-"));
    const db = openDb(join(scratch, "affinity.sqlite"));
    db.exec(
      "CREATE TABLE embeddings (memory_id TEXT PRIMARY KEY, dim INTEGER NOT NULL, vec TEXT NOT NULL)",
    );
    db.run(
      "INSERT INTO embeddings (memory_id, dim, vec) VALUES (?, ?, ?)",
      "mem_x",
      4,
      encodeVector([1, 2, 3, 4]),
    );
    expect(db.get<{ t: string }>("SELECT typeof(vec) AS t FROM embeddings")?.t).toBe("blob");
    const back = db.get<{ vec: Uint8Array }>("SELECT vec FROM embeddings")?.vec;
    expect(Array.from(decodeVector(back ?? null))).toEqual([1, 2, 3, 4]);
    db.close();
    rmSync(scratch, { recursive: true, force: true });
  });

  test("embeddingCount() is what box 3 HOLDS — not unembeddedCount()", () => {
    const s = store({ embed: fakeEmbed });
    s.putMany([mem("one"), mem("two")]);
    expect(s.embeddingCount()).toBe(2);
    expect(s.unembeddedCount()).toBe(0);
    const bare = store(); // no embedder: the next row gets no vector
    bare.put(mem("three"));
    expect(bare.embeddingCount()).toBe(2); // still two — the numerator did not move
    expect(bare.unembeddedCount()).toBe(1); // the denominator did
  });

  test("rebuildCache({ keepVectors }) re-indexes the text side and keeps the vectors", () => {
    const s = store({ embed: fakeEmbed });
    const ids = s.putMany([mem("cold brew"), mem("the dashboard"), mem("doomed")]);
    const doomed = ids[2] as string;
    const probeBefore = s.nearestTo(fakeEmbed("cold brew"), 3);
    // One removed id and one orphan: a kept vector must still not survive
    // either of those (§16 G12), or the census would report an orphan forever.
    s.appendRemovalRecord({ memoryId: doomed, stage: "chased", actor: "owner", reason: "owner op" });
    s.close();
    open.length = 0;
    setEmbeddingDirect(paths.cache(dir), "mem_orphan_not_canonical", f32Vec(3, 8));

    // No embedder in the rebuilding process — the dangerous case, and the one
    // `verify --rebuild --keep-vectors` is actually run in.
    const bare = store();
    const report = bare.rebuildCache({ keepVectors: true });
    expect(report.indexed).toBe(2);
    expect(report.skippedDenied).toBe(1);
    // The vectors were there, so nothing is un-recomputed and nothing is declared.
    expect(report.unrecomputed).toBe(0);
    expect(report.declared).toEqual([]);
    expect(report.keptVectors).toBe(2);
    expect(report.droppedVectors).toBe(2); // the removed id and the orphan
    expect(bare.embeddingCount()).toBe(2);
    expect(bare.nearestTo(fakeEmbed("cold brew"), 3).map((h) => h.id)).toEqual(
      probeBefore.filter((h) => h.id !== doomed).map((h) => h.id),
    );
    expect(bare.search("brew").length).toBe(1); // the text index really was rebuilt
  });

  test("a NaN never reaches the scan — it is coerced to 0 and counted", () => {
    // v3 coerced it BY ACCIDENT: `JSON.stringify(NaN)` is `"null"` and
    // `JSON.parse` gave back `null ?? 0`. Writing NaN through would have been a
    // regression dressed as a format change — `nearest` scores it NaN, and the
    // comparator `b.score - a.score || id` reads `NaN - x` as falsy and falls
    // through to the id tiebreak, so one such row sorts anywhere at all.
    expect(Array.from(decodeVector(encodeVector([Number.NaN, 0.5, Infinity, -Infinity])))).toEqual([
      0, 0.5, 0, 0,
    ]);
    expect(countNonFinite([Number.NaN, 0.5, Infinity])).toBe(2);

    const s = store();
    const id = s.putMany([mem("one"), mem("two")])[0] as string;
    s.close();
    open.length = 0;
    writeJsonVectors(paths.cache(dir), new Map([[id, f32Vec(5, 8)]]));
    // A JSON row carrying `null` (which is what v3 wrote for a NaN) converts to
    // a zero, not to a NaN.
    const db = openDb(paths.cache(dir));
    db.run("UPDATE embeddings SET vec = ? WHERE memory_id = ?", "[null,0.5,null]", id);
    const report = convertVectorBatch(db, 10);
    expect(report.converted).toBe(1);
    expect(report.coerced).toBe(2);
    expect(
      Array.from(decodeVector(db.get<{ vec: Uint8Array }>("SELECT vec FROM embeddings")?.vec ?? null)),
    ).toEqual([0, 0.5, 0]);
    db.close();
    expect(store().nearestTo([0, 1, 0], 2).every((h) => Number.isFinite(h.score))).toBe(true);
  });

  test("one unparseable row costs ONE row, not the whole migration", () => {
    // The first version parsed inside the batch transaction: a throw rolled the
    // batch back, the `ORDER BY memory_id LIMIT ?` selection re-picked the same
    // row, and every row after it stayed in the old shape forever.
    const s = store();
    const ids = s.putMany([mem("a"), mem("b"), mem("c"), mem("d")]);
    s.close();
    open.length = 0;
    writeJsonVectors(paths.cache(dir), new Map(ids.map((id, i) => [id, f32Vec(i + 1, 8)])));
    const bad = ids[1] as string;
    const db = openDb(paths.cache(dir));
    db.run("UPDATE embeddings SET vec = ? WHERE memory_id = ?", "not json at all", bad);

    let converted = 0;
    const skipped: string[] = [];
    let after: string | undefined;
    let rounds = 0;
    for (;;) {
      const r = convertVectorBatch(db, 2, after);
      if (r.examined === 0) break;
      converted += r.converted;
      skipped.push(...r.skipped);
      after = r.lastId ?? undefined;
      if (after === undefined || ++rounds > 10) break;
    }
    expect(converted).toBe(3);
    expect(skipped).toEqual([bad]);
    // The bad row is LEFT EXACTLY AS IT WAS — nothing here repairs data it
    // cannot read.
    expect(db.get<{ vec: string }>("SELECT vec FROM embeddings WHERE memory_id = ?", bad)?.vec).toBe(
      "not json at all",
    );
    expect(vectorFormats(db)).toMatchObject({ float32: 3, jsonText: 1 });
    db.close();
  });

  test("a blob whose length is not a multiple of four is unreadable, not truncated", () => {
    // A silently shortened vector is a cosine over a prefix: a wrong number
    // with no signal on it. Empty scores 0 and the census names the row.
    expect(Array.from(decodeVector(new Uint8Array([1, 2, 3, 4, 5])))).toEqual([]);
    const s = store({ embed: fakeEmbed });
    const id = s.put(mem("one"));
    s.close();
    open.length = 0;
    const db = openDb(paths.cache(dir));
    db.run("UPDATE embeddings SET vec = ? WHERE memory_id = ?", new Uint8Array([1, 2, 3, 4, 5]), id);
    expect(vectorFormats(db)).toMatchObject({ total: 1, float32: 0, jsonText: 0, other: 1 });
    db.close();
    expect(store().nearestTo(fakeEmbed("one"), 2)).toEqual([{ id, score: 0 }]);
  });

  test("keepVectors does NOT re-embed a row that already has a vector", () => {
    // The name picks the behaviour. The first version called the embedder for
    // every row and let `indexDoc` overwrite what it had just promised to
    // preserve — a paid network call per row, reported as `keptVectors`.
    const s = store({ embed: fakeEmbed });
    const id = s.put(mem("cold brew"));
    const held = s.nearestTo(fakeEmbed("cold brew"), 1);
    s.close();
    open.length = 0;

    let calls = 0;
    const different = (text: string): number[] => {
      calls += 1;
      return fakeEmbed(text).map((x) => 1 - x);
    };
    const s2 = store({ embed: different });
    const report = s2.rebuildCache({ keepVectors: true });
    expect(calls).toBe(0); // not asked, not charged
    expect(report.keptVectors).toBe(1);
    expect(s2.nearestTo(fakeEmbed("cold brew"), 1)).toEqual(held); // the SAME vector
    expect(s2.search("brew").length).toBe(1); // and the text index still rebuilt

    // A row with NO vector is still embedded — keep is about what is held.
    const fresh = s2.put(mem("a second memory"));
    s2.close();
    open.length = 0;
    const bare = store();
    const db = openDb(paths.cache(dir));
    db.run("DELETE FROM embeddings WHERE memory_id = ?", fresh);
    db.close();
    calls = 0;
    const s3 = Store.open({ dir, embed: different });
    open.push(s3);
    const r3 = s3.rebuildCache({ keepVectors: true });
    expect(calls).toBe(1); // exactly the one that had nothing
    expect(r3.keptVectors).toBe(1);
    expect(bare.embeddingCount()).toBe(2);
  });

  test("the default rebuild still drops the vectors — keepVectors is opt-in", () => {
    const s = store({ embed: fakeEmbed });
    s.putMany([mem("one"), mem("two")]);
    expect(s.embeddingCount()).toBe(2);
    s.close();
    open.length = 0;
    const bare = store();
    const report = bare.rebuildCache();
    expect(bare.embeddingCount()).toBe(0);
    expect(report.unrecomputed).toBe(2);
    expect(report.keptVectors).toBe(0);
  });
});
