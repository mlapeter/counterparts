/**
 * tools/fox-art/build.ts rewrites hooks/sidebar/art/fox from an export folder. Review of #889: it removed the
 * shipped art before reading its input, so a missing or wrong folder wiped it. It now checks every source PNG first.
 * Only the refusing path runs here (the real build rewrites the repository's art).
 */
import { describe, expect, test } from "bun:test";
import { cpSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { FOX_FINAL } from "../hooks/sidebar/hooks/fox-art.js";

const REPO = join(import.meta.dir, "..");
const ART = join(REPO, "hooks/sidebar/art/fox");
/** A folder with a file of every source name the build needs, each a stand-in (not a PNG). */
function EXPORT_LIKE(): string {
  const dir = mkdtempSync(join(tmpdir(), "fox-art-names-"));
  for (const n of Object.keys(FOX_FINAL.png.frames)) writeFileSync(join(dir, `${n}.png`), "x");
  for (const n of Object.keys(FOX_FINAL.png.fx)) writeFileSync(join(dir, `fx-${n}.png`), "x");
  return dir;
}

describe("tools/fox-art/build.ts", () => {
  test("a source folder missing the frames (or missing outright) changes nothing and says what is missing", () => {
    const before = readdirSync(ART).map((n) => `${n}:${String(statSync(join(ART, n)).mtimeMs)}`).sort();
    const empty = mkdtempSync(join(tmpdir(), "fox-art-src-"));
    try {
      for (const src of [empty, join(empty, "nope")]) {
        const r = Bun.spawnSync([process.execPath, join(REPO, "tools/fox-art/build.ts"), src], { stderr: "pipe", stdout: "pipe" });
        expect(r.exitCode).not.toBe(0);
        expect(r.stderr.toString()).toContain("source PNGs missing");
        expect(r.stderr.toString()).toContain("nothing changed");
      }
      // every file present, none a PNG: the decode fails before anything is removed
      const bad = join(empty, "bad");
      const names = EXPORT_LIKE();
      cpSync(names, bad, { recursive: true });
      rmSync(names, { recursive: true, force: true });
      const r = Bun.spawnSync([process.execPath, join(REPO, "tools/fox-art/build.ts"), bad], { stderr: "pipe", stdout: "pipe" });
      expect(r.exitCode).not.toBe(0);
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
    const after = readdirSync(ART).map((n) => `${n}:${String(statSync(join(ART, n)).mtimeMs)}`).sort();
    expect(after).toEqual(before);
  });
});
