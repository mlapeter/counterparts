/**
 * The sidebar fox's picture tier, built from the art agent's PNG export
 * (2026-10-12). Reads `<src>/<frame>.png` and `<src>/fx-<name>.png` (native
 * art pixels x 8, palette or RGBA PNGs), and writes:
 *
 *   hooks/sidebar/art/fox/<key>.png   every frame, and every frame + effects
 *                                     pair a moment draws, at x SCALE (crisp)
 *
 *   hooks/sidebar/hooks/fox-art-native.ts
 *                                     the frames an effect with no PNG of its
 *                                     own is laid over, as native art-pixel
 *                                     rows (round 9 batch 4, 2026-12-01)
 *
 * The mod reads them as files under `$.plugin.root` (an `Image` `{ file }` on
 * the terminal, the bytes once for the desktop's Svg); `fox.ts#PNG_FRAMES` names
 * the same set from the art data, and `PNG_SCALE` must match --scale.
 *
 * Prebuilt or laid at run time: a frame + effects pair is prebuilt only when every
 * effect in it has a PNG of its own (`png.fx`). Batch 4's effects have none (the
 * plugin's 512-file limit): the mod lays them over the frame as it draws, in every
 * tier, the picture's from fox-art-native.ts (`fox.ts#pngPixels`; the desktop's
 * Svg draws them as rects over the frame's PNG). (Until
 * 2026-10-14 this also wrote hooks/sidebar/hooks/fox-png.ts, the PNGs as
 * base64; the plugin directory's validator refuses a module that looks like
 * encoded data.)
 *
 * The frame names, effects and their places come from the art data module
 * (`hooks/sidebar/hooks/fox-art.ts`), so an art fix is: merge the new data
 * into fox-art.ts (the sextant frames into fox-art-sextant.ts since
 * 2026-12-01: the art outgrew 256 KiB a file), run this on the new PNG
 * folder, commit both.
 *
 * Usage: bun tools/fox-art/build.ts <png folder> [--scale 3]
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync, inflateSync } from 'node:zlib';

import { FOX_FINAL } from '../../hooks/sidebar/hooks/fox-art.js';

type Rgba = { w: number; h: number; px: Uint8Array };

const NATIVE = FOX_FINAL.png.scale; // the export's art pixel, in PNG pixels

function decode(buf: Uint8Array): Rgba {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let o = 8;
  let w = 0, h = 0, depth = 8, type = 6;
  let plte: Uint8Array | null = null;
  let trns: Uint8Array | null = null;
  const idat: Uint8Array[] = [];
  while (o < buf.length) {
    const len = dv.getUint32(o);
    const name = String.fromCharCode(...buf.subarray(o + 4, o + 8));
    const data = buf.subarray(o + 8, o + 8 + len);
    if (name === 'IHDR') {
      w = dv.getUint32(o + 8);
      h = dv.getUint32(o + 12);
      depth = data[8] ?? 8;
      type = data[9] ?? 6;
      if ((data[12] ?? 0) !== 0) throw new Error('interlaced PNGs are not read');
    } else if (name === 'PLTE') plte = data;
    else if (name === 'tRNS') trns = data;
    else if (name === 'IDAT') idat.push(data);
    o += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const channels = type === 6 ? 4 : type === 2 ? 3 : type === 4 ? 2 : 1;
  const bitsPx = depth * channels;
  const stride = Math.ceil((w * bitsPx) / 8);
  const bpp = Math.max(1, bitsPx / 8);
  const lines = new Uint8Array(stride * h);
  let prev = new Uint8Array(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)] ?? 0;
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const out = new Uint8Array(stride);
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? (out[i - bpp] ?? 0) : 0;
      const b = prev[i] ?? 0;
      const c = i >= bpp ? (prev[i - bpp] ?? 0) : 0;
      const x = line[i] ?? 0;
      let v = x;
      if (f === 1) v = x + a;
      else if (f === 2) v = x + b;
      else if (f === 3) v = x + ((a + b) >> 1);
      else if (f === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
      }
      out[i] = v & 255;
    }
    lines.set(out, y * stride);
    prev = out;
  }
  const px = new Uint8Array(w * h * 4);
  const sample = (y: number, i: number): number => {
    // the i-th sample of row y, at this bit depth
    if (depth === 8) return lines[y * stride + i] ?? 0;
    const bit = i * depth;
    const byte = lines[y * stride + (bit >> 3)] ?? 0;
    return (byte >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const d = (y * w + x) * 4;
      if (type === 3) {
        const k = sample(y, x);
        px[d] = plte?.[k * 3] ?? 0;
        px[d + 1] = plte?.[k * 3 + 1] ?? 0;
        px[d + 2] = plte?.[k * 3 + 2] ?? 0;
        px[d + 3] = trns !== null && k < trns.length ? (trns[k] ?? 255) : 255;
      } else if (type === 6 && depth === 8) {
        for (let c = 0; c < 4; c++) px[d + c] = sample(y, x * 4 + c);
      } else throw new Error(`PNG type ${String(type)} at depth ${String(depth)} is not read`);
    }
  }
  return { w, h, px };
}

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = (CRC[(c ^ b) & 255] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(name: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  out.set([...name].map(c => c.charCodeAt(0)), 4);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc(out.subarray(4, 8 + data.length)));
  return out;
}

function encode(img: Rgba): Uint8Array {
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, img.w);
  dv.setUint32(4, img.h);
  ihdr.set([8, 6, 0, 0, 0], 8);
  const raw = new Uint8Array((img.w * 4 + 1) * img.h);
  for (let y = 0; y < img.h; y++) raw.set(img.px.subarray(y * img.w * 4, (y + 1) * img.w * 4), y * (img.w * 4 + 1) + 1);
  const sig = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', new Uint8Array(0))]);
}

/** Native art pixels x NATIVE down to x scale, by sampling each art pixel's centre: crisp. */
function rescale(img: Rgba, scale: number): Rgba {
  const aw = Math.round(img.w / NATIVE), ah = Math.round(img.h / NATIVE);
  const w = aw * scale, h = ah * scale;
  const px = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sx = Math.floor(x / scale) * NATIVE + (NATIVE >> 1), sy = Math.floor(y / scale) * NATIVE + (NATIVE >> 1);
      px.set(img.px.subarray((sy * img.w + sx) * 4, (sy * img.w + sx) * 4 + 4), (y * w + x) * 4);
    }
  }
  return { w, h, px };
}

/** `top` over `base` at (x, y), clipped; alpha over. */
function over(base: Rgba, top: Rgba, x0: number, y0: number): Rgba {
  const px = base.px.slice();
  for (let y = 0; y < top.h; y++) {
    for (let x = 0; x < top.w; x++) {
      const X = x0 + x, Y = y0 + y;
      if (X < 0 || Y < 0 || X >= base.w || Y >= base.h) continue;
      const s = (y * top.w + x) * 4, d = (Y * base.w + X) * 4;
      const a = (top.px[s + 3] ?? 0) / 255;
      if (a === 0) continue;
      for (let c = 0; c < 3; c++) px[d + c] = Math.round((top.px[s + c] ?? 0) * a + (px[d + c] ?? 0) * (1 - a));
      px[d + 3] = Math.max(px[d + 3] ?? 0, top.px[s + 3] ?? 0);
    }
  }
  return { w: base.w, h: base.h, px };
}

/** The key a frame and its effects are drawn under: `nap1+zSmall+z`. */
export function pngKey(frame: string, fx: readonly (readonly [string, string])[]): string {
  return [frame, ...fx.map(f => f[0])].join('+');
}

function main(): void {
  const args = process.argv.slice(2);
  const src = args.find(a => !a.startsWith('--'));
  if (src === undefined) throw new Error('usage: bun tools/fox-art/build.ts <png folder> [--scale 3]');
  const si = args.indexOf('--scale');
  const scale = si >= 0 ? Number(args[si + 1]) : 3;
  const root = join(import.meta.dir, '..', '..', 'hooks', 'sidebar');
  const outDir = join(root, 'art', 'fox');
  // Every source file is there before anything is removed: a wrong or missing folder leaves the shipped art as it is.
  const need = [...Object.keys(FOX_FINAL.png.frames).map(n => `${n}.png`), ...Object.keys(FOX_FINAL.png.fx).map(n => `fx-${n}.png`)];
  const missing = need.filter(f => !existsSync(join(src, f)));
  if (missing.length > 0) {
    throw new Error(`${src}: ${String(missing.length)} of ${String(need.length)} source PNGs missing (${missing.slice(0, 5).join(', ')}${missing.length > 5 ? ', ...' : ''}); nothing changed`);
  }
  // Every source is read and decoded before the old art goes, so a corrupt file cannot wipe it either.
  const read = (file: string): Rgba => rescale(decode(new Uint8Array(readFileSync(join(src, file)))), scale);
  const frames = new Map<string, Rgba>();
  for (const name of Object.keys(FOX_FINAL.png.frames)) frames.set(name, read(`${name}.png`));
  const fx = new Map<string, Rgba>();
  for (const name of Object.keys(FOX_FINAL.png.fx)) fx.set(name, read(`fx-${name}.png`));
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  const places = FOX_FINAL.png.fxPlace as Record<string, readonly number[]>;
  const out = new Map<string, Rgba>(frames);
  // The frames a run-time effect is laid over (fox-art-native.ts), each at x 1.
  const laid = new Set<string>();
  for (const steps of Object.values(FOX_FINAL.moments) as unknown as (readonly unknown[])[][]) {
    for (const step of steps) {
      const [frame, , ...rest] = step as [string, number, ...[string, string][]];
      if (rest.length === 0) continue;
      if (!prebuilt(rest)) {
        laid.add(frame);
        continue;
      }
      let img = frames.get(frame);
      if (img === undefined) throw new Error(`no frame ${frame}`);
      for (const [name, place] of rest) {
        const f = fx.get(name), p = places[place];
        if (f === undefined || p === undefined) throw new Error(`no effect ${name} at ${place}`);
        img = over(img, f, (p[0] ?? 0) * scale, (p[1] ?? 0) * scale);
      }
      out.set(pngKey(frame, rest), img);
    }
  }
  let bytes = 0;
  for (const [key, img] of out) {
    const png = encode(img);
    bytes += png.length;
    writeFileSync(join(outDir, `${key}.png`), png);
  }
  const first = out.values().next().value as Rgba;
  console.log(`${String(out.size)} PNGs, ${String(bytes)} bytes, ${String(first.w)} x ${String(first.h)}`);
  const native = new Map([...laid].sort().map(name => [name, rescale(decode(new Uint8Array(readFileSync(join(src, `${name}.png`)))), 1)] as const));
  writeFileSync(join(root, 'hooks', 'fox-art-native.ts'), nativeModule(native));
  console.log(`fox-art-native.ts: ${String(native.size)} frames (${[...native.keys()].join(', ')})`);
}

/** Whether a frame + effects pair is prebuilt as a PNG: every effect in it has a PNG of its own (fox.ts#PNG_FRAMES, the same rule). */
function prebuilt(fx: readonly (readonly [string, string])[]): boolean {
  return fx.every(([name]) => name in FOX_FINAL.png.fx);
}

/**
 * The frames as rows of palette letters (base 36, '.' transparent), one letter an art pixel, and their palette: what
 * fox.ts lays a run-time effect over for the picture. Fully opaque or fully clear pixels only (the art's are).
 */
function nativeModule(frames: ReadonlyMap<string, Rgba>): string {
  const colours = new Set<string>();
  const hex = (px: Uint8Array, i: number): string => `#${[px[i], px[i + 1], px[i + 2]].map(v => (v ?? 0).toString(16).padStart(2, '0')).join('')}`;
  for (const img of frames.values()) {
    for (let i = 0; i < img.px.length; i += 4) {
      const a = img.px[i + 3] ?? 0;
      if (a !== 0 && a !== 255) throw new Error(`a pixel of alpha ${String(a)}: the native rows hold only opaque or clear`);
      if (a === 255) colours.add(hex(img.px, i));
    }
  }
  const palette = [...colours].sort();
  if (palette.length > 36) throw new Error(`${String(palette.length)} colours: more than base 36 letters`);
  const rows: Record<string, string[]> = {};
  for (const [name, img] of frames) {
    const lines: string[] = [];
    for (let y = 0; y < img.h; y++) {
      let line = '';
      for (let x = 0; x < img.w; x++) {
        const i = (y * img.w + x) * 4;
        line += (img.px[i + 3] ?? 0) === 0 ? '.' : palette.indexOf(hex(img.px, i)).toString(36);
      }
      lines.push(line);
    }
    rows[name] = lines;
  }
  const head = `/**
 * Written by tools/fox-art/build.ts: do not edit. The frames a run-time effect (one with no PNG of its own, round 9
 * batch 4) is laid over, as native art pixels: per frame, rows of palette letters (base 36 into \`palette\`; '.' is
 * clear), in the PNGs' box. fox.ts#pngPixels scales them by PNG_SCALE and lays the effects over (fxNative at
 * png.fxPlace), for the terminal's Image as raw pixels.
 */
`;
  return `${head}export const FOX_NATIVE = ${JSON.stringify({ palette, frames: rows }, null, 1)} as const
`;
}

if (import.meta.main) main();
