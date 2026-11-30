/**
 * A development build does not upgrade the default store to a format no
 * release has shipped (`store/operational.ts#unreleasedFormatRefusal`), and a
 * release ships the format it carries (`shippedFormatMismatch`).
 *
 * Every open goes through `Store.open`, whose constructor is the one caller of
 * `openOperational`: the hook, the memory server and the CLI all open there.
 * The older store is made the way `rollback.test.ts` makes one: written by this
 * build, its stamp lowered one version by hand.
 *
 * THE DEFAULT PATH, HERMETICALLY: under `test/preload.ts` `homedir()` is a temp
 * home, so `defaultDataDir()` is `<temp home>/.counterparts/store`. Other test
 * files assert that `<temp home>/.counterparts` does not exist, so every test
 * here removes it in `afterEach`. The shipped format is injected with
 * `withShippedStoreFormat`, never by editing the constant: both sides of the
 * guard are tested whatever the two real constants say today.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { existsSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";

import { describeDirRefusal } from "../src/adapters/cli/commands-shared.js";
import { describeFault } from "../src/adapters/claude-code/standdown.js";
import { SCHEMA_VERSION, Store, StoreError, defaultDataDir, isStoreError, paths } from "../src/core/store/index.js";
import {
  ALLOW_DEV_MIGRATION_ENV,
  SHIPPED_STORE_FORMAT,
  shippedFormatMismatch,
  withShippedStoreFormat,
} from "../src/core/store/operational.js";

const OLD = String(SCHEMA_VERSION - 1);
const NEW = String(SCHEMA_VERSION);
/** What a dev build looks like: it carries one format past the shipped one. */
const DEV_SHIPPED = SCHEMA_VERSION - 1;

const base = (): string => join(homedir(), ".counterparts");
let elsewhere: string;
let allowBefore: string | undefined;

beforeEach(() => {
  elsewhere = realpathSync(mkdtempSync(join(tmpdir(), "counterparts-devguard-")));
  allowBefore = process.env[ALLOW_DEV_MIGRATION_ENV];
  delete process.env[ALLOW_DEV_MIGRATION_ENV];
});

afterEach(() => {
  rmSync(base(), { recursive: true, force: true });
  rmSync(elsewhere, { recursive: true, force: true });
  if (allowBefore === undefined) delete process.env[ALLOW_DEV_MIGRATION_ENV];
  else process.env[ALLOW_DEV_MIGRATION_ENV] = allowBefore;
});

/** A store at `dir` written by this build, then stamped one version back. */
function olderStore(dir: string): void {
  const s = Store.open({ dir });
  s.setMeta("schemaVersion", OLD);
  s.close();
}

/** The stamp in the file, read without the store's own open. */
function stamp(dir: string): string | undefined {
  const db = new Database(paths.operational(dir), { readonly: true });
  try {
    return db.query<{ value: string }, []>("SELECT value FROM meta WHERE key = 'schemaVersion'").get()?.value;
  } finally {
    db.close();
  }
}

/** Every pre-migration copy beside the store (`<base>/snapshots`). */
function copies(dir: string): string[] {
  const snaps = join(dirname(dir), "snapshots");
  return existsSync(snaps) ? readdirSync(snaps) : [];
}

/** Open at `dir` as if the shipped format were `shipped`; the error, or null when it opened. */
function openAs(shipped: unknown, dir: string): { error: unknown; migrated: boolean } {
  return withShippedStoreFormat(shipped, () => {
    try {
      const s = Store.open({ dir });
      const migrated = s.migration !== null;
      s.close();
      return { error: null, migrated };
    } catch (error) {
      return { error, migrated: false };
    }
  });
}

describe("a released build is unchanged", () => {
  test("the shipped format equal to this build's: an older store at the default path migrates, copy first, as before", () => {
    const dir = defaultDataDir();
    olderStore(dir);
    const r = openAs(SCHEMA_VERSION, dir);
    expect(r.error).toBeNull();
    expect(r.migrated).toBe(true);
    expect(stamp(dir)).toBe(NEW);
    expect(copies(dir).length).toBe(1);
  });

  test("a current store and a fresh one at the default path open as before, even under a dev build (they don't migrate)", () => {
    const dir = defaultDataDir();
    // Fresh: no version yet, so there is nothing to upgrade.
    expect(openAs(DEV_SHIPPED, dir).error).toBeNull();
    expect(stamp(dir)).toBe(NEW);
    // Current: the steady-state open never reaches the guard.
    expect(openAs(DEV_SHIPPED, dir).error).toBeNull();
    expect(copies(dir)).toEqual([]);
  });
});

describe("a dev build at the default store", () => {
  test("refuses with the sentence and writes nothing: no copy, the stamp unchanged", () => {
    const dir = defaultDataDir();
    olderStore(dir);
    const { error } = openAs(DEV_SHIPPED, dir);
    expect(isStoreError(error, "UNRELEASED_FORMAT_REFUSED")).toBe(true);
    const remedy = String((error as StoreError).detail["remedy"]);
    expect(remedy).toContain(`This build carries store format ${NEW}, which no release has shipped, so it won't upgrade your default memory`);
    expect(remedy).toContain(`set ${ALLOW_DEV_MIGRATION_ENV}=1`);
    expect(stamp(dir)).toBe(OLD);
    expect(copies(dir)).toEqual([]);
    // And the release that wrote it still opens it.
    expect(openAs(SCHEMA_VERSION, dir).error).toBeNull();
  });

  test("the doors say it in plain words: the CLI prints the sentence, a hook's stand-down names it", () => {
    const dir = defaultDataDir();
    olderStore(dir);
    const { error } = openAs(DEV_SHIPPED, dir);
    expect(describeDirRefusal(error)).toBe(String((error as StoreError).detail["remedy"]));
    const fault = describeFault(error);
    expect(fault.code).toBe("UNRELEASED_FORMAT_REFUSED");
    expect(fault.reason).toContain("no release has shipped");
  });

  test("a store reached through a link to the default one is the default one", () => {
    const dir = defaultDataDir();
    olderStore(dir);
    const link = join(elsewhere, "store");
    symlinkSync(dir, link);
    expect(isStoreError(openAs(DEV_SHIPPED, link).error, "UNRELEASED_FORMAT_REFUSED")).toBe(true);
    expect(stamp(dir)).toBe(OLD);
  });

  test(`${ALLOW_DEV_MIGRATION_ENV}=1 migrates it`, () => {
    const dir = defaultDataDir();
    olderStore(dir);
    process.env[ALLOW_DEV_MIGRATION_ENV] = "1";
    const r = openAs(DEV_SHIPPED, dir);
    expect(r.error).toBeNull();
    expect(r.migrated).toBe(true);
    expect(stamp(dir)).toBe(NEW);
  });

  test(`${ALLOW_DEV_MIGRATION_ENV} set to anything but 1 is not the override`, () => {
    const dir = defaultDataDir();
    olderStore(dir);
    process.env[ALLOW_DEV_MIGRATION_ENV] = "0";
    expect(isStoreError(openAs(DEV_SHIPPED, dir).error, "UNRELEASED_FORMAT_REFUSED")).toBe(true);
    expect(stamp(dir)).toBe(OLD);
  });
});

describe("a dev build anywhere else, or with no sane shipped format", () => {
  test("a named store that isn't the default migrates", () => {
    const dir = join(elsewhere, "store");
    olderStore(dir);
    const r = openAs(DEV_SHIPPED, dir);
    expect(r.error).toBeNull();
    expect(r.migrated).toBe(true);
    expect(stamp(dir)).toBe(NEW);
  });

  for (const [what, value] of [
    ["missing", undefined],
    ["null", null],
    ["a string", String(DEV_SHIPPED)],
    ["NaN", Number.NaN],
    ["zero", 0],
    ["negative", -1],
    ["fractional", DEV_SHIPPED + 0.5],
  ] as const) {
    test(`a shipped format that is ${what}: no guard, the default store migrates`, () => {
      const dir = defaultDataDir();
      olderStore(dir);
      const r = openAs(value, dir);
      expect(r.error).toBeNull();
      expect(stamp(dir)).toBe(NEW);
    });
  }
});

describe("a release ships the format it carries", () => {
  test("the check fails on a mismatch and passes on equality", () => {
    expect(shippedFormatMismatch(SCHEMA_VERSION, SCHEMA_VERSION)).toBeNull();
    const said = shippedFormatMismatch(SCHEMA_VERSION + 1, SCHEMA_VERSION);
    expect(said).toContain(`store format is ${String(SCHEMA_VERSION + 1)} (SCHEMA_VERSION) but SHIPPED_STORE_FORMAT says ${String(SCHEMA_VERSION)}`);
    expect(said).toContain("set SHIPPED_STORE_FORMAT in src/core/store/operational.ts to SCHEMA_VERSION first");
  });

  test("the script npm publish and the release job run exits by the real constants", () => {
    const script = join(dirname(import.meta.dir), "tools", "release", "store-format-check.ts");
    const r = spawnSync(process.execPath, [script], { encoding: "utf8", env: { ...process.env } });
    const equal = SCHEMA_VERSION === SHIPPED_STORE_FORMAT;
    expect(r.status).toBe(equal ? 0 : 1);
    expect(r.stderr.includes("SHIPPED_STORE_FORMAT says")).toBe(!equal);
  });
});
