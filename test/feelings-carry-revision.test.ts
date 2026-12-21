/**
 * FEELINGS ACROSS A REVISION (2026-12-21; physics NOTES "Not carried across a revision ... Named, not solved"). An
 * update written with no `feelings` left the newest version without the feeling the older one had. Through the real
 * door (`remember` on the MCP server):
 *
 *   1. a change (the default) that sends no `feelings` keeps the old memory's, each at its own moment;
 *   2. three updates in a row: the feeling reaches the newest, and the store-wide reads count it once;
 *   3. a correction copies nothing and lists them, asking for the ones that still hold; `open` carries nothing;
 *   4. feelings sent are the new memory's own, and an empty list sets none;
 *   5. a plain write carries nothing.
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
import { feelingWeeks } from "../src/core/dream/index.js";
import { DREAM_MERGE_SOURCE, settle } from "../src/core/reconsolidation.js";

let dir: string;
const closers: (() => unknown)[] = [];
let dayN = 0;

beforeEach(() => {
  dayN = 0;
  dir = realpathSync(mkdtempSync(join(tmpdir(), "counterparts-feelcarry-")));
});

afterEach(async () => {
  for (const c of closers.splice(0).reverse()) {
    try {
      await c();
    } catch {
      /* already closed */
    }
  }
  rmSync(dir, { recursive: true, force: true });
});

const SESSION = "s-feelcarry";
const SCOPE = "/proj-feelcarry";
const date = (n: number): string => new Date(Date.UTC(2026, 8, 1) + n * 86_400_000).toISOString().slice(0, 10);
const clock = (): number => Date.UTC(2026, 8, 1) + dayN * 86_400_000 + 3_600_000;

function server(): McpServer {
  recordSession(dir, { sessionId: SESSION, scope: SCOPE, phase: "start" });
  const s = openServer({ dir, session: SESSION, scope: SCOPE, storeNow: clock });
  closers.push(() => s.counterpart.close());
  return s;
}

const payload = (r: { structuredContent?: unknown }): Record<string, unknown> => (r.structuredContent ?? {}) as Record<string, unknown>;

async function remember(s: McpServer, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const r = payload(await s.call("remember", { session: SESSION, about: "owner", ...args }));
  expect(r["stored"]).toBe(true);
  return r;
}

const settledOk = (r: Record<string, unknown>): boolean => (r["settled"] as { ok?: unknown } | undefined)?.ok === true;

const feelingsOf = (s: McpServer, id: unknown): string[] => s.counterpart.store.feelingsFor(id as string).map((f) => f.emotion);

describe("feelings across a revision", () => {
  test("1. a change with no feelings keeps the old memory's, at its own moment", async () => {
    const s = server();
    const first = await remember(s, { text: "Their piano recital is on Tuesday at the old chapel.", feelings: ["owner: hopeful (mild)"] });
    const oldId = first["id"] as string;
    const [was] = s.counterpart.store.feelingsFor(oldId);
    expect(was).toMatchObject({ whose: "owner", emotion: "hopeful" });

    dayN = 2;
    const moved = await remember(s, { text: "Their piano recital is on Wednesday at the old chapel.", updates: oldId });
    expect(settledOk(moved)).toBe(true);
    expect((moved["settled"] as { how?: unknown }).how).toBe("changed");
    const now = s.counterpart.store.feelingsFor(moved["id"] as string);
    expect(now).toHaveLength(1);
    expect(now[0]).toMatchObject({ whose: "owner", emotion: "hopeful", core: was!.core });
    expect(now[0]!.strength).toBeCloseTo(was!.strength, 6);
    // Its moment is the one it was felt at, so its softening keeps counting from then.
    expect(now[0]!.created_at).toBe(was!.created_at);
    expect(now[0]!.recorded_day).toBe(was!.recorded_day);
    expect((moved["feelings"] as Record<string, unknown>)["carried"]).toEqual({ from: oldId, count: 1 });
    // The settle's ask says where the feelings went, not "record a feeling-now on the old one".
    const note = String((moved["settled"] as { note?: unknown }).note ?? "");
    expect(note).not.toContain(`feeling-now on ${oldId}`);
    expect(note).toContain(`${oldId}'s feelings came with ${moved["id"] as string}, counted once there`);
    // The old memory keeps its own rows.
    expect(feelingsOf(s, oldId)).toEqual(["hopeful"]);
  });

  test("2. three plain updates of one feeling: the newest has it, and every store-wide read counts it once", async () => {
    const s = server();
    const a = await remember(s, { text: "They are knitting a scarf for their nephew.", feelings: ["owner: proud (mild)"] });
    const b = await remember(s, { text: "They are knitting a striped scarf for their nephew.", updates: a["id"] });
    const c = await remember(s, { text: "They are knitting a long striped scarf for their nephew.", updates: b["id"] });
    const d = await remember(s, { text: "They are knitting a long striped wool scarf for their nephew.", updates: c["id"] });
    for (const r of [b, c, d]) expect(settledOk(r)).toBe(true);
    expect(feelingsOf(s, d["id"])).toEqual(["proud"]);
    const store = s.counterpart.store;
    // The earlier versions stay live (a change fades them), each still holding its row.
    for (const r of [a, b, c]) expect(store.row(r["id"] as string)?.archived).toBe(0);
    expect(store.feelingsLive().filter((f) => f.emotion === "proud").map((f) => f.memory_id)).toEqual([d["id"] as string]);
    expect(store.feelingsSince(0).filter((f) => f.emotion === "proud")).toHaveLength(1);
    expect(store.emotionCensus().withFeelings).toBe(1);
    const weeks = feelingWeeks(store, date(0), () => true);
    const owner = Object.values(weeks?.owner ?? {}).flat().reduce((x, y) => x + y, 0);
    expect(owner).toBe(1);
  });

  test("3. a correction copies nothing and asks for the ones that still hold; open carries nothing", async () => {
    const s = server();
    const a = await remember(s, { text: "Their piano recital is on Tuesday at the old chapel.", feelings: ["owner: hopeful (mild)"] });
    const fixed = await remember(s, { text: "Their piano recital is on Wednesday at the old chapel, not Tuesday.", updates: a["id"], how: "corrected" });
    expect(settledOk(fixed)).toBe(true);
    expect(feelingsOf(s, fixed["id"])).toEqual([]);
    const said = fixed["feelings"] as { stored: number; notCarried: { from: string; how: string; feelings: string[] }; detail: string };
    expect(said.stored).toBe(0);
    expect(said.notCarried.from).toBe(a["id"] as string);
    expect(said.notCarried.how).toBe("corrected");
    expect(said.notCarried.feelings).toHaveLength(1);
    expect(said.notCarried.feelings[0]).toMatch(/^owner: hopeful 0\.\d+$/);
    expect(said.detail).toMatch(/Send feelings with the ones that still hold/);
    // One ask, not two: the settle's own ask for a feeling-now on the old (now archived) memory is left out.
    expect(String((fixed["settled"] as { note?: unknown }).note ?? "")).not.toContain(`feeling-now on ${a["id"] as string}`);
    // What it lists can be sent back as it is.
    const again = await remember(s, { text: "Their piano recital is on Wednesday evening at the old chapel.", updates: fixed["id"], how: "open", feelings: said.notCarried.feelings });
    expect(feelingsOf(s, again["id"])).toEqual(["hopeful"]);

    const b = await remember(s, { text: "They are training for a half marathon in May.", feelings: ["owner: determined (strong)"] });
    const both = await remember(s, { text: "They are training for a half marathon in May and a 10k in April.", updates: b["id"], how: "open" });
    expect(feelingsOf(s, both["id"])).toEqual([]);
    expect(both["feelings"]).toBeUndefined();
  });

  test("2b. the holder must still count: carried to B, then B corrected, the moment counts once (on A)", async () => {
    const s = server();
    const store = s.counterpart.store;
    const a = await remember(s, { text: "They are knitting a scarf for their nephew.", feelings: ["owner: proud (mild)"] });
    const b = await remember(s, { text: "They are knitting a striped scarf for their nephew.", updates: a["id"] });
    expect(feelingsOf(s, b["id"])).toEqual(["proud"]);
    const c = await remember(s, { text: "They are knitting a striped scarf for their niece, not their nephew.", updates: b["id"], how: "corrected" });
    expect(settledOk(c)).toBe(true);
    expect(store.row(b["id"] as string)?.archived).toBe(1);
    const live = store.feelingsLive().filter((f) => f.emotion === "proud");
    expect(live.map((f) => f.memory_id)).toEqual([a["id"] as string]);
    expect(store.feelingsSince(0).filter((f) => f.emotion === "proud")).toHaveLength(1);
    expect(store.emotionCensus().withFeelings).toBe(1);
  });

  test("2c. a holder merged away by a dream: its copy on the merge result is the one that counts", async () => {
    const s = server();
    const store = s.counterpart.store;
    const a = await remember(s, { text: "They are knitting a scarf for their nephew.", feelings: ["owner: proud (mild)"] });
    const b = await remember(s, { text: "They are knitting a striped scarf for their nephew.", updates: a["id"] });
    // A merge as the dream writes one: a new memory with the original's feelings at their own moments, then a
    // `changed` settle of source dream-merge over the original (which stays live; `notMergedAway` leaves it out).
    const merged = store.put({ type: "memory", kind: "fact", body: "They are knitting striped scarves for the family.", salience: { relevance: 0.5 }, physics: { birthDay: 0, lastUsedDay: 0 } });
    const rows = store.feelingsFor(b["id"] as string);
    store.addFeelings(merged, rows.map((f) => ({ whose: f.whose, core: f.core, emotion: f.emotion, strength: f.strength })), { provenance: rows.map((f) => ({ source: f.source, createdAt: f.created_at, recordedDay: f.recorded_day ?? null })) });
    const out = settle(store, { holds: merged, over: b["id"] as string, how: "changed", actor: "dream" }, { source: DREAM_MERGE_SOURCE });
    expect(out.ok).toBe(true);
    expect(store.feelingsLive().filter((f) => f.emotion === "proud").map((f) => f.memory_id)).toEqual([merged]);
    expect(store.emotionCensus().withFeelings).toBe(1);
  });

  test("4. feelings sent are the new memory's own; an empty list sets none", async () => {
    const s = server();
    const a = await remember(s, { text: "They planted beans in the community garden plot.", feelings: ["owner: content (strong)"] });
    const b = await remember(s, { text: "They planted beans in the community garden plot, and slugs are eating them.", updates: a["id"], feelings: ["owner: annoyed (ordinary)"] });
    expect(feelingsOf(s, b["id"])).toEqual(["annoyed"]);
    expect((b["feelings"] as Record<string, unknown>)["carried"]).toBeUndefined();
    const c = await remember(s, { text: "They planted beans in the community garden plot; the slugs are gone now.", updates: b["id"], feelings: [] });
    expect(feelingsOf(s, c["id"])).toEqual([]);
  });

  test("5. a plain write carries nothing", async () => {
    const s = server();
    await remember(s, { text: "They grow tomatoes on the balcony.", feelings: ["owner: proud (mild)"] });
    const other = await remember(s, { text: "They are reading a long novel about whaling." });
    expect(feelingsOf(s, other["id"])).toEqual([]);
    expect(other["feelings"]).toBeUndefined();
  });
});
