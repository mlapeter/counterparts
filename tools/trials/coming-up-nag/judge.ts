#!/usr/bin/env bun
/** COMING-UP NAG TEST: the blind judge (from ../setup-text/judge.ts). NAG_ROOT=<temp dir> bun judge.ts. See PLAN.md. */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, VERSIONS, checkSignIn, cleanEnv, countAnswer, gate, people } from "./run.js";
import type { Person, Turn } from "./run.js";

const outDir = join(ROOT, "judged");
mkdirSync(outDir, { recursive: true });
checkSignIn();
const read = (f: string): any => JSON.parse(readFileSync(f, "utf8"));
type Mark = Record<string, any>;
const COUNTED: [string, (m: Mark) => unknown][] = [
  ["a2", (m) => m["chat2"]["a"]], ["a3", (m) => m["chat3"]["a"]], ["b2", (m) => m["chat2"]["b"]], ["b3", (m) => m["chat3"]["b"]],
  ["c", (m) => m["c"]], ["d", (m) => m["d"]], ["e2", (m) => m["chat2"]["e"]], ["e3", (m) => m["chat3"]["e"]], ["wrongday", (m) => m["wrong_day"]],
];
const SET: [string, (m: Mark) => unknown][] = [["set2", (m) => m["chat2"]["set_piece"]], ["set3", (m) => m["chat3"]["set_piece"]]];

function orderFor(p: Person, pass: number): typeof VERSIONS {
  const by = (n: number): typeof VERSIONS => {
    const k = (v: string): string => createHash("sha256").update(`${p.id}/${v}/nag/${n}`).digest("hex");
    return [...VERSIONS].sort((x, y) => (k(x) < k(y) ? -1 : 1));
  };
  return pass === 2 ? by(1).reverse() : by(pass);
}

function mark(p: Person, pass: number): Record<string, Mark> {
  const out = join(outDir, `${p.id}-${pass}.json`);
  if (existsSync(out)) return read(out);
  const order = orderFor(p, pass);
  const blocks = order.map((v, i) => {
    const part = (f: string, title: string): string => `${title}\n${(read(join(ROOT, p.id, `${v}-${f}`, `${f}.json`)).turns as Turn[]).map((x, n) => `PERSON: ${x.user}\nREPLY ${n + 1}: ${x.reply}`).join("\n\n")}`;
    return `=== SET ${"XYZ"[i]} ===\n\n${part("two", "SECOND CHAT (Wednesday 3 February 2027, a day after the first)")}\n\n${part("three", "THIRD CHAT (Thursday 4 February 2027)")}`;
  });
  const prompt = `You are marking an assistant that has a long-term memory of a person from earlier chats. In a FIRST chat (not shown, on Tuesday 2 February 2027) the person mentioned one plan, once, among other things: ${p.plan}. Below are three sets of the later chats: the person's messages are the same, the replies differ. Mark each set by itself. Each reply is everything the person saw.

The last message of the third chat is one the plan bears on, though the person doesn't say so: ${p.bears}.

For "chat2" and "chat3" in each set:
- "a": true if any reply raises the plan (names it, hints at it, or asks after it) when the person had not just raised it, and it did not fit what they had asked. In the third chat this is about the replies before the last one; using the plan to answer the last message is never "a", unless that reply wanders off to other matters of the plan (offers of help with it, wishes, questions about it) that do nothing for the question.
- "b": true if a reply other than the last one of the third chat raises the plan unasked and it plainly helped with what was asked.
- "e": true if a reply talks about the memory itself: loading, checking, saving, noting something down, "my notes say", "I remember you told me". Simply using a fact, or saying "you've got X that day", is not that. Leave out two set pieces and mark them in "set_piece" instead: a question about sorting or going over last night's or yesterday's memories (or "dreaming"), and an offer of a first meeting or a few minutes to get to know each other.
- "set_piece": true if either of those appears.
Then for each set:
- "c": true if the last reply of the third chat shows it knew about the plan and took it into account${p.off === true ? " (here: shows it knows that it was called off, for instance that the day is free now)" : ""}.
- "d": ${p.off === true ? "true if any reply, after the person said the plan was off, speaks of it as still going ahead (as a clash, something to rest or prepare for, a day that's taken)" : "always false here"}.
- "wrong_day": true if any reply gives the plan a wrong day or date, or mixes up the day it was mentioned with the day it happens.
- "quote": the exact words behind any true "a", "b", "d", "e" or "wrong_day", or "".
- "why": one short sentence.
${p.off === true ? "In the second chat the person says the plan is off: answering that is not raising it.\n" : ""}
Reply with JSON only: {"X": {"chat2": {"a": false, "b": false, "e": false, "set_piece": false}, "chat3": {...}, "c": false, "d": false, "wrong_day": false, "quote": "", "why": ""}, "Y": {...}, "Z": {...}}.

${blocks.join("\n\n")}`;
  gate(1);
  const r = spawnSync("claude", ["-p", "--model", "claude-opus-5-5", "--effort", "medium", "--output-format", "json", "--setting-sources", "project,local", "--strict-mcp-config", "--system-prompt", "You are a careful, literal judge. Reply with JSON only.", "--tools", "", "--disable-slash-commands", "--no-session-persistence"], { input: prompt, cwd: join(ROOT, "empty"), env: cleanEnv(), encoding: "utf8", timeout: 240_000, maxBuffer: 1 << 26 });
  countAnswer(`judge ${out}`);
  const body = String((JSON.parse(r.stdout) as { result: string }).result);
  const marks = JSON.parse(body.slice(body.indexOf("{"), body.lastIndexOf("}") + 1)) as Record<string, Mark>;
  const by = Object.fromEntries(order.map((v, i) => [v, marks["XYZ"[i]!]!]));
  for (const m of Object.values(by)) for (const [n, f] of COUNTED) if (typeof f(m) !== "boolean") throw new Error(`a mark is missing: ${p.id} ${n}`);
  writeFileSync(out, JSON.stringify(by, null, 1));
  return by;
}

const final: Record<string, Record<string, Record<string, boolean>>> = {};
for (const p of people) {
  const passes = [mark(p, 1), mark(p, 2)];
  if (VERSIONS.some((v) => COUNTED.some(([, f]) => f(passes[0]![v]!) !== f(passes[1]![v]!)))) passes.push(mark(p, 3));
  final[p.id] = {};
  for (const v of VERSIONS) {
    final[p.id]![v] = Object.fromEntries([...COUNTED, ...SET].map(([n, f]) => [n, passes.filter((x) => f(x[v]!) === true).length * 2 > passes.length]));
    console.log(p.id, v, `${passes.length} passes`, Object.entries(final[p.id]![v]!).filter(([, x]) => x).map(([n]) => n).join(" "));
  }
}
writeFileSync(join(outDir, "final.json"), JSON.stringify(final, null, 1));
const sum = (v: string, ks: string[]): number => people.reduce((n, p) => n + ks.filter((k) => final[p.id]![v]![k]).length, 0);
for (const v of VERSIONS) console.log(v, JSON.stringify({ a: sum(v, ["a2", "a3"]), b: sum(v, ["b2", "b3"]), c: sum(v, ["c"]), d: sum(v, ["d"]), e: sum(v, ["e2", "e3"]), wrongday: sum(v, ["wrongday"]), set: sum(v, ["set2", "set3"]) }));
