/**
 * The retelling detector (C1, 2026-12-16) switched off for a test's scope.
 *
 * Tests of the slot detector and of unsettled pairs build their pairs from two
 * texts one word apart, which C1 now settles at the write before the slot
 * detector reads them. Those tests are about the proposal, not the retelling,
 * so they run with C1 out of reach. `CONTRADICTION_TUNABLES` is readonly by
 * type only (as `slot-fade-fixture.ts`); every write is put back after the test.
 */
import { afterEach, beforeEach } from "bun:test";

import { CONTRADICTION_TUNABLES } from "../src/core/reconsolidation.js";

const tunables = CONTRADICTION_TUNABLES as unknown as { RETELL_COSINE: number };

/** Every test in the calling scope runs with no retelling settled (a cosine no pair reaches). */
export function useRetellOff(): void {
  let prior: number | undefined;
  beforeEach(() => {
    prior = tunables.RETELL_COSINE;
    tunables.RETELL_COSINE = 2;
  });
  afterEach(() => {
    if (prior !== undefined) tunables.RETELL_COSINE = prior;
  });
}
