/**
 * The host's `api-request-blob` lines are not turns (2026-11-28).
 *
 * Seen from Claude Code 2.1.308, the host writes, beside the ordinary entries, one
 * `api-request-blob` line per new message of each request it sends to the
 * model (content-addressed by `hash`, listed by the next `api-request` line's
 * `tail`). They carry `message.role` and nothing else, so the reader took them
 * for the person and the model speaking: duplicates of real turns, and the
 * host's own renderings (`Tool loaded.`, system reminders) as conversation.
 *
 * The reader now reads turns only from `user`, `assistant` and untyped lines
 * (`transcript.ts#isTurnEntry`). Any other line with a role HOLDS the places
 * the old reading gave it, as empty `plumbing` turns, because a session's
 * capture cursor is an index into the turn list and must not move.
 *
 * Made-up text in the host's real shapes. Hermetic: every test makes its own
 * temp directory and removes it.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { toHookInput } from "../src/adapters/claude-code/bin/hook.js";
import { BOUNDARY_EVENT } from "../src/core/counterpart.js";
import { heldFindings } from "../src/adapters/claude-code/doctor.js";
import { payloadOf } from "../src/adapters/claude-code/doctor-finding.js";
import { HELD_UNKNOWN_EVENT, substanceOf } from "../src/adapters/claude-code/hooks.js";
import { openAdapter, parseTranscript } from "../src/adapters/claude-code/index.js";
import type { ClaudeCodeAdapter } from "../src/adapters/claude-code/index.js";
import type { SpawnPlan } from "../src/adapters/spawn.js";
import { recordSession } from "../src/adapters/sessions.js";

const ENV = "COUNTERPARTS_DATA_DIR";

let dir: string;
/** Transcripts live outside the store, as the host's do. */
let tdir: string;
let priorEnv: string | undefined;
const closers: (() => void)[] = [];

beforeEach(() => {
  priorEnv = process.env[ENV];
  dir = mkdtempSync(join(tmpdir(), "counterparts-blob-"));
  tdir = mkdtempSync(join(tmpdir(), "counterparts-blob-t-"));
  process.env[ENV] = dir;
});

afterEach(() => {
  for (const close of closers.splice(0)) {
    try {
      close();
    } catch {
      /* already closed */
    }
  }
  if (priorEnv === undefined) delete process.env[ENV];
  else process.env[ENV] = priorEnv;
  rmSync(dir, { recursive: true, force: true });
  rmSync(tdir, { recursive: true, force: true });
});

// ── the shapes ──────────────────────────────────────────────────────────────

let seq = 0;
const uuid = (): string => `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`;
const hash = (): string => String(++seq).padStart(64, "0");

const typed = (text: string): Record<string, unknown> => ({
  type: "user",
  uuid: uuid(),
  origin: { kind: "human" },
  promptSource: "typed",
  message: { role: "user", content: text },
});

const said = (text: string): Record<string, unknown> => ({
  type: "assistant",
  uuid: uuid(),
  message: { role: "assistant", model: "claude-test", content: [{ type: "text", text }] },
});

const call = (id: string, name: string, input: Record<string, unknown>): Record<string, unknown> => ({
  type: "assistant",
  uuid: uuid(),
  message: { role: "assistant", model: "claude-test", content: [{ type: "tool_use", id, name, input }] },
});

const result = (id: string): Record<string, unknown> => ({
  type: "user",
  uuid: uuid(),
  message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: "ok" }] },
});

/** One message of a request, as the host copies it: role and content, nothing else. */
const blob = (role: "user" | "assistant" | "system", content: unknown): Record<string, unknown> => ({
  type: "api-request-blob",
  sessionId: "s1",
  hash: hash(),
  message: { role, content },
});

const request = (): Record<string, unknown> => ({
  type: "api-request",
  sessionId: "s1",
  id: uuid(),
  timestamp: "2026-11-28T10:00:00.000Z",
  version: "2.1.332",
  keep: 0,
  tail: [],
});

const REMINDER = "<system-reminder>\nThe host's context for this turn, rendered for the model.\n</system-reminder>";

const P1 = "Can you rename the export helper and keep the old name as an alias?";
const A1 = "Renamed it and kept the alias, with a note on when to drop it.";
const P2 = "Now move the tests next to the module.";
const A2 = "Moved them; the suite passes as before.";

/**
 * Two exchanges, each followed by the host's copies of what it sent: the
 * person's words again with a reminder, the reply again, a tool call and its
 * result again, `Tool loaded.`, a system-role message.
 */
function firstHalf(): Record<string, unknown>[] {
  return [
    typed(P1),
    blob("system", [{ type: "text", text: "The host's system text." }]),
    blob("user", [{ type: "text", text: REMINDER }, { type: "text", text: P1 }]),
    request(),
    call("toolu_a", "mcp__counterparts__recall", { ids: ["mem_one"] }),
    result("toolu_a"),
    blob("assistant", [{ type: "tool_use", id: "toolu_a", name: "mcp__counterparts__recall", input: { ids: ["mem_one"] } }]),
    blob("user", [{ type: "tool_result", tool_use_id: "toolu_a", content: "ok" }, { type: "text", text: "Tool loaded." }]),
    request(),
    said(A1),
  ];
}

function secondHalf(): Record<string, unknown>[] {
  return [
    typed(P2),
    blob("assistant", [{ type: "text", text: A1 }]),
    blob("user", [{ type: "text", text: REMINDER }, { type: "text", text: P2 }]),
    request(),
    call("toolu_b", "Bash", { command: "ls" }),
    result("toolu_b"),
    blob("assistant", [{ type: "tool_use", id: "toolu_b", name: "Bash", input: { command: "ls" } }]),
    blob("user", [{ type: "tool_result", tool_use_id: "toolu_b", content: "ok" }, { type: "text", text: "Tool loaded." }]),
    request(),
    said(A2),
  ];
}

const isBlob = (e: Record<string, unknown>): boolean => e["type"] === "api-request-blob";
const jsonl = (entries: readonly Record<string, unknown>[]): string => entries.map((e) => JSON.stringify(e)).join("\n");

/**
 * THE OLD READING, without the old code: a blob line with its `type` taken
 * away goes down the untyped path exactly as master read every blob (master
 * never looked at `type` on a line with a role). Pinned below against the
 * count master's parser gave for this fixture.
 */
const asOldReading = (entries: readonly Record<string, unknown>[]): Record<string, unknown>[] =>
  entries.map((e) => {
    if (!isBlob(e)) return e;
    const { type: _type, ...rest } = e;
    return rest;
  });

/** Master's `parseTranscript` over `firstHalf()`, measured before the change. */
const OLD_FIRST_HALF_TURNS = 5;
/** And over both halves. */
const OLD_WHOLE_TURNS = 11;

// ── an adapter over a temp store, for capture ───────────────────────────────

function adapter(): ClaudeCodeAdapter {
  const a = openAdapter(
    { dataDir: dir, injectionBudgetBytes: 9000 },
    { command: "/bin/true", args: ["runner"], spawner: (_p: SpawnPlan) => ({ pid: 4242 }) },
  );
  closers.push(() => a.counterpart.close());
  return a;
}

function stopOver(a: ClaudeCodeAdapter, path: string): ReturnType<ClaudeCodeAdapter["stop"]> {
  const input = toHookInput(
    { hook_event_name: "Stop", session_id: "s1", cwd: dir, transcript_path: path, stop_hook_active: false },
    { scope: "proj", dataDir: dir },
  );
  return a.stop({ ...input, at: "2026-01-01" });
}

function spansOf(a: ClaudeCodeAdapter): { kind: string; text: string; hash: string }[] {
  const spans = a.counterpart.spans;
  return [...spans.spans("proj"), ...spans.assistantSpans("proj")].map((s) => ({ kind: s.kind, text: s.text, hash: s.hash }));
}

const allText = (a: ClaudeCodeAdapter): string => spansOf(a).map((s) => s.text).join("\n\n");
const occurrences = (hay: string, needle: string): number => hay.split(needle).length - 1;

// ═══════════════════════════════════════════════════════════════════════════

describe("an api-request-blob line is not a turn", () => {
  test("its places are held, empty and plumbing; every real turn keeps its index", () => {
    const whole = [...firstHalf(), ...secondHalf()];
    const now = parseTranscript(jsonl(whole));
    const old = parseTranscript(jsonl(asOldReading(whole)));
    expect(old.turns.length).toBe(OLD_WHOLE_TURNS);
    expect(now.turns.length).toBe(OLD_WHOLE_TURNS);
    for (let i = 0; i < now.turns.length; i++) {
      const n = now.turns[i]!;
      const o = old.turns[i]!;
      expect(n.role).toBe(o.role);
      expect(n.entry).toBe(o.entry);
      if (n.text === "") expect(n.source).toBe("plumbing");
      else expect(n).toEqual(o);
    }
  });

  test("what is said is what the same file says without the blobs", () => {
    const whole = [...firstHalf(), ...secondHalf()];
    const now = parseTranscript(jsonl(whole));
    const stripped = parseTranscript(jsonl(whole.filter((e) => !isBlob(e))));
    const real = now.turns.filter((t) => t.text !== "");
    expect(real.map((t) => [t.role, t.source, t.text])).toEqual(stripped.turns.map((t) => [t.role, t.source, t.text]));
    expect(real.map((t) => t.text)).toEqual([P1, A1, P2, A2]);
    // No host rendering is a turn, and none of it is anyone's words.
    expect(now.turns.some((t) => t.text.includes("Tool loaded.") || t.text.includes("system-reminder"))).toBe(false);
    // Tool calls and recall expansions are counted once, not again from the copies.
    expect(now.toolCalls.map((c) => c.id)).toEqual(["toolu_a", "toolu_b"]);
    expect(now.expansions.map((e) => e.ids)).toEqual([["mem_one"]]);
    // Pacing sees the two prompts and the two replies, nothing more.
    expect(substanceOf(now.turns)).toEqual(substanceOf(stripped.turns));
  });

  test("the old reading did take them for turns (the bug, pinned)", () => {
    const old = parseTranscript(jsonl(asOldReading([...firstHalf(), ...secondHalf()])));
    expect(old.turns.filter((t) => t.text === "Tool loaded.").length).toBe(2);
    expect(old.toolCalls.map((c) => c.id)).toEqual(["toolu_a", "toolu_a", "toolu_b", "toolu_b"]);
  });

  test("any other line type with a role is held the same way; untyped, user and assistant lines are read", () => {
    const read = parseTranscript(
      jsonl([
        { message: { role: "user", content: "An untyped line, as older files and fixtures write." } },
        { type: "some-future-line", message: { role: "user", content: "A copy the host made." } },
        { type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "A reply." }] } },
      ]),
    );
    expect(read.turns.map((t) => [t.role, t.source, t.text])).toEqual([
      ["user", "conversation", "An untyped line, as older files and fixtures write."],
      ["user", "plumbing", ""],
      ["assistant", "conversation", "A reply."],
    ]);
  });
});

describe("capture through the Stop hook", () => {
  test("a transcript with blob lines yields the same spans as the same transcript without them", () => {
    const whole = [...firstHalf(), ...secondHalf()];
    const withBlobs = join(tdir, "with.jsonl");
    const without = join(tdir, "without.jsonl");
    writeFileSync(withBlobs, jsonl(whole));
    writeFileSync(without, jsonl(whole.filter((e) => !isBlob(e))));

    const a = adapter();
    recordSession(dir, { sessionId: "s1", scope: "proj", phase: "start" });
    stopOver(a, withBlobs);
    const got = spansOf(a);

    // The same Stop over the blob-free file, on a store of its own.
    const other = mkdtempSync(join(tmpdir(), "counterparts-blob-b-"));
    try {
      const b = openAdapter(
        { dataDir: other, injectionBudgetBytes: 9000 },
        { command: "/bin/true", args: ["runner"], spawner: (_p: SpawnPlan) => ({ pid: 4242 }) },
      );
      try {
        recordSession(other, { sessionId: "s1", scope: "proj", phase: "start" });
        const input = toHookInput(
          { hook_event_name: "Stop", session_id: "s1", cwd: other, transcript_path: without, stop_hook_active: false },
          { scope: "proj", dataDir: other },
        );
        b.stop({ ...input, at: "2026-01-01" });
        // Text, kind and hash alike; `from`/`to` differ by design (the held places).
        expect(got).toEqual(spansOf(b));
      } finally {
        b.counterpart.close();
      }
    } finally {
      rmSync(other, { recursive: true, force: true });
    }
    expect(got.length).toBeGreaterThan(0);
    expect(got.some((s) => s.text.includes("Tool loaded.") || s.text.includes("system-reminder"))).toBe(false);
  });

  test("a session captured half under the old reading and half under the new loses nothing and repeats nothing", () => {
    const path = join(tdir, "t.jsonl");
    const a = adapter();
    recordSession(dir, { sessionId: "s1", scope: "proj", phase: "start" });

    // First Stop: the file as the OLD reader saw it.
    writeFileSync(path, jsonl(asOldReading(firstHalf())));
    stopOver(a, path);
    const cursor = a.counterpart.spans.cursor("proj", "s1");
    expect(cursor).toBe(OLD_FIRST_HALF_TURNS);
    const before = allText(a);
    expect(occurrences(before, P1)).toBeGreaterThan(0);
    // The old reading's damage, which this change leaves where it is.
    expect(before).toContain("Tool loaded.");

    // Upgrade; the host writes on into the same file, which was always typed.
    writeFileSync(path, jsonl([...firstHalf(), ...secondHalf()]));
    const input = toHookInput({ transcript_path: path, session_id: "s1" }, { scope: "proj", dataDir: dir });
    const turns = input.turns ?? [];
    // The cursor stands exactly where the new reading's second half begins.
    expect(turns.slice(0, cursor).filter((t) => t.text !== "").map((t) => t.text)).toEqual([P1, A1]);
    expect(turns.slice(cursor).filter((t) => t.text !== "").map((t) => t.text)).toEqual([P2, A2]);

    stopOver(a, path);
    const after = allText(a);
    expect(a.counterpart.spans.cursor("proj", "s1")).toBe(turns.length);
    // Nothing old again.
    for (const old of [P1, A1, "Tool loaded.", "system-reminder"]) {
      expect(occurrences(after, old)).toBe(occurrences(before, old));
    }
    // Everything new, once.
    expect(occurrences(after, P2)).toBe(1);
    expect(occurrences(after, A2)).toBe(1);
  });
});

describe("what the reader holds back is counted and said", () => {
  const FUTURE = "prompt-v2";
  const future = (text: string): Record<string, unknown> => ({ type: FUTURE, uuid: uuid(), message: { role: "user", content: text } });

  test("held lines are counted by type, once per line; none held, no field", () => {
    const read = parseTranscript(jsonl([...firstHalf(), future("Words a newer host filed under a new type."), ...secondHalf()]));
    // Seven blob lines with a user or assistant role (the system-role ones carry no turn and are not held).
    expect(read.held).toEqual({ "api-request-blob": 7, [FUTURE]: 1 });
    expect(parseTranscript(jsonl([typed(P1), said(A1)])).held).toBeUndefined();
  });

  test("through the Stop hook: the boundary row carries `held`, and only the unknown type is logged", () => {
    const path = join(tdir, "t.jsonl");
    writeFileSync(path, jsonl([...firstHalf(), future("Words a newer host filed under a new type."), ...secondHalf()]));
    const a = adapter();
    recordSession(dir, { sessionId: "s1", scope: "proj", phase: "start" });
    stopOver(a, path);
    const rows = a.counterpart.store.eventLog({ name: BOUNDARY_EVENT, limit: 10 });
    const row = payloadOf(rows.at(-1));
    expect(row["held"]).toBe(`api-request-blob=7,${FUTURE}=1`);
    expect(typeof row["excluded"]).toBe("number");
    const logged = a.events(HELD_UNKNOWN_EVENT).map((e) => e.data);
    expect(logged).toEqual([{ type: FUTURE, lines: 1 }]);
    // Nothing of its text anywhere.
    expect(allText(a)).not.toContain("a newer host filed");
    expect(JSON.stringify(rows)).not.toContain("a newer host filed");
    // Doctor names it, by type and count.
    const found = heldFindings(a.counterpart.store);
    expect(found.map((f) => [f.key, f.severity])).toEqual([["transcript-held", "amber"]]);
    expect(found[0]!.detail).toContain(`${FUTURE} (1 line)`);
  });

  test("blobs alone: on the row, not logged, and doctor stays silent", () => {
    const path = join(tdir, "t.jsonl");
    writeFileSync(path, jsonl([...firstHalf(), ...secondHalf()]));
    const a = adapter();
    recordSession(dir, { sessionId: "s1", scope: "proj", phase: "start" });
    stopOver(a, path);
    const row = payloadOf(a.counterpart.store.eventLog({ name: BOUNDARY_EVENT, limit: 10 }).at(-1));
    expect(row["held"]).toBe("api-request-blob=7");
    expect(a.events(HELD_UNKNOWN_EVENT)).toEqual([]);
    expect(heldFindings(a.counterpart.store)).toEqual([]);
  });

  test("a transcript with nothing held writes no `held` field", () => {
    const path = join(tdir, "t.jsonl");
    writeFileSync(path, jsonl([typed(P1), said(A1)]));
    const a = adapter();
    recordSession(dir, { sessionId: "s1", scope: "proj", phase: "start" });
    stopOver(a, path);
    const row = payloadOf(a.counterpart.store.eventLog({ name: BOUNDARY_EVENT, limit: 10 }).at(-1));
    expect("held" in row).toBe(false);
  });
});
