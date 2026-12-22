/**
 * SPIKE, NEVER MERGED: the whole of what a second computer needs. No store, no database, no memories on disk.
 *
 *   bun client.ts hook   Claude Code's hook command (event JSON on stdin). Always exits 0.
 *   bun client.ts mcp    Claude Code's tool server (stdio), handing each call to the same hosted memory.
 *
 * Settings: ~/.counterparts-thin/config.json {"url", "key"}. Everything sent is stripped of secrets here first.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";

import { redactSecrets } from "../../src/core/encode/secrets.js";

const DIR = join(process.env["HOME"] ?? homedir(), ".counterparts-thin");
/** Whole process, from its start: what each event may cost the person. */
const DEADLINE_MS: Readonly<Record<string, number>> = { SessionStart: 3_000, UserPromptSubmit: 1_500, Stop: 1_500, SessionEnd: 1_000 };
const TOOL_DEADLINE_MS = 10_000;
/** After this many failures in a row, don't even try for a while. */
const BREAK_AFTER = 2;
const BREAK_MS = 30_000;
const VERSION = 1;

interface Config {
  readonly url: string;
  readonly key: string;
  /** Off only in the trial, to show what folders alone do. */
  readonly sendProject?: boolean;
}

function readJson<T>(path: string): T | null {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch {
    return null;
  }
}

function writeJson(path: string, value: unknown): void {
  try {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    const tmp = `${path}.${String(process.pid)}`;
    writeFileSync(tmp, JSON.stringify(value), { mode: 0o600 });
    renameSync(tmp, path);
  } catch {
    /* state is a courtesy */
  }
}

function config(): Config | null {
  const c = readJson<Config>(join(DIR, "config.json"));
  if (c === null || typeof c.url !== "string" || typeof c.key !== "string") return null;
  return /^https:\/\//.test(c.url) || /^http:\/\/127\.0\.0\.1:/.test(c.url) ? c : null;
}

/**
 * WHICH PROJECT, the same on every computer: a hash of the git remote (its sign-in part, `.git` and case dropped) and
 * the folder inside the repo. The name itself isn't sent. A guessable name can still be guessed from its hash.
 */
export function projectId(folder: string): string | undefined {
  for (let at = folder; ; at = dirname(at)) {
    const git = join(at, ".git");
    if (existsSync(git)) {
      try {
        let dir = git;
        if (!statSync(git).isDirectory()) {
          const own = resolve(at, /^gitdir: (.+)$/m.exec(readFileSync(git, "utf8"))![1]!.trim());
          dir = resolve(own, readFileSync(join(own, "commondir"), "utf8").trim());
        }
        const url = /\[remote "origin"\][^[]*?^\s*url\s*=\s*(\S+)/m.exec(readFileSync(join(dir, "config"), "utf8"))?.[1];
        if (url === undefined) return undefined;
        const plain = url.replace(/^[a-z+]+:\/\//i, "").replace(/^[^@/]*@/, "").replace(/^([^/:]+):(?!\d+\/)/, "$1/").replace(/\/+$/, "").replace(/\.git$/, "").toLowerCase();
        return createHash("sha256").update(`${plain}\n${relative(at, folder)}`).digest("hex").slice(0, 40);
      } catch {
        return undefined;
      }
    }
    if (dirname(at) === at) return undefined;
  }
}

function clean(value: unknown): unknown {
  if (typeof value === "string") return redactSecrets(value);
  if (Array.isArray(value)) return value.map(clean);
  if (value !== null && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, clean(v)]));
  return value;
}

type Answer = { ok: true; body: Record<string, unknown> } | { ok: false; why: "key" | "down" };

/** One POST. Anything but this door's own JSON, whole and in time, is "down". Never follows a redirect with the key. */
async function call(c: Config, path: string, body: Record<string, unknown>, ms: number): Promise<Answer> {
  try {
    const res = await fetch(`${c.url.replace(/\/+$/, "")}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${c.key}` },
      body: JSON.stringify({ v: VERSION, budgetMs: ms, ...(clean(body) as Record<string, unknown>) }),
      redirect: "error",
      signal: AbortSignal.timeout(Math.max(1, ms)),
    });
    const got = (await res.json()) as Record<string, unknown>;
    if (got === null || typeof got !== "object" || got["v"] !== VERSION) return { ok: false, why: "down" };
    if (res.status === 200) return { ok: true, body: got };
    return { ok: false, why: res.status === 401 ? "key" : "down" };
  } catch {
    return { ok: false, why: "down" };
  }
}

const BREAKER = join(DIR, "state", "breaker.json");
const skipping = (): boolean => (readJson<{ until?: number }>(BREAKER)?.until ?? 0) > Date.now();
function noted(ok: boolean): void {
  const b = readJson<{ fails?: number }>(BREAKER);
  if (ok) {
    if (b !== null && (b.fails ?? 0) > 0) writeJson(BREAKER, { fails: 0 });
    return;
  }
  const fails = (b?.fails ?? 0) + 1;
  writeJson(BREAKER, { fails, ...(fails >= BREAK_AFTER ? { until: Date.now() + BREAK_MS } : {}) });
}

const context = (event: string, text: string): string => JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: text } });

/** Typed turns and bytes of talk, for the pacing of the ask to save. Two numbers leave; the words don't. */
async function substance(path: unknown): Promise<{ typed: number; bytes: number }> {
  if (typeof path !== "string") return { typed: 0, bytes: 0 };
  const { readTranscript } = await import("../../src/adapters/claude-code/transcript.js");
  let typed = 0;
  let bytes = 0;
  let last: number | undefined;
  for (const t of readTranscript(path).turns) {
    if ((t.source ?? "conversation") !== "conversation") continue;
    bytes += Buffer.byteLength(t.text, "utf8");
    if (t.role !== "user" || (t.entry !== undefined && t.entry === last)) continue;
    last = t.entry;
    typed += 1;
  }
  return { typed, bytes };
}

async function hook(): Promise<void> {
  const p = JSON.parse(await Bun.stdin.text()) as Record<string, unknown>;
  const event = String(p["hook_event_name"]);
  const whole = DEADLINE_MS[event];
  const c = config();
  const session = String(p["session_id"] ?? "");
  if (whole === undefined || c === null || !/^[A-Za-z0-9_-]{1,128}$/.test(session)) return;
  // The last word on time: whatever the network, the parser or the disk is doing, this process is gone by then.
  const left = whole - process.uptime() * 1_000;
  setTimeout(() => {
    noted(false);
    process.exit(0);
  }, left).unref();
  if (skipping()) return;
  const mine = join(DIR, "state", `${session}.json`);
  const state = readJson<{ got?: string; folder?: string }>(mine) ?? {};
  // The session's folder is where it started, whatever the shell has moved to since.
  let folder = state.folder ?? process.env["CLAUDE_PROJECT_DIR"] ?? String(p["cwd"] ?? process.cwd());
  try {
    folder = realpathSync(folder);
  } catch {
    /* as given */
  }
  const project = c.sendProject === false ? undefined : projectId(folder);
  const talk = event === "Stop" ? await substance(p["transcript_path"]) : {};
  const out = await call(
    c,
    "/thin/hook",
    {
      event,
      session,
      folder,
      ...(project === undefined ? {} : { project }),
      ...(typeof p["source"] === "string" ? { source: p["source"] } : {}),
      ...(event === "UserPromptSubmit" ? { prompt: String(p["prompt"] ?? "").slice(0, 100_000), got: state.got ?? null } : {}),
      ...(p["stop_hook_active"] === true ? { reFired: true } : {}),
      ...(process.env["CLAUDE_CODE_ENTRYPOINT"] === undefined ? {} : { entrypoint: process.env["CLAUDE_CODE_ENTRYPOINT"] }),
      ...talk,
    },
    left - 60,
  );
  if (!out.ok) {
    if (out.why === "down") noted(false);
    if (event === "SessionStart") {
      const why = out.why === "key" ? "This computer's key isn't accepted any more; the person can make a new one on their account page." : "The memory server can't be reached right now; memories come back by themselves when it can.";
      process.stdout.write(context(event, `Counterparts: no memory at this session's start. ${why}`));
    }
    return;
  }
  noted(true);
  const turn = out.body["turn"];
  if (typeof turn === "string" || state.folder === undefined) writeJson(mine, { folder, ...(typeof turn === "string" ? { got: turn } : {}) });
  if (typeof out.body["stdout"] === "string") process.stdout.write(out.body["stdout"]);
}

async function mcp(): Promise<void> {
  const c = config();
  let folder = process.env["CLAUDE_PROJECT_DIR"] ?? process.cwd();
  try {
    folder = realpathSync(folder);
  } catch {
    /* as given */
  }
  const project = c === null || c.sendProject === false ? undefined : projectId(folder);
  const toolsFile = join(DIR, "state", "tools.json");
  const say = (id: unknown, rest: Record<string, unknown>): void => void process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id, ...rest })}\n`);
  const one = async (line: string): Promise<void> => {
    let request: { id?: unknown; method?: string; params?: Record<string, unknown> };
    try {
      request = JSON.parse(line) as typeof request;
    } catch {
      return;
    }
    if (request.id === undefined) return;
    // Answered here, so a server that is down at launch doesn't cost the session its tools.
    if (request.method === "initialize") {
      return say(request.id, { result: { protocolVersion: String(request.params?.["protocolVersion"] ?? "2025-06-18"), capabilities: { tools: { listChanged: false } }, serverInfo: { name: "counterparts", version: "spike" } } });
    }
    const out: Answer = c === null ? { ok: false, why: "key" } : await call(c, "/thin/mcp", { folder, ...(project === undefined ? {} : { project }), request }, TOOL_DEADLINE_MS);
    const response = out.ok ? (out.body["response"] as Record<string, unknown> | null) : null;
    if (response !== null) {
      if (request.method === "tools/list") writeJson(toolsFile, response["result"]);
      process.stdout.write(`${JSON.stringify({ ...response, id: request.id })}\n`);
      return;
    }
    if (request.method === "tools/list") return say(request.id, { result: readJson(toolsFile) ?? { tools: [] } });
    const why = !out.ok && out.why === "key" ? "this computer's key isn't accepted" : "the memory server can't be reached right now";
    say(request.id, { result: { isError: true, content: [{ type: "text", text: `Not done: ${why}. A save may or may not have landed; sending the same words again later is safe. Carry on without it for now.` }] } });
  };
  let queue = Promise.resolve();
  for await (const line of console) queue = queue.then(() => one(line));
  await queue;
}

if (import.meta.main) {
  try {
    if (process.argv[2] === "mcp") await mcp();
    else await hook();
  } catch {
    /* never the person's problem */
  }
  process.exit(0);
}
