/**
 * QX1 — THE QUERY-FOCUSED EXCERPT (2026-12-01). A facts-mode list excerpt
 * opens on the part of a long memory the question's words reach, when that
 * part is past the 300-character head; otherwise it is the head, byte for
 * byte as before (`deliberate.ts#focusExcerpt`).
 *
 * Hermetic: every test makes its own temp store and removes it.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { McpServer } from "../src/adapters/mcp/index.js";
import type { ToolResult } from "../src/adapters/mcp/index.js";
import { RECALL_EXCERPT_CHARS, cutExcerpt, excerptAround, focusExcerpt } from "../src/adapters/mcp/deliberate.js";
import { Counterpart } from "../src/core/counterpart.js";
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
/** Past the window: enough that a window around LATE cannot reach the end. */
const AFTER =
  " Then she went home and slept, and the next morning she phoned her sister to tell her about it all over again, the soup and the chairs" +
  " and the canal, and her sister said she should write it down somewhere before the details went, so she did, in the green notebook by the bed.";
const LATE = " Afterwards she painted a big sign for the march. It read Trans Lives Matter in rainbow letters, and she carried it the whole way.";

/** The excerpt line under a result: the line after its labeled lines, the one indented that is not a labeled line. */
function excerptOf(answer: string, id: string): string {
  const lines = answer.split("\n");
  const at = lines.findIndex((l) => /^\d+\. /.test(l) && l.includes(id));
  expect(at).toBeGreaterThanOrEqual(0);
  const end = lines.findIndex((l, i) => i > at && (l === "" || /^\d+\. /.test(l)));
  const block = lines.slice(at + 1, end < 0 ? undefined : end);
  return (block[block.length - 1] ?? "").replace(/^ {3}/, "");
}

async function seeded(s: McpServer, text: string): Promise<string> {
  for (const f of FILLER) await s.call("remember", { text: f });
  return String(body(await s.call("remember", { title: "Zqcaroline's week", text }))["id"]);
}

describe("QX1: the facts excerpt opens on the part the question reaches", () => {
  test("through MCP recall: a phrase past character 300 is in the excerpt, the cut marked on each side, within 300", async () => {
    const s = server();
    const text = OPENING + LATE + AFTER;
    expect(text.indexOf("Trans Lives Matter")).toBeGreaterThan(300);
    const id = await seeded(s, text);
    const answer = String(body(await s.call("recall", { question: "What did Zqcaroline's sign at the march say?", mode: "facts" }))["answer"]);
    const excerpt = excerptOf(answer, id);
    expect(excerpt).toContain("Trans Lives Matter");
    expect(excerpt.startsWith("…")).toBe(true);
    expect(excerpt.endsWith("…")).toBe(true);
    expect(excerpt.length).toBeLessThanOrEqual(RECALL_EXCERPT_CHARS);
    // Opens on a sentence when one starts within reach.
    expect(excerpt).toMatch(/^…[A-Z]/);
  });

  test("a stemmed match counts: \"painting\" asked reaches \"painted\" written", async () => {
    const s = server();
    const id = await seeded(s, OPENING + LATE + " Then she went home and slept, and the next morning she phoned her sister to tell her about it all over again.");
    const answer = String(body(await s.call("recall", { question: "Zqcaroline painting march", mode: "facts" }))["answer"]);
    expect(excerptOf(answer, id)).toContain("painted a big sign for the march");
  });

  test("a window that reaches the body's end has no closing mark", async () => {
    const s = server();
    const id = await seeded(s, OPENING + LATE);
    const answer = String(body(await s.call("recall", { question: "What did Zqcaroline's sign at the march say?", mode: "facts" }))["answer"]);
    const excerpt = excerptOf(answer, id);
    expect(excerpt).toContain("Trans Lives Matter");
    expect(excerpt.startsWith("…")).toBe(true);
    expect(excerpt.endsWith("the whole way.")).toBe(true);
    expect(excerpt.length).toBeLessThanOrEqual(RECALL_EXCERPT_CHARS);
  });

  test("unchanged: the question's words match inside the head — the head, byte for byte", async () => {
    const s = server();
    const id = await seeded(s, OPENING + LATE);
    const answer = String(body(await s.call("recall", { question: "Zqcaroline support group soup", mode: "facts" }))["answer"]);
    expect(excerptOf(answer, id)).toBe(
      "Zqcaroline went to the support group on Tuesday evening and talked for a long while with the others about her week, her plans for the autumn term, the counselling course she keeps meaning to start, and the friend who moved away in spring. The room was warm and somebody had brought soup, so she…",
    );
  });

  test("unchanged: a later match that is no better than the head's (a tie) keeps the head", async () => {
    const s = server();
    // The one term asked opens the body and comes again past the head: the later window holds no more, so the head stands.
    const id = await seeded(s, OPENING + " Zqcaroline liked the walk.");
    const answer = String(body(await s.call("recall", { question: "Zqcaroline", mode: "facts" }))["answer"]);
    expect(excerptOf(answer, id)).toBe(
      "Zqcaroline went to the support group on Tuesday evening and talked for a long while with the others about her week, her plans for the autumn term, the counselling course she keeps meaning to start, and the friend who moved away in spring. The room was warm and somebody had brought soup, so she…",
    );
  });

  test("unchanged: no word of the question in the body (found by its title) — the head, byte for byte", async () => {
    const s = server();
    const id = await seeded(s, OPENING.replace("Zqcaroline", "She") + LATE);
    const answer = String(body(await s.call("recall", { question: "Zqcaroline", mode: "facts" }))["answer"]);
    expect(excerptOf(answer, id)).toBe(
      "She went to the support group on Tuesday evening and talked for a long while with the others about her week, her plans for the autumn term, the counselling course she keeps meaning to start, and the friend who moved away in spring. The room was warm and somebody had brought soup, so she stayed…",
    );
  });
});

describe("focusExcerpt / excerptAround (the pure parts)", () => {
  const text = OPENING + LATE + " Then she went home and slept.";
  /** The question's terms as recall weighs them: stemmed, as the index is. */
  const terms = (pairs: [string, number][]): Map<string, number> => new Map(pairs.map(([t, w]) => [stemTerm(t), w]));

  test("no terms, or a body that fits: cutExcerpt exactly", () => {
    expect(focusExcerpt(text, new Map(), 300)).toEqual({ text: cutExcerpt(text, 300) });
    expect(focusExcerpt("A short body about the march.", terms([["march", 1]]), 300)).toEqual({ text: "A short body about the march." });
  });

  test("the rarer term wins over a commoner one in the head", () => {
    const got = focusExcerpt(text, terms([["zqcaroline", 0.5], ["sign", 2]]), 300);
    expect(got.text).toContain("sign for the march");
    expect(got.focus).toBeDefined();
    // The commoner one heavier: the head stands.
    expect(focusExcerpt(text, terms([["zqcaroline", 3], ["sign", 2]]), 300)).toEqual({ text: cutExcerpt(text, 300) });
  });

  test("cut shorter for room, a focused excerpt keeps its span", () => {
    const got = focusExcerpt(text, terms([["trans", 2], ["lives", 2], ["matter", 2]]), 300);
    expect(got.text).toContain("Trans Lives Matter");
    const f = got.focus as { start: number; end: number };
    expect(got.text.slice(f.start, f.end)).toBe("Trans Lives Matter");
    for (const limit of [150, 60]) {
      const smaller = excerptAround(got.text, f.start, f.end, limit);
      expect(smaller.text).toContain("Trans Lives Matter");
      expect(smaller.text.length).toBeLessThanOrEqual(limit);
    }
  });
});
