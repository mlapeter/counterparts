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

  test("a feeling word off the wheel is words too: it goes from the copy", async () => {
    const a = await remember({ text: "Orrin gave Petra the marmalade verdict at the fair.", feelings: ["owner: marmaladed (uneasy)"] });
    expect(s.counterpart.store.feelingsFor(a)[0]?.other_word).toBe("marmaladed");
    tick += 1;
    const b = await remember({ text: "Orrin comes to supper on Friday.", updates: a });
    expect(s.counterpart.store.feelingsFor(b)[0]?.other_word).toBe("marmaladed");
    erase(a);
    expect(s.counterpart.store.feelingsFor(b)[0]?.other_word).toBeNull();
  });
});
