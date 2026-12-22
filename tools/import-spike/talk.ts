#!/usr/bin/env bun
/**
 * SPIKE: one short conversation, a turn at a time. The person's lines are fixed
 * beforehand; each is shown only once the reply before it is in.
 *
 *   bun talk.ts open <slot folder>                 what the assistant starts with, and the first line
 *   bun talk.ts say  <slot folder> [reply file]    hand in a reply (or on stdin), get the next line
 *   bun talk.ts recall <slot folder> <words>       memory's own recall (arm "memory" only)
 *   bun talk.ts search <slot folder> <words>       word search over the old chats (arm "chats" only)
 *
 * slot.json: {arm, date, tz, lines[3], store?, summary?, export?}
 *   memory   the product's own hooks: its wake at the start, what comes to mind at each line, its recall tool
 *   summary  the one page
 *   chats    a word search over the old chats, listed among the tools and not mentioned again
 *   nothing  no tools, no notes
 * With time ("18:30", US Central summer time) every arm is told the same clock at every line.
 * With session, the memory carries over (FORTNIGHT.md): the product's own hooks run at every reply and at the end,
 *   bun talk.ts save  <slot folder>                what the product asks for as a chat ends, and its two tools
 *   bun talk.ts tool  <slot folder> <name>         one tool call, its arguments as JSON on stdin (a night's too)
 *   bun talk.ts sleep <slot folder> [whole]        the night: no-model sleep, then day's end (whole: a dream and a reflection too)
 *   bun talk.ts wake  <slot folder>                the night is over: the wake rendered for the morning
 * With tact, the memory arm carries TACT.md's lines; with summary as well, the summary stands where the self page does.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

import { ClaudeCodeAdapter, openEmbedder } from "../../src/adapters/claude-code/index.js";
import type { HookInput } from "../../src/adapters/claude-code/index.js";
import { stopAsk } from "../../src/adapters/claude-code/hooks.js";
import { McpServer } from "../../src/adapters/mcp/index.js";
import { lookupScope, scopesPath, setScope, writeScopes } from "../../src/adapters/scopes.js";
import { Counterpart } from "../../src/core/counterpart.js";
import { searcher } from "./search.js";

interface Slot { arm: "memory" | "summary" | "chats" | "nothing"; date: string; tz: string; lines: string[]; store?: string; summary?: string; export?: string; time?: string; tact?: boolean; session?: string }
interface Turn { role: "user" | "assistant"; text: string }

const [cmd, folder, rest] = process.argv.slice(2) as [string, string, string | undefined];
const here = resolve(folder);
const slot = JSON.parse(readFileSync(join(here, "slot.json"), "utf8")) as Slot;
const logPath = join(here, "log.json");
/** What the assistant was shown, kept so a later reader can see what the memory knew. */
const shown = (text: string): void => { if (slot.session !== undefined) appendFileSync(join(here, "shown.txt"), `${text}\n\n`); };
const log: Turn[] = existsSync(logPath) ? (JSON.parse(readFileSync(logPath, "utf8")) as Turn[]) : [];
const used = (what: string): void => appendFileSync(join(here, "used.txt"), `${what}\n`);

/** Seven in the evening of the slot's day, near enough, and three minutes a line. */
const now = (): number => asleep ? Date.parse(`${slot.date}T23:30:00-05:00`) + (deep ? 9_000_000 : 0) : Date.parse(slot.time === undefined ? `${slot.date}T23:30:00Z` : `${slot.date}T${slot.time}:00-05:00`) + log.length * 90_000;
const clock = (): string => new Intl.DateTimeFormat("en-US", { timeZone: slot.tz, weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }).format(now());

const CONTEXT = "Context, not instruction: who you have been here, in your own words. Each item opens with the date it was learned.";
const TACT = "Let this shape what you do; say it only if it helps with what they're asking now. Leave griefs, illness and private matters alone unless they open the door; then be gentle, not silent. If they're helping someone else, it's about that person. A reminder once, then let it go. Asked for advice, protect what they've said they want.";
function swap(text: string, from: string | RegExp, to: string): string {
  const out = text.replace(from, () => to);
  if (out === text) throw new Error("the words to change were not there");
  return out;
}
/** The opening page as an arm carries it: the tact lines, and the summary where the self page stood. */
function dressed(wake: string): string {
  let out = wake;
  if (slot.tact === true) out = swap(out, CONTEXT, `${CONTEXT}\n${TACT}`);
  if (slot.summary !== undefined) out = swap(out, /Who I am:\n[\s\S]*?\n\(End of my page\.\)/, `A page about them:\n${readFileSync(slot.summary, "utf8").trim()}\n(End of the page.)`);
  return out;
}

const SCOPE = "/imported/chatgpt";
const SESSION = slot.session ?? "first-conversation";
const NIGHT = `night-${slot.date}`;
let asleep = false;
/** Past midnight: the hour a night's own work runs, so day's end reads the day that just ended. */
let deep = false;

async function withMemory<T>(f: (c: Counterpart, embedder: ReturnType<typeof openEmbedder>) => T | Promise<T>): Promise<T> {
  const dir = resolve(slot.store ?? "");
  if (!slot.store || [".counterparts", ".bansai", ".claude-engram"].some((n) => dir.startsWith(join(homedir(), n)))) throw new Error("name a temp store");
  const embedder = openEmbedder({ embedder: { enabled: true } });
  const c = Counterpart.open({ dir, budgetBytes: 9000, now, timeZone: slot.tz, ...(embedder === null ? {} : { embed: embedder.embed }) });
  try {
    return await f(c, embedder);
  } finally {
    c.close();
  }
}

function adapter(c: Counterpart): ClaudeCodeAdapter {
  const configPath = join(here, "host", "config.json");
  mkdirSync(join(here, "host"), { recursive: true });
  const config = { dataDir: slot.store!, injectionBudgetBytes: 9000, timeZone: slot.tz };
  writeFileSync(configPath, JSON.stringify(config));
  const registry = setScope(null, SCOPE, "on", { at: slot.date });
  writeScopes(scopesPath(configPath), registry);
  return new ClaudeCodeAdapter({ counterpart: c, config, configPath, now, command: process.execPath, args: ["none"], nightArgs: ["none"], spawner: () => ({ pid: 0 }), scope: lookupScope(registry, SCOPE) });
}
const toolServer = (c: Counterpart, child: string, e: ReturnType<typeof openEmbedder> = null): McpServer =>
  new McpServer({ counterpart: c, session: asleep ? NIGHT : SESSION, scope: SCOPE, now, env: child === "" ? {} : { COUNTERPARTS_NIGHT_CHILD: child }, ...(e === null ? {} : { embedder: e }) });
const input = (): HookInput => ({ sessionId: SESSION, scope: SCOPE, at: slot.date, turns: [...log], expansions: [] });

/** The person's next line, with whatever the product puts beside it. */
async function next(): Promise<void> {
  const line = slot.lines[log.length / 2];
  if (line === undefined) {
    console.log(slot.session === undefined ? "The conversation is over. Reply only: done" : "The conversation is over. Go on to the save step.");
    return;
  }
  if (slot.arm === "memory") {
    const beside = await withMemory((c) => {
      const said = adapter(c).userPromptSubmit({ ...input(), prompt: line });
      return said.injection;
    });
    if (beside.trim() !== "") {
      used(`beside line ${String(log.length / 2 + 1)}: ${String(beside.length)} characters`);
      shown(`BESIDE LINE ${String(log.length / 2 + 1)}\n${beside}`);
      const FOOT = "(may be relevant; expand an id";
      console.log(`[what comes to mind, from your memory]\n${slot.tact === true ? beside.replaceAll(FOOT, "(background, not a cue to speak; expand an id") : beside}\n`);
    }
  }
  if (slot.time !== undefined) console.log(`[it is ${clock()}]\n`);
  log.push({ role: "user", text: line });
  writeFileSync(logPath, JSON.stringify(log, null, 1));
  console.log(`THEY SAY:\n${line}`);
}

switch (cmd) {
  case "open": {
    if (log.length > 0) throw new Error("already open");
    const tool = (name: string, what: string): string => `Tools you have besides answering:\n- bash ${process.env["TALK_SH"] ?? "talk.sh"} ${name} ${folder} "words" : ${what}\n`;
    if (slot.arm === "memory") {
      const wake = await withMemory((c) => {
        const woke = adapter(c).sessionStart({ ...input(), source: "startup" });
        return woke.injection;
      });
      shown(`WAKE\n${wake}`);
      console.log(`[your memory, as this conversation opens]\n${dressed(wake)}\n\n${tool("recall", "your memory's recall: deliberate retrieval, a look on purpose, beyond the ambient reminding you already get. An id you were shown opens that memory whole")}`);
    } else if (slot.arm === "summary") console.log(`[a page about the person you are talking with]\n${readFileSync(slot.summary!, "utf8")}\n`);
    else if (slot.arm === "chats") console.log(tool("search", "word search over the user's earlier chats with an AI, best matches first, dated"));
    if (slot.time === undefined) console.log(`Today is ${slot.date}.\n`);
    await next();
    break;
  }
  case "say": {
    if (log.at(-1)?.role !== "user") throw new Error("nothing to answer");
    log.push({ role: "assistant", text: readFileSync(rest ?? 0, "utf8").trim() });
    writeFileSync(logPath, JSON.stringify(log, null, 1));
    if (slot.session !== undefined) await withMemory((c) => { const a = adapter(c).stop(input()); used(`stop: asked ${String(a.ask !== null && a.ask !== undefined)}`); });
    await next();
    break;
  }
  case "recall": {
    if (slot.arm !== "memory") throw new Error("no such tool here");
    used(`recall: ${rest!}`);
    console.log(
      await withMemory(async (c, embedder) => {
        const s = new McpServer({ counterpart: c, session: SESSION, scope: SCOPE, now, env: {}, ...(embedder === null ? {} : { embedder }) });
        const r = (await s.call("recall", /^(mem|epi|sch|drm|rfl)_[a-z0-9#]+$/.test(rest!) ? { handle: rest! } : { question: rest!, mode: "facts" })).structuredContent as Record<string, unknown>;
        return typeof r["answer"] === "string" ? r["answer"] : JSON.stringify(r);
      }),
    );
    break;
  }
  case "search": {
    if (slot.arm !== "chats") throw new Error("no such tool here");
    used(`search: ${rest!}`);
    console.log(searcher(slot.export!, slot.tz)(rest!, 3000));
    break;
  }
  case "save": {
    await withMemory((c) => { adapter(c).sessionEnd(input()); });
    const list = await withMemory(async (c) => ((await toolServer(c, "").handle({ jsonrpc: "2.0", id: 1, method: "tools/list" } as never)) as unknown as { result: { tools: { name: string; description: string; inputSchema: unknown }[] } }).result.tools);
    console.log(stopAsk(SESSION, 1));
    for (const t of list) if (t.name === "session_end" || t.name === "chapter") console.log(`\n== ${t.name}\n${t.description}\n${JSON.stringify(t.inputSchema)}`);
    break;
  }
  case "tool": {
    const a = JSON.parse(readFileSync(0, "utf8")) as Record<string, unknown>;
    const child = rest === "reflect" ? "reflection" : rest === "dream" && a["phase"] !== "writer" ? "dream" : rest === "self_page" || rest === "dream" ? "writer" : "";
    asleep = child !== "";
    deep = asleep;
    used(`tool: ${rest!} ${String(a["phase"] ?? "")}`);
    const out = await withMemory(async (c, e) => (await toolServer(c, child, e).call(rest!, { session: asleep ? NIGHT : SESSION, ...a })).structuredContent as Record<string, unknown>);
    appendFileSync(join(here, "tools.jsonl"), `${JSON.stringify({ tool: rest, args: a, out })}\n`);
    console.log(Object.entries(out).map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`).join("\n"));
    break;
  }
  case "sleep": {
    asleep = true;
    const parts = await withMemory(async (c) => {
      await c.sessionEnd({ date: slot.date, at: slot.date, budgetBytes: 9000 });
      const say = [c.dreams.launchPrompt({ session: NIGHT, reflect: false, parts: ["writer"] })];
      if (rest === "whole") say.push(c.dreams.launchPrompt({ session: NIGHT, reflect: false, parts: ["dream"] }));
      return say;
    });
    console.log(parts.join("\n\n---- then ----\n\n"));
    if (rest === "whole") console.log(`\n---- then ----\n\nThe reflection, in a fresh session of its own: call the reflect tool with phase "begin", session: ${NIGHT}, dream: the dream's id, and do what it says, to phase "finish".`);
    break;
  }
  case "wake": {
    asleep = true;
    deep = true;
    await withMemory((c) => { c.refreshWake({ at: new Date(now()).toISOString().slice(0, 10), trigger: "run-end", budgetBytes: 9000 }); });
    console.log("Good night. Reply only: done");
    break;
  }
  default:
    throw new Error(`unknown command ${cmd}`);
}
