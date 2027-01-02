/**
 * A BELIEF A DREAM PROPOSED, AFTER AN ERASE (2027-01-01). The dream's change
 * keeps its statement and the name it is about, and the reflection that was
 * shown it a copy. Neither may outlive the memory it rests on, nor the belief
 * it became; any other proposal stays.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Counterpart } from "../src/core/counterpart.js";
import { chaseRemoved } from "../src/core/store/owner-op-seam.js";
import { OLD_REFLECTION_WORDS_KEY } from "../src/core/store/reflection-words.js";

let dir: string;
let c: Counterpart;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-proposed-"));
  c = Counterpart.open({ dir, identity: { name: "Mike" } });
  c.store.advanceClock("2026-12-01");
});
afterEach(() => {
  c.close();
  rmSync(dir, { recursive: true, force: true });
});

const MARK = "Quagga";
function put(body: string): string {
  return c.store.put({ type: "memory", kind: "fact", body, salience: { relevance: 0.5, emotional: 0, predictive: 0.5 } });
}
/** A night that proposed two beliefs, the first adopted in other words; the files and rows as they were. */
function night() {
  const [source, second, other] = [put("Zebulon skipped supper again and said work was easier."), put("Zebulon stayed late at the yard."), put("The ferry leaves at seven on Fridays.")];
  const begun = c.dreams.begin({ session: "s" });
  if (!begun.ok) throw new Error(begun.reason);
  const dream = begun.bundle.dream;
  c.dreams.propose({
    dream,
    session: "s",
    changes: [
      { action: "belief-candidate", subject: "Zebulon", text: `${MARK} hours hide him.`, sources: [source, second] },
      { action: "belief-candidate", subject: "us", text: "We like boats early.", sources: [other] },
    ],
  });
  c.dreams.journal({ dream, session: "s", title: "A yard", text: "Lamps over a yard." });
  const r = c.reflections.begin({ session: "s", dream });
  if (!r.ok) throw new Error(r.reason);
  const reflection = r.bundle.reflection;
  c.reflections.finish({ reflection, session: "s", title: "Quiet", entry: "A quiet night.", cites: [], beliefs: { adopt: [{ candidate: `${dream}#1`, subject: "me", statement: "I see hiding in labour quickly." }] } });
  const belief = (JSON.parse(c.store.reflection(reflection)!.detail) as { candidatesDecided: [string, string][] }).candidatesDecided[0]![1];
  expect(belief).toMatch(/^sch_/);
  return { dream, reflection, source, second, other, belief };
}
function erase(id: string) {
  for (const stage of ["requested", "dark"] as const) c.store.appendRemovalRecord({ memoryId: id, stage, actor: "owner", reason: "test" });
  return chaseRemoved(c.store, id);
}
const proposed = (dream: string): [unknown, unknown][] =>
  c.store.dreamChanges(dream).map((x) => JSON.parse(x.detail) as Record<string, unknown>).map((d) => [d["subject"], d["statement"]]);
const inFiles = (): string[] => (readdirSync(dir, { recursive: true }) as string[]).filter((f) => statSync(join(dir, f)).isFile() && readFileSync(join(dir, f)).toString("latin1").includes(MARK));

describe("a belief a dream proposed", () => {
  for (const which of ["source", "second", "belief"] as const) {
    test(`loses its statement and its name when ${which === "belief" ? "the belief it became" : "a memory it rests on"} (${which}) is erased, in both places; the other one stays`, () => {
      const n = night();
      const was = JSON.parse(c.store.reflection(n.reflection)!.detail) as Record<string, unknown>;
      expect(erase(n[which]).neutralized.some((s) => s.surface === "operational.dream_changes")).toBe(true);
      expect(proposed(n.dream)).toEqual([["", ""], ["us", "We like boats early."]]);
      const detail = c.store.reflection(n.reflection)!.detail;
      expect(detail).not.toContain(MARK);
      expect(detail).not.toContain("Zebulon");
      if (which !== "belief") expect(c.store.dreamChanges(n.dream)[0]!.detail + detail).not.toContain(n[which]);
      expect((JSON.parse(detail) as Record<string, unknown>)["candidatesDecided"]).toEqual(was["candidatesDecided"]);
    });
  }

  test("is left alone by any other erase, and an undone one still goes with its source", () => {
    const n = night();
    erase(put("The kiln must cool for two hours before anybody opens it."));
    expect(proposed(n.dream)[0]).toEqual(["Zebulon", `${MARK} hours hide him.`]);
    c.dreams.undo(n.dream);
    erase(n.source);
    expect(proposed(n.dream)[0]).toEqual(["", ""]);
  });

  test("goes when it quotes the erased memory and doesn't name it", () => {
    const n = night();
    c.store.recordDreamChange(n.dream, { action: "belief-candidate", detail: { subject: "Jory", statement: "Jory sold the boat in the winter of the flood", sources: [n.other] } });
    erase(put("Jory sold the boat in the winter of the flood, and told nobody."));
    expect(proposed(n.dream)[2]).toEqual(["", ""]);
  });

  test("is not offered to the reflection that comes after the erase", () => {
    const offered = (gone: boolean, date: string): boolean => {
      c.store.advanceClock(date);
      const sources = [put("Zebulon skipped supper again."), put("Zebulon stayed late at the yard.")];
      const begun = c.dreams.begin({ session: "s" });
      if (!begun.ok) throw new Error(begun.reason);
      const dream = begun.bundle.dream;
      c.dreams.propose({ dream, session: "s", changes: [{ action: "belief-candidate", subject: "Zebulon", text: `${MARK} hours hide him.`, sources }] });
      c.dreams.journal({ dream, session: "s", title: "A yard", text: "Lamps over a yard." });
      if (gone) erase(sources[0]!);
      return JSON.stringify(c.reflections.begin({ session: "s", dream })).includes(MARK);
    };
    expect([offered(false, "2026-12-02"), offered(true, "2026-12-03")]).toEqual([true, false]);
  });
});

describe("what earlier erases passed by", () => {
  for (const which of ["source", "belief"] as const) {
    test(`goes once, at a session's end, known by the ${which}'s id; the other stays, and no file holds the words`, () => {
      const n = night();
      const rows = c.store.dreamChanges(n.dream);
      const detail = c.store.reflection(n.reflection)!.detail;
      erase(n[which]);
      // As every version before left them.
      for (const r of rows) c.store["ops"].run("UPDATE dream_changes SET detail = ? WHERE dream_id = ? AND seq = ?", r.detail, n.dream, r.seq);
      c.store["ops"].run("UPDATE reflections SET detail = ? WHERE id = ?", detail, n.reflection);
      expect(inFiles()).not.toEqual([]);

      c.sessionEnd({ date: "2026-12-02" });
      expect(proposed(n.dream)).toEqual([["", ""], ["us", "We like boats early."]]);
      expect(c.store.reflection(n.reflection)!.detail).not.toContain(MARK);
      expect(c.store.getMeta(OLD_REFLECTION_WORDS_KEY)).toBe("done");
      expect(inFiles()).toEqual([]);
      expect(c.store.clearOldReflectionWords()).toBeNull();
    });
  }
});
