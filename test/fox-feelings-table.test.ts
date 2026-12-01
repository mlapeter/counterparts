/**
 * The fox's feelings (round 9 batch 2) read a felt word's family off the art's table (`FOX_FINAL.feelings`, the one
 * place in code). The sidebar mod imports nothing from `src/`, so the table is a copy of the wheel's words: this
 * checks it against `src/core/feelings-wheel.ts`. Every wheel entry is in exactly one family, by its home core
 * (happy's `proud` group is `proud`, the rest of happy `joy`), and the aliases are the wheel's.
 */
import { describe, expect, test } from "bun:test";

import { ALIASES, FEELINGS_WHEEL } from "../src/core/feelings-wheel.js";
import { FOX_FINAL } from "../hooks/sidebar/hooks/fox-art.js";

const CORE_FAMILY: Record<string, string> = { happy: "joy", warm: "warm", calm: "calm", curious: "curious", sad: "sad", uneasy: "uneasy", angry: "angry" };

describe("the fox's feelings table", () => {
  test("every wheel word is in exactly one family, by its home core (happy's proud group: proud); no word off the wheel", () => {
    const words = FOX_FINAL.feelings.words as unknown as Record<string, readonly string[]>;
    const familyOf = new Map<string, string>();
    for (const [family, list] of Object.entries(words)) {
      for (const w of list) {
        expect(familyOf.has(w)).toBe(false);
        familyOf.set(w, family);
      }
    }
    expect(familyOf.size).toBe(FEELINGS_WHEEL.length);
    for (const e of FEELINGS_WHEEL) {
      const group = e.ring === "middle" ? e.key : e.ring === "outer" ? e.parent : null;
      const want = group === "proud" ? "proud" : CORE_FAMILY[e.core];
      expect(`${e.key}: ${String(familyOf.get(e.key))}`).toBe(`${e.key}: ${String(want)}`);
    }
    expect(Object.keys(FOX_FINAL.feelings.familyMoment).sort()).toEqual(Object.keys(words).sort());
  });

  test("the aliases are the wheel's, each one's word on the table", () => {
    expect(FOX_FINAL.feelings.aliases as Readonly<Record<string, string>>).toEqual(ALIASES);
    // each alias's word is on the table (fox.ts#feelingOf reads an alias as its word; its tests are the mod's own)
    const all = new Set(Object.values(FOX_FINAL.feelings.words as unknown as Record<string, readonly string[]>).flat());
    for (const word of Object.values(ALIASES)) expect(all.has(word)).toBe(true);
  });
});
