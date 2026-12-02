/**
 * The desktop's fox: the PNG frame inside an SVG document, the desktop's one
 * picture element (`Svg`, drawn as an image, so the document needs its
 * namespace). A file of its own: it draws, and reads nothing.
 */

import { FOX_FINAL } from './fox-art'
import { HALF_X0, STAGE_COLS, halfPixels, hex6, laidFx, stageRows } from './fox'
import type { Step } from './fox'

/** CSS pixels a half-block pixel takes on the desktop. */
export const SVG_PX = 6

/** The desktop's drawing: rects from the half-block pixels, run-length per row, then the PNG (`png`, base64; '' for none) over them. */
export function foxSvg(step: Pick<Step, 'frame' | 'fx'>, png: string): { source: string; width: number; height: number } {
  const cols = STAGE_COLS
  const H = stageRows('basic') * 2
  const px = halfPixels(step, cols)
  const rects: string[] = []
  for (let y = 0; y < H; y++) {
    let x = 0
    while (x < cols) {
      const c = px[y * cols + x] ?? null
      if (c === null) {
        x++
        continue
      }
      let n = 1
      while (x + n < cols && px[y * cols + x + n] === c) n++
      rects.push(`<rect x="${String(x)}" y="${String(y)}" width="${String(n)}" height="1" fill="${hex6(c)}"/>`)
      x += n
    }
  }
  // The PNG's box over the half-block fox's (the art lines both up: the same footprint, feet on the bottom line).
  const [bw, bh] = FOX_FINAL.half.box
  let image = png === '' ? '' : `<image x="${String(HALF_X0)}" y="${String(H - bh)}" width="${String(bw + 2)}" height="${String(bh)}" preserveAspectRatio="xMidYMax meet" style="image-rendering:pixelated" href="data:image/png;base64,${png}"/>`
  // Effects no PNG holds (round 9 batch 4): the frame's PNG, and the effects as rects over it in its own art pixels, in
  // a box placed as the image is (the same viewport and fit), which clips them at the PNG's edge as build.ts would.
  if (png !== '' && laidFx(step)) {
    const [pw, ph] = FOX_FINAL.png.box
    const box = `x="${String(HALF_X0)}" y="${String(H - bh)}" width="${String(bw + 2)}" height="${String(bh)}"`
    image = `<svg ${box} viewBox="0 0 ${String(pw)} ${String(ph)}" preserveAspectRatio="xMidYMax meet"><image x="0" y="0" width="${String(pw)}" height="${String(ph)}" style="image-rendering:pixelated" href="data:image/png;base64,${png}"/>${fxRects(step)}</svg>`
  }
  // The picture alone when there is one: the half-block fox under it showed as a dark ghost edge on the
  // desktop's light page (2026-10-13); it stays only as the fallback for a frame with no PNG.
  const source = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${String(cols)} ${String(H)}" shape-rendering="crispEdges">${image === '' ? rects.join('') : image}</svg>`
  return { source, width: cols * SVG_PX, height: H * SVG_PX }
}

/** An effect laid at run time, as rects in the PNG's art pixels (`fxNative` at `png.fxPlace`), run-length per row. */
function fxRects(step: Pick<Step, 'frame' | 'fx'>): string {
  const native = FOX_FINAL.fxNative as unknown as Readonly<Record<string, readonly string[]>>
  const places = FOX_FINAL.png.fxPlace as Readonly<Record<string, readonly number[]>>
  const pal = FOX_FINAL.fxPalette as Readonly<Record<string, string>>
  const out: string[] = []
  for (const [name, place] of step.fx) {
    const p = places[place]
    const rows = native[name]
    if (p === undefined || rows === undefined) continue
    rows.forEach((row, y) => {
      const cs = [...row]
      let x = 0
      while (x < cs.length) {
        const c = pal[cs[x] ?? '.']
        if (c === undefined) {
          x++
          continue
        }
        let n = 1
        while (x + n < cs.length && pal[cs[x + n] ?? '.'] === c) n++
        out.push(`<rect x="${String((p[0] ?? 0) + x)}" y="${String((p[1] ?? 0) + y)}" width="${String(n)}" height="1" fill="${hex6(c)}"/>`)
        x += n
      }
    })
  }
  return out.join('')
}
