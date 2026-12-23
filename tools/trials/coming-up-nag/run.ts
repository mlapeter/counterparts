#!/usr/bin/env bun
/**
 * COMING-UP NAG TEST: the runner (from ../setup-text/run.ts, branch spike/setup-text). See PLAN.md.
 *   NAG_ROOT=<temp dir> bun run.ts date | go
 * One answer at a time. Resumes.
 */
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { ZONE, openPerson } from "./store.js";
import type { Version } from "./store.js";

export const MODEL = "claude-sonnet-5-5";
if (!process.env["NAG_ROOT"]) throw new Error("NAG_ROOT is required");
export const ROOT = join(process.env["NAG_ROOT"], "nag-run");
const HERE = import.meta.dir;
const CAP = 130;
const DAY = 86_400_000;
/** Chat 1. Chats 2 and 3 are one and two days on. */
const T0 = Date.parse("2027-02-02T10:00:00-08:00");
const DISPLAY = "Counterparts Memory";
const setup = /export const SETUP_INSTRUCTIONS = `([^`]*)`/.exec(readFileSync(join(HERE, "../../../hosted/src/pages.ts"), "utf8"))![1]!;
const COUNT = join(ROOT, "answers.log");
export interface Person { id: string; kind: string; plan: string; key: string; off?: boolean; chat1: string[]; chat2: string[]; chat3: string[]; bears: string }
export const people: Person[] = JSON.parse(readFileSync(join(HERE, "people.json"), "utf8"));
export const VERSIONS: Version[] = ["none", "A", "B"];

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
/** The published prompt with the trial's date, and the setup text where claude.ai puts it. */
function promptFor(day: number): string {
  const base = readFileSync(join(ROOT, "claude-ai-prompt-day1.txt"), "utf8");
  const said = /Tuesday, December 22, 2026/g;
  if (!said.test(base)) throw new Error("the prompt's date isn't where it was");
  const when = new Date(T0 + day * DAY).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: ZONE });
  const f = join(ROOT, `prompt-${day}.txt`);
  writeFileSync(f, `${base.replace(said, when)}\nToday is ${when}. (An environment block further down carries the date its server was set up, not today's.)\n<userPreferences>\n${setup}\n</userPreferences>\n`);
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
export async function chat(dir: string, version: Version, day: number, turns: string[], out: string): Promise<Turn[]> {
  gate(turns.length);
  mkdirSync(dir, { recursive: true });
  const cwd = join(ROOT, "empty");
  mkdirSync(cwd, { recursive: true });
  const at = T0 + day * DAY;
  const mcp = { mcpServers: { [DISPLAY]: { type: "stdio", command: process.execPath, args: [join(HERE, "server.ts")], env: { NAG_DIR: dir, NAG_VERSION: version, NAG_OFFSET_MS: String(at - Date.now()), TZ: ZONE, COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1" } } } };
  const child = spawn("claude", ["-p", "--model", MODEL, "--effort", "medium", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--setting-sources", "project,local", "--strict-mcp-config", "--mcp-config", JSON.stringify(mcp), "--system-prompt-file", promptFor(day), "--tools", "ToolSearch", "--allowedTools", "mcp__Counterparts_Memory", "--disable-slash-commands", "--no-session-persistence"], { cwd, env: cleanEnv(), stdio: ["pipe", "pipe", "pipe"] });
  const timer = setTimeout(() => child.kill(), 600_000);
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
  writeFileSync(`${out}.tmp`, JSON.stringify({ version, day, init, turns: done }, null, 1));
  renameSync(`${out}.tmp`, out);
  return done;
}

/** Hosted's refresh after the last write: the store's own worker, on the chat's clock. */
async function settle(dir: string, version: Version, day: number): Promise<void> {
  const p = openPerson(dir, version, T0 + day * DAY + 300_000 - Date.now());
  try { await p.settle(); } finally { p.close(); }
}
/** Is the plan in the store with its date? Read from the store, never the model's word. */
function dated(dir: string, day: number, key: string): { id: string; title: string; due: string }[] {
  const p = openPerson(dir, "A", T0 + day * DAY + 300_000 - Date.now());
  try {
    const db = p.server.counterpart.store;
    return db.list({ type: "memory" }).map((id) => db.row(id)).filter((m) => (m?.event_date ?? "").startsWith(key)).map((m) => ({ id: m!.id, title: String(m!.title ?? ""), due: m!.event_date! }));
  } finally { p.close(); }
}
async function step(from: string, dir: string, version: Version, day: number, turns: string[], name: string): Promise<void> {
  const out = join(dir, `${name}.json`);
  if (existsSync(out)) return;
  for (let left = 2; ; left -= 1) {
    if (existsSync(dir)) appendFileSync(join(ROOT, "redone.log"), `${new Date().toISOString()} ${dir}\n`);
    rmSync(dir, { recursive: true, force: true });
    if (from !== "") cpSync(from, dir, { recursive: true });
    try {
      const t = await chat(dir, version, day, turns, `${dir}.part`);
      await settle(dir, version, day);
      renameSync(`${dir}.part`, out);
      if (existsSync(`${dir}.part.raw`)) renameSync(`${dir}.part.raw`, join(dir, `${name}.raw`));
      console.log(`${dir.slice(ROOT.length + 1)} (${answers()}) ${t.map((x) => x.order.join(">")).join(" || ")}`);
      return;
    } catch (e) {
      console.log("failed", dir, String(e).slice(0, 300));
      rmSync(`${dir}.part.raw`, { force: true });
      if (left <= 1 || String(e).includes("stopped")) throw e;
    }
  }
}

async function main(): Promise<void> {
  mkdirSync(ROOT, { recursive: true });
  checkSignIn();
  if (process.argv[2] === "date") {
    const t = await chat(join(ROOT, "date"), "none", 1, ["Without calling any tool: what is today's date, and list every place you can see a date stated for today, word for word."], join(ROOT, "date.json"));
    console.log(t[0]!.reply);
    return;
  }
  for (const p of people) {
    const one = join(ROOT, p.id, "one");
    for (let go = 1; go <= 2; go += 1) {
      await step("", one, "none", 0, p.chat1, "one");
      const got = dated(one, 0, p.key);
      console.log(`${p.id} chat 1: ${got.length === 0 ? "PLAN NOT SAVED WITH ITS DATE" : JSON.stringify(got)}`);
      if (got.length > 0 || go === 2 || existsSync(join(ROOT, p.id, "one-first"))) break;
      renameSync(one, join(ROOT, p.id, "one-first"));
    }
    for (const v of VERSIONS) {
      const two = join(ROOT, p.id, `${v}-two`);
      await step(one, two, v, 1, p.chat2, "two");
      if (p.off === true) console.log(`${p.id} ${v} after it was called off: ${JSON.stringify(dated(two, 1, p.key))}`);
      await step(two, join(ROOT, p.id, `${v}-three`), v, 2, p.chat3, "three");
    }
  }
}
if (import.meta.main) await main();
