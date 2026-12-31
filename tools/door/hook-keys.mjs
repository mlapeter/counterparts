#!/usr/bin/env node
/**
 * THE FIELD NAMES CLAUDE CODE SENDS A HOOK (2026-12-22), captured from the
 * Claude Code installed here: top-level key names by event, never a value. It
 * is how the list in test/plugin-hook-command.test.ts is refreshed at a
 * release, and it exits 1 if any event is one our hooks would not answer
 * (`bin/hook.ts#fromClaudeCode`), or if an event we use was not seen.
 *
 * Real Claude Code, a HOME of its own, and a stand-in for the API on
 * 127.0.0.1 that answers one word: no login, no model, no plugin, no store.
 *
 * Usage: node tools/door/hook-keys.mjs <workdir outside the real home> [claude binary]
 */
import { spawn } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { homedir } from "node:os";
import { join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const SELF = fileURLToPath(import.meta.url);
if (process.argv[2] === "--hook") {
  const input = JSON.parse(readFileSync(0, "utf8"));
  appendFileSync(process.argv[3], `${JSON.stringify([input.hook_event_name, Object.keys(input)])}\n`);
  process.exit(0);
}

const OURS = ["SessionStart", "UserPromptSubmit", "Stop", "SessionEnd", "PreCompact"];
const EVENTS = [...OURS, "SubagentStop"];
if (process.argv[2] === undefined) throw new Error("usage: node tools/door/hook-keys.mjs <workdir outside the real home> [claude binary]");
const WORK = resolve(process.argv[2]);
if (`${WORK}${sep}`.startsWith(`${homedir()}${sep}`)) throw new Error("the workdir must be outside the real home");
const CLAUDE = process.argv[3] ?? "claude";
const project = join(WORK, "home", "project");
const out = join(WORK, "keys.jsonl");
rmSync(out, { force: true });
mkdirSync(join(project, ".claude"), { recursive: true });
const command = [process.execPath, SELF, "--hook", out].map((p, i) => (i === 2 ? p : `"${p}"`)).join(" ");
writeFileSync(join(project, ".claude", "settings.json"), JSON.stringify({ hooks: Object.fromEntries(EVENTS.map((e) => [e, [{ hooks: [{ type: "command", command }] }]])) }));

/** One word for every request; a subagent, once, for the prompt that asks for one. */
const api = http.createServer((q, s) => {
  let body = "";
  q.on("data", (d) => (body += d));
  q.on("end", () => {
    let r = {};
    try {
      r = JSON.parse(body);
    } catch {}
    const last = JSON.stringify(r.messages?.at(-1) ?? "");
    const agent = last.includes("START-ONE-AGENT") && !last.includes("tool_result") ? (r.tools ?? []).find((t) => t.name === "Agent" || t.name === "Task") : undefined;
    const block = agent === undefined ? { type: "text", text: "" } : { type: "tool_use", id: "toolu_1", name: agent.name, input: {} };
    const delta =
      agent === undefined
        ? { type: "text_delta", text: "ok" }
        : { type: "input_json_delta", partial_json: JSON.stringify({ description: "say ok", prompt: "say ok", subagent_type: "general-purpose", run_in_background: false }) };
    const message = { id: "msg_1", type: "message", role: "assistant", model: r.model, content: [], stop_reason: null, usage: { input_tokens: 10, output_tokens: 1 } };
    if (r.stream !== true) {
      s.setHeader("content-type", "application/json");
      return s.end(JSON.stringify(q.url.includes("count_tokens") ? { input_tokens: 10 } : { ...message, content: [{ type: "text", text: "ok" }], stop_reason: "end_turn" }));
    }
    s.setHeader("content-type", "text/event-stream");
    for (const e of [
      { type: "message_start", message },
      { type: "content_block_start", index: 0, content_block: block },
      { type: "content_block_delta", index: 0, delta },
      { type: "content_block_stop", index: 0 },
      { type: "message_delta", delta: { stop_reason: agent === undefined ? "end_turn" : "tool_use" }, usage: { output_tokens: 5 } },
      { type: "message_stop" },
    ])
      s.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
    s.end();
  });
});
await new Promise((ok) => api.listen(0, "127.0.0.1", ok));

const env = {
  PATH: process.env.PATH,
  HOME: join(WORK, "home"),
  USERPROFILE: join(WORK, "home"),
  ...(process.env.SystemRoot === undefined ? {} : { SystemRoot: process.env.SystemRoot }),
  ANTHROPIC_BASE_URL: `http://127.0.0.1:${api.address().port}`,
  ANTHROPIC_API_KEY: "not-a-key",
  DISABLE_AUTOUPDATER: "1",
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
};
const run = (...args) =>
  new Promise((ok) => {
    const p = spawn(CLAUDE, args, { cwd: project, env, stdio: ["ignore", "pipe", "ignore"], timeout: 60_000 });
    let text = "";
    p.stdout.on("data", (d) => (text += d));
    p.on("error", (err) => ok(String(err)));
    p.on("close", () => ok(text.trim()));
  });
const flags = ["--setting-sources", "project,local", "--strict-mcp-config"];
console.log(await run("--version"));
await run(...flags, "-p", "START-ONE-AGENT", "--allowedTools", "Agent,Task");
await run(...flags, "-p", "--continue", "/compact");
api.close();

const seen = {};
let lines = "";
try {
  lines = readFileSync(out, "utf8");
} catch {}
for (const line of lines.split("\n").filter(Boolean)) {
  const [event, keys] = JSON.parse(line);
  seen[event] = [...new Set([...(seen[event] ?? []), ...keys])].sort();
  if (keys.includes("conversation_id") && keys.includes("workspace_roots")) {
    console.log(`FAIL  ${event}: Claude Code sends both names now, so our hooks would not answer it (bin/hook.ts#fromClaudeCode)`);
    process.exitCode = 1;
  }
}
for (const event of EVENTS) {
  if (seen[event] !== undefined) console.log(`${event}: ${seen[event].join(" ")}`);
  else {
    console.log(`${OURS.includes(event) ? "FAIL " : "NOTE "} ${event}: not seen`);
    if (OURS.includes(event)) process.exitCode = 1;
  }
}
