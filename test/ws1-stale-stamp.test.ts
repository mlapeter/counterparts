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
import { hashText } from "../src/core/store/index.js";
import { BRIEFING_KEY, BRIEFING_REMOVALS_KEY, STALE_WAKE_LINE, WAKE_SHOWN_KEY, briefingStale, readSentinel } from "../src/core/self/index.js";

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
  // `<seq>:<hash>` since WS2: the stamp speaks for the bundle it was written with.
  expect(cp.store.getMeta(BRIEFING_REMOVALS_KEY)).toBe(`${String(cp.store.removalSeq())}:${hashText(cp.store.getMeta(BRIEFING_KEY) ?? "")}`);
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

test("a hold and its republish landing between a reader's two reads never pair the old words with the new stamp", () => {
  const { victim } = seed();
  const other = Counterpart.open({ dir });
  try {
    const real = cp.store.getMeta.bind(cp.store);
    let fired = false;
    // The other process commits the hold and its republish at the moment this
    // reader reads the stamp: before the bundle read on this build, between
    // the two on one that read the bundle first.
    cp.store.getMeta = (key: string): string | undefined => {
      if (key === BRIEFING_REMOVALS_KEY && !fired) {
        fired = true;
        holdForRemoval(other.store, victim);
        expect(other.refreshWake({ at: AT, trigger: "removal", budgetBytes: 9000 }).reason).toBe("rendered");
      }
      return real(key);
    };
    const read = cp.self.wake().text;
    expect(fired).toBe(true);
    expect(read).not.toContain("marmalade-quill");
  } finally {
    other.close();
  }
});

test("the last stand-in, when not even the least wake composes: a whole bundle that says why — intact, ok, no memory", () => {
  const { victim } = seed();
  holdForRemoval(cp.store, victim);
  cp.store.setMeta(WAKE_SHOWN_KEY, "");
  cp.self.minimalWake = (): string => {
    throw new Error("the page would not read");
  };
  const w = cp.self.wake();
  expect(w.ok).toBe(true);
  expect(readSentinel(w.text).intact).toBe(true);
  expect(w.text).toContain(STALE_WAKE_LINE);
  expect(w.text).not.toContain("marmalade-quill");
  expect(cp.self.events("self.wake.stale").map((e) => e.data?.["served"])).toEqual(["line"]);
  // A delivery too: the preface goes on, and it is still whole.
  const d = cp.wake(12000, { date: AT });
  expect(d.ok).toBe(true);
  expect(d.text).not.toContain("marmalade-quill");
});
