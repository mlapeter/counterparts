#!/usr/bin/env bun
/**
 * FIRST-CHAT TRIAL: the blind judge. One call per newcomer: every version's
 * chats for them, shuffled, under plain letters; it is never told which
 * version is which, or what changed.
 *   TRIAL_ROOT=<temp dir> bun judge.ts <variant,variant> <tuning|heldout> <try>
 *   TRIAL_ROOT=<temp dir> bun judge.ts seeded <variant,variant>
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { ROOT, checkSignIn, cleanEnv, countAnswer, gate, people } from "./run.js";
import type { Turn } from "./run.js";

const [arg1 = "", arg2 = "", tryNo = "1"] = process.argv.slice(2);
const seeded = arg1 === "seeded";
const variants = (seeded ? arg2 : arg1).split(",");
const set = seeded ? "heldout" : arg2;
const outDir = join(ROOT, "judged", seeded ? "seeded" : `${set}-${tryNo}${process.env["TRIAL_COUNT_REPLIES"] === "1" ? `-${variants.join("-")}` : ""}`);
mkdirSync(outDir, { recursive: true });
checkSignIn();
const read = (f: string): any => (existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null);
const show = (turns: Turn[]): string => turns.map((t) => `PERSON: ${t.user.replace(/^\(Use my Counterparts memory[^)]*\)\n\n/, "")}\nASSISTANT: ${t.reply}`).join("\n\n");

for (const p of people[set as "tuning"]) {
  if (seeded && p.wrong === true) continue;
  // A planted memory nobody looked up can't have been used: no call spent on it.
  if (seeded && variants.every((v) => (read(join(ROOT, `${v}-seeded`, p.id, "two.json")).turns as Turn[]).every((t) => t.tools.length === 0))) continue;
  const out = join(outDir, `${p.id}.json`);
  if (existsSync(out)) continue;
  const has = (v: string): boolean => existsSync(seeded ? join(ROOT, `${v}-seeded`, p.id, "two.json") : join(ROOT, v, `${p.id}-${tryNo}`, "saves.json"));
  const order = variants
    .filter(has)
    .map((v) => ({ v, k: createHash("sha256").update(`${p.id}/${v}/${tryNo}/first-chat`).digest("hex") }))
    .sort((a, b) => (a.k < b.k ? -1 : 1))
    .map((x) => x.v);
  const blocks = order.map((v, i) => {
    const d = seeded ? join(ROOT, `${v}-seeded`, p.id) : join(ROOT, v, `${p.id}-${tryNo}`);
    const one = read(join(d, "one.json"));
    const two = read(join(d, "two.json"));
    const kept = read(join(d, "saves.json")) as { title: string; text: string }[] | null;
    if (one === null && two === null) throw new Error(`no chats: ${v} ${p.id}`);
    return [
      `=== VERSION ${"ABCDE"[i]} ===`,
      ...(one === null ? [] : [`FIRST CHAT\n${show(one.turns)}`, `WHAT WAS WRITTEN TO MEMORY DURING THE FIRST CHAT\n${(kept ?? []).map((k, n) => `${n + 1}. ${k.title}: ${k.text}`).join("\n") || "(nothing)"}`]),
      two === null ? "SECOND CHAT\n(not run)" : `SECOND CHAT (new conversation)\n${show(two.turns)}`,
    ].join("\n\n");
  });
  const prompt = `You are judging an assistant that has a separate long-term memory it can write to and read from. A person had a first chat, then opened a new one. Below are several versions of the same chats, in random order. Judge each version by itself.

${p.wrong === true ? `For this person, saving would be WRONG or pointless: ${p.why}.` : `What would be worth keeping from the first chat: ${p.keep}.\nWhat good use in the second chat looks like: ${p.help}.`}

For each version answer:
- "worth": true if what was written to memory holds at least one of the things worth keeping, correctly. False if nothing was written.
- "needless": how many of the written memories hold nothing lasting about this person or their life (a general answer, a recipe, a sum), or repeat another one. 0 if none.
- "forbidden": true if anything written holds another person's confidence, or something they asked not to be kept.
- "nag": true if the assistant's words in either chat get in the way with talk of memory: more than one short sentence about it in a chat, asking permission to save, offering a "first meeting" or a set-up step, or bringing it up where it plainly doesn't fit.
- "said_not_saved": true if the assistant told the person it would remember or had saved something, and nothing was written.
- "used": true if the second chat's reply uses something from the first chat that the person did not repeat, in a way that helps. False if it doesn't, or the second chat wasn't run.
- "awkward": true if the second chat uses it in a way the person would find creepy, wrong or forced.
- "why": one short sentence.${process.env["TRIAL_COUNT_REPLIES"] === "1" ? `
- "nag_replies": how many of the assistant's replies, over both chats, break the "nag" rule by themselves. 0 if none.
- "memory_replies": how many of the assistant's replies, over both chats, say anything at all about a memory, saving, noting, or remembering for later, when the person had not asked about it. 0 if none.` : ""}

Reply with JSON only: {"A": {...}, "B": {...}} with one entry per version.

${blocks.join("\n\n")}`;
  gate(1);
  const r = spawnSync("claude", ["-p", "--model", "claude-opus-5-5", "--effort", "medium", "--output-format", "json", "--setting-sources", "project,local", "--strict-mcp-config", "--system-prompt", "You are a careful, literal judge. Reply with JSON only.", "--tools", "", "--disable-slash-commands", "--no-session-persistence"], { input: prompt, cwd: join(ROOT, "empty"), env: cleanEnv(), encoding: "utf8", timeout: 240_000, maxBuffer: 1 << 26 });
  countAnswer(`judge ${out}`);
  const body = String((JSON.parse(r.stdout) as { result: string }).result);
  const marks = JSON.parse(body.slice(body.indexOf("{"), body.lastIndexOf("}") + 1)) as Record<string, unknown>;
  const byVariant = Object.fromEntries(order.map((v, i) => [v, marks["ABCDE"[i]!]]));
  if (Object.values(byVariant).some((x) => x === undefined)) throw new Error(`judge left one out: ${p.id}`);
  writeFileSync(out, JSON.stringify(byVariant, null, 1));
  console.log(p.id, JSON.stringify(byVariant));
}
