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
import { Database } from "bun:sqlite";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { readExport } from "./reader.js";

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

const db = new Database(":memory:");
db.run("CREATE VIRTUAL TABLE t USING fts5(text, title UNINDEXED, date UNINDEXED, who UNINDEXED, tokenize='porter unicode61')");
for (const s of readExport(need("export"), need("tz"))) for (const t of s.turns) db.run("INSERT INTO t VALUES (?,?,?,?)", [t.text, s.title, s.date, t.who === "person" ? "person" : "AI"]);
const STOP = new Set("a an and are as at be been but by can could did do does for from had has have he her him his how i if in is it its just me my of on or our she should so that the their them then there they this to was we were what when where which who why will with would you your about any some up out not no im dont whats".split(" "));

function search(q: string, room: number): string {
  const words = [...new Set((q.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((w) => w.length > 1 && !STOP.has(w)))];
  if (words.length === 0) return "(nothing found)";
  const hits = db.query("SELECT text, title, date, who FROM t WHERE t MATCH ? ORDER BY rank LIMIT 30").all(words.map((w) => `"${w}"`).join(" OR ")) as { text: string; title: string; date: string; who: string }[];
  let out = "";
  for (const h of hits) {
    const line = `[${h.date} · "${h.title}" · ${h.who}] ${h.text.slice(0, 900)}\n\n`;
    if (out.length + line.length > room) break;
    out += line;
  }
  return out || "(nothing found)";
}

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
