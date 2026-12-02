/**
 * TW1 (2026-12-02, from the OM-5 HaluMem read): "as of <date>" is every day
 * up to and including the date, and a hard window shows its best matches from
 * before it under their own label (`src/core/recall/time-ask.ts`,
 * `src/adapters/mcp/facts.ts#beyondPicks`). Through the MCP `recall` door.
 *
 * Hermetic: every test makes its own temp store and removes it.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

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
