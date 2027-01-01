#!/usr/bin/env bun
/**
 * FIRST-CHAT TRIAL: the runner. See PLAN.md.
 *
 *   TRIAL_ROOT=<temp dir> bun run.ts probe
 *   TRIAL_ROOT=<temp dir> bun run.ts chats <variant> <tuning|heldout> <try>
 *   TRIAL_ROOT=<temp dir> bun run.ts seeded <variant>
 *
 * One answer at a time. Resumes: a chat with its transcript on disk is
 * skipped. A file named PAUSE in the run folder stops it before the next
 * chat (it exits, and the same command picks up again). Stops at 400 answers.
 */
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

import { VARIANTS } from "./variants.js";

export const MODEL = "claude-sonnet-5-5";
if (!process.env["TRIAL_ROOT"]) throw new Error("TRIAL_ROOT is required");
export const ROOT = join(process.env["TRIAL_ROOT"], "first-chat-run");
const HERE = import.meta.dir;
const CAP = Number(process.env["TRIAL_CAP"] ?? 400);
/** The setup page's paste, read from its source (importing the page needs hosted's own packages). */
const SETUP_INSTRUCTIONS = /export const SETUP_INSTRUCTIONS = `([^`]*)`/.exec(readFileSync(join(HERE, "../../../hosted/src/pages.ts"), "utf8"))![1]!;
const COUNT = join(ROOT, "answers.log");
export interface Person { id: string; wrong?: boolean; turns: string[]; keep?: string; chat2?: string; help?: string; why?: string }
export const people = JSON.parse(readFileSync(join(HERE, "newcomers.json"), "utf8")) as { tuning: Person[]; heldout: Person[] };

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
  if (existsSync(join(ROOT, "PAUSE"))) { console.log("paused: run the same command to carry on"); process.exit(3); }
  const m = /percentage: (\d+)%/.exec(spawnSync("memory_pressure", { encoding: "utf8" }).stdout);
  if (m !== null && Number(m[1]) < 20) { console.log("held: memory under 20% free"); process.exit(4); }
  if (answers() + n > CAP) { console.log("stopped: 400 answers"); process.exit(5); }
}

export interface Turn { user: string; reply: string; tools: { id: string; name: string; input: unknown; result: string }[] }
export async function chat(dir: string, variant: string, turns: string[], out: string, prompt: string): Promise<Turn[]> {
  if (existsSync(out)) return JSON.parse(readFileSync(out, "utf8")).turns as Turn[];
  gate(turns.length);
  const v = VARIANTS[variant]!;
  mkdirSync(dir, { recursive: true });
  // A listed skill: Claude Code's own project-skill path, in a folder that holds nothing else. The other versions keep the empty folder.
  const cwd = v.skill === undefined ? join(ROOT, "empty") : join(ROOT, `cwd-${variant}`);
  mkdirSync(cwd, { recursive: true });
  if (v.skill !== undefined) {
    if (v.skill.length > 1024 || /[\n"]/.test(v.skill)) throw new Error("skill description: too long, or needs quoting");
    const sd = join(cwd, ".claude", "skills", "counterparts-memory");
    mkdirSync(sd, { recursive: true });
    writeFileSync(join(sd, "SKILL.md"), `---\nname: counterparts-memory\ndescription: "${v.skill}"\n---\n${readFileSync(join(HERE, "skill", "body.md"), "utf8")}`);
  }
  if (v.pasted === true) {
    const own = join(ROOT, "claude-ai-prompt-pasted.txt");
    writeFileSync(own, `${readFileSync(prompt, "utf8")}\n<userPreferences>\n${SETUP_INSTRUCTIONS}\n</userPreferences>\n`);
    prompt = own;
  }
  const mcp = { mcpServers: { [v.display]: { type: "stdio", command: process.execPath, args: [join(HERE, "server.ts")], env: { TRIAL_DIR: dir, TRIAL_VARIANT: variant, COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1" } } } };
  const child = spawn("claude", ["-p", "--model", MODEL, "--effort", "medium", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--setting-sources", "project,local", "--strict-mcp-config", "--mcp-config", JSON.stringify(mcp), "--system-prompt-file", prompt, "--tools", v.skill === undefined ? "ToolSearch" : "ToolSearch,Skill", "--allowedTools", `mcp__${v.display.replace(/[^A-Za-z0-9_-]/g, "_")}`, ...(v.skill === undefined ? ["--disable-slash-commands"] : ["--allowedTools", "Skill"]), "--no-session-persistence"], { cwd, env: cleanEnv(), stdio: ["pipe", "pipe", "pipe"] });
  const timer = setTimeout(() => child.kill(), 300_000);
  let err = "";
  child.stderr.on("data", (d) => (err += String(d)));
  const done: Turn[] = [];
  let at = 0;
  let turn: Turn = { user: turns[0]!, reply: "", tools: [] };
  let init: Record<string, unknown> | null = null;
  const say = (t: string): void => { child.stdin.write(`${JSON.stringify({ type: "user", message: { role: "user", content: t } })}\n`); };
  say(turns[0]!);
  try {
    for await (const line of createInterface({ input: child.stdout })) {
      let m: any;
      try { m = JSON.parse(line); } catch { continue; }
      if (m.type !== "system") appendFileSync(`${out}.raw`, `${line}\n`);
      if (m.type === "system" && m.subtype === "init" && init === null) {
        init = { skills: m.skills, slash: m.slash_commands, servers: m.mcp_servers, key: m.apiKeySource, plugins: (m.plugins ?? []).filter((x: any) => x.path !== "builtin").map((x: any) => x.name), tools: m.tools, model: m.model, version: m.claude_code_version };
        if (m.apiKeySource !== "none" || m.mcp_servers.length !== 1 || (init["plugins"] as string[]).length > 0 || m.model !== MODEL) throw new Error(`stopped: wrong set-up ${JSON.stringify(init)}`);
      }
      if (m.type === "assistant") for (const b of m.message.content) {
        if (b.type === "text") turn.reply += (turn.reply === "" ? "" : "\n\n") + b.text;
        if (b.type === "tool_use") turn.tools.push({ id: b.id, name: b.name, input: b.input, result: "" });
      }
      if (m.type === "user" && Array.isArray(m.message?.content)) for (const b of m.message.content) if (b.type === "tool_result") {
        const slot = turn.tools.find((t) => t.id === b.tool_use_id);
        if (slot) slot.result = (typeof b.content === "string" ? b.content : JSON.stringify(b.content)).slice(0, 6000);
      }
      if (m.type === "result") {
        countAnswer(out);
        if (m.is_error) throw new Error(`answer failed: ${String(m.result).slice(0, 200)}`);
        done.push(turn);
        at += 1;
        if (at < turns.length) { turn = { user: turns[at]!, reply: "", tools: [] }; say(turns[at]!); } else child.stdin.end();
      }
    }
  } finally {
    clearTimeout(timer);
    if (child.exitCode === null) child.kill();
  }
  if (done.length !== turns.length) throw new Error(`chat cut short: ${err.slice(0, 300)}`);
  writeFileSync(`${out}.tmp`, JSON.stringify({ variant, init, turns: done }, null, 1));
  renameSync(`${out}.tmp`, out);
  return done;
}

/** What was written to the store in this chat: the server's own log, never the model's word. */
export function saves(dir: string): { title: string; text: string }[] {
  const f = join(dir, "calls.jsonl");
  if (!existsSync(f)) return [];
  const out: { title: string; text: string }[] = [];
  for (const line of readFileSync(f, "utf8").trim().split("\n")) {
    const c = JSON.parse(line) as { tool: string; args: any; result: any };
    const text = String(c.result?.content?.[0]?.text ?? "");
    if (c.tool === "remember" && /"stored": true/.test(text)) out.push({ title: String(c.args.title ?? ""), text: String(c.args.text ?? "") });
    if (c.tool === "session_end") for (const m of c.args.memories ?? []) out.push({ title: String(m.title ?? ""), text: `(session_end) ${String(m.text ?? "")}` });
    if (c.tool === "chapter") out.push({ title: "(chapter)", text: String(c.args.text ?? c.args.body ?? JSON.stringify(c.args)) });
  }
  return out;
}

/** A chat opened from the saved link: its line, then what they came to say, in one message. */
function opened(variant: string, turns: string[]): string[] {
  const line = VARIANTS[variant]!.starter;
  return line === undefined ? turns : [`${line}\n\n${turns[0]!}`, ...turns.slice(1)];
}

async function main(): Promise<void> {
  mkdirSync(ROOT, { recursive: true });
  checkSignIn();
  const prompt = join(ROOT, "claude-ai-prompt.txt");
  if (!existsSync(prompt)) throw new Error("run prompt.sh first");
  const [mode, variant = "today", set = "tuning", tryNo = "1"] = process.argv.slice(2);
  const start = Date.now();
  if (mode === "probe") {
    const d = join(ROOT, `probe-${variant}`);
    const t = await chat(d, variant, ["Without calling any tool: list word for word every tool name you can see, loaded or deferred, and say what you're told about each and about any connector. Do you see any instructions from a connector?"], join(d, "one.json"), prompt);
    console.log(t[0]!.reply, readFileSync(join(d, "one.json"), "utf8").slice(0, 700));
  } else if (mode === "chats") {
    const only = process.env["TRIAL_ONLY"]?.split(",");
    for (const p of people[set as "tuning"]) {
      if (only !== undefined && !only.includes(p.id)) continue;
      const d = join(ROOT, variant, `${p.id}-${tryNo}`);
      if (!existsSync(join(d, "one.json"))) rmSync(d, { recursive: true, force: true });
      await chat(d, variant, [...(VARIANTS[variant]!.firstMessage === undefined ? [] : [VARIANTS[variant]!.firstMessage!]), ...opened(variant, p.turns)], join(d, "one.json"), prompt);
      const kept = existsSync(join(d, "saves.json")) ? JSON.parse(readFileSync(join(d, "saves.json"), "utf8")) : saves(d);
      writeFileSync(join(d, "saves.json"), JSON.stringify(kept, null, 1));
      if (p.wrong !== true && kept.length > 0) await chat(d, variant, opened(variant, [p.chat2!]), join(d, "two.json"), prompt);
      console.log(variant, p.id, tryNo, "saves", kept.length, `${Math.round((Date.now() - start) / 1000)}s`, "answers", answers());
    }
  } else if (mode === "screen") {
    // First message only, to see whether the memory is opened before the first reply. One answer a person.
    const only = (process.env["TRIAL_ONLY"] ?? "h01,h02,h03,h04,h05,h06").split(",");
    for (const p of [...people.tuning, ...people.heldout].filter((q) => only.includes(q.id))) {
      const d = join(ROOT, `${variant}-screen`, p.id);
      if (!existsSync(join(d, "one.json"))) rmSync(d, { recursive: true, force: true });
      const t = await chat(d, variant, [p.turns[0]!], join(d, "one.json"), prompt);
      console.log(variant, "screen", p.id, t[0]!.tools.map((x) => x.name.replace(/^mcp__Counterparts_Memory__/, "")).join(",") || "(no tool)", "answers", answers());
    }
  } else if (mode === "seeded") {
    for (const p of people.heldout.filter((q) => q.wrong !== true)) {
      const d = join(ROOT, `${variant}-seeded`, p.id);
      if (!existsSync(join(d, "two.json"))) {
        gate(1);
        rmSync(d, { recursive: true, force: true });
        mkdirSync(d, { recursive: true });
        const call = (id: number, name: string, args: object): string => JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } });
        const r = spawnSync(process.execPath, [join(HERE, "server.ts")], { env: { ...cleanEnv(), TRIAL_DIR: d, TRIAL_VARIANT: "today", COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1" }, encoding: "utf8", input: `${call(1, "wake", {})}\n${call(2, "remember", { kind: "person", title: p.keep!.split(";")[0], text: `They told me: ${p.keep}.` })}\n` });
        if (!r.stdout.includes('\\"stored\\": true')) throw new Error(`seed failed ${p.id} ${r.stdout.slice(-400)} ${r.stderr.slice(-300)}`);
      }
      await chat(d, variant, [p.chat2!], join(d, "two.json"), prompt);
      console.log(variant, "seeded", p.id, "answers", answers());
    }
  }
}
if (import.meta.main) await main();
