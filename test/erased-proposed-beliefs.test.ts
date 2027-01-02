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

import { McpServer } from "../src/adapters/mcp/index.js";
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

  for (const gone of [false, true]) {
    test(`is ${gone ? "not offered to a reflection that comes after the erase" : "offered to the reflection that comes after the dream"}`, () => {
      const sources = [put("Zebulon skipped supper again."), put("Zebulon stayed late at the yard.")];
      const begun = c.dreams.begin({ session: "s" });
      if (!begun.ok) throw new Error(begun.reason);
      const dream = begun.bundle.dream;
      c.dreams.propose({ dream, session: "s", changes: [{ action: "belief-candidate", subject: "Zebulon", text: `${MARK} hours hide him.`, sources }] });
      c.dreams.journal({ dream, session: "s", title: "A yard", text: "Lamps over a yard." });
      if (gone) erase(sources[0]!);
      const r = c.reflections.begin({ session: "s", dream });
      expect(r.ok).toBe(true);
      expect(JSON.stringify(r).includes(MARK)).toBe(!gone);
    });
  }
});

describe("in the day before the erase, through the memory server's own tools", () => {
  let server: McpServer;
  const call = async (name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> => {
    const r = await server.call(name as Parameters<McpServer["call"]>[0], args);
    expect([name, args, r.isError === true ? r.structuredContent : false]).toEqual([name, args, false]);
    return r.structuredContent;
  };
  /** Two memories, and a dream that proposed a belief from them. */
  async function dreamt(): Promise<{ ids: string[]; dream: string }> {
    server = new McpServer({ counterpart: c, session: "s", scope: dir, registryDir: dir, env: {} });
    const ids: string[] = [];
    for (const text of ["Zebulon skipped supper again and said work was easier.", "Zebulon stayed late at the yard the night his brother came."]) ids.push(String((await call("remember", { text }))["id"]));
    const dream = String((await call("dream", { phase: "begin" }))["dream"]);
    await call("dream", { phase: "propose", dream, changes: [{ action: "belief-candidate", subject: "Zebulon", text: `${MARK} hours hide him.`, sources: ids }] });
    await call("dream", { phase: "journal", dream, title: "A yard", text: "Lamps over a yard." });
    return { ids, dream };
  }
  const begin = async (dream: string): Promise<{ reflection: string; offered: boolean }> => {
    const r = await call("reflect", { phase: "begin", dream });
    return { reflection: String(r["reflection"]), offered: JSON.stringify(r).includes(MARK) };
  };
  const finish = async (dream: string, reflection: string): Promise<string> => {
    const r = await call("reflect", { phase: "finish", reflection, title: "Quiet", entry: "A quiet night.", cites: [], beliefs: { adopt: [{ candidate: `${dream}#1`, subject: "me", statement: "I see hiding in labour quickly." }] } });
    return JSON.stringify((r["beliefs"] as Record<string, unknown>)["adopt"]);
  };
  const remove = async (id: string, undo = false): Promise<void> => {
    if (!undo) await call("recall", { ids: [id] });
    await call("remember", { remove: { id, ...(undo ? { undo } : {}) } });
    expect(c.store.isHeld(id)).toBe(!undo);
  };

  test("a deleted memory's proposal is not offered, and an undo brings it back", async () => {
    const { ids, dream } = await dreamt();
    await remove(ids[0]!);
    expect((await begin(dream)).offered).toBe(false);
    await remove(ids[0]!, true);
    const again = await begin(dream);
    expect(again.offered).toBe(true);
    expect(await finish(dream, again.reflection)).toContain('"written":1');
  });

  test("deleted once it was offered, it can't be adopted, and isn't let go either: after an undo it can", async () => {
    const { ids, dream } = await dreamt();
    const { reflection, offered } = await begin(dream);
    expect(offered).toBe(true);
    await remove(ids[1]!);
    expect(await finish(dream, reflection)).toContain("candidate-not-shown");
    await remove(ids[1]!, true);
    expect(await finish(dream, reflection)).toContain('"written":1');
  });

  test("no belief is born from a memory deleted since it was shown, and after an undo one is", async () => {
    const { ids } = await dreamt();
    const reflection = String((await call("reflect", { phase: "begin" }))["reflection"]);
    const birth = async (statement: string, ...cites: string[]): Promise<{ text: string; restsOn: unknown }> => {
      const r = await call("reflect", { phase: "finish", reflection, title: "Quiet", entry: "A quiet night.", cites: [], beliefs: { births: [{ subject: "me", statement, cites }] } });
      const text = JSON.stringify((r["beliefs"] as Record<string, unknown>)["births"]);
      const id = /sch_[0-9a-f]+/.exec(text)?.[0];
      return { text, restsOn: id === undefined ? null : c.store.readProse(id).meta["groundedIn"] };
    };
    await remove(ids[0]!);
    expect((await birth("I see hiding in labour quickly.", ids[0]!)).text).toContain("needs-a-lived-cite");
    expect((await birth("Late yards make me fret.", ids[0]!, ids[1]!)).restsOn).toEqual([ids[1]]);
    await remove(ids[0]!, true);
    expect((await birth("I see hiding in labour quickly.", ids[0]!)).restsOn).toEqual([ids[0]]);
  });

  test("erased once it was offered, it can't be adopted in other words", async () => {
    const { ids, dream } = await dreamt();
    const { reflection } = await begin(dream);
    erase(ids[0]!);
    expect(await finish(dream, reflection)).toContain("candidate-not-shown");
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
