/**
 * QX1 — THE QUERY-FOCUSED EXCERPT (2026-12-01). A facts-mode list excerpt
 * opens on the part of a long memory the question's words reach, when that
 * part is past the 300-character head; otherwise it is the head
 * (`deliberate.ts#focusExcerpt`). Head and window close on whole sentences
 * (2026-12-22; `core/excerpt.ts`, held in `excerpt-whole-sentences.test.ts`).
 *
 * Hermetic: every test makes its own temp store and removes it.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { McpServer } from "../src/adapters/mcp/index.js";
import type { ToolResult } from "../src/adapters/mcp/index.js";
import { RECALL_EXCERPT_CHARS, focusExcerpt, refocus } from "../src/adapters/mcp/deliberate.js";
import type { ExcerptFocus } from "../src/adapters/mcp/deliberate.js";
import { FACTS_WHOLE_CHARS, factsRecall, renderFacts } from "../src/adapters/mcp/facts.js";
import type { FactsResult } from "../src/adapters/mcp/facts.js";
import { Counterpart } from "../src/core/counterpart.js";
import { mostShown } from "../src/core/excerpt.js";
import { stemTerm } from "../src/core/store/index.js";
import { findable } from "./store-fixture.js";

const ZONE = "America/Los_Angeles";
const NOW = Date.parse("2026-10-03T22:00:00Z");
const SESSION = "aaaaaaaa-1111-2222-3333-444444444444";

let dir: string;
const open: Counterpart[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-qx1-"));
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

function server(): McpServer {
  const c = Counterpart.open({ dir: join(dir, "store"), now: () => NOW, timeZone: ZONE });
  findable(c.store);
  open.push(c);
  return new McpServer({ counterpart: c, session: SESSION, scope: "/scope/one", now: () => NOW });
}
const body = (r: ToolResult): Record<string, unknown> => r.structuredContent;

const FILLER = [
  "Ran the morning loop around the reservoir before breakfast.",
  "The tax filing deadline moved to October this year.",
  "Prefers dense espresso over filter coffee at home.",
  "The garage door opener needs a new battery soon.",
  "Rebasing keeps the history readable for reviewers.",
  "The neighbour's cat sits on the fence every evening.",
  "Bought hiking boots that finally fit properly.",
  "The library closes early on Sundays now.",
];

/** About 400 characters that open the long memory and match nothing asked below but its name. */
const OPENING =
  "Zqcaroline went to the support group on Tuesday evening and talked for a long while with the others about her week, " +
  "her plans for the autumn term, the counselling course she keeps meaning to start, and the friend who moved away in spring. " +
  "The room was warm and somebody had brought soup, so she stayed late and helped stack the chairs before walking home along the canal path.";
/**
 * About 350 characters between OPENING and LATE that match nothing asked: a
 * result shows whole up to `FACTS_WHOLE_CHARS` (700, LC1), so through MCP the
 * part asked has to sit past 700 for the excerpt to move (it sat past 300
 * before LC1, and OPENING + LATE alone did it).
 */
const MIDDLE =
  " On the way she stopped at the corner shop for bread and milk, chatted with the owner about the weather and the roadworks on the high street," +
  " and then sat for a while on the bench by the old fountain, watching the pigeons and the people coming home from work, until the light went" +
  " and the lamps came on one by one along the water.";
/** Past the window: enough that a window around LATE cannot reach the end. */
const AFTER =
  " Then she went home and slept, and the next morning she phoned her sister to tell her about it all over again, the soup and the chairs" +
  " and the canal, and her sister said she should write it down somewhere before the details went, so she did, in the green notebook by the bed.";
const LATE = " Afterwards she painted a big sign for the march. It read Trans Lives Matter in rainbow letters, and she carried it the whole way.";

/** The head part a moved excerpt over OPENING keeps in front (variant B): its first sentence runs past 100, so 100 at a word. */
const OPENING_LEAD = "Zqcaroline went to the support group on Tuesday evening and talked for a long while with the others";

/** The excerpt line under a result: the line after its labeled lines, the one indented that is not a labeled line. */
function excerptOf(answer: string, id: string): string {
  const lines = answer.split("\n");
  const at = lines.findIndex((l) => /^\d+\. /.test(l) && l.includes(id));
  expect(at).toBeGreaterThanOrEqual(0);
  const end = lines.findIndex((l, i) => i > at && (l === "" || /^\d+\. /.test(l)));
  const block = lines.slice(at + 1, end < 0 ? undefined : end);
  return (block[block.length - 1] ?? "").replace(/^ {3}/, "").replace(NOTICE, "");
}

/** What a cut excerpt says is left out, after its words (`excerpt.ts#leftOut`). */
const NOTICE = / \[[^\][]* more characters: open it\]$/;

/** The head: the body from its start, closed on a whole sentence. */
function isHead(excerpt: string, text: string): void {
  expect(text.startsWith(excerpt)).toBe(true);
  expect(excerpt.length).toBeGreaterThan(FACTS_WHOLE_CHARS / 2);
  expect(excerpt.length).toBeLessThanOrEqual(mostShown(FACTS_WHOLE_CHARS));
  expect(excerpt.endsWith(".")).toBe(true);
}

async function seeded(s: McpServer, text: string): Promise<string> {
  for (const f of FILLER) await s.call("remember", { text: f });
  return String(body(await s.call("remember", { title: "Zqcaroline's week", text }))["id"]);
}

describe("QX1: the facts excerpt opens on the part the question reaches", () => {
  test("through MCP recall: a phrase past character 700 is in the excerpt, the cut marked in front, the close on a sentence (LC1: was past 300)", async () => {
    const s = server();
    // AFTER twice: a 700 window around LATE reaches past one.
    const text = OPENING + MIDDLE + LATE + AFTER + AFTER;
    expect(text.indexOf("Trans Lives Matter")).toBeGreaterThan(FACTS_WHOLE_CHARS);
    const id = await seeded(s, text);
    const answer = String(body(await s.call("recall", { question: "What did Zqcaroline's sign at the march say?", mode: "facts" }))["answer"]);
    const excerpt = excerptOf(answer, id);
    expect(excerpt).toContain("Trans Lives Matter");
    // Variant B: the head part first, then the window, " … " between.
    expect(excerpt.startsWith(`${OPENING_LEAD} … `)).toBe(true);
    expect(excerpt.endsWith(".")).toBe(true);
    // The kept head part breaks off inside its long first sentence, and the answer says so, with the id.
    expect(answer).toMatch(new RegExp(`\\[cut mid-sentence, \\d+ more characters: open it\\]`));
    expect(excerpt.length).toBeLessThanOrEqual(mostShown(FACTS_WHOLE_CHARS));
    // The window opens on a sentence when one starts within reach.
    expect(excerpt.slice(OPENING_LEAD.length)).toMatch(/^ … [A-Z]/);
  });

  test("a stemmed match counts: \"painting\" asked reaches \"painted\" written", async () => {
    const s = server();
    const id = await seeded(s, OPENING + LATE + " Then she went home and slept, and the next morning she phoned her sister to tell her about it all over again.");
    const answer = String(body(await s.call("recall", { question: "Zqcaroline painting march", mode: "facts" }))["answer"]);
    expect(excerptOf(answer, id)).toContain("painted a big sign for the march");
  });

  test("a window that reaches the body's end has no closing mark", async () => {
    const s = server();
    const id = await seeded(s, OPENING + MIDDLE + MIDDLE + MIDDLE + LATE);
    const answer = String(body(await s.call("recall", { question: "What did Zqcaroline's sign at the march say?", mode: "facts" }))["answer"]);
    const excerpt = excerptOf(answer, id);
    expect(excerpt).toContain("Trans Lives Matter");
    expect(excerpt.startsWith(`${OPENING_LEAD} … `)).toBe(true);
    expect(excerpt.endsWith("the whole way.")).toBe(true);
    expect(excerpt.length).toBeLessThanOrEqual(mostShown(FACTS_WHOLE_CHARS));
  });

  test("unchanged: the question's words match inside the head — the head", async () => {
    const s = server();
    const text = OPENING + MIDDLE + LATE;
    const id = await seeded(s, text);
    const answer = String(body(await s.call("recall", { question: "Zqcaroline support group soup", mode: "facts" }))["answer"]);
    // The head at 700 (LC1; it was the head at 300).
    isHead(excerptOf(answer, id), text);
    expect(excerptOf(answer, id).startsWith(OPENING)).toBe(true);
  });

  test("unchanged: a later match that is no better than the head's (a tie) keeps the head", async () => {
    const s = server();
    // The one term asked opens the body and comes again past the head: the later window holds no more, so the head stands.
    const text = OPENING + MIDDLE + " Zqcaroline liked the walk.";
    expect(text.indexOf("liked the walk")).toBeGreaterThan(FACTS_WHOLE_CHARS);
    const id = await seeded(s, text);
    const answer = String(body(await s.call("recall", { question: "Zqcaroline", mode: "facts" }))["answer"]);
    isHead(excerptOf(answer, id), text);
  });

  test("unchanged: no word of the question in the body (found by its title) — the head", async () => {
    const s = server();
    const text = OPENING.replace("Zqcaroline", "She") + MIDDLE + LATE;
    const id = await seeded(s, text);
    const answer = String(body(await s.call("recall", { question: "Zqcaroline", mode: "facts" }))["answer"]);
    isHead(excerptOf(answer, id), text);
    expect(excerptOf(answer, id).startsWith("She went to the support group")).toBe(true);
  });
});

describe("focusExcerpt / excerptAround (the pure parts)", () => {
  const text = OPENING + LATE + " Then she went home and slept.";
  /** The question's terms as recall weighs them: stemmed, as the index is. */
  const terms = (pairs: [string, number][]): Map<string, number> => new Map(pairs.map(([t, w]) => [stemTerm(t), w]));

  test("no terms: the head, on whole sentences; a body that fits: itself", () => {
    const head = focusExcerpt(text, new Map(), 300).text;
    expect(text.startsWith(head)).toBe(true);
    expect(head).toEndWith("painted a big sign for the march.");
    expect(focusExcerpt("A short body about the march.", terms([["march", 1]]), 300)).toEqual({ text: "A short body about the march." });
  });

  test("the rarer term wins over a commoner one in the head", () => {
    const got = focusExcerpt(text, terms([["zqcaroline", 0.5], ["sign", 2]]), 300);
    expect(got.text).toContain("sign for the march");
    expect(got.focus).toBeDefined();
    // The commoner one heavier: the head stands.
    const stood = focusExcerpt(text, terms([["zqcaroline", 3], ["sign", 2]]), 300);
    expect(stood.text).toBe(focusExcerpt(text, new Map(), 300).text);
    expect(stood.focus).toBeUndefined();
  });

  test("cut shorter for room, a focused excerpt keeps its span", () => {
    const got = focusExcerpt(text, terms([["trans", 2], ["lives", 2], ["matter", 2]]), 300);
    expect(got.text).toContain("Trans Lives Matter");
    const f = got.focus as ExcerptFocus;
    // Equal weights: the focus is the first of them, the heaviest's earliest.
    expect(got.text.slice(f.start, f.end)).toBe("Trans");
    expect(got.text.slice(0, f.lead)).toBe(OPENING_LEAD);
    const at150 = refocus(got.text, f, 150).text;
    expect(at150).toContain("Trans Lives Matter");
    expect(at150.length).toBeLessThanOrEqual(mostShown(150));
    // At 150 the head part is cut to 50 at a word; at 60 it is dropped.
    expect(at150.startsWith("Zqcaroline went to the support group on Tuesday … ")).toBe(true);
    const at60 = refocus(got.text, f, 60).text;
    expect(at60).toContain("Trans Lives Matter");
    expect(at60.length).toBeLessThanOrEqual(mostShown(60));
    expect(at60.startsWith("…")).toBe(true);
    expect(at60).not.toContain("Zqcaroline");
  });
});

describe("review of #900", () => {
  function brain(): Counterpart {
    const c = Counterpart.open({ dir: join(dir, "store"), now: () => NOW, timeZone: ZONE });
    findable(c.store);
    open.push(c);
    return c;
  }
  const ask = (c: Counterpart, q: string): FactsResult =>
    factsRecall({ counterpart: c, sessionId: SESSION, vector: null, semantic: "embedder-off" }, q, {});
  /** The excerpt lines of a rendered answer: indented, not a labeled line. */
  const excerpts = (answer: string, id: string): string[] => {
    const out: string[] = [];
    const lines = answer.split("\n");
    lines.forEach((l, i) => {
      if (!/^\d+\. /.test(l) || !l.includes(id)) return;
      const end = lines.findIndex((x, k) => k > i && (x === "" || /^\d+\. /.test(x)));
      const block = lines.slice(i + 1, end < 0 ? undefined : end);
      out.push((block[block.length - 1] ?? "").replace(/^ {3}/, "").replace(NOTICE, ""));
    });
    return out;
  };

  test("cut to 150 and 60 for room, a mixed-weight excerpt keeps its rare term, not the cheap one that opens the cluster", () => {
    const c = brain();
    // "zqmira" is in four memories (cheaper, still weighed); "zqlantern" in one (rare).
    FILLER.forEach((f, i) => c.store.put({ type: "memory", kind: "fact", body: i < 3 ? `Zqmira: ${f}` : f }));
    // The cheap term opens the cluster and the rare one closes it, past the
    // head's cut and further apart than a 150 cut's window: the cluster's
    // first hit is the cheap one (the review's repro).
    let before = "Out early.";
    while (before.length < 150) before += " and on";
    before += " Zqmira walked";
    while (before.length < 300) before += " and on";
    const long = `${before} with a zqlantern lit. ` + "Then she went home, made tea, and read until it got dark, and nothing else happened that day that she thought worth writing down at all.";
    expect(long.indexOf("zqlantern")).toBeGreaterThanOrEqual(299);
    expect(long.indexOf("zqlantern") - long.indexOf("Zqmira")).toBeGreaterThan(100);
    const id = c.store.put({ type: "memory", kind: "fact", title: "Zqmira's walk", body: long });
    const r = ask(c, "zqmira zqlantern");
    const item = r.memories.find((m) => m.id === id);
    // Whole at 700 (LC1); the 300 excerpt kept beside it for room is the focused one.
    expect(item?.body).toBe(long);
    expect(item?.short?.body).toContain("zqlantern");
    expect(item?.short?.focus).toBeDefined();
    // The cheap term is in the 300 too: both weighed, the window holds both.
    expect(item?.short?.body).toContain("Zqmira");
    // Room forces the smaller cuts: the same result many times over, as many
    // as it takes to reach each step.
    const reached = new Set<number>();
    for (let copies = 10; copies <= 120 && reached.size < 2; copies += 2) {
      const crowded: FactsResult = { ...r, tail: [], memories: Array.from({ length: copies }, () => item as FactsResult["memories"][number]) };
      const shown = excerpts(renderFacts(crowded), id);
      expect(shown.length).toBe(copies);
      const longest = Math.max(...shown.map((e) => e.length));
      const step = longest <= 1 ? 0 : longest <= 60 ? 60 : longest <= 150 ? 150 : 300;
      if (step !== 150 && step !== 60) continue;
      reached.add(step);
      for (const e of shown) {
        expect(e).toContain("zqlantern");
        // The head part stays in front at 150 and is gone at 60.
        if (step === 150) expect(e.startsWith("Out early. … ")).toBe(true);
        else expect(e.startsWith("…") && !e.includes("Out early.")).toBe(true);
      }
    }
    expect([...reached].sort()).toEqual([150, 60]);
  });

  test("a journal chapter's excerpt moves too, onto the part the question reaches", () => {
    const c = brain();
    for (const f of FILLER) c.store.put({ type: "memory", kind: "fact", body: f });
    c.episodeAsk("s1", { turns: 12, bytes: 9_000 });
    const written = c.appendEpisode("s1", OPENING + LATE + AFTER, { title: "The zqharbour evening" });
    const r = ask(c, "Zqcaroline sign march");
    const item = r.memories.find((m) => m.id === written.episodeId);
    expect(item?.journal).toBe(true);
    expect(item?.body).toContain("sign for the march");
    // The chapter's heading line is the head part kept in front; its long first sentence isn't kept by half.
    expect(item?.body.startsWith("chapter 1 — ")).toBe(true);
    expect(item?.body).toContain("lived day 0 … Afterwards she painted");
    expect((item?.body ?? "").length).toBeLessThanOrEqual(mostShown(RECALL_EXCERPT_CHARS));
  });

  test("no lone surrogate at either cut", () => {
    const lone = (t: string): boolean => /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(t);
    const terms = new Map([[stemTerm("march"), 1]]);
    for (const text of ["😀".repeat(200) + "march" + "😀".repeat(200), "a ".repeat(200) + "march" + "😀".repeat(100), "a ".repeat(200) + "march " + "😀".repeat(200)]) {
      const got = focusExcerpt(text, terms, 300);
      expect(got.text).toContain("march");
      expect(lone(got.text)).toBe(false);
      const f = got.focus as ExcerptFocus;
      for (const limit of [150, 60]) {
        const smaller = refocus(got.text, f, limit).text;
        expect(smaller).toContain("march");
        expect(lone(smaller)).toBe(false);
      }
    }
  });
});

describe("variant B: the head kept, a margin to move", () => {
  function brain(): Counterpart {
    const c = Counterpart.open({ dir: join(dir, "store"), now: () => NOW, timeZone: ZONE });
    findable(c.store);
    open.push(c);
    return c;
  }
  const ask = (c: Counterpart, q: string): FactsResult =>
    factsRecall({ counterpart: c, sessionId: SESSION, vector: null, semantic: "embedder-off" }, q, {});

  test("a when question: the date in the head and the match past 300 both show", () => {
    const c = brain();
    for (const f of FILLER) c.store.put({ type: "memory", kind: "fact", body: f });
    const text =
      "On 25 August 2023, Zqmel moved into the flat above the bakery on the corner. " +
      "The first weeks went on boxes and paint, on the long argument with the landlord about the broken window, and on finding where everything in a new town was kept; " +
      "the library, the market, the good bus stop and the bad one. " +
      "Late that month she adopted a zqpuppy from the shelter by the river, a small brown one with a white ear, and named it after her grandfather.";
    expect(text.indexOf("zqpuppy")).toBeGreaterThan(300);
    const id = c.store.put({ type: "memory", kind: "fact", title: "Zqmel's move", body: text });
    const r = ask(c, "When did Zqmel adopt the zqpuppy?");
    const item = r.memories.find((m) => m.id === id);
    // Whole at 700 (LC1); the 300 excerpt an answer short of room steps back to is QX1's.
    expect(item?.body).toBe(text);
    const short = item?.short?.body ?? "";
    expect(short).toContain("On 25 August 2023");
    expect(short).toContain("zqpuppy");
    expect(short.startsWith("On 25 August 2023, Zqmel moved into the flat above the bakery on the corner. … ")).toBe(true);
    expect(short.length).toBeLessThanOrEqual(mostShown(RECALL_EXCERPT_CHARS));
  });

  test("a later window that adds only a common word does not move: the head", () => {
    const c = brain();
    // "walk" is in most memories: weighed little. "zqmel" in one: weighed most.
    FILLER.forEach((f, i) => c.store.put({ type: "memory", kind: "fact", body: i < 6 ? `${f} A walk after.` : f }));
    const text =
      "Zqmel moved into the flat above the bakery on the corner at the end of the summer, and the first weeks went on boxes and paint, " +
      "on the long argument with the landlord about the broken window, and on finding where everything in a new town was kept: the library, the market, the stops. " +
      "Later Zqmel took a walk along the river every evening, whatever the weather was doing.";
    const id = c.store.put({ type: "memory", kind: "fact", title: "Zqmel's move", body: text });
    const r = ask(c, "zqmel walk");
    const item = r.memories.find((m) => m.id === id);
    // Strictly more than the head (zqmel + walk against zqmel), but the gain is a common word.
    // Whole at 700 (LC1); the 300 excerpt for room is the head, its last sentence finished.
    expect(item?.body).toBe(text);
    expect(item?.short?.focus).toBeUndefined();
    expect(item?.short?.body).toBe(
      "Zqmel moved into the flat above the bakery on the corner at the end of the summer, and the first weeks went on boxes and paint, on the long argument with the landlord about the broken window, and on finding where everything in a new town was kept: the library, the market, the stops. Later Zqmel took a walk along the river every evening, whatever the weather was doing.",
    );
  });

  test("a first sentence that only repeats the title is not kept: the window has the room, marked in front", () => {
    const text = "Zqcaroline's week. " + OPENING.slice("Zqcaroline ".length) + LATE + AFTER;
    const got = focusExcerpt(text, new Map([[stemTerm("sign"), 2], [stemTerm("march"), 2]]), 300, "Zqcaroline's week");
    expect(got.text.startsWith("…")).toBe(true);
    expect(got.text).toContain("sign for the march");
    expect(got.focus?.lead).toBeUndefined();
    expect(got.text.length).toBeLessThanOrEqual(mostShown(300));
  });
});

describe("variant B: the margin's edges and a 150 cut's focus (review)", () => {
  // A body whose head holds "zqhead" and whose later part holds it again beside the term under test, so a later
  // window always outscores the head when both are weighed: what is left to decide a move is the margin.
  const body =
    "Zqhead opened the day early. " +
    "The rest of the morning went on small errands about the town, the post office and the bank, the long queue at the chemist and the walk back. ".repeat(3) +
    "At dusk Zqhead saw the zqlater arrive by the river, and everyone came out to watch it go by.";
  const later = body.indexOf("zqlater");

  test("a term weighing exactly half the heaviest is enough to move", () => {
    expect(later).toBeGreaterThan(300);
    const got = focusExcerpt(body, new Map([[stemTerm("zqhead"), 2], [stemTerm("zqlater"), 1]]), 300);
    expect(got.focus).toBeDefined();
    expect(got.text).toContain("zqlater");
  });

  test("a term weighing just under half the heaviest is not", () => {
    const got = focusExcerpt(body, new Map([[stemTerm("zqhead"), 2], [stemTerm("zqlater"), 0.999]]), 300);
    expect(got.text).toBe(focusExcerpt(body, new Map(), 300).text);
    expect(got.focus).toBeUndefined();
  });

  test("\"heaviest\" is over all the question's terms, the ones the body lacks too", () => {
    const got = focusExcerpt(body, new Map([[stemTerm("zqlater"), 1], [stemTerm("zqabsent"), 3]]), 300);
    expect(got).toEqual(focusExcerpt(body, new Map(), 300));
  });

  test("a one-term question moves when the head lacks its term", () => {
    const got = focusExcerpt(body, new Map([[stemTerm("zqlater"), 1]]), 300);
    expect(got.text.startsWith("Zqhead opened the day early. … ")).toBe(true);
    expect(got.text).toContain("zqlater");
    expect(got.text.length).toBeLessThanOrEqual(mostShown(300));
  });

  test("a 150 cut keeps lead and from pointing at its parts, the match inside the window", () => {
    const got = focusExcerpt(body, new Map([[stemTerm("zqlater"), 1]]), 300);
    const f = got.focus as ExcerptFocus;
    expect(got.text.slice(0, f.lead)).toBe("Zqhead opened the day early.");
    expect(got.text.slice(f.lead, f.from)).toBe(" … ");
    expect(got.text.slice(f.start, f.end)).toBe("zqlater");
    const at150 = refocus(got.text, f, 150).text;
    expect(at150.length).toBeLessThanOrEqual(mostShown(150));
    // The head part (under 50, kept whole), the joint, then a window holding the match.
    expect(at150.startsWith("Zqhead opened the day early. … ")).toBe(true);
    expect(at150.indexOf("zqlater")).toBeGreaterThan("Zqhead opened the day early. … ".length - 1);
    const at60 = refocus(got.text, f, 60).text;
    expect(at60).toContain("zqlater");
    expect(at60).not.toContain("Zqhead opened");
  });
});

