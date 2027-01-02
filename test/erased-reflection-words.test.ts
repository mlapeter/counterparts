/**
 * AN ERASE TAKES A REFLECTION'S TITLE TOO, and what earlier erases left in one
 * is cleared once per store (`core/store/reflection-words.ts`). On real stores,
 * through the delete's own hold and sweep and a session's end. Invented words
 * only. Hermetic: a fresh folder per test.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sweepHeldRemovals } from "../src/adapters/cli/removal.js";
import { Counterpart } from "../src/core/counterpart.js";
import { holdForRemoval } from "../src/core/removal-hold.js";
import { OLD_REFLECTION_WORDS_KEY } from "../src/core/store/reflection-words.js";

const WORDS = "Odile keeps the spare greenhouse key under the blue watering can.";
const MARK = "blue watering can";
const DAY = 86_400_000;

let dir: string;
let now: number;
let c: Counterpart;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-reflection-words-"));
  now = Date.UTC(2026, 11, 1, 12);
  c = Counterpart.open({ dir, now: () => now, timeZone: "UTC" });
  for (const d of ["2026-11-29", "2026-11-30", "2026-12-01"]) c.store.advanceClock(d);
});
afterEach(() => {
  c.close();
  rmSync(dir, { recursive: true, force: true });
});

/** A memory, and a reflection whose title says it. */
function reflected(): { id: string; reflection: string; detail: string } {
  const id = c.store.put({ type: "memory", kind: "fact", body: WORDS, salience: { relevance: 0.6, emotional: 0.3, predictive: 0.6 } });
  const begun = c.reflections.begin({ session: "s-1" });
  if (!begun.ok) throw new Error(begun.reason);
  const reflection = begun.bundle.reflection;
  const done = c.reflections.finish({ reflection, session: "s-1", title: `The key under the ${MARK}`, entry: "Small habits say who somebody is, and I like hers.", cites: [id] });
  if (!done.ok) throw new Error(done.reason);
  const { detail } = c.store.reflection(reflection)!;
  expect(detail).toContain(MARK);
  return { id, reflection, detail };
}
function erase(id: string): void {
  expect(holdForRemoval(c.store, id).ok).toBe(true);
  now += DAY + 3_600_000;
  const out = sweepHeldRemovals(c.store, { now });
  expect(out.failed).toEqual([]);
  expect(out.erased.map((e) => e.id)).toEqual([id]);
}
/** The files of the store that hold the words as plain bytes. */
const holding = (): string[] =>
  (readdirSync(dir, { recursive: true }) as string[]).filter((f) => statSync(join(dir, f)).isFile() && readFileSync(join(dir, f)).toString("latin1").includes(MARK)).sort();
const sessionEnd = (): void => void c.sessionEnd({ date: "2026-12-02" });

describe("the title of a reflection that was shown an erased memory", () => {
  test("goes with the erase, and the rest of what its record keeps stays", () => {
    const { id, reflection, detail } = reflected();
    erase(id);
    const after = c.store.reflection(reflection)!;
    expect(after.entry).toContain("redacted");
    expect(after.detail).not.toContain(MARK);
    expect(Object.keys(JSON.parse(after.detail))).toEqual(Object.keys(JSON.parse(detail)));
    expect(holding()).toEqual([]);
  });

  test("left by an earlier version: a session's end clears it, from the rows and from the files, once", () => {
    const { id, reflection, detail } = reflected();
    erase(id);
    // As every version before this one left it.
    c.store["ops"].run("UPDATE reflections SET detail = ? WHERE id = ?", detail, reflection);
    expect(c.store.reflection(reflection)?.detail).toContain(MARK);
    expect(holding()).not.toEqual([]);

    sessionEnd();
    expect(c.store.reflection(reflection)?.detail).not.toContain(MARK);
    expect(c.store.getMeta(OLD_REFLECTION_WORDS_KEY)).toBe("done");
    expect(holding()).toEqual([]);
    expect(c.store.clearOldReflectionWords()).toBeNull();
  });

  test("a reflection nobody redacted keeps its title, and a busy file is tried again", () => {
    const { reflection, detail } = reflected();
    c.store.setMeta(OLD_REFLECTION_WORDS_KEY, "pages");
    sessionEnd();
    expect(c.store.reflection(reflection)?.detail).toBe(detail);
    expect(c.store.getMeta(OLD_REFLECTION_WORDS_KEY)).toBe("done");
  });

  test("an observer changes nothing", () => {
    reflected();
    c.close();
    c = Counterpart.open({ dir, now: () => now, timeZone: "UTC", observer: true });
    sessionEnd();
    expect(c.store.getMeta(OLD_REFLECTION_WORDS_KEY)).toBeUndefined();
  });
});
