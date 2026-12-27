/**
 * OM27-A (2026-12-15, from the weak-writer review's P4 and P3(a)): three cheap
 * fixes, each through its real door.
 *
 *   P4(i).   A yearless day or month asked forward ("the conference starting
 *            January 20" asked in December) is the coming one when nearer.
 *   P4(ii).  A stated window that holds nothing, with nothing before it and
 *            every match after it, says so and shows the best few after it.
 *   P4(iii). An event anchor dated to a month is the whole month, not its 1st.
 *   P3(a).   A chapter title is a line: one past `CHAPTER_TITLE_LINE_CHARS`
 *            keeps its first clause, and the whole of it heads the text.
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
import { readTimeAsk } from "../src/core/recall/index.js";
import { CHAPTER_TITLE_CUT_CHARS, chapterTitleLine } from "../src/core/self/index.js";
import { findable } from "./store-fixture.js";

const ZONE = "America/Denver";
/** 2026-12-15, 12:00 local. */
const NOW = Date.parse("2026-12-15T19:00:00Z");
const SESSION = "bbbbbbbb-1111-2222-3333-444444444444";

let dir: string;
const open: Counterpart[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-om27a-"));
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

function server(c: Counterpart, now = NOW): McpServer {
  return new McpServer({ counterpart: c, session: SESSION, scope: "/scope/one", registryDir: join(dir, "store"), now: () => now });
}

async function facts(s: McpServer, question: string): Promise<{ answer: string; ids: string[] }> {
  const r: ToolResult = await s.call("recall", { question, mode: "facts" });
  const b = r.structuredContent;
  return { answer: String(b["answer"]), ids: (b["ids"] as string[] | undefined) ?? [] };
}

const timeLine = (answer: string): string => answer.split("\n").find((l) => l.startsWith("time:")) ?? "";

const at = (day: string, zone = ZONE): { now: number; zone: string } => ({ now: Date.parse(`${day}T19:00:00Z`), zone });
const said = (q: string, day: string): string | null => {
  const t = readTimeAsk(q, at(day));
  return t?.said == null ? null : `${t.said.from}..${t.said.to}`;
};

describe("P4(i). a yearless day or month asked forward is the coming one when nearer", () => {
  test("the parser: forward words move it ahead, past or plain questions keep yearFor's", () => {
    // In December, January is next month.
    expect(said("the conference starting January 20, what is it about?", "2026-12-15")).toBe("2027-01-20..2027-01-20");
    expect(said("what's planned for 1/8?", "2026-12-15")).toBe("2027-01-08..2027-01-08");
    expect(said("what's coming up in January?", "2026-12-15")).toBe("2027-01-01..2027-01-31");
    expect(said("what's coming up in early January?", "2026-12-15")).toBe("2027-01-01..2027-01-10");
    // A month not yet begun (Bl092's shape): this year's, not last year's.
    expect(said("the workshop starting September 15", "2024-08-02")).toBe("2024-09-15..2024-09-15");
    // Guards: a past question, a plain one, and a forward one whose past reading is nearer.
    expect(said("what did we decide about the trip on January 8?", "2026-12-15")).toBe("2026-01-08..2026-01-08");
    expect(said("what happened in January?", "2026-12-15")).toBe("2026-01-01..2026-01-31");
    expect(said("on 5 December", "2026-11-10")).toBe("2025-12-05..2025-12-05");
    expect(said("planned for January 20", "2026-03-15")).toBe("2026-01-20..2026-01-20");
    // A bound keeps its own rule ("since" the one begun).
    expect(said("what's coming since January?", "2026-12-15")).toBe("2026-01-01..2026-12-15");
    // A range asked forward, both ends ahead.
    expect(said("the upcoming conference from January 20 to 22", "2026-12-15")).toBe("2027-01-20..2027-01-22");
    expect(said("the conference 1/20-1/22, what's planned?", "2026-12-15")).toBe("2027-01-20..2027-01-22");
    // A perfect tense looks back, whatever forward word follows.
    expect(said("the diet I've been on starting January 20", "2026-12-15")).toBe("2026-01-20..2026-01-20");
    expect(said("what do I have planned for January 20?", "2026-12-15")).toBe("2027-01-20..2027-01-20");
  });

  test("through the tool: a plan written with no date is found under the coming day", async () => {
    const c = brain();
    seed(c);
    const plan = c.store.put({ type: "memory", kind: "fact", body: "Signed up for the zqrobotics zqconference starting January 20 in Denver." });
    const got = await facts(server(c), "What is the zqconference starting January 20 about?");
    expect(timeLine(got.answer)).toContain("January 20 → 2027-01-20");
    expect(got.ids).toEqual([plan]);
  });

  test("through the tool: \"the zqconference starting January 20\" asked in December finds the coming one", async () => {
    const c = brain();
    seed(c);
    const coming = c.store.put({ type: "memory", kind: "fact", body: "Zqconference on zqrobotics, starting 2027-01-20 in Denver.", eventDate: "2027-01-20" });
    c.store.put({ type: "memory", kind: "fact", body: "Zqconference on zqgardening, 2026-01-20, went well.", occurredOn: "2026-01-20" });
    const got = await facts(server(c), "What is the zqconference starting January 20 about?");
    expect(timeLine(got.answer)).toContain("January 20 → 2027-01-20");
    expect(got.ids[0]).toBe(coming);
  });
});

describe("P4(i), fix round: a window still to come that holds nothing shows the best few told before it", () => {
  test("through the tool: a plan dated by the day it was told (12-10, no reminder date), asked 12-15 about the coming January 20, is found under its own label", async () => {
    const c = brain();
    seed(c);
    const plan = c.store.put({ type: "memory", kind: "fact", body: "Signed up for the zqrobotics zqconference starting January 20 in Denver.", occurredOn: "2026-12-10" });
    const got = await facts(server(c), "What is the zqconference starting January 20 about?");
    expect(timeLine(got.answer)).toContain("January 20 → 2027-01-20");
    expect(got.answer).toContain("Nothing matched inside the time asked.");
    expect(got.answer).toContain("told before it, not dated in the time asked (the best 1 of 1):");
    expect(got.ids).toEqual([plan]);
    const row = JSON.parse(c.store.eventLog({ name: "mcp.recall", order: "desc", limit: 1 })[0]?.payload ?? "{}") as Record<string, unknown>;
    expect(row["time"]).toBe("told-before");
  });

  test("guard: a reminder due after the window's start is not shown under it", async () => {
    const c = brain();
    seed(c);
    const due = c.store.put({ type: "memory", kind: "fact", body: "Pay the zqconference zqfee.", eventDate: "2027-02-01" });
    const got = await facts(server(c), "What zqconference zqfee is due on January 20?");
    expect(timeLine(got.answer)).toContain("→ 2027-01-20");
    expect(got.answer).not.toContain("told before it");
    expect(got.ids).not.toContain(due);
  });

  // Changed 2026-12-26: it was "an answer with results is never padded" (review of #1004). One result dated then hid
  // everything else told of the same thing; now that follows, under its label, never counted as a result.
  test("an answer with results shows what was told before it too, after them and apart", async () => {
    const c = brain();
    seed(c);
    const inside = c.store.put({ type: "memory", kind: "fact", body: "Zqconference zqrobotics keynote.", eventDate: "2027-01-20" });
    const told = c.store.put({ type: "memory", kind: "fact", body: "Signed up for the zqrobotics zqconference.", occurredOn: "2026-12-10" });
    const got = await facts(server(c), "What is the zqconference starting January 20 about?");
    expect(got.answer.split("\n")[0]).toBe("1 match · showing 1");
    expect(got.ids).toEqual([inside, told]);
    const label = got.answer.indexOf("told before it, not dated in the time asked (the best 1 of 1):");
    expect(label).toBeGreaterThan(got.answer.indexOf(inside));
    expect(got.answer.indexOf(told)).toBeGreaterThan(label);
  });
});

describe("P4(iii). an event anchor dated to a month is the whole month", () => {
  test("through the tool: \"around the zqmove\" (dated 2026-05) keeps a match from 05-20 and leaves out one from August", async () => {
    const c = brain();
    seed(c);
    const move = c.store.put({ type: "memory", kind: "fact", body: "The zqmove to Boulder.", occurredOn: "2026-05" });
    const inside = c.store.put({ type: "memory", kind: "fact", body: "Got a green zqcouch for the new place.", occurredOn: "2026-05-20" });
    const later = c.store.put({ type: "memory", kind: "fact", body: "Got a zqcouch cover in the sale.", occurredOn: "2026-08-10" });
    const got = await facts(server(c), "Which zqcouch did I get around the zqmove?");
    expect(timeLine(got.answer)).toContain(`→ 2026-05 (${move}), window 04-29..06-02`);
    expect(got.ids).toContain(inside);
    expect(got.ids).not.toContain(later);
  });

  test("guard: an anchor dated to a day keeps its day, give or take the stretch", async () => {
    const c = brain();
    seed(c);
    const move = c.store.put({ type: "memory", kind: "fact", body: "The zqmove to Boulder.", occurredOn: "2026-05-10" });
    c.store.put({ type: "memory", kind: "fact", body: "Got a green zqcouch for the new place.", occurredOn: "2026-05-20" });
    const got = await facts(server(c), "Which zqcouch did I get around the zqmove?");
    expect(timeLine(got.answer)).toContain(`→ 05-10 (${move}), window 05-08..05-12`);
  });
});

describe("P4(ii). a stated window with nothing inside and nothing before shows the best few after it", () => {
  /** One unrelated early row (it blocks P-E's "nothing is dated that early"), and the matches all after the window. */
  function laterStore(): { c: Counterpart; later: string[] } {
    const c = brain();
    seed(c);
    c.store.put({ type: "memory", kind: "fact", body: "Renewed the car registration.", occurredOn: "2023-01-12" });
    const later = [
      c.store.put({ type: "memory", kind: "fact", body: "The zqstorytelling zqworkshop covers voice and pacing.", occurredOn: "2024-09-15" }),
      c.store.put({ type: "memory", kind: "fact", body: "Signed up for the zqstorytelling zqworkshop.", occurredOn: "2024-08-01" }),
    ];
    return { c, later };
  }

  test("through the tool: a stated day before every match says nothing is from then and shows them, labelled", async () => {
    const { c, later } = laterStore();
    const got = await facts(server(c), "What did the zqstorytelling zqworkshop cover on 2024-03-05?");
    expect(timeLine(got.answer)).toContain("2024-03-05 → 2024-03-05");
    // On master: "Nothing matched." and no ids.
    expect(got.answer).not.toContain("Nothing matched. Try");
    expect(got.answer).toContain("Nothing matched inside the time asked.");
    expect(got.answer).toContain("nothing from the time asked; from after it instead (the best 2 of 2; not in the time asked):");
    expect(got.answer).not.toContain("nothing is dated that early");
    expect(new Set(got.ids)).toEqual(new Set(later));
    const row = JSON.parse(c.store.eventLog({ name: "mcp.recall", order: "desc", limit: 1 })[0]?.payload ?? "{}") as Record<string, unknown>;
    expect(row["time"]).toBe("after");
  });

  test("guard: a cutoff (\"before D\") shows nothing from after it", async () => {
    const { c } = laterStore();
    const got = await facts(server(c), "What did the zqstorytelling zqworkshop cover before 2024-03-05?");
    expect(got.answer).not.toContain("from after it instead");
    expect(got.ids).toEqual([]);
  });

  test("guard: a match before the window keeps TW1's block, not the after one", async () => {
    const { c } = laterStore();
    const old = c.store.put({ type: "memory", kind: "fact", body: "A zqstorytelling zqworkshop flyer, back in 2023.", occurredOn: "2023-11-02" });
    const got = await facts(server(c), "What did the zqstorytelling zqworkshop cover on 2024-03-05?");
    expect(got.answer).toContain("outside the window, from before it");
    expect(got.answer).not.toContain("from after it instead");
    expect(got.ids).toContain(old);
  });

  test("guard: a question that is only time stays empty", async () => {
    const { c } = laterStore();
    const got = await facts(server(c), "what happened on 2024-03-05?");
    expect(got.ids).toEqual([]);
    expect(got.answer).not.toContain("from after it instead");
  });
});

describe("P3(a). a chapter title is a line", () => {
  const LONG =
    "Zqmel shared her recent charity race for mental health and self-care efforts; Zqcar shared her plans and research on adoption for building a family, receiving encouragement from Zqmel";

  test("the rule: past the line, the first clause is the title and the whole title heads the text; a line is left alone; a second pass changes nothing", () => {
    const once = chapterTitleLine(LONG, "Conversation on 25 May 2023 about charity and adoption.");
    expect(once.title).toBe("Zqmel shared her recent charity race for mental health and self-care efforts");
    expect(once.text).toBe(`${LONG}\n\nConversation on 25 May 2023 about charity and adoption.`);
    expect(chapterTitleLine(once.title, once.text)).toEqual(once);
    // A title of a line, over a text of any length: as it came.
    expect(chapterTitleLine("The zqkiln afternoon", "x")).toEqual({ title: "The zqkiln afternoon", text: "x" });
    // Past the cut with a text shorter than itself: moved, though under the line.
    const mid = "Zqjon and Zqgina caught up: Zqgina shared news of a fashion internship and Zqjon is finishing a business plan";
    expect(mid.length).toBeGreaterThan(CHAPTER_TITLE_CUT_CHARS);
    expect(chapterTitleLine(mid, "Short.").title).toBe("Zqjon and Zqgina caught up");
    expect(chapterTitleLine(mid, "x".repeat(400)).title).toBe(mid);
    // No clause end in reach: cut at a word, with an ellipsis, within the cut.
    const run = `${"zqword ".repeat(30).trim()}`;
    const cut = chapterTitleLine(run, "").title;
    expect(cut.endsWith("…")).toBe(true);
    expect(cut.length).toBeLessThanOrEqual(CHAPTER_TITLE_CUT_CHARS);
  });

  test("through the chapter tool: the episode and its summary take the line, the chapter's text keeps every word", async () => {
    const c = brain();
    const s = server(c);
    const out = (await s.call("chapter", { text: "Conversation on 25 May 2023 about charity and adoption.", title: LONG, summary: "Charity race and adoption plans." }))
      .structuredContent;
    expect(out["stored"]).toBe(true);
    const episodeId = out["episodeId"] as string;
    const title = "Zqmel shared her recent charity race for mental health and self-care efforts";
    expect(c.store.row(episodeId)?.title).toBe(title);
    // The heading, then the whole title as the text's first paragraph, then the text as written.
    expect(c.store.readProse(episodeId).body).toMatch(new RegExp(`^## chapter 1 [^\\n]*\\n\\n${LONG}\\n\\nConversation on 25 May 2023 about charity and adoption\\.\\n$`));
    const summaryId = (out["summary"] as Record<string, unknown>)["memoryId"] as string;
    expect(c.store.row(summaryId)?.title).toBe(title);
  });

  test("guard: a title of a line over a short chapter is stored as it came", async () => {
    const c = brain();
    const s = server(c);
    const text = "Fired the zqkiln with Zqmel all afternoon; the glaze ran but the bowls held.";
    const out = (await s.call("chapter", { text, title: "The zqkiln afternoon" })).structuredContent;
    expect(out["stored"]).toBe(true);
    const episodeId = out["episodeId"] as string;
    expect(c.store.row(episodeId)?.title).toBe("The zqkiln afternoon");
    expect(c.store.readProse(episodeId).body).toMatch(new RegExp(`^## chapter 1 [^\\n]*\\n\\n${text}\\n$`));
  });
});
