/**
 * A HANDOFF IS READ IN ITS OWN FOLDER, AND ONLY THERE (2026-12-04; handoff
 * INTERFACE-GAPS §2). A handoff (`sch_…`) is per folder: the wake of that
 * folder names it, `recall "handoffs"` there lists it, and its id opens it
 * there. From another folder its id, its exact title, and its id among `ids`
 * answer exactly as a handle that does not exist: not-found, never "exists
 * but hidden".
 *
 * Cross-folder reads recall allows by design stay open: a memory's id, a
 * chapter's address and a dream's id open anywhere (the wake's Elsewhere
 * names them; dream CONTRACT rule 6, "its id still opens anywhere").
 *
 * Through the door: the MCP server's `recall` tool. Hermetic (CLAUDE.md): a
 * fresh temp data dir per test, removed afterwards.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { McpServer, deliberateRecall } from "../src/adapters/mcp/index.js";
import { recordSession } from "../src/adapters/sessions.js";
import { Counterpart } from "../src/core/counterpart.js";
import { handoffTitle } from "../src/core/handoff/index.js";

const A = "/proj/alpha";
const B = "/proj/bravo";
const SECRET = "the bravo deploy key rotates on Friday";

let dir: string;
const opened: { close(): void }[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-handoff-scope-"));
});
afterEach(() => {
  for (const c of opened.splice(0)) {
    try {
      c.close();
    } catch {
      /* already closed */
    }
  }
  rmSync(dir, { recursive: true, force: true });
});

function open(): Counterpart {
  const c = Counterpart.open({ dir });
  opened.push(c);
  return c;
}

function handoffIn(c: Counterpart, scope: string, session: string, body: string): string {
  recordSession(dir, { sessionId: session, scope, phase: "start" });
  const w = c.handoffs.write({ body, scope, session });
  expect(w.written).toBe(true);
  return w.id as string;
}

function serverIn(c: Counterpart, scope: string, session: string): McpServer {
  recordSession(dir, { sessionId: session, scope, phase: "start" });
  return new McpServer({ counterpart: c, scope, registryDir: dir });
}

/** The parts of an answer that would tell "missing" from "hidden". */
function shape(r: { isError?: boolean; structuredContent: Record<string, unknown> }): Record<string, unknown> {
  const s = r.structuredContent;
  return {
    isError: r.isError ?? false,
    reason: s["reason"],
    path: s["path"],
    memories: s["memories"],
    considered: s["considered"],
    ambiguous: s["ambiguous"],
    keys: Object.keys(s).sort(),
  };
}

describe("a handoff's id opens in its own folder only", () => {
  test("from its folder: opens whole", async () => {
    const c = open();
    const id = handoffIn(c, B, "sess-b1", `Next: ${SECRET}.`);
    const r = await serverIn(c, B, "sess-b2").call("recall", { handle: id });
    expect(r.isError ?? false).toBe(false);
    expect(r.structuredContent["reason"]).toBe("expanded");
    expect(JSON.stringify(r.structuredContent)).toContain(SECRET);
  });

  test("from another folder, by id: not-found, the same answer as an id that does not exist", async () => {
    const c = open();
    const id = handoffIn(c, B, "sess-b1", `Next: ${SECRET}.`);
    const server = serverIn(c, A, "sess-a1");
    const r = await server.call("recall", { handle: id });
    expect(JSON.stringify(r.structuredContent)).not.toContain(SECRET);
    expect(r.structuredContent["reason"]).toBe("handle-unknown");
    const missing = await server.call("recall", { handle: "sch_00000000dead" });
    expect(shape(r)).toEqual(shape(missing));
  });

  test("from another folder, among ids: not-found per id, the readable ones still read", async () => {
    const c = open();
    const id = handoffIn(c, B, "sess-b1", `Next: ${SECRET}.`);
    const mem = c.store.put({ type: "memory", kind: "fact", body: "The ferry stops running at nine in winter.", salience: { relevance: 0.9, emotional: 0.5, predictive: 0.5 } });
    const server = serverIn(c, A, "sess-a1");
    const r = await server.call("recall", { ids: [id, mem] });
    expect(JSON.stringify(r.structuredContent)).not.toContain(SECRET);
    const memories = r.structuredContent["memories"] as { id: string }[];
    expect(memories.map((m) => m.id)).toEqual([mem]);
    const alone = await server.call("recall", { ids: [id] });
    const missing = await server.call("recall", { ids: ["sch_00000000dead"] });
    expect(JSON.stringify(alone.structuredContent)).not.toContain(SECRET);
    expect(alone.structuredContent["reason"]).toBe("handle-unknown");
    expect({ ...shape(alone), perId: undefined }).toEqual({ ...shape(missing), perId: undefined });
  });

  test("from another folder, by exact title: not-found, and two of them are not named as ambiguous", async () => {
    const c = open();
    handoffIn(c, B, "sess-b1", `Next: ${SECRET}.`);
    const server = serverIn(c, A, "sess-a1");
    const one = await server.call("recall", { handle: handoffTitle(B) });
    expect(JSON.stringify(one.structuredContent)).not.toContain(SECRET);
    expect(one.structuredContent["reason"]).toBe("handle-unknown");
    // A second session's handoff in B: the same title twice. From A, neither
    // id is listed as a choice.
    const second = handoffIn(c, B, "sess-b2", "Next: the other half of the bravo work.");
    const two = await server.call("recall", { handle: handoffTitle(B) });
    expect(two.structuredContent["reason"]).toBe("handle-unknown");
    expect(JSON.stringify(two.structuredContent)).not.toContain(second);
    // In B, the title still names the choice.
    const inB = await serverIn(c, B, "sess-b3").call("recall", { handle: handoffTitle(B) });
    expect(inB.structuredContent["reason"]).toBe("handle-ambiguous");
  });

  test("a retired (archived) handoff from another folder reads as not-found too", async () => {
    const c = open();
    const id = handoffIn(c, B, "sess-b1", `Next: ${SECRET}.`);
    c.store.archive(id, "retired in test");
    const r = await serverIn(c, A, "sess-a1").call("recall", { handle: id });
    expect(JSON.stringify(r.structuredContent)).not.toContain(SECRET);
    expect(r.structuredContent["reason"]).toBe("handle-unknown");
  });

  test("a retired handoff still opens in its own folder, as it did", async () => {
    const c = open();
    const id = handoffIn(c, B, "sess-b1", `Next: ${SECRET}.`);
    c.store.archive(id, "retired in test");
    const r = await serverIn(c, B, "sess-b2").call("recall", { handle: id });
    expect(r.structuredContent["reason"]).toBe("expanded");
  });

  test("a night reader in another folder is told not-found, not that the night is fenced from it", () => {
    const c = open();
    const id = handoffIn(c, B, "sess-b1", `Next: ${SECRET}.`);
    const r = deliberateRecall(c, { handle: id }, { sessionId: "night", closed: new Set([id]), scope: A });
    expect(r.reason).toBe("handle-unknown");
  });

  test("no folder (an empty scope) opens no handoff", () => {
    const c = open();
    const id = handoffIn(c, B, "sess-b1", `Next: ${SECRET}.`);
    expect(deliberateRecall(c, { handle: id }, { sessionId: "s", scope: "" }).reason).toBe("handle-unknown");
    expect(deliberateRecall(c, { handle: id }, { sessionId: "s", scope: "  " }).reason).toBe("handle-unknown");
  });

  test("the owner's console (no scope given, as `counterparts note --id` calls it) still reads any handoff", () => {
    const c = open();
    const id = handoffIn(c, B, "sess-b1", `Next: ${SECRET}.`);
    const r = deliberateRecall(c, { handle: id }, { sessionId: "console" });
    expect(r.reason).toBe("expanded");
    expect(r.memories[0]?.body).toContain(SECRET);
  });
});

describe("cross-folder reads recall allows by design stay open", () => {
  test("a memory written in another folder opens by id", async () => {
    const c = open();
    const mem = c.store.put({ type: "memory", kind: "fact", body: "The bravo kiln runs hot on the left.", origin: { scope: B }, salience: { relevance: 0.9, emotional: 0.5, predictive: 0.5 } });
    expect(c.store.row(mem)?.origin_scope).toBe(B);
    const r = await serverIn(c, A, "sess-a1").call("recall", { handle: mem });
    expect(r.structuredContent["reason"]).toBe("expanded");
    expect(JSON.stringify(r.structuredContent)).toContain("runs hot on the left");
  });

  test("a memory titled like another folder's handoff opens by that title, not shadowed by it", async () => {
    const c = open();
    handoffIn(c, B, "sess-b1", `Next: ${SECRET}.`);
    const mem = c.store.put({ type: "memory", kind: "fact", title: handoffTitle(B), body: "A note about the bravo handoff habit.", salience: { relevance: 0.9, emotional: 0.5, predictive: 0.5 } });
    const r = await serverIn(c, A, "sess-a1").call("recall", { handle: handoffTitle(B) });
    expect(r.structuredContent["reason"]).toBe("expanded");
    expect((r.structuredContent["memories"] as { id: string }[]).map((m) => m.id)).toEqual([mem]);
    expect(JSON.stringify(r.structuredContent)).not.toContain(SECRET);
  });
});
