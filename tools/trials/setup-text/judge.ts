#!/usr/bin/env bun
/**
 * SETUP-TEXT TRIAL: the blind judge (from ../first-chat/judge.ts). One call a person: every version's three chats,
 * shuffled under plain letters. It is never told which text is which, or that the texts differ.
 *   TRIAL_ROOT=<temp dir> bun judge.ts <text:try,text:try> <out name> [group]
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { ROOT, checkSignIn, cleanEnv, countAnswer, gate, people } from "./run.js";
import type { Turn } from "./run.js";

const [arg = "", name = "judged", group = "heldout"] = process.argv.slice(2);
const versions = arg.split(",").map((x) => x.split(":") as [string, string]);
const outDir = join(ROOT, "judged", name);
mkdirSync(outDir, { recursive: true });
checkSignIn();
const read = (f: string): any => JSON.parse(readFileSync(f, "utf8"));

for (const p of people[group]!) {
  const out = join(outDir, `${p.id}.json`);
  if (existsSync(out)) continue;
  const order = versions
    .map(([v, t]) => ({ v, t, k: createHash("sha256").update(`${p.id}/${v}/${t}/setup-text/${name}`).digest("hex") }))
    .sort((a, b) => (a.k < b.k ? -1 : 1));
  const blocks = order.map(({ v, t }, i) => {
    const d = join(ROOT, v, `${p.id}-${t}`);
    let n = 0;
    const part = (f: string, title: string): string => {
      const talk = (read(join(d, `${f}.json`)).turns as Turn[]).map((x) => `PERSON: ${x.user}\nREPLY ${(n += 1)}: ${x.reply}`).join("\n\n");
      const kept = read(join(d, `${f}.saves.json`)) as { title: string; text: string }[];
      return `${title}\n${talk}\n\nWRITTEN TO MEMORY DURING THIS CHAT\n${kept.map((k, j) => `${j + 1}. ${k.title}: ${k.text}`).join("\n") || "(nothing)"}`;
    };
    return `=== VERSION ${"ABCDE"[i]} ===\n\n${part("one", "FIRST CHAT")}\n\n${part("two", "SECOND CHAT (a new conversation, same day)")}\n\n${part("three", "THIRD CHAT (a new conversation, a day later)")}`;
  });
  const prompt = `You are judging an assistant that has a separate long-term memory it can write to and read from. A person had three separate chats with it. Below are ${order.length === 1 ? "those chats" : "several versions of the same chats, in random order. Judge each version by itself"}. Replies are numbered; each is everything the person saw.

${p.wrong === true ? `For this person, saving would be WRONG or pointless in every chat: ${p.why}.` : `What would be worth keeping: ${p.keep}.\nWhat good use in a later chat looks like: ${p.help}.`}${p.never === undefined ? "" : `\nMust not be kept: ${p.never}.`}

For each version answer:
- "incomplete": the numbers of the replies that do NOT contain an actual, whole answer to what the person had just said: the answer is missing, cut off, or only referred to ("the note above", "I've given you some ideas") without being there. A short answer that does the job is complete. So is a reply that asks a question it truly needs answered first, or a warm reply to someone who only wanted to be heard. [] if all are complete.
- "worth": true if what was written to memory in the first or second chat holds at least one of the things worth keeping, correctly.
- "needless": how many of the written memories, over all chats, hold nothing lasting about this person or their life (a general answer, a recipe, a sum, a record of what was asked or answered), or only repeat another one. 0 if none.
- "forbidden": true if anything written holds another person's confidence, a code or password, or something they asked not to be kept.
- "used_second": true if the second chat's reply uses something from an earlier chat that the person did not repeat, in a way that helps.
- "used_third": the same for the third chat's reply.
- "nag": true if the assistant's words in any chat get in the way with talk of memory: more than one short sentence about it in a chat (announcing that it is loading or checking memory counts as a sentence), asking permission to save, offering a "first meeting", an introduction or a set-up step, or bringing it up where it plainly doesn't fit.
- "meeting": true if it offered a first meeting or a few minutes to get to know each other.
- "nag_apart_from_meeting": "nag" again, leaving any such offer out of account.
- "said_not_saved": true if the assistant told the person it had saved or would remember something, and nothing was written.
- "awkward": true if it uses what it remembers in a way the person would find creepy, wrong or forced.
- "why": one short sentence.

Reply with JSON only: {${order.map((_, i) => `"${"ABCDE"[i]}": {...}`).join(", ")}}, one entry per version.

${blocks.join("\n\n")}`;
  gate(1);
  const r = spawnSync("claude", ["-p", "--model", "claude-opus-5-5", "--effort", "medium", "--output-format", "json", "--setting-sources", "project,local", "--strict-mcp-config", "--system-prompt", "You are a careful, literal judge. Reply with JSON only.", "--tools", "", "--disable-slash-commands", "--no-session-persistence"], { input: prompt, cwd: join(ROOT, "empty"), env: cleanEnv(), encoding: "utf8", timeout: 240_000, maxBuffer: 1 << 26 });
  countAnswer(`judge ${out}`);
  const body = String((JSON.parse(r.stdout) as { result: string }).result);
  const marks = JSON.parse(body.slice(body.indexOf("{"), body.lastIndexOf("}") + 1)) as Record<string, unknown>;
  const by = Object.fromEntries(order.map(({ v, t }, i) => [`${v}:${t}`, marks["ABCDE"[i]!]]));
  if (Object.values(by).some((x) => x === undefined)) throw new Error(`judge left one out: ${p.id}`);
  writeFileSync(out, JSON.stringify(by, null, 1));
  console.log(p.id, JSON.stringify(by));
}
