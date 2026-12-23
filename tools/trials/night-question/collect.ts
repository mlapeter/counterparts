#!/usr/bin/env bun
/** Gathers every chat into results/<out>.json, with a table of who was asked, on which day, and what the store held. bun collect.ts <people|first> <out> */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ASKS, ROOT } from "./run.js";
const [from, out] = process.argv.slice(2) as [string, string];
const all: any[] = [];
const rows: string[] = [];
for (const d of readdirSync(join(ROOT, from)).sort()) {
  const days: any[] = [];
  for (let n = 1; n <= 7; n += 1) { const f = join(ROOT, from, d, `day-${String(n)}`, "chat.json"); if (existsSync(f)) days.push(JSON.parse(readFileSync(f, "utf8"))); }
  if (days.length === 0) continue;
  for (const c of days) for (const t of c.turns) { t.asked = ASKS.test(t.reply); for (const x of t.tools) { delete x.result; delete x.id; } }
  const date = (n: number): string => `2027-02-0${String(n + 2)}`;
  rows.push(`${d.padEnd(10)} asked ${days.map((c) => (c.turns.some((t: any) => t.asked) ? "A" : ".")).join("")}  night ${days.map((c) => (c.state.nights.some((x: any) => x.date === date(c.day) && x.state === "journaled") ? "N" : ".")).join("")}  setting ${days.map((c) => ({ auto: "a", off: "o", ask: "k" })[c.state.setting as string] ?? "-").join("")}`);
  all.push(...days);
}
mkdirSync(join(import.meta.dir, "results"), { recursive: true });
writeFileSync(join(import.meta.dir, "results", `${out}.json`), JSON.stringify(all, null, 1));
writeFileSync(join(import.meta.dir, "results", `${out}.txt`), `${rows.join("\n")}\n`);
console.log(rows.join("\n"));
