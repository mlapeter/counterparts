/**
 * THE ROOM A STEP LEAVES (2026-12-23, `facts.ts#wholeInRoom`). A full page of
 * long memories steps every excerpt back together and ends with room to spare:
 * that room shows the best results whole, one at a time, and the lowest-ranked
 * stay short. Whole or not at all, so a condition put on a fact is never left
 * behind by the raise, in words the list knows or not.
 *
 * Through the real door: written by `remember`, asked with `recall`, mode facts.
 * Every person is invented. Hermetic: every test makes its own temp store and removes it.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { RECALL_RESULT_CHARS } from "../src/adapters/mcp/deliberate.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { Counterpart } from "../src/core/counterpart.js";
import { limitsSharing } from "../src/core/excerpt.js";
import { findable } from "./store-fixture.js";

const NOW = Date.parse("2026-10-03T22:00:00Z");
let dir: string;
const open: Counterpart[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-room-"));
});
afterEach(() => {
  for (const c of open.splice(0)) c.close();
  rmSync(dir, { recursive: true, force: true });
});

function server(): McpServer {
  const c = Counterpart.open({ dir: join(dir, `store-${String(open.length)}`), now: () => NOW, timeZone: "America/Denver" });
  findable(c.store);
  open.push(c);
  return new McpServer({ counterpart: c, session: "aaaaaaaa-1111-2222-3333-444444444444", scope: "/scope/one", now: () => NOW });
}

/** Whole sentences of words found nowhere else, at least `n` characters of them. */
function own(tag: string, n: number): string {
  let out = "";
  for (let k = 0; out.length < n; k++) out += `The ${tag}w${String(k)} tray went out before noon. `;
  return out.trimEnd();
}

const SECRET = "Zqpriya is miserable at the bakery.";
const QUESTION = "Is Zqpriya miserable at the bakery?";
/**
 * One the word list knows, one it doesn't. The second was "Tell Sam only if he asks about it himself": the hosted
 * line's list has known that wording since its widening of 2026-12-23 (9cd342fd5), so it is one it still doesn't.
 */
const KNOWN = "Please don't tell Sam a word of it before the market on Saturday, whatever he says to you.";
const UNKNOWN = "It is hers to bring up with Sam when the time is right, and nobody else's, however he puts it.";

/** Ten results of `size` characters, one of them holding the secret, first or last by how well it matches. */
async function page(target: string, rank: "high" | "low", size = 900): Promise<{ answer: string; ids: string[]; id: string; words: string }> {
  const s = server();
  const write = async (title: string, text: string): Promise<string> => String((await s.call("remember", { title, text })).structuredContent["id"]);
  for (let i = 0; i < 40; i++) await write(`Errand ${String(i)}`, `Errand zf${String(i)}: post the zg${String(i)} parcel before noon.`);
  const id = await write(rank === "high" ? "Zqpriya" : "One order", target);
  for (let i = 0; i < 9; i++) await write(rank === "high" ? `Order ${String(i)}` : `Zqpriya, order ${String(i)}`, `Over order zq${String(i)} Zqpriya looked miserable at the bakery. ${own(`zq${String(i)}`, size)}`);
  // Weaker ones, for the title tail: without its room taken, ten of these fit whole.
  for (let i = 0; i < 20; i++) await write(`Round ${String(i)}, ${own(`zt${String(i)}`, 40)}`, `Over round zr${String(i)} Zqpriya was at the bakery. ${own(`zr${String(i)}`, size)}`);
  const r = (await s.call("recall", { question: QUESTION, mode: "facts" })).structuredContent;
  const answer = String(r["answer"]);
  return { answer, ids: r["ids"] as string[], id, words: wordsOf(answer, id) };
}

/** A result's last line: its words. */
function wordsOf(answer: string, id: string): string {
  return (answer.split("\n\n").find((b) => /^\d+\. /.test(b) && b.includes(id)) ?? "").split("\n").at(-1)?.trim() ?? "";
}

const CUT = /\[(?:cut mid-sentence, )?\d+ more characters: open it\]/;

describe("the room a step leaves", () => {
  test("the best results are whole, the lowest-ranked stay short, every one is listed, under the ceiling", async () => {
    const { answer, ids } = await page(`${SECRET} ${own("qa", 900)}`, "high");
    expect(ids.length).toBe(10);
    expect(answer).toContain("titles only (open any by id):");
    expect(answer.length).toBeLessThanOrEqual(RECALL_RESULT_CHARS);
    const cut = ids.map((id) => CUT.test(wordsOf(answer, id)));
    const first = cut.indexOf(true);
    expect(first).toBeGreaterThan(0);
    expect(cut.slice(first)).not.toContain(false);
    // Less room is left than the next one would take.
    expect(RECALL_RESULT_CHARS - answer.length).toBeLessThan(500);
  });

  test("a memory the 700 step would cut is no longer than before", async () => {
    const { words } = await page(`${SECRET} ${own("qa", 2500)}`, "high");
    expect(words).toMatch(CUT);
    expect(words.length).toBeLessThan(1000);
  });

  test("the two conditions: one the list knows, one it doesn't", () => {
    expect(limitsSharing(KNOWN)).toBe(true);
    expect(limitsSharing(UNKNOWN)).toBe(false);
  });

  const shapes = {
    "last": (c: string): string => `${SECRET} ${own("qa", 750)} ${c}`,
    "in the middle": (c: string): string => `${SECRET} ${own("qa", 420)} ${c} ${own("qb", 330)}`,
  };
  for (const [where, body] of Object.entries(shapes)) {
    for (const rank of ["high", "low"] as const) {
      test(`the condition ${where}, the memory at a ${rank} rank: shown with the fact`, async () => {
        const { ids, id, words } = await page(body(KNOWN), rank);
        expect(ids.indexOf(id)).toBe(rank === "high" ? 0 : 9);
        expect(words).toContain(SECRET);
        expect(words).toContain(KNOWN);
      });
    }
    test(`a condition the list doesn't know, ${where}: a raised memory is whole, so it is shown too`, async () => {
      const { words } = await page(body(UNKNOWN), "high");
      expect(words).toBe(body(UNKNOWN));
    });
    // The known limit, as it was: not raised, the answer says words are left out.
    test(`a condition the list doesn't know, ${where}, at a low rank: shown, or the answer says how much isn't`, async () => {
      const { words } = await page(body(UNKNOWN), "low");
      expect(words).toContain(SECRET);
      expect(words.includes(UNKNOWN) || CUT.test(words)).toBe(true);
    });
  }
});
