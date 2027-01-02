/**
 * WHAT A READER'S DRAFT SAYS OF ITS NIGHT GOES WITH IT. The rows of a dream
 * that is on its way are told as part of that night (`night-unfinished.ts`),
 * so the account can refuse all of it together. Two branches each had their own
 * `envelope`, and the one that was kept forgot it, with every test passing.
 */
import { expect, test } from "bun:test";

import { envelope } from "../src/core/sync/merge/queue.js";
import type { ActionDraft } from "../src/core/sync/types.js";

test("a draft's night is on its entry, and one of no night says nothing of it", () => {
  const draft = { id: "mrg_cmp_a_mem_1.r1", kind: "settle", at: 1, payload: { pair: "con_1", how: "both", by: "librarian" } } as unknown as ActionDraft;
  expect(envelope({ ...draft, night: "2027-01-01" }, "cmp_a", 5).night).toBe("2027-01-01");
  expect("night" in envelope(draft, "cmp_a", 5)).toBe(false);
});
