/**
 * PATHS BUILT FROM ROWS STAY INSIDE THEIR FOLDER (#939 security review, H1).
 *
 * A row that came in from a file someone else made (UP1's move-in) can carry
 * any id or kind. The readable export builds `memories/<kind>/<id>.md`,
 * `schemas/<id>.md`, `versions/<id>/…` and the journal's
 * `journal/<year>/<date>-<id>.md` from them, so a `kind` of `../../../x` was a
 * write outside the export folder. Now: a bad segment is named and skipped,
 * and every path is checked inside the target before anything is written.
 *
 * Hermetic: one temp dir per test; the store is made here.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { existsSync, mkdtempSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { exportStore } from "../src/adapters/cli/export.js";
import { journalRelativePath } from "../src/core/self/journal-file.js";
import { Store, isPathSegment } from "../src/core/store/index.js";
import { localStore } from "./up1-local-store.js";

let root = "";
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "cp-up1-paths-")));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/** Every file under `dir`, relative. */
function walk(dir: string, prefix = ""): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix === "" ? e.name : `${prefix}/${e.name}`;
    if (e.isDirectory()) out.push(...walk(join(dir, e.name), rel));
    else out.push(rel);
  }
  return out;
}

describe("H1: a row's id or kind never names a path outside the folder", () => {
  test("one plain segment, and nothing else", () => {
    for (const ok of ["mem_0e07eb668a0c", "fact", "epi_ab-c_d"]) expect(isPathSegment(ok)).toBe(true);
    for (const bad of ["../x", "..", ".", "a/b", "a\\b", "", "x".repeat(129), "kind name", null, 7]) expect(isPathSegment(bad)).toBe(false);
    expect(journalRelativePath({ id: "../../escape", learnedOn: "2026-12-03" })).toBeNull();
    expect(journalRelativePath({ id: "epi_0123456789ab", learnedOn: "2026-12-03" })).toBe("journal/2026/2026-12-03-epi_0123456789ab.md");
  });

  test("a moved-in kind of ../../../x and an id with a slash: named, skipped, nothing written outside the export", async () => {
    const dir = join(root, "store");
    const { heron, kiln } = await localStore(dir);
    const db = new Database(join(dir, "counterparts.sqlite"));
    try {
      db.run("UPDATE memories SET kind = ? WHERE id = ?", ["../../../escaped", heron]);
      db.run("UPDATE memories SET id = ? WHERE id = ?", ["mem_../../../idescape", kiln]);
    } finally {
      db.close();
    }
    const out = join(root, "deep", "a", "b", "out");
    const store = Store.open({ dir, snapshotsDir: join(root, "snapshots") });
    let report: ReturnType<typeof exportStore>;
    try {
      report = exportStore(store, { target: out, plaintext: true, markdown: true });
    } finally {
      store.close();
    }
    expect(report.ok).toBe(true);
    // Both named as not rendered, the slash id without its words.
    expect(report.notRendered).toContain(heron);
    expect(report.notRendered.some((n) => n.includes("isn't a plain name"))).toBe(true);
    expect(report.notRendered.join(" ")).not.toContain("idescape");
    // Nothing outside the export folder: the only things under `root` besides it are what the test made.
    expect(readdirSync(join(root, "deep"))).toEqual(["a"]);
    expect(readdirSync(join(root, "deep", "a"))).toEqual(["b"]);
    expect(readdirSync(join(root, "deep", "a", "b"))).toEqual(["out"]);
    expect(existsSync(join(root, "escaped"))).toBe(false);
    expect(walk(root).filter((p) => p.includes("escape"))).toEqual([]);
    expect(walk(out).every((p) => !p.includes(".."))).toBe(true);
  });
});
