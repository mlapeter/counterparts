/**
 * PC2 (2026-12-07): THE PAUSE GAPS PC1 LEFT.
 *
 * - A turn the HOST starts while the session is idle (a subagent's hand-back,
 *   another session's message, a task notification, a cron fire) is a start:
 *   UserPromptSubmit fires for each (measured on Claude Code 2.1.339, NOTES
 *   2026-12-07 PC2), so one that arrives while the folder is paused has no
 *   on-marker and is refused with what rides with it; one that arrives while
 *   on is kept.
 * - A marker binds to a prompt with its own key, sent no later than
 *   `PROMPT_MARK_WINDOW_MS` after it: a stale marker cannot vouch for a later
 *   copy typed while paused, and a host start cannot take a queued prompt's
 *   marker.
 * - After a resume, the first Stop ask says memory was paused, once.
 *
 * Real hook processes against a temp store, a temp registry and temp
 * transcripts shaped like the host's (the PC1 harness, copied).
 */
import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { type ScopeMode, canonicalScopePath, readScopes, scopesPath, setScope, writeScopes } from "../src/adapters/scopes.js";
import { PROMPT_MARK_STAMP_MS, PROMPT_MARK_WINDOW_MS, matchMarks, pausedRides, vouchedStarts } from "../src/adapters/lifecycle.js";
import { AGENT_FOOTER, HANDBACK_PREAMBLE, PEER_FOOTER, PEER_LEAD_IN, taskNotification } from "./host-frames-fixture.js";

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
  work = mkdtempSync(join(tmpdir(), "counterparts-pc2-"));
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

/** Set one folder's mode through the one writer every door uses, over what the file holds. */
function setMode(dir: string, mode: ScopeMode, at = Date.now()): void {
  const file = scopesPath(configPath);
  writeScopes(file, setScope(readScopes(file).registry, dir, mode, { at: new Date(at).toISOString() }));
}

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
function absorbed(text: string, at?: number, cwd?: string): Record<string, unknown> {
  const timestamp = stamp(at);
  return {
    type: "attachment",
    uuid: randomUUID(),
    timestamp,
    ...(cwd === undefined ? {} : { cwd }),
    attachment: { type: "queued_command", commandMode: "prompt", origin: { kind: "human" }, humanTurn: true, prompt: text, timestamp },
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

// ── host-started turns, shaped as measured on 2.1.339 ────────────────────────

const handBackElement = (report: string): string =>
  `<agent-message from="a0000000000000001">\n${HANDBACK_PREAMBLE}\n  ${report}\n</agent-message>`;
const crossSessionElement = (body: string): string =>
  `<cross-session-message from="uds:/tmp/socks/1.sock" from-name="peer-one" from-mode="prompting">\n${body}\n</cross-session-message>`;

interface HostMessage {
  /** What the prompt hook is handed. */
  readonly hook: string;
  /** The entry the host writes. */
  readonly entry: Record<string, unknown>;
}

function handBack(report: string, sentAt?: number): HostMessage {
  const hook = handBackElement(report);
  const sent = sentAt ?? Date.now();
  return {
    hook,
    entry: {
      type: "user",
      uuid: randomUUID(),
      timestamp: stamp(sentAt),
      isMeta: true,
      origin: { kind: "peer", from: "a0000000000000001", handback: true, name: "general-purpose" },
      promptSource: "system",
      turnOrigin: "peer",
      sentAtMs: sent,
      message: { role: "user", content: `${PEER_LEAD_IN}\n${hook}\n\n${AGENT_FOOTER}` },
    },
  };
}

function crossSession(body: string): HostMessage {
  const hook = crossSessionElement(body);
  return {
    hook,
    entry: {
      type: "user",
      uuid: randomUUID(),
      timestamp: stamp(),
      isMeta: true,
      origin: { kind: "peer", name: "peer-one" },
      promptSource: "system",
      turnOrigin: "peer",
      sentAtMs: Date.now(),
      message: { role: "user", content: `${PEER_LEAD_IN}\n${hook}\n\n${PEER_FOOTER}` },
    },
  };
}

function notification(summary: string): HostMessage {
  const hook = taskNotification(summary);
  return {
    hook,
    entry: {
      type: "user",
      uuid: randomUUID(),
      timestamp: stamp(),
      origin: { kind: "task-notification", producer: "session-task" },
      promptSource: "system",
      turnOrigin: "task_notification",
      sentAtMs: Date.now(),
      message: { role: "user", content: hook },
    },
  };
}

function cronFire(text: string): HostMessage {
  return {
    hook: text,
    entry: {
      type: "user",
      uuid: randomUUID(),
      timestamp: stamp(),
      isMeta: true,
      promptSource: "system",
      turnOrigin: "scheduled",
      wakeupSource: "schedule_wakeup",
      scheduledTaskId: "1532844c",
      sentAtMs: Date.now(),
      message: { role: "user", content: text },
    },
  };
}

/** The host starts a turn: the prompt hook fires (it writes a marker only while on), then the entry and the reply land. */
function arrive(session: string, m: HostMessage, replyText: string): void {
  // `m.entry` was stamped when the message was made, before the hook runs, as the host does.
  runHook("UserPromptSubmit", session, { prompt: m.hook });
  append(m.entry, reply(replyText));
}

const CLI = resolve(import.meta.dir, "../src/adapters/cli/bin/counterparts.ts");

/** The person's own door: `counterparts scope <dir> --pause|--resume|--on --config <temp>`. */
function scopeCli(flag: "--pause" | "--resume" | "--on", dir = project): void {
  const r = spawnSync(process.execPath, ["run", CLI, "scope", dir, flag, "--config", configPath], {
    encoding: "utf8",
    env: { PATH: emptyBin, HOME: home, USERPROFILE: home, BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0" },
    timeout: 60_000,
  });
  expect(r.status).toBe(0);
}

const sleep = (ms: number): void => {
  Bun.sleepSync(ms);
};

/** The model's context from a Stop: the hook's JSON `additionalContext`, or "". */
function stopContext(session: string): string {
  const out = runHook("Stop", session).stdout.trim();
  if (out.length === 0) return "";
  try {
    const v = JSON.parse(out) as { hookSpecificOutput?: { additionalContext?: string }; reason?: string };
    return v.hookSpecificOutput?.additionalContext ?? v.reason ?? out;
  } catch {
    return out;
  }
}

const PAUSE_LINE = "Memory was paused for part of this session";

// ═════════════════════════════════════════════════════════════════════════════

describe("PC2a: a turn the host starts is a start", () => {
  const kinds: [string, (tag: string) => HostMessage][] = [
    ["a subagent's hand-back", (tag) => handBack(`${tag} the report`)],
    ["another session's message", (tag) => crossSession(`${tag} a message from a peer`)],
    ["a task notification", (tag) => notification(`${tag} finished`)],
    ["a cron fire", (tag) => cronFire(`${tag} reply only with the word tick`)],
  ];
  for (const [name, make] of kinds) {
    test(`${name}: arriving while on it is kept; arriving while paused, it and its reply are refused`, () => {
      const s = `h-${name.length}`;
      runHook("SessionStart", s);
      type(s, "ALPHA-ON an on turn");
      runHook("Stop", s);
      arrive(s, make("BRAVO-HOSTON"), "BRAVO-REPLY to the on arrival");
      runHook("Stop", s);
      expect(grepStore("BRAVO-REPLY")).toBeGreaterThan(0);

      // Paused out of band (another terminal); the host's arrival fires the hook, which writes nothing.
      setMode(project, "paused");
      arrive(s, make("SECRET-HOST"), "SECRET-HOST-REPLY to the paused arrival");
      runHook("Stop", s);
      setMode(project, "on");
      type(s, "CHARLIE-ON after the resume");
      runHook("Stop", s);

      expect(grepStore("ALPHA-ON")).toBeGreaterThan(0);
      expect(grepStore("CHARLIE-ON")).toBeGreaterThan(0);
      expect(grepStore("SECRET-HOST")).toBe(0);
      expect(grepStore('"refusedPrompts":1')).toBeGreaterThan(0);
    });
  }

  test("an on folder keeps every hand-back: nothing is refused", () => {
    runHook("SessionStart", "h-on");
    type("h-on", "DELTA-ON start two agents");
    runHook("Stop", "h-on");
    arrive("h-on", handBack("ECHO-ONE first report"), "ECHO-ONE-REPLY");
    arrive("h-on", notification("ECHO-TWO done"), "ECHO-TWO-REPLY");
    arrive("h-on", crossSession("ECHO-THREE hello"), "ECHO-THREE-REPLY");
    runHook("Stop", "h-on");
    expect(grepStore("ECHO-ONE-REPLY")).toBeGreaterThan(0);
    expect(grepStore("ECHO-TWO-REPLY")).toBeGreaterThan(0);
    expect(grepStore("ECHO-THREE-REPLY")).toBeGreaterThan(0);
    expect(grepStore('"refusedPrompts"')).toBe(0);
  });

  test("a notification written to the file only (no turn, no hook) rides: it refuses nothing in an on folder", () => {
    runHook("SessionStart", "h-tonly");
    type("h-tonly", "FOXTROT-ON a turn", { replyText: "FOXTROT-REPLY" });
    append({
      type: "user",
      uuid: randomUUID(),
      timestamp: stamp(),
      origin: { kind: "task-notification", producer: "session-task" },
      promptSource: "system",
      queueTranscriptOnly: true,
      sentAtMs: Date.now(),
      message: { role: "user", content: taskNotification("GOLF-TONLY agent done") },
    });
    type("h-tonly", "HOTEL-ON next turn");
    runHook("Stop", "h-tonly");
    expect(grepStore("FOXTROT-REPLY")).toBeGreaterThan(0);
    expect(grepStore("HOTEL-ON")).toBeGreaterThan(0);
    expect(grepStore('"refusedPrompts"')).toBe(0);
  });
});

describe("PC2: the marker's binding", () => {
  test("a stale absorbed hand-back's marker cannot vouch for the same words arriving later while paused", () => {
    runHook("SessionStart", "b1");
    runHook("UserPromptSubmit", "b1", { prompt: "INDIA-ON a long task" });
    append(typed("INDIA-ON a long task"));
    // Absorbed mid-turn while on: the hook fires (its marker floats, measured), the host absorbs it.
    const early = handBack("ack");
    runHook("UserPromptSubmit", "b1", { prompt: early.hook });
    append(
      {
        type: "attachment",
        uuid: randomUUID(),
        timestamp: stamp(),
        attachment: { type: "queued_command", commandMode: "prompt", isMeta: true, origin: { kind: "peer", handback: true }, prompt: early.hook },
      },
      reply("INDIA-REPLY done"),
    );
    runHook("Stop", "b1");
    // Paused from another terminal; the same "ack" hand-back arrives idle a minute later.
    setMode(project, "paused");
    const later = handBack("ack", Date.now() + 60_000);
    runHook("UserPromptSubmit", "b1", { prompt: later.hook });
    append(later.entry, reply("SECRET-ACK-REPLY"));
    setMode(project, "on");
    type("b1", "JULIET-ON back");
    runHook("Stop", "b1");
    expect(grepStore("INDIA-REPLY")).toBeGreaterThan(0);
    expect(grepStore("JULIET-ON")).toBeGreaterThan(0);
    expect(grepStore("SECRET-ACK-REPLY")).toBe(0);
  });

  test("a queued prompt keeps its marker when a host start lands between its hook and its entry, past the window", () => {
    runHook("SessionStart", "b2");
    runHook("UserPromptSubmit", "b2", { prompt: "KILO-ON write a long story" });
    append(typed("KILO-ON write a long story"));
    // Typed while the model writes: the hook fires NOW (measured), the entry lands later.
    const typedAt = Date.now();
    runHook("UserPromptSubmit", "b2", { prompt: "LIMA-QUEUED and then this" });
    append(reply("the story"));
    // The queue waits (8.6 s measured): the notification lands more than the window after the typing.
    sleep(PROMPT_MARK_WINDOW_MS + 500);
    arrive("b2", notification("MIKE-TASK done"), "MIKE-REPLY");
    append(
      {
        type: "user",
        uuid: randomUUID(),
        timestamp: stamp(),
        promptSource: "queued",
        turnOrigin: "human",
        origin: { kind: "human" },
        sentAtMs: typedAt,
        message: { role: "user", content: "LIMA-QUEUED and then this" },
      },
      reply("LIMA-REPLY"),
    );
    runHook("Stop", "b2");
    expect(grepStore("LIMA-REPLY")).toBeGreaterThan(0);
    expect(grepStore("MIKE-REPLY")).toBeGreaterThan(0);
    expect(grepStore('"refusedPrompts"')).toBe(0);
  });

  test("a stale marker (its prompt never reached the file) cannot vouch for the same words typed later while paused", () => {
    runHook("SessionStart", "b3");
    type("b3", "NOVEMBER-ON a turn");
    runHook("Stop", "b3");
    // The hook fired for "continue", but its entry never reached the file.
    runHook("UserPromptSubmit", "b3", { prompt: "continue" });
    setMode(project, "paused");
    // Typed again while paused, past the window.
    append(typed("continue", Date.now() + 30_000), reply("SECRET-CONTINUE-REPLY"));
    setMode(project, "on");
    type("b3", "OSCAR-ON back");
    runHook("Stop", "b3");
    expect(grepStore("NOVEMBER-ON")).toBeGreaterThan(0);
    expect(grepStore("OSCAR-ON")).toBeGreaterThan(0);
    expect(grepStore("SECRET-CONTINUE-REPLY")).toBe(0);
    // A window refusal, counted apart from a pause.
    expect(grepStore('"refusedLate":1')).toBeGreaterThan(0);
  });
});

describe("PC2b: after a resume, the first Stop ask says memory was paused", () => {
  test("once, with the times, only after a resume", () => {
    runHook("SessionStart", "n1");
    type("n1", "PAPA-ON the first turn");
    expect(stopContext("n1")).not.toContain(PAUSE_LINE);
    setMode(project, "paused");
    sleep(1_100); // a pause takes a command: the paused prompt is not beside the last marker
    type("n1", "SECRET-NOTE one", { replyText: "SECRET-NOTE-REPLY" });
    type("n1", "SECRET-NOTE two");
    sleep(5);
    setMode(project, "on");
    for (let i = 0; i < 4; i++) type("n1", `QUEBEC-ON ${String(i)}`);
    const first = stopContext("n1");
    expect(first).toContain("before this session closes");
    expect(first.split(PAUSE_LINE).length - 1).toBe(1);
    expect(first).toMatch(/\(\d\d:\d\d to \d\d:\d\d\)/);
    expect(grepStore("SECRET-NOTE")).toBe(0);
    // The next ask, paced later, does not repeat it.
    for (let i = 0; i < 10; i++) type("n1", `ROMEO-ON ${String(i)} ${"words ".repeat(400)}`);
    const second = stopContext("n1");
    expect(second).toContain("before this session closes");
    expect(second).not.toContain(PAUSE_LINE);
  });

  test("waits for an ask: a Stop with no ask due neither says it nor spends it", () => {
    runHook("SessionStart", "n2");
    type("n2", "SIERRA-ON");
    runHook("Stop", "n2");
    setMode(project, "paused");
    sleep(1_100);
    type("n2", "SECRET-WAIT");
    sleep(5);
    setMode(project, "on");
    type("n2", "TANGO-ON");
    const quiet = stopContext("n2");
    expect(quiet).not.toContain("before this session closes");
    expect(quiet).not.toContain(PAUSE_LINE);
    for (let i = 0; i < 6; i++) type("n2", `UNIFORM-ON ${String(i)}`);
    expect(stopContext("n2")).toContain(PAUSE_LINE);
  });

  test("never when nothing was refused, and not for a `!` line in an on folder", () => {
    runHook("SessionStart", "n3");
    type("n3", "VICTOR-ON");
    append(
      { type: "user", uuid: randomUUID(), timestamp: stamp(), message: { role: "user", content: "<bash-input>echo hi</bash-input>" } },
      { type: "user", uuid: randomUUID(), timestamp: stamp(), message: { role: "user", content: "<bash-stdout>hi</bash-stdout><bash-stderr></bash-stderr>" } },
    );
    for (let i = 0; i < 7; i++) type("n3", `WHISKEY-ON ${String(i)}`);
    const ask = stopContext("n3");
    expect(ask).toContain("before this session closes");
    expect(ask).not.toContain(PAUSE_LINE);
    expect(grepStore('"refusedPrompts":1')).toBeGreaterThan(0);
  });

  test("S3: two pauses before any ask make one note spanning both", () => {
    runHook("SessionStart", "n5");
    type("n5", "ZULU-ON");
    runHook("Stop", "n5");
    sleep(1_100);
    setMode(project, "paused");
    type("n5", "SECRET-FIRST-PAUSE");
    sleep(5);
    setMode(project, "on");
    type("n5", "ALFA-ON between");
    runHook("Stop", "n5"); // no ask due yet: the note waits
    sleep(1_100);
    setMode(project, "paused");
    type("n5", "SECRET-SECOND-PAUSE");
    sleep(5);
    setMode(project, "on");
    for (let i = 0; i < 4; i++) type("n5", `BRAVO-ON ${String(i)}`);
    const ask = stopContext("n5");
    expect(ask.split(PAUSE_LINE).length - 1).toBe(1);
    const range = /\((\d\d):(\d\d) to (\d\d):(\d\d)\)/.exec(ask);
    expect(range).not.toBeNull();
    expect(grepStore("SECRET-FIRST-PAUSE")).toBe(0);
    expect(grepStore("SECRET-SECOND-PAUSE")).toBe(0);
  });

  test("S1: a host note inside a turn (a turn companion, a tool's line, no turn-start mark) is no start: on text is kept", () => {
    runHook("SessionStart", "n6");
    type("n6", "CHARLIE-ON a turn");
    append(
      { type: "user", uuid: randomUUID(), timestamp: stamp(), isMeta: true, promptSource: "system", turnOrigin: "peer", turnCompanion: true, message: { role: "user", content: "a skill body" } },
      reply("DELTA-COMPANION-REPLY"),
      { type: "user", uuid: randomUUID(), timestamp: stamp(), isMeta: true, promptSource: "system", turnOrigin: "system", sentAtMs: Date.now(), message: { role: "user", content: "a host turn with no origin" } },
      reply("ECHO-SYSTEM-REPLY"),
    );
    runHook("Stop", "n6");
    expect(grepStore("DELTA-COMPANION-REPLY")).toBeGreaterThan(0);
    expect(grepStore("ECHO-SYSTEM-REPLY")).toBeGreaterThan(0);
    expect(grepStore('"refusedPrompts"')).toBe(0);
  });

  test("no note for a prompt refused while on (its words and the hook's differed), even after an explicit --on", () => {
    runHook("SessionStart", "n7");
    type("n7", "FOXTROT-ON");
    sleep(1_100);
    const entry = typed("GOLF the words as the file has them");
    runHook("UserPromptSubmit", "n7", { prompt: "GOLF the words as the hook had them" });
    append(entry, reply("GOLF-REPLY"));
    sleep(5);
    setMode(project, "on"); // a fresh `since`, as `--on` over an on folder writes
    for (let i = 0; i < 5; i++) type("n7", `HOTEL-ON ${String(i)}`);
    const ask = stopContext("n7");
    expect(ask).toContain("before this session closes");
    expect(ask).not.toContain(PAUSE_LINE);
    expect(grepStore('"refusedPrompts":1')).toBeGreaterThan(0);
  });

  test("round 2: a paused retype a stale marker reaches past the window raises the note and counts as paused, not late", () => {
    runHook("SessionStart", "n8");
    type("n8", "INDIA-ON");
    runHook("Stop", "n8");
    // The hook fired for "yes" while on; its entry never reached the file.
    runHook("UserPromptSubmit", "n8", { prompt: "yes" });
    setMode(project, "paused");
    sleep(PROMPT_MARK_WINDOW_MS + 500);
    type("n8", "yes", { replyText: "SECRET-LATE-YES" });
    sleep(5);
    setMode(project, "on");
    for (let i = 0; i < 5; i++) type("n8", `JULIET-ON ${String(i)}`);
    const ask = stopContext("n8");
    expect(ask).toContain(PAUSE_LINE);
    expect(grepStore("SECRET-LATE-YES")).toBe(0);
    expect(grepStore('"refusedLate"')).toBe(0);
  });

  test("through the real door: an unset folder paused and resumed with `counterparts scope`", () => {
    // No registry entry for the folder: unset, which is on.
    rmSync(scopesPath(configPath), { force: true });
    runHook("SessionStart", "n4");
    type("n4", "XRAY-ON before the pause");
    runHook("Stop", "n4");
    scopeCli("--pause");
    sleep(1_100);
    type("n4", "SECRET-DOOR typed while paused", { replyText: "SECRET-DOOR-REPLY" });
    sleep(5);
    scopeCli("--resume");
    for (let i = 0; i < 5; i++) type("n4", `YANKEE-ON ${String(i)}`);
    const ask = stopContext("n4");
    expect(ask).toContain("before this session closes");
    expect(ask.split(PAUSE_LINE).length - 1).toBe(1);
    expect(grepStore("SECRET-DOOR")).toBe(0);
    expect(grepStore("XRAY-ON")).toBeGreaterThan(0);
  });
});

describe("PC2: the matcher, directly", () => {
  test("a host start between a queued prompt's marker and its entry does not take the marker", () => {
    const t = 1_000_000;
    const turns = [
      { prompt: { key: "k-story", sentAt: t } },
      {},
      { prompt: { key: "k-task", sentAt: t + 3_000 } },
      {},
      { prompt: { key: "k-queued", sentAt: t + 1_000 } },
      {},
    ];
    const marks = [
      { key: "k-story", from: 0, at: t + 170 },
      { key: "k-queued", from: 1, at: t + 1_170 },
      { key: "k-task", from: 2, at: t + 3_170 },
    ];
    expect([...vouchedStarts(turns, marks)].sort()).toEqual([0, 2, 4]);
  });

  test("the window: a start sent more than PROMPT_MARK_WINDOW_MS after its marker is not vouched", () => {
    const turns = [{ prompt: { key: "yes", sentAt: 10_000 + PROMPT_MARK_WINDOW_MS + 1 } }];
    expect(vouchedStarts(turns, [{ key: "yes", from: 0, at: 10_000 }]).size).toBe(0);
    expect(vouchedStarts([{ prompt: { key: "yes", sentAt: 10_000 + PROMPT_MARK_WINDOW_MS } }], [{ key: "yes", from: 0, at: 10_000 }]).size).toBe(1);
    // No send time (a slash echo, a queued prompt without `sentAtMs`): no window, but only as the
    // FIRST prompt at or after the marker's `from`, as in PC1.
    expect(vouchedStarts([{ prompt: { key: "yes" } }], [{ key: "yes", from: 0, at: 10_000 }]).size).toBe(1);
  });

  test("B1: a stale marker cannot reach past a prompt with other words to a later copy of its own, in either shape", () => {
    const marks = [
      { key: "a", from: 0, at: 10_000 },
      // "yes": its hook fired, its prompt never reached the file.
      { key: "yes", from: 2, at: 20_000 },
    ];
    // Codex's shape (and Claude Code's with no send time): no `sentAt` anywhere.
    const codex = [{ prompt: { key: "a", at: 9_900 } }, {}, { prompt: { key: "other", at: 30_000 } }, {}, { prompt: { key: "yes", at: 90_000 } }, {}];
    expect([...vouchedStarts(codex, marks)]).toEqual([0]);
    // Claude Code's shape: every typed prompt has a send time.
    const claude = [{ prompt: { key: "a", sentAt: 9_900 } }, {}, { prompt: { key: "other", sentAt: 30_000 } }, {}, { prompt: { key: "yes", sentAt: 90_000 } }, {}];
    expect([...vouchedStarts(claude, marks)]).toEqual([0]);
    // And the window counts it apart: the same words, sent past it.
    const late = matchMarks([{ prompt: { key: "yes", sentAt: 90_000 } }], [{ key: "yes", from: 0, at: 20_000 }]);
    expect([...late.late]).toEqual([0]);
  });
});

describe("the same words again, with no reply between (2026-12-22)", () => {
  const AGO = 60_000;
  /** A session in a folder on, and a store keeping markers, for an hour: a prompt backdated a minute still needs one. */
  const start = (session: string): void => {
    const scopes = { [canonicalScopePath(project)]: { mode: "on", since: new Date(Date.now() - 3_600_000).toISOString() } };
    writeFileSync(scopesPath(configPath), `${JSON.stringify({ version: 1, scopes }, null, 2)}\n`, "utf8");
    runHook("SessionStart", session);
    writeFileSync(join(store, "spans", "prompt-marks-since.json"), `${JSON.stringify({ since: Date.now() - 3_600_000 })}\n`);
  };
  /** A slash command's echo: a start with a stamp and no send time. */
  const slash = (name: string, at?: number): Record<string, unknown> => ({
    type: "user",
    uuid: randomUUID(),
    timestamp: stamp(at),
    turnOrigin: "human",
    message: { role: "user", content: `<command-message>${name}</command-message>\n<command-name>/${name}</command-name>` },
  });
  /** What the boundary rows say was refused, summed. */
  const refused = (): number => {
    const db = new Database(join(store, "counterparts.sqlite"), { readonly: true });
    try {
      const rows = db.query("SELECT payload FROM events WHERE name = 'adapter.boundary'").all() as { payload: string }[];
      return rows.reduce((n, r) => n + ((JSON.parse(r.payload) as { refusedPrompts?: number }).refusedPrompts ?? 0), 0);
    } finally {
      db.close();
    }
  };

  for (const [name, said, entry] of [
    ["typed words", "continue", typed],
    ["a slash command", "/deploy", (_: string, at?: number) => slash("deploy", at)],
  ] as const) {
    test(`${name}: cut off, then sent again a minute later: both turns are kept`, () => {
      start("w1");
      runHook("UserPromptSubmit", "w1", { prompt: said });
      append(entry(said, Date.now() - AGO));
      runHook("UserPromptSubmit", "w1", { prompt: said });
      append(entry(said), reply("KEPT-SECOND"));
      type("w1", "KEPT-NEXT turn");
      runHook("Stop", "w1");
      expect(grepStore("KEPT-SECOND")).toBeGreaterThan(0);
      expect(grepStore("KEPT-NEXT")).toBeGreaterThan(0);
      expect(refused()).toBe(0);
    });

    // The marker went to the earlier copy whatever its age, so a paused one was vouched for,
    // with whatever the host still wrote under it.
    for (const [when, ago] of [["a minute", AGO], ["a moment", 0]] as const) {
      test(`${name}: typed while paused, then again ${when} later, resumed: the paused copy and what rides with it are refused`, () => {
        start("w2");
        type("w2", "KEPT-FIRST turn");
        setMode(project, "paused");
        runHook("UserPromptSubmit", "w2", { prompt: said });
        append(entry(said, Date.now() - ago));
        sleep(20);
        setMode(project, "on");
        runHook("UserPromptSubmit", "w2", { prompt: said });
        append(reply("SECRET-LATE under the paused one"), entry(said), reply("KEPT-SECOND"));
        runHook("Stop", "w2");
        expect(grepStore("SECRET-LATE")).toBe(0);
        expect(grepStore("KEPT-FIRST")).toBeGreaterThan(0);
        expect(grepStore("KEPT-SECOND")).toBeGreaterThan(0);
        expect(refused()).toBe(1);
      });
    }

    test(`${name}: sent while on, then again while paused: the paused one is refused`, () => {
      start("w3");
      type("w3", "KEPT-FIRST turn");
      runHook("UserPromptSubmit", "w3", { prompt: said });
      append(entry(said));
      setMode(project, "paused");
      runHook("UserPromptSubmit", "w3", { prompt: said });
      append(entry(said), reply("SECRET-PAUSED"));
      setMode(project, "on");
      runHook("Stop", "w3");
      expect(grepStore("SECRET-PAUSED")).toBe(0);
      expect(grepStore("KEPT-FIRST")).toBeGreaterThan(0);
      expect(refused()).toBe(1);
    });

    test(`${name}: a repeat whose entry never landed leaves nothing for a later paused copy`, () => {
      start("w4");
      runHook("UserPromptSubmit", "w4", { prompt: said });
      append(entry(said, Date.now() - AGO));
      runHook("UserPromptSubmit", "w4", { prompt: said }); // never reaches the file
      setMode(project, "paused");
      append(entry(said, Date.now() + 30_000), reply("SECRET-PAUSED"));
      setMode(project, "on");
      runHook("Stop", "w4");
      expect(grepStore("SECRET-PAUSED")).toBe(0);
    });

    test(`${name}: on, paused, on again, no reply to any: only the paused one is refused`, () => {
      start("w5");
      runHook("UserPromptSubmit", "w5", { prompt: said });
      append(entry(said, Date.now() - AGO));
      setMode(project, "paused");
      append(entry(said));
      sleep(20);
      setMode(project, "on");
      runHook("UserPromptSubmit", "w5", { prompt: said });
      append(reply("SECRET-LATE under the paused one"), entry(said), reply("KEPT-THIRD"));
      runHook("Stop", "w5");
      expect(grepStore("SECRET-LATE")).toBe(0);
      expect(grepStore("KEPT-THIRD")).toBeGreaterThan(0);
      expect(refused()).toBe(1);
    });
  }

  // Starts with a stamp and no send time: a slash echo, and a queued prompt without `sentAtMs`.
  const queued = (text: string, at?: number): Record<string, unknown> => ({ ...typed(text, at), promptSource: "queued" });
  for (const [name, said, after, entry] of [
    ["a slash command stamped 125.4 s after its marker (its own shell ran long)", "/deploy", 125_400, (at: number) => slash("deploy", at)],
    ["a queued prompt with no send time, stamped 3 minutes after its marker", "go on", 180_000, (at: number) => queued("go on", at)],
    ["a queued prompt with no send time, stamped an hour after its marker", "go on", 3_600_000, (at: number) => queued("go on", at)],
  ] as const) {
    test(`${name}: kept`, () => {
      start("x2");
      runHook("UserPromptSubmit", "x2", { prompt: said });
      append(entry(Date.now() + after), reply("KEPT-SLOW"));
      runHook("Stop", "x2");
      expect(grepStore("KEPT-SLOW")).toBeGreaterThan(0);
      expect(refused()).toBe(0);
    });
  }

  /** A queued prompt with its own send time, stamped when it leaves the queue. */
  const queuedAt = (text: string, sentAtMs: number): Record<string, unknown> => ({ ...queued(text), sentAtMs });

  /** The starts that can carry a send time of their own, by how the host tags them. */
  const waiting: readonly (readonly [string, string, (sentAtMs: number) => Record<string, unknown>])[] = [
    ["typed words", "go on", (at) => queuedAt("go on", at)],
    ["a slash command", "/deploy", (at) => ({ ...slash("deploy"), promptSource: "queued", sentAtMs: at })],
    ["an `sdk` prompt", "go on", (at) => ({ ...typed("go on"), promptSource: "sdk", origin: undefined, sentAtMs: at })],
  ];
  for (const [name, said, entry] of waiting) {
    test(`${name}, sent while paused, its marker written only after the resume: refused; the next one is kept`, () => {
      start("q1");
      type("q1", "KEPT-FIRST turn");
      setMode(project, "paused");
      sleep(5);
      const sent = Date.now();
      sleep(20);
      setMode(project, "on");
      runHook("UserPromptSubmit", "q1", { prompt: said });
      append(entry(sent), reply("SECRET-QUEUED"));
      type("q1", "KEPT-NEXT turn");
      runHook("Stop", "q1");
      expect(grepStore("SECRET-QUEUED")).toBe(0);
      expect(grepStore("KEPT-FIRST")).toBeGreaterThan(0);
      expect(grepStore("KEPT-NEXT")).toBeGreaterThan(0);
      expect(refused()).toBe(1);
    });

    test(`${name}, sent while on, its marker written only after a pause and a resume: kept`, () => {
      start("q4");
      const sent = Date.now();
      sleep(5);
      setMode(project, "paused");
      sleep(20);
      setMode(project, "on");
      runHook("UserPromptSubmit", "q4", { prompt: said });
      append(entry(sent), reply("KEPT-QUEUED"));
      runHook("Stop", "q4");
      expect(grepStore("KEPT-QUEUED")).toBeGreaterThan(0);
      expect(refused()).toBe(0);
    });
  }

  test("a later pause does not change it: the pause that counts is the one its own marker read", () => {
    start("q2");
    setMode(project, "paused");
    sleep(5);
    const sent = Date.now();
    sleep(20);
    setMode(project, "on");
    runHook("UserPromptSubmit", "q2", { prompt: "go on" });
    append(queuedAt("go on", sent), reply("SECRET-QUEUED"));
    setMode(project, "paused");
    sleep(20);
    setMode(project, "on");
    runHook("Stop", "q2");
    expect(grepStore("SECRET-QUEUED")).toBe(0);
  });

  test("sent while on, its marker written then, delivered after a pause and a resume: kept", () => {
    start("q3");
    const sent = Date.now();
    runHook("UserPromptSubmit", "q3", { prompt: "go on" });
    setMode(project, "paused");
    sleep(20);
    setMode(project, "on");
    append(queuedAt("go on", sent), reply("KEPT-QUEUED"));
    runHook("Stop", "q3");
    expect(grepStore("KEPT-QUEUED")).toBeGreaterThan(0);
    expect(refused()).toBe(0);
  });

  // No pause: a write that leaves the folder on changes nothing for the turn it lands in.
  const onToOn: readonly (readonly [string, () => void])[] = [
    ["`--on` over an on folder", () => scopeCli("--on")],
    ["`/` set on, over a folder with no setting", () => (rmSync(scopesPath(configPath)), scopeCli("--on", "/"))],
    ["a subfolder on through its parent, given its own", () => (rmSync(scopesPath(configPath)), setMode(work, "on", Date.now() - 3_600_000), scopeCli("--on"))],
    [
      "a first meeting's two writes",
      () => {
        rmSync(scopesPath(configPath));
        const at = Date.now();
        setMode("/", "off", at);
        setMode(project, "on", at);
      },
    ],
  ];
  for (const [name, write] of onToOn) {
    test(`set on while already on, mid-turn (${name}): the turn is kept`, () => {
      start("o1");
      const first = typed("ordinary words");
      sleep(5);
      write();
      runHook("UserPromptSubmit", "o1", { prompt: "ordinary words" });
      const sent = Date.parse(first["timestamp"] as string);
      append(first, reply("KEPT-ORDINARY"));
      runHook("UserPromptSubmit", "o1", { prompt: "go on" });
      append(queuedAt("go on", sent), reply("KEPT-QUEUED"));
      runHook("Stop", "o1");
      expect(grepStore("KEPT-ORDINARY")).toBeGreaterThan(0);
      expect(grepStore("KEPT-QUEUED")).toBeGreaterThan(0);
      expect(refused()).toBe(0);
    });
  }

  test("set on again after a resume: the pause is still the one before", () => {
    start("o2");
    setMode(project, "paused");
    sleep(5);
    const sent = Date.now();
    sleep(20);
    setMode(project, "on");
    scopeCli("--on");
    runHook("UserPromptSubmit", "o2", { prompt: "go on" });
    append(queuedAt("go on", sent), reply("SECRET-QUEUED"));
    runHook("Stop", "o2");
    expect(grepStore("SECRET-QUEUED")).toBe(0);
    expect(refused()).toBe(1);
  });

  for (const [name, ahead] of [
    ["a folder set on at a time still ahead", () => setMode(project, "on", Date.now() + 3_600_000)],
    ["a pause that ended at a time still ahead", () => (setMode(project, "paused", Date.now() - 1_000), setMode(project, "on", Date.now() + 3_600_000))],
    ["a pause that ends before it starts", () => (setMode(project, "paused", Date.now() + 3_600_000), setMode(project, "on"))],
  ] as const) {
    test(`the clock set back (${name}): every turn is kept`, () => {
      start("c1");
      ahead();
      type("c1", "KEPT-ONE turn");
      type("c1", "KEPT-TWO turn");
      runHook("Stop", "c1");
      expect(grepStore("KEPT-ONE")).toBeGreaterThan(0);
      expect(grepStore("KEPT-TWO")).toBeGreaterThan(0);
      expect(refused()).toBe(0);
    });
  }

  test("a pause that lasted across the session's end and its return: what was sent inside is refused, what came after is kept", () => {
    start("e1");
    type("e1", "KEPT-FIRST turn");
    runHook("Stop", "e1");
    setMode(project, "paused");
    runHook("SessionEnd", "e1");
    sleep(5);
    runHook("SessionStart", "e1");
    const sent = Date.now();
    sleep(20);
    setMode(project, "on");
    runHook("UserPromptSubmit", "e1", { prompt: "go on" });
    append(queuedAt("go on", sent), reply("SECRET-QUEUED"));
    type("e1", "KEPT-NEXT turn");
    runHook("Stop", "e1");
    expect(grepStore("SECRET-QUEUED")).toBe(0);
    expect(grepStore("KEPT-FIRST")).toBeGreaterThan(0);
    expect(grepStore("KEPT-NEXT")).toBeGreaterThan(0);
  });

  test("a settings file from before pauses were recorded: on, nothing is refused; paused then, its own time is the start", () => {
    start("f1"); // writes an entry with no `pause`
    type("f1", "KEPT-OLD turn");
    const scopes = { [canonicalScopePath(project)]: { mode: "paused", since: new Date().toISOString(), resumeTo: "on" } };
    writeFileSync(scopesPath(configPath), JSON.stringify({ version: 1, scopes }), "utf8");
    sleep(5);
    const sent = Date.now();
    sleep(20);
    scopeCli("--resume");
    runHook("UserPromptSubmit", "f1", { prompt: "go on" });
    append(queuedAt("go on", sent), reply("SECRET-QUEUED"));
    runHook("Stop", "f1");
    expect(grepStore("KEPT-OLD")).toBeGreaterThan(0);
    expect(grepStore("SECRET-QUEUED")).toBe(0);
    expect(refused()).toBe(1);
  });

  test("a subfolder with its own setting, paused and turned on again: its pause is the one read", () => {
    const sub = join(project, "sub");
    mkdirSync(sub, { recursive: true });
    start("x3");
    type("x3", "KEPT-FIRST turn");
    setMode(sub, "paused");
    runHook("UserPromptSubmit", "x3", { prompt: "continue", cwd: sub });
    append(typed("continue"));
    sleep(20);
    setMode(sub, "on");
    runHook("UserPromptSubmit", "x3", { prompt: "continue", cwd: sub });
    append(reply("SECRET-LATE"), typed("continue"), reply("KEPT-SECOND"));
    runHook("Stop", "x3", { cwd: sub });
    expect(grepStore("SECRET-LATE")).toBe(0);
    expect(grepStore("KEPT-FIRST")).toBeGreaterThan(0);
    expect(grepStore("KEPT-SECOND")).toBeGreaterThan(0);
    expect(refused()).toBe(1);
  });

  test("the matcher: which starts have a limit, and which a marker passes over", () => {
    const at = 10_000;
    const one = (prompt: { at?: number; sentAt?: number; stampLimited?: true }) => [{ prompt: { key: "yes", ...prompt } }];
    const marks = [{ key: "yes", from: 0, at }];
    expect(vouchedStarts(one({ at: at + PROMPT_MARK_STAMP_MS, stampLimited: true }), marks).size).toBe(1);
    expect([...matchMarks(one({ at: at + PROMPT_MARK_STAMP_MS + 1, stampLimited: true }), marks).late]).toEqual([0]);
    expect(vouchedStarts(one({ at: at + 3_600_000 }), marks).size).toBe(1);
    expect(vouchedStarts(one({ at: at + 1, sentAt: at + PROMPT_MARK_WINDOW_MS + 1 }), marks).size).toBe(0);
    // Queued a long while, but sent on time: its send time decides.
    expect(vouchedStarts(one({ at: at + 600_000, sentAt: at }), marks).size).toBe(1);
    // Sent inside the pause: passed over for the next with the same words. Before it, at its end, or with no send time: as before.
    const pause = { from: 4_000, to: 8_000 };
    const mark = { key: "yes", from: 0, at, pause };
    expect([...vouchedStarts([...one({ sentAt: 5_000 }), ...one({ sentAt: at })], [mark])]).toEqual([1]);
    expect(matchMarks(one({ sentAt: pause.from }), [mark])).toEqual({ vouched: new Set(), late: new Set() });
    for (const start of [{ sentAt: pause.from - 1 }, { sentAt: pause.to }, { at: 5_000 }]) expect(vouchedStarts(one(start), [mark]).size).toBe(1);
  });

  test("twice within the window: the marker still goes to the first, and the second is refused", () => {
    start("w6");
    runHook("UserPromptSubmit", "w6", { prompt: "continue" });
    append(typed("continue"));
    runHook("UserPromptSubmit", "w6", { prompt: "continue" });
    append(typed("continue", Date.now() + 1), reply("LOST-SECOND"));
    runHook("Stop", "w6");
    expect(grepStore("LOST-SECOND")).toBe(0);
    expect(refused()).toBe(1);
  });

  test("the matcher: a repeat's marker needs a time inside the window, an ordinary one as before", () => {
    const at = 10_000;
    const first = { prompt: { key: "yes", at: 1_000 } };
    const again = (stamp?: number) => [first, { prompt: { key: "yes", ...(stamp === undefined ? {} : { at: stamp }) } }];
    const mark = { key: "yes", from: 1, at };
    expect([...vouchedStarts(again(at + PROMPT_MARK_WINDOW_MS), [{ ...mark, repeat: true }])]).toEqual([1]);
    expect(vouchedStarts(again(at + PROMPT_MARK_WINDOW_MS + 1), [{ ...mark, repeat: true }]).size).toBe(0);
    expect(vouchedStarts(again(), [{ ...mark, repeat: true }]).size).toBe(0);
    expect([...vouchedStarts(again(), [mark])]).toEqual([1]);
  });
});

describe("a prompt absorbed into a turn that was on, typed inside a pause (2026-12-22)", () => {
  /** What the boundary rows say was refused, summed. */
  const refused = (): number => {
    const db = new Database(join(store, "counterparts.sqlite"), { readonly: true });
    try {
      const rows = db.query("SELECT payload FROM events WHERE name = 'adapter.boundary'").all() as { payload: string }[];
      return rows.reduce((n, r) => n + ((JSON.parse(r.payload) as { refusedPrompts?: number }).refusedPrompts ?? 0), 0);
    } finally {
      db.close();
    }
  };
  /** A folder on for an hour, and a turn typed in it that is still running. */
  const running = (session: string, cwd = project): void => {
    writeFileSync(scopesPath(configPath), JSON.stringify({ version: 1, scopes: { [canonicalScopePath(project)]: { mode: "on", since: new Date(Date.now() - 3_600_000).toISOString() } } }), "utf8");
    runHook("SessionStart", session);
    const entry = typed("KEPT-START a long task");
    runHook("UserPromptSubmit", session, { prompt: "KEPT-START a long task", cwd });
    append(entry, reply("KEPT-BEFORE the first half"));
    sleep(5);
  };
  /** The person types into the running turn: the hook fires, then the host writes the line. */
  const interject = (session: string, text: string, cwd?: string, absorbedIn = cwd): void => {
    const entry = absorbed(text, undefined, absorbedIn);
    runHook("UserPromptSubmit", session, { prompt: text, ...(cwd === undefined ? {} : { cwd }) });
    append(entry);
    sleep(5);
  };
  const paused = (session: string): void => {
    setMode(project, "paused");
    sleep(5);
    interject(session, "SECRET-ASIDE the shed key");
  };
  const resume = (): void => {
    setMode(project, "on");
    sleep(5);
  };
  const keptTheStart = (): void => {
    expect(grepStore("KEPT-START")).toBeGreaterThan(0);
    expect(grepStore("KEPT-BEFORE")).toBeGreaterThan(0);
  };

  test("the turn ends while still paused: the words and the reply after them are refused, what stood before them is kept", () => {
    running("a1");
    paused("a1");
    append(reply("SECRET-REPLY about the shed key"));
    runHook("Stop", "a1");
    resume();
    type("a1", "KEPT-NEXT turn");
    runHook("Stop", "a1");
    expect(grepStore("SECRET-")).toBe(0);
    keptTheStart();
    expect(grepStore("KEPT-NEXT")).toBeGreaterThan(0);
    expect(refused()).toBe(1);
  });

  test("resumed inside the turn: a prompt typed after the resume ends the refusal, in the same turn", () => {
    running("a2");
    paused("a2");
    append(reply("SECRET-REPLY about the shed key"));
    resume();
    append(reply("SECRET-STILL the same answer"));
    interject("a2", "KEPT-ASIDE also the gate");
    append(reply("KEPT-REPLY the gate is shut"));
    runHook("Stop", "a2");
    expect(grepStore("SECRET-")).toBe(0);
    keptTheStart();
    expect(grepStore("KEPT-ASIDE")).toBeGreaterThan(0);
    expect(grepStore("KEPT-REPLY")).toBeGreaterThan(0);
    expect(refused()).toBe(1);
  });

  test("a compaction between: the cursor inside the refused part, the rest of the reply is still refused", () => {
    running("a3");
    paused("a3");
    resume();
    runHook("PreCompact", "a3");
    append(reply("SECRET-REPLY about the shed key"));
    runHook("Stop", "a3");
    expect(grepStore("SECRET-")).toBe(0);
    keptTheStart();
    expect(refused()).toBe(1);
  });

  test("the first Stop ask after the resume says memory was paused", () => {
    running("a4");
    sleep(1_100); // past `MARKED_NEAR_MS`: a pause takes a command
    paused("a4");
    append(reply("SECRET-REPLY about the shed key"));
    resume();
    for (let i = 0; i < 5; i++) type("a4", `KEPT-ON ${String(i)}`);
    expect(stopContext("a4")).toContain(PAUSE_LINE);
    expect(grepStore("SECRET-")).toBe(0);
  });

  test("a pause that lasted across the session's end and its return", () => {
    running("a5");
    paused("a5");
    append(reply("SECRET-REPLY about the shed key"));
    runHook("SessionEnd", "a5");
    runHook("SessionStart", "a5");
    resume();
    type("a5", "KEPT-NEXT turn");
    runHook("Stop", "a5");
    expect(grepStore("SECRET-")).toBe(0);
    keptTheStart();
    expect(grepStore("KEPT-NEXT")).toBeGreaterThan(0);
  });

  test("a second pause after it: the earlier one is still known by the marker written between them", () => {
    running("a6");
    paused("a6");
    append(reply("SECRET-REPLY about the shed key"));
    resume();
    type("a6", "KEPT-NEXT turn");
    setMode(project, "paused");
    sleep(5);
    resume();
    runHook("Stop", "a6");
    expect(grepStore("SECRET-")).toBe(0);
    keptTheStart();
    expect(grepStore("KEPT-NEXT")).toBeGreaterThan(0);
  });

  test("a folder paused under a settings file from before pauses were recorded", () => {
    running("a7");
    const scopes = { [canonicalScopePath(project)]: { mode: "paused", since: new Date().toISOString(), resumeTo: "on" } };
    writeFileSync(scopesPath(configPath), JSON.stringify({ version: 1, scopes }), "utf8");
    sleep(5);
    interject("a7", "SECRET-ASIDE the shed key");
    append(reply("SECRET-REPLY about the shed key"));
    scopeCli("--resume");
    runHook("Stop", "a7");
    expect(grepStore("SECRET-")).toBe(0);
    keptTheStart();
  });

  for (const over of [false, true]) {
    test(`typed in a subfolder whose own pause is ${over ? "over" : "still running"}, the turn ending in the on folder above it`, () => {
      const sub = join(project, "sub");
      mkdirSync(sub, { recursive: true });
      running("a8");
      setMode(sub, "paused");
      sleep(5);
      interject("a8", "SECRET-ASIDE the shed key", sub);
      append(reply("SECRET-REPLY about the shed key"));
      if (over) setMode(sub, "on");
      runHook("Stop", "a8");
      expect(grepStore("SECRET-")).toBe(0);
      keptTheStart();
      expect(refused()).toBe(1);
    });

    test(`typed in an on folder while a subfolder's pause is ${over ? "over" : "still running"}: kept`, () => {
      const sub = join(project, "sub");
      mkdirSync(sub, { recursive: true });
      running("a9");
      setMode(sub, "paused");
      sleep(5);
      interject("a9", "KEPT-ASIDE also the gate", project);
      append(reply("KEPT-REPLY the gate is shut"));
      if (over) setMode(sub, "on");
      runHook("Stop", "a9");
      keptTheStart();
      expect(grepStore("KEPT-ASIDE")).toBeGreaterThan(0);
      expect(grepStore("KEPT-REPLY")).toBeGreaterThan(0);
      expect(refused()).toBe(0);
    });
  }

  for (const over of [false, true]) {
    test(`typed in an on folder, absorbed in a subfolder whose pause is ${over ? "over" : "still running"} at the turn's end: kept`, () => {
      const sub = join(project, "sub");
      mkdirSync(sub, { recursive: true });
      running("c1");
      setMode(sub, "paused");
      sleep(5);
      interject("c1", "KEPT-ASIDE also the gate", project, sub);
      append(reply("KEPT-REPLY the gate is shut"));
      if (over) setMode(sub, "on");
      runHook("Stop", "c1");
      keptTheStart();
      expect(grepStore("KEPT-ASIDE")).toBeGreaterThan(0);
      expect(grepStore("KEPT-REPLY")).toBeGreaterThan(0);
      expect(refused()).toBe(0);
    });
  }

  test("the clock set back, then past the time a pause ended: what was typed while on is kept", () => {
    running("c2");
    setMode(project, "paused", Date.now() - 1_000);
    const ends = Date.now() + 2_500;
    setMode(project, "on", ends);
    interject("c2", "KEPT-ASIDE also the gate");
    append(reply("KEPT-REPLY the gate is shut"));
    expect(Date.now()).toBeLessThan(ends);
    sleep(ends - Date.now() + 50);
    runHook("Stop", "c2");
    keptTheStart();
    expect(grepStore("KEPT-ASIDE")).toBeGreaterThan(0);
    expect(grepStore("KEPT-REPLY")).toBeGreaterThan(0);
    expect(refused()).toBe(0);
  });

  for (const where of ["the folder, resumed between", "a subfolder still paused, the second typed outside it"] as const) {
    test(`the same words typed once inside a pause and once while on (${where}): only the second is kept`, () => {
      const sub = join(project, "sub");
      mkdirSync(sub, { recursive: true });
      const own = where.startsWith("the folder");
      running("c3");
      setMode(own ? project : sub, "paused");
      sleep(5);
      interject("c3", "go on", own ? project : sub);
      append(reply("SECRET-REPLY about the shed key"));
      if (own) resume();
      interject("c3", "go on", project, own ? project : sub);
      append(reply("KEPT-REPLY the gate is shut"));
      runHook("Stop", "c3");
      expect(grepStore("SECRET-")).toBe(0);
      keptTheStart();
      expect(grepStore("KEPT-REPLY")).toBeGreaterThan(0);
      expect(refused()).toBe(1);
    });
  }

  test("the same words typed in a paused subfolder and again in the on folder, whose line is still to come: the paused one is refused", () => {
    const sub = join(project, "sub");
    mkdirSync(sub, { recursive: true });
    running("c4");
    setMode(sub, "paused");
    sleep(5);
    interject("c4", "SECRET-OK the shed key", sub);
    append(reply("SECRET-REPLY about the shed key"));
    runHook("UserPromptSubmit", "c4", { prompt: "SECRET-OK the shed key" });
    append(reply("SECRET-MORE about the shed key"));
    runHook("Stop", "c4");
    expect(grepStore("SECRET-")).toBe(0);
    keptTheStart();
    expect(refused()).toBe(1);
  });

  test("typed while on, taken in only after a pause and a resume: kept", () => {
    running("b1");
    const entry = absorbed("KEPT-ASIDE also the gate");
    sleep(5);
    setMode(project, "paused");
    sleep(5);
    resume();
    append(entry, reply("KEPT-REPLY the gate is shut"));
    runHook("Stop", "b1");
    keptTheStart();
    expect(grepStore("KEPT-ASIDE")).toBeGreaterThan(0);
    expect(grepStore("KEPT-REPLY")).toBeGreaterThan(0);
    expect(refused()).toBe(0);
  });

  for (const [name, write] of [
    ["nothing written", () => undefined],
    ["the folder set on again", () => scopeCli("--on")],
    ["set on at a time still ahead", () => setMode(project, "on", Date.now() + 3_600_000)],
    ["a pause that ended at a time still ahead", () => (setMode(project, "paused", Date.now() - 1_000), setMode(project, "on", Date.now() + 3_600_000))],
    ["a pause that ends before it starts", () => (setMode(project, "paused", Date.now() + 3_600_000), setMode(project, "on"))],
    ["a settings file that will not read", () => writeFileSync(scopesPath(configPath), "{", "utf8")],
  ] as const) {
    test(`no pause (${name}): the whole turn is kept`, () => {
      running("b2");
      const entry = absorbed("KEPT-ASIDE also the gate");
      write();
      append(entry, reply("KEPT-REPLY the gate is shut"));
      runHook("Stop", "b2");
      keptTheStart();
      expect(grepStore("KEPT-ASIDE")).toBeGreaterThan(0);
      expect(grepStore("KEPT-REPLY")).toBeGreaterThan(0);
      expect(refused()).toBe(0);
    });
  }

  test("the rule, directly: where a refused part starts and ends", () => {
    const start = { prompt: { key: "s", sentAt: 1 } };
    const at = (sentAt?: number, cwd?: string) => ({ absorbed: { key: "a", ...(sentAt === undefined ? {} : { sentAt }), ...(cwd === undefined ? {} : { cwd }) } });
    const none = () => undefined;
    const marks = [{ pause: { from: 10, to: 20 } }, {}];
    // Before it, inside it, at its end; then a start.
    expect([...pausedRides([start, {}, at(9), {}, at(10), {}, at(20), {}, at(19), start, {}], marks, none, null)]).toEqual([[4, 4], [5, 4], [8, 8]]);
    // No time decides nothing: it rides with what stands before it.
    expect([...pausedRides([start, at(), {}, at(15), at(), {}], marks, none, null)]).toEqual([[3, 3], [4, 3], [5, 3]]);
    // The session's folder is asked for every prompt, another only for one typed in it.
    const pauseOf = (f: string) => (f === "/home" ? { from: 30, to: 40 } : f === "/sub" ? { from: 50, to: Number.POSITIVE_INFINITY } : undefined);
    expect([...pausedRides([start, at(35), at(55), at(35, "/sub"), at(55, "/sub"), at(55, "/other")], [], pauseOf, "/home").keys()]).toEqual([1, 3, 4]);
    // Its own marker: its key, 1 s before to 5 s after, written before the pause ended, and for one message only, the nearest.
    const long = (key: string, when: number, to = 90_000) => [...pausedRides([start, at(20_000), at(21_000)], [{ key, at: when }], () => ({ from: 10_000, to }), "/home").keys()];
    expect(long("a", 20_100)).toEqual([2]);
    expect(long("a", 20_900)).toEqual([1]);
    expect(long("a", 19_000)).toEqual([2]);
    expect(long("a", 26_000)).toEqual([1]);
    for (const [key, when, to] of [["b", 20_100, 90_000], ["a", 18_999, 90_000], ["a", 26_001, 90_000], ["a", 22_000, 22_000]] as const) expect(long(key, when, to)).toEqual([1, 2]);
    // A start's marker is not lent to an absorbed prompt with the same words.
    expect([...pausedRides([{ prompt: { key: "a", sentAt: 20_000 } }, at(20_500)], [{ key: "a", at: 20_100 }], () => ({ from: 10_000, to: 90_000 }), "/home").keys()]).toEqual([1]);
  });
});
