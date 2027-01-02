/**
 * DELETED MEANS GONE, COPIES INCLUDED (2026-12-23). An update that sends no `feelings` copies the older memory's onto
 * the newer one (test/feelings-carry-revision.test.ts), the words about the moment (`carried_by`) with them. Erasing the
 * older memory has to take those words from every later copy. Through the real door (`remember` on the MCP server),
 * then the real erase (`chaseRemoved`).
 *
 * Hermetic: a fresh temp directory per test, removed after. Every word is invented.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openServer } from "../src/adapters/mcp/index.js";
import type { McpServer } from "../src/adapters/mcp/index.js";
import { recordSession } from "../src/adapters/sessions.js";
import { checkFeelings } from "../src/core/store/feelings.js";
import { chaseRemoved } from "../src/core/store/owner-op-seam.js";

let dir: string;
let s: McpServer;
let tick = 0;
const SESSION = "s-delwords";
const SCOPE = "/proj-delwords";
const WORDS = "hearing the marmalade verdict from Orrin";

beforeEach(() => {
  tick = 0;
  dir = realpathSync(mkdtempSync(join(tmpdir(), "counterparts-delwords-")));
  recordSession(dir, { sessionId: SESSION, scope: SCOPE, phase: "start" });
  s = openServer({ dir, session: SESSION, scope: SCOPE, storeNow: () => Date.UTC(2026, 8, 1, 9) + tick * 60_000 });
});
afterEach(async () => {
  await s.counterpart.close();
  rmSync(dir, { recursive: true, force: true });
});

async function remember(args: Record<string, unknown>): Promise<string> {
  const r = (await s.call("remember", { session: SESSION, about: "owner", ...args })).structuredContent as Record<string, unknown>;
  expect(r["stored"]).toBe(true);
  return r["id"] as string;
}
const words = (id: string): string[] => s.counterpart.store.feelingsFor(id).map((f) => f.carried_by);
function erase(id: string): ReturnType<typeof chaseRemoved> {
  const store = s.counterpart.store;
  store.appendRemovalRecord({ memoryId: id, stage: "requested", actor: "owner", reason: "test" });
  store.appendRemovalRecord({ memoryId: id, stage: "dark", actor: "owner", reason: "test" });
  return chaseRemoved(store, id);
}
/** Three sayings, each an update of the one before that sends no feelings. `moving` false: every write in one millisecond. */
async function chain(moving = true): Promise<[string, string, string]> {
  const a = await remember({ text: "Orrin gave Petra the marmalade verdict at the fair.", feelings: [`owner: anxious (strong) — ${WORDS}`] });
  if (moving) tick += 1;
  const b = await remember({ text: "Orrin comes to supper on Friday and wants a quiet evening.", updates: a });
  if (moving) tick += 1;
  const c = await remember({ text: "Orrin's supper moved to Saturday, still a quiet evening.", updates: b });
  for (const id of [a, b, c]) expect(words(id)).toEqual([WORDS]);
  return [a, b, c];
}

describe("erasing a memory takes its feelings' words from the copies an update made", () => {
  for (const moving of [true, false]) {
    test(`the first of three${moving ? "" : ", all written at one moment"}: no later copy keeps the words, and each keeps the feeling`, async () => {
      const [a, b, c] = await chain(moving);
      const report = erase(a);
      expect(report.neutralized).toContainEqual({ surface: "operational.feelings.copies", count: 2 });
      expect(words(a)).toEqual([]);
      expect(words(b)).toEqual([""]);
      expect(words(c)).toEqual([""]);
      expect(s.counterpart.store.feelingsFor(c)[0]).toMatchObject({ whose: "owner", emotion: "anxious" });
    });

    test(`the middle one${moving ? "" : ", all written at one moment"}: the later copy loses the words, the memory they came from keeps its own`, async () => {
      const [a, b, c] = await chain(moving);
      erase(b);
      expect(words(a)).toEqual([WORDS]);
      expect(words(c)).toEqual([""]);
    });
  }

  test("the newest: the older ones keep their own", async () => {
    const [a, b, c] = await chain();
    const report = erase(c);
    expect(report.neutralized.some((x) => x.surface === "operational.feelings.copies")).toBe(false);
    expect(words(a)).toEqual([WORDS]);
    expect(words(b)).toEqual([WORDS]);
  });

  test("feelings sent with the update, and another memory's, are not touched, even in the same words", async () => {
    const a = await remember({ text: "Orrin gave Petra the marmalade verdict at the fair.", feelings: [`owner: anxious (strong) — ${WORDS}`] });
    tick += 1;
    const b = await remember({ text: "Orrin comes to supper on Friday.", updates: a, feelings: [`owner: anxious (strong) — ${WORDS}`] });
    tick += 1;
    const other = await remember({ text: "Petra planted leeks behind the shed.", feelings: ["owner: calm — the smell of wet soil"] });
    erase(a);
    expect(words(b)).toEqual([WORDS]);
    expect(words(other)).toEqual(["the smell of wet soil"]);
  });

  test("a feeling word off the wheel is words too: the copy keeps the core, and still goes along with updates and merges", async () => {
    const store = s.counterpart.store;
    const a = await remember({ text: "Orrin gave Petra the marmalade verdict at the fair.", feelings: [`owner: marmaladed (uneasy) — ${WORDS}`] });
    expect(store.feelingsFor(a)[0]?.other_word).toBe("marmaladed");
    tick += 1;
    const b = await remember({ text: "Orrin comes to supper on Friday.", updates: a });
    expect(store.feelingsFor(b)[0]?.other_word).toBe("marmaladed");
    erase(a);
    const left = store.feelingsFor(b)[0]!;
    expect(left).toMatchObject({ emotion: "other", other_word: left.core, carried_by: "" });
    expect(checkFeelings([{ whose: "owner", core: left.core, emotion: left.emotion, otherWord: left.other_word as string }]).rows).toHaveLength(1);
    tick += 1;
    const c = await remember({ text: "Orrin's supper moved to Saturday.", updates: b });
    expect(store.feelingsFor(c).map((f) => [f.other_word, f.carried_by])).toEqual([[left.core, ""]]);
    // Nothing of the words is left to take: the next erase changes no copy.
    expect(erase(b).neutralized.some((x) => x.surface === "operational.feelings.copies")).toBe(false);
  });

  test("a clock set back between the two saves changes nothing", async () => {
    tick = 500;
    const a = await remember({ text: "Orrin gave Petra the marmalade verdict at the fair.", feelings: [`owner: anxious (strong) — ${WORDS}`] });
    tick = 100;
    const b = await remember({ text: "Orrin comes to supper on Friday.", updates: a });
    expect(words(b)).toEqual([WORDS]);
    erase(a);
    expect(words(b)).toEqual([""]);
  });

  test("a dream's merge made after the erase keeps the feeling", async () => {
    const store = s.counterpart.store;
    const a = await remember({ text: "Orrin gave Petra the marmalade verdict at the fair.", feelings: ["owner: marmaladed (uneasy)"] });
    tick += 1;
    const b = await remember({ text: "Orrin comes to supper on Friday.", updates: a });
    const other = await remember({ text: "Orrin likes a quiet supper." });
    erase(a);
    const merged = await remember({ text: "Orrin comes to a quiet supper on Friday." });
    // The merge's own way of carrying (`dream/index.ts`): each original's feelings through `addFeelings`.
    for (const id of [b, other]) {
      const rows = store.feelingsFor(id);
      if (rows.length > 0) store.addFeelings(merged, rows.map((f) => ({ whose: f.whose, core: f.core, emotion: f.emotion, ...(f.other_word === null ? {} : { otherWord: f.other_word }), strength: f.strength })));
    }
    expect(store.feelingsFor(merged)).toHaveLength(1);
  });
});

describe("erasing a memory takes its nudges' words from the memory a dream merged it into (2027-01-02)", () => {
  const OTHER = "the kettle put on twice";
  const nudges = (id: string): string[] => s.counterpart.store.traitsFor(id).map((t) => t.carried_by).sort();
  /** Two memories, each with a nudge that carries words, and the one a dream merged them into. */
  async function merged(): Promise<{ x: string; z: string; m: string }> {
    const store = s.counterpart.store;
    store.advanceClock("2026-09-01");
    const x = await remember({ text: "Orrin rehearsed the marmalade speech at breakfast." });
    tick += 1;
    const z = await remember({ text: "Orrin rehearsed the marmalade speech again at noon." });
    store.addTraits(x, [{ axis: "serious-playful", toward: "playful", strength: 0.4, carriedBy: WORDS }]);
    store.addTraits(z, [{ axis: "guarded-open", toward: "open", strength: 0.4, carriedBy: OTHER }]);
    tick += 1;
    const dream = ((await s.call("dream", { phase: "begin", session: SESSION })).structuredContent as Record<string, unknown>)["dream"];
    await s.call("dream", { phase: "propose", session: SESSION, dream, changes: [{ action: "merge", ids: [x, z], text: "Orrin rehearsed the marmalade speech at breakfast and again at noon." }] });
    const m = store.dreamChanges(String(dream)).find((c) => c.action === "merge")?.ref ?? "";
    expect(nudges(m)).toEqual([WORDS, OTHER].sort());
    return { x, z, m };
  }

  test("the merged memory keeps both nudges, and only the other one's words", async () => {
    const { x, z, m } = await merged();
    expect(erase(x).neutralized).toContainEqual({ surface: "operational.traits.copies", count: 1 });
    expect(nudges(m)).toEqual(["", OTHER]);
    expect(nudges(z)).toEqual([OTHER]);
  });

  test("erasing the merged one leaves the nudges it came from alone", async () => {
    const { x, z, m } = await merged();
    erase(m);
    expect([nudges(x), nudges(z)]).toEqual([[WORDS], [OTHER]]);
  });

  test("the same words recorded afresh on another memory stay", async () => {
    const { x } = await merged();
    tick += 1;
    const other = await remember({ text: "Petra planted leeks behind the shed." });
    s.counterpart.store.addTraits(other, [{ axis: "serious-playful", toward: "playful", strength: 0.4, carriedBy: WORDS }]);
    erase(x);
    expect(nudges(other)).toEqual([WORDS]);
  });
});
