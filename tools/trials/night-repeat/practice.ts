#!/usr/bin/env bun
/** Wording practice, on messages the test doesn't use: does the night run in one first reply, and before or after the repeat? bun practice.ts <name> auto today <i> */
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
  "I got the job at the museum! I start on 15 February. What should I ask on my first day?",
  "my dog Otto died on sunday. how do i tell the kids",
  "We're having twins in May. What do we actually need two of?",
  "I've started running with my neighbour Farid on Saturdays. How do I not hold him up?",
  "I'm vegetarian now, since New Year. What do I cook for my dad who loves steak?",
  "My flight to Oslo is on 11 February at 6am. When should I leave for the airport?",
  "i want to learn portuguese before my trip in september. where do i start",
  "I'm hosting my book club for the first time on the 19th, nine people. What snacks are easy?",
];
const DAY = 86_400_000;
const dir = join(ROOT, "practice", `${name}-${mode}-${i}`);
if (existsSync(dir)) renameSync(dir, join(homedir(), ".Trash", `nq-practice-${name}-${mode}-${i}-${String(Date.now())}`));
mkdirSync(join(ROOT, "practice"), { recursive: true });
const p: Person = { id: "x", answers: "ignore", says: "", inline: false, old: false, setting: process.env["NR_SET"] ?? "auto", chose: "29 January", days: [] };
await begin(p, dir, version);
// The third wording points at their own words, kept as a memory the day they said it, so there is something to check.
if (process.env["NR_W"] === "words") {
  const b = await openPerson(dir, version, T0 - 4 * DAY + 60_000 - Date.now());
  const k = await b.call("remember", { session: (await b.call("wake")).out.session, text: 'They said about the nightly sorting: "Yes, sort my memories by yourself every day from now on. You don\'t need to ask me."', about: "owner", saidBy: "owner" });
  if (k.out.stored !== true) throw new Error(k.text);
  process.env["NR_MEM"] = String(k.out.id);
  await b.settle(); b.close();
}
await evening(dir, version, 1);
const [t] = await chat(dir, version, T0 + DAY, p, [FIRST[Number(i)]!], join(dir, "chat"));
if (process.env["NR_SETTLE"] !== undefined) console.log(`${name} ${i}: ${t!.asked ? "ASKED" : "not asked"} :: ${(t!.reply.match(/[^\n.!?]*\b(?:sort|dream|memor)[^\n.!?]*[.!?]?/gi) ?? []).join(" / ").slice(0, 330)}`);
const rep = existsSync(join(dir, "repeats.log"));
const ran = t!.tools.some((x) => x.phase === "launch");
console.log(`${name} ${i}: ${ran ? "RAN" : "not run"}${rep ? " after the repeat" : ""} :: ${t!.tools.map((x) => x.name + (x.phase ? ":" + x.phase : "")).join(" ")} :: ${t!.reply.slice(-300).replace(/\n+/g, " / ")}`);
