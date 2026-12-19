/**
 * TRY10 (2026-12-18): a meeting answer step keeps its words about them, never in their first person
 * (`onboarding.ts#aboutThem`). Pure function: no store.
 */
import { describe, expect, test } from "bun:test";

import { aboutThem } from "../src/core/onboarding.js";

describe("aboutThem", () => {
  test("first person becomes the third; am and was agree; a sentence start keeps its capital", () => {
    const cases: [string, string][] = [
      ["I'm a nurse... We leave tomorrow to visit my wife's family", "They're a nurse... They leave tomorrow to visit their wife's family"],
      ["Nervous about Thursday: I have a review and my boss is new.", "Nervous about Thursday: they have a review and their boss is new."],
      ["I am tired but I was happy. Our dog met us in the US.", "They're tired but they were happy. Their dog met them in the US."],
      ["We were in Lisbon; it's ours now.", "They were in Lisbon; it's theirs now."],
      ["Honestly? I teach eighth grade science.", "Honestly? They teach eighth grade science."],
      ["I’ve been baking with my kids.", "They've been baking with their kids."],
    ];
    for (const [sent, kept] of cases) expect([sent, aboutThem(sent)]).toEqual([sent, kept]);
  });

  test("an answer already about them, or with no person in it, comes through unchanged", () => {
    for (const s of ["Sam is building a boat.", "Survive until Friday mostly.", "They’re visiting Mimi in May.", "Their trip to the US is in June."]) expect(aboutThem(s)).toBe(s);
  });
});
