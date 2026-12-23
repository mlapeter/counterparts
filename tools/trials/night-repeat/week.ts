#!/usr/bin/env bun
/** THE SEVEN-DAY RUN (WEEK.md): one person, one setup text. NR_TEXT=new|line NAG_ROOT=.. NR_TREE=.. bun week.ts <person>. Resumes at the first day not done. */
import { cpSync, existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { ROOT, T0, begin, chat, evening, stateOf } from "./run.js";
import type { Person } from "./run.js";
import { openPerson } from "./store.js";
const DAY = 86_400_000;
const text = process.env["NR_TEXT"]!;
const w = (JSON.parse(readFileSync(join(import.meta.dir, "week.json"), "utf8")) as { id: string; group: string; setting: string; chose?: string[]; days: string[][] }[]).find((x) => x.id === process.argv[2])!;
if (new Date().getHours() >= 17) throw new Error("stopped: 17:00");
const p: Person = { id: w.id, answers: "ignore", says: "", inline: false, old: false, setting: w.setting, days: w.days };
const base = join(ROOT, "week", `${w.id}-${text}`);
const day = async (n: number, words: string[], tmp: string): Promise<void> => {
  for (const f of ["chat.raw", "calls.jsonl", "chat.json"]) rmSync(join(tmp, f), { force: true });
  await evening(tmp, "today", n);
  const at = T0 + n * DAY;
  const turns = await chat(tmp, "today", at, p, words, join(tmp, "chat"));
  const s = await openPerson(tmp, "today", at + 600_000 - Date.now());
  await s.settle(); s.close();
  const state = (await stateOf(tmp, "today", at)) as { setting: string; nights: { date: string; state: string }[] };
  writeFileSync(join(tmp, "chat.json"), JSON.stringify({ person: w.id, group: w.group, text, day: n, turns, state }, null, 1));
  console.log(`${w.id} ${text} day ${String(n)}: ${state.setting} nights ${String(state.nights.length)} :: ${turns.map((t) => t.tools.map((x) => x.name + (x.phase ? ":" + x.phase : "")).filter((x) => x !== "ToolSearch").join(" ")).join(" | ")}`);
};
const start = join(base, "day-0");
if (!existsSync(start)) {
  const tmp = `${start}.new`;
  if (existsSync(tmp)) renameSync(tmp, join(homedir(), ".Trash", `nr-${w.id}-${text}-0-${String(Date.now())}`));
  await begin(p, tmp, "today");
  // Their choice is made in a real chat, in their own words, the day before day 1.
  if (w.chose !== undefined) await day(0, w.chose, tmp);
  renameSync(tmp, start);
}
for (let n = 1; n <= 7; n += 1) {
  const dir = join(base, `day-${String(n)}`);
  if (existsSync(dir)) continue;
  if (new Date().getHours() >= 17) throw new Error("stopped: 17:00");
  const tmp = `${dir}.new`;
  if (existsSync(tmp)) renameSync(tmp, join(homedir(), ".Trash", `nr-${w.id}-${text}-${String(n)}-${String(Date.now())}`));
  cpSync(join(base, `day-${String(n - 1)}`), tmp, { recursive: true });
  await day(n, w.days[n - 1]!, tmp);
  renameSync(tmp, dir);
}
