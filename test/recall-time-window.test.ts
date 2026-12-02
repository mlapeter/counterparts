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
import { factsRecall, renderFacts, renderFactsShown } from "../src/adapters/mcp/facts.js";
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
    // A range under "as of" runs through its last day, as under "until" — last year's when not yet come (asked 10-03).
    expect(readTimeAsk("the plan as of Sep 12-18", clock)?.window).toEqual({ from: OPEN_START, to: "2026-09-18" });
    expect(readTimeAsk("the plan as of Oct 12-18", clock)?.window).toEqual({ from: OPEN_START, to: "2025-10-18" });
    // "on <date>" stays that one day.
    expect(readTimeAsk("what did I say on Sep 05, 2025", clock)?.window).toEqual({ from: "2025-09-05", to: "2025-09-05" });
    // "as of" a date with no year is this year's when it has come.
    expect(readTimeAsk("the plan as of 7/22", clock)?.window).toEqual({ from: OPEN_START, to: "2026-07-22" });
  });

  // Review of #904: nearestYear put "as of 12/20" asked in October at the coming December, every day through it.
  test("a yearless \"as of\" a day not yet come this year is last year's, the most recent one that has come", () => {
    // Asked 10-03.
    expect(readTimeAsk("the plan as of 12/20", clock)?.window).toEqual({ from: OPEN_START, to: "2025-12-20" });
    expect(readTimeAsk("the plan as at Dec 20", clock)?.window).toEqual({ from: OPEN_START, to: "2025-12-20" });
    expect(readTimeAsk("the plan as of 10/03", clock)?.window).toEqual({ from: OPEN_START, to: "2026-10-03" });
    // "by" keeps its nearest-year reading: a deadline ahead is a real ask.
    expect(readTimeAsk("the plan by 12/20", clock)?.window).toEqual({ from: OPEN_START, to: "2026-12-20" });
  });

  // Review of #904: the in-window version was folded up to a head dated after the day, shown CURRENT.
  test("through the tool: a version changed AFTER the as-of day never replaces the one that held then", async () => {
    const c = brain();
    seed(c);
    const v1 = c.store.put({ type: "memory", kind: "fact", body: "Zqraj works as a zqrole teacher at the high school.", occurredOn: "2025-03-01" });
    const v2 = c.store.put({ type: "memory", kind: "fact", body: "Zqraj works as a zqrole pilot for the regional airline.", occurredOn: "2025-11-01" });
    expect(settle(c.store, { holds: v2, over: v1, how: "changed", why: "new job", actor: "session" }).ok).toBe(true);
    const s = server(c);
    const { answer, ids } = await facts(s, "What is zqraj's zqrole as of Sep 05, 2025?");
    // The version the day held is the result, said to be changed since; the later one only counted.
    expect(ids).toEqual([v1]);
    expect(answer).toMatch(new RegExp(`^1\\. Zqraj works as a zqrole teacher at the high school\\. · ${v1}`, "m"));
    expect(answer).toContain(`earlier — now ${v2}`);
    expect(answer).not.toContain("pilot");
    expect(answer).toContain("1 more match outside it");
    // With no window, the current version leads, as ever.
    const now = await facts(s, "What is zqraj's zqrole?");
    expect(now.ids[0]).toBe(v2);
  });

  // The coordinator's ruling on #904: only a window with an open start caps the fold.
  test("through the tool: the cap is for an open start only — \"until\" caps as \"as of\" does; \"last week\" and \"on <date>\" lead with the current version", async () => {
    const c = brain();
    seed(c);
    // Asked Saturday 10-03: last week is 09-21..09-27 (stretched 09-19..09-29).
    const v1 = c.store.put({ type: "memory", kind: "fact", body: "Zqgym zqslot is at seven in the morning.", occurredOn: "2026-09-24" });
    const v2 = c.store.put({ type: "memory", kind: "fact", body: "Zqgym zqslot moved to six in the evening.", occurredOn: "2026-10-01" });
    expect(settle(c.store, { holds: v2, over: v1, how: "changed", why: "moved", actor: "session" }).ok).toBe(true);
    const s = server(c);
    // A cue, not a cutoff: the current version leads, the older one on its earlier: line (master's fold).
    for (const q of ["what was the zqgym zqslot last week?", "the zqgym zqslot on 9/24/2026"]) {
      const { answer, ids } = await facts(s, q);
      expect(ids[0]).toBe(v2);
      expect(ids).not.toContain(v1);
      expect(answer).toMatch(new RegExp(`^1\\. Zqgym zqslot moved to six in the evening\\. · ${v2}`, "m"));
      expect(answer).toContain(`earlier: "Zqgym zqslot is at seven in the morning.`);
    }
    // An open start with a closed end is a cutoff: the version that held then stays the result.
    for (const q of ["what was the zqgym zqslot until 9/27/2026?", "what was the zqgym zqslot as of 9/27/2026?"]) {
      const { answer, ids } = await facts(s, q);
      expect(ids).toEqual([v1]);
      expect(answer).toContain(`earlier — now ${v2}`);
      expect(answer).not.toContain("six in the evening");
    }
  });

  test("through the tool: of two unpaired values inside an \"as of\" window that tie, the one that happened later leads", async () => {
    const c = brain();
    seed(c);
    // Learned in the other order, so learned time alone would put the earlier value first.
    const late = c.store.put({ type: "memory", kind: "fact", body: "Zqnora lives in zqtown York.", occurredOn: "2025-08-01" });
    const early = c.store.put({ type: "memory", kind: "fact", body: "Zqnora lives in zqtown Leeds.", occurredOn: "2025-02-01" });
    const s = server(c);
    const { ids } = await facts(s, "where does zqnora live, zqtown as of Sep 05, 2025?");
    expect(ids.slice(0, 2)).toEqual([late, early]);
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

  // Review of #904: a reminder due after "next week", learned today, read as "from before it".
  test("a window still to come (\"next week\", \"tomorrow\") shows nothing from before it: a reminder due after it is no answer", async () => {
    const c = brain();
    seed(c);
    // Asked Saturday 10-03: next week is 10-05..10-11.
    const inside = c.store.put({ type: "memory", kind: "fact", body: "Zqbiscuit zqvet zqcheckup on Wednesday.", eventDate: "2026-10-07" });
    const afterIt = c.store.put({ type: "memory", kind: "fact", body: "Zqbiscuit zqvet zqcheckup zqbooster jab later in the month.", eventDate: "2026-10-20" });
    const s = server(c);
    for (const q of ["zqbiscuit zqvet zqcheckup zqbooster next week", "zqbiscuit zqvet zqcheckup zqbooster tomorrow"]) {
      const { answer, ids } = await facts(s, q);
      expect(answer).not.toContain(LABEL);
      expect(ids).not.toContain(afterIt);
    }
    expect((await facts(s, "zqbiscuit zqvet zqcheckup zqbooster next week")).ids).toEqual([inside]);
  });

  test("a window in the past: a reminder dated on or after its start is not \"before\" it, though learned earlier", async () => {
    const c = brain();
    seed(c);
    // Happened 09-01 and learned 10-03, but due 09-25: a reminder on or after the day asked is not "before" it.
    c.store.put({ type: "memory", kind: "fact", body: "Zqpia zqdentist zqappointment zqfilling booked.", eventDate: "2026-09-25", occurredOn: "2026-09-01" });
    const s = server(c);
    const { answer } = await facts(s, "zqpia zqdentist zqappointment zqfilling on 9/20/2026");
    expect(answer).not.toContain(LABEL);
  });

  // Review of #904: the ids named the block even when the answer had dropped it for room.
  test("dropped for room, the matches from before the window are not reported as shown", () => {
    const c = brain();
    seed(c);
    for (let i = 0; i < 12; i++) {
      const words = Array.from({ length: 80 }, (_, k) => `o${String(i)}w${String(k)}`).join(" ");
      c.store.put({ type: "memory", kind: "fact", body: `zqoak ${words}`, occurredOn: "2026-07-01" });
    }
    c.store.put({ type: "memory", kind: "fact", body: "Zqoak zqacorn zqbark: the old tree by the gate.", occurredOn: "2026-05-01" });
    const r = factsRecall({ counterpart: c, sessionId: SESSION, vector: null, semantic: "embedder-off" }, "zqoak zqacorn zqbark after 6/1/2026");
    expect(r.fromBefore?.items.length).toBe(1);
    expect(renderFactsShown(r).fromBeforeShown).toBe(true);
    // Lengthen the results step by step: the flag says exactly whether the block is in the text.
    let dropped = false;
    for (let n = 0; n <= 2_000; n += 50) {
      const shown = renderFactsShown({ ...r, memories: r.memories.map((m) => ({ ...m, line: `${m.line}${"p".repeat(n)}` })) });
      expect(shown.text.length).toBeLessThanOrEqual(RECALL_RESULT_CHARS);
      expect(shown.fromBeforeShown).toBe(shown.text.includes(LABEL));
      if (!shown.fromBeforeShown) dropped = true;
    }
    expect(dropped).toBe(true);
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
