/**
 * WS2 (2026-12-09): WS1's stamp, followed up.
 *
 *   - The stamp speaks for ONE bundle (`<seq>:<hash>`): a bundle written after
 *     a republish by a process that doesn't stamp (an older build's) is
 *     stale, so its words are never served as current. WS1's bare-seq stamp
 *     counts as no stamp.
 *   - A memory held, released, and held again: with and without a republish
 *     between, no reader gets its words.
 *   - An identity element held: out of every reader too.
 *   - A stale bundle that nothing could assemble (the least wake stood in):
 *     the delivery lists nothing as shown under "Still open".
 *
 * Hermetic: one temp dir per test, removed after it.
 */
import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openServer } from "../src/adapters/mcp/index.js";
import { Counterpart } from "../src/core/counterpart.js";
import { holdForRemoval, releaseHold } from "../src/core/removal-hold.js";
import { BRIEFING_KEY, BRIEFING_REMOVALS_KEY, WAKE_SHOWN_KEY, briefingStale, readSentinel } from "../src/core/self/index.js";

const AT = "2026-12-09";
const CEILING = 9000;
const SECRET = "marmalade-quill";
const OTHER_WORD = "hygienist";
let dir: string;
let cp: Counterpart;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-ws2-stamp-"));
  cp = Counterpart.open({ dir });
});

afterEach(() => {
  cp.close();
  rmSync(dir, { recursive: true, force: true });
});

function seed(): { victim: string; other: string } {
  const put = (title: string, body: string): string =>
    cp.store.put({ type: "memory", kind: "fact", title, body, meta: { unresolved: true } } as Parameters<typeof cp.store.put>[0]);
  const victim = put("Lantern spot", `Still deciding where the ${SECRET} lantern goes.`);
  const other = put("Cleaning day", `Still deciding whether the ${OTHER_WORD}'s Tuesday works.`);
  expect(cp.rebrief({ budgetBytes: CEILING, at: AT }).published).toBe(true);
  expect(cp.store.getMeta(BRIEFING_KEY) ?? "").toContain(SECRET);
  return { victim, other };
}

/** Every reader of the bundle in this process: the dashboard's read, a delivery off the published ceiling, one with no date, the dream's. */
function readers(c: Counterpart = cp): Record<string, string> {
  const dream = (c as unknown as { dreams: { ctx: { wake(): string | null } } }).dreams.ctx.wake() ?? "";
  return {
    "self.wake": c.self.wake().text,
    "delivery, another ceiling": c.wake(CEILING + 3000, { date: AT }).text,
    "delivery, no date": c.wake(CEILING, {}).text,
    dream,
  };
}

function carrying(read: Record<string, string>, word: string): string[] {
  return Object.keys(read).filter((k) => (read[k] ?? "").includes(word));
}

test("a bundle written after a republish by a process that doesn't stamp (an older build) is stale: its words are not served", () => {
  const { victim } = seed();
  const old = cp.store.getMeta(BRIEFING_KEY) ?? "";
  expect(holdForRemoval(cp.store, victim).ok).toBe(true);
  expect(cp.refreshWake({ at: AT, trigger: "removal" }).reason).toBe("rendered");
  expect(briefingStale(cp.store)).toBe(false);
  // The older process composed before the hold and writes after the republish: its bundle, no stamp of its own.
  cp.store.setMeta(BRIEFING_KEY, old);
  expect(briefingStale(cp.store)).toBe(true);
  const read = readers();
  expect(carrying(read, SECRET)).toEqual([]);
  // A whole wake on every road, never the old words: the record of the published
  // room describes the newer bundle, so the least wake may be what stands in.
  for (const k of Object.keys(read)) expect({ k, intact: readSentinel(read[k] ?? "").intact }).toEqual({ k, intact: true });
  // The worker's catch-up names it and composes again.
  const out = cp.refreshWake({ at: AT });
  expect(out.triggers).toContain("removal");
  expect(cp.store.getMeta(BRIEFING_KEY) ?? "").not.toContain(SECRET);
  expect(briefingStale(cp.store)).toBe(false);
});

test("an older build's bundle written between the verdict and the read is never served: the bundle judged is the bundle served", () => {
  const { victim } = seed();
  const old = cp.store.getMeta(BRIEFING_KEY) ?? "";
  expect(holdForRemoval(cp.store, victim).ok).toBe(true);
  expect(cp.refreshWake({ at: AT, trigger: "removal" }).reason).toBe("rendered");
  const real = cp.store.getMeta.bind(cp.store);
  let fired = false;
  // The older process writes its bundle the moment this reader has read the current one.
  cp.store.getMeta = (key: string): string | undefined => {
    const v = real(key);
    if (key === BRIEFING_KEY && !fired) {
      fired = true;
      cp.store.setMeta(BRIEFING_KEY, old);
    }
    return v;
  };
  const read = cp.self.wake().text;
  expect(fired).toBe(true);
  expect(read).not.toContain(SECRET);
});

test("WS1's bare-seq stamp counts as no stamp: stale when anything is denied, current when nothing is", () => {
  const { victim } = seed();
  cp.store.setMeta(BRIEFING_REMOVALS_KEY, String(cp.store.removalSeq()));
  expect(briefingStale(cp.store)).toBe(false);
  expect(holdForRemoval(cp.store, victim).ok).toBe(true);
  cp.store.setMeta(BRIEFING_REMOVALS_KEY, String(cp.store.removalSeq()));
  expect(briefingStale(cp.store)).toBe(true);
  expect(carrying(readers(), SECRET)).toEqual([]);
});

test("held, released, held again, with no republish at all: no reader gets its words", () => {
  const { victim } = seed();
  expect(holdForRemoval(cp.store, victim).ok).toBe(true);
  expect(releaseHold(cp.store, victim).ok).toBe(true);
  // Released: the bundle as composed is current again (it was composed before any of it).
  expect(briefingStale(cp.store)).toBe(false);
  expect(holdForRemoval(cp.store, victim).ok).toBe(true);
  expect(briefingStale(cp.store)).toBe(true);
  expect(carrying(readers(), SECRET)).toEqual([]);
});

test("held, republished, released, republished, held again: stale again, no reader gets its words, and the next republish leaves them out", () => {
  const { victim } = seed();
  expect(holdForRemoval(cp.store, victim).ok).toBe(true);
  cp.refreshWake({ at: AT, trigger: "removal" });
  expect(cp.store.getMeta(BRIEFING_KEY) ?? "").not.toContain(SECRET);
  expect(releaseHold(cp.store, victim).ok).toBe(true);
  // Back: the next publish puts its words back in the bundle.
  expect(cp.rebrief({ budgetBytes: CEILING, at: AT }).published).toBe(true);
  expect(cp.store.getMeta(BRIEFING_KEY) ?? "").toContain(SECRET);
  expect(briefingStale(cp.store)).toBe(false);
  expect(holdForRemoval(cp.store, victim).ok).toBe(true);
  expect(briefingStale(cp.store)).toBe(true);
  expect(carrying(readers(), SECRET)).toEqual([]);
  cp.refreshWake({ at: AT });
  expect(cp.store.getMeta(BRIEFING_KEY) ?? "").not.toContain(SECRET);
});

test("held, republished, released, held again before any render: the bundle never had its words back, and none is served", () => {
  const { victim } = seed();
  expect(holdForRemoval(cp.store, victim).ok).toBe(true);
  cp.refreshWake({ at: AT, trigger: "removal" });
  expect(releaseHold(cp.store, victim).ok).toBe(true);
  expect(holdForRemoval(cp.store, victim).ok).toBe(true);
  expect(cp.store.getMeta(BRIEFING_KEY) ?? "").not.toContain(SECRET);
  expect(carrying(readers(), SECRET)).toEqual([]);
});

test("an identity element held: out of every reader, the rest of who I am still there", () => {
  const id = cp.store.put({ type: "memory", kind: "self", band: "identity", title: "How I work", body: `I keep the ${SECRET} ledger before anything else.`, learnedOn: "2026-10-01" });
  cp.store.put({ type: "memory", kind: "self", band: "identity", title: "What I notice", body: `I notice when the ${OTHER_WORD} calls twice.`, learnedOn: "2026-10-01" });
  expect(cp.rebrief({ budgetBytes: CEILING, at: AT }).published).toBe(true);
  expect(cp.store.getMeta(BRIEFING_KEY) ?? "").toContain(SECRET);
  expect(holdForRemoval(cp.store, id).ok).toBe(true);
  const read = readers();
  expect(carrying(read, SECRET)).toEqual([]);
  expect(Object.keys(read).filter((k) => !(read[k] ?? "").includes(OTHER_WORD))).toEqual([]);
});

test("a stale bundle nothing could assemble: the least wake stands in, and the delivery says it showed nothing under Still open", () => {
  const { victim } = seed();
  expect(holdForRemoval(cp.store, victim).ok).toBe(true);
  cp.store.setMeta(WAKE_SHOWN_KEY, "");
  const d = cp.wake(CEILING + 3000, { date: AT });
  expect(d.ok).toBe(true);
  expect(d.text).not.toContain(SECRET);
  expect(d.stillOpenShown ?? []).toEqual([]);
});

test("a chat's delete on a store with no bundle yet composes none", async () => {
  const s = openServer({ dir, session: "dddd4444-0000-4000-8000-000000000004", scope: "/garden" });
  try {
    const id = String((await s.call("remember", { text: `The ${SECRET} lantern hangs in the blue shed.`, about: "owner" })).structuredContent["id"]);
    await s.call("recall", { ids: [id] });
    const out = (await s.call("remember", { remove: { id } })).structuredContent["remove"] as Record<string, unknown>;
    expect(out["reason"]).toBe("held");
    expect(s.counterpart.store.getMeta(BRIEFING_KEY)).toBeUndefined();
  } finally {
    s.counterpart.close();
  }
});
