/**
 * PC1 (2026-12-07): A PAUSE HOLDS IN CAPTURE.
 *
 * The rule: a turn is captured only if memory was on when the person TYPED it
 * (an on-marker written by UserPromptSubmit in an on folder), and an
 * on-boundary follows. Everything else is sealed: the cursor passes it, and no
 * byte of it reaches the store.
 *
 * Every test here runs REAL hook processes (`bin/hook.ts`) against a temp
 * store, with a temp registry and temp transcripts shaped like the host's
 * (`type`, `origin.kind`, `promptSource`, `timestamp`). The negatives read the
 * store's bytes (`grepStore`); every negative has a positive beside it, so a
 * build that refused everything fails too.
 *
 * Stop spawns the detached worker, whose open store races the next hook
 * process (`scopes.test.ts`, F1). The configuration's `watchdogMs` is set past
 * the claim staleness, which `planSpawn` refuses — no worker, no race, and the
 * boundary itself is the real Stop path.
 */
import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { canonicalScopePath, scopesPath } from "../src/adapters/scopes.js";
import { parseTranscript } from "../src/adapters/claude-code/transcript.js";
import { promptKey } from "../src/core/remember/index.js";
import { midTurnPeerReminder } from "./host-frames-fixture.js";

setDefaultTimeout(120_000);

const HOOK_SCRIPT = resolve(import.meta.dir, "../src/adapters/claude-code/bin/hook.ts");

let work: string;
let store: string;
let configPath: string;
let home: string;
let emptyBin: string;
let project: string;
let transcript: string;

beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), "counterparts-pc1-"));
  home = join(work, "home");
  mkdirSync(home, { recursive: true });
  emptyBin = join(work, "bin");
  mkdirSync(emptyBin, { recursive: true });
  store = join(work, "store");
  configPath = join(work, "claude-code.json");
  // `watchdogMs` past the claim staleness: the worker is refused (see header).
  writeFileSync(configPath, JSON.stringify({ dataDir: store, injectionBudgetBytes: 9000, watchdogMs: 1e12 }), "utf8");
  project = join(work, "project");
  mkdirSync(project, { recursive: true });
  transcript = join(work, "transcript.jsonl");
  setMode(project, "on");
});

afterEach(() => {
  rmSync(work, { recursive: true, force: true });
});

// ── the registry ─────────────────────────────────────────────────────────────

const modes = new Map<string, string>();

function setMode(dir: string, mode: "on" | "off" | "paused" | "observer"): void {
  modes.set(canonicalScopePath(dir), mode);
  const scopes: Record<string, unknown> = {};
  for (const [k, m] of modes) {
    scopes[k] = { mode: m, since: new Date().toISOString(), ...(m === "paused" ? { resumeTo: "on" } : {}) };
  }
  writeFileSync(scopesPath(configPath), `${JSON.stringify({ version: 1, scopes }, null, 2)}\n`, "utf8");
}

beforeEach(() => modes.clear());

// ── the transcript, shaped like the host's ──────────────────────────────────

// Stamped as the host does, at the time of writing (PC2: a marker binds a
// start sent no later than `PROMPT_MARK_WINDOW_MS` after it), and never twice alike.
let clock = 0;
const stamp = (at?: number): string => new Date(at ?? (clock = Math.max(clock + 1, Date.now()))).toISOString();

function typed(text: string, at?: number): Record<string, unknown> {
  return {
    type: "user",
    uuid: randomUUID(),
    timestamp: stamp(at),
    promptSource: "typed",
    origin: { kind: "human" },
    message: { role: "user", content: text },
  };
}

function reply(text: string, at?: number): Record<string, unknown> {
  return {
    type: "assistant",
    uuid: randomUUID(),
    timestamp: stamp(at),
    message: { role: "assistant", model: "claude-test", content: [{ type: "text", text }] },
  };
}

/** A prompt typed while the model worked, absorbed into the running turn. */
function absorbed(text: string): Record<string, unknown> {
  return {
    type: "attachment",
    uuid: randomUUID(),
    timestamp: stamp(),
    attachment: { type: "queued_command", commandMode: "prompt", origin: { kind: "human" }, prompt: text },
  };
}

function append(...entries: Record<string, unknown>[]): void {
  appendFileSync(transcript, entries.map((e) => `${JSON.stringify(e)}\n`).join(""), "utf8");
}

// ── the hooks ────────────────────────────────────────────────────────────────

function runHook(
  event: string,
  session: string,
  opts: { cwd?: string; prompt?: string } = {},
): { code: number; stdout: string; stderr: string } {
  const payload = {
    hook_event_name: event,
    session_id: session,
    cwd: opts.cwd ?? project,
    transcript_path: transcript,
    ...(opts.prompt === undefined ? {} : { prompt: opts.prompt }),
    ...(event === "Stop" ? { stop_hook_active: false } : {}),
  };
  const r = spawnSync(process.execPath, ["run", HOOK_SCRIPT, "--config", configPath], {
    input: JSON.stringify(payload),
    encoding: "utf8",
    env: {
      PATH: emptyBin,
      HOME: home,
      USERPROFILE: home,
      BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0",
      CLAUDE_PROJECT_DIR: project,
    },
    timeout: 60_000,
  });
  const out = { code: r.status ?? -1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
  expect(out.code).toBe(0);
  return out;
}

/** The person types `text`: UserPromptSubmit fires, then the host writes the entry. */
function type(session: string, text: string, opts: { cwd?: string; replyText?: string } = {}): void {
  // Stamped before the hook runs, as the host does (measured 12-07: ~170 ms before the marker).
  const entry = typed(text);
  runHook("UserPromptSubmit", session, { prompt: text, ...(opts.cwd === undefined ? {} : { cwd: opts.cwd }) });
  append(entry, reply(opts.replyText ?? `reply to: ${text.slice(0, 40)}`));
}

/** How many times `needle` appears anywhere under the store, as bytes. */
function grepStore(needle: string): number {
  let hits = 0;
  const walk = (d: string): void => {
    if (!existsSync(d)) return;
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, entry.name);
      if (entry.isDirectory()) walk(p);
      else {
        try {
          hits += readFileSync(p).toString("latin1").split(needle).length - 1;
        } catch {
          /* a file made unreadable on purpose (item 7's test) */
        }
      }
    }
  };
  walk(store);
  return hits;
}

// ═════════════════════════════════════════════════════════════════════════════

describe("a pause holds in capture (PC1)", () => {
  test("pause, type, resume, Stop: nothing typed while paused reaches the store; on turns do", () => {
    runHook("SessionStart", "s1");
    type("s1", "ALPHA-ON the first thing said while memory is on");
    runHook("Stop", "s1");
    expect(grepStore("ALPHA-ON")).toBeGreaterThan(0);

    setMode(project, "paused");
    type("s1", "SECRET-PAUSED the contract number is 4471", { replyText: "SECRET-REPLY noted, 4471" });
    runHook("Stop", "s1");

    setMode(project, "on");
    type("s1", "BRAVO-ON back on now");
    runHook("Stop", "s1");

    expect(grepStore("BRAVO-ON")).toBeGreaterThan(0);
    expect(grepStore("SECRET-PAUSED")).toBe(0);
    expect(grepStore("SECRET-REPLY")).toBe(0);
  });

  test("starts on, paused before its first Stop, resumed, session ends with no new prompt: only the on turn is captured", () => {
    runHook("SessionStart", "s2");
    type("s2", "CHARLIE-ON typed while on");
    setMode(project, "paused");
    runHook("Stop", "s2");
    type("s2", "SECRET-TWO typed while paused", { replyText: "SECRET-TWO-REPLY" });
    runHook("Stop", "s2");
    setMode(project, "on");
    runHook("SessionEnd", "s2");

    expect(grepStore("CHARLIE-ON")).toBeGreaterThan(0);
    expect(grepStore("SECRET-TWO")).toBe(0);
  });

  test("the brief's case 2 literally: on at start, paused before ANY prompt, resumed, session ends: nothing captured", () => {
    runHook("SessionStart", "s2b");
    expect(existsSync(join(store, "spans", "prompt-marks-since.json"))).toBe(true);
    setMode(project, "paused");
    type("s2b", "SECRET-FIRST typed before any on prompt", { replyText: "SECRET-FIRST-REPLY" });
    runHook("Stop", "s2b");
    setMode(project, "on");
    runHook("SessionEnd", "s2b");
    expect(grepStore("SECRET-FIRST")).toBe(0);
    expect(grepStore('"refusedPrompts":1')).toBeGreaterThan(0);
  });

  test("the straddle: typed while paused, its boundary after the resume, is refused (PreCompact)", () => {
    runHook("SessionStart", "s3");
    type("s3", "DELTA-ON an ordinary turn");
    runHook("PreCompact", "s3");
    expect(grepStore("DELTA-ON")).toBeGreaterThan(0);

    setMode(project, "paused");
    runHook("UserPromptSubmit", "s3", { prompt: "SECRET-STRADDLE do not keep this" });
    setMode(project, "on");
    append(typed("SECRET-STRADDLE do not keep this"), reply("SECRET-STRADDLE-REPLY"));
    runHook("PreCompact", "s3");
    expect(grepStore("SECRET-STRADDLE")).toBe(0);

    type("s3", "ECHO-ON after the straddle");
    runHook("PreCompact", "s3");
    expect(grepStore("ECHO-ON")).toBeGreaterThan(0);
    expect(grepStore("SECRET-STRADDLE")).toBe(0);
  });

  test("cd into an off subfolder, type, cd back, Stop: nothing typed in the off folder is captured", () => {
    const sub = join(project, "private");
    mkdirSync(sub, { recursive: true });
    setMode(sub, "off");
    runHook("SessionStart", "s4");
    type("s4", "FOXTROT-ON in the project");
    type("s4", "SECRET-OFF typed in the off subfolder", { cwd: sub, replyText: "SECRET-OFF-REPLY" });
    type("s4", "GOLF-ON back in the project");
    runHook("Stop", "s4");

    expect(grepStore("FOXTROT-ON")).toBeGreaterThan(0);
    expect(grepStore("GOLF-ON")).toBeGreaterThan(0);
    expect(grepStore("SECRET-OFF")).toBe(0);
  });

  test("a prompt absorbed mid-turn rides with its turn: kept in an on turn, refused in a paused one", () => {
    runHook("SessionStart", "s5");
    runHook("UserPromptSubmit", "s5", { prompt: "HOTEL-ON start a long task" });
    append(typed("HOTEL-ON start a long task"), absorbed("HOTEL-ABSORBED also check the tests"), reply("done"));
    runHook("Stop", "s5");
    expect(grepStore("HOTEL-ABSORBED")).toBeGreaterThan(0);

    setMode(project, "paused");
    runHook("UserPromptSubmit", "s5", { prompt: "SECRET-TURN paused task" });
    append(typed("SECRET-TURN paused task"), absorbed("SECRET-ABSORBED and this"), reply("SECRET-TURN-REPLY"));
    runHook("Stop", "s5");
    setMode(project, "on");
    type("s5", "INDIA-ON back");
    runHook("Stop", "s5");
    expect(grepStore("INDIA-ON")).toBeGreaterThan(0);
    expect(grepStore("SECRET-ABSORBED")).toBe(0);
    expect(grepStore("SECRET-TURN")).toBe(0);
  });

  test("the same words typed on and then paused: the paused copy cannot borrow the on marker", () => {
    runHook("SessionStart", "s6");
    type("s6", "yes", { replyText: "JULIET-ON-REPLY" });
    runHook("Stop", "s6");
    setMode(project, "paused");
    type("s6", "yes", { replyText: "SECRET-YES-REPLY" });
    setMode(project, "on");
    type("s6", "KILO-ON");
    runHook("Stop", "s6");
    expect(grepStore("JULIET-ON-REPLY")).toBeGreaterThan(0);
    expect(grepStore("KILO-ON")).toBeGreaterThan(0);
    expect(grepStore("SECRET-YES-REPLY")).toBe(0);
  });

  test("joined late (paused from the start, resumed mid-session): the paused stretch is still sealed", () => {
    setMode(project, "paused");
    runHook("SessionStart", "s7");
    type("s7", "SECRET-EARLY before anything was on");
    runHook("Stop", "s7");
    expect(existsSync(store)).toBe(false);
    setMode(project, "on");
    runHook("PreCompact", "s7");
    expect(grepStore("SECRET-EARLY")).toBe(0);
    type("s7", "LIMA-ON now on");
    runHook("PreCompact", "s7");
    expect(grepStore("LIMA-ON")).toBeGreaterThan(0);
    expect(grepStore("SECRET-EARLY")).toBe(0);
  });

  test("text from before this build keeps the old rule: typed before the store's first marker, captured with none", () => {
    runHook("SessionStart", "s8");
    const hourAgo = Date.now() - 3_600_000;
    append(typed("MIKE-PRE-MARKER typed before the upgrade", hourAgo), reply("MIKE-PRE-REPLY", hourAgo + 1000));
    // The store's first marker, written now: everything typed before it keeps the Stop-only rule.
    type("s8", "PAPA-ON the first prompt this build saw");
    runHook("Stop", "s8");
    expect(existsSync(join(store, "spans", "prompt-marks-since.json"))).toBe(true);
    expect(grepStore("MIKE-PRE-MARKER")).toBeGreaterThan(0);
    expect(grepStore("MIKE-PRE-REPLY")).toBeGreaterThan(0);
    expect(grepStore("PAPA-ON")).toBeGreaterThan(0);
  });

  test("after the store's first marker, a typed prompt with no marker is refused even with no timestamp", () => {
    runHook("SessionStart", "s11");
    type("s11", "QUEBEC-ON");
    setMode(project, "paused");
    const { timestamp: _t, ...bare } = typed("SECRET-NO-TIME typed while paused");
    append(bare, reply("SECRET-NO-TIME-REPLY"));
    setMode(project, "on");
    runHook("Stop", "s11");
    expect(grepStore("QUEBEC-ON")).toBeGreaterThan(0);
    expect(grepStore("SECRET-NO-TIME")).toBe(0);
  });

  test("a legacy bare transcript line (no metadata) keeps the old rule", () => {
    runHook("SessionStart", "s9");
    append({ role: "user", content: "NOVEMBER-BARE an old-shaped line" }, { role: "assistant", content: "NOVEMBER-BARE-REPLY" });
    runHook("Stop", "s9");
    expect(grepStore("NOVEMBER-BARE")).toBeGreaterThan(0);
  });

  test("the boundary row counts what it refused", () => {
    runHook("SessionStart", "s10");
    type("s10", "OSCAR-ON");
    setMode(project, "paused");
    type("s10", "SECRET-COUNTED");
    setMode(project, "on");
    runHook("Stop", "s10");
    expect(grepStore("SECRET-COUNTED")).toBe(0);
    expect(grepStore("OSCAR-ON")).toBeGreaterThan(0);
    expect(grepStore('"refusedPrompts":1')).toBeGreaterThan(0);
  });
});

// ── review of #969: five holes, each pinned through the real hooks ──────────

describe("review of #969 (PC1 fix round)", () => {
  test("2. a bare /compact echo opens no stretch: host-started turns after it are kept in an on folder", () => {
    runHook("SessionStart", "r2");
    type("r2", "UNIFORM-ON before the compaction");
    runHook("Stop", "r2");
    // `/compact`: the host's bare echo (no metadata; the prompt hook never fires for it).
    append({ type: "user", uuid: randomUUID(), timestamp: stamp(), message: { role: "user", content: "<command-name>/compact</command-name>\n<command-message>compact</command-message>\n<command-args></command-args>" } });
    runHook("PreCompact", "r2");
    append(
      { type: "user", uuid: randomUUID(), timestamp: stamp(), origin: { kind: "task-notification" }, message: { role: "user", content: "<task-notification><summary>VICTOR-TASK done</summary></task-notification>" } },
      reply("VICTOR-REPLY the background task finished"),
    );
    runHook("Stop", "r2");
    expect(grepStore("UNIFORM-ON")).toBeGreaterThan(0);
    expect(grepStore("VICTOR-REPLY")).toBeGreaterThan(0);
    expect(grepStore('"refusedPrompts"')).toBe(0);
  });

  test("3. a `!` shell line typed while paused never reaches the store, nor its output", () => {
    runHook("SessionStart", "r3");
    type("r3", "WHISKEY-ON an on turn");
    setMode(project, "paused");
    append(
      { type: "user", uuid: randomUUID(), timestamp: stamp(), message: { role: "user", content: "<bash-input>echo SECRET-BANG</bash-input>" } },
      { type: "user", uuid: randomUUID(), timestamp: stamp(), message: { role: "user", content: "<bash-stdout>SECRET-BANG</bash-stdout><bash-stderr></bash-stderr>" } },
    );
    setMode(project, "on");
    type("r3", "YANKEE-ON back on");
    runHook("Stop", "r3");
    expect(grepStore("WHISKEY-ON")).toBeGreaterThan(0);
    expect(grepStore("YANKEE-ON")).toBeGreaterThan(0);
    expect(grepStore("SECRET-BANG")).toBe(0);
  });

  test("4. an absorbed prompt's marker cannot vouch for a later typed copy of its words", () => {
    runHook("SessionStart", "r4");
    runHook("UserPromptSubmit", "r4", { prompt: "ZULU-ON start the long task" });
    append(typed("ZULU-ON start the long task"));
    // Typed mid-turn while on: the hook fires (measured), the host absorbs it.
    runHook("UserPromptSubmit", "r4", { prompt: "yes" });
    append(absorbed("yes"), reply("ZULU-REPLY done"));
    runHook("Stop", "r4");
    // Paused out of band; "yes" typed again: no marker.
    setMode(project, "paused");
    append(typed("yes"), reply("SECRET-YES-AGAIN"));
    setMode(project, "on");
    type("r4", "ALFA-ON back");
    runHook("Stop", "r4");
    expect(grepStore("ZULU-REPLY")).toBeGreaterThan(0);
    expect(grepStore("ALFA-ON")).toBeGreaterThan(0);
    expect(grepStore("SECRET-YES-AGAIN")).toBe(0);
  });

  test("5. a typed prompt that mentions <command-name> mid-sentence is still typed words, and kept", () => {
    runHook("SessionStart", "r5");
    type("r5", "BRAVO-LITERAL why does the echo carry <command-name>/compact</command-name> in it?", { replyText: "BRAVO-LITERAL-REPLY" });
    runHook("Stop", "r5");
    expect(grepStore("BRAVO-LITERAL-REPLY")).toBeGreaterThan(0);
  });

  test.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "7. a marker file that will not read holds the cursor: nothing is lost, it is captured once it reads",
    () => {
      runHook("SessionStart", "r7");
      type("r7", "CHARLIE-HELD typed on");
      const spans = join(store, "spans");
      const files = readdirSync(spans, { withFileTypes: true })
        .filter((e) => e.isDirectory() && e.name !== "cursors")
        .map((e) => join(spans, e.name, "prompts.jsonl"))
        .filter((f) => existsSync(f));
      expect(files.length).toBe(1);
      const file = files[0] as string;
      chmodSync(file, 0o000);
      try {
        runHook("Stop", "r7");
        expect(grepStore("CHARLIE-HELD")).toBe(0);
      } finally {
        chmodSync(file, 0o600);
      }
      runHook("Stop", "r7");
      expect(grepStore("CHARLIE-HELD")).toBeGreaterThan(0);
    },
  );
});

// ── the read-only upper-bound tool, on fixtures only ────────────────────────

describe("tools/pc1-upper-bound.ts", () => {
  const TOOL = resolve(import.meta.dir, "../tools/pc1-upper-bound.ts");
  const runTool = (args: string[]): { code: number; out: string; err: string } => {
    const r = spawnSync(process.execPath, ["run", TOOL, ...args], {
      encoding: "utf8",
      env: { PATH: emptyBin, HOME: home, USERPROFILE: home, BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0" },
      timeout: 60_000,
    });
    return { code: r.status ?? -1, out: r.stdout ?? "", err: r.stderr ?? "" };
  };

  test("it refuses to run without --dir, and refuses a live store's path", () => {
    const none = runTool(["--projects", join(work, "projects")]);
    expect(none.code).toBe(2);
    expect(none.err).toContain("--dir is required");
    const live = join(home, ".counterparts");
    mkdirSync(live, { recursive: true });
    writeFileSync(join(live, "counterparts.sqlite"), "");
    const refused = runTool(["--dir", live, "--projects", join(work, "projects")]);
    expect(refused.code).toBe(2);
    expect(refused.err).toContain("live store");
  });

  test("it counts a stretch captured by somebody else's Stop, and prints counts only", () => {
    // Shaped like a pre-PC1 store: no marker was ever written, so the old
    // rule captures the stretch whose own Stop never ran inside memory.
    const projects = join(work, "projects", "-project");
    mkdirSync(projects, { recursive: true });
    transcript = join(projects, "s-ub.jsonl");
    runHook("SessionStart", "s-ub");
    // Stamped before the store's cut: pre-PC1 text, under the old rule.
    const t0 = Date.now() - 3_600_000;
    append(typed("UB-ONE an on turn", t0), reply("ok", t0 + 1000));
    runHook("Stop", "s-ub");
    append(typed("UB-SECRET typed while paused, its Stop silent", t0 + 2000), reply("UB-SECRET-REPLY", t0 + 3000));
    append(typed("UB-THREE back on", t0 + 4000), reply("ok", t0 + 5000));
    runHook("Stop", "s-ub");
    expect(grepStore("UB-SECRET")).toBeGreaterThan(0);
    const before = readFileSync(transcript, "utf8");
    const r = runTool(["--dir", store, "--projects", join(work, "projects")]);
    expect(r.err).toBe("");
    expect(r.code).toBe(0);
    expect(r.out).toContain("with no Stop of their own (upper bound): 1, in 1 sessions");
    expect(r.out).toContain("prompt stretches in captured slices: 3");
    expect(r.out).not.toContain("UB-");
    expect(r.out).not.toContain("s-ub");
    expect(readFileSync(transcript, "utf8")).toBe(before);
    expect(r.out).toContain("process logs, ~7 days): 0");
  });

  test("it narrows by the scope tool's pause from the process log (sessions/log)", () => {
    const projects = join(work, "projects", "-project");
    mkdirSync(projects, { recursive: true });
    transcript = join(projects, "s-ub2.jsonl");
    runHook("SessionStart", "s-ub2");
    const t0 = Date.now() - 3_600_000;
    append(typed("UB2-ONE", t0), reply("ok", t0 + 1000));
    runHook("Stop", "s-ub2");
    append(typed("UB2-SECRET", t0 + 2000), reply("x", t0 + 3000));
    append(typed("UB2-THREE", t0 + 4000), reply("ok", t0 + 5000));
    runHook("Stop", "s-ub2");
    const logs = join(store, "sessions", "log");
    mkdirSync(logs, { recursive: true });
    appendFileSync(
      join(logs, "2026-01-01.log"),
      `${JSON.stringify({ at: new Date(t0 + 1500).toISOString(), proc: "mcp", pid: 1, session: "s-ub2", name: "mcp.scope.set", data: { mode: "paused" } })}\n`,
    );
    const r = runTool(["--dir", store, "--projects", join(work, "projects")]);
    expect(r.err).toBe("");
    expect(r.code).toBe(0);
    expect(r.out).toContain("after a pause/off set through the scope tool (process logs, ~7 days): 1");
  });

  test("a copy of the database taken without its -wal/-shm sidecars still opens, read-only", () => {
    runHook("SessionStart", "s-ub3");
    runHook("Stop", "s-ub3");
    const copy = join(work, "copy");
    mkdirSync(copy, { recursive: true });
    writeFileSync(join(copy, "counterparts.sqlite"), readFileSync(join(store, "counterparts.sqlite")));
    const r = runTool(["--dir", copy, "--projects", join(work, "projects")]);
    expect(r.err).toBe("");
    expect(r.code).toBe(0);
    expect(r.out).toContain("boundary rows still held");
    expect(existsSync(join(copy, "counterparts.sqlite-wal"))).toBe(false);
  });
});

// ── the key: what the prompt hook is handed against what the reader tags ────

describe("the prompt key agrees across the hook and the transcript (PC1)", () => {
  const tagged = (entry: Record<string, unknown>): string | undefined =>
    parseTranscript(JSON.stringify(entry)).turns.find((t) => t.prompt !== undefined)?.prompt?.key;
  const human = (content: unknown, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    type: "user",
    timestamp: new Date().toISOString(),
    promptSource: "typed",
    origin: { kind: "human" },
    message: { role: "user", content },
    ...extra,
  });
  // A slash command the person typed: its echo carries who sent it (review of
  // #969, measured on 2.1.337); a bare echo (`/compact`) carries neither.
  const echo = (name: string, args = ""): Record<string, unknown> => ({
    type: "user",
    timestamp: new Date().toISOString(),
    turnOrigin: "human",
    promptSource: "typed",
    message: { role: "user", content: `<command-message>${name}</command-message>\n<command-name>/${name}</command-name>\n<command-args>${args}</command-args>` },
  });
  const cases: [string, Record<string, unknown>, string][] = [
    ["plain typed words", human("Lime the north bed  before\nthe rain."), "Lime the north bed before the rain."],
    ["typed words with a peer's reminder glued on", human(`Lime the north bed before the rain.\n\n${midTurnPeerReminder("PEERWORDS do the south bed.")}`), "Lime the north bed before the rain."],
    ["an image paste", human([{ type: "text", text: "what is this [Image #1]" }, { type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } }], { imagePasteIds: [1] }), "what is this [Image #1]"],
    ["several text blocks", human([{ type: "text", text: "first part" }, { type: "text", text: "second part" }]), "first part\nsecond part"],
    ["an accepted suggestion", human("run the tests", { promptSource: "suggestion_accepted" }), "run the tests"],
    ["a queued prompt sent as its own turn", human("and the docs too", { promptSource: "queued" }), "and the docs too"],
    ["a slash command with args", echo("garden-plan", "north bed"), "/garden-plan north bed"],
    ["a slash command without args", echo("plan-day"), "/plan-day"],
    [
      "a headless prompt with a literal host tag",
      { type: "user", timestamp: new Date().toISOString(), promptSource: "sdk", message: { role: "user", content: "why does <local-command-stdout>x</local-command-stdout> show up here?" } },
      "why does <local-command-stdout>x</local-command-stdout> show up here?",
    ],
  ];
  for (const [name, entry, prompt] of cases) {
    test(name, () => {
      expect(tagged(entry)).toBe(promptKey(prompt));
    });
  }

  test("what is not a typed prompt carries no start", () => {
    const notStarts: Record<string, unknown>[] = [
      { type: "user", isMeta: true, origin: { kind: "peer" }, promptSource: "system", message: { role: "user", content: "Another Claude session sent a message: hi" } },
      { type: "user", origin: { kind: "task-notification" }, message: { role: "user", content: "<task-notification>x</task-notification>" } },
      { type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "ok" }] } },
      { type: "user", interruptedMessageId: "m", message: { role: "user", content: "[Request interrupted by user]" } },
      { role: "user", content: "a legacy bare line" },
      { type: "user", message: { role: "user", content: "<command-name>/compact</command-name>\n<command-message>compact</command-message>\n<command-args></command-args>" } },
    ];
    for (const e of notStarts) expect(tagged(e)).toBeUndefined();
  });

  test("the prompt already in the file at the hook: the marker vouches for it, not for a later paused copy", () => {
    runHook("SessionStart", "s12");
    // The host wrote the prompt before its hook ran.
    append(typed("TANGO-ON already written"));
    runHook("UserPromptSubmit", "s12", { prompt: "TANGO-ON already written" });
    append(reply("TANGO-REPLY"));
    // The same words again, typed while paused.
    setMode(project, "paused");
    runHook("UserPromptSubmit", "s12", { prompt: "TANGO-ON already written" });
    append(typed("TANGO-ON already written"), reply("SECRET-TANGO-REPLY"));
    setMode(project, "on");
    runHook("Stop", "s12");
    expect(grepStore("TANGO-REPLY")).toBeGreaterThan(0);
    expect(grepStore("SECRET-TANGO-REPLY")).toBe(0);
  });
});
