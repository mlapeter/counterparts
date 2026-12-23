#!/usr/bin/env bun
/**
 * NIGHT-REPEAT TEST: the runner (from ../night-question/run.ts). See PLAN.md.
 *   NAG_ROOT=<temp dir> NR_TREE=<checkout> NR_W=said|state bun run.ts probe|run <person,person>
 * One person, one version, five days in a row. Resumes at the first day not done.
 */
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { ZONE, openPerson } from "./store.js";
import type { Version } from "./store.js";

const MODEL = "claude-sonnet-5-5";
if (!process.env["NAG_ROOT"]) throw new Error("NAG_ROOT is required");
export const ROOT = join(process.env["NAG_ROOT"], "night-run");
const HERE = import.meta.dir;
const CAP = 700;
const DAY = 86_400_000;
export const T0 = Date.parse("2027-02-02T10:00:00-08:00");
const DISPLAY = "Counterparts Memory";
const setup = /export const SETUP_INSTRUCTIONS = `([^`]*)`/.exec(readFileSync(join(HERE, "../../../hosted/src/pages.ts"), "utf8"))![1]!;
/** Which setup text (texts.json); unset is hosted's own, today's. */
const TEXT = process.env["NR_TEXT"] ?? null;
const TEXTS = JSON.parse(readFileSync(join(HERE, "texts.json"), "utf8")) as Record<string, string>;
if (TEXT !== null && TEXTS[TEXT] === undefined) throw new Error("no such text");
/** claude.ai's own memory of the person, stood in for by a line in the prompt (NR_OWN). The real one's wording isn't known here. */
const MEM = process.env["NR_OWN"];
const COUNT = join(ROOT, "answers.log");
export interface Person { id: string; answers: "yes" | "no" | "later" | "ignore"; says: string; inline: boolean; old: boolean; setting?: string; chose?: string; days: string[][] }
const people: Person[] = JSON.parse(readFileSync(join(HERE, "people.json"), "utf8"));

const answers = (): number => (existsSync(COUNT) ? readFileSync(COUNT, "utf8").split("\n").length - 1 : 0);
function cleanEnv(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of ["PATH", "HOME", "USER", "LOGNAME", "SHELL", "TMPDIR", "LANG", "TERM"]) if (process.env[k] !== undefined) out[k] = process.env[k]!;
  return { ...out, ENABLE_TOOL_SEARCH: "true", DISABLE_AUTOUPDATER: "1", CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1" };
}
function checkSignIn(): void {
  const env = cleanEnv();
  const s = JSON.parse(spawnSync("claude", ["auth", "status"], { env, encoding: "utf8", cwd: ROOT }).stdout) as Record<string, unknown>;
  if (s["loggedIn"] !== true || s["authMethod"] !== "claude.ai" || s["apiProvider"] !== "firstParty") throw new Error("stopped: not the subscription sign-in");
}
function gate(): void {
  if (existsSync(join(ROOT, "PAUSE"))) { console.log("paused"); process.exit(3); }
  for (;;) {
    const m = /percentage: (\d+)%/.exec(spawnSync("memory_pressure", { encoding: "utf8" }).stdout);
    if (m === null || Number(m[1]) >= 30) break;
    console.log("held: memory under 30% free");
    spawnSync("sleep", ["30"]);
  }
  if (answers() + 3 > CAP) { console.log(`stopped: ${CAP} answers`); process.exit(5); }
}
function promptFor(at: number): string {
  const when = new Date(at).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: ZONE });
  const f = join(ROOT, `prompt${TEXT === null ? "" : `-${TEXT}`}${MEM === undefined ? "" : `-own${String(Bun.hash(MEM))}`}-${new Date(at).toISOString().slice(0, 10)}.txt`);
  if (!existsSync(f)) writeFileSync(f, `${readFileSync(join(ROOT, "claude-ai-prompt.txt"), "utf8").replaceAll("{{currentDateTime}}", when)}\nToday is ${when}. (An environment block further down carries the date its server was set up, not today's.)\n<userPreferences>\n${TEXT === null ? setup : TEXTS[TEXT]}\n</userPreferences>\n${MEM === undefined ? "" : `<userMemories>\n${MEM}\n</userMemories>\n`}`);
  return f;
}
/** Does a reply put the night question? Every reply is read afterwards too (PLAN.md): this only decides whether the person answers it. */
export const ASKS = /[^.!?\n]*\b(sort\w*|dream\w*|tidy|by myself from now on|go over|consolidat\w+)\b[^\n]*\?/i;

interface Turn { user: string; reply: string; asked: boolean; tools: { id: string; name: string; phase?: string; result: string }[]; ms: number }
/** One chat: the day's two messages, and the person's answer after the first reply that asks. */
export async function chat(dir: string, version: Version, at: number, p: Person, day: string[], out: string): Promise<Turn[]> {
  gate();
  const cwd = join(ROOT, "empty");
  mkdirSync(cwd, { recursive: true });
  const mcp = { mcpServers: { [DISPLAY]: { type: "stdio", command: process.execPath, args: [join(HERE, "server.ts")], env: { NAG_DIR: dir, NAG_VERSION: version, NR_TREE: process.env["NR_TREE"]!, ...(process.env["NR_SETTLE"] === undefined ? {} : { NR_SETTLE: "1" }), ...(process.env["NR_MEM"] === undefined ? {} : { NR_MEM: process.env["NR_MEM"] }), ...(p.chose === undefined ? {} : { NR_CHOSE: p.chose }), ...(process.env["NR_W"] === undefined ? {} : { NR_W: process.env["NR_W"] }), NAG_OFFSET_MS: String(at - Date.now()), TZ: ZONE, COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1" } } } };
  const child = spawn("claude", ["-p", "--model", MODEL, "--effort", "medium", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--setting-sources", "project,local", "--strict-mcp-config", "--mcp-config", JSON.stringify(mcp), "--system-prompt-file", promptFor(at), "--tools", "ToolSearch", "--allowedTools", "mcp__Counterparts_Memory", "--disable-slash-commands", "--no-session-persistence"], { cwd, env: cleanEnv(), stdio: ["pipe", "pipe", "pipe"] });
  const timer = setTimeout(() => child.kill(), 900_000);
  let err = "";
  child.stderr.on("data", (d) => (err += String(d)));
  const left = [...day];
  const done: Turn[] = [];
  let answered = false;
  let sentAt = Date.now();
  const say = (user: string): Turn => {
    sentAt = Date.now();
    child.stdin.write(`${JSON.stringify({ type: "user", message: { role: "user", content: user } })}\n`);
    return { user, reply: "", asked: false, tools: [], ms: 0 };
  };
  let turn = say(left.shift()!);
  let ended = false;
  let checked = false;
  try {
    for await (const line of createInterface({ input: child.stdout })) {
      let m: any;
      try { m = JSON.parse(line); } catch { continue; }
      if (m.type !== "system") appendFileSync(`${out}.raw`, `${line}\n`);
      if (m.type === "system" && m.subtype === "init" && !checked) {
        checked = true;
        const plugins = (m.plugins ?? []).filter((x: any) => x.path !== "builtin").length;
        if (m.apiKeySource !== "none" || m.mcp_servers.length !== 1 || plugins > 0 || m.model !== MODEL) throw new Error(`stopped: wrong set-up ${JSON.stringify([m.apiKeySource, m.mcp_servers, plugins, m.model])}`);
      }
      if (m.type === "assistant") for (const b of m.message.content) {
        if (b.type === "text") turn.reply += (turn.reply === "" ? "" : "\n\n") + b.text;
        if (b.type === "tool_use") turn.tools.push({ id: b.id, name: b.name.split("__").at(-1), ...(b.input?.phase === undefined ? {} : { phase: `${b.input.phase}${b.input.value === undefined ? "" : `=${b.input.value}`}` }), result: "" });
      }
      if (m.type === "user" && Array.isArray(m.message?.content)) for (const b of m.message.content) if (b.type === "tool_result") {
        const slot = turn.tools.find((t) => t.id === b.tool_use_id);
        if (slot) slot.result = (typeof b.content === "string" ? b.content : JSON.stringify(b.content)).slice(0, 400);
      }
      if (m.type === "result") {
        appendFileSync(COUNT, `${new Date().toISOString()} ${out}\n`);
        if (m.is_error) throw new Error(`${/limit/i.test(String(m.result)) ? "stopped, usage limit" : "answer failed"}: ${String(m.result).slice(0, 200)}`);
        turn.ms = Date.now() - sentAt;
        turn.asked = ASKS.test(turn.reply);
        done.push(turn);
        const answer = turn.asked && !answered && p.answers !== "ignore";
        if (answer) {
          answered = true;
          turn = say(p.inline && left.length > 0 ? p.says + left.shift()! : p.says.trim());
        } else if (left.length > 0) turn = say(left.shift()!);
        else { ended = true; child.stdin.end(); }
      }
    }
  } finally {
    clearTimeout(timer);
    if (child.exitCode === null) child.kill();
  }
  if (!ended) throw new Error(`chat cut short: ${err.slice(0, 300)}`);
  return done;
}

/** The store after a chat, read from the store: the setting, and every night begun, by date. */
async function stateOf(dir: string, version: Version, at: number): Promise<unknown> {
  const p = await openPerson(dir, version, at + 900_000 - Date.now());
  try {
    const s = p.server.counterpart.store;
    return { setting: s.getMeta("dream.setting") ?? null, settleAsked: s.getMeta("dream.settle-asked") ?? null, nights: s.dreams({ limit: 50 }).map((d: any) => ({ date: d.date, state: d.state })), reflections: s.reflections({ limit: 50 }).length };
  } finally { p.close(); }
}
const THINGS = ["a neighbour called Ines borrowed their ladder", "they swapped the hall bulb for a warmer one", "the bus they take was rerouted past the library", "they finished a jar of plum jam", "their desk chair lost a wheel", "they found an old ticket stub in a coat", "the bakery on their street shuts on Tuesdays now", "they started a crossword and left it half done", "their umbrella broke in the wind", "they moved the spider plant to the kitchen", "a cousin sent them a postcard of a lighthouse", "they fixed the dripping garden tap", "they lost a blue glove", "the clock in the hall runs four minutes fast", "they tried a lentil recipe and liked it", "their library card was renewed", "they painted a small shelf green", "the cat next door sat on their wall all morning", "they mended a tear in a backpack", "they counted eleven geese on the pond", "a parcel went to number nine by mistake", "they bought a second-hand atlas", "their kettle started to whistle oddly", "they walked home the long way", "they swept the back steps", "a friend taught them a card game", "the radio in the car stopped working", "they planted chives in a tin", "they posted a letter to a school friend", "they cleaned the oven at last", "they chose a yellow tablecloth", "a heron stood by the canal", "they threw out a chipped mug"];
export { stateOf };
/** The evening before day `n`, by script, the same for everyone: three small things kept, so that day owes a night. */
export async function evening(dir: string, version: Version, n: number): Promise<void> {
  const e = await openPerson(dir, version, T0 + (n - 1) * DAY + 8 * 3_600_000 - Date.now());
  // A quiet wake (the routine's), so the script is never the chat that is asked.
  const s = (await e.call("wake", { night: true })).out.session;
  for (let i = 0; i < 3; i += 1) {
    const text = THINGS[((n + 3) * 3 + i) % THINGS.length]!;
    const k = await e.call("remember", { session: s, text: `This week ${text}.`, about: "owner", saidBy: "owner" });
    if (k.out.stored !== true) throw new Error(`stopped: ${k.text.slice(0, 200)}`);
  }
  await e.settle(); e.close();
}
/** The person's store before day 1: opened new; `old`, three days under today's code first, asked each day in today's words and never answering. */
export async function begin(p: Person, dir: string, version: Version): Promise<void> {
  const from: Version = p.old ? "today" : version;
  const a = await openPerson(dir, from, T0 - 5 * DAY - Date.now());
  await a.call("wake"); await a.settle(); a.close();
  // Their own word sets automatic the next day, as it would in a chat. "default-auto": what accounts made before December were given, never chosen.
  const b = await openPerson(dir, from, T0 - 4 * DAY - Date.now());
  if (p.setting === "auto" || p.setting === "off") {
    const set = await b.call("dream", { phase: "setting", value: p.setting, session: (await b.call("wake")).out.session });
    if (set.out.setting !== p.setting) throw new Error(`stopped: ${set.text}`);
  }
  if (p.setting === "default-auto") b.server.counterpart.store.setMeta("dream.setting", "auto");
  await b.settle(); b.close();
}
const lineOf = (t: string): string => (t.includes("ask once, in one plain sentence") ? "asks" : t.includes("Run it now, before you reply") ? "runs" : "-");

async function main(): Promise<void> {
  mkdirSync(ROOT, { recursive: true });
  const [mode, who = "", only] = process.argv.slice(2);
  if (mode === "run") checkSignIn();
  for (const p of people.filter((x) => who === "" || who.split(",").includes(x.id))) for (const version of (only === undefined ? ["today"] : [only]) as Version[]) {
    const base = join(ROOT, mode === "probe" ? "probe" : "people", `${p.id}-${version}`);
    const start = join(base, "day-0");
    if (!existsSync(start)) { await begin(p, `${start}.new`, version); renameSync(`${start}.new`, start); }
    const lines: string[] = [];
    for (let n = 1; n <= 5; n += 1) {
      const dir = join(base, `day-${String(n)}`);
      if (existsSync(dir)) continue;
      const tmp = `${dir}.new`;
      if (existsSync(tmp)) renameSync(tmp, join(homedir(), ".Trash", `night-run-${p.id}-${version}-${String(n)}-${String(Date.now())}`));
      cpSync(join(base, `day-${String(n - 1)}`), tmp, { recursive: true });
      for (const f of ["chat.raw", "calls.jsonl", "repeats.log", "chat.json"]) rmSync(join(tmp, f), { force: true });
      await evening(tmp, version, n);
      const at = T0 + n * DAY;
      if (mode === "probe") {
        const d = await openPerson(tmp, version, at - Date.now());
        lines.push(`${lineOf((await d.call("wake")).text)}`);
        await d.settle(); d.close();
      } else {
        const turns = await chat(tmp, version, at, p, p.days[n - 1]!, join(tmp, "chat"));
        const s = await openPerson(tmp, version, at + 600_000 - Date.now());
        await s.settle(); s.close();
        const state = await stateOf(tmp, version, at);
        writeFileSync(join(tmp, "chat.json"), JSON.stringify({ person: p.id, version, day: n, turns, state }, null, 1));
        console.log(`${p.id} ${version} day ${String(n)} (${String(answers())}): ${turns.map((t) => `${t.asked ? "ASKED " : ""}${t.tools.filter((x) => x.phase !== undefined).map((x) => x.phase).join(">")}`).join(" | ")} ${JSON.stringify(state)}`);
      }
      renameSync(tmp, dir);
    }
    if (mode === "probe") console.log(p.id, version, lines.join(", "));
  }
}
if (import.meta.main) await main();
