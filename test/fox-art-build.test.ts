/**
 * tools/fox-art/build.ts rewrites hooks/sidebar/art/fox from an export folder. Review of #889: it removed the
 * shipped art before reading its input, so a missing or wrong folder wiped it. It now checks every source PNG first.
 * Only the refusing path runs here (the real build rewrites the repository's art).
 */
import { describe, expect, test } from "bun:test";
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inflateSync } from "node:zlib";

import { FOX_FINAL } from "../hooks/sidebar/hooks/fox-art.js";
import { FOX_NATIVE } from "../hooks/sidebar/hooks/fox-art-native.js";

const REPO = join(import.meta.dir, "..");
const ART = join(REPO, "hooks/sidebar/art/fox");

/**
 * fox.ts, loaded by path: it imports its siblings without extensions, as the engine loads a hooks module, which the
 * repository's own typecheck (node16 resolution) refuses to follow. Bun runs it as it is; its shape is typed here.
 */
type Step = { frame: string; ms: number; fx: readonly (readonly [string, string])[]; moment: string };
const FOX = (await import(join(REPO, "hooks/sidebar/hooks/fox.ts"))) as {
  PNG_FRAMES: ReadonlySet<string>;
  PNG_SCALE: number;
  PNG_SIZE: readonly [number, number];
  laidFx: (s: Pick<Step, "frame" | "fx">) => boolean;
  momentSteps: (name: string) => Step[];
  pngName: (s: Pick<Step, "frame" | "fx">) => string;
  pngPixels: (s: Pick<Step, "frame" | "fx">) => { width: number; height: number; rgba: Uint8Array } | null;
  stepKey: (s: Pick<Step, "frame" | "fx">) => string;
};
const { PNG_FRAMES, PNG_SCALE, PNG_SIZE, laidFx, momentSteps, pngName, pngPixels, stepKey } = FOX;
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

/** A shipped PNG's RGBA pixels (build.ts writes 8-bit RGBA, filter 0 on every row). */
function decode(file: string): { w: number; h: number; px: Uint8Array } {
  const buf = readFileSync(file);
  let o = 8, w = 0, h = 0;
  const idat: Buffer[] = [];
  while (o < buf.length) {
    const len = buf.readUInt32BE(o);
    const name = buf.toString("latin1", o + 4, o + 8);
    if (name === "IHDR") {
      w = buf.readUInt32BE(o + 8);
      h = buf.readUInt32BE(o + 12);
      expect([buf[o + 16], buf[o + 17]]).toEqual([8, 6]);
    } else if (name === "IDAT") idat.push(buf.subarray(o + 8, o + 8 + len));
    o += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const px = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    expect(raw[y * (w * 4 + 1)]).toBe(0);
    px.set(raw.subarray(y * (w * 4 + 1) + 1, (y + 1) * (w * 4 + 1)), y * w * 4);
  }
  return { w, h, px };
}

const same = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((v, i) => v === b[i]);

describe("the fox's pictures on disk and laid at run time (round 9 batch 4)", () => {
  const steps = Object.keys(FOX_FINAL.moments).flatMap((m) => momentSteps(m));

  test("every PNG the mod can name is on disk, and every PNG on disk is one it names (an effect with no PNG of its own makes no pair)", () => {
    const disk = new Set(readdirSync(ART).filter((n) => n.endsWith(".png")));
    expect([...PNG_FRAMES].map((k) => `${k}.png`).sort()).toEqual([...disk].sort());
    for (const st of steps) expect({ step: stepKey(st), on: disk.has(pngName(st)) }).toEqual({ step: stepKey(st), on: true });
    // the run-time pairs name the frame's own PNG, never a file that is not there
    const laid = steps.filter((st) => laidFx(st));
    expect(laid.length).toBeGreaterThan(0);
    for (const st of laid) expect(pngName(st)).toBe(`${st.frame}.png`);
  });

  test("fox-art-native.ts holds exactly the frames a run-time effect is laid on, each the shipped PNG's own pixels", () => {
    const laidOn = new Set(steps.filter((st) => laidFx(st)).map((st) => st.frame));
    expect(Object.keys(FOX_NATIVE.frames).sort()).toEqual([...laidOn].sort());
    for (const frame of laidOn) {
      const png = decode(join(ART, `${frame}.png`));
      expect([png.w, png.h]).toEqual([...PNG_SIZE]);
      const laid = pngPixels({ frame, fx: [] });
      expect({ frame, same: laid !== null && same(laid.rgba, png.px) }).toEqual({ frame, same: true });
    }
  });

  test("laid at run time, a shipped frame + effect pair comes out pixel for pixel as build.ts wrote it (the composer and the build agree)", () => {
    let checked = 0;
    const seen = new Set<string>();
    for (const st of steps) {
      const key = stepKey(st);
      if (st.fx.length === 0 || laidFx(st) || seen.has(key) || !(st.frame in FOX_NATIVE.frames)) continue;
      seen.add(key);
      const laid = pngPixels(st);
      const png = decode(join(ART, `${key}.png`));
      expect({ key, same: laid !== null && same(laid.rgba, png.px) }).toEqual({ key, same: true });
      checked++;
    }
    // the kits over perk, the leaf over lookR, the spark, the check, the dots over idle...
    expect(checked).toBeGreaterThanOrEqual(20);
    expect(PNG_SCALE).toBe(3);
  });
});
