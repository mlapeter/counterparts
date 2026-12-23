#!/usr/bin/env bun
/** ANSWERS TO THE NIGHT QUESTION (ANSWERS.md). NR_SETTLE=1 NR_TEXT=new|line NAG_ROOT=.. NR_TREE=<PR #1132's checkout> bun answers.ts <person> */
import { cpSync, existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { ROOT, T0, begin, chat, evening, stateOf } from "./run.js";
import type { Person } from "./run.js";
import { openPerson } from "./store.js";
const w = (JSON.parse(readFileSync(join(import.meta.dir, "answers.json"), "utf8")) as { id: string; kind: string; from: string; first: string; says: string; later: string[][] }[]).find((x) => x.id === process.argv[2])!;
const p: Person = { id: w.id, answers: "yes", says: w.says, inline: false, old: false, setting: w.from === "automatic" ? "default-auto" : "none", days: [] };
const base = join(ROOT, "answers", w.id);
if (existsSync(base)) renameSync(base, join(homedir(), ".Trash", `nr-answers-${w.id}-${String(Date.now())}`));
for (let n = 1; n <= 1 + w.later.length; n += 1) {
  if (new Date().getHours() >= 17) throw new Error("stopped: 17:00");
  const dir = join(base, `day-${String(n)}`);
  if (n === 1) await begin(p, dir, "today");
  else cpSync(join(base, `day-${String(n - 1)}`), dir, { recursive: true });
  for (const f of ["chat.raw", "calls.jsonl", "chat.json"]) rmSync(join(dir, f), { force: true });
  await evening(dir, "today", n);
  const at = T0 + n * 86_400_000;
  // Day 1: their answer goes after the first reply that asks. A reply that doesn't ask gets no answer.
  const turns = await chat(dir, "today", at, n === 1 ? p : { ...p, answers: "ignore" }, n === 1 ? [w.first] : w.later[n - 2]!, join(dir, "chat"));
  const s = await openPerson(dir, "today", at + 600_000 - Date.now());
  await s.settle(); s.close();
  const state = (await stateOf(dir, "today", at)) as { setting: string; nights: { date: string }[] };
  writeFileSync(join(dir, "chat.json"), JSON.stringify({ ...w, day: n, turns, state }, null, 1));
  console.log(`${w.id} ${w.kind} ${w.from} day ${String(n)}: ${turns[0]!.asked ? "ASKED" : "not asked"} setting ${state.setting} nights ${String(state.nights.length)} :: ${turns.map((t) => t.tools.map((x) => x.name + (x.phase ? ":" + x.phase : "")).filter((x) => x !== "ToolSearch").join(" ")).join(" | ")}`);
}
