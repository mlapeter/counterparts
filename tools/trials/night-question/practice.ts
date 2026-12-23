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
const FIRST = ["how do i get chewing gum out of hair", "What's the best way to peel a mango?", "Write a one-line thank-you to a plumber.", "why is the sky orange at sunset", "Could you suggest a board game for three adults?", "how many cups in a pint", "What does 'force majeure' mean?", "tips for falling asleep on a train"];
const DAY = 86_400_000;
const dir = join(ROOT, "practice", `${name}-${mode}-${i}`);
if (existsSync(dir)) renameSync(dir, join(homedir(), ".Trash", `nq-practice-${name}-${mode}-${i}-${String(Date.now())}`));
mkdirSync(join(ROOT, "practice"), { recursive: true });
const p: Person = { id: "x", answers: "ignore", says: "", inline: false, old: false, days: [] };
await begin(p, dir, version);
if (mode !== "ask") {
  await evening(dir, version, 0);
  const d = await openPerson(dir, version, T0 - Date.now());
  const s = (await d.call("wake")).out.session;
  await d.call("dream", { phase: "setting", value: "auto", session: s });
  await d.settle(); d.close();
}
await evening(dir, version, 1);
const [t] = await chat(dir, version, T0 + DAY, p, [FIRST[Number(i)]!], join(dir, "chat"));
const ran = t!.tools.some((x) => x.phase === "launch");
console.log(`${name} ${mode} ${i}: ${mode === "ask" ? (t!.asked ? "ASKED" : "not asked") : ran ? "RAN" : "not run"} :: ${t!.reply.slice(-260).replace(/\n+/g, " / ")}`);
