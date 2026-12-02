/**
 * TW1 (2026-12-02, from the OM-5 HaluMem read): "as of <date>" is every day
 * up to and including the date, and a hard window shows its best matches from
 * before it under their own label (`src/core/recall/time-ask.ts`,
 * `src/adapters/mcp/facts.ts#factsRecall`, `FactsResult.fromBefore`). Through the MCP `recall` door.
 *
 * Hermetic: every test makes its own temp store and removes it.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { RECALL_RESULT_CHARS } from "../src/adapters/mcp/deliberate.js";
import { factsRecall, renderFacts } from "../src/adapters/mcp/facts.js";
import type { FactsResult } from "../src/adapters/mcp/facts.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import type { ToolResult } from "../src/adapters/mcp/index.js";
import { Counterpart } from "../src/core/counterpart.js";
import { settle } from "../src/core/reconsolidation.js";
import { OPEN_START, readTimeAsk } from "../src/core/recall/index.js";
import { findable } from "./store-fixture.js";

const ZONE = "America/Los_Angeles";
/** 2026-10-03, 15:00 local. */
const NOW = Date.parse("2026-10-03T22:00:00Z");
const SESSION = "aaaaaaaa-1111-2222-3333-444444444444";

let dir: string;
const open: Counterpart[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-tw1-"));
});

afterEach(() => {
  for (const c of open.splice(0)) {
    try {
      c.close();
    } catch {
      /* already closed */
    }
  }
  rmSync(dir, { recursive: true, force: true });
});

function brain(): Counterpart {
  const c = Counterpart.open({ dir: join(dir, "store"), now: () => NOW, timeZone: ZONE });
  findable(c.store);
  open.push(c);
  return c;
}

const FILLER = [
  "Ran the morning loop around the reservoir before breakfast.",
  "The tax filing deadline moved to October this year.",
  "The garage door opener needs a new battery soon.",
  "The neighbour's cat sits on the fence every evening.",
  "The library closes early on Sundays now.",
];

function seed(c: Counterpart): void {
  for (const body of FILLER) c.store.put({ type: "memory", kind: "fact", body });
}

function server(c: Counterpart): McpServer {
  return new McpServer({ counterpart: c, session: SESSION, scope: "/scope/one", registryDir: join(dir, "store"), now: () => NOW });
}

async function facts(s: McpServer, question: string): Promise<{ answer: string; ids: string[] }> {
  const r: ToolResult = await s.call("recall", { question, mode: "facts" });
  const b = r.structuredContent;
  return { answer: String(b["answer"]), ids: (b["ids"] as string[] | undefined) ?? [] };
}

describe("\"as of\" reads up to and including the day", () => {
  const clock = { now: NOW, zone: ZONE };

  test("the bench's shapes: \"as of Sep 05, 2025\", capitalised, \"as at\"; the phrase leaves the question; \"on\" is still the day", () => {
    const asOf = readTimeAsk("What is Ananya's job as of Sep 05, 2025?", clock);
    expect(asOf?.window).toEqual({ from: OPEN_START, to: "2025-09-05" });
    expect(asOf?.cue).toBe("as of Sep 05, 2025");
    expect(asOf?.rest).not.toContain("as of");
    expect(asOf?.rest).not.toContain("Sep");
    expect(readTimeAsk("As of 2025-09-05, where does she live?", clock)?.window).toEqual({ from: OPEN_START, to: "2025-09-05" });
    expect(readTimeAsk("where does she live as at 9/5/2025", clock)?.window).toEqual({ from: OPEN_START, to: "2025-09-05" });
    // A range under "as of" runs through its last day, as under "until".
    expect(readTimeAsk("the plan as of Oct 12-18", clock)?.window).toEqual({ from: OPEN_START, to: "2026-10-18" });
    // "on <date>" stays that one day.
    expect(readTimeAsk("what did I say on Sep 05, 2025", clock)?.window).toEqual({ from: "2025-09-05", to: "2025-09-05" });
    // "as of" a date with no year is the nearest one, as "by" reads it.
    expect(readTimeAsk("the plan as of 7/22", clock)?.window).toEqual({ from: OPEN_START, to: "2026-07-22" });
  });

  test("through the tool: a value stored before the day comes back, the latest version CURRENT over the older; one after the day does not", async () => {
    const c = brain();
    seed(c);
    const older = c.store.put({ type: "memory", kind: "fact", body: "Zqananya works as a zqjob teacher at the high school.", occurredOn: "2025-03-01" });
    const newer = c.store.put({ type: "memory", kind: "fact", body: "Zqananya works as a zqjob engineer at the shipyard now.", occurredOn: "2025-08-20" });
    expect(settle(c.store, { holds: newer, over: older, how: "changed", why: "took a new job", actor: "session" }).ok).toBe(true);
    // After the day, and settled over nothing: outside the window.
    const later = c.store.put({ type: "memory", kind: "fact", body: "Zqananya works as a zqjob pilot for the regional airline.", occurredOn: "2025-11-01" });
    const s = server(c);
    const { answer, ids } = await facts(s, "What is zqananya's zqjob as of Sep 05, 2025?");
    expect(answer).toContain("time: as of Sep 05, 2025 → through 2025-09-05");
    // The latest version up to the day is the result, the older one folded under it.
    expect(ids[0]).toBe(newer);
    expect(answer).toContain(`earlier: "Zqananya works as a zqjob teacher`);
    // What came after the day is counted, never shown: "as of" is the state then.
    expect(ids).not.toContain(later);
    expect(answer).not.toContain(later);
    expect(answer).toContain("1 more match outside it");
  });
});

describe("a hard window shows its best matches from before it", () => {
  const LABEL = "outside the window, from before it";

  test("\"after <date>\" with nothing inside: the evidence before the date is shown under the label, with its words, in ids", async () => {
    const c = brain();
    seed(c);
    const rabbit = c.store.put({ type: "memory", kind: "fact", body: "Zqdonald played with a zqpet rabbit at the farm and loved it.", occurredOn: "2034-05-06" });
    const s = server(c);
    const { answer, ids } = await facts(s, "What zqpet might zqdonald consider after May 06, 2034?");
    expect(answer).toContain("time: after May 06, 2034 → 2034-05-07 onward · 1 more match outside it");
    expect(answer).toContain("Nothing matched inside the time asked.");
    expect(answer).toContain(`${LABEL} (the best 1 of 1; not in the time asked):`);
    expect(answer).toContain(`- Zqdonald played with a zqpet rabbit at the farm and loved it. · ${rabbit}`);
    expect(answer).toContain("happened Sat 2034-05-06");
    // Shown with its words, so seen and quotable.
    expect(ids).toEqual([rabbit]);
  });

  test("\"after <date>\" with a weaker match inside: it stays the result, and the stronger one before the date follows under the label", async () => {
    const c = brain();
    seed(c);
    const rabbit = c.store.put({ type: "memory", kind: "fact", body: "Zqdonald wants a zqpet rabbit, a calm zqfluffy one.", occurredOn: "2034-05-06" });
    const birds = c.store.put({ type: "memory", kind: "fact", body: "Zqdonald saw exotic birds at the zoo.", occurredOn: "2037-02-11" });
    const s = server(c);
    const { answer, ids } = await facts(s, "What zqpet zqfluffy might zqdonald want after May 06, 2034?");
    // The window's own result comes first and keeps its rank; the earlier match never displaces it.
    expect(ids[0]).toBe(birds);
    expect(answer).toMatch(new RegExp(`^1\\. Zqdonald saw exotic birds at the zoo\\. · ${birds}`, "m"));
    const [results, earlier] = answer.split(LABEL);
    expect(results).not.toContain(rabbit);
    expect(earlier).toContain(`- Zqdonald wants a zqpet rabbit, a calm zqfluffy one. · ${rabbit}`);
    expect(ids).toEqual([birds, rabbit]);
    // "After" still filters the results: the header says what the window holds.
    expect(answer).toContain("1 match · showing 1");
  });

  test("unchanged: a window holding enough stronger matches shows nothing from before it, only the count", async () => {
    const c = brain();
    seed(c);
    const inside = [
      c.store.put({ type: "memory", kind: "fact", body: "Zqcutover zqdecided to keep the zqrollback script.", occurredOn: "2026-09-22" }),
      c.store.put({ type: "memory", kind: "fact", body: "Zqcutover zqdecided the zqrollback window is one hour.", occurredOn: "2026-09-23" }),
      c.store.put({ type: "memory", kind: "fact", body: "Zqcutover zqdecided who owns the zqrollback pager.", occurredOn: "2026-09-24" }),
    ];
    // Before the date, and weaker: one of the question's words.
    c.store.put({ type: "memory", kind: "fact", body: "Drafted the zqrollback checklist.", occurredOn: "2026-09-10" });
    const s = server(c);
    const { answer, ids } = await facts(s, "what zqdecided about zqrollback after 9/21?");
    expect(new Set(ids)).toEqual(new Set(inside));
    expect(answer).toContain("1 more match outside it");
    expect(answer).not.toContain(LABEL);
  });

  test("\"on <date>\": a match from before the day follows, one from after it never does, and the label counts only what lies before", async () => {
    const c = brain();
    seed(c);
    const day = c.store.put({ type: "memory", kind: "fact", body: "Zqlena said her zqfavourite tea is jasmine.", occurredOn: "2026-06-10" });
    const earlier = c.store.put({ type: "memory", kind: "fact", body: "Zqlena's zqfavourite zqdrink was oolong zqtea back then.", occurredOn: "2026-05-01" });
    const later = c.store.put({ type: "memory", kind: "fact", body: "Zqlena's zqfavourite zqdrink is now green zqtea.", occurredOn: "2026-08-01" });
    const s = server(c);
    const { answer, ids } = await facts(s, "zqlena zqfavourite zqdrink zqtea on 6/10/2026");
    expect(ids[0]).toBe(day);
    expect(ids).toContain(earlier);
    expect(ids).not.toContain(later);
    // The header counts both sides; the label only the side it shows from.
    expect(answer).toContain("2 more match outside it");
    expect(answer).toContain(`${LABEL} (the best 1 of 1; not in the time asked):`);
  });

  test("a window with an open start (\"before\", \"until\", \"as of\") has nothing before it to show; what came after is never shown", async () => {
    const c = brain();
    seed(c);
    c.store.put({ type: "memory", kind: "fact", body: "Zqmira lives in a zqcity flat by the river.", occurredOn: "2026-09-25" });
    const s = server(c);
    for (const q of ["where does zqmira live in the zqcity before 9/1?", "where does zqmira live in the zqcity as of 9/1?", "where does zqmira live in the zqcity until 9/1?"]) {
      const { answer, ids } = await facts(s, q);
      expect(ids).toEqual([]);
      expect(answer).toContain("1 more match outside it");
      expect(answer).not.toContain(LABEL);
    }
  });

  test("the room: the block goes before the title tail and before any result's words are cut; the answer stays inside RECALL_RESULT_CHARS", async () => {
    const c = brain();
    seed(c);
    // Many long matches inside the window, each with one of the question's words.
    const inside: string[] = [];
    for (let i = 0; i < 40; i++) {
      inside.push(c.store.put({ type: "memory", kind: "fact", title: `zqhike ${String(i)} ${"t".repeat(150)}`, body: `zqhike ${"word ".repeat(400)}${String(i)}`, occurredOn: "2026-07-01" }));
    }
    // Before the window, stronger (three of its words), and unlike each other.
    for (let i = 0; i < 3; i++) {
      const words = Array.from({ length: 60 }, (_, k) => `n${String(i)}w${String(k)}`).join(" ");
      c.store.put({ type: "memory", kind: "fact", body: `Zqhike zqboots zqtrail note ${String(i)}: ${words}`, occurredOn: "2026-05-01" });
    }
    const s = server(c);
    const question = "zqhike zqboots zqtrail after 6/1/2026";
    const { answer, ids } = await facts(s, question);
    expect(answer.length).toBeLessThanOrEqual(RECALL_RESULT_CHARS);
    expect(answer).toContain(`${LABEL} (the best 3 of 3; not in the time asked):`);
    // The page's ten results come first, the three from before after them.
    expect(ids.length).toBe(13);
    for (const id of ids.slice(0, 10)) expect(inside).toContain(id);

    // Short of room, the block goes first, before the title tail and before any result's words are cut.
    const r = factsRecall({ counterpart: c, sessionId: SESSION, vector: null, semantic: "embedder-off" }, question);
    expect(r.fromBefore?.items.length).toBe(3);
    const pad = (n: number): FactsResult => ({ ...r, memories: r.memories.map((m) => ({ ...m, line: `${m.line}${"p".repeat(n)}` })) });
    const without = (x: FactsResult): FactsResult => {
      const { fromBefore: _dropped, ...rest } = x;
      return rest;
    };
    let squeezed: number | null = null;
    for (let n = 0; n <= 1_000 && squeezed === null; n += 10) {
      const alone = renderFacts(without(pad(n)));
      // The padding where the answer without the block still fits whole, tail and all, but the block does not.
      if (alone.includes("titles only") && !renderFacts(pad(n)).includes(LABEL)) squeezed = n;
    }
    expect(squeezed).not.toBeNull();
    const at = pad(squeezed as number);
    expect(renderFacts(at)).toBe(renderFacts(without(at)));
    expect(renderFacts(at)).toContain("titles only");
    expect(renderFacts(at).length).toBeLessThanOrEqual(RECALL_RESULT_CHARS);
  });
});
