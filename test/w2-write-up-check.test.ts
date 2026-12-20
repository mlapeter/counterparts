/**
 * W2 (2026-12-20): THE WRITE-UP CHECK (`core/write-up-check.ts`).
 *
 * A write-up is written after the fact from an ended session's words, by a
 * session that reads the transcript and not the store as it stands. So it
 * could mint "waiting on X" after another session had already saved X done
 * (born open after its answer, and the wake asked again), or save a second
 * copy of what another seat had saved. Now, before a write-up mints an open
 * or done entry, it is read against the store: a newer done memory that
 * clearly settles an open entry has it minted as history, not open; one
 * already saved in nearly the same words is not minted again; a less clear
 * match is minted with a note. Each says which memory it was.
 *
 * Real path: the SessionStart pointer, then `session_end` with `writeUp`
 * through MCP (fetch, then answer), on a temp store with two folders, and
 * `recall`'s still-open handle. Invented text only. Hermetic: a fresh temp
 * directory per test, removed after.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Counterpart } from "../src/core/counterpart.js";
import { openAdapter } from "../src/adapters/claude-code/index.js";
import type { HookInput } from "../src/adapters/claude-code/hooks.js";
import { openServer } from "../src/adapters/mcp/index.js";
import type { McpServer, ToolResult } from "../src/adapters/mcp/server.js";
import { readSession, recordSession } from "../src/adapters/sessions.js";

const DAY = 24 * 3_600_000;
const PIECE_GAP = 8 * 60_000;

let root: string;
let storeDir: string;
let PROJ: string;
let OTHER: string;
const open: { close(): void }[] = [];

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "counterparts-w2-writeup-")));
  storeDir = join(root, "store");
  PROJ = join(root, "proj");
  OTHER = join(root, "other");
  mkdirSync(PROJ, { recursive: true });
  mkdirSync(OTHER, { recursive: true });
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

/** A session that talked in PROJ two days ago, then ended without writing anything up. */
function endedUnwritten(id: string): void {
  let at = Date.now() - 2 * DAY;
  const c = Counterpart.open({ dir: storeDir, now: () => at });
  const start = at;
  recordSession(storeDir, { sessionId: id, scope: PROJ, phase: "start", at: start });
  const turns: { role: "user" | "assistant"; text: string }[] = [];
  for (let i = 0; i < 6; i++) {
    at = start + i * PIECE_GAP;
    turns.push({ role: "user", text: `Turn ${String(i)}: I asked Dana whether the bakery takes the lemon cake order for Saturday, and I'm still waiting to hear.` });
    turns.push({ role: "assistant", text: `(${String(i)}) understood.` });
    c.captureSpans({ session: id, scope: PROJ, turns: [...turns] });
  }
  expect(c.episodeAsk(id, { turns: 9, bytes: 6_000 }).asked).toBe(true);
  c.boundary({ session: id, scope: PROJ, kind: "stop" });
  c.boundary({ session: id, scope: PROJ, kind: "session-end" });
  recordSession(storeDir, { sessionId: id, scope: PROJ, phase: "end", at: start + 6 * PIECE_GAP + 1 });
  c.close();
}

/** One SessionStart in PROJ: the pointer names the session owed. */
function pointer(sessionId: string): string {
  const a = openAdapter({ dataDir: storeDir }, { command: "/bin/true", args: ["runner"], spawner: () => ({ pid: 4242 }), scope: { mode: "on", matched: PROJ, entry: null } });
  try {
    const input: HookInput = { sessionId, scope: PROJ, at: new Date().toISOString().slice(0, 10) };
    return a.sessionStart(input).ask ?? "";
  } finally {
    a.counterpart.close();
  }
}

function server(scope: string): McpServer {
  const s = openServer({ dir: storeDir, scope });
  open.push(s.counterpart);
  return s;
}

const payload = (r: ToolResult): Record<string, unknown> => r.structuredContent;

/** Saved since the ended session: from another folder, by another seat. */
async function savedSince(memories: Record<string, unknown>[]): Promise<string[]> {
  recordSession(storeDir, { sessionId: "other-seat", scope: OTHER, phase: "start" });
  const o = server(OTHER);
  const ids: string[] = [];
  for (const m of memories) {
    const out = payload(await o.call("remember", m));
    expect(typeof out["id"]).toBe("string");
    ids.push(out["id"] as string);
  }
  return ids;
}

/** Point new-1 at old-1, fetch it, and answer with `memories`. */
async function writeUp(memories: Record<string, unknown>[]): Promise<{ s: McpServer; out: Record<string, unknown> }> {
  expect(pointer("new-1")).toContain("writeUp: old-1");
  const s = server(PROJ);
  const fetched = payload(await s.call("session_end", { session: "new-1", writeUp: "old-1" }));
  expect(fetched["reason"]).toBe("part");
  const out = payload(await s.call("session_end", { session: "new-1", writeUp: "old-1", part: fetched["part"], memories }));
  return { s, out };
}

async function stillOpenIds(s: McpServer): Promise<string[]> {
  const r = payload(await s.call("recall", { handle: "still open" }));
  return ((r["items"] as { id: string }[] | undefined) ?? []).map((i) => i.id);
}

const DONE = {
  title: "Bakery lemon cake order answered",
  text: "Dana said yes: the bakery takes the lemon cake order for Saturday, pickup at ten.",
  status: "done",
};
const STALE = {
  title: "Waiting on the bakery about the lemon cake order",
  content: "Asked Dana whether the bakery takes the lemon cake order for Saturday; waiting on her answer.",
  status: "asked",
  unresolved: true,
};
const PLAIN = { content: "Dana's bakery is on Elm Street, two doors down from the hardware shop.", kind: "fact" };

describe("W2: a write-up is checked against what was saved since", () => {
  test("an open entry a newer done memory settles is minted as history, not open, and says which memory settled it", async () => {
    endedUnwritten("old-1");
    const [done] = await savedSince([DONE]);
    const { s, out } = await writeUp([STALE, PLAIN]);
    const outcomes = out["outcomes"] as Record<string, unknown>[];
    expect(outcomes.map((o) => o["stored"])).toEqual([true, true]);
    const stale = outcomes[0] as Record<string, unknown>;
    expect((stale["settledBy"] as Record<string, unknown> | undefined)?.["id"]).toBe(done);
    expect(String(stale["settledByNote"])).toContain(done as string);
    const row = s.counterpart.store.row(stale["id"] as string);
    expect(row?.status ?? null).toBeNull();
    expect(await stillOpenIds(s)).not.toContain(stale["id"]);
    // The plain fact is not checked, and not touched.
    expect(outcomes[1]?.["settledBy"]).toBeUndefined();
    expect(outcomes[1]?.["skippedFor"]).toBeUndefined();
  });

  test("an entry already saved in nearly the same words is not minted again; a part of only such entries still closes", async () => {
    endedUnwritten("old-1");
    const [saved] = await savedSince([{ title: "Lemon cake order for Saturday", text: "Dana confirmed the bakery takes the lemon cake order for Saturday, pickup at ten.", status: "done" }]);
    const { out } = await writeUp([{ title: "Lemon cake order for Saturday", content: "Dana confirmed the bakery takes the lemon cake order for Saturday, pickup at ten on the dot.", status: "done" }]);
    expect(out["isError"] ?? false).toBe(false);
    expect(out["reason"]).not.toBe("nothing-landed");
    const outcomes = out["outcomes"] as Record<string, unknown>[];
    expect(outcomes[0]?.["stored"]).toBe(false);
    expect(outcomes[0]?.["reason"]).toBe("write-up-saved");
    expect((outcomes[0]?.["skippedFor"] as Record<string, unknown> | undefined)?.["id"]).toBe(saved);
    // The last part's answer marked the ended session written up.
    expect(out["marked"]).toBe(true);
    expect(readSession(storeDir, "old-1")).not.toBeNull();
  });

  test("a less clear match is minted open, with a note naming the memory that may settle it", async () => {
    endedUnwritten("old-1");
    const [done] = await savedSince([DONE]);
    const { s, out } = await writeUp([
      { title: "Dana and the bakery", content: "Asked Dana whether the bakery could also bake a chocolate cake for Sunday; waiting on her.", status: "asked", unresolved: true },
    ]);
    const outcomes = out["outcomes"] as Record<string, unknown>[];
    expect(outcomes[0]?.["stored"]).toBe(true);
    expect(outcomes[0]?.["settledBy"]).toBeUndefined();
    expect((outcomes[0]?.["maySettle"] as Record<string, unknown> | undefined)?.["id"]).toBe(done);
    expect(String(outcomes[0]?.["maySettleNote"])).toContain(done as string);
    expect(s.counterpart.store.row(outcomes[0]?.["id"] as string)?.status).toBe("asked");
  });

  test("control: an open entry with nothing newer is minted as sent", async () => {
    endedUnwritten("old-1");
    const { s, out } = await writeUp([STALE]);
    const outcomes = out["outcomes"] as Record<string, unknown>[];
    expect(outcomes[0]?.["stored"]).toBe(true);
    expect(outcomes[0]?.["settledBy"]).toBeUndefined();
    expect(outcomes[0]?.["maySettle"]).toBeUndefined();
    expect(s.counterpart.store.row(outcomes[0]?.["id"] as string)?.status).toBe("asked");
    expect(await stillOpenIds(s)).toContain(outcomes[0]?.["id"]);
  });

  test("control: an ordinary session_end (not a write-up) is not checked", async () => {
    await savedSince([DONE]);
    recordSession(storeDir, { sessionId: "live-1", scope: PROJ, phase: "start" });
    const s = server(PROJ);
    const out = payload(await s.call("session_end", { session: "live-1", memories: [STALE] }));
    const outcomes = out["outcomes"] as Record<string, unknown>[];
    expect(outcomes[0]?.["stored"]).toBe(true);
    expect(outcomes[0]?.["settledBy"]).toBeUndefined();
    expect(s.counterpart.store.row(outcomes[0]?.["id"] as string)?.status).toBe("asked");
  });
});
