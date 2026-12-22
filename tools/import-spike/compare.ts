#!/usr/bin/env bun
/**
 * SPIKE: the same questions put to each arm, with the same room each.
 *
 *   bun tools/import-spike/compare.ts --dir <store> --export <file> --tz <Zone> --questions <json> --summary <md> --out <folder>
 *
 * Writes one file per arm: each question with what that arm hands over, for a
 * model to answer from. Mechanical: the question's own words are the query.
 *   memory   recall (facts) on the question
 *   product  the wake, then recall, then word search in what room is left
 *   search   FTS5 word search (porter stems, bm25) over every message
 *   summary  the one page
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { searcher } from "./search.js";

const ROOM = 6000;
const { values: v } = parseArgs({ options: { dir: { type: "string" }, export: { type: "string" }, tz: { type: "string" }, questions: { type: "string" }, summary: { type: "string" }, out: { type: "string" } } });
const need = (k: "dir" | "export" | "tz" | "questions" | "summary" | "out"): string => {
  const x = v[k];
  if (x === undefined) throw new Error(`--${k}`);
  return x;
};

interface Question { id: string; asked_on: string; asker: string; question: string }
const questions = JSON.parse(readFileSync(need("questions"), "utf8")) as Question[];
const summary = readFileSync(need("summary"), "utf8");

const search = searcher(need("export"), need("tz"));

/** A fresh process each, so the clock and the store are the importer's own. */
function memory(cmd: "ask" | "wake", q: Question): string {
  const p = Bun.spawnSync(["bun", join(import.meta.dir, "import.ts"), cmd, "--dir", need("dir"), "--tz", need("tz"), "--date", q.asked_on, ...(cmd === "ask" ? ["--q", q.question] : [])]);
  if (p.exitCode !== 0) throw new Error(p.stderr.toString());
  return p.stdout.toString().trim();
}

const arms: Record<string, string[]> = { memory: [], product: [], search: [], summary: [] };
const sizes: Record<string, number> = {};
for (const q of questions) {
  const recalled = memory("ask", q);
  const wake = memory("wake", q);
  const both = `${wake.slice(0, 3000)}\n\n${recalled.slice(0, 2200)}`;
  const given: Record<string, string> = {
    memory: recalled.slice(0, ROOM),
    product: `${both}\n\nWord search over the old chats:\n${search(q.question, Math.max(800, ROOM - both.length))}`,
    search: search(q.question, ROOM),
    summary: summary.slice(0, ROOM),
  };
  for (const [arm, text] of Object.entries(given)) {
    sizes[arm] = (sizes[arm] ?? 0) + text.length;
    arms[arm]!.push(`<question id="${q.id}" asked_on="${q.asked_on}" asker="${q.asker}">\n${q.question}\n<notes>\n${text}\n</notes>\n</question>\n`);
  }
}
mkdirSync(need("out"), { recursive: true });
for (const [arm, parts] of Object.entries(arms)) writeFileSync(join(need("out"), `${arm}.txt`), parts.join("\n"));
console.log({ questions: questions.length, averageChars: Object.fromEntries(Object.entries(sizes).map(([k, n]) => [k, Math.round(n / questions.length)])) });
