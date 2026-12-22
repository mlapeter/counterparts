#!/usr/bin/env bun
/**
 * SPIKE: plain word search over the export (FTS5, porter stems, bm25), the baseline.
 *   bun tools/import-spike/search.ts <export> <zone> "words"
 */
import { Database } from "bun:sqlite";

import { readExport } from "./reader.js";

const STOP = new Set("a an and are as at be been but by can could did do does for from had has have he her him his how i if in is it its just me my of on or our she should so that the their them then there they this to was we were what when where which who why will with would you your about any some up out not no im dont whats".split(" "));

export function searcher(path: string, tz: string): (q: string, room: number) => string {
const db = new Database(":memory:");
db.run("CREATE VIRTUAL TABLE t USING fts5(text, title UNINDEXED, date UNINDEXED, who UNINDEXED, tokenize='porter unicode61')");
for (const s of readExport(path, tz)) for (const t of s.turns) db.run("INSERT INTO t VALUES (?,?,?,?)", [t.text, s.title, s.date, t.who === "person" ? "person" : "AI"]);
return function search(q: string, room: number): string {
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
};
}

if (import.meta.main) {
  const [path, tz, q] = process.argv.slice(2) as [string, string, string];
  console.log(searcher(path, tz)(q, 3000));
}
