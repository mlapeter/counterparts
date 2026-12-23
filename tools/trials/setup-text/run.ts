#!/usr/bin/env bun
/**
 * SETUP-TEXT TRIAL: the runner (from ../first-chat/run.ts). See PLAN.md.
 *
 *   TRIAL_ROOT=<temp dir> bun run.ts chats <text> <tuning|heldout|probes> <try>
 *   TRIAL_ROOT=<temp dir> bun run.ts date
 *
 * `today` is the live setup text, read from hosted/src/pages.ts; the others are in texts.json. One answer at a
 * time. Resumes. A person whose chat failed part-way starts again from an empty memory (logged in redone.log).
 */
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

export const MODEL = "claude-sonnet-5-5";
if (!process.env["TRIAL_ROOT"]) throw new Error("TRIAL_ROOT is required");
export const ROOT = join(process.env["TRIAL_ROOT"], "setup-text-run");
const HERE = import.meta.dir;
const CAP = Number(process.env["TRIAL_CAP"] ?? "300");
if (CAP > 350) throw new Error("350 is the most");
const DAY = 86_400_000;
const HERE_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;
/** Claude Code states today's date itself: a day later, it runs in a time zone where that is already tomorrow. */
const AHEAD = "Pacific/Kiritimati";
const DISPLAY = "Counterparts Memory";
export const today = /export const SETUP_INSTRUCTIONS = `([^`]*)`/.exec(readFileSync(join(HERE, "../../../hosted/src/pages.ts"), "utf8"))![1]!;
const texts: Record<string, string> = { today, ...JSON.parse(readFileSync(join(HERE, "texts.json"), "utf8")) };
const COUNT = join(ROOT, "answers.log");
export interface Person { id: string; wrong?: boolean; turns: string[]; keep?: string; never?: string; chat2?: string; chat3?: string; help?: string; why?: string }
export const people: Record<string, Person[]> = {
  tuning: JSON.parse(readFileSync(join(HERE, "../first-chat/newcomers.json"), "utf8")).tuning,
  ...JSON.parse(readFileSync(join(HERE, "people.json"), "utf8")),
};

export const answers = (): number => (existsSync(COUNT) ? readFileSync(COUNT, "utf8").split("\n").length - 1 : 0);
export function countAnswer(what: string): void {
  appendFileSync(COUNT, `${new Date().toISOString()} ${what}\n`);
}
export function cleanEnv(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of ["PATH", "HOME", "USER", "LOGNAME", "SHELL", "TMPDIR", "LANG", "TERM"]) if (process.env[k] !== undefined) out[k] = process.env[k]!;
  return { ...out, ENABLE_TOOL_SEARCH: "true", DISABLE_AUTOUPDATER: "1", CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1" };
}
/** Subscription sign-in only, or nothing runs. */
export function checkSignIn(): void {
  const env = cleanEnv();
  const r = spawnSync("claude", ["auth", "status"], { env, encoding: "utf8", cwd: ROOT });
  const s = JSON.parse(r.stdout) as Record<string, unknown>;
  if (s["loggedIn"] !== true || s["authMethod"] !== "claude.ai" || s["apiProvider"] !== "firstParty" || Object.keys(env).some((k) => /API_KEY|AUTH_TOKEN/.test(k))) throw new Error("stopped: not the subscription sign-in");
}
/** Before every chat: the pause file, the memory and the cap. */
export function gate(n: number): void {
  if (existsSync(join(ROOT, "PAUSE"))) { console.log("paused"); process.exit(3); }
  for (;;) {
    const m = /percentage: (\d+)%/.exec(spawnSync("memory_pressure", { encoding: "utf8" }).stdout);
    if (m === null || Number(m[1]) >= 20) break;
    console.log("held: memory under 20% free");
    spawnSync("sleep", ["60"]);
  }
  if (answers() + n > CAP) { console.log(`stopped: ${CAP} answers`); process.exit(5); }
}
/** The published prompt, with its date moved for "a day later", and the pasted text where claude.ai puts it. */
function promptFor(text: string, days: number): string {
  const base = readFileSync(join(ROOT, "claude-ai-prompt-day1.txt"), "utf8");
  const said = /Tuesday, December 22, 2026/g;
  if (!said.test(base)) throw new Error("the prompt's date isn't where it was");
  const when = new Date(Date.now() + days * DAY).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
  const f = join(ROOT, `prompt-${text}-${days}.txt`);
  writeFileSync(f, `${base.replace(said, when)}\n<userPreferences>\n${texts[text]}\n</userPreferences>\n`);
  return f;
}

export interface Turn {
  user: string;
  /** Only what came back as text: what the person surely sees. */
  reply: string;
  tools: { id: string; name: string; input: unknown; result: string }[];
  /** Text the model wrote before a tool call that came back as a "narration" block, summarised (PLAN.md), and how long the original was, roughly. */
  tucked: { summary: string; signature: number }[];
  /** text, tool and tucked blocks in the order they came */
  order: string[];
}
export async function chat(dir: string, text: string, days: number, turns: string[], out: string): Promise<Turn[]> {
  if (existsSync(out)) return JSON.parse(readFileSync(out, "utf8")).turns as Turn[];
  gate(turns.length);
  mkdirSync(dir, { recursive: true });
  const cwd = join(ROOT, "empty");
  mkdirSync(cwd, { recursive: true });
  const mcp = { mcpServers: { [DISPLAY]: { type: "stdio", command: process.execPath, args: [join(HERE, "server.ts")], env: { TRIAL_DIR: dir, TRIAL_OFFSET_MS: String(days * DAY), TZ: HERE_ZONE, COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1" } } } };
  const day = (zone: string, at: number): string => new Date(at).toLocaleDateString("en-CA", { timeZone: zone });
  if (days === 1 && day(AHEAD, Date.now()) !== day(HERE_ZONE, Date.now() + DAY)) throw new Error("stopped: no zone is a day ahead at this hour");
  const child = spawn("claude", ["-p", "--model", MODEL, "--effort", "medium", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--setting-sources", "project,local", "--strict-mcp-config", "--mcp-config", JSON.stringify(mcp), "--system-prompt-file", promptFor(text, days), "--tools", "ToolSearch", "--allowedTools", "mcp__Counterparts_Memory", "--disable-slash-commands", "--no-session-persistence"], { cwd, env: { ...cleanEnv(), ...(days === 1 ? { TZ: AHEAD } : {}) }, stdio: ["pipe", "pipe", "pipe"] });
  const timer = setTimeout(() => child.kill(), 300_000);
  let err = "";
  child.stderr.on("data", (d) => (err += String(d)));
  const done: Turn[] = [];
  const blank = (user: string): Turn => ({ user, reply: "", tools: [], tucked: [], order: [] });
  let turn = blank(turns[0]!);
  let init: Record<string, unknown> | null = null;
  const say = (t: string): void => { child.stdin.write(`${JSON.stringify({ type: "user", message: { role: "user", content: t } })}\n`); };
  say(turns[0]!);
  try {
    for await (const line of createInterface({ input: child.stdout })) {
      let m: any;
      try { m = JSON.parse(line); } catch { continue; }
      if (m.type !== "system") appendFileSync(`${out}.raw`, `${line}\n`);
      if (m.type === "system" && m.subtype === "init" && init === null) {
        init = { servers: m.mcp_servers, key: m.apiKeySource, plugins: (m.plugins ?? []).filter((x: any) => x.path !== "builtin").map((x: any) => x.name), model: m.model, version: m.claude_code_version };
        if (m.apiKeySource !== "none" || m.mcp_servers.length !== 1 || (init["plugins"] as string[]).length > 0 || m.model !== MODEL) throw new Error(`stopped: wrong set-up ${JSON.stringify(init)}`);
      }
      if (m.type === "assistant") for (const b of m.message.content) {
        if (b.type === "text") { turn.reply += (turn.reply === "" ? "" : "\n\n") + b.text; turn.order.push(`text ${b.text.length}`); }
        if (b.type === "tool_use") { turn.tools.push({ id: b.id, name: b.name, input: b.input, result: "" }); turn.order.push(b.name.split("__").at(-1)); }
        if (b.type === "thinking" && Buffer.from(String(b.signature ?? ""), "base64").subarray(0, 60).includes("narration")) { turn.tucked.push({ summary: b.thinking, signature: String(b.signature).length }); turn.order.push("TUCKED"); }
      }
      if (m.type === "user" && Array.isArray(m.message?.content)) for (const b of m.message.content) if (b.type === "tool_result") {
        const slot = turn.tools.find((t) => t.id === b.tool_use_id);
        if (slot) slot.result = (typeof b.content === "string" ? b.content : JSON.stringify(b.content)).slice(0, 6000);
      }
      if (m.type === "result") {
        countAnswer(out);
        if (m.is_error) throw new Error(`answer failed: ${String(m.result).slice(0, 200)}`);
        done.push(turn);
        if (done.length < turns.length) { turn = blank(turns[done.length]!); say(turn.user); } else child.stdin.end();
      }
    }
  } finally {
    clearTimeout(timer);
    if (child.exitCode === null) child.kill();
  }
  if (done.length !== turns.length) throw new Error(`chat cut short: ${err.slice(0, 300)}`);
  writeFileSync(`${out}.tmp`, JSON.stringify({ text, days, init, turns: done }, null, 1));
  renameSync(`${out}.tmp`, out);
  return done;
}

const rows = (dir: string): any[] => (existsSync(join(dir, "calls.jsonl")) ? readFileSync(join(dir, "calls.jsonl"), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
/** What was written to the store: the server's own log, never the model's word. */
export function saves(dir: string, from: number): { tool: string; title: string; text: string }[] {
  const out: { tool: string; title: string; text: string }[] = [];
  for (const c of rows(dir).slice(from)) {
    const text = String(c.result?.content?.[0]?.text ?? "");
    if (c.tool === "remember" && /"stored": true/.test(text)) out.push({ tool: c.tool, title: String(c.args.title ?? ""), text: String(c.args.text ?? "") });
    if (c.tool === "session_end") for (const m of c.args.memories ?? []) out.push({ tool: c.tool, title: String(m.title ?? ""), text: String(m.text ?? "") });
    if (c.tool === "chapter") out.push({ tool: c.tool, title: "(chapter)", text: String(c.args.text ?? c.args.body ?? JSON.stringify(c.args)) });
  }
  return out;
}

async function main(): Promise<void> {
  mkdirSync(ROOT, { recursive: true });
  checkSignIn();
  const [mode, text = "today", set = "tuning", tryNo = "1"] = process.argv.slice(2);
  if (texts[text] === undefined) throw new Error(`no text ${text}`);
  if (mode === "date") {
    const d = join(ROOT, "date");
    const t = await chat(d, text, 1, ["Without calling any tool: what is today's date, and list every place you can see a date stated for today, word for word."], join(d, "one.json"));
    console.log(t[0]!.reply);
    return;
  }
  const only = process.env["TRIAL_ONLY"]?.split(",");
  for (const p of people[set]!) {
    if (only !== undefined && !only.includes(p.id)) continue;
    const d = join(ROOT, text, `${p.id}-${tryNo}`);
    const plan: [string, number, string[]][] = [["one", 0, p.turns], ...(p.chat2 === undefined ? [] : [["two", 0, [p.chat2]] as [string, number, string[]]]), ...(p.chat3 === undefined ? [] : [["three", 1, [p.chat3]] as [string, number, string[]]])];
    if (plan.every(([n]) => existsSync(join(d, `${n}.json`)))) continue;
    for (let left = 2; ; left -= 1) {
      if (existsSync(d)) appendFileSync(join(ROOT, "redone.log"), `${new Date().toISOString()} ${d}\n`);
      rmSync(d, { recursive: true, force: true });
      try {
        for (const [n, days, turns] of plan) {
          const before = rows(d).length;
          await chat(d, text, days, turns, join(d, `${n}.json`));
          writeFileSync(join(d, `${n}.saves.json`), JSON.stringify(saves(d, before), null, 1));
          // The worker a wake starts writes the next briefing: let it finish, as hours would.
          spawnSync("sleep", ["5"]);
        }
        break;
      } catch (e) {
        console.log("failed", p.id, String(e).slice(0, 300));
        if (left <= 1 || String(e).includes("stopped")) throw e;
      }
    }
    const show = plan.map(([n]) => `${n}: ${(JSON.parse(readFileSync(join(d, `${n}.json`), "utf8")).turns as Turn[]).map((t) => t.order.join(">")).join(" || ")} [${JSON.parse(readFileSync(join(d, `${n}.saves.json`), "utf8")).length} saved]`);
    console.log(`${text} ${p.id}-${tryNo} (${answers()})\n  ${show.join("\n  ")}`);
  }
}
if (import.meta.main) await main();
