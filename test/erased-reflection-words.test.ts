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
import { readNight } from "../src/adapters/mcp/nights.js";
import { joinProposalOf } from "../src/core/dream/project-ask.js";
import { eraseWaitsAt, filesOwed, holdForRemoval } from "../src/core/removal-hold.js";
import { openDb } from "../src/core/store/db.js";
import { ERASED_TO_KEY, FILES_ASKED_KEY, FILES_OWED_KEY, OLD_REFLECTION_WORDS_KEY, saidInDetail } from "../src/core/store/reflection-words.js";
import { DATABASE_FILE } from "../src/core/store/paths.js";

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
/** The title and the rest back in a redacted row, as every version before this one left them. */
const asBefore = (reflection: string, detail: string): void => void c.store["ops"].run("UPDATE reflections SET detail = ? WHERE id = ?", detail, reflection);
const titleOf = (id: string): unknown => (readNight(c, id) as { night?: { title?: unknown } }).night?.title;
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
    asBefore(reflection, detail);
    expect(c.store.reflection(reflection)?.detail).toContain(MARK);
    expect(holding()).not.toEqual([]);

    sessionEnd();
    expect(c.store.reflection(reflection)?.detail).not.toContain(MARK);
    expect(c.store.getMeta(OLD_REFLECTION_WORDS_KEY)).toBe("done");
    expect(holding()).toEqual([]);
    expect(c.store.clearOldReflectionWords()).toBeNull();
  });

  test("only a redacted reflection is touched: a finished one and one only begun stay as they were, byte for byte", () => {
    const old = reflected();
    erase(old.id);
    asBefore(old.reflection, old.detail);
    const other = reflected();
    const open = "rfl_begun";
    c.store.openReflection({ id: open, day: c.store.livedDay(), questions: [], shown: [other.id] });
    c.store.updateReflection(open, { detail: { beliefCandidates: [["cand_1", { subject: "me", statement: WORDS, sources: [other.id] }]] } });
    const before = [other.reflection, open].map((id) => JSON.stringify(c.store.reflection(id)));

    expect(c.store.clearOldReflectionWords()).toBe(1);
    expect(c.store.reflection(old.reflection)?.detail).not.toContain(MARK);
    expect([other.reflection, open].map((id) => JSON.stringify(c.store.reflection(id)))).toEqual(before);
    expect(titleOf(other.reflection)).toBe(`The key under the ${MARK}`);
    expect(titleOf(old.reflection)).toBeNull();
  });

  test("a store where nothing was erased is marked done, its titles kept and its file not rewritten", () => {
    const { reflection, detail } = reflected();
    expect(c.store.clearOldReflectionWords()).toBe(0);
    expect(c.store.getMeta(OLD_REFLECTION_WORDS_KEY)).toBe("done");
    expect(c.store.reflection(reflection)?.detail).toBe(detail);
  });

  test("erased by an older version the store went back to for a while: cleared once more, rows and files, and what this one erases is never looked for", () => {
    const first = reflected();
    erase(first.id);
    sessionEnd();
    expect(c.store.clearOldReflectionWords()).toBeNull();
    const own = reflected();
    erase(own.id);
    expect(c.store.clearOldReflectionWords()).toBeNull();
    // As an older one does it: no word of how many were erased, and the title left.
    const to = c.store.getMeta(ERASED_TO_KEY)!;
    const old = reflected();
    erase(old.id);
    asBefore(old.reflection, old.detail);
    c.store.setMeta(ERASED_TO_KEY, to);
    // And one by this version after it: that doesn't hide the other.
    erase(c.store.put({ type: "memory", kind: "fact", body: "Seven barges went by before noon." }));
    expect(holding()).not.toEqual([]);
    c.sessionEnd({ date: "2026-12-09" });
    sweepHeldRemovals(c.store, { now });
    expect(c.store.reflection(old.reflection)?.detail).not.toContain(MARK);
    expect(holding()).toEqual([]);
    expect([c.store.getMeta(OLD_REFLECTION_WORDS_KEY), filesOwed(c.store), c.store.clearOldReflectionWords()]).toEqual(["done", null, null]);
  });

  test("a line written after the erase stays", () => {
    const { id, reflection, detail } = reflected();
    erase(id);
    asBefore(reflection, JSON.stringify({ ...JSON.parse(detail), line: "A quiet night, and a good one." }));
    expect(c.store.clearOldReflectionWords()).toBe(1);
    expect(JSON.parse(c.store.reflection(reflection)!.detail)).toMatchObject({ title: "", line: "A quiet night, and a good one." });
  });

  test("a busy file is left as it was, and tried again", () => {
    const { id, reflection, detail } = reflected();
    erase(id);
    asBefore(reflection, detail);
    c.store["ops"].exec("PRAGMA busy_timeout = 0");
    const other = openDb(join(dir, DATABASE_FILE));
    other.exec("BEGIN IMMEDIATE");
    expect(c.store.clearOldReflectionWords()).toBeNull();
    expect(c.store.getMeta(OLD_REFLECTION_WORDS_KEY)).toBeUndefined();
    expect(c.store.reflection(reflection)?.detail).toBe(detail);
    other.exec("ROLLBACK");

    other.close();
    expect(c.store.clearOldReflectionWords()).toBe(1);
    expect(c.store.getMeta(OLD_REFLECTION_WORDS_KEY)).toBe("done");
  });

  test("someone reading holds the log: the rows are emptied once, and `done` is said only when the log is clear", () => {
    const { id, reflection, detail } = reflected();
    erase(id);
    asBefore(reflection, detail);
    const reader = openDb(join(dir, DATABASE_FILE));
    reader.exec("BEGIN");
    reader.get("SELECT COUNT(*) AS n FROM reflections");
    const began = performance.now();
    expect(c.store.clearOldReflectionWords()).toBe(1);
    expect(c.store.clearOldReflectionWords()).toBe(0);
    expect(performance.now() - began).toBeLessThan(2_000); // never the five seconds a write waits
    expect(c.store.getMeta(OLD_REFLECTION_WORDS_KEY)).toBe("log");
    expect(c.store.reflection(reflection)?.detail).not.toContain(MARK);
    expect(holding()).not.toEqual([]);

    // The rows are not gone over again: a title put there now is left alone.
    asBefore(reflection, JSON.stringify({ title: "A quiet night" }));
    reader.exec("COMMIT");
    reader.close();
    sessionEnd();
    expect(c.store.getMeta(OLD_REFLECTION_WORDS_KEY)).toBe("done");
    expect(JSON.parse(c.store.reflection(reflection)!.detail).title).toBe("A quiet night");
    expect(holding()).toEqual([]);
  });

  test("words long enough for pages of their own are zeroed there too, and the connection goes back to what it was", () => {
    const { id, reflection, detail } = reflected();
    erase(id);
    asBefore(reflection, JSON.stringify({ ...JSON.parse(detail), closeLine: `${MARK}. `.repeat(1_500) }));
    const fast = JSON.stringify(c.store["ops"].get("PRAGMA secure_delete"));
    expect(c.store.clearOldReflectionWords()).toBe(1);
    expect(holding()).toEqual([]);
    expect(JSON.stringify(c.store["ops"].get("PRAGMA secure_delete"))).toBe(fast);
  });

  test("written again after the erase, an older copy of it stays in the file: the next sweep writes the files anew, once, and nowhere else", () => {
    // Nothing found: nothing asked for.
    const clean = reflected();
    sessionEnd();
    expect([filesOwed(c.store), eraseWaitsAt(c.store)]).toEqual([null, null]);
    c.store.updateMeta(OLD_REFLECTION_WORDS_KEY, () => null);
    c.store.updateMeta(FILES_ASKED_KEY, () => null);

    erase(clean.id);
    // Long enough for pages of their own, and then shorter: those pages are free, and still say it.
    asBefore(clean.reflection, JSON.stringify({ ...JSON.parse(clean.detail), closeLine: `${MARK} gull `.repeat(1_500) }));
    asBefore(clean.reflection, clean.detail);
    sessionEnd();
    expect(holding()).not.toEqual([]);
    expect(filesOwed(c.store)).not.toBeNull();
    expect(eraseWaitsAt(c.store)).not.toBeNull();

    const did: string[] = [];
    sweepHeldRemovals(c.store, { onStep: (n) => void did.push(n) });
    expect(did).toEqual(["store file", "index file", "done"]);
    expect([holding(), filesOwed(c.store), eraseWaitsAt(c.store)]).toEqual([[], null, null]);
    sessionEnd();
    did.length = 0;
    sweepHeldRemovals(c.store, { onStep: (n) => void did.push(n) });
    expect(did).toEqual([]);
  });

  test("a store that the build before this one cleaned is asked too: owed where an erase had emptied a row, and nowhere else", () => {
    const { id } = reflected();
    const asked = (): string | null => {
      c.store.setMeta(OLD_REFLECTION_WORDS_KEY, "done");
      c.store.updateMeta(FILES_ASKED_KEY, () => null);
      // Looked at once more, since that build didn't count what it erased: nothing there.
      expect(c.store.clearOldReflectionWords() ?? 0).toBe(0);
      const owed = filesOwed(c.store);
      // Once: whoever does it takes the note away, and it isn't put back.
      c.store.updateMeta(FILES_OWED_KEY, () => null);
      expect(c.store.clearOldReflectionWords()).toBeNull();
      expect(filesOwed(c.store)).toBeNull();
      return owed;
    };
    expect(asked()).toBeNull();
    erase(id);
    expect(asked()).not.toBeNull();

    // And one marked under the first name only.
    c.store.updateMeta(OLD_REFLECTION_WORDS_KEY, () => null);
    c.store.updateMeta(FILES_ASKED_KEY, () => null);
    c.store.setMeta("erase.reflection-words", "done");
    expect(c.store.clearOldReflectionWords()).toBe(0);
    expect(filesOwed(c.store)).not.toBeNull();
  });

  test("an observer changes nothing", () => {
    reflected();
    c.close();
    c = Counterpart.open({ dir, now: () => now, timeZone: "UTC", observer: true });
    sessionEnd();
    expect(c.store.getMeta(OLD_REFLECTION_WORDS_KEY)).toBeUndefined();
  });
});

describe("what a detail says in words", () => {
  const join1 = { into: "/work/Green House", folder: "/work/shed", days: 3, subjects: ["Odile"], day: 4, intoProject: null, folderProject: null };
  const detail = {
    title: "Odile",
    line: "Odile",
    counts: { cites: 2 },
    refusedCites: ["Odile:not-shown"],
    closeProposed: ["mem_1a"],
    selfClosed: [{ id: "mem_2b", why: "done", shows: "mem_3c" }],
    closeLine: "I closed one thing.",
    coreDecided: [{ id: "mem_4d", decision: "keep", why: "true" }],
    joinProposed: join1,
    joinLine: "Shall I join them?",
    beliefCandidates: [["cand_1", { subject: "me", statement: "Patient", sources: ["mem_5e"] }], ["cand_2", { subject: "Odile", statement: "Kind", sources: [] }]],
    candidatesDecided: [["cand_1", "let-go"]],
    build: "0.4.18",
  };
  test("every one goes, a single word too; ids, counts and folders stay and still read", () => {
    const said = saidInDetail(JSON.stringify(detail))!;
    for (const w of ["Odile", "done", "true", "Patient", "I closed one thing.", "Shall I join them?"]) expect(said.words.split("\n")).toContain(w);
    const left = JSON.parse(said.without) as Record<string, unknown>;
    expect(left).toEqual({
      ...detail,
      title: "",
      line: "",
      refusedCites: [],
      selfClosed: [{ id: "mem_2b", why: "", shows: "mem_3c" }],
      closeLine: "",
      coreDecided: [{ id: "mem_4d", decision: "keep", why: "" }],
      joinProposed: { ...join1, subjects: [] },
      joinLine: "",
      beliefCandidates: [["cand_1", { subject: "me", statement: "", sources: ["mem_5e"] }], ["cand_2", { subject: "", statement: "", sources: [] }]],
    });
    expect(joinProposalOf(left["joinProposed"])).toEqual({ ...join1, subjects: [] });
    expect(saidInDetail(said.without)).toBeNull();
  });
});
