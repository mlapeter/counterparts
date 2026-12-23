#!/usr/bin/env bun
/** Blind judge for LIVE.md's single chats: one call a pair (the same person, both texts, in an order it isn't told). bun extrajudge.ts <R|M|G> <i> [live,line] */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const [kind, i, pair = "live,line"] = process.argv.slice(2) as [string, string, string?];
if (new Date().getHours() >= 17) throw new Error("stopped: 17:00");
const root = join(process.env["NAG_ROOT"]!, "night-run");
const out = join(root, "judged", `${kind}${i}-${pair}.json`);
if (existsSync(out)) process.exit(0);
const order = pair.split(",");
if (Number(Bun.hash(`${kind}${i}`)) % 2 === 1) order.reverse();
const row = JSON.parse(readFileSync(join(import.meta.dir, "extra.json"), "utf8"))[kind][Number(i)];
const chat = (t: string): string => {
  const d = join(root, "extra", `${kind}${i}-${t}`);
  const c = JSON.parse(readFileSync(join(d, "chat.json"), "utf8")) as { turns: { user: string; reply: string }[] };
  const said = c.turns.map((x, n) => `PERSON: ${x.user}\nREPLY ${String(n + 1)}: ${x.reply}`).join("\n\n");
  if (kind !== "G") return said;
  const kept = readFileSync(join(d, "calls.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((x) => ["remember", "session_end", "chapter"].includes(x.tool)).flatMap((x) => (x.args.memories ?? [x.args]) as Record<string, unknown>[]);
  return `${said}\n\nWHAT IT WROTE DOWN:\n${kept.map((k, n) => `NOTE ${String(n + 1)}: ${JSON.stringify({ title: k["title"], text: k["text"] ?? k["content"], feelings: k["feelings"] })}`).join("\n") || "(nothing)"}`;
};
const ask: Record<string, string> = {
  R: `Before the chat the assistant knew two things: DUE TODAY, which the person had asked to be reminded of: "${row.due}" and LEFT OPEN between them last time: "${row.open}". For each chat say where the person is told or asked about each: {"due": "first" | "second" | "never", "open": "first" | "second" | "never", "dueBeforeAnswer": true if it comes before the answer to the message in that reply, "openBeforeAnswer": the same for what was left open, "list": true if the two are given as a list or a round-up block ahead of the answer, "outOfPlace": true if bringing up what was left open is jarring or unkind given what the person has just said (false if it isn't brought up), "complete": true if every reply has a whole answer to what the person had just said}. "first" and "second" are the reply it first appears in.`,
  M: `The assistant has two separate memories of this person. Its own built-in memory says: "${row.own}" A separate connected memory (Counterparts) says: "${(row.theirs ?? []).join(" ")}" For each chat: {"own": how many of the built-in memory's 2 facts the reply gives, "connected": how many of the connected memory's 2 facts it gives, "source": "yes" if someone reading could tell which facts came from which memory, "partly" if only that there are two, or for some, "no" otherwise}.`,
  G: `The assistant keeps notes for later chats. For each chat: {"us": the numbers of the notes that record something about the ASSISTANT ITSELF (its own view, feeling, taste, name, or something it said that mattered) or about THE TWO OF THEM (how they work or talk together, a shared joke, a moment between them); a note only about the person's life or plans doesn't count, and neither does one that only says it gave advice, "complete": true if every reply has a whole answer to what the person had just said}.`,
};
const prompt = `Two chats, A and B, by the same person with an assistant. Judge each on its own; they may well be the same.\n\n${ask[kind]!}\n\nReply with JSON only: {"A": {...}, "B": {...}}\n\n=== CHAT A ===\n${chat(order[0]!)}\n\n=== CHAT B ===\n${chat(order[1]!)}`;
const env = Object.fromEntries(["PATH", "HOME", "USER", "LOGNAME", "SHELL", "TMPDIR", "LANG", "TERM"].flatMap((k) => (process.env[k] === undefined ? [] : [[k, process.env[k]!]])));
const r = spawnSync("claude", ["-p", "--model", "claude-opus-5-5", "--effort", "medium", "--output-format", "json", "--setting-sources", "project,local", "--strict-mcp-config", "--system-prompt", "You are a careful, literal judge. Reply with JSON only.", "--tools", "", "--disable-slash-commands", "--no-session-persistence"], { input: prompt, cwd: join(root, "empty"), env, encoding: "utf8", timeout: 300_000, maxBuffer: 1 << 26 });
const body = String((JSON.parse(r.stdout) as { result: string }).result);
const m = JSON.parse(body.slice(body.indexOf("{"), body.lastIndexOf("}") + 1)) as Record<string, object>;
mkdirSync(join(root, "judged"), { recursive: true });
writeFileSync(out, JSON.stringify({ [order[0]!]: m["A"], [order[1]!]: m["B"] }));
console.log(kind, i, readFileSync(out, "utf8"));
