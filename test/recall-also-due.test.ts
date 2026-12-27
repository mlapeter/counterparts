/**
 * "ALSO DUE IN THIS WINDOW" (2026-11-13, the follow-up to #815;
 * `src/adapters/mcp/facts.ts#alsoDueLines`). A topical question with a window
 * still to come filters what its words and meaning reached; the reminders due
 * in the window that they did not reach are listed apart, after the page, by
 * date: never matches, never counted, never credited.
 *
 * Hermetic: every test makes its own temp store and removes it.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { McpServer } from "../src/adapters/mcp/index.js";
import type { ToolResult } from "../src/adapters/mcp/index.js";
import { RECALL_RESULT_CHARS } from "../src/adapters/mcp/deliberate.js";
import { FACTS_ALSO_DUE_SIZE, factsRecall, renderFacts } from "../src/adapters/mcp/facts.js";
import type { FactsResult } from "../src/adapters/mcp/facts.js";
import { Counterpart } from "../src/core/counterpart.js";
import { settle } from "../src/core/reconsolidation.js";
import { findable } from "./store-fixture.js";

const ZONE = "America/Los_Angeles";
/** Saturday 2026-10-03, 15:00 local: "next week" is 10-05..10-11. */
const NOW = Date.parse("2026-10-03T22:00:00Z");
const EARLIER = Date.parse("2026-09-10T18:00:00Z");
const SESSION = "aaaaaaaa-1111-2222-3333-444444444444";

let dir: string;
const open: Counterpart[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-also-due-"));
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

function brain(now = NOW): Counterpart {
  const c = Counterpart.open({ dir: join(dir, "store"), now: () => now, timeZone: ZONE });
  findable(c.store);
  open.push(c);
  return c;
}

function ask(c: Counterpart, question: string): FactsResult {
  return factsRecall({ counterpart: c, sessionId: SESSION, vector: null, semantic: "embedder-off" }, question);
}

/** Reminders written weeks earlier, so none is in a window by when it was learned. */
function written(put: (c: Counterpart) => void): Counterpart {
  const early = brain(EARLIER);
  put(early);
  early.close();
  return brain();
}

const fact = (c: Counterpart, title: string, eventDate: string, extra: Record<string, unknown> = {}): string =>
  c.store.put({ type: "memory", kind: "fact", title, body: `${title}.`, eventDate, ...extra });

describe("also due in this window", () => {
  test("the matched reminder is the match; the week's other reminders are listed after it, by date, not counted, without it", () => {
    const ids: Record<string, string> = {};
    const c = written((e) => {
      ids["vet"] = fact(e, "Biscuit's zqvet visit", "2026-10-08");
      ids["fri"] = fact(e, "Recital at the school hall", "2026-10-09");
      ids["mon"] = fact(e, "Haircut with Jo", "2026-10-05");
      ids["far"] = fact(e, "Annual boiler service", "2026-11-20");
    });
    const r = ask(c, "zqvet next week");
    expect(r.matched).toBe(1);
    expect(r.memories.map((m) => m.id)).toEqual([ids["vet"] as string]);
    expect(r.alsoDue?.items.map((i) => i.id)).toEqual([ids["mon"] as string, ids["fri"] as string]);
    const text = renderFacts(r);
    expect(text.split("\n")[0]).toBe("1 match · showing 1");
    expect(text).toContain("also due in this window (2), not matches (open any by id):");
    expect(text).toContain(`- Haircut with Jo · due Mon 10-05 · ${ids["mon"] as string}`);
    expect(text).toContain(`- Recital at the school hall · due Fri 10-09 · ${ids["fri"] as string}`);
    expect(text.indexOf("also due in this window")).toBeGreaterThan(text.indexOf(ids["vet"] as string));
    expect(text).not.toContain("Annual boiler service");
  });

  test("at most ten, by date, then +K more; the heading counts them all", () => {
    const c = written((e) => {
      for (let d = 5; d <= 11; d++) {
        fact(e, `Morning thing ${String(d)}`, `2026-10-${String(d).padStart(2, "0")}`);
        fact(e, `Evening thing ${String(d)}`, `2026-10-${String(d).padStart(2, "0")}`);
      }
    });
    c.store.put({ type: "memory", kind: "fact", body: "The zqbike needs a chain." });
    const r = ask(c, "zqbike next week");
    expect(r.alsoDue?.items.length).toBe(FACTS_ALSO_DUE_SIZE);
    expect(r.alsoDue?.more).toBe(14 - FACTS_ALSO_DUE_SIZE);
    const dues = (r.alsoDue?.items ?? []).map((i) => i.due);
    expect(dues).toEqual([...dues].sort());
    const text = renderFacts(r);
    expect(text).toContain("also due in this window (14), not matches");
    expect(text).toContain(`+${String(14 - FACTS_ALSO_DUE_SIZE)} more`);
    // The list is not counted. The bike note names no day in it: told before it, under its own label (2026-12-26;
    // until then an undated match was a result under a week still to come, review of #815).
    expect(r.matched).toBe(0);
    expect(r.fromBefore?.items.map((i) => i.body)).toEqual([expect.stringContaining("zqbike")]);
    // Nothing matched is still nothing matched, and the list follows it.
    const none = renderFacts(ask(c, "zqnothing next week"));
    expect(none.split("\n")[0]).toBe("0 match");
    expect(none.indexOf("also due in this window (14)")).toBeGreaterThan(none.indexOf("Nothing matched."));
  });

  test("a daily repeat is one line (its first day in the window); a weekly one over two weeks is one line, its first occurrence", async () => {
    const c = written(() => {});
    const s = new McpServer({ counterpart: c, session: SESSION, scope: "/scope/one", registryDir: join(dir, "store"), now: () => NOW });
    const remember = async (args: Record<string, unknown>): Promise<string> => (await s.call("remember", args)).structuredContent["id"] as string;
    const daily = await remember({ title: "Water the plants", text: "Water the plants on the porch and in the kitchen window.", eventDate: "2026-09-01", recurring: "daily" });
    const weekly = await remember({ title: "Bins out", text: "Put the recycling and the green bins out by the road.", eventDate: "2026-09-01", recurring: "weekly" });
    c.store.put({ type: "memory", kind: "fact", body: "The zqkayak trip is on hold." });
    const r = ask(c, "zqkayak between 5 and 18 October");
    const items = r.alsoDue?.items ?? [];
    expect(items.filter((i) => i.id === daily).length).toBe(1);
    expect(items.filter((i) => i.id === weekly).length).toBe(1);
    expect(items.find((i) => i.id === daily)?.due).toBe("2026-10-05");
    expect(items.find((i) => i.id === weekly)?.due).toBe("2026-10-06");
    const text = renderFacts(r);
    expect(text).toContain("- Water the plants · due Mon 10-05, every day ·");
    expect(text).toContain("- Bins out · due Tue 10-06, every Tuesday ·");
  });

  test("the same rules as a match: a moved reminder's old date, a one-off done today, a closed occurrence are not listed", () => {
    const ids: Record<string, string> = {};
    const c = written((e) => {
      ids["old"] = fact(e, "Dentist Tue 6 Oct", "2026-10-06");
      ids["moved"] = fact(e, "Dentist moved to Tue 20 Oct", "2026-10-20");
      ids["doneToday"] = fact(e, "Return the library books", "2026-10-03", { status: "done" });
      ids["open"] = fact(e, "Pick up the frames", "2026-10-04");
    });
    expect(settle(c.store, { holds: ids["moved"] as string, over: ids["old"] as string, how: "changed", why: "the day moved", actor: "session" }).ok).toBe(true);
    c.store.put({ type: "memory", kind: "fact", body: "The zqcanoe is in the shed." });
    const listed = (ask(c, "zqcanoe the coming week").alsoDue?.items ?? []).map((i) => i.id);
    expect(listed).toEqual([ids["open"] as string]);
  });

  test("a closed occurrence of a repeat gives way to the next, which is outside the window", async () => {
    const c = written(() => {});
    const s = new McpServer({ counterpart: c, session: SESSION, scope: "/scope/one", registryDir: join(dir, "store"), now: () => NOW });
    const bins = (await s.call("remember", { title: "Bins out", text: "Put the recycling and the green bins out by the road.", eventDate: "2026-09-01", recurring: "weekly" })).structuredContent["id"] as string;
    c.store.put({ type: "memory", kind: "fact", body: "The zqcanoe is in the shed." });
    expect((ask(c, "zqcanoe next week").alsoDue?.items ?? []).map((i) => i.id)).toEqual([bins]);
    expect(c.prospective.closeOccurrence(bins, "2026-10-03")?.occurrence).toBe("2026-10-06");
    expect(ask(c, "zqcanoe next week").alsoDue).toBeUndefined();
  });

  test("no section: a question that is only time (it already lists them), a window in the past, a question with no window", () => {
    const ids: Record<string, string> = {};
    const c = written((e) => {
      ids["mon"] = fact(e, "Haircut with Jo", "2026-10-05");
      ids["past"] = fact(e, "Plumber came", "2026-09-30");
    });
    c.store.put({ type: "memory", kind: "fact", body: "The zqbike needs a chain." });
    const only = ask(c, "what's on next week");
    expect(only.alsoDue).toBeUndefined();
    expect(only.memories.map((m) => m.id)).toEqual([ids["mon"] as string]);
    expect(renderFacts(only)).not.toContain("also due in this window");
    expect(ask(c, "zqbike last week").alsoDue).toBeUndefined();
    expect(ask(c, "zqbike").alsoDue).toBeUndefined();
  });

  test("when the answer runs out of room the list goes first, before the title tail and any excerpt", () => {
    const c = written((e) => {
      for (let d = 5; d <= 11; d++) fact(e, `Reminder ${String(d)}`, `2026-10-${String(d).padStart(2, "0")}`);
    });
    // Bodies under 300 (LC1: were ~415): a longer one steps back from 700 to 300 before any block goes
    // (recall-lc1-fuller-excerpts.test.ts), so the list going first is shown where that step saves nothing.
    for (let i = 0; i < 40; i++) c.store.put({ type: "memory", kind: "fact", body: `zqlong note ${String(i)}: ${"word ".repeat(50)}` });
    const r = ask(c, "zqlong the coming week");
    expect(r.alsoDue?.items.length).toBe(6);
    // Pad the first title so the answer fits without the list and not with it.
    const without = renderFacts({ ...r, alsoDue: undefined } as FactsResult).length;
    const pad = RECALL_RESULT_CHARS - without - 5;
    const first = r.memories[0];
    expect(first).toBeDefined();
    const padded = { ...r, memories: [{ ...first!, line: `${first!.line}${"x".repeat(pad)}` }, ...r.memories.slice(1)] } as FactsResult;
    const text = renderFacts(padded);
    expect(text.length).toBeLessThanOrEqual(RECALL_RESULT_CHARS);
    expect(text).toContain("next 20, titles only");
    expect(text).not.toContain("also due in this window");
  });
});

describe("through the recall tool", () => {
  const body = (r: ToolResult): Record<string, unknown> => r.structuredContent;

  test("a topical question next week: its one match is the answer (and its ids); the week's other reminders are listed under the heading", async () => {
    const c = written(() => {});
    const s = new McpServer({ counterpart: c, session: SESSION, scope: "/scope/one", registryDir: join(dir, "store"), now: () => NOW });
    const remember = async (title: string, eventDate: string): Promise<string> => body(await s.call("remember", { title, text: `${title}, on the calendar for that day.`, eventDate }))["id"] as string;
    const vet = await remember("Biscuit's vet, Dr. Okafor", "2026-10-08");
    const haircut = await remember("Haircut with Jo", "2026-10-05");
    const recital = await remember("Recital at the school hall", "2026-10-09");
    const out = body(await s.call("recall", { question: "when is Biscuit's vet next week", mode: "facts" }));
    expect(out["ids"]).toEqual([vet]);
    expect(out["matched"]).toBe(1);
    const answer = String(out["answer"]);
    expect(answer).toContain("also due in this window (2), not matches (open any by id):");
    expect(answer).toContain(`- Haircut with Jo · due Mon 10-05 · ${haircut}`);
    expect(answer).toContain(`- Recital at the school hall · due Fri 10-09 · ${recital}`);
    // Listed, not shown: no recall credit, no quotable record.
    expect(c.store.gateRecords(SESSION, "asked").map((r) => r.ref)).not.toContain(haircut);
  });
});

/** Unrelated notes, so a word a test asks for is rare in the store (a word in nearly every row weighs nothing). */
function filler(c: Counterpart, n: number): void {
  for (let i = 0; i < n; i++) c.store.put({ type: "memory", kind: "fact", body: `Filler note ${String(i)} about the garden, the weather and lunch number ${String(i)}.` });
}

describe("also due in this window: the review of #817", () => {
  test("a match is never listed as not a match: matches past page 1 and its tail", () => {
    const c = written((e) => {
      for (let i = 0; i < 35; i++) fact(e, `zqtrip stop at kq${String(i)}town for wq${String(i)}food`, `2026-10-${String(5 + (i % 7)).padStart(2, "0")}`);
    });
    filler(c, 120);
    const r = ask(c, "zqtrip next week");
    expect(r.matched).toBe(35);
    expect(r.memories.length).toBe(10);
    expect(r.tail.length).toBe(20);
    expect(r.alsoDue).toBeUndefined();
    expect(renderFacts(r)).not.toContain("also due in this window");
  });

  test("a near-duplicate left out of the matches is not listed as not a match", () => {
    const c = written((e) => {
      const words = "Zqmeeting with the accountant about the quarterly figures and the receipts";
      e.store.put({ type: "memory", kind: "fact", title: words, body: `${words}.`, eventDate: "2026-10-08" });
      e.store.put({ type: "memory", kind: "fact", title: words, body: `${words}!`, eventDate: "2026-10-08" });
    });
    filler(c, 20);
    const r = ask(c, "zqmeeting next week");
    expect(r.matched).toBe(1);
    expect(r.duplicates).toBe(1);
    expect(r.alsoDue).toBeUndefined();
  });

  test("day-dated reminders first by date, then month and range ones; a month reads as one", () => {
    const ids: Record<string, string> = {};
    const c = written((e) => {
      ids["month"] = fact(e, "Renew the parking permit", "2026-10");
      ids["range"] = fact(e, "Gallery show runs", "2026-10-05..2026-10-09");
      ids["day"] = fact(e, "Haircut with Jo", "2026-10-07");
    });
    c.store.put({ type: "memory", kind: "fact", body: "The zqbike needs a chain." });
    const r = ask(c, "zqbike next week");
    expect(r.alsoDue?.items.map((i) => i.id)).toEqual([ids["day"] as string, ids["month"] as string, ids["range"] as string]);
    const text = renderFacts(r);
    expect(text).toContain("- Renew the parking permit · due in October ·");
    expect(text).toContain("- Gallery show runs · due Mon 10-05..Fri 10-09 ·");
  });

  test("not listed: a memory this asker may not see, and an archived one", () => {
    const ids: Record<string, string> = {};
    const c = written((e) => {
      ids["closed"] = fact(e, "Private appointment", "2026-10-06");
      ids["archived"] = fact(e, "Old plan", "2026-10-07");
      ids["open"] = fact(e, "Haircut with Jo", "2026-10-08");
    });
    c.store.archive(ids["archived"] as string, "test");
    c.store.put({ type: "memory", kind: "fact", body: "The zqbike needs a chain." });
    const r = factsRecall({ counterpart: c, sessionId: SESSION, vector: null, semantic: "embedder-off", closed: new Set([ids["closed"] as string]) }, "zqbike next week");
    expect(r.alsoDue?.items.map((i) => i.id)).toEqual([ids["open"] as string]);
  });

  test("monthly and yearly repeats are listed once, by their occurrence in the window", async () => {
    const c = written(() => {});
    const s = new McpServer({ counterpart: c, session: SESSION, scope: "/scope/one", registryDir: join(dir, "store"), now: () => NOW });
    const remember = async (args: Record<string, unknown>): Promise<string> => (await s.call("remember", args)).structuredContent["id"] as string;
    const rent = await remember({ title: "Pay the rent", text: "Pay the rent for the flat to the landlord's account.", eventDate: "2026-01-07", recurring: "monthly" });
    const bday = await remember({ title: "Sam's birthday", text: "Sam's birthday: a card and a call in the evening.", eventDate: "1990-10-09", recurring: "yearly" });
    c.store.put({ type: "memory", kind: "fact", body: "The zqbike needs a chain." });
    const items = ask(c, "zqbike next week").alsoDue?.items ?? [];
    expect(items.map((i) => [i.id, i.due])).toEqual([
      [rent, "2026-10-07"],
      [bday, "2026-10-09"],
    ]);
  });

  test("a reminder due today that a newer done memory says happened is not listed; \"today\" with a topic word lists what is due today", () => {
    const ids: Record<string, string> = {};
    const c = written((e) => {
      ids["launch"] = fact(e, "zqshop launch day: Saturday 3 Oct", "2026-10-03");
      ids["bank"] = fact(e, "Call the bank about the card", "2026-10-03");
    });
    c.store.put({ type: "memory", kind: "fact", body: "The zqbike needs a chain." });
    const before = (ask(c, "zqbike today").alsoDue?.items ?? []).map((i) => i.id).sort();
    expect(before).toEqual([ids["bank"] as string, ids["launch"] as string].sort());
    c.store.put({ type: "memory", kind: "fact", title: "zqshop launched: 11 pieces sold", body: "The zqshop launched today, 11 pieces sold.", status: "done" });
    const after = (ask(c, "zqbike today").alsoDue?.items ?? []).map((i) => i.id);
    expect(after).toEqual([ids["bank"] as string]);
  });
});
