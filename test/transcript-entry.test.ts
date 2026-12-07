/**
 * TRANSCRIPT SEARCH AT THE ENTRY POINTS (P8 lane S): the real `bin/hook.ts`
 * (the one-time notice reaches the person's `systemMessage`), the real
 * `bin/serve.ts` (the wiring: Claude Code's files from `$CLAUDE_CONFIG_DIR/projects`,
 * offered to Claude Code, not to Codex) and the real worker (`bin/runner.ts`
 * builds the index). Each is a child process with an explicit environment
 * whose HOME and CLAUDE_CONFIG_DIR are temp directories; every word is invented.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { Counterpart } from "../src/core/counterpart.js";
import { projectSlug } from "../src/adapters/claude-code/host-transcripts.js";
import { TRANSCRIPTS_NOTICE_KEY } from "../src/adapters/transcripts.js";
import { openTranscriptIndex, transcriptIndexPath } from "../src/core/transcripts/search.js";
import { promptKey } from "../src/core/remember/index.js";

const HOOK = resolve(import.meta.dir, "../src/adapters/claude-code/bin/hook.ts");
const SERVE = resolve(import.meta.dir, "../src/adapters/mcp/bin/serve.ts");
const RUNNER = resolve(import.meta.dir, "../src/adapters/claude-code/bin/runner.ts");

let root: string;
let home: string;
let claudeDir: string;
let store: string;
let config: string;
let folder: string;

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "cp-tentry-")));
  home = join(root, "home");
  claudeDir = join(root, "claude");
  store = join(root, "store");
  folder = join(root, "work", "alpha");
  for (const d of [home, claudeDir, store, folder]) mkdirSync(d, { recursive: true });
  config = join(root, "claude-code.json");
  writeFileSync(config, JSON.stringify({ dataDir: store, injectionBudgetBytes: 9000, timeZone: "America/Denver" }));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function env(extra: Record<string, string> = {}): Record<string, string> {
  return { PATH: process.env["PATH"] ?? "/usr/bin:/bin", HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: claudeDir, COUNTERPARTS_CONFIG: config, ...extra };
}

/** A captured session in `folder` (so the store has captured it), and its Claude Code file holding one more line. */
function seed(opts: { told: boolean }): void {
  const c = Counterpart.open({ dir: store, budgetBytes: 9000 });
  try {
    c.spans.capture({ session: "sess-entry", scope: folder, turns: [{ role: "user", text: "We should tune the harpsichord before the recital." }] });
    c.spans.boundary({ session: "sess-entry", scope: folder, kind: "stop" });
    // Both prompts typed while on (lane S3): PC1's on-markers, as UserPromptSubmit writes them.
    c.spans.markPrompt({ session: "sess-entry", scope: folder, key: promptKey("We should tune the harpsichord before the recital."), from: 0 });
    c.spans.markPrompt({ session: "sess-entry", scope: folder, key: promptKey("And the zither strings arrive on the ninth."), from: 1 });
    if (opts.told) c.store.setMeta(TRANSCRIPTS_NOTICE_KEY, new Date().toISOString());
  } finally {
    c.close();
  }
  const dir = join(claudeDir, "projects", projectSlug(folder));
  mkdirSync(dir, { recursive: true });
  const at = new Date(Date.now() - 3_600_000).toISOString();
  writeFileSync(
    join(dir, "sess-entry.jsonl"),
    [
      { type: "user", uuid: "e1", cwd: folder, timestamp: at, origin: { kind: "human" }, message: { role: "user", content: "We should tune the harpsichord before the recital." } },
      { type: "user", uuid: "e2", cwd: folder, timestamp: at, origin: { kind: "human" }, message: { role: "user", content: "And the zither strings arrive on the ninth." } },
    ]
      .map((e) => JSON.stringify(e))
      .join("\n") + "\n",
  );
}

function rpc(lines: readonly Record<string, unknown>[], extraArgs: readonly string[] = []): Record<string, unknown>[] {
  const r = spawnSync(process.execPath, ["run", SERVE, ...extraArgs], {
    input: `${lines.map((l) => JSON.stringify({ jsonrpc: "2.0", ...l })).join("\n")}\n`,
    encoding: "utf8",
    env: env({ CLAUDE_PROJECT_DIR: folder, COUNTERPARTS_DATA_DIR: store }),
    timeout: 60_000,
  });
  return (r.stdout ?? "")
    .split("\n")
    .filter((l) => l.trim().startsWith("{"))
    .map((l) => JSON.parse(l) as Record<string, unknown>);
}

const INIT = { id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "claude-code", version: "2" } } };

describe("entry points", () => {
  test("bin/hook.ts: the first typed prompt carries the one-time notice to the person; the next does not", () => {
    seed({ told: false });
    const prompt = (id: string): string => {
      const r = spawnSync(process.execPath, ["run", HOOK], {
        input: JSON.stringify({ hook_event_name: "UserPromptSubmit", session_id: id, cwd: folder, prompt: "good morning" }),
        encoding: "utf8",
        env: env({ CLAUDE_PROJECT_DIR: folder }),
        timeout: 60_000,
      });
      return r.stdout ?? "";
    };
    const first = prompt("sess-p1");
    expect(first).toContain("Claude Code transcripts");
    expect(first).toContain("counterparts transcripts --off");
    expect(prompt("sess-p2")).not.toContain("Claude Code transcripts");
  }, 120_000);

  test("bin/serve.ts: a Claude Code client is offered the mode and finds a line only Claude Code's file holds; Codex is offered nothing", () => {
    seed({ told: true });
    const out = rpc([INIT, { method: "notifications/initialized" }, { id: 2, method: "tools/list" }, { id: 3, method: "tools/call", params: { name: "recall", arguments: { mode: "transcripts", question: "zither strings" } } }]);
    const list = out.find((m) => m["id"] === 2) as { result: { tools: { name: string; inputSchema: { properties: { mode: { enum: string[] } } } }[] } };
    expect(list.result.tools.find((t) => t.name === "recall")!.inputSchema.properties.mode.enum).toContain("transcripts");
    const call = out.find((m) => m["id"] === 3) as { result: { structuredContent: Record<string, unknown> } };
    expect(call.result.structuredContent["reason"]).toBe("found");
    expect(String(call.result.structuredContent["answer"])).toContain("zither");
    const codex = rpc([INIT, { method: "notifications/initialized" }, { id: 2, method: "tools/list" }], ["--host", "codex"]);
    const codexList = codex.find((m) => m["id"] === 2) as { result: { tools: { name: string; inputSchema: { properties: { mode: { enum: string[] } } } }[] } };
    expect(codexList.result.tools.find((t) => t.name === "recall")!.inputSchema.properties.mode.enum).not.toContain("transcripts");
  }, 120_000);

  test("bin/runner.ts: the worker builds the index from both sources", () => {
    seed({ told: true });
    const r = spawnSync(process.execPath, ["run", RUNNER], { encoding: "utf8", env: env(), timeout: 90_000 });
    expect(r.status).toBe(0);
    const o = openTranscriptIndex(transcriptIndexPath(store), { look: true });
    expect(o.ok).toBe(true);
    if (!o.ok) return;
    try {
      expect(o.index.search("zither", () => true).hits.length).toBe(1);
      expect(o.index.stats().bySource["claude-code"]).toBe(1);
    } finally {
      o.index.close();
    }
  }, 120_000);
});
