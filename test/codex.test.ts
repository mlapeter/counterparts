/**
 * CX2 — THE CODEX HOST (2026-11-09): the hooks, the MCP door, connect and
 * doctor, and Mike's two addenda (a Codex `me` is the model's own note; a Codex
 * that Claude Code started stands down).
 *
 * Hermetic: every test makes a temp root with its own HOME, CODEX_HOME,
 * configuration and store, and removes it. `COUNTERPARTS_REQUIRE_EXPLICIT_DIR=1`
 * throughout. The rollout fixture copies the SHAPE of the 11-09 probe's
 * transcript (record types, roles, provenance metadata) with invented words.
 * No real `~/.codex`, `~/.claude` or store is named.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { Database as ObsDatabase } from "bun:sqlite";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { BINARY_CONNECT_REFUSAL, CODEX_BINARY_CONNECT_REFUSAL, EXIT, run } from "../src/adapters/cli/index.js";
import type { Io } from "../src/adapters/cli/index.js";
import { runCodexHook } from "../src/adapters/codex/bin/hook.js";
import { codexFindings } from "../src/adapters/codex/doctor.js";
import { codexDelivery } from "../src/adapters/codex/envelope.js";
import { CODEX_STOP_OPENER, parseCodexTranscript } from "../src/adapters/codex/transcript.js";
import { NOTICING_META_PREFIX } from "../src/adapters/claude-code/noticing.js";
import { NOTICE_OPENER } from "../src/adapters/claude-code/transcript.js";
import { CODEX_AGENTS_BEGIN, CODEX_AGENTS_END, mergeCodexAgents, mergeCodexHooks, ourPositions, stateKey, tomlProblem } from "../src/adapters/codex/wire.js";
import { CODEX_AGENTS_TEXT, CODEX_STOP_OPENER_WORDS, codexStandDown, codexStopAsk } from "../src/adapters/codex/words.js";
import { CODEX_HOST } from "../src/adapters/hosts.js";
import { openServer } from "../src/adapters/mcp/index.js";
import { CODEX_INSTRUCTIONS } from "../src/adapters/mcp/server.js";
import { launchOptions } from "../src/adapters/mcp/bin/serve.js";
import { readScopes, setScope, writeScopes } from "../src/adapters/scopes.js";
import { canonicalScope, readSession } from "../src/adapters/sessions.js";
import type { Spawner } from "../src/adapters/spawn.js";
import { Counterpart } from "../src/core/counterpart.js";
import { aboutMe, selfRelevantFeeling } from "../src/core/sleep/index.js";
import { feelingWeeks } from "../src/core/dream/feeling-weeks.js";
import { wireCodex } from "../src/adapters/cli/codex.js";
import { storyHeadStart } from "../src/core/self/stories.js";
import { isStoreError } from "../src/core/store/index.js";
import { readerSelfOfRow, readerUsOfRow } from "../src/core/reader-note.js";
import { WAKE_SHAPE_KEY } from "../src/core/counterpart-wake-shape.js";
import { strength } from "../src/core/physics/index.js";
import { runCycle } from "../src/core/sleep/index.js";
import { settle, supersede } from "../src/core/reconsolidation.js";
import { DREAM_CARRIED_EVENT, DREAM_TUNABLES } from "../src/core/dream/index.js";

const MODEL = "gpt-test-9";
const HOOK = resolve(import.meta.dir, "../src/adapters/codex/bin/hook.ts");

let root: string;
let home: string;
let codexHome: string;
let cfg: string;
let store: string;
let project: string;
let spawned: number;

const spawner: Spawner = () => {
  spawned += 1;
  return { pid: 4242 };
};

function env(extra: Record<string, string> = {}): Record<string, string> {
  return {
    PATH: "/usr/bin:/bin",
    HOME: home,
    CODEX_HOME: codexHome,
    COUNTERPARTS_CONFIG: cfg,
    COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1",
    ...extra,
  };
}

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "counterparts-codex-")));
  home = join(root, "home");
  codexHome = join(root, "codex");
  project = join(root, "project");
  store = join(root, "cp", "store");
  cfg = join(root, "cp", "claude-code.json");
  for (const d of [home, codexHome, project, join(root, "cp")]) mkdirSync(d, { recursive: true });
  writeFileSync(cfg, JSON.stringify({ dataDir: store, injectionBudgetBytes: 9_000, embedder: { enabled: false } }));
  Counterpart.open({ dir: store }).close();
  spawned = 0;
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

// ── the fixture: a rollout shaped like the 11-09 probe's ───────────────────

type Line = Record<string, unknown>;
const at = (n: number): string => new Date(Date.UTC(2026, 10, 9, 22, 45, n)).toISOString();

function msg(role: string, text: string, kinds: string[], prov: Record<string, unknown> | null, n: number): Line {
  return {
    timestamp: at(n),
    type: "response_item",
    payload: {
      type: "message",
      id: `msg_${String(n)}`,
      role,
      ...(role === "assistant" ? { status: "completed", phase: "final_answer" } : {}),
      internal_chat_message_metadata_passthrough: {
        turn_id: "turn-1",
        content_item_kinds: kinds,
        ...(prov === null ? {} : { content_item_metadata: [{ provenance: prov }] }),
      },
      content: [{ type: role === "assistant" ? "output_text" : "input_text", text }],
    },
  };
}

function rolloutLines(sessionId: string, exchanges: readonly [string, string][], opts: { originator?: string; ask?: boolean } = {}): Line[] {
  let n = 0;
  const lines: Line[] = [
    { timestamp: at(n++), type: "session_meta", payload: { session_id: sessionId, id: sessionId, originator: opts.originator ?? "codex-tui", source: "vscode", cli_version: "0.167.0", model: null, cwd: project } },
    { timestamp: at(n++), type: "event_msg", payload: { type: "task_started", turn_id: "turn-1" } },
    msg("developer", "You are Codex, a coding agent. (invented harness text)", ["model.base_instructions"], { type: "harness", hook: false }, n++),
    msg("user", "<environment_context><cwd>/somewhere</cwd></environment_context>", ["environments.environment_context"], { type: "harness", hook: false }, n++),
    { timestamp: at(n++), type: "world_state", payload: { full: true, state: {} } },
    { timestamp: at(n++), type: "turn_context", payload: { turn_id: "turn-1", model: MODEL, cwd: project } },
    msg("developer", "WAKE: the shared memory, as the hook injected it", ["hooks.additional_context"], { type: "harness", hook: true }, n++),
  ];
  for (const [said, answered] of exchanges) {
    lines.push(msg("user", said, ["user.text"], { type: "user" }, n++));
    lines.push(msg("developer", "RECALL: what came to mind", ["hooks.additional_context"], { type: "harness", hook: true }, n++));
    lines.push(msg("assistant", answered, ["unknown"], null, n++));
    lines.push({ timestamp: at(n++), type: "token_usage_record", payload: { turn_id: "turn-1" } });
  }
  if (opts.ask === true) {
    lines.push(msg("user", `<hook_prompt hook_run_id="stop:1">${CODEX_STOP_OPENER} 1) hand back …</hook_prompt>`, ["unknown"], { type: "harness", hook: true }, n++));
    lines.push(msg("assistant", "Done.", ["unknown"], null, n++));
  }
  lines.push({ timestamp: at(n++), type: "event_msg", payload: { type: "task_complete", turn_id: "turn-1" } });
  return lines;
}

function writeRollout(sessionId: string, lines: readonly Line[]): string {
  const dir = join(codexHome, "sessions", "2026", "11", "09");
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `rollout-2026-11-09T15-45-14-${sessionId}.jsonl`);
  writeFileSync(path, `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
  return path;
}

const EXCHANGES: [string, string][] = [
  ["Let's rename the parser module to tokenizer.", "Renamed; the imports are updated."],
  ["Run the lint step on the tokenizer.", "Lint passes with two warnings."],
  ["Fix the two warnings please.", "Both fixed: an unused import and a shadowed name."],
  ["Write a short note on why we renamed it.", "The parser only ever tokenized; the new name says what it does."],
  ["Add a changelog line for the rename.", "Added under Unreleased."],
  ["Bump the minor version too.", "Bumped to the next minor."],
  ["Run the full tokenizer tests once more.", "All green."],
];

async function hook(payload: Record<string, unknown>, extraEnv: Record<string, string> = {}): Promise<{ outcome: string; stdout: string; stderr: string }> {
  let stdout = "";
  let stderr = "";
  const r = await runCodexHook(payload, env(extraEnv) as NodeJS.ProcessEnv, [], { stdout: (s) => (stdout += s), stderr: (s) => (stderr += s) }, spawner);
  return { outcome: r.outcome, stdout, stderr };
}

const base = (event: string, sessionId: string, transcript: string | null, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  session_id: sessionId,
  ...(transcript === null ? {} : { transcript_path: transcript }),
  cwd: project,
  hook_event_name: event,
  model: MODEL,
  permission_mode: "default",
  ...extra,
});

function consoleWith(): { io: Io; out: string[]; err: string[] } {
  const out: string[] = [];
  const err: string[] = [];
  return { io: { out: (l) => out.push(l), err: (l) => err.push(l) }, out, err };
}

// ── the transcript ──────────────────────────────────────────────────────────

describe("the rollout reader", () => {
  test("conversation in, Codex's own text out: developer messages and harness blocks are not turns, our ask comes home as ritual", () => {
    const raw = rolloutLines("s-read", EXCHANGES.slice(0, 2), { ask: true }).map((l) => JSON.stringify(l)).join("\n");
    const t = parseCodexTranscript(`${raw}\nnot json\n`);
    expect(t.model).toBe(MODEL);
    expect(t.originator).toBe("codex-tui");
    expect(t.corrupt).toBe(1);
    const roles = t.turns.map((x) => `${x.role}:${x.source}`);
    expect(roles).toEqual(["user:conversation", "assistant:conversation", "user:conversation", "assistant:conversation", "user:ritual", "assistant:conversation"]);
    expect(t.turns.some((x) => x.text.includes("WAKE") || x.text.includes("RECALL") || x.text.includes("environment_context"))).toBe(false);
    expect(CODEX_STOP_OPENER_WORDS).toBe(CODEX_STOP_OPENER);
  });
});

// ── the four hooks, through the entry ─────────────────────────────────────

describe("COUNTERPARTS_OBSERVER in the hook's environment (2026-12-31)", () => {
  /** Every file under the store but SQLite's own side files, with each database's rows counted per table: what a session would move. */
  function shape(): string {
    const lines: string[] = [];
    const walk = (path: string, rel: string): void => {
      for (const name of readdirSync(path).sort()) {
        const full = join(path, name);
        const at = rel === "" ? name : `${rel}/${name}`;
        if (/-(wal|shm)$/.test(name)) continue;
        if (existsSync(full) && readdirSafe(full) !== null) walk(full, at);
        else if (name.endsWith(".sqlite")) {
          const db = new ObsDatabase(full, { readonly: true });
          try {
            for (const t of db.query("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]) {
              try {
                lines.push(`${at}#${t.name}: ${String((db.query(`SELECT COUNT(*) AS n FROM "${t.name}"`).get() as { n: number }).n)}`);
              } catch {
                /* a virtual table this handle cannot read */
              }
            }
          } finally {
            db.close();
          }
        } else lines.push(`${at}: ${String(readFileSync(full).length)}`);
      }
    };
    walk(store, "");
    return lines.join("\n");
  }
  const readdirSafe = (path: string): string[] | null => {
    try {
      return readdirSync(path);
    } catch {
      return null;
    }
  };

  /** A whole Codex session through the entry, with this in its injected environment. */
  async function session(id: string, extra: Record<string, string>): Promise<string> {
    const rollout = writeRollout(id, rolloutLines(id, EXCHANGES));
    let stderr = "";
    stderr += (await hook(base("SessionStart", id, rollout, { source: "startup" }), extra)).stderr;
    stderr += (await hook(base("UserPromptSubmit", id, rollout, { prompt: "Run the lint step on the tokenizer.", turn_id: "t1" }), extra)).stderr;
    stderr += (await hook(base("Stop", id, rollout, { stop_hook_active: false }), extra)).stderr;
    return stderr;
  }

  test("set: the session leaves the store as it was and starts no worker; the same session without it does not", async () => {
    await hook(base("SessionStart", "cx-earlier", null, { source: "startup" }));
    const before = shape();
    spawned = 0;
    await session("cx-observer", { COUNTERPARTS_OBSERVER: "1" });
    expect(shape()).toBe(before);
    expect(spawned).toBe(0);
    expect(readSession(store, "cx-observer")).toBeNull();
    // The control: the same events, and the store has moved.
    await session("cx-ordinary", {});
    expect(shape()).not.toBe(before);
    expect(readSession(store, "cx-ordinary")).not.toBeNull();
  });

  test("a value nobody can read: observer, and one line on the hook's stderr each time", async () => {
    await hook(base("SessionStart", "cx-earlier", null, { source: "startup" }));
    const before = shape();
    const stderr = await session("cx-junk", { COUNTERPARTS_OBSERVER: "maybe" });
    expect(shape()).toBe(before);
    expect(stderr).toContain("COUNTERPARTS_OBSERVER is set to 'maybe'");
    expect(stderr).toContain("standing down to observer stance");
  });
});

describe("the hooks", () => {
  test("SessionStart wakes with the identity frame, and the session is Codex's", async () => {
    const r = await hook(base("SessionStart", "cx-wake", null, { source: "startup" }));
    expect(r.outcome).not.toBe("config-refused");
    const out = JSON.parse(r.stdout) as { hookSpecificOutput: { hookEventName: string; additionalContext: string } };
    expect(out.hookSpecificOutput.hookEventName).toBe("SessionStart");
    const ctx = out.hookSpecificOutput.additionalContext;
    expect(ctx.startsWith("[Counterparts in Codex]")).toBe(true);
    expect(ctx).toContain(`read here by you, ${MODEL} in Codex`);
    expect(ctx).toContain("You are not that counterpart: its self page is shown for history, not yours to speak as, and \"I\" and \"me\" in what follows are the counterpart.");
    expect(ctx).toContain(`write as yourself (${MODEL} in Codex)`);
    const rec = readSession(store, "cx-wake");
    expect(rec?.host).toBe(CODEX_HOST);
    expect(rec?.model).toBe(MODEL);
  });

  test("the real entry, as a process: SessionStart prints one JSON object Codex reads, and exits 0", () => {
    const r = spawnSync(process.execPath, ["run", HOOK], {
      input: JSON.stringify(base("SessionStart", "cx-proc", null, { source: "startup" })),
      encoding: "utf8",
      env: { ...env(), BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0" },
      timeout: 60_000,
    });
    expect(r.status).toBe(0);
    const out = JSON.parse(r.stdout) as { hookSpecificOutput: { additionalContext: string } };
    expect(out.hookSpecificOutput.additionalContext).toContain("[Counterparts in Codex]");
  });

  test("UserPromptSubmit recalls a memory the prompt names", async () => {
    const s = openServer({ dir: store, scope: canonicalScope(project) });
    let id: string;
    try {
      id = (await s.call("remember", { text: "The heronfeather build flag turns on the slow path." })).structuredContent["id"] as string;
    } finally {
      s.counterpart.close();
    }
    await hook(base("SessionStart", "cx-recall", null, { source: "startup" }));
    const r = await hook(base("UserPromptSubmit", "cx-recall", null, { prompt: "what does heronfeather do?", turn_id: "t1" }));
    const out = JSON.parse(r.stdout) as { hookSpecificOutput: { hookEventName: string; additionalContext: string } };
    expect(out.hookSpecificOutput.hookEventName).toBe("UserPromptSubmit");
    expect(out.hookSpecificOutput.additionalContext).toContain(id);
  });

  test("Stop captures every turn through the cursor, asks in the model's own voice, and the re-fire asks nothing", async () => {
    const sid = "cx-stop";
    const scope = canonicalScope(project);
    await hook(base("SessionStart", sid, null, { source: "startup" }));
    const path = writeRollout(sid, rolloutLines(sid, EXCHANGES.slice(0, 1)));
    await hook(base("Stop", sid, path, { stop_hook_active: false, turn_id: "t1", last_assistant_message: "x" }));
    const c1 = Counterpart.open({ dir: store, observer: true });
    const first = c1.spans.cursor(scope, sid);
    c1.close();
    expect(first).toBeGreaterThan(0);

    writeRollout(sid, rolloutLines(sid, EXCHANGES, {}));
    const r = await hook(base("Stop", sid, path, { stop_hook_active: false, turn_id: "t2", last_assistant_message: "x" }));
    const c2 = Counterpart.open({ dir: store, observer: true });
    const second = c2.spans.cursor(scope, sid);
    const texts = c2.spans.spans(scope).filter((x) => x.session === sid).map((x) => x.text).join("\n");
    c2.close();
    expect(second).toBeGreaterThan(first);
    expect(texts).toContain("tokenizer");
    expect(texts).not.toContain("WAKE");
    expect(spawned).toBeGreaterThan(0);
    // The ask: Codex's measured shape, the session named, the model's own voice.
    const ask = JSON.parse(r.stdout) as { decision: string; reason: string };
    expect(ask.decision).toBe("block");
    expect(ask.reason).toContain(`session_end tool, session: ${sid}`);
    expect(ask.reason).toContain(`Write as yourself, ${MODEL} in Codex, not as the counterpart`);
    expect(ask.reason).toContain(`as ${MODEL} in Codex`);
    // The re-fire, with our ask now in the transcript as a hook prompt: nothing out, and the ask is not captured.
    writeRollout(sid, rolloutLines(sid, EXCHANGES, { ask: true }));
    const again = await hook(base("Stop", sid, path, { stop_hook_active: true, turn_id: "t2", last_assistant_message: "Done." }));
    expect(again.stdout).toBe("");
    const c3 = Counterpart.open({ dir: store, observer: true });
    const all = c3.spans.spans(scope).filter((x) => x.session === sid).map((x) => x.text).join("\n");
    c3.close();
    expect(all).not.toContain(CODEX_STOP_OPENER);
  });

  test("noticing (Claude Code only, 2026-11-26) never reaches Codex: reads and sends in a rollout, no line, no row", async () => {
    const sid = "cx-noticing";
    await hook(base("SessionStart", sid, null, { source: "startup" }));
    const lines = rolloutLines(sid, EXCHANGES.slice(0, 2));
    const fn = (name: string, args: Record<string, unknown>, n: number): Line => ({
      timestamp: at(100 + n),
      type: "response_item",
      payload: { type: "function_call", name, arguments: JSON.stringify(args), call_id: `call_${String(n)}` },
    });
    lines.splice(lines.length - 1, 0, fn("mcp__ai-phone__read_inbox", {}, 1), fn("shell", { command: ["pdftotext", "book.pdf", "-"] }, 2), fn("mcp__ai-phone__send_message", { text: "hi" }, 3));
    const path = writeRollout(sid, lines);
    const r = await hook(base("Stop", sid, path, { stop_hook_active: false, turn_id: "t1", last_assistant_message: "x" }));
    expect(r.stdout).not.toContain(NOTICE_OPENER);
    const c = Counterpart.open({ dir: store, observer: true });
    const rows = c.store.metaWithPrefix(NOTICING_META_PREFIX);
    c.close();
    expect(rows.size).toBe(0);
  });

  test("SessionEnd tolerates an empty session: no transcript, or one with no turns", async () => {
    const none = await hook(base("SessionEnd", "cx-empty", join(codexHome, "sessions", "nope.jsonl"), { reason: "other" }));
    expect(none.stdout).toBe("");
    expect(none.outcome).not.toBe("failed");
    const path = writeRollout("cx-empty2", rolloutLines("cx-empty2", []));
    const empty = await hook(base("SessionEnd", "cx-empty2", path, { reason: "other" }));
    expect(empty.stdout).toBe("");
    expect(empty.outcome).not.toBe("failed");
    // No transcript at all, either.
    const bare = await hook(base("SessionEnd", "cx-empty3", null, { reason: "other" }));
    expect(bare.outcome).not.toBe("failed");
  });
});

// ── the stand-down (CX2 addendum 2) ────────────────────────────────────────

describe("a Codex that Claude Code started stands down", () => {
  test("by the plugin's environment: nothing out, nothing recorded, one line said", async () => {
    const r = await hook(base("SessionStart", "cx-plugin", null, { source: "startup" }), { CODEX_COMPANION_SESSION_ID: "abc" });
    expect(r.outcome).toBe("inside-claude-code");
    expect(r.stdout).toBe("");
    expect(r.stderr).toContain("stood down");
    expect(readSession(store, "cx-plugin")).toBeNull();
    // Claude Code's own session marker does the same.
    const cc = await hook(base("UserPromptSubmit", "cx-plugin", null, { prompt: "hello" }), { CLAUDECODE: "1" });
    expect(cc.outcome).toBe("inside-claude-code");
  });

  test("by the rollout's originator, when the environment did not carry it", async () => {
    const sid = "cx-orig";
    const path = writeRollout(sid, rolloutLines(sid, EXCHANGES, { originator: "Claude Code" }));
    const r = await hook(base("Stop", sid, path, { stop_hook_active: false }));
    expect(r.outcome).toBe("inside-claude-code");
    expect(r.stdout).toBe("");
    const c = Counterpart.open({ dir: store, observer: true });
    expect(c.spans.cursor(canonicalScope(project), sid)).toBe(0);
    c.close();
  });

  test("the two signals as functions, and a plain session is the person's", () => {
    expect(codexStandDown({}, "codex-tui")).toBeNull();
    expect(codexStandDown({}, "codex_exec")).toBeNull();
    expect(codexStandDown({ CODEX_COMPANION_SESSION_ID: "x" }, undefined)).toEqual({ by: "env", marker: "CODEX_COMPANION_SESSION_ID" });
    expect(codexStandDown({ CLAUDE_CODE_ENTRYPOINT: "cli" }, undefined)?.by).toBe("env");
    expect(codexStandDown({}, "claude_code")).toEqual({ by: "originator", originator: "claude_code" });
  });
});

// ── the MCP door, served as Codex ────────────────────────────────────────

describe("the memory server, launched --host codex", () => {
  test("the launch flag is read, and only for a host this build names", () => {
    expect(launchOptions(["--host", "codex"], {}).host).toBe(CODEX_HOST);
    expect(launchOptions(["--host", "claude-desktop"], {}).host).toBeUndefined();
    expect(CODEX_INSTRUCTIONS.length).toBeLessThanOrEqual(512);
  });

  test("self_page writes are refused; reading it still answers; dream, reflect and meet refuse", async () => {
    const s = openServer({ dir: store, host: CODEX_HOST, scope: canonicalScope(project) });
    try {
      const w = await s.call("self_page", { body: "I am someone else now." });
      expect(w.isError).toBe(true);
      expect(w.structuredContent["reason"]).toBe("reader-host");
      const read = await s.call("self_page", {});
      expect(read.structuredContent["reason"]).not.toBe("reader-host");
      for (const tool of ["dream", "reflect", "meet"]) {
        expect((await s.call(tool, { phase: "launch" })).structuredContent["reason"]).toBe("reader-host");
      }
    } finally {
      s.counterpart.close();
    }
  });

  test("memories written from Codex carry the host and the model", async () => {
    await hook(base("SessionStart", "cx-tag", null, { source: "startup" }));
    const s = openServer({ dir: store, host: CODEX_HOST, scope: canonicalScope(project) });
    try {
      const out = await s.call("session_end", { session: "cx-tag", memories: [{ content: "The tokenizer rename landed with the lint fixes.", kind: "fact", about: "work" }] });
      const id = ((out.structuredContent["outcomes"] as Record<string, unknown>[])[0] as Record<string, unknown>)["id"] as string;
      const row = s.counterpart.store.row(id);
      expect(row?.model).toBe(MODEL);
      expect((JSON.parse(row?.meta ?? "{}") as Record<string, unknown>)["host"]).toBe(CODEX_HOST);
      expect(row?.about).toBe("work");
    } finally {
      s.counterpart.close();
    }
  });
});

// ── CX2 addendum 1: a Codex `me` is the model's own note ─────────────────

describe("about: me from Codex is the model's own self-note, never identity", () => {
  test("kept, labelled, recallable — and out of the self page, beliefs and page stories", async () => {
    await hook(base("SessionStart", "cx-me", null, { source: "startup" }));
    const s = openServer({ dir: store, host: CODEX_HOST, scope: canonicalScope(project) });
    try {
      // A belief to try to file support to, born from an ordinary memory.
      const ordinary = (await s.call("session_end", { session: "cx-me", memories: [{ content: "The owner likes small reviewable diffs.", kind: "fact", about: "owner", saidBy: "owner" }] })).structuredContent;
      const ordinaryId = ((ordinary["outcomes"] as Record<string, unknown>[])[0] as Record<string, unknown>)["id"] as string;

      const r = await s.call("remember", {
        session: "cx-me",
        text: "I tend to over-explain quillwort refactors before doing them.",
        about: "me",
        belief: { statement: "I over-explain." },
        traits: [{ axis: "agreeable-candid", toward: "candid", strength: 0.4 }],
        story: true,
      });
      const id = r.structuredContent["id"] as string;
      expect(typeof id).toBe("string");
      expect((r.structuredContent["about"] as Record<string, unknown>)["reason"]).toBe("reader-self-note");
      expect((r.structuredContent["belief"] as Record<string, unknown>)["stored"]).toBe(false);
      expect((r.structuredContent["story"] as Record<string, unknown>)["stored"]).toBe(false);

      const c = s.counterpart;
      const row = c.store.row(id);
      expect(row?.about ?? null).toBeNull();
      expect(row?.model).toBe(MODEL);
      expect(readerSelfOfRow(row)).toEqual({ host: CODEX_HOST, model: MODEL });
      // Never a self-page (core) candidate, and no page-story head start.
      expect(aboutMe(c.store, { id, kind: row?.kind ?? "fact", about: row?.about ?? null })).toBe(false);
      expect(storyHeadStart(row?.about ?? null, true)).toBe(0);
      // No later road marks it me or us: the reflection's, a re-mark's.
      let threw: unknown = null;
      try {
        c.store.setAbout(id, "me", { by: "reflection" });
      } catch (err) {
        threw = err;
      }
      expect(isStoreError(threw, "ABOUT_READER_SELF")).toBe(true);
      const remarked = c.markAbout({ id, mark: "us", by: "self" });
      expect(remarked.ok ? null : remarked.reason).toBe("reader-self-note");
      // Never a belief's evidence, by the one door support comes through.
      const belief = c.sessionBelief({ memoryId: ordinaryId, statement: "They prefer small diffs." });
      expect(belief.id).not.toBeNull();
      if (belief.id !== null) {
        const filed = c.schemas.fileSupport({ beliefId: belief.id, memoryId: id, stance: "support", day: c.store.livedDay() });
        expect(filed.reason).toBe("reader-self-note");
      }
      // And recall still finds it.
      const found = await s.call("recall", { question: "quillwort refactors", mode: "facts" });
      expect(JSON.stringify(found.structuredContent)).toContain(id);
    } finally {
      s.counterpart.close();
    }
  });

  test("the same through session_end, and the counterpart's own host is unchanged", async () => {
    await hook(base("SessionStart", "cx-me2", null, { source: "startup" }));
    const s = openServer({ dir: store, host: CODEX_HOST, scope: canonicalScope(project) });
    let codexId: string;
    try {
      const out = await s.call("session_end", { session: "cx-me2", memories: [{ content: "I like to check the tests twice.", kind: "self", about: "me" }] });
      codexId = ((out.structuredContent["outcomes"] as Record<string, unknown>[])[0] as Record<string, unknown>)["id"] as string;
      expect(readerSelfOfRow(s.counterpart.store.row(codexId))?.host).toBe(CODEX_HOST);
    } finally {
      s.counterpart.close();
    }
    const cc = openServer({ dir: store, scope: canonicalScope(project) });
    try {
      const mine = await cc.call("remember", { text: "I like the quiet of early mornings.", about: "me" });
      const row = cc.counterpart.store.row(mine.structuredContent["id"] as string);
      expect(row?.about).toBe("me");
      expect(readerSelfOfRow(row)).toBeNull();
    } finally {
      cc.counterpart.close();
    }
  });
});

// ── connect / disconnect / doctor ────────────────────────────────────────

describe("counterparts connect --host codex", () => {
  const ORCA = "/Applications/Orca.app/hook.sh";
  const orcaGroup = (event: string): Record<string, unknown> => ({ hooks: [{ type: "command", command: `${ORCA} ${event}`, timeout: 5 }] });
  const hooksPath = (): string => join(codexHome, "hooks.json");
  const tomlPath = (): string => join(codexHome, "config.toml");

  function seed(): void {
    writeFileSync(hooksPath(), JSON.stringify({ hooks: { SessionStart: [orcaGroup("SessionStart")], Stop: [orcaGroup("Stop")], PreToolUse: [orcaGroup("PreToolUse")] } }, null, 2));
    writeFileSync(
      tomlPath(),
      [
        "model = \"some-model\"",
        "",
        "[mcp_servers.other]",
        "command = \"/usr/local/bin/other\"",
        "",
        "[hooks.state]",
        "",
        `[hooks.state."${hooksPath()}:session_start:0:0"]`,
        "trusted_hash = \"sha256:aaaa\"",
        "",
      ].join("\n"),
    );
  }

  async function cli(verb: "connect" | "disconnect"): Promise<{ code: number; said: string }> {
    const c = consoleWith();
    const code = await run([verb, "--host", "codex", "--config", cfg], { io: c.io, env: env(), home });
    return { code, said: `${c.out.join("\n")}\n${c.err.join("\n")}` };
  }

  test("from the single binary, connect --host codex refuses and writes nothing; disconnect still takes out what npm wrote", async () => {
    // The binary would write `"<binary>" hook` (Claude Code's mode, binaryModeOf maps by
    // file name) and no disconnect would find it again: INTERFACE-GAPS §8.
    const binary = { root: "/$bunfs/root", self: join(root, "counterparts") };
    seed();
    const hooksBefore = readFileSync(hooksPath(), "utf8");
    const tomlBefore = readFileSync(tomlPath(), "utf8");
    for (const argv of [["connect", "--host", "codex", "--config", cfg], ["connect", "codex", "--config", cfg]]) {
      const c = consoleWith();
      expect(await run(argv, { io: c.io, env: env(), home, binary })).toBe(EXIT.refused);
      expect(c.err.join("\n")).toBe(CODEX_BINARY_CONNECT_REFUSAL);
      expect(CODEX_BINARY_CONNECT_REFUSAL).toContain("npm i -g counterparts@latest");
      expect(CODEX_BINARY_CONNECT_REFUSAL).toContain("counterparts connect --host codex");
    }
    expect(readFileSync(hooksPath(), "utf8")).toBe(hooksBefore);
    expect(readFileSync(tomlPath(), "utf8")).toBe(tomlBefore);
    expect(readdirSync(codexHome).sort()).toEqual(["config.toml", "hooks.json"]);
    // Claude Code's connect from the binary keeps its own refusal.
    const plain = consoleWith();
    expect(await run(["connect", "--config", cfg], { io: plain.io, env: env(), home, binary })).toBe(EXIT.refused);
    expect(plain.err.join("\n")).toBe(BINARY_CONNECT_REFUSAL);

    // An npm install wired Codex; the binary's disconnect takes ours out and leaves Orca's.
    expect((await cli("connect")).code).toBe(EXIT.ok);
    expect(ourPositions(JSON.parse(readFileSync(hooksPath(), "utf8"))).length).toBe(4);
    const d = consoleWith();
    expect(await run(["disconnect", "--host", "codex", "--config", cfg], { io: d.io, env: env(), home, binary })).toBe(EXIT.ok);
    const after = JSON.parse(readFileSync(hooksPath(), "utf8")) as { hooks: Record<string, Record<string, unknown>[]> };
    expect(ourPositions(after)).toEqual([]);
    expect(after.hooks["SessionStart"]).toEqual([orcaGroup("SessionStart")]);
    expect(readFileSync(tomlPath(), "utf8")).not.toContain("[mcp_servers.counterparts]");
  });

  test("connect writes four hooks after everyone else's and the MCP entry; again changes nothing; disconnect takes only ours", async () => {
    seed();
    const r = await cli("connect");
    expect(r.code).toBe(EXIT.ok);
    expect(r.said).toContain("/hooks");
    const doc = JSON.parse(readFileSync(hooksPath(), "utf8")) as { hooks: Record<string, Record<string, unknown>[]> };
    // Orca's groups first, untouched; ours appended last.
    expect(doc.hooks["SessionStart"]?.[0]).toEqual(orcaGroup("SessionStart"));
    expect(doc.hooks["PreToolUse"]).toEqual([orcaGroup("PreToolUse")]);
    const ours = ourPositions(doc);
    expect(ours.map((p) => p.event).sort()).toEqual(["SessionEnd", "SessionStart", "Stop", "UserPromptSubmit"]);
    expect(ours.find((p) => p.event === "SessionStart")?.group).toBe(1);
    const start = (doc.hooks["SessionStart"]?.[1] as { hooks: Record<string, unknown>[] }).hooks[0] as Record<string, unknown>;
    expect(start["additionalContextLimit"]).toBeGreaterThan(2_500);
    expect(String(start["command"])).toContain("adapters/codex/bin/hook.ts");
    const toml = readFileSync(tomlPath(), "utf8");
    expect(toml).toContain("[mcp_servers.counterparts]");
    expect(toml).toContain("\"--host\", \"codex\"");
    expect(toml).toContain(`COUNTERPARTS_DATA_DIR = ${JSON.stringify(store)}`);
    expect(toml).toContain("[mcp_servers.other]");
    // Nothing here writes a trust hash: only the seeded one is there.
    expect(toml.match(/trusted_hash/g)?.length).toBe(1);
    const stopHook = (doc.hooks["SessionEnd"]?.[0] as { hooks: Record<string, unknown>[] }).hooks[0] as Record<string, unknown>;
    expect(stopHook["timeout"]).toBe(3);
    // One backup of each file this first connect changed.
    const listing = readdirSync(codexHome).sort();
    expect(listing.length).toBe(5); // the two files, their two backups, and the AGENTS.md it made

    // Again: nothing to do — both files byte for byte, no new backup.
    const hooksBytes = readFileSync(hooksPath(), "utf8");
    const tomlBytes = readFileSync(tomlPath(), "utf8");
    const again = await cli("connect");
    expect(again.said).toContain("Codex hooks: already in");
    expect(again.said).toContain("MCP server \"counterparts\": already in");
    expect(readFileSync(hooksPath(), "utf8")).toBe(hooksBytes);
    expect(readFileSync(tomlPath(), "utf8")).toBe(tomlBytes);
    expect(readdirSync(codexHome).sort()).toEqual(listing);

    // Doctor, the command: its Codex lines, through the report.
    const doc1 = consoleWith();
    await run(["doctor", "--config", cfg], { io: doc1.io, env: env(), home });
    expect(doc1.out.join("\n")).toContain("Codex hooks");
    const doc2 = consoleWith();
    await run(["doctor", "--config", cfg, "--json"], { io: doc2.io, env: env(), home });
    expect(doc2.out.join("\n")).toContain("codex.hooks");

    // Doctor: unapproved until the person approves in /hooks; then green.
    const before = codexFindings({ codexHome, codexOnPath: true, cli: "counterparts" });
    expect(before.find((f) => f.key === "codex.hooks")?.severity).toBe("amber");
    expect(before.find((f) => f.key === "codex.mcp")?.severity).toBe("green");
    const approvals = ours.map((p) => `[hooks.state."${stateKey(hooksPath(), p)}"]\ntrusted_hash = "sha256:0123abcd"\n`).join("\n");
    writeFileSync(tomlPath(), `${readFileSync(tomlPath(), "utf8")}\n${approvals}`);
    expect(codexFindings({ codexHome, codexOnPath: true, cli: "counterparts" }).find((f) => f.key === "codex.hooks")?.severity).toBe("green");

    // Disconnect: ours out, Orca's hooks and trust row in, our trust rows gone.
    const d = await cli("disconnect");
    expect(d.code).toBe(EXIT.ok);
    const after = JSON.parse(readFileSync(hooksPath(), "utf8")) as { hooks: Record<string, unknown[]> };
    expect(after.hooks).toEqual({ SessionStart: [orcaGroup("SessionStart")], Stop: [orcaGroup("Stop")], PreToolUse: [orcaGroup("PreToolUse")] });
    const t2 = readFileSync(tomlPath(), "utf8");
    expect(t2).not.toContain("[mcp_servers.counterparts]");
    expect(t2).toContain("[mcp_servers.other]");
    expect(t2).toContain(`${hooksPath()}:session_start:0:0`);
    expect(t2).not.toContain(`${hooksPath()}:session_start:1:0`);
    expect(t2).not.toContain("user_prompt_submit");
    // And again: nothing of ours left, nothing changed.
    const d2 = await cli("disconnect");
    expect(d2.said).toContain("nothing changed");
    expect(codexFindings({ codexHome, codexOnPath: true, cli: "counterparts" })).toEqual([]);
  });

  test("connect adds a note to the person's AGENTS.md, once, and disconnect gives back their file", async () => {
    const path = join(codexHome, "AGENTS.md");
    const theirs = "# My rules\n\nAlways use tabs.\n";
    writeFileSync(path, theirs);
    const c = await cli("connect");
    expect(c.code).toBe(EXIT.ok);
    expect(c.said).toContain("Codex instructions: added");
    const wired = readFileSync(path, "utf8");
    expect(wired.startsWith(theirs)).toBe(true);
    expect(wired).toContain(CODEX_AGENTS_TEXT);
    const backup = readdirSync(codexHome).find((f) => f.startsWith("AGENTS.md") && f !== "AGENTS.md");
    expect(readFileSync(join(codexHome, backup as string), "utf8")).toBe(theirs);
    const find = () => codexFindings({ codexHome, codexOnPath: true, cli: "counterparts" }).find((f) => f.key === "codex.agents");
    expect(find()?.severity).toBe("green");

    expect((await cli("connect")).said).toContain("Codex instructions: already in");
    expect(readFileSync(path, "utf8")).toBe(wired);
    // An older note is rewritten in place, with what follows it kept.
    writeFileSync(path, `${wired.replace(CODEX_AGENTS_TEXT, "old words")}\nMy last rule.\n`);
    expect((await cli("connect")).said).toContain("Codex instructions: updated");
    expect(readFileSync(path, "utf8")).toBe(`${wired}\nMy last rule.\n`);

    writeFileSync(path, wired);
    expect((await cli("disconnect")).said).toContain("removed our note");
    expect(readFileSync(path, "utf8")).toBe(theirs);
  });

  test("an AGENTS.override.md with words in it is the file Codex reads, so the note goes there", async () => {
    writeFileSync(join(codexHome, "AGENTS.override.md"), "Mine.\n");
    await cli("connect");
    expect(readFileSync(join(codexHome, "AGENTS.override.md"), "utf8")).toContain(CODEX_AGENTS_BEGIN);
    expect(existsSync(join(codexHome, "AGENTS.md"))).toBe(false);
    await cli("disconnect");
    expect(readFileSync(join(codexHome, "AGENTS.override.md"), "utf8")).toBe("Mine.\n");
  });

  test("a file that can't be read exactly stops connect and disconnect before anything is written", async () => {
    for (const name of ["AGENTS.md", "AGENTS.override.md"]) {
      const path = join(codexHome, name);
      const bytes = Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]); // "caf\u00e9" in Latin-1
      writeFileSync(path, bytes);
      for (const verb of ["connect", "disconnect"] as const) {
        const r = await cli(verb);
        expect(r.code).toBe(EXIT.refused);
        expect(r.said).toContain("could not be read");
      }
      expect(readFileSync(path).equals(bytes)).toBe(true);
      // The same for one the account may not open (root may open anything, so the directory form of it).
      rmSync(path);
      mkdirSync(path);
      expect((await cli("connect")).code).toBe(EXIT.refused);
      rmSync(path, { recursive: true });
    }
    expect(existsSync(hooksPath())).toBe(false);
    symlinkSync(join(root, "nowhere.md"), join(codexHome, "AGENTS.md"));
    expect((await cli("connect")).code).toBe(EXIT.refused);
    expect(readdirSync(codexHome)).toEqual(["AGENTS.md"]);
  });

  test("a linked AGENTS.md stays a link, the file behind it is edited, and its mode is kept", async () => {
    const real = join(root, "dotfiles-AGENTS.md");
    const path = join(codexHome, "AGENTS.md");
    writeFileSync(real, "Mine.\n");
    chmodSync(real, 0o644);
    symlinkSync(real, path);
    await cli("connect");
    expect(lstatSync(path).isSymbolicLink()).toBe(true);
    expect(readFileSync(real, "utf8")).toContain(CODEX_AGENTS_BEGIN);
    expect(statSync(real).mode & 0o777).toBe(0o644);
    await cli("disconnect");
    expect(lstatSync(path).isSymbolicLink()).toBe(true);
    expect(readFileSync(real, "utf8")).toBe("Mine.\n");
  });

  test("an AGENTS.md that connect made goes with disconnect", async () => {
    await cli("connect");
    expect(existsSync(join(codexHome, "AGENTS.md"))).toBe(true);
    await cli("disconnect");
    expect(existsSync(join(codexHome, "AGENTS.md"))).toBe(false);
  });

  test("a half-deleted note is left alone and said, never guessed at", async () => {
    const path = join(codexHome, "AGENTS.md");
    const half = `Mine.\n${CODEX_AGENTS_BEGIN}\nsome words\nMine too.\n`;
    writeFileSync(path, half);
    for (const verb of ["connect", "disconnect"] as const) {
      expect((await cli(verb)).said).toContain("only part of the Counterparts block");
      expect(readFileSync(path, "utf8")).toBe(half);
    }
  });

  test("the note's edit keeps every other byte, with either line ending", () => {
    for (const before of ["", "a\n", "a\r\nb\r\n", "a\n\n\n"]) {
      const on = mergeCodexAgents(before, CODEX_AGENTS_TEXT);
      expect(on.text.startsWith(before)).toBe(true);
      expect(mergeCodexAgents(on.text, CODEX_AGENTS_TEXT).changed).toBe(false);
      expect(mergeCodexAgents(on.text, null).text).toBe(before);
    }
    expect(mergeCodexAgents(`x\n${CODEX_AGENTS_END}\n`, null).broken).toBe(true);
  });

  test("a hooks.json that is not JSON is refused, and nothing changes", async () => {
    writeFileSync(hooksPath(), "{ not json");
    const r = await cli("connect");
    expect(r.code).toBe(EXIT.refused);
    expect(readFileSync(hooksPath(), "utf8")).toBe("{ not json");
    expect(existsSync(tomlPath())).toBe(false);
  });

  test("the merge never moves another tool's group, and reports a shift when one sat after ours", () => {
    const ourCmd = "bun run /pkg/src/adapters/codex/bin/hook.ts";
    const doc = { hooks: { Stop: [{ hooks: [{ type: "command", command: ourCmd }] }, orcaGroup("Stop")] } };
    const out = mergeCodexHooks(doc, ourCmd, "unwire");
    expect(out.doc).toEqual({ hooks: { Stop: [orcaGroup("Stop")] } });
    expect(out.shifted).toEqual(["Stop"]);
  });
});

// ── the delivery and the words ────────────────────────────────────────────

// ── the fix round: config.toml, hooks.json's shape, Windows, uninstall ──────

describe("Codex's files, edited with care (CX2 fix round)", () => {
  const hooksPath = (): string => join(codexHome, "hooks.json");
  const tomlPath = (): string => join(codexHome, "config.toml");
  async function cli(argv: string[]): Promise<{ code: number; said: string }> {
    const c = consoleWith();
    const code = await run(argv, { io: c.io, env: env(), home, spawner: () => ({ missing: false, code: 0, out: "", err: "" }), processes: () => ({ looked: true, processes: [] }) });
    return { code, said: `${c.out.join("\n")}\n${c.err.join("\n")}` };
  }

  test("a reconnect keeps the comment above a later table, and a header inside a multi-line string is words", async () => {
    writeFileSync(tomlPath(), ['notes = """', "[mcp_servers.counterparts]", "kept as written", '"""', ""].join("\n"));
    expect((await cli(["connect", "--host", "codex", "--config", cfg])).code).toBe(EXIT.ok);
    writeFileSync(tomlPath(), `${readFileSync(tomlPath(), "utf8")}\n# note for later\n[mcp_servers.later]\ncommand = "/bin/later"\n`);
    expect((await cli(["connect", "--host", "codex", "--config", cfg])).code).toBe(EXIT.ok);
    const toml = readFileSync(tomlPath(), "utf8");
    expect(toml).toContain("# note for later\n[mcp_servers.later]\ncommand = \"/bin/later\"");
    expect(toml.startsWith('notes = """\n[mcp_servers.counterparts]\nkept as written\n"""')).toBe(true);
    expect(toml.match(/^\[mcp_servers\.counterparts\]$/gm)?.length).toBe(2);
    // Disconnect leaves the later table's comment too, and the string.
    expect((await cli(["disconnect", "--host", "codex", "--config", cfg])).code).toBe(EXIT.ok);
    const after = readFileSync(tomlPath(), "utf8");
    expect(after).toContain("# note for later\n[mcp_servers.later]");
    expect(after).toContain("kept as written");
    expect(after).not.toContain("--host");
  });

  test("a config.toml that does not read as TOML is refused, and neither file changes", async () => {
    writeFileSync(tomlPath(), "model = \"x\"\nthis line is not toml\n");
    writeFileSync(hooksPath(), "{}\n");
    const r = await cli(["connect", "--host", "codex", "--config", cfg]);
    expect(r.code).toBe(EXIT.refused);
    expect(r.said).toContain("line 2");
    expect(r.said).not.toContain("this line is not toml");
    expect(readFileSync(tomlPath(), "utf8")).toBe("model = \"x\"\nthis line is not toml\n");
    expect(readFileSync(hooksPath(), "utf8")).toBe("{}\n");
  });

  test("an unclosed one-line string, or junk after a value, is refused too (re-review)", async () => {
    for (const bad of ['model = "x', "x = 'y", 'k = "a" "b"']) {
      writeFileSync(tomlPath(), `${bad}\n`);
      writeFileSync(hooksPath(), "{}\n");
      const r = await cli(["connect", "--host", "codex", "--config", cfg]);
      expect({ bad, code: r.code }).toEqual({ bad, code: EXIT.refused });
      expect(r.said).toContain("line 1");
      expect(readFileSync(tomlPath(), "utf8")).toBe(`${bad}\n`);
      expect(readFileSync(hooksPath(), "utf8")).toBe("{}\n");
    }
    // And ordinary values still read: a date with its time, an array over lines, a multi-line string.
    expect(tomlProblem('when = 1979-05-27 07:32:00Z\nn = 3\nok = true\nargs = [\n  "a",\n  "b",\n]\ns = """\nx = "\n"""\nt = { a = "1" }\n')).toBeNull();
  });

  test("hooks.json keeps its own indentation", async () => {
    writeFileSync(hooksPath(), `${JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", command: "/x/other.sh" }] }] } }, null, 4)}\n`);
    await cli(["connect", "--host", "codex", "--config", cfg]);
    const text = readFileSync(hooksPath(), "utf8");
    expect(text).toContain('\n    "hooks": {');
    expect(text.endsWith("}\n")).toBe(true);
  });

  test("on Windows, connect says it is not supported yet and writes nothing", () => {
    const c = consoleWith();
    const out = wireCodex({ io: c.io, env: env(), home, configPath: cfg, custom: true, store, now: Date.now(), platform: "win32" }, "wire");
    expect(out).toBe("refused");
    expect(c.err.join("\n")).toContain("Windows");
    expect(existsSync(hooksPath())).toBe(false);
  });

  test("uninstall takes our Codex hooks and MCP entry out too", async () => {
    writeFileSync(hooksPath(), JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", command: "/x/other.sh" }] }] } }));
    await cli(["connect", "--host", "codex", "--config", cfg]);
    const r = await cli(["uninstall", "--config", cfg, "--keep-memories", "--yes"]);
    expect(r.code).toBe(EXIT.ok);
    const doc = JSON.parse(readFileSync(hooksPath(), "utf8")) as Record<string, unknown>;
    expect(ourPositions(doc)).toEqual([]);
    expect(JSON.stringify(doc)).toContain("/x/other.sh");
    expect(readFileSync(tomlPath(), "utf8")).not.toContain("[mcp_servers.counterparts]");
  });
});

// ── the fix round: a reader's own feelings and said-by stay out of the counterpart's ──

describe("whose: self and saidBy: self from Codex are the model's, never the counterpart's", () => {
  test("a strong self 'recognized' never reaches the fast lane, the night's 'my' feelings, or a belief as a choice", async () => {
    await hook(base("SessionStart", "cx-feel", null, { source: "startup" }));
    const s = openServer({ dir: store, host: CODEX_HOST, scope: canonicalScope(project) });
    try {
      // Bound first (a `remember` before any `session_end` records no model, as on every host).
      const ordinary = (await s.call("session_end", { session: "cx-feel", memories: [{ content: "The owner keeps plans short.", kind: "fact", about: "owner", saidBy: "owner" }] })).structuredContent;
      const ordinaryId = ((ordinary["outcomes"] as Record<string, unknown>[])[0] as Record<string, unknown>)["id"] as string;
      const r = await s.call("remember", {
        session: "cx-feel",
        text: "Seeing the old tokenizer notes, the pattern of over-planning felt familiar.",
        kind: "person",
        saidBy: "self",
        feelings: [
          { whose: "self", emotion: "recognized", strength: 0.95, carried_by: "the old notes" },
          { whose: "owner", emotion: "curious", strength: 0.5 },
        ],
      });
      const id = r.structuredContent["id"] as string;
      expect(typeof id).toBe("string");
      const c = s.counterpart;
      const row = c.store.row(id);
      // The column and the table hold none of it; the meta holds it, labelled.
      expect(row?.said_by ?? null).toBeNull();
      const feelings = c.store.feelingsFor(id);
      expect(feelings.some((f) => f.whose === "self")).toBe(false);
      expect(feelings.some((f) => f.whose === "owner")).toBe(true);
      const meta = JSON.parse(row?.meta ?? "{}") as Record<string, Record<string, unknown>>;
      expect(meta["readerFeelings"]?.["host"]).toBe(CODEX_HOST);
      expect(meta["readerFeelings"]?.["model"]).toBe(MODEL);
      expect(meta["readerSaidBy"]).toEqual({ host: CODEX_HOST, model: MODEL, saidBy: "self" });
      // The fast lane: an unmarked person memory with a strong self recognition would count — this one doesn't.
      expect(selfRelevantFeeling(c.store, { id, kind: row?.kind ?? "person", about: row?.about ?? null }, true)).toBe(false);
      // The night's "my" feelings: nothing of it.
      const weeks = feelingWeeks(c.store, c.store.today(), () => true);
      expect(Object.keys(weeks?.mine ?? {}).length).toBe(0);
      expect(weeks?.restsOn ?? []).not.toContain(id);
      // A belief: filed as found, never as my choice.
      const belief = c.sessionBelief({ memoryId: ordinaryId, statement: "They like short plans." });
      expect(belief.id).not.toBeNull();
      const filed = c.schemas.fileSupport({ beliefId: belief.id as string, memoryId: id, stance: "support", day: c.store.livedDay(), route: "choice" });
      expect(filed.route).not.toBe("choice");
    } finally {
      s.counterpart.close();
    }
  });

  test("the control: the same write from the counterpart's own host is the counterpart's", async () => {
    const s = openServer({ dir: store, scope: canonicalScope(project) });
    try {
      const r = await s.call("remember", {
        text: "Seeing the old tokenizer notes, the pattern of over-planning felt familiar.",
        kind: "person",
        saidBy: "self",
        feelings: [{ whose: "self", emotion: "recognized", strength: 0.95 }],
      });
      const id = r.structuredContent["id"] as string;
      const row = s.counterpart.store.row(id);
      expect(row?.said_by).toBe("self");
      expect(selfRelevantFeeling(s.counterpart.store, { id, kind: row?.kind ?? "person", about: row?.about ?? null }, true)).toBe(true);
    } finally {
      s.counterpart.close();
    }
  });
});

// ── option B (Mike, 2026-11-10): a Codex "us" is the owner and THAT model ──

describe("about: us from Codex is the owner and that model, labelled — never the counterpart's us", () => {
  test("kept and recalled with its label; out of meaning-mode us, the self page, beliefs, page stories and the wake", async () => {
    // The counterpart's own us, from Claude Code, in the same store: the control every check reads beside it.
    const cc = openServer({ dir: store, scope: canonicalScope(project) });
    let ccId: string;
    try {
      const mine = await cc.call("remember", { text: "Mike and I found our rhythm on long walks after dinner.", about: "us", kind: "person" });
      ccId = mine.structuredContent["id"] as string;
      expect(cc.counterpart.store.row(ccId)?.about).toBe("us");
    } finally {
      cc.counterpart.close();
    }

    await hook(base("SessionStart", "cx-us", null, { source: "startup" }));
    const s = openServer({ dir: store, host: CODEX_HOST, scope: canonicalScope(project) });
    try {
      // Bound first, so the label carries the model.
      const ordinary = (await s.call("session_end", { session: "cx-us", memories: [{ content: "The owner keeps reviews small.", kind: "fact", about: "owner", saidBy: "owner" }] })).structuredContent;
      const ordinaryId = ((ordinary["outcomes"] as Record<string, unknown>[])[0] as Record<string, unknown>)["id"] as string;

      const r = await s.call("remember", {
        session: "cx-us",
        text: "Pairing on the heronfeather tokenizer, the owner and I settle disputes by running the benchmark.",
        about: "us",
        kind: "person",
        belief: { statement: "We settle things with data.", about: "us" },
      });
      const id = r.structuredContent["id"] as string;
      expect(typeof id).toBe("string");
      expect((r.structuredContent["about"] as Record<string, unknown>)["reason"]).toBe("reader-us-note");
      // No belief from Codex, `us` or not.
      expect((r.structuredContent["belief"] as Record<string, unknown>)["stored"]).toBe(false);
      expect((r.structuredContent["belief"] as Record<string, unknown>)["reason"]).toBe("reader-host");

      const c = s.counterpart;
      const row = c.store.row(id);
      // Stored, with no `us` mark; labelled in the meta the way its feelings and said-by are.
      expect(row?.about ?? null).toBeNull();
      expect(row?.model).toBe(MODEL);
      expect(readerUsOfRow(row)).toEqual({ host: CODEX_HOST, model: MODEL });
      expect(readerSelfOfRow(row)).toBeNull();
      expect((JSON.parse(row?.meta ?? "{}") as Record<string, unknown>)["readerUs"]).toEqual({ host: CODEX_HOST, model: MODEL });

      // Recall finds it, with the label.
      const found = await s.call("recall", { question: "heronfeather tokenizer benchmark disputes", mode: "facts" });
      const answer = String(found.structuredContent["answer"]);
      expect(found.structuredContent["ids"] as string[]).toContain(id);
      expect(answer).toContain(`${MODEL} in Codex's own note about itself and the owner — not about us`);

      // Meaning-mode "us" (the relationship arc): the counterpart's us, never Codex's.
      const arc = await s.call("recall", { question: "how have the two of us been together lately?", mode: "meaning" });
      const arcIds = arc.structuredContent["ids"] as string[];
      expect(arcIds).toContain(ccId);
      expect(arcIds).not.toContain(id);

      // The self page's writer: never a core candidate, no page-story head start.
      expect(aboutMe(c.store, { id, kind: row?.kind ?? "person", about: row?.about ?? null })).toBe(false);
      expect(storyHeadStart(row?.about ?? null, true)).toBe(0);
      const ccRow = c.store.row(ccId);
      expect(aboutMe(c.store, { id: ccId, kind: ccRow?.kind ?? "person", about: ccRow?.about ?? null })).toBe(true);

      // No later road marks it me or us: the reflection's, a re-mark's.
      let threw: unknown = null;
      try {
        c.store.setAbout(id, "us", { by: "reflection" });
      } catch (err) {
        threw = err;
      }
      expect(isStoreError(threw, "ABOUT_READER_SELF")).toBe(true);
      const remarked = c.markAbout({ id, mark: "us", by: "self" });
      expect(remarked.ok ? null : remarked.reason).toBe("reader-self-note");

      // Never a belief's evidence.
      const belief = c.sessionBelief({ memoryId: ordinaryId, statement: "They like small reviews." });
      expect(belief.id).not.toBeNull();
      const filed = c.schemas.fileSupport({ beliefId: belief.id as string, memoryId: id, stance: "support", day: c.store.livedDay() });
      expect(filed.reason).toBe("reader-self-note");

      // The wake's us lines ("Since the last night"): the counterpart's, not Codex's.
      const news = c.store.aboutUsWrittenSince(0, Number.MAX_SAFE_INTEGER, 50).map((x) => x.id);
      expect(news).toContain(ccId);
      expect(news).not.toContain(id);

      // The self page's writer is never handed it; the counterpart's own us it is.
      const handed = c.pageWriterInput({ about: c.store.today() });
      const statements = handed.memories.map((m) => m.statement);
      expect(statements).toContain("Mike and I found our rhythm on long walks after dinner.");
      expect(statements.some((x) => x.includes("heronfeather"))).toBe(false);
      // Every row Codex wrote is held back (its note and its plain write alike), and counted.
      expect(statements).not.toContain("The owner keeps reviews small.");
      expect(handed.omitted).toBe(2);
      // The whole wake, as a fresh session gets it (the shaped composer): none of Codex's us words.
      c.store.setMeta(WAKE_SHAPE_KEY, "on");
      const woke = await hook(base("SessionStart", "cx-us-wake", null, { source: "startup" }));
      expect(woke.stdout).toContain("counterparts:wake/end");
      expect(woke.stdout).not.toContain("heronfeather");

      // And Codex cannot re-mark the counterpart's own memory about us either.
      const rm = await s.call("remember", { session: "cx-us", remark: { id: ccId, about: "us", why: "it is ours" } });
      expect((rm.structuredContent["remark"] as Record<string, unknown>)["reason"]).toBe("reader-host");

      // The label wherever the note surfaces: the meaning-mode arc, and the hook's ambient recall.
      const byWords = await s.call("recall", { question: "what happened with heronfeather?", mode: "meaning" });
      expect(byWords.structuredContent["ids"] as string[]).toContain(id);
      expect(String(byWords.structuredContent["answer"])).toContain(`${MODEL} in Codex's own note about itself and the owner — not about us`);
      await hook(base("SessionStart", "cx-us-amb", null, { source: "startup" }));
      const ambient = await hook(base("UserPromptSubmit", "cx-us-amb", null, { prompt: "what does heronfeather do?", turn_id: "t1" }));
      expect(ambient.stdout).toContain(id);
      expect(ambient.stdout).toContain(`${MODEL} in Codex's own note about itself and the owner — not about us`);

      // A Codex revision of the counterpart's us memory is not taken: the counterpart's memory keeps its
      // strength, stays live and stays in meaning-mode us; Codex's words stand as its own us note.
      const day = c.store.livedDay();
      const before = strength(c.store.physicsOf(ccId) as NonNullable<ReturnType<typeof c.store.physicsOf>>, day);
      const rev = await s.call("remember", { session: "cx-us", updates: ccId, how: "changed", text: "Mike and I found our rhythm on long walks after dinner, and on Sunday mornings too.", kind: "person" });
      const revId = rev.structuredContent["id"] as string;
      expect(rev.structuredContent["settled"]).toBeUndefined();
      expect((rev.structuredContent["updatesNotTaken"] as Record<string, unknown>)["over"]).toBe(ccId);
      expect((rev.structuredContent["updatesNotTaken"] as Record<string, unknown>)["reason"]).toBe("counterpart-identity");
      expect(c.store.row(revId)?.about ?? null).toBeNull();
      expect(readerUsOfRow(c.store.row(revId))).toEqual({ host: CODEX_HOST, model: MODEL });
      expect((rev.structuredContent["about"] as Record<string, unknown>)["reason"]).toBe("reader-us-note");
      const after = c.store.row(ccId);
      expect(after?.superseded_by ?? null).toBeNull();
      expect(after?.archived).toBe(0);
      expect(after?.about).toBe("us");
      expect(strength(c.store.physicsOf(ccId) as NonNullable<ReturnType<typeof c.store.physicsOf>>, day)).toBe(before);
      const arcAfter = await s.call("recall", { question: "how have the two of us been together lately?", mode: "meaning" });
      expect(arcAfter.structuredContent["ids"] as string[]).toContain(ccId);
      expect(arcAfter.structuredContent["ids"] as string[]).not.toContain(revId);
    } finally {
      s.counterpart.close();
    }
  });

  test("a Codex note never blocks the counterpart's own write of the same words, in one store; the reverse stays a repeat", async () => {
    const words = "The owner and I always celebrate a green build with a short walk.";
    await hook(base("SessionStart", "cx-dup", null, { source: "startup" }));
    const s = openServer({ dir: store, host: CODEX_HOST, scope: canonicalScope(project) });
    try {
      await s.call("session_end", { session: "cx-dup", memories: [{ content: "The owner keeps reviews small.", kind: "fact", about: "owner" }] });
      const r = await s.call("remember", { session: "cx-dup", text: words, about: "us", kind: "person" });
      expect(readerUsOfRow(s.counterpart.store.row(r.structuredContent["id"] as string))).not.toBeNull();
    } finally {
      s.counterpart.close();
    }
    const cc = openServer({ dir: store, scope: canonicalScope(project) });
    let ccId: string;
    try {
      const mine = await cc.call("remember", { text: words, about: "us", kind: "person" });
      expect(mine.structuredContent["stored"]).toBe(true);
      ccId = mine.structuredContent["id"] as string;
      const row = cc.counterpart.store.row(ccId);
      expect(row?.about).toBe("us");
      expect(readerUsOfRow(row)).toBeNull();
    } finally {
      cc.counterpart.close();
    }
    // Codex repeating the counterpart's words is still a repeat.
    const again = openServer({ dir: store, host: CODEX_HOST, scope: canonicalScope(project) });
    try {
      const echo = await again.call("remember", { session: "cx-dup", text: "Mike and I keep Friday afternoons for the garden.", about: "us", kind: "person" });
      expect(echo.structuredContent["stored"]).toBe(true);
    } finally {
      again.counterpart.close();
    }
    const cc2 = openServer({ dir: store, scope: canonicalScope(project) });
    try {
      await cc2.call("remember", { text: "We keep Sunday mornings for long breakfasts together.", about: "us", kind: "person" });
    } finally {
      cc2.counterpart.close();
    }
    const again2 = openServer({ dir: store, host: CODEX_HOST, scope: canonicalScope(project) });
    try {
      const dup = await again2.call("remember", { session: "cx-dup", text: "We keep Sunday mornings for long breakfasts together.", about: "us", kind: "person" });
      expect(dup.structuredContent["reason"]).toBe("duplicate-content");
    } finally {
      again2.counterpart.close();
    }
  });

  test("the same through session_end; a chapter's us is dropped; and the counterpart's own us from Claude Code is unchanged", async () => {
    await hook(base("SessionStart", "cx-us2", null, { source: "startup" }));
    const s = openServer({ dir: store, host: CODEX_HOST, scope: canonicalScope(project) });
    try {
      const out = await s.call("session_end", { session: "cx-us2", memories: [{ content: "The owner and I like to review diffs side by side.", kind: "person", about: "us" }] });
      const outcome = (out.structuredContent["outcomes"] as Record<string, unknown>[])[0] as Record<string, unknown>;
      const codexId = outcome["id"] as string;
      const row = s.counterpart.store.row(codexId);
      expect(row?.about ?? null).toBeNull();
      expect(readerUsOfRow(row)).toEqual({ host: CODEX_HOST, model: MODEL });
      expect((outcome["about"] as Record<string, unknown>)["reason"]).toBe("reader-us-note");
      const ch = await s.call("chapter", { session: "cx-us2", text: "We reviewed the tokenizer diff side by side.", about: "us" });
      expect(ch.structuredContent["stored"]).toBe(true);
      expect(ch.structuredContent["about"]).toBeUndefined();
      expect((ch.structuredContent["aboutDropped"] as Record<string, unknown>)["mark"]).toBe("us");
    } finally {
      s.counterpart.close();
    }
    // The same words from Claude Code, in the same store: the counterpart's own us.
    const cc = openServer({ dir: store, scope: canonicalScope(project) });
    try {
      const mine = await cc.call("remember", { text: "The owner and I like to review diffs side by side.", about: "us", kind: "person" });
      expect((mine.structuredContent["about"] as Record<string, unknown>)["mark"]).toBe("us");
      const row = cc.counterpart.store.row(mine.structuredContent["id"] as string);
      expect(row?.about).toBe("us");
      expect(readerUsOfRow(row)).toBeNull();
      expect(aboutMe(cc.counterpart.store, { id: row?.id ?? "", kind: row?.kind ?? "person", about: row?.about ?? null })).toBe(true);
    } finally {
      cc.counterpart.close();
    }
  });
});

// ── option B, held in core (review of e507e3e4..a7c9bd74): every road a Codex note could take ──

const LABEL_US = `${MODEL} in Codex's own note about itself and the owner — not about us`;

/** The counterpart's own us (from Claude Code) and a Codex us note, in one store; the Codex server left open. */
async function twoUs(session: string): Promise<{ s: ReturnType<typeof openServer>; ccId: string; noteId: string }> {
  const cc = openServer({ dir: store, scope: canonicalScope(project) });
  let ccId: string;
  try {
    ccId = (await cc.call("remember", { text: "Mike and I cook risotto together on rainy Sundays.", about: "us", kind: "person" })).structuredContent["id"] as string;
  } finally {
    cc.counterpart.close();
  }
  await hook(base("SessionStart", session, null, { source: "startup" }));
  const s = openServer({ dir: store, host: CODEX_HOST, scope: canonicalScope(project) });
  await s.call("session_end", { session, memories: [{ content: "The owner keeps reviews small.", kind: "fact", about: "owner", saidBy: "owner" }] });
  const noteId = (await s.call("remember", { session, text: "The owner and I review the risotto benchmark suite on Sundays.", about: "us", kind: "person" })).structuredContent["id"] as string;
  return { s, ccId, noteId };
}

const strengthNow = (c: Counterpart, id: string): number =>
  strength(c.store.physicsOf(id) as NonNullable<ReturnType<Counterpart["store"]["physicsOf"]>>, c.store.livedDay());

describe("option B in core: nothing Codex wrote replaces, fades or folds into the counterpart's me or us", () => {
  test("dedup (runCycle) never merges a Codex note with the counterpart's same words", async () => {
    const words = "Mike and I always toast a green release with ginger tea.";
    await hook(base("SessionStart", "cx-dd", null, { source: "startup" }));
    const s = openServer({ dir: store, host: CODEX_HOST, scope: canonicalScope(project) });
    let noteId: string;
    try {
      noteId = (await s.call("remember", { session: "cx-dd", text: words, about: "us", kind: "person" })).structuredContent["id"] as string;
    } finally {
      s.counterpart.close();
    }
    const cc = openServer({ dir: store, scope: canonicalScope(project) });
    try {
      const ccId = (await cc.call("remember", { text: words, about: "us", kind: "person" })).structuredContent["id"] as string;
      runCycle({ store: cc.counterpart.store, date: cc.counterpart.store.today() });
      expect(cc.counterpart.store.row(ccId)?.archived).toBe(0);
      expect(cc.counterpart.store.row(noteId)?.archived).toBe(0);
      expect(cc.counterpart.store.row(ccId)?.about).toBe("us");
    } finally {
      cc.counterpart.close();
    }
  });

  test("an MCP settle from Codex never moves the counterpart's us: not by its note, not by any memory", async () => {
    const { s, ccId, noteId } = await twoUs("cx-settle");
    try {
      const c = s.counterpart;
      const before = strengthNow(c, ccId);
      await s.call("recall", { question: "risotto Sundays", mode: "facts" });
      const r = await s.call("remember", { session: "cx-settle", settle: { holds: noteId, over: ccId, how: "changed", why: "newer" } });
      expect((r.structuredContent["settle"] as Record<string, unknown>)["ok"]).toBe(false);
      expect(strengthNow(c, ccId)).toBe(before);
      expect(c.store.row(ccId)?.superseded_by ?? null).toBeNull();
      // The core's own rule, whoever calls it: a Codex note over the counterpart's identity is refused.
      const direct = settle(c.store, { holds: noteId, over: ccId, how: "corrected", actor: "dream", actorId: "drm_x" });
      expect(direct.ok).toBe(false);
      expect(c.store.row(ccId)?.archived).toBe(0);
      // Nor any other memory Codex wrote (meta.host), not only its own notes.
      const plain = (await s.call("remember", { session: "cx-settle", text: "The owner moved risotto night to Saturdays.", about: "owner" })).structuredContent["id"] as string;
      const byPlain = settle(c.store, { holds: plain, over: ccId, how: "changed", actor: "dream", actorId: "drm_x" });
      expect(byPlain.ok ? null : byPlain.reason).toBe("reader-over-identity");
      expect(strengthNow(c, ccId)).toBe(before);
    } finally {
      s.counterpart.close();
    }
  });

  test("the dream: a Codex note is never a merge, gist or fold source, its settle over the counterpart's us is refused, and the bundle labels it", async () => {
    const { s, ccId, noteId } = await twoUs("cx-dream");
    s.counterpart.close();
    const cc = openServer({ dir: store, scope: canonicalScope(project) });
    try {
      const c = cc.counterpart;
      const before = strengthNow(c, ccId);
      const begun = c.dreams.begin({ session: "night" });
      if (!begun.ok) throw new Error(`begin refused: ${begun.reason}`);
      expect(JSON.stringify(begun.bundle)).toContain(LABEL_US);
      const out = c.dreams.propose({
        dream: begun.bundle.dream,
        session: "night",
        changes: [
          { action: "merge", ids: [noteId, ccId], text: "We cook and review on Sundays." },
          { action: "gist", text: "Sundays are ours.", sources: [noteId, ccId], fold: true },
          { action: "gist", text: "Sundays hold a pattern.", sources: [noteId] },
          { action: "settle", holds: noteId, over: ccId, how: "changed", why: "newer" },
        ],
      });
      if (!out.ok) throw new Error("propose refused");
      expect(out.results.map((r) => r.reason)).toEqual(["reader-self-note", "reader-self-note", "reader-self-note", "reader-over-identity"]);
      expect(strengthNow(c, ccId)).toBe(before);
      expect(c.store.row(ccId)?.archived).toBe(0);
      expect(c.store.row(ccId)?.superseded_by ?? null).toBeNull();
    } finally {
      cc.counterpart.close();
    }
  });

  test("a Codex revision of its own note keeps it Codex's, for me and for us", async () => {
    await hook(base("SessionStart", "cx-own", null, { source: "startup" }));
    const s = openServer({ dir: store, host: CODEX_HOST, scope: canonicalScope(project) });
    try {
      await s.call("session_end", { session: "cx-own", memories: [{ content: "The owner keeps reviews small.", kind: "fact", about: "owner", saidBy: "owner" }] });
      const me = (await s.call("remember", { session: "cx-own", text: "I tend to batch my lint fixes at the end.", about: "me" })).structuredContent["id"] as string;
      const us = (await s.call("remember", { session: "cx-own", text: "The owner and I split lint fixes by module.", about: "us", kind: "person" })).structuredContent["id"] as string;
      const meRev = (await s.call("remember", { session: "cx-own", updates: me, how: "changed", text: "I now batch my lint fixes at the end of each module, not the session." })).structuredContent["id"] as string;
      const usRev = (await s.call("remember", { session: "cx-own", updates: us, how: "changed", text: "The owner and I now split lint fixes by package, not module.", kind: "person" })).structuredContent["id"] as string;
      expect(readerSelfOfRow(s.counterpart.store.row(meRev))).toEqual({ host: CODEX_HOST, model: MODEL });
      expect(readerUsOfRow(s.counterpart.store.row(usRev))).toEqual({ host: CODEX_HOST, model: MODEL });
    } finally {
      s.counterpart.close();
    }
  });

  test("remark and core from Codex: never re-marks the counterpart's me or us away, never keeps or retires the core", async () => {
    const { s, ccId } = await twoUs("cx-remark");
    try {
      const c = s.counterpart;
      await s.call("recall", { question: "risotto Sundays", mode: "facts" });
      const away = await s.call("remember", { session: "cx-remark", remark: { id: ccId, about: "work", why: "it is work" } });
      expect((away.structuredContent["remark"] as Record<string, unknown>)["reason"]).toBe("reader-host");
      expect(c.store.row(ccId)?.about).toBe("us");
      c.store.updatePhysics(ccId, { promotedIdentity: true });
      const retire = await s.call("remember", { session: "cx-remark", core: { id: ccId, decision: "retire", why: "not needed" } });
      expect((retire.structuredContent["core"] as Record<string, unknown>)["reason"]).toBe("reader-host");
      expect(c.store.row(ccId)?.promoted_identity).toBe(1);
    } finally {
      s.counterpart.close();
    }
  });

  test("a Codex updates at a core memory or a belief is not taken (readerIdentityTarget's other branches)", async () => {
    const cc = openServer({ dir: store, scope: canonicalScope(project) });
    let coreId: string;
    let beliefId: string;
    try {
      coreId = (await cc.call("remember", { text: "The owner reads every diff before it lands.", about: "owner", saidBy: "owner" })).structuredContent["id"] as string;
      cc.counterpart.store.updatePhysics(coreId, { promotedIdentity: true });
      const b = cc.counterpart.sessionBelief({ memoryId: coreId, statement: "Careful review matters to them." });
      beliefId = b.id as string;
      expect(typeof beliefId).toBe("string");
    } finally {
      cc.counterpart.close();
    }
    await hook(base("SessionStart", "cx-branches", null, { source: "startup" }));
    const s = openServer({ dir: store, host: CODEX_HOST, scope: canonicalScope(project) });
    try {
      await s.call("session_end", { session: "cx-branches", memories: [{ content: "The owner keeps reviews small.", kind: "fact", about: "owner", saidBy: "owner" }] });
      const before = strengthNow(s.counterpart, coreId);
      const onCore = await s.call("remember", { session: "cx-branches", updates: coreId, how: "changed", text: "The owner now reads every diff before it lands, twice." });
      expect((onCore.structuredContent["updatesNotTaken"] as Record<string, unknown>)["over"]).toBe(coreId);
      expect(onCore.structuredContent["updatesNotTaken"]).toMatchObject({ reason: "counterpart-identity" });
      expect(strengthNow(s.counterpart, coreId)).toBe(before);
      const onBelief = await s.call("remember", { session: "cx-branches", updates: beliefId, how: "corrected", text: "Careful review matters to them less than speed now." });
      expect((onBelief.structuredContent["updatesNotTaken"] as Record<string, unknown>)["over"]).toBe(beliefId);
      expect(s.counterpart.store.row(beliefId)?.archived).toBe(0);
      expect(s.counterpart.store.row(beliefId)?.superseded_by ?? null).toBeNull();
    } finally {
      s.counterpart.close();
    }
  });

  test("a Codex chapter never reaches the page writer's day as the counterpart's journal", async () => {
    await hook(base("SessionStart", "cx-ch", null, { source: "startup" }));
    const s = openServer({ dir: store, host: CODEX_HOST, scope: canonicalScope(project) });
    try {
      const ch = await s.call("chapter", { session: "cx-ch", text: "I refactored the quillwort tokenizer and the owner approved it.", summary: "The quillwort tokenizer refactor landed." });
      expect(ch.structuredContent["stored"]).toBe(true);
    } finally {
      s.counterpart.close();
    }
    const cc = openServer({ dir: store, scope: canonicalScope(project) });
    try {
      const c = cc.counterpart;
      const handed = c.pageWriterInput({ about: c.store.today() });
      expect(JSON.stringify(handed)).not.toContain("quillwort");
    } finally {
      cc.counterpart.close();
    }
  });

  test("the neighbours a write is shown label a Codex note", async () => {
    const { s, noteId } = await twoUs("cx-nb");
    s.counterpart.close();
    const cc = openServer({ dir: store, scope: canonicalScope(project) });
    try {
      const r = await cc.call("remember", { text: "The owner and I review the risotto benchmark suite on Sunday evenings now." });
      const nb = (r.structuredContent["neighbours"] as Record<string, unknown>[] | undefined) ?? [];
      const it = nb.find((n) => n["id"] === noteId);
      expect(it).toBeDefined();
      expect(it?.["reader"]).toBe(LABEL_US);
    } finally {
      cc.counterpart.close();
    }
  });
});

// ── option B, every row Codex writes (re-review of 208c9b45): meta.host, and isReaderHostRow at every guard ──

const LABEL_PLAIN = `written by ${MODEL} in Codex — not mine`;

describe("option B for every row Codex writes: plain notes and chapter summaries too", () => {
  test("the readerHost flag on an MCP settle: a counterpart-written holds over the counterpart's us is refused from Codex", async () => {
    const cc0 = openServer({ dir: store, scope: canonicalScope(project) });
    let u: string;
    let p: string;
    try {
      u = (await cc0.call("remember", { text: "Mike and I pair on the parser every Tuesday.", about: "us", kind: "person" })).structuredContent["id"] as string;
      p = (await cc0.call("remember", { text: "Mike and I moved parser pairing to Thursdays." })).structuredContent["id"] as string;
    } finally {
      cc0.counterpart.close();
    }
    await hook(base("SessionStart", "cx-flag", null, { source: "startup" }));
    const s = openServer({ dir: store, host: CODEX_HOST, scope: canonicalScope(project) });
    try {
      await s.call("session_end", { session: "cx-flag", memories: [{ content: "The owner keeps reviews small.", kind: "fact", about: "owner" }] });
      const before = strengthNow(s.counterpart, u);
      await s.call("recall", { question: "parser pairing", mode: "facts" });
      for (const how of ["changed", "open"]) {
        const r = await s.call("remember", { session: "cx-flag", settle: { holds: p, over: u, how, why: "moved" } });
        const out = r.structuredContent["settle"] as Record<string, unknown>;
        expect({ how, reason: out["reason"] }).toEqual({ how, reason: "reader-over-identity" });
        expect(String(out["detail"])).toContain(`updates: ${u}`);
      }
      expect(strengthNow(s.counterpart, u)).toBe(before);
      expect(s.counterpart.store.contradictionBetween(p, u)).toBeUndefined();
    } finally {
      s.counterpart.close();
    }
  });

  test("the settle() rule on its own: a reversal toward a Codex row is refused BEFORE the standing settle is undone", async () => {
    await hook(base("SessionStart", "cx-rev", null, { source: "startup" }));
    const s = openServer({ dir: store, host: CODEX_HOST, scope: canonicalScope(project) });
    let n: string;
    try {
      n = (await s.call("remember", { session: "cx-rev", text: "Mike and I moved parser pairing to Thursdays, the owner says." })).structuredContent["id"] as string;
    } finally {
      s.counterpart.close();
    }
    const cc = openServer({ dir: store, scope: canonicalScope(project) });
    try {
      const c = cc.counterpart;
      const u = (await cc.call("remember", { text: "Mike and I pair on the parser every Tuesday.", about: "us", kind: "person" })).structuredContent["id"] as string;
      // The counterpart's us over Codex's row: allowed, and it stands.
      const first = settle(c.store, { holds: u, over: n, how: "changed", actor: "dream", actorId: "drm_a" });
      expect(first.ok).toBe(true);
      const pairId = first.ok ? first.pair : "";
      // The reversal (Codex's row over the counterpart's us) is refused, and the standing settle is left as it was.
      const back = settle(c.store, { holds: n, over: u, how: "changed", actor: "dream", actorId: "drm_b" });
      expect(back.ok ? null : back.reason).toBe("reader-over-identity");
      const pair = c.store.contradiction(pairId);
      expect(pair?.state).toBe("settled");
      expect(pair?.holds).toBe(u);
      expect(pair?.over).toBe(n);
    } finally {
      cc.counterpart.close();
    }
  });

  test("the supersede() rule on its own: the one door refuses a Codex row over the counterpart's us, whoever calls it", async () => {
    await hook(base("SessionStart", "cx-door", null, { source: "startup" }));
    const s = openServer({ dir: store, host: CODEX_HOST, scope: canonicalScope(project) });
    let n: string;
    try {
      n = (await s.call("remember", { session: "cx-door", text: "Mike and I cook risotto on Saturdays now, the owner says." })).structuredContent["id"] as string;
    } finally {
      s.counterpart.close();
    }
    const cc = openServer({ dir: store, scope: canonicalScope(project) });
    try {
      const c = cc.counterpart;
      const u = (await cc.call("remember", { text: "Mike and I cook risotto together on rainy Sundays.", about: "us", kind: "person" })).structuredContent["id"] as string;
      const before = strengthNow(c, u);
      const out = supersede(c.store, { holds: n, over: u, how: "changed", source: "slot", actor: "dream", actorId: "drm_x" });
      expect(out.ok ? null : out.reason).toBe("reader-over-identity");
      expect(strengthNow(c, u)).toBe(before);
    } finally {
      cc.counterpart.close();
    }
  });

  test("a PLAIN Codex note (no about) is never merged, gist-folded, deduped or allowed to block the counterpart; the dream labels it", async () => {
    const words = "Mike and I cook risotto on rainy Sundays, I stir and he tastes.";
    await hook(base("SessionStart", "cx-plain", null, { source: "startup" }));
    const s = openServer({ dir: store, host: CODEX_HOST, scope: canonicalScope(project) });
    let note: string;
    let note2: string;
    try {
      await s.call("session_end", { session: "cx-plain", memories: [{ content: "The owner keeps reviews small.", kind: "fact", about: "owner" }] });
      note = (await s.call("remember", { session: "cx-plain", text: words })).structuredContent["id"] as string;
      note2 = (await s.call("remember", { session: "cx-plain", text: "Mike and I always plate the risotto with lemon zest on Sundays." })).structuredContent["id"] as string;
      expect((JSON.parse(s.counterpart.store.row(note)?.meta ?? "{}") as Record<string, unknown>)["host"]).toBe(CODEX_HOST);
    } finally {
      s.counterpart.close();
    }
    const cc = openServer({ dir: store, scope: canonicalScope(project) });
    try {
      const c = cc.counterpart;
      // The same words from the counterpart land as its own us (repeats).
      const same = await cc.call("remember", { text: words, about: "us", kind: "person" });
      expect(same.structuredContent["stored"]).toBe(true);
      const twin = same.structuredContent["id"] as string;
      const u = (await cc.call("remember", { text: "Mike and I cook risotto together on rainy Sundays.", about: "us", kind: "person" })).structuredContent["id"] as string;
      const u2 = (await cc.call("remember", { text: "Mike and I eat risotto on the porch on Sundays.", about: "us", kind: "person" })).structuredContent["id"] as string;
      // Dedup: the twin stays live and the counterpart's.
      runCycle({ store: c.store, date: c.store.today() });
      expect(c.store.row(twin)?.archived).toBe(0);
      expect(c.store.row(note)?.archived).toBe(0);
      const before = strengthNow(c, u);
      const before2 = strengthNow(c, u2);
      const begun = c.dreams.begin({ session: "night" });
      if (!begun.ok) throw new Error(`begin refused: ${begun.reason}`);
      expect(JSON.stringify(begun.bundle)).toContain(LABEL_PLAIN);
      const out = c.dreams.propose({
        dream: begun.bundle.dream,
        session: "night",
        changes: [
          { action: "merge", ids: [note, u], text: "We cook risotto on rainy Sundays; I stir and Mike tastes." },
          { action: "gist", text: "Sundays are our risotto day, plated with lemon.", sources: [note2, u2], fold: true },
        ],
      });
      if (!out.ok) throw new Error("propose refused");
      expect(out.results.map((r) => r.reason)).toEqual(["reader-self-note", "reader-self-note"]);
      expect(strengthNow(c, u)).toBe(before);
      expect(strengthNow(c, u2)).toBe(before2);
    } finally {
      cc.counterpart.close();
    }
  });

  test("the fold-parts filter: a refused fold never carries Codex rows as parts", async () => {
    await hook(base("SessionStart", "cx-carry", null, { source: "startup" }));
    const s = openServer({ dir: store, host: CODEX_HOST, scope: canonicalScope(project) });
    const notes: string[] = [];
    try {
      for (const w of ["Codex wired the hosted mailer retry loop.", "Codex tuned the hosted mailer backoff."]) {
        notes.push((await s.call("remember", { session: "cx-carry", text: w })).structuredContent["id"] as string);
      }
    } finally {
      s.counterpart.close();
    }
    const cc = openServer({ dir: store, scope: canonicalScope(project) });
    try {
      const c = cc.counterpart;
      const ids: string[] = [];
      for (let i = 0; i < 2 * DREAM_TUNABLES.FOLDS; i += 1) {
        ids.push((await cc.call("remember", { text: `Release step ${String(i)} of the week went through without a hitch, number ${String(i)}.` })).structuredContent["id"] as string);
      }
      const begun = c.dreams.begin({ session: "night" });
      if (!begun.ok) throw new Error(`begin refused: ${begun.reason}`);
      const folds = Array.from({ length: DREAM_TUNABLES.FOLDS }, (_, i) => ({ action: "gist" as const, fold: true, text: `Stretch ${String(i)} shipped.`, sources: [ids[2 * i] as string, ids[2 * i + 1] as string] }));
      const out = c.dreams.propose({ dream: begun.bundle.dream, session: "night", changes: [...folds, { action: "gist", fold: true, text: "The mailer got sturdier.", sources: notes }] });
      if (!out.ok) throw new Error("propose refused");
      const last = out.results[out.results.length - 1];
      expect(last?.reason).toBe("limit-reached");
      expect(String(last?.detail)).toContain("nothing was carried");
      expect(c.store.eventLog({ name: DREAM_CARRIED_EVENT, ref: begun.bundle.dream })).toHaveLength(0);
    } finally {
      cc.counterpart.close();
    }
  });

  test("the reflection's timeline never tells a Codex chapter as my day", async () => {
    const yesterday = Date.now() - 24 * 60 * 60 * 1000;
    await hook(base("SessionStart", "cx-tl", null, { source: "startup" }));
    const s = openServer({ dir: store, host: CODEX_HOST, scope: canonicalScope(project), storeNow: () => yesterday });
    try {
      const r = await s.call("chapter", { session: "cx-tl", text: "I rebuilt the obsidianwing exporter while the owner reviewed.", summary: "Rebuilt the obsidianwing exporter." });
      expect(r.structuredContent["stored"]).toBe(true);
    } finally {
      s.counterpart.close();
    }
    const cc = openServer({ dir: store, scope: canonicalScope(project) });
    try {
      const c = cc.counterpart;
      await cc.call("remember", { text: "The owner asked for a quieter build log." });
      const begun = c.dreams.begin({ session: "night" });
      if (!begun.ok) throw new Error(`begin refused: ${begun.reason}`);
      expect(c.dreams.journal({ dream: begun.bundle.dream, session: "night", title: "t", text: "I dreamed of a lamp." }).ok).toBe(true);
      const rb = c.reflections.begin({ session: "night", dream: begun.bundle.dream });
      if (!rb.ok) throw new Error(`reflect begin refused: ${String(rb.reason)}`);
      const timeline = JSON.stringify((rb.bundle as unknown as Record<string, unknown>)["timeline"]);
      expect(timeline).not.toContain("obsidianwing");
    } finally {
      cc.counterpart.close();
    }
  });

  test("a Codex chapter's summary carries the host: never settled over the counterpart's us, never core, and no night reads the chapter as mine", async () => {
    const cc0 = openServer({ dir: store, scope: canonicalScope(project) });
    let u: string;
    try {
      u = (await cc0.call("remember", { text: "Mike and I ship releases on Thursday evenings.", about: "us", kind: "person" })).structuredContent["id"] as string;
    } finally {
      cc0.counterpart.close();
    }
    await hook(base("SessionStart", "cx-chs", null, { source: "startup" }));
    const s = openServer({ dir: store, host: CODEX_HOST, scope: canonicalScope(project) });
    let sum: string;
    try {
      const r = await s.call("chapter", { session: "cx-chs", text: "A chapter: the owner and I shipped the zephyrine release on Wednesday evening.", summary: "The owner and I shipped the zephyrine release on Wednesday evening.", about: "us" });
      expect(r.structuredContent["stored"]).toBe(true);
      sum = (r.structuredContent["summary"] as Record<string, unknown>)["memoryId"] as string;
      expect((JSON.parse(s.counterpart.store.row(sum)?.meta ?? "{}") as Record<string, unknown>)["host"]).toBe(CODEX_HOST);
    } finally {
      s.counterpart.close();
    }
    const cc = openServer({ dir: store, scope: canonicalScope(project) });
    try {
      const c = cc.counterpart;
      const before = strengthNow(c, u);
      const direct = settle(c.store, { holds: sum, over: u, how: "changed", actor: "dream", actorId: "drm_x" });
      expect(direct.ok ? null : direct.reason).toBe("reader-over-identity");
      expect(strengthNow(c, u)).toBe(before);
      const begun = c.dreams.begin({ session: "night" });
      if (!begun.ok) throw new Error(`begin refused: ${begun.reason}`);
      const dreamBundle = JSON.stringify(begun.bundle);
      // The chapter is not a dream's journal entry; its summary, if shown, is labelled.
      expect(dreamBundle.includes("A chapter: the owner and I shipped")).toBe(false);
      const out = c.dreams.propose({ dream: begun.bundle.dream, session: "night", changes: [{ action: "nominate-core", id: sum, why: "who we are" }] });
      if (!out.ok) throw new Error("propose refused");
      expect(out.results[0]?.ok).toBe(false);
      expect(c.store.row(sum)?.promoted_identity).toBe(0);
      expect(c.dreams.journal({ dream: begun.bundle.dream, session: "night", title: "t", text: "I dreamed of a lamp." }).ok).toBe(true);
      const rb = c.reflections.begin({ session: "night", dream: begun.bundle.dream });
      if (!rb.ok) throw new Error(`reflect begin refused: ${String(rb.reason)}`);
      expect(JSON.stringify(rb.bundle).includes("A chapter: the owner and I shipped")).toBe(false);
      // Neither night holds the Codex chapter as a journal entry of mine.
      expect(JSON.stringify(begun.bundle.chapters)).not.toContain("zephyrine");
      expect(JSON.stringify((rb.bundle as unknown as Record<string, unknown>)["chapters"])).not.toContain("zephyrine");
      expect(JSON.stringify(c.pageWriterInput({ about: c.store.today() })).includes("zephyrine")).toBe(false);
    } finally {
      cc.counterpart.close();
    }
  });
});

describe("the envelope", () => {
  test("only the measured shapes", () => {
    expect(codexDelivery("session-start", { injection: "x", ask: null }, {})).toBe(JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: "x" } }));
    expect(codexDelivery("stop", { injection: "", ask: "ask" }, {})).toBe(JSON.stringify({ decision: "block", reason: "ask" }));
    expect(codexDelivery("stop", { injection: "", ask: "ask" }, { stop_hook_active: true })).toBe("");
    expect(codexDelivery("session-end", { injection: "x", ask: "y" }, {})).toBe("");
    expect(codexStopAsk("s1", 3, undefined)).toContain("a model in Codex");
  });
});

// ── import direction ───────────────────────────────────────────────────────

describe("adapters/codex is a sibling, not a fork", () => {
  test("its library files import no other adapter (only its entry point borrows Claude Code's readers)", () => {
    const dir = resolve(import.meta.dir, "../src/adapters/codex");
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".ts"))) {
      const text = readFileSync(join(dir, f), "utf8");
      expect({ f, bad: /from "\.\.\/(claude-code|mcp|cli|dashboard|remote)\//.test(text) }).toEqual({ f, bad: false });
    }
  });
});

// ── PC1: a pause holds in capture, in Codex too ─────────────────────────────

describe("PC1: a pause holds in Codex's capture", () => {
  /** Every string under the store, as bytes. */
  const grep = (needle: string): number => {
    let hits = 0;
    const walk = (d: string): void => {
      if (!existsSync(d)) return;
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const p = join(d, e.name);
        if (e.isDirectory()) walk(p);
        else hits += readFileSync(p).toString("latin1").split(needle).length - 1;
      }
    };
    walk(store);
    return hits;
  };
  const setMode = (mode: "on" | "paused", dir = project): void => {
    const file = join(root, "cp", "scopes.json");
    writeScopes(file, setScope(readScopes(file).registry, dir, mode, { at: new Date().toISOString() }));
  };

  test("typed while paused, captured at the Stop after the resume: refused; on turns kept", async () => {
    let n = 0;
    const now = (): string => new Date(Date.now() + (n += 1) * 1000).toISOString();
    const head = rolloutLines("cx-pc1", []).slice(0, -1).map((l) => ({ ...l, timestamp: now() }));
    const turn = (said: string, answered: string): Line[] =>
      [msg("user", said, ["user.text"], { type: "user" }, 0), msg("assistant", answered, ["unknown"], null, 0)].map((l) => ({ ...l, timestamp: now() }));
    const path = writeRollout("cx-pc1", head);
    const add = (lines: Line[]): void => {
      writeFileSync(path, `${readFileSync(path, "utf8")}${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
    };
    setMode("on");
    await hook(base("SessionStart", "cx-pc1", path, { source: "startup" }));
    await hook(base("UserPromptSubmit", "cx-pc1", path, { prompt: "ROMEO-ON rename the module", turn_id: "t1" }));
    add(turn("ROMEO-ON rename the module", "renamed"));
    await hook(base("Stop", "cx-pc1", path, { turn_id: "t1", stop_hook_active: false }));
    setMode("paused");
    expect((await hook(base("UserPromptSubmit", "cx-pc1", path, { prompt: "SECRET-CX keep this out", turn_id: "t2" }))).outcome).toBe("scope-off");
    add(turn("SECRET-CX keep this out", "SECRET-CX-REPLY"));
    setMode("on");
    await hook(base("UserPromptSubmit", "cx-pc1", path, { prompt: "SIERRA-ON back on", turn_id: "t3" }));
    add(turn("SIERRA-ON back on", "ok"));
    await hook(base("Stop", "cx-pc1", path, { turn_id: "t3", stop_hook_active: false }));
    expect(grep("ROMEO-ON")).toBeGreaterThan(0);
    expect(grep("SIERRA-ON")).toBeGreaterThan(0);
    expect(grep("SECRET-CX")).toBe(0);
  });

  test("the same words with no reply between: a paused copy is refused, a second on one is kept", async () => {
    const entry = (role: "user" | "assistant", said: string, at = Date.now()): Line =>
      ({ ...(role === "user" ? msg("user", said, ["user.text"], { type: "user" }, 0) : msg("assistant", said, ["unknown"], null, 0)), timestamp: new Date(at).toISOString() });
    const path = writeRollout("cx-again", rolloutLines("cx-again", []).slice(0, -1).map((l) => ({ ...l, timestamp: new Date().toISOString() })));
    const add = (...lines: Line[]): void => {
      writeFileSync(path, `${readFileSync(path, "utf8")}${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
    };
    const submit = (id: string) => hook(base("UserPromptSubmit", "cx-again", path, { prompt: "continue", turn_id: id }));
    setMode("on");
    await hook(base("SessionStart", "cx-again", path, { source: "startup" }));
    // Markers kept for an hour already, so the backdated prompt needs one.
    writeFileSync(join(store, "spans", "prompt-marks-since.json"), `${JSON.stringify({ since: Date.now() - 3_600_000 })}\n`);
    await submit("t1");
    add(entry("user", "continue", Date.now() - 60_000));
    await submit("t2");
    add(entry("user", "continue"), entry("assistant", "KEPT-SECOND"));
    setMode("paused");
    await submit("t3");
    add(entry("user", "continue"));
    Bun.sleepSync(5);
    setMode("on");
    await submit("t4");
    add(entry("assistant", "SECRET-LATE"), entry("user", "continue"), entry("assistant", "KEPT-FOURTH"));
    await hook(base("Stop", "cx-again", path, { turn_id: "t4", stop_hook_active: false }));
    expect(grep("KEPT-SECOND")).toBeGreaterThan(0);
    expect(grep("KEPT-FOURTH")).toBeGreaterThan(0);
    expect(grep("SECRET-LATE")).toBe(0);
  });

  for (const [name, after, kept] of [["ten minutes", 600_000, false], ["a minute", 60_000, true]] as const) {
    test(`markers expire: a prompt stamped ${name} after its marker is ${kept ? "kept" : "refused, with its reply"}`, async () => {
      const stamped = (l: Line, at: number): Line => ({ ...l, timestamp: new Date(at).toISOString() });
      const path = writeRollout("cx-exp", rolloutLines("cx-exp", []).slice(0, -1).map((l) => stamped(l, Date.now())));
      setMode("on");
      await hook(base("SessionStart", "cx-exp", path, { source: "startup" }));
      await hook(base("UserPromptSubmit", "cx-exp", path, { prompt: "continue", turn_id: "t1" }));
      if (!kept) {
        setMode("paused");
        await hook(base("UserPromptSubmit", "cx-exp", path, { prompt: "continue", turn_id: "t2" }));
      }
      const at = Date.now() + after;
      const lines = [stamped(msg("user", "continue", ["user.text"], { type: "user" }, 0), at), stamped(msg("assistant", "REPLY-CX", ["unknown"], null, 0), at + 1)];
      writeFileSync(path, `${readFileSync(path, "utf8")}${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
      setMode("on");
      await hook(base("Stop", "cx-exp", path, { turn_id: "t2", stop_hook_active: false }));
      expect(grep("REPLY-CX") > 0).toBe(kept);
    });
  }

  test("a subfolder with its own setting, paused and turned on again: its pause is the one read", async () => {
    const sub = join(project, "sub");
    mkdirSync(sub, { recursive: true });
    const line = (role: "user" | "assistant", said: string): Line =>
      ({ ...(role === "user" ? msg("user", said, ["user.text"], { type: "user" }, 0) : msg("assistant", said, ["unknown"], null, 0)), timestamp: new Date().toISOString() });
    const path = writeRollout("cx-sub", rolloutLines("cx-sub", []).slice(0, -1).map((l) => ({ ...l, timestamp: new Date().toISOString() })));
    const add = (...lines: Line[]): void => {
      writeFileSync(path, `${readFileSync(path, "utf8")}${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
    };
    setMode("on");
    await hook(base("SessionStart", "cx-sub", path, { source: "startup" }));
    setMode("paused", sub);
    expect((await hook(base("UserPromptSubmit", "cx-sub", path, { prompt: "continue", turn_id: "t1", cwd: sub }))).outcome).toBe("scope-off");
    add(line("user", "continue"));
    Bun.sleepSync(20);
    setMode("on", sub);
    await hook(base("UserPromptSubmit", "cx-sub", path, { prompt: "continue", turn_id: "t2", cwd: sub }));
    add(line("assistant", "SECRET-LATE"), line("user", "continue"), line("assistant", "KEPT-SECOND"));
    await hook(base("Stop", "cx-sub", path, { turn_id: "t2", stop_hook_active: false, cwd: sub }));
    expect(grep("SECRET-LATE")).toBe(0);
    expect(grep("KEPT-SECOND")).toBeGreaterThan(0);
  });

  test("PC2b: the first Stop ask after a resume says memory was paused, once", async () => {
    // Stamped when written, as the host does, so the paused prompt falls before the resume's `since`.
    const head = rolloutLines("cx-pc2", []).slice(0, -1).map((l) => ({ ...l, timestamp: new Date().toISOString() }));
    const turn = (said: string, answered: string): Line[] =>
      [msg("user", said, ["user.text"], { type: "user" }, 0), msg("assistant", answered, ["unknown"], null, 0)].map((l) => ({ ...l, timestamp: new Date().toISOString() }));
    const path = writeRollout("cx-pc2", head);
    const add = (lines: Line[]): void => {
      writeFileSync(path, `${readFileSync(path, "utf8")}${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
    };
    const say = async (text: string, id: string): Promise<void> => {
      await hook(base("UserPromptSubmit", "cx-pc2", path, { prompt: text, turn_id: id }));
      add(turn(text, `ok ${id}`));
    };
    setMode("on");
    await hook(base("SessionStart", "cx-pc2", path, { source: "startup" }));
    await say("TANGO-ON first", "t1");
    setMode("paused");
    await say("SECRET-CX2 keep this out", "t2");
    Bun.sleepSync(5);
    setMode("on");
    for (let i = 3; i < 9; i++) await say(`UNIFORM-ON ${String(i)}`, `t${String(i)}`);
    const first = await hook(base("Stop", "cx-pc2", path, { turn_id: "t8", stop_hook_active: false }));
    expect(first.stdout).toContain("Memory was paused for part of this session");
    expect(grep("SECRET-CX2")).toBe(0);
    for (let i = 9; i < 20; i++) await say(`VICTOR-ON ${String(i)} ${"words ".repeat(400)}`, `t${String(i)}`);
    const second = await hook(base("Stop", "cx-pc2", path, { turn_id: "t19", stop_hook_active: false }));
    expect(second.stdout).not.toContain("Memory was paused for part of this session");
  });
});
