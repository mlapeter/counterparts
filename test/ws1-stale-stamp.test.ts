/**
 * WS1 (2026-12-09): the stamp a publish leaves (`self.briefing.removals`) and
 * what reads it — `briefingStale`, the worker's catch-up (`refreshWake`'s
 * `removal` trigger), and which stand-in `Self#publishedText` served.
 * What a reader is shown is `ws1-held-wake.test.ts`'s; this file holds the
 * stamp to being precise: a release or the sweep's erase of a memory the bundle
 * already left out does not put every reader on the slower road.
 *
 * Hermetic: one temp dir per test, removed after it.
 */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ownerRemoval } from "../src/adapters/cli/removal.js";
import { Counterpart } from "../src/core/counterpart.js";
import { holdForRemoval, releaseHold } from "../src/core/removal-hold.js";
import { BRIEFING_KEY, BRIEFING_REMOVALS_KEY, WAKE_SHOWN_KEY, briefingStale } from "../src/core/self/index.js";

const AT = "2026-12-09";
let dir: string;
let cp: Counterpart;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-ws1-stamp-"));
  cp = Counterpart.open({ dir });
});

afterEach(() => {
  cp.close();
  rmSync(dir, { recursive: true, force: true });
});

function seed(): { victim: string; other: string } {
  const put = (title: string, body: string): string =>
    cp.store.put({ type: "memory", kind: "fact", title, body, meta: { unresolved: true } } as Parameters<typeof cp.store.put>[0]);
  const victim = put("Lantern spot", "Still deciding where the marmalade-quill lantern goes.");
  const other = put("Cleaning day", "Still deciding whether the hygienist's Tuesday works.");
  expect(cp.rebrief({ budgetBytes: 9000, at: AT }).published).toBe(true);
  return { victim, other };
}

test("a publish stamps the removal record's newest row; nothing denied since is not stale", () => {
  seed();
  expect(cp.store.getMeta(BRIEFING_REMOVALS_KEY)).toBe(String(cp.store.removalSeq()));
  expect(briefingStale(cp.store)).toBe(false);
});

test("a hold makes it stale; the worker's refresh names `removal`, republishes without the words, and it is current again", () => {
  const { victim } = seed();
  holdForRemoval(cp.store, victim);
  expect(briefingStale(cp.store)).toBe(true);
  const out = cp.refreshWake({ at: AT });
  expect(out.triggers).toContain("removal");
  expect(out.reason).toBe("rendered");
  expect(cp.store.getMeta(BRIEFING_KEY) ?? "").not.toContain("marmalade-quill");
  expect(briefingStale(cp.store)).toBe(false);
  expect(cp.refreshWake({ at: AT }).reason).toBe("current");
});

test("a release is not a denial: the bundle that left the memory out stays current", () => {
  const { victim } = seed();
  holdForRemoval(cp.store, victim);
  cp.refreshWake({ at: AT });
  expect(releaseHold(cp.store, victim).ok).toBe(true);
  expect(briefingStale(cp.store)).toBe(false);
});

test("the erase of a memory already held when the bundle was composed does not make it stale", () => {
  const { victim } = seed();
  holdForRemoval(cp.store, victim);
  cp.refreshWake({ at: AT });
  ownerRemoval(cp.store, { targetId: victim, actor: "owner", reason: "test", requestedAt: Date.now() });
  expect(cp.store.deniedIds()).toContain(victim);
  expect(briefingStale(cp.store)).toBe(false);
});

test("a bundle with no stamp (an older build's) is stale only when something is denied", () => {
  const { victim } = seed();
  cp.store.setMeta(BRIEFING_REMOVALS_KEY, "");
  expect(briefingStale(cp.store)).toBe(false);
  holdForRemoval(cp.store, victim);
  expect(briefingStale(cp.store)).toBe(true);
});

test("a republish with no ceiling told takes the published one (the delete's door in a chat server)", () => {
  const { victim } = seed();
  holdForRemoval(cp.store, victim);
  const fresh = Counterpart.open({ dir });
  try {
    expect(fresh.budgetBytes()).toBeNull();
    const out = fresh.refreshWake({ at: AT, trigger: "removal" });
    expect(out.reason).toBe("rendered");
    expect(fresh.store.getMeta(BRIEFING_KEY) ?? "").not.toContain("marmalade-quill");
  } finally {
    fresh.close();
  }
});

test("what stood in is said: an assembly while the published room is on record, the least wake when it is not", () => {
  const { victim } = seed();
  holdForRemoval(cp.store, victim);
  cp.self.wake();
  expect(cp.self.events("self.wake.stale").map((e) => e.data?.["served"])).toEqual(["assembled"]);
  cp.store.setMeta(WAKE_SHOWN_KEY, "");
  cp.self.wake();
  expect(cp.self.events("self.wake.stale").map((e) => e.data?.["served"])).toEqual(["assembled", "minimal"]);
});
