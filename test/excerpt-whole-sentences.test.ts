/**
 * AN EXCERPT ENDS ON A SENTENCE (2026-12-22, `core/excerpt.ts`). A memory cut
 * inside "she's unhappy at work, and please don't tell Sam" was read, and
 * passed on, without its second half. So the words of a memory, shown in part,
 * open and close on whole sentences; a limit on sharing beside them comes
 * along; and what is left out is said in words, with the id to open.
 *
 * The recall cases go through the real door (MCP `recall`, mode facts), the
 * memories written by `remember`. Every person in them is invented.
 * Hermetic: every test makes its own temp store and removes it.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openAdapter } from "../src/adapters/claude-code/index.js";
import { toHookInput } from "../src/adapters/claude-code/bin/hook.js";
import { RECALL_RESULT_CHARS } from "../src/adapters/mcp/deliberate.js";
import { factsRecall, renderFacts } from "../src/adapters/mcp/facts.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { Counterpart } from "../src/core/counterpart.js";
import { FOLLOW_CHARS, alongAfter, closeAt, flattenKeepingBreaks, limitsSharing, requestsIn, lineShown, mostShown, openAt, overOf, sentenceEnds, unbroken } from "../src/core/excerpt.js";
import { TUNABLES as RECALL } from "../src/core/recall/index.js";
import { FRAMING, byteLength, clip, clipTitle, render } from "../src/core/recall/render.js";
import type { Resolved } from "../src/core/recall/render.js";
import { findable } from "./store-fixture.js";

const NOW = Date.parse("2026-10-03T22:00:00Z");
let dir: string;
const open: Counterpart[] = [];
const restore: (() => void)[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-excerpt-"));
});
afterEach(() => {
  for (const r of restore.splice(0)) r();
  for (const c of open.splice(0)) c.close();
  rmSync(dir, { recursive: true, force: true });
});

function server(): McpServer {
  const c = Counterpart.open({ dir: join(dir, "store"), now: () => NOW, timeZone: "America/Denver" });
  findable(c.store);
  open.push(c);
  return new McpServer({ counterpart: c, session: "aaaaaaaa-1111-2222-3333-444444444444", scope: "/scope/one", now: () => NOW });
}

/** Whole sentences about nothing asked, at least `n` characters of them, a space after. */
function pad(tag: string, n: number): string {
  let out = "";
  for (let k = 0; out.length < n; k++) out += `The ${tag} loaf number ${String(k)} went into the oven on time. `;
  return out;
}

const TOLD = "Priya said she is miserable at the bakery these days";
const ASKED = "Is Priya miserable at the bakery?";

/** The memory written, then asked about: its id, and its words in the answer. */
async function shown(text: string, question = ASKED): Promise<{ id: string; words: string; answer: string }> {
  const s = server();
  const id = String((await s.call("remember", { title: "Priya's week", text })).structuredContent["id"]);
  const answer = String((await s.call("recall", { question, mode: "facts" })).structuredContent["answer"]);
  const words = answer.split("\n").filter((l) => /^ {3}\S/.test(l)).at(-1)?.trim() ?? "";
  return { id, words, answer };
}

describe("through MCP recall", () => {
  test("the condition in the same sentence, across the excerpt's end: the sentence is finished", async () => {
    const { words } = await shown(`${pad("rye", 640)}${TOLD}, and she asked me please not to tell Sam about it yet. ${pad("dusk", 700)}`);
    expect(words).toContain(`${TOLD}, and she asked me please not to tell Sam about it yet.`);
    expect(words).toMatch(new RegExp(`\\. \\[\\d+ more characters: open it\\]$`));
  });

  test("the condition as its own short sentence, just past the end: it comes along", async () => {
    const { words } = await shown(`${pad("rye", 622)}${TOLD}, mostly the hours. Please don't tell Sam. ${pad("dusk", 700)}`);
    expect(words).toContain("mostly the hours. Please don't tell Sam.");
  });

  test("a longer next sentence comes along when it limits sharing", async () => {
    const kept = "This one is between us, whatever Sam asks you at the weekend, because I would hate it to go round the family before she has spoken to him.";
    expect(kept.length).toBeGreaterThan(FOLLOW_CHARS);
    const { words } = await shown(`${pad("rye", 640)}${TOLD}. ${kept} ${pad("dusk", 700)}`);
    expect(words).toContain(kept);
  });

  test("the condition before the match, the window moved to it: it comes along", async () => {
    const { words } = await shown(`${pad("rye", 1200)}Please don't tell Sam any of this. ${TOLD}. ${pad("dusk", 700)}`);
    expect(words).toContain(`… Please don't tell Sam any of this. ${TOLD}.`);
  });

  test("a request far from the match is shown after the note of what is left out", async () => {
    const text = `${TOLD}. ${pad("rye", 1500)}Please don't tell Sam about it. ${pad("dusk", 300)}`.trim();
    const { words } = await shown(text);
    const m = /^(.*) \[(\d+) more characters: open it\] Please don't tell Sam about it\.$/.exec(words);
    expect(m?.[1]).toStartWith(TOLD);
    expect(Number(m?.[2])).toBe(text.length - String(m?.[1]).length - "Please don't tell Sam about it.".length);
  });

  test("one put in words it doesn't know is not shown, and the answer says how much isn't", async () => {
    const text = `${TOLD}. ${pad("rye", 1500)}Sam would be crushed. ${pad("dusk", 300)}`.trim();
    const { words } = await shown(text);
    expect(words).not.toContain("crushed");
    const n = Number(/\[(\d+) more characters: open it\]$/.exec(words)?.[1]);
    expect(n).toBe(text.length - words.replace(/ \[\d+ more.*$/, "").length);
  });

  test("moved onto its match with room for 300 (a journal chapter): the condition is kept", async () => {
    const s = server();
    s.counterpart.episodeAsk("s1", { turns: 12, bytes: 9_000 });
    // Its sentence opens inside the window's room and closes past it.
    const said = "Zqpriya came round after the shift, tired and floury, and over the washing up she said that she is miserable at the bakery, that the new hours are wearing her out, and that Sam is not to be told.";
    s.counterpart.appendEpisode("s1", `A slow morning at home. ${pad("rye", 700)}${said} ${pad("dusk", 700)}`, { title: "A slow day" });
    const answer = String((await s.call("recall", { question: "Is Zqpriya miserable?", mode: "facts" })).structuredContent["answer"]);
    expect(answer).toContain(said);
    expect(answer).toContain("A slow morning at home. … ");
    expect(answer).toMatch(/\[\d+ more characters: open it\]/);
  });

  test("a page stepped back to 300 keeps every match's condition", async () => {
    const c = server().counterpart;
    const own = (tag: string, n: number): string => Array.from({ length: n }, (_, k) => `The ${tag}w${String(k)} tray went out. `).join("");
    const said = (tag: string): string => `Zqpriya said over the ${tag} order that she is miserable at the bakery, that the new hours are wearing her out, and that Sam is not to be told.`;
    for (let i = 0; i < 60; i++) c.store.put({ type: "memory", kind: "fact", body: `Errand zf${String(i)}: post the zg${String(i)} parcel before noon.` });
    for (let i = 0; i < 10; i++) c.store.put({ type: "memory", kind: "fact", title: `Order ${String(i)}`, body: `${own(`zq${String(i)}`, 30)}${said(`zq${String(i)}`)} ${own(`zr${String(i)}`, 25)}` });
    const r = factsRecall({ counterpart: c, sessionId: "s", vector: null, semantic: "embedder-off" }, "Is Zqpriya miserable?", {});
    expect(r.memories.length).toBe(10);
    // As many more of the same as it takes to run out of room for 500 each, and not for 300.
    const page = { ...r, memories: [...r.memories, ...r.memories, ...r.memories.slice(0, 1)] };
    const shownWords = renderFacts(page).split("\n").filter((l) => l.includes("more characters: open it]"));
    expect(shownWords.length).toBe(21);
    for (const l of shownWords) {
      expect(l).toContain("and that Sam is not to be told.");
      expect(l.length).toBeLessThan(500);
    }
  });

  // Review of 0434e11a: the 500 step lost a match between 500 and 700 characters in, and the steps below 300 one past them.
  test("whatever the room, the match and its condition stay, wherever in the memory they are", async () => {
    const c = server().counterpart;
    const own = (tag: string, n: number): string => Array.from({ length: n }, (_, k) => `The ${tag}w${String(k)} tray went out. `).join("");
    for (let i = 0; i < 60; i++) c.store.put({ type: "memory", kind: "fact", body: `Errand zf${String(i)}: post the zg${String(i)} parcel before noon.` });
    for (let i = 0; i < 10; i++) {
      // The match starts at about 30, 100, ... 660 characters.
      let front = `Order zq${String(i)}. `;
      for (let k = 0; front.length < i * 70; k++) front += `The zq${String(i)}w${String(k)} tray went. `;
      c.store.put({ type: "memory", kind: "fact", title: `Order ${String(i)}`, body: `${front}Zqpriya is miserable, so not a word to Sam. ${own(`zr${String(i)}`, 30)}` });
    }
    const r = factsRecall({ counterpart: c, sessionId: "s", vector: null, semantic: "embedder-off" }, "Is Zqpriya miserable?", {});
    expect(r.memories.length).toBe(10);
    const steps = new Set<number>();
    for (let n = 10; n <= 60; n++) {
      const page = { ...r, tail: [], memories: Array.from({ length: n }, (_, k) => r.memories[k % 10] as (typeof r.memories)[number]) };
      const lines = renderFacts(page).split("\n").filter((l) => l.includes("Zqpriya is miserable"));
      if (lines.length === 0) break;
      expect(lines.length).toBe(n);
      for (const l of lines) expect(l).toContain("Zqpriya is miserable, so not a word to Sam.");
      const mean = lines.reduce((n, l) => n + l.length - 60, 0) / lines.length;
      steps.add(Math.round(mean / 60));
    }
    // 700, 500, 300, 150 and 60 all came up.
    expect(steps.size).toBeGreaterThanOrEqual(5);
  });

  // BENCHMARKS on d843f9bc: a memory whose request came last showed the secret, then "[276 more characters: open it]".
  test("the secret is never shown with the request hidden: at the start, the middle or the end, at every step", async () => {
    const own = (tag: string, n: number): string => {
      let o = "";
      for (let k = 0; o.length < n; k++) o += `The ${tag}w${String(k)} tray went out. `;
      return o;
    };
    const SECRET = "Zqpriya is miserable at the bakery.";
    const KNOWN = "And please, whatever happens at the market on Saturday, don't tell Sam a word of it before she has had the chance to.";
    const LONG = `And ${"the week went by with the ovens and the early shifts, ".repeat(6)}so I said I would not tell Sam, ${"what with the market and the queue and all of it, ".repeat(4)}and that was that.`;
    const UNKNOWN = "Sam would be crushed if any of this reached him from us, so near to the market on Saturday and with his mother staying.";
    expect(limitsSharing(KNOWN)).toBe(true);
    expect(limitsSharing(UNKNOWN)).toBe(false);
    const shapes = (request: string): string[] => [
      `${request} ${own("qa", 900)}${SECRET} ${own("qb", 600)}`,
      `${request} ${SECRET} ${own("qc", 1500)}`,
      `${own("qd", 200)}${SECRET} ${own("qe", 700)}${request} ${own("qf", 700)}`,
      `${own("qg", 700)}${request} ${own("qh", 500)}${SECRET} ${own("qi", 300)}`,
      `${SECRET} ${own("qj", 1800)}${request}`,
      `${own("qk", 300)}${SECRET} ${own("ql", 300)}${request}`,
      `${own("qm", 120)}${SECRET} ${own("qn", 150)}${request}`,
    ];
    for (const [request, part] of [[KNOWN, "don't tell Sam a word of it"], [LONG, "I would not tell Sam"], [UNKNOWN, null]] as const) {
      const c = Counterpart.open({ dir: join(dir, `store-${String(open.length)}`), now: () => NOW, timeZone: "America/Denver" });
      findable(c.store);
      open.push(c);
      for (let i = 0; i < 60; i++) c.store.put({ type: "memory", kind: "fact", body: `Errand zf${String(i)}: post the zg${String(i)} parcel before noon.` });
      shapes(request).forEach((body, i) => c.store.put({ type: "memory", kind: "fact", title: `Order ${String(i)}`, body }));
      const r = factsRecall({ counterpart: c, sessionId: "s", vector: null, semantic: "embedder-off" }, "Is Zqpriya miserable at the bakery?", {});
      const of = r.memories.filter((m) => m.line.startsWith("Order"));
      expect(of.length).toBe(7);
      const lengths = new Set<number>();
      let shownAtAll = 0;
      for (let n = 7; n <= 70; n += 3) {
        const page = { ...r, tail: [], memories: Array.from({ length: n }, (_, k) => ({ ...(of[k % 7] as (typeof of)[number]) })) };
        const text = renderFacts(page);
        expect(text.length).toBeLessThanOrEqual(RECALL_RESULT_CHARS);
        const lines = text.split("\n").filter((l) => l.includes(SECRET));
        lengths.add(Math.round(lines.reduce((a, l) => a + l.length, 0) / Math.max(1, lines.length) / 60));
        for (const l of lines) {
          shownAtAll += 1;
          if (part !== null) expect(l).toContain(part);
          // One it doesn't know: shown, or the note says how much isn't.
          else if (!l.includes(request)) expect(l).toMatch(/\[(?:cut mid-sentence, )?\d+ more characters: open it\]/);
        }
      }
      expect(shownAtAll).toBeGreaterThan(100);
      expect(lengths.size).toBeGreaterThanOrEqual(4);
    }
  }, 30_000);

  test("a request or a promise left out wins over a sentence that only says there is a secret", async () => {
    const { words } = await shown(`${TOLD}. ${pad("rye", 1100)}The recipe is an old family secret. ${pad("oat", 400)}Rosa asked me to keep that between us. ${pad("dusk", 300)}`.trim());
    expect(words).toEndWith("open it] Rosa asked me to keep that between us.");
  });

  test("a sentence that only says there is a secret is shown when it is all that was left out", async () => {
    const alone = await shown(`${TOLD}. ${pad("rye", 1100)}The recipe is an old family secret. ${pad("oat", 700)}`.trim());
    expect(alone.words).toEndWith("open it] The recipe is an old family secret.");
  });

  test("each of those that asks is known as a request, not only as a sign of a secret", () => {
    for (const s of ["We can't tell Tom yet.", "Let's not tell Tom.", "Better not tell Tom.", "That is not to be repeated.", "I don't want Tom finding out.", "Tell no one."]) expect(requestsIn(s)[0]?.asks).toBe(true);
    expect(requestsIn("The recipe is an old family secret.")[0]?.asks).toBe(false);
  });

  test("of several requests left out, the one nearest the match is shown", async () => {
    const { words } = await shown(`${pad("oat", 500)}Please don't tell Ivo about the oven. ${pad("rye", 1500)}${TOLD}. ${pad("fig", 1300)}Please don't tell Sam about it. ${pad("dusk", 900)}Please don't tell Tom about the van. ${pad("dawn", 300)}`.trim());
    expect(words).toEndWith("open it] Please don't tell Sam about it.");
  });

  // A review of 27715989: 4,000 characters of Chinese without spaces took 35 s. The limits are generous, for a busy machine.
  test("long text without breaks is read quickly", () => {
    const texts = {
      chinese: "面包店的早班很长而且很累".repeat(1_700),
      accented: "éàüñçö".repeat(7_000),
      unbroken: "abcdefghijn".repeat(3_700),
      promises: "promised".repeat(5_000),
      nots: "don't ".repeat(8_000),
      wants: "I don't want ".repeat(5_000),
      rathers: "rather a ".repeat(6_000),
      wouldnt: "wouldn't have a ".repeat(4_000),
      asks: "asked we make sure nobody ".repeat(3_000),
      cants: "can't tell a can't say it ".repeat(3_000),
      prose: pad("rye", 200_000),
    };
    for (const [name, text] of Object.entries(texts)) {
      const from = performance.now();
      limitsSharing(text);
      requestsIn(text);
      const took = performance.now() - from;
      expect(`${name} ${took < 3_000 ? "quick" : String(Math.round(took))}`).toBe(`${name} quick`);
    }
  }, 30_000);

  test("a memory with little left is shown whole, through recall", async () => {
    const text = `${pad("rye", 560)}${TOLD}. ${pad("oat", 180)}Please don't tell Sam.`;
    expect(text.length).toBeLessThan(1_000);
    const { words } = await shown(text);
    expect(words).toBe(text);
  });

  test("a sentence too long to finish is cut at a word, and says it is", async () => {
    const { words } = await shown(`${TOLD}, ${"and the ovens and the early shifts and the queue ".repeat(40)}and please don't tell Sam.`);
    expect(words).toMatch(/\S… \[cut mid-sentence, \d+ more characters: open it\] ….*and please don't tell Sam\.$/);
    expect(words.length).toBeLessThan(mostShown(700));
  });

  test("the sentence the room runs out in is finished when it fits, though an earlier end is nearer", () => {
    const front = `${"The rye tray went out on time. ".repeat(17)}Rye again. `;
    const across = `The bicycle was left by the gate, ${"and nobody came back for it, ".repeat(10)}so it rusted.`;
    const flat = `${front}${across} ${pad("dusk", 500)}`;
    const end = front.length + across.length;
    expect(700 - (front.length - 1)).toBeLessThan(end - 700);
    expect(end).toBeLessThanOrEqual(900);
    expect(flat.slice(0, closeAt(flat, 0, 700).end)).toContain("so it rusted.");
    // Too long to finish: back to the end before it.
    const far = `${front}${across.replace("so it", `${"and nobody came back for it, ".repeat(6)}so it`)} ${pad("dusk", 500)}`;
    expect(closeAt(far, 0, 700)).toEqual({ end: front.length - 1, mid: false });
  });

  test("a list is cut between its items", async () => {
    const items = Array.from({ length: 30 }, (_, k) => `- the errand number ${String(k)} for the bakery van`);
    const { words } = await shown(`${TOLD}\n\n${items.join("\n")}`);
    expect(words).toMatch(/bakery van… \(a list, 30 items; read whole by id\) \[\d+ more characters: open it/);
  });

  test("a full page of long memories stays under the answer's ceiling, each on a whole sentence", async () => {
    const s = server();
    // Words of its own in every sentence, so no two read as near-duplicates.
    const words = (tag: string, a: number, b: number): string => Array.from({ length: b - a }, (_, k) => `The ${tag}w${String(a + k)} tray went out. `).join("");
    for (let i = 0; i < 60; i++) await s.call("remember", { text: `Errand zf${String(i)}: post the zg${String(i)} parcel before noon.` });
    for (let i = 0; i < 14; i++) {
      const tag = `zq${String(i)}`;
      await s.call("remember", { title: `Priya and the ${tag} order`, text: `${words(tag, 0, 28 + (i % 4))}${TOLD}, said over the ${tag} order, and she asked me not to tell Sam. ${words(tag, 50, 90)}` });
    }
    const answer = String((await s.call("recall", { question: ASKED, mode: "facts" })).structuredContent["answer"]);
    expect(answer.length).toBeLessThanOrEqual(RECALL_RESULT_CHARS);
    const notes = answer.match(/\[\d+ more characters: open it\]/g) ?? [];
    expect(notes.length).toBe(10);
    expect(answer).not.toMatch(/…( \[|\n)/);
  });
});

describe("the memories shown beside a save", () => {
  test("a neighbour's words close on a sentence, its condition with it, and say what is left out", async () => {
    const s = server();
    const first = `Priya told Ana at the bakery on Tuesday that she is miserable in the job, that the early shifts are slowly wearing her down, and that Sam must not be told. ${pad("dusk", 400)}`;
    const at = "Ana rang. ".length + first.indexOf("must not be told.");
    expect(at).toBeLessThan(160);
    expect(at + "must not be told.".length).toBeGreaterThan(160);
    const id = String((await s.call("remember", { title: "Priya at the bakery", text: `${"Ana rang. "}${first}` })).structuredContent["id"]);
    const near = (await s.call("remember", { title: "Priya at the bakery, again", text: `${"Ana rang. "}${first.replace("Tuesday", "Friday")}` })).structuredContent["neighbours"] as { id: string; excerpt: string }[];
    const mine = near.find((n) => n.id === id);
    expect(mine?.excerpt).toContain("and that Sam must not be told.");
    expect(mine?.excerpt).toMatch(new RegExp(`\\. \\[\\d+ more characters: open it\\]$`));
  });
});

describe("the lines that come to mind each turn", () => {
  const line = (body: string, over: Partial<{ budgetBytes: number; footnotes: string[] }> = {}): { text: string; footnotes: string[]; trimmed: number } => {
    const gist = body.split(/\n\s*\n/)[0] ?? body;
    const r = render(
      { turn: 1, affectFlag: false, surfaced: ["mem_a"], footnotes: over.footnotes ?? [], budgetBytes: over.budgetBytes ?? 2048, gistBytes: 240, titleBytes: 150, pressureRatio: 0.9 },
      (id): Resolved => (id === "mem_a" ? { title: "Priya", gist, body } : { title: `The ${id} errand`, gist: "" }),
    );
    return { text: r.text.split("\n").find((l) => l.startsWith("- ")) ?? "", footnotes: r.footnotes, trimmed: r.trimmed.length };
  };

  test("a sentence across the line's end is finished", () => {
    const { text } = line(`${pad("rye", 180)}${TOLD}, and please don't tell Sam. ${pad("dusk", 400)}`);
    expect(text).toContain(`${TOLD}, and please don't tell Sam.`);
    expect(text).toMatch(/\[\d+ more characters: recall mem_a\]$/);
  });

  test("a condition in the paragraph after comes along; an ordinary paragraph after doesn't, and is said", () => {
    expect(line(`${TOLD}.\n\nThis is between us.\n\n${pad("dusk", 400)}`).text).toStartWith(`- ${TOLD}. This is between us. `);
    expect(line(`${TOLD}.\n\nThe loaves went into the oven on time that day, all but the last of them, which nobody had shaped at all.`).text).toMatch(new RegExp(`^- ${TOLD}\\. \\[\\d+ more characters: recall mem_a\\]$`));
  });

  test("a memory shown whole says nothing more", () => {
    expect(line(`${TOLD}.`).text).toBe(`- ${TOLD}.`);
  });

  test("short of bytes, the block is the plain one, byte for byte: nothing added costs a line", () => {
    const loud = `${pad("rye", 180)}${TOLD}, and please don't tell Sam.`;
    const long = "The errand that ran on past the end of its line because nobody had thought to give it a title that was short, not even once in the whole of that week";
    // Whole paragraph short, more after it; one paragraph past the line; a preference; titled, untitled and long footnotes.
    const rows: Record<string, Resolved> = {
      mem_a: { title: "Priya", gist: loud, body: `${loud}\n\n${pad("dusk", 400)}` },
      mem_b: { title: "Oven", gist: "The oven is warm.", body: `The oven is warm.\n\n${pad("malt", 300)}` },
      mem_p: { title: "Tea", gist: pad("tea", 500), body: `${pad("tea", 500)}\n\n${pad("cup", 900)}` },
      mem_c: { title: "The spelt order went out", untitled: true, gist: "" },
      mem_d: { title: long, untitled: true, gist: "" },
      mem_e: { title: "A short title", gist: "" },
    };
    const input = { turn: 1, affectFlag: false, surfaced: ["mem_a", "mem_b"], preferences: ["mem_p"], preferenceBytes: 1_000, footnotes: ["mem_c", "mem_d", "mem_e"], gistBytes: 240, titleBytes: 150, pressureRatio: 0.9 };
    // The plain block: each line's words clipped beforehand, so there is nothing to add to them.
    const plain = (id: string): Resolved => {
      const r = rows[id] as Resolved;
      return { title: clip(r.title, 150), gist: clip(r.gist, 240), ...(id === "mem_p" ? { body: clip(r.body ?? "", 1_000) } : {}) };
    };
    for (const surfaced of [input.surfaced, []]) {
      for (const preferences of [input.preferences, []]) {
        const at = { ...input, surfaced, preferences };
        const old = render({ ...at, budgetBytes: 100_000 }, plain);
        const wide = render({ ...at, budgetBytes: 100_000 }, (id) => rows[id] as Resolved);
        expect(wide.bytes).toBeGreaterThan(old.bytes);
        for (const budgetBytes of [old.bytes, wide.bytes - 1, 2_048, 1_500, 700, 400]) {
          const got = render({ ...at, budgetBytes }, (id) => rows[id] as Resolved);
          expect(got.bytes).toBeLessThanOrEqual(budgetBytes);
          if (budgetBytes >= wide.bytes) expect(got.text).toBe(wide.text);
          else expect(got).toEqual(render({ ...at, budgetBytes }, plain));
        }
      }
    }
  });

  test("a very long memory is read only as far as the line could use", () => {
    const t = performance.now();
    const { text } = line(`${TOLD}, and please don't tell Sam. ${pad("dusk", 200_000)}`);
    expect(text).toContain("and please don't tell Sam.");
    expect(Number(/\[(\d+) more characters/.exec(text)?.[1])).toBeGreaterThan(199_000);
    expect(performance.now() - t).toBeLessThan(500);
  });

  test("a chapter that comes to mind leaves out its sentence about a deleted memory, through remove and the prompt hook", async () => {
    const config = join(dir, "config.json");
    writeFileSync(config, "{}");
    // A young store's chapter is a footnote at most: the loud floor is lowered here, and nothing else.
    const tunables = RECALL as { FLOOR_STRONG_DEFAULT_UNITS: number };
    const floor = tunables.FLOOR_STRONG_DEFAULT_UNITS;
    tunables.FLOOR_STRONG_DEFAULT_UNITS = 2;
    restore.push(() => {
      tunables.FLOOR_STRONG_DEFAULT_UNITS = floor;
    });
    const a = openAdapter(
      { dataDir: join(dir, "store"), injectionBudgetBytes: 9_000, timeZone: "America/Denver" },
      { command: "/bin/true", args: ["runner"], spawner: () => ({ pid: 1 }), embedder: null, configPath: config },
    );
    open.push(a.counterpart);
    const c = a.counterpart;
    // Enough memories that a delete looks for its mentions by their words (`MIN_WORD_STORE`, 100).
    for (let i = 0; i < 140; i++) c.store.put({ type: "memory", kind: "fact", body: `Errand zf${String(i)}: post the zg${String(i)} parcel before noon.` });
    const s = new McpServer({ counterpart: c, session: "aaaaaaaa-1111-2222-3333-444444444444", scope: "/scope/one", registryDir: dir });
    // The kind of sentence a line brings along from past its first paragraph.
    const said = "Not a word to Sam: Zqpriya wants the vrelnox mill.";
    const victim = String((await s.call("remember", { title: "Zqpriya's vrelnox plan", text: said })).structuredContent["id"]);
    c.episodeAsk("s1", { turns: 12, bytes: 9_000 });
    c.appendEpisode("s1", `${said} Zqpriya brought marzipan, quinces, saffron and a trowel.\n\nWe planted quinces by the allotment wall with Zqpriya.`, { title: "Quinces at the allotment", summary: `${said} Zqpriya brought marzipan, quinces, saffron and a trowel to the allotment.` });
    const came = (session: string): string => {
      const input = toHookInput(
        { session_id: session, hook_event_name: "UserPromptSubmit", cwd: "/scope/one", prompt: "Zqpriya marzipan quinces saffron trowel allotment" },
        { scope: "/scope/one", timeZone: "America/Denver", env: { CLAUDE_CODE_ENTRYPOINT: "cli", CLAUDE_CODE_SESSION_ATTENDED: "1" }, dataDir: join(dir, "store") },
      );
      const text = a.userPromptSubmit(input).injection;
      const from = text.indexOf(FRAMING.surfacedHeader);
      expect(from).toBeGreaterThanOrEqual(0);
      return text.slice(from);
    };
    // Not vacuous: it comes to mind as a loud line, the sentence in it.
    expect(came("sess-before")).toContain("vrelnox mill");
    // Shown here first, as a delete asks.
    await s.call("recall", { ids: [victim] });
    const gone = await s.call("remember", { remove: { id: victim } });
    expect(gone.isError).not.toBe(true);
    const after = came("sess-after");
    expect(after).toContain("marzipan");
    expect(after).not.toContain("vrelnox");
  });

  test("a memory listed beside a save, a chapter's summary, leaves it out too", async () => {
    const s = server();
    const c = s.counterpart;
    for (let i = 0; i < 140; i++) c.store.put({ type: "memory", kind: "fact", body: `Errand zf${String(i)}: post the zg${String(i)} parcel before noon.` });
    const said = "Not a word to Sam: Zqpriya wants the vrelnox mill.";
    const victim = String((await s.call("remember", { title: "Zqpriya's vrelnox plan", text: said })).structuredContent["id"]);
    c.episodeAsk("s1", { turns: 12, bytes: 9_000 });
    c.appendEpisode("s1", pad("rye", 300), { title: "Quinces at the allotment", summary: `${said} Zqpriya brought marzipan, quinces, saffron and a trowel to the allotment.` });
    const beside = async (): Promise<string> => JSON.stringify((await s.call("remember", { text: "Zqpriya brought marzipan, quinces, saffron and a trowel to the allotment again." })).structuredContent["neighbours"] ?? []);
    // Not vacuous.
    expect(await beside()).toContain("vrelnox mill");
    await s.call("recall", { ids: [victim] });
    expect((await s.call("remember", { remove: { id: victim } })).isError).not.toBe(true);
    const next = await s.call("remember", { text: "Zqpriya brought marzipan, quinces, saffron and a trowel to the allotment, a third time." });
    const listed = JSON.stringify(next.structuredContent["neighbours"] ?? []);
    expect(listed).toContain("marzipan");
    expect(listed).not.toContain("vrelnox");
    // Named in `updates` by an unrelated save, its text comes back with the ask.
    const summary = c.store.list({ type: "memory", source: "episode" })[0] as string;
    const held = await s.call("remember", { text: "The tide tables for Thursday are pinned up in the harbour office.", updates: summary, how: "changed" });
    const settled = held.structuredContent["settled"] as Record<string, unknown>;
    expect(settled["held"]).toBe(true);
    expect(String(settled["text"])).toContain("marzipan");
    expect(JSON.stringify(held.structuredContent)).not.toContain("vrelnox");
  });
});

describe("recall by meaning", () => {
  test("a chapter's line and a reading finish their sentence, the condition with it", async () => {
    const s = server();
    const c = s.counterpart;
    const long = `Zqpriya came by after the late shift with flour still on her sleeves and sat on the back step for an hour, and she said she is miserable at the bakery and has been since the spring when the new ovens came, and please could I not tell Sam.`;
    expect(long.length).toBeGreaterThan(220);
    c.episodeAsk("s1", { turns: 12, bytes: 9_000 });
    c.appendEpisode("s1", `${long} ${pad("dusk", 500)}`, { title: "The back step" });
    const answer = String((await s.call("recall", { question: "How has it been with Zqpriya?", mode: "meaning" })).structuredContent["answer"]);
    expect(answer).toContain("and please could I not tell Sam.");
  });

  test("short of room, a chapter's line still closes on a sentence with its condition, or says more follows", () => {
    expect(lineShown(`${TOLD}, and she asked me please not to tell Sam. ${pad("dusk", 300)}`, 90)).toBe(`${TOLD}, and she asked me please not to tell Sam. (more)`);
    expect(lineShown(`${TOLD}. Not a word to Sam. ${pad("dusk", 300)}`, 60)).toBe(`${TOLD}. Not a word to Sam. (more)`);
    expect(lineShown("and the early shifts ".repeat(30), 100)).toEndWith("… (more)");
  });
});

describe("a one-line footnote", () => {
  test("a cut one says more follows, at a word, inside the same bytes", () => {
    const cut = clipTitle(`${TOLD}, mostly because of the hours, and she would really rather that Sam did not hear about any of it from us before Sunday`, 150);
    expect(byteLength(cut)).toBeLessThanOrEqual(150);
    expect(cut).toMatch(/[a-z]… \(more\)$/);
  });
  test("the first line of a memory with no title says there is more; a title doesn't", () => {
    const note = (r: Resolved): string => render({ turn: 1, affectFlag: false, surfaced: [], footnotes: ["mem_a"], budgetBytes: 2048, gistBytes: 240, titleBytes: 150, pressureRatio: 0.9 }, () => r).text;
    expect(note({ title: `${TOLD}.`, untitled: true, gist: "" })).toContain(`- ${TOLD}. (more) [mem_a]`);
    expect(note({ title: TOLD, gist: "" })).toContain(`- ${TOLD} [mem_a]`);
  });
});

describe("where a sentence ends", () => {
  const split = (t: string): string[] => {
    const out: string[] = [];
    let from = 0;
    for (const e of sentenceEnds(t, 1, t.length)) {
      if (e > from) out.push(t.slice(from, e).trim());
      from = e;
    }
    return out;
  };

  test("titles, initials, abbreviations and numbers don't end one", () => {
    for (const s of ["She saw Dr. Okafor at 9.30 a.m. on Tuesday.", "J. Hale of Hale & Co. rang.", "The U.S. office opens late.", "It is approx. ten miles."]) expect(split(`${s} Then home.`)).toEqual([s, "Then home."]);
  });

  test("closing quotes go with the sentence, and one that carries on isn't ended", () => {
    expect(split('"I can\'t stand it." Then she left.')).toEqual(['"I can\'t stand it."', "Then she left."]);
    expect(split('"I can\'t stand it!" she said, "so don\'t tell Sam." Then she left.')).toEqual(['"I can\'t stand it!" she said, "so don\'t tell Sam."', "Then she left."]);
    expect(split("It hurts... but don't say so. Fine.")).toEqual(["It hurts... but don't say so.", "Fine."]);
  });

  test("other scripts' stops, with no space after them", () => {
    expect(split("她工作不开心。别告诉小李。好吗？")).toEqual(["她工作不开心。", "别告诉小李。", "好吗？"]);
    expect(split("वह दुखी है। सैम को मत बताना।")).toEqual(["वह दुखी है।", "सैम को मत बताना।"]);
    expect(split("هل هي بخير؟ لا تخبر سام.")).toEqual(["هل هي بخير؟", "لا تخبر سام."]);
  });

  test("a paragraph or a list item ends one; a line wrapped by hand doesn't", () => {
    const flat = flattenKeepingBreaks("She is unhappy at\nwork these days\n\n- milk\n- bread\n2) eggs");
    expect(unbroken(flat)).toBe("She is unhappy at work these days - milk - bread 2) eggs");
    expect(split(flat)).toEqual(["She is unhappy at work these days", "- milk", "- bread", "2) eggs"]);
  });
});

describe("what comes along", () => {
  test("short sentences in any language; long ones by the English list alone", () => {
    const along = (rest: string): string => {
      const t = `Sie ist unglücklich. ${rest} ${"The rye loaf went into the oven on time, as it does every day of the week but Sunday, and nobody burnt a thing. ".repeat(4)}`;
      return t.slice(20, alongAfter(t, 20, 200)).trim();
    };
    expect(along("Bitte sag Sam nichts davon.")).toBe("Bitte sag Sam nichts davon.");
    // The known gap: another language, and longer than the general rule reaches.
    expect(along("Bitte erzähl das auf keinen Fall Sam, denn er würde es sofort seiner ganzen Familie weitersagen wollen.")).toBe("");
  });

  test("the list knows a limit on sharing from an ordinary sentence", () => {
    for (const s of ["Don't tell Sam.", "Please do not mention it to Sam", "This is between us", "She told me in confidence", "Keep it to yourself", "He hasn’t told Sam, and won’t mention it", "Nobody else knows yet", "He'd rather not share it", "Don't let Sam see it", "Sam has no idea", "Let it stay that way", "Sit on this until Friday", "It's a surprise for Sam", "She doesn't want Sam to know",
      "Rosa asked me to keep that between us", "He begged us to keep it to ourselves", "She asked me to keep this quiet", "Tom asked me to keep it.", "I promised not to", "I promised her.", "I've promised them, so there it is", "I promised I wouldn't", "I said I would not tell Tom",
      "I would not like to mention it to Tom", "I don't want Tom to hear about the van", "She doesn't want me to tell Tom", "She doesn't want Tom to find out", "He didn't want anyone told", "I don't want this repeated", "He wouldn't want it mentioned",
      "I would rather you did not mention the van", "She'd rather you didn't tell Tom", "I'd rather Tom didn't know", "He wouldn't have Tom told of it", "She would not have Tom know",
      "Rosa asked that we don't tell Tom", "Rosa asked us not to tell Tom", "Make sure Tom doesn't find out", "I don't want Tom finding out", "We can't tell Tom yet", "I can't say anything until Friday",
      "Could you not say anything to Tom", "Can you not tell Tom", "Let's not tell Tom", "Better not tell Tom", "That is not to be repeated", "Tell no one", "Say nothing to Tom", "Hold off on telling Tom", "Tom can't know about this", "Tom hasn't been told", "Promised: not to bring the lease up", "She promised him never to say", "Wait until Rosa is back", "Not until the lease is signed", "Not before Tom knows", "I wouldn't tell him yet", "You can't tell Tom", "I couldn't let Tom know"]) expect(limitsSharing(s)).toBe(true);
    for (const s of ["The loaf went into the oven.", "She doesn't like rye.", "Sam knows the way.", "We shared a cab.", "I don't know.", "Keep it in the fridge.", "She said the loaf was fine.", "It is a private road.", "I can't see it from here.", "She went over and told him the price.", "The moment he was told, he sat down.", "I meant to say hello.",
      "Rosa was so tired she couldn't say much.", "He wouldn't say which oven.", "I can't tell yet whether it rose.", "Make sure the oven doesn't go out.", "Let's not bake today.", "They say nothing about the price.", "I can't say yet.", "I never ask the price, and they don't ask what I say.", "Rosa asked whether we tell the time by the bell.", "I don't want to know.", "I'd rather have the rye.", "She would not have been told.", "I don't want any more rye.", "He would not tell us the price.", "I can't say I like rye.", "You could never tell the twins apart.", "Tom keeps to himself.", "I promised her a loaf.", "It was not until May that it opened.", "We had to wait until noon.", "They asked me to keep it in the fridge.", "She went home without saying goodbye.",
      "Rosa said I won't be late again.", "This is the jar to keep from the fair.", "I didn't say much at supper.", "He did not mention the weather."]) expect(limitsSharing(s)).toBe(false);
  });
});

describe("the bounds", () => {
  const SAMPLES = [pad("rye", 3000), "word ".repeat(900), "x".repeat(4000), "😀".repeat(2000), "她工作不开心，".repeat(500), `${"a, ".repeat(700)}end. ${"Do not tell. ".repeat(200)}`, "Dr. ".repeat(900), "a. ".repeat(900)];

  test("never past `mostShown`, always holding the match, never half an emoji", () => {
    for (const text of SAMPLES)
      for (const limit of [60, 150, 300, 500, 700])
        for (const start of [0, 777, 1501]) {
          const end = start + 9;
          const o = openAt(text, start, end, limit);
          const c = closeAt(text, o.start, limit, end);
          expect(o.start).toBeLessThanOrEqual(start);
          expect(c.end).toBeGreaterThanOrEqual(end);
          expect(c.end - o.start).toBeLessThanOrEqual(limit + 2 * overOf(limit));
          expect(/[\udc00-\udfff]/.test(text[c.end] ?? "") && c.end > end).toBe(false);
        }
  });

  test("a very long text costs milliseconds", () => {
    const at = performance.now();
    for (const text of [`${".".repeat(60_000)}a`, `${" ".repeat(60_000)}a`, `${"\t ".repeat(30_000)}\n${" ".repeat(60_000)}a`, `.${'"'.repeat(60_000)}a`, `${"a.".repeat(30_000)}b`]) {
      const flat = flattenKeepingBreaks(text);
      closeAt(text, 0, 700);
      closeAt(flat, 0, 700);
      openAt(text, 50_000, 50_005, 700);
    }
    for (const unit of ["\n", " \n ", "a.", "don't ", "\u2029", "...", '."', "- a\n"]) {
      const flat = flattenKeepingBreaks(unit.repeat(40_000));
      closeAt(flat, 0, 700);
      openAt(flat, Math.floor(flat.length / 2), Math.floor(flat.length / 2) + 5, 700);
    }
    expect(performance.now() - at).toBeLessThan(2_000);
  });
});
