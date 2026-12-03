/**
 * PLG1 (2026-12-03, security review C2): the hooks door's wake (`McpServer#hookWake`) leaves a morning share and
 * the write-up pointer for a later `wake` (each is a claim that builds its words), and says whether either may be
 * waiting (`later`), so the door's lead line doesn't tell the model to skip that `wake`. The peeks write nothing:
 * after the hook's wake and its commit, the share is still offered and the pointer still owed, and a `wake` call
 * carries each.
 *
 * Hermetic: a temp store per test, removed after it; a stub spawner.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { DESKTOP_HOST, DESKTOP_SCOPE } from "../src/adapters/hosts.js";
import { openServer } from "../src/adapters/mcp/index.js";
import type { McpServer, ToolResult } from "../src/adapters/mcp/index.js";
import { readSession, recordSession } from "../src/adapters/sessions.js";
import type { SpawnPlan } from "../src/adapters/spawn.js";
import { Counterpart } from "../src/core/counterpart.js";

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const SHARE = "ZQSHARE I keep coming back to the lighthouse we talked about.";

let root: string;
let dir: string;
const open: { close(): void }[] = [];

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "counterparts-plg1-later-")));
  dir = join(root, "store");
});

afterEach(() => {
  for (const c of open.splice(0)) {
    try {
      c.close();
    } catch {
      /* already closed */
    }
  }
  rmSync(root, { recursive: true, force: true });
});

function chatServer(): McpServer {
  const s = openServer({ dir, host: DESKTOP_HOST, lifecycle: { spawner: (_plan: SpawnPlan) => ({ pid: 4242 }) }, manifestVersion: () => null });
  open.push(s.counterpart);
  return s;
}

const textOf = (r: ToolResult): string => r.content.map((c) => c.text).join("\n");

/** A share reflected by `session` (a night with no live record: its reflector is done). */
function reflectedBy(session: string): string {
  const c = Counterpart.open({ dir, identity: { name: "Mike" } });
  try {
    const cite = c.store.put({
      type: "memory",
      kind: "fact",
      body: "We talked about the lighthouse at Quillmere.",
      salience: { relevance: 0.6, emotional: 0.3, predictive: 0.6 },
      physics: { birthDay: c.store.livedDay(), lastUsedDay: c.store.livedDay() },
    });
    const begun = c.reflections.begin({ session });
    if (!begun.ok) throw new Error(begun.reason);
    const done = c.reflections.finish({ reflection: begun.bundle.reflection, session, entry: "The lighthouse stays with me.", cites: [cite], share: { text: SHARE, cites: [cite] } });
    if (!done.ok) throw new Error(String(done.reason));
    return begun.bundle.reflection;
  } finally {
    c.close();
  }
}

/** A chat that talked two days ago and ended owing a write-up. */
function endedOwing(id: string): void {
  let at = Date.now() - 2 * DAY;
  const c = Counterpart.open({ dir, now: () => at });
  recordSession(dir, { sessionId: id, scope: DESKTOP_SCOPE, phase: "start", at });
  const turns: { role: "user"; text: string }[] = [];
  for (let i = 0; i < 6; i++) {
    at += 8 * MIN;
    turns.push({ role: "user", text: `${id} #${String(i)}: the relief valve is seated before the pump runs, or the loop loses pressure.` });
    c.captureSpans({ session: id, scope: DESKTOP_SCOPE, turns: [...turns] });
  }
  c.boundary({ session: id, scope: DESKTOP_SCOPE, kind: "stop" });
  c.boundary({ session: id, scope: DESKTOP_SCOPE, kind: "session-end" });
  recordSession(dir, { sessionId: id, scope: DESKTOP_SCOPE, phase: "end", at: at + 1 });
  c.close();
}

describe("PLG1: the hook's wake says what a later wake would carry, and claims none of it", () => {
  test("nothing waiting: later is false for both", () => {
    const s = chatServer();
    const w = s.hookWake();
    expect(w.result.isError).not.toBe(true);
    expect(w.later).toEqual({ share: false, pointer: false });
  });

  test("a morning share waiting: later.share, the share left out and still offered after the commit; a wake call carries it", async () => {
    const rid = reflectedBy("night-1");
    const s = chatServer();
    const w = s.hookWake();
    expect(w.later.share).toBe(true);
    expect(textOf(w.result)).not.toContain("ZQSHARE");
    w.commit();
    expect(s.counterpart.store.reflection(rid)?.share_state).toBe("offered");
    const woke = await s.call("wake", {});
    expect(textOf(woke)).toContain("ZQSHARE");
    expect(s.counterpart.store.reflection(rid)?.share_state).toBe("told");
  });

  test("a write-up owed: later.pointer, the pointer left out and nothing marked; a wake call gives it", async () => {
    endedOwing("old-1");
    const s = chatServer();
    const w = s.hookWake();
    expect(w.later.pointer).toBe(true);
    expect(textOf(w.result)).not.toContain("old-1");
    w.commit();
    const hookSession = String(w.result.structuredContent["session"]);
    expect(readSession(dir, hookSession)?.writeUpPointer).toBeUndefined();
    const woke = await s.call("wake", {});
    expect(textOf(woke)).toContain("old-1");
  });
});
