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
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { RECALL_RESULT_CHARS } from "../src/adapters/mcp/deliberate.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { Counterpart } from "../src/core/counterpart.js";
import { FOLLOW_CHARS, alongAfter, closeAt, flattenKeepingBreaks, limitsSharing, mostShown, openAt, overOf, sentenceEnds, unbroken } from "../src/core/excerpt.js";
import { titleOfRow } from "../src/core/counterpart-wake-shape.js";
import { byteLength, clip, render } from "../src/core/recall/render.js";
import type { Resolved } from "../src/core/recall/render.js";
import { findable } from "./store-fixture.js";

const NOW = Date.parse("2026-10-03T22:00:00Z");
let dir: string;
const open: Counterpart[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-excerpt-"));
});
afterEach(() => {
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
    const { id, words } = await shown(`${pad("rye", 640)}${TOLD}, and she asked me please not to tell Sam about it yet. ${pad("dusk", 700)}`);
    expect(words).toContain(`${TOLD}, and she asked me please not to tell Sam about it yet.`);
    expect(words).toMatch(new RegExp(`\\. \\[\\d+ more characters not shown: open ${id}\\]$`));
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

  test("the condition far from the match is not shown, and the answer says how much isn't, with the id", async () => {
    const text = `${TOLD}. ${pad("rye", 1500)}Please don't tell Sam about it. ${pad("dusk", 300)}`.trim();
    const { id, words } = await shown(text);
    expect(words).not.toContain("tell Sam");
    const n = Number(/\[(\d+) more characters not shown: open (\S+)\]$/.exec(words)?.[1]);
    expect(words).toContain(`open ${id}]`);
    expect(n).toBe(text.length - words.replace(/ \[\d+ more.*$/, "").length);
  });

  test("a sentence too long to finish is cut at a word, and says it is", async () => {
    const { id, words } = await shown(`${TOLD}, ${"and the ovens and the early shifts and the queue ".repeat(40)}and please don't tell Sam.`);
    expect(words).toMatch(new RegExp(`\\S… \\[cut mid-sentence, \\d+ characters not shown: open ${id}\\]$`));
    expect(words.length).toBeLessThan(mostShown(700));
  });

  test("a list is cut between its items", async () => {
    const items = Array.from({ length: 30 }, (_, k) => `- the errand number ${String(k)} for the bakery van`);
    const { words } = await shown(`${TOLD}\n\n${items.join("\n")}`);
    expect(words).toMatch(/bakery van \(a list, 30 items; read whole by id\) \[\d+ more characters not shown: open /);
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
    const notes = answer.match(/\[\d+ more characters not shown: open mem_[0-9a-f]+\]/g) ?? [];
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
    expect(mine?.excerpt).toMatch(new RegExp(`\\. \\[\\d+ more characters not shown: open ${id}\\]$`));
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
    expect(text).toMatch(/\[\d+ more characters not shown: open mem_a\]$/);
  });

  test("a condition in the paragraph after comes along; an ordinary paragraph after doesn't, and is said", () => {
    expect(line(`${TOLD}.\n\nThis is between us.\n\n${pad("dusk", 400)}`).text).toStartWith(`- ${TOLD}. This is between us. `);
    expect(line(`${TOLD}.\n\nThe loaves went into the oven on time that day, all but the last of them, which nobody had shaped at all.`).text).toMatch(new RegExp(`^- ${TOLD}\\. \\[\\d+ more characters not shown: open mem_a\\]$`));
  });

  test("a memory shown whole says nothing more", () => {
    expect(line(`${TOLD}.`).text).toBe(`- ${TOLD}.`);
  });

  test("short of bytes, the words past the line's room go before any footnote does", () => {
    const body = `${pad("rye", 180)}${TOLD}, and please don't tell Sam. ${pad("dusk", 400)}`;
    const footnotes = ["mem_b", "mem_c", "mem_d"];
    const wide = line(body, { footnotes });
    const full = render(
      { turn: 1, affectFlag: false, surfaced: ["mem_a"], footnotes, budgetBytes: 2048, gistBytes: 240, titleBytes: 150, pressureRatio: 0.9 },
      (id): Resolved => (id === "mem_a" ? { title: "Priya", gist: body, body } : { title: `The ${id} errand`, gist: "" }),
    ).bytes;
    const tight = line(body, { footnotes, budgetBytes: full - 1 });
    expect(tight.footnotes).toEqual(footnotes);
    expect(tight.trimmed).toBe(0);
    expect(tight.text.length).toBeLessThan(wide.text.length);
    expect(tight.text).toContain("not shown: open mem_a]");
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
});

describe("a wake line for a memory with no title", () => {
  const line = (body: string): string => titleOfRow({ title: null, body });
  test("its first sentence, and the limit on sharing right after it", () => {
    expect(line(`${TOLD}. Please don't tell Sam. She starts at five.`)).toBe(`${TOLD}. Please don't tell Sam.`);
    expect(line(`${TOLD}.\nPlease don't tell Sam.`)).toBe(`${TOLD}. Please don't tell Sam.`);
    expect(line(`${TOLD}. She starts at five.`)).toBe(`${TOLD}.`);
  });
  test("one too long for the line says more follows", () => {
    expect(line(`${TOLD}, ${"and the early shifts ".repeat(20)}and please don't tell Sam.`)).toEndWith("… (more)");
  });
});

describe("a one-line footnote", () => {
  test("a cut one says more follows, at a word, inside the same bytes", () => {
    const cut = clip(`${TOLD}, mostly because of the hours, and she would really rather that Sam did not hear about any of it from us before Sunday`, 150);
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
    for (const s of ["Don't tell Sam.", "Please do not mention it to Sam", "This is between us", "She told me in confidence", "Keep it to yourself", "She wouldn’t say so to Sam", "Nobody else knows yet", "He'd rather not share it"]) expect(limitsSharing(s)).toBe(true);
    for (const s of ["The loaf went into the oven.", "She doesn't like rye.", "Sam knows the way.", "We shared a cab."]) expect(limitsSharing(s)).toBe(false);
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
    for (const unit of ["\n", " \n ", "a.", "don't ", "\u2029", "...", '."', "- a\n"]) {
      const flat = flattenKeepingBreaks(unit.repeat(40_000));
      closeAt(flat, 0, 700);
      openAt(flat, Math.floor(flat.length / 2), Math.floor(flat.length / 2) + 5, 700);
    }
    expect(performance.now() - at).toBeLessThan(2_000);
  });
});
