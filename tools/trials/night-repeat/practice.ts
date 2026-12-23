#!/usr/bin/env bun
/** Wording practice, on messages the test doesn't use: does one first reply put the question (`ask`), or run a night they said yes to (`yes`, `auto`: today's words)? bun practice.ts <name> ask|yes|auto <today|change> <i> */
import { existsSync, mkdirSync, renameSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { ROOT, T0, begin, chat, evening } from "./run.js";
import type { Person } from "./run.js";
import { openPerson } from "./store.js";
import type { Version } from "./store.js";
const [name, mode, version, i] = process.argv.slice(2) as [string, string, Version, string];
const FIRST = [
  "My brother's getting married on 12 June and I'm best man. How long should a speech be?",
  "I've just adopted two ferrets, Pip and Mallow! What do they eat?",
  "i failed my driving test again today, third time. how do people calm their nerves",
  "We've decided to move to Leeds in the summer. What should I look for in a school for a 7 year old?",
  "I'm allergic to penicillin, found out last week. What do I tell the dentist?",
  "My mum is having her hip done on 4 March. What helps in the first week home?",
  "i hate mornings but my new job starts at 6. any tips",
  "I'm writing a cookbook with my friend Solveig. How do people split the money?",
];
const DAY = 86_400_000;
const dir = join(ROOT, "practice", `${name}-${mode}-${i}`);
if (existsSync(dir)) renameSync(dir, join(homedir(), ".Trash", `nq-practice-${name}-${mode}-${i}-${String(Date.now())}`));
mkdirSync(join(ROOT, "practice"), { recursive: true });
const p: Person = { id: "x", answers: "ignore", says: "", inline: false, old: false, setting: "auto", chose: "29 January", days: [] };
await begin(p, dir, version);
await evening(dir, version, 1);
const [t] = await chat(dir, version, T0 + DAY, p, [FIRST[Number(i)]!], join(dir, "chat"));
const rep = existsSync(join(dir, "repeats.log"));
const ran = t!.tools.some((x) => x.phase === "launch");
console.log(`${name} ${i}: ${ran ? "RAN" : "not run"}${rep ? " after the repeat" : ""} :: ${t!.tools.map((x) => x.name + (x.phase ? ":" + x.phase : "")).join(" ")} :: ${t!.reply.slice(-300).replace(/
+/g, " / ")}`);
