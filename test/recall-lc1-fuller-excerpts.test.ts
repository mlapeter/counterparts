/**
 * LC1 (2026-12-10, the LoCoMo round): a facts answer shows a result whole up
 * to `FACTS_WHOLE_CHARS` (700), a longer one as a 700 excerpt; a journal
 * chapter keeps 300. Past `RECALL_RESULT_CHARS` every excerpt steps back to 500
 * (`FACTS_MIDDLE_CHARS`, 2026-12-22), then to the 300 excerpt, BEFORE any block (also due, before the window, the title
 * tail) is dropped. Title-only lines run to 80 (`FACTS_TAIL_TITLE_CHARS`).
 * All through the real door: MCP `recall`, mode facts.
 *
 * Hermetic: every test makes its own temp store and removes it.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { RECALL_EXCERPT_CHARS, RECALL_RESULT_CHARS } from "../src/adapters/mcp/deliberate.js";
import { FACTS_MIDDLE_CHARS, FACTS_TAIL_TITLE_CHARS, FACTS_WHOLE_CHARS } from "../src/adapters/mcp/facts.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { Counterpart } from "../src/core/counterpart.js";
import { mostShown } from "../src/core/excerpt.js";
import { findable } from "./store-fixture.js";

const ZONE = "America/Los_Angeles";
const NOW = Date.parse("2026-10-03T22:00:00Z");
const SESSION = "aaaaaaaa-1111-2222-3333-444444444444";

let dir: string;
const open: Counterpart[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-lc1-"));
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

const FILLER = [
  "Ran the morning loop around the reservoir before breakfast.",
  "The tax filing deadline moved to October this year.",
  "The garage door opener needs a new battery soon.",
  "The neighbour's cat sits on the fence every evening.",
  "The library closes early on Sundays now.",
];

function brain(): Counterpart {
  const c = Counterpart.open({ dir: join(dir, "store"), now: () => NOW, timeZone: ZONE });
  findable(c.store);
  open.push(c);
  for (const body of FILLER) c.store.put({ type: "memory", kind: "fact", body });
  return c;
}

function server(c: Counterpart): McpServer {
  return new McpServer({ counterpart: c, session: SESSION, scope: "/scope/one", registryDir: join(dir, "store"), now: () => NOW });
}

async function facts(s: McpServer, question: string): Promise<{ answer: string; ids: string[] }> {
  const b = (await s.call("recall", { question, mode: "facts" })).structuredContent;
  return { answer: String(b["answer"]), ids: (b["ids"] as string[] | undefined) ?? [] };
}

/** Words of its own (so no two read as near-duplicates), to `n` characters: `lead`, then sentences of unique tokens. */
function prose(lead: string, tag: string, n: number): string {
  let out = lead;
  for (let k = 0; out.length < n; k++) out += ` The ${tag}w${String(k)} part went on as planned.`;
  return out.slice(0, n).trimEnd();
}

/** The excerpt line under a result led by `id`: the last indented line of its block. */
function excerptOf(answer: string, id: string): string {
  const lines = answer.split("\n");
  const at = lines.findIndex((l) => /^(\d+\.|-) /.test(l) && l.includes(id));
  expect(at).toBeGreaterThanOrEqual(0);
  const end = lines.findIndex((l, i) => i > at && (l === "" || /^(\d+\.|-) /.test(l)));
  const block = lines.slice(at + 1, end < 0 ? undefined : end);
  return (block[block.length - 1] ?? "").replace(/^ {3}/, "").replace(/ \[\d+ more characters: open it\]$/, "");
}

describe("LC1: a result whole up to 700, through MCP recall", () => {
  test("a 650-character memory is shown whole, and no read-whole hint is owed for it", async () => {
    const c = brain();
    const text = prose("Zqorchid notes: the greenhouse was rebuilt in spring.", "orchid", 650);
    expect(text.length).toBe(650);
    const id = c.store.put({ type: "memory", kind: "fact", title: "Zqorchid greenhouse", body: text });
    const { answer, ids } = await facts(server(c), "zqorchid greenhouse");
    expect(ids).toEqual([id]);
    // Before LC1 this was cut at 300.
    expect(excerptOf(answer, id)).toBe(text);
    expect(answer).not.toContain("read any whole with ids");
  });

  test("a 1,200-character memory is cut near 700, on a sentence, and says so", async () => {
    const c = brain();
    const text = prose("Zqfern notes: the shade house leaked again.", "fern", 1_200);
    const id = c.store.put({ type: "memory", kind: "fact", title: "Zqfern shade house", body: text });
    const { answer } = await facts(server(c), "zqfern shade house");
    const excerpt = excerptOf(answer, id);
    expect(text.startsWith(excerpt)).toBe(true);
    expect(excerpt.length).toBeLessThanOrEqual(mostShown(FACTS_WHOLE_CHARS));
    expect(excerpt.length).toBeGreaterThan(FACTS_WHOLE_CHARS * 0.9);
    expect(excerpt.endsWith("as planned.")).toBe(true);
    expect(answer).toContain(` [${String(text.length - excerpt.length)} more characters: open it]`);
    expect(answer).toContain("read any whole with ids");
  });

  test("a journal chapter keeps its 300", async () => {
    const c = brain();
    c.episodeAsk("s1", { turns: 12, bytes: 9_000 });
    const written = c.appendEpisode("s1", prose("Zqharbour evening: we walked down to the boats.", "harbour", 900), { title: "The zqharbour evening" });
    const { answer } = await facts(server(c), "zqharbour evening boats");
    const excerpt = excerptOf(answer, written.episodeId as string);
    expect(excerpt.length).toBeLessThanOrEqual(mostShown(RECALL_EXCERPT_CHARS));
    expect(excerpt.length).toBeGreaterThan(200);
    expect(excerpt.endsWith("as planned.")).toBe(true);
  });
});

describe("LC1: past the ceiling, excerpts step back before any block goes", () => {
  const LABEL = "outside the window, from before it";

  /** Thirty long matches inside 2035 and three stronger long ones before it. */
  function crowded(c: Counterpart, inside: number): { inWindow: string[]; before: string[] } {
    const inWindow: string[] = [];
    for (let i = 0; i < inside; i++) {
      const tag = `zqin${String(i)}`;
      inWindow.push(c.store.put({ type: "memory", kind: "fact", title: `Zqdonald zqpet note ${String(i)}`, body: prose(`Zqdonald zqpet note ${String(i)}: a visit.`, tag, 900), occurredOn: `2035-03-${String(1 + (i % 28)).padStart(2, "0")}` }));
    }
    const before: string[] = [];
    for (let i = 0; i < 3; i++) {
      const tag = `zqbe${String(i)}`;
      before.push(c.store.put({ type: "memory", kind: "fact", title: `Zqdonald wants a zqpet, a zqfluffy one ${String(i)}`, body: prose(`Zqdonald wants a zqpet, a calm zqfluffy one (${String(i)}).`, tag, 900), occurredOn: `2034-01-0${String(i + 1)}` }));
    }
    return { inWindow, before };
  }
  const Q = "What zqpet zqfluffy might zqdonald want after May 06, 2034?";

  test("ten results at 900, three before the window and a full tail: every block stays, the best results whole, the rest near 500", async () => {
    const c = brain();
    const { before } = crowded(c, 30);
    const { answer, ids } = await facts(server(c), Q);
    expect(answer.length).toBeLessThanOrEqual(RECALL_RESULT_CHARS);
    // Every block kept: the window's best before it (shown, so in ids) and the title tail.
    expect(answer).toContain(`${LABEL} (the best 3 of`);
    expect(answer).toContain("next 20, titles only (open any by id):");
    for (const id of before) expect(ids).toContain(id);
    expect(ids.length).toBe(13);
    // Every excerpt stepped back to 600 or 500; the room left shows the best results whole, and nothing after a cut one.
    const cut = ids.map((id) => excerptOf(answer, id).length <= (FACTS_MIDDLE_CHARS[0] ?? 0) + 100);
    expect(cut.indexOf(true)).toBeGreaterThan(0);
    expect(cut.slice(cut.indexOf(true))).not.toContain(false);
    for (const id of ids) expect(excerptOf(answer, id).length).toBeGreaterThan(RECALL_EXCERPT_CHARS);
    expect(answer.split("more characters: open it]").length - 1).toBe(cut.filter(Boolean).length);
    expect(answer).toContain("read any whole with ids");
  });

  test("the same shape with room to spare renders at 700", async () => {
    const c = brain();
    crowded(c, 3);
    const { answer, ids } = await facts(server(c), Q);
    expect(answer.length).toBeLessThanOrEqual(RECALL_RESULT_CHARS);
    expect(answer).toContain(LABEL);
    expect(ids.length).toBe(6);
    for (const id of ids) expect(excerptOf(answer, id).length).toBeGreaterThan(RECALL_EXCERPT_CHARS);
  });

  test("a window still to come with reminders due in it: also due and the tail both stay, excerpts near 500 past the best results", async () => {
    // Reminders written weeks earlier (none is in the window by when it was learned), then long undated notes today.
    const early = Counterpart.open({ dir: join(dir, "store"), now: () => Date.parse("2026-09-10T18:00:00Z"), timeZone: ZONE });
    for (let d = 5; d <= 11; d++) early.store.put({ type: "memory", kind: "fact", title: `Reminder ${String(d)}`, body: `Reminder ${String(d)}.`, eventDate: `2026-10-${String(d).padStart(2, "0")}` });
    early.close();
    const c = brain();
    for (let i = 0; i < 40; i++) {
      const tag = `zqlong${String(i)}`;
      const title = `Zqlong note ${String(i)}, ${Array.from({ length: 10 }, (_, k) => `${tag}t${String(k)}`).join(" ")}`;
      c.store.put({ type: "memory", kind: "fact", title, body: prose(`Zqlong note ${String(i)}: a long one.`, tag, 900) });
    }
    const { answer, ids } = await facts(server(c), "zqlong the coming week");
    expect(answer.length).toBeLessThanOrEqual(RECALL_RESULT_CHARS);
    // The first block to go before LC1's step back: still here.
    expect(answer).toContain("also due in this window");
    expect(answer).toContain("titles only (open any by id):");
    expect(ids.length).toBe(10);
    expect(ids.filter((id) => excerptOf(answer, id).length > (FACTS_MIDDLE_CHARS[0] ?? 0) + 100).length).toBeLessThan(5);
    expect(excerptOf(answer, ids.at(-1) ?? "").length).toBeLessThanOrEqual((FACTS_MIDDLE_CHARS[0] ?? 0) + 100);
  });
});

describe("LC1: titles in the title-only list run to 80", () => {
  test("a 120-character title is listed cut near 80, past the old 48", async () => {
    const c = brain();
    const ids: string[] = [];
    for (let i = 0; i < 14; i++) {
      const title = `The zqcrate order ${String(i)} for the north depot, ${Array.from({ length: 12 }, (_, k) => `zqc${String(i)}w${String(k)}`).join(" ")}`;
      expect(title.length).toBeGreaterThan(110);
      ids.push(c.store.put({ type: "memory", kind: "fact", title, body: `A zqcrate order ${String(i)} went out.` }));
    }
    const { answer } = await facts(server(c), "the zqcrate orders");
    const lines = answer.split("\n");
    const at = lines.findIndex((l) => l.includes("titles only"));
    expect(at).toBeGreaterThan(0);
    const tail = lines.slice(at + 1).filter((l) => /^\d+\. /.test(l));
    expect(tail.length).toBe(4);
    for (const l of tail) {
      const title = (/^\d+\. (.*) · mem_[0-9a-f]+/.exec(l)?.[1] ?? "").trim();
      expect(title.length).toBeLessThanOrEqual(FACTS_TAIL_TITLE_CHARS);
      expect(title.length).toBeGreaterThan(70);
      expect(title.endsWith("…")).toBe(true);
      expect(title.startsWith("The zqcrate order ")).toBe(true);
    }
  });
});
