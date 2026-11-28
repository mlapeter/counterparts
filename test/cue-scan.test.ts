/**
 * THE CUE SCAN (2026-11-28, long-prompt stage 2 step 2): which of a turn's
 * distinct words get a rarity, and so may become cues (`recall/cues.ts#cueScanTokens`).
 * Pure function tests on made-up text; no store.
 */
import { describe, expect, test } from "bun:test";

import { cueScanTokens } from "../src/core/recall/cues.js";
import { TUNABLES, withTunables } from "../src/core/recall/tunables.js";
import { tokenize } from "../src/core/store/index.js";

/** The scan as it was before the switch existed, copied from the old `activate.ts` loop. */
function oldScan(text: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const tok of tokenize(text)) {
    if (tok.length < TUNABLES.MIN_CUE_LENGTH || seen.has(tok)) continue;
    seen.add(tok);
    out.push(tok);
    if (out.length >= TUNABLES.MAX_CUES * 3) break;
  }
  return out;
}

/** `n` distinct made-up words, w0000 … , each once, space-separated (5 chars + a space each). */
function words(n: number, prefix = "w"): string {
  return Array.from({ length: n }, (_, i) => `${prefix}${String(i).padStart(4, "0")}`).join(" ");
}

const ON = (over: Partial<typeof TUNABLES> = {}) => withTunables({ CUE_SCAN_LONG: true, ...over });

describe("cueScanTokens", () => {
  test("off: byte-identical to the old 72-word loop, short and long", () => {
    const off = withTunables({ CUE_SCAN_LONG: false });
    for (const text of ["", "an ok go", "the lighthouse almanac", words(50), words(72), words(73), words(500), `${words(300)} ${words(300)}`]) {
      expect(cueScanTokens(text, off)).toEqual(oldScan(text));
    }
    expect(cueScanTokens(words(500), off)).toHaveLength(72);
    // The shipped default is the one measured: see the recall NOTES, "the cue scan".
    expect(cueScanTokens(words(500), TUNABLES)).toEqual(TUNABLES.CUE_SCAN_LONG ? cueScanTokens(words(500), ON()) : oldScan(words(500)));
  });

  test("on, at or under the threshold: the old scan, byte for byte", () => {
    const t = ON({ CUE_SCAN_LONG_CHARS: 2000 });
    const at = words(400).slice(0, 2000);
    expect(at.length).toBe(2000);
    expect(cueScanTokens(at, t)).toEqual(oldScan(at));
    expect(cueScanTokens(at.slice(0, 1999), t)).toEqual(oldScan(at.slice(0, 1999)));
  });

  test("on, one char over the threshold: head and tail", () => {
    const t = ON({ CUE_SCAN_LONG_CHARS: 2000, CUE_SCAN_HEAD: 72, CUE_SCAN_TAIL: 72 });
    const over = `${words(400).slice(0, 2000)}x`;
    expect(over.length).toBe(2001);
    const got = cueScanTokens(over, t);
    const all = [...new Set(tokenize(over).filter((w) => w.length >= 3))];
    expect(got).toHaveLength(144);
    expect(got.slice(0, 72)).toEqual(all.slice(0, 72));
    expect(got.slice(72)).toEqual(all.slice(-72));
  });

  test("the tail is the last distinct words not in the head, in text order; head and tail never overlap", () => {
    const t = ON({ CUE_SCAN_LONG_CHARS: 0, CUE_SCAN_HEAD: 3, CUE_SCAN_TAIL: 3 });
    // A head word repeated at the end is not taken again; a tail word's last place counts.
    const text = "alpha bravo charlie delta echo foxtrot golf alpha hotel delta india";
    expect(cueScanTokens(text, t)).toEqual(["alpha", "bravo", "charlie", "hotel", "delta", "india"]);
  });

  test("a text with no more distinct words than head plus tail gives them all", () => {
    const t = ON({ CUE_SCAN_LONG_CHARS: 0, CUE_SCAN_HEAD: 36, CUE_SCAN_TAIL: 36 });
    const text = `${words(60)} ${words(60)}`;
    expect(new Set(cueScanTokens(text, t))).toEqual(new Set(tokenize(words(60))));
  });

  test("an unbounded head takes every distinct word; a zero tail takes none", () => {
    const text = words(900);
    expect(cueScanTokens(text, ON({ CUE_SCAN_LONG_CHARS: 0, CUE_SCAN_HEAD: Infinity, CUE_SCAN_TAIL: 0 }))).toHaveLength(900);
    expect(cueScanTokens(text, ON({ CUE_SCAN_LONG_CHARS: 0, CUE_SCAN_HEAD: 300, CUE_SCAN_TAIL: 0 }))).toEqual(tokenize(text).slice(0, 300));
  });

  test("short words never enter the scan", () => {
    const t = ON({ CUE_SCAN_LONG_CHARS: 0, CUE_SCAN_HEAD: 2, CUE_SCAN_TAIL: 2 });
    expect(cueScanTokens("go ok alpha be bravo is charlie at delta", t)).toEqual(["alpha", "bravo", "charlie", "delta"]);
  });
});
