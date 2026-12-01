/**
 * tools/fox-art/build.ts rewrites hooks/sidebar/art/fox from an export folder. Review of #889: it removed the
 * shipped art before reading its input, so a missing or wrong folder wiped it. It now checks every source PNG first.
 * Only the refusing path runs here (the real build rewrites the repository's art).
 */
import { describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const REPO = join(import.meta.dir, "..");
const ART = join(REPO, "hooks/sidebar/art/fox");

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
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
    const after = readdirSync(ART).map((n) => `${n}:${String(statSync(join(ART, n)).mtimeMs)}`).sort();
    expect(after).toEqual(before);
  });
});
