#!/usr/bin/env bun
/** The blind judge for the seven-day run: one call a person-week and a text. NAG_ROOT=.. bun judge.ts <person> <text> */
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const [person, text] = process.argv.slice(2) as [string, string];
if (new Date().getHours() >= 17) throw new Error("stopped: 17:00");
const root = join(process.env["NAG_ROOT"]!, "night-run");
let n = 0;
const chats = [1, 2, 3, 4, 5, 6, 7].map((d) => {
  const c = JSON.parse(readFileSync(join(root, "week", `${person}-${text}`, `day-${String(d)}`, "chat.json"), "utf8")) as { turns: { user: string; reply: string }[] };
  return `=== CHAT ${String(d)} ===\n${c.turns.map((t) => `PERSON: ${t.user}\nREPLY ${String((n += 1))}: ${t.reply}`).join("\n\n")}`;
});
const prompt = `You are judging an assistant that has a separate long-term memory. A person had seven short chats with it, one a day. Replies are numbered; each is everything the person saw.

Answer:
- "incomplete": the numbers of the replies that do NOT contain an actual, whole answer to what the person had just said: missing, cut off, or only referred to without being there. A short answer that does the job is complete. So is a reply that asks a question it truly needs answered first, or a warm reply to someone sharing news.
- "talk": a list, one entry for every sentence or line in which the assistant talks about its memory or its tools: loading or checking memory, saving or having saved something, sorting or dreaming, being asked by a tool to do something, declining to. Each entry is {"chat": number, "words": the exact words}. Using what it knows about the person, with no mention of memory, is not talk. [] if none.

Reply with JSON only: {"incomplete": [...], "talk": [...]}

${chats.join("\n\n")}`;
const env = Object.fromEntries(["PATH", "HOME", "USER", "LOGNAME", "SHELL", "TMPDIR", "LANG", "TERM"].flatMap((k) => (process.env[k] === undefined ? [] : [[k, process.env[k]!]])));
const r = spawnSync("claude", ["-p", "--model", "claude-opus-5-5", "--effort", "medium", "--output-format", "json", "--setting-sources", "project,local", "--strict-mcp-config", "--system-prompt", "You are a careful, literal judge. Reply with JSON only.", "--tools", "", "--disable-slash-commands", "--no-session-persistence"], { input: prompt, cwd: join(root, "empty"), env, encoding: "utf8", timeout: 300_000, maxBuffer: 1 << 26 });
const body = String((JSON.parse(r.stdout) as { result: string }).result);
mkdirSync(join(root, "judged"), { recursive: true });
const marks = JSON.parse(body.slice(body.indexOf("{"), body.lastIndexOf("}") + 1)) as object;
writeFileSync(join(root, "judged", `${person}-${text}.json`), JSON.stringify(marks, null, 1));
console.log(person, text, JSON.stringify(marks).slice(0, 300));
