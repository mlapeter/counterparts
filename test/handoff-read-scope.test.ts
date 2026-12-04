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
 * The write side (fix round): from any folder, a handoff is never a write's
 * `updates` target or a settle's `over`/`holds`; each answers as a missing id.
 *
 * Through the doors: the MCP server's `recall`, `remember` and `session_end`
 * tools. Hermetic (CLAUDE.md): a
 * fresh temp data dir per test, removed afterwards.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { McpServer, deliberateRecall } from "../src/adapters/mcp/index.js";
import { recordSession } from "../src/adapters/sessions.js";
import { Counterpart } from "../src/core/counterpart.js";
import { setScope, writeScopes } from "../src/adapters/scopes.js";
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

/** A store in the test's dir, or in a subfolder of it (`sub`) for a twin. */
function open(sub?: string): Counterpart {
  const at = sub === undefined ? dir : join(dir, sub);
  const c = Counterpart.open({ dir: at });
  opened.push(c);
  return c;
}

function handoffIn(c: Counterpart, scope: string, session: string, body: string, day?: number): string {
  recordSession(c.store.dir, { sessionId: session, scope, phase: "start" });
  const w = c.handoffs.write({ body, scope, session, ...(day === undefined ? {} : { day }) });
  expect(w.written).toBe(true);
  return w.id as string;
}

function serverIn(c: Counterpart, scope: string, session: string): McpServer {
  recordSession(c.store.dir, { sessionId: session, scope, phase: "start" });
  return new McpServer({ counterpart: c, scope, registryDir: c.store.dir, session });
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

  test("the same, through a night child's door: B set off, so the night is fenced from it, and still not-found", async () => {
    const c = open();
    const id = handoffIn(c, B, "sess-b1", `Next: ${SECRET}.`);
    const scopesFile = join(dir, "scopes.json");
    writeScopes(scopesFile, setScope(null, B, "off", { at: "2026-12-04" }));
    const s = new McpServer({
      counterpart: c,
      session: "b8b8b8b8-0000-4000-8000-0000000000aa",
      scope: A,
      registryDir: dir,
      scopesFile,
      env: { COUNTERPARTS_NIGHT_CHILD: "dream", COUNTERPARTS_NIGHT_RUN: "1" },
    });
    const r = await s.call("recall", { handle: id });
    expect(JSON.stringify(r.structuredContent)).not.toContain(SECRET);
    expect(r.structuredContent["reason"]).toBe("handle-unknown");
  });

  test("an expired handoff (no longer listed) still opens in its own folder, and not from another", async () => {
    const c = open();
    c.store.advanceClock("2026-12-31");
    const day = c.store.livedDay();
    const id = handoffIn(c, B, "sess-b1", `Next: ${SECRET}.`, day - 60);
    expect(c.handoffsHere(B).map((h) => h.id)).not.toContain(id);
    expect((await serverIn(c, B, "sess-b2").call("recall", { handle: id })).structuredContent["reason"]).toBe("expanded");
    expect((await serverIn(c, A, "sess-a1").call("recall", { handle: id })).structuredContent["reason"]).toBe("handle-unknown");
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

/**
 * THE UPDATES ROAD (fix round of #945): a write's `updates` and a settle's
 * `over` are addresses too. A handoff is revised only through session_end's
 * handoff field, so from any folder an `sch_` handoff id there answers exactly
 * as an id that does not exist: no title carried, no held view of its words,
 * no link, no "a schema row"; and the handoff row is left as it was.
 */
describe("the updates road treats a handoff as a missing id", () => {
  const WROTE = "The bravo deploy key now rotates on Monday, after the kiln log check.";
  const MISSING = "sch_00000000dead";

  /** Two stores set up alike, each with B's handoff: one is asked with its id, the twin with a missing one. */
  function twins(): { c: Counterpart; id: string; t: Counterpart } {
    const c = open();
    const id = handoffIn(c, B, "sess-b1", `Next: ${SECRET}. Check the kiln log first.`);
    const t = open("twin");
    handoffIn(t, B, "sess-b1", `Next: ${SECRET}. Check the kiln log first.`);
    return { c, id, t };
  }

  /** An answer with its minted and asked ids masked, so the twins compare. */
  function masked(x: unknown, asked: string): string {
    return JSON.stringify(x).split(asked).join("ASKED").replace(/mem_[0-9a-f]+/g, "mem_X");
  }

  /** A check that the handoff row, and every edge at it, is as it was now. */
  function untouched(c: Counterpart, id: string): () => void {
    const before = c.store.row(id);
    const edges = JSON.stringify(c.store.edgesFrom(id));
    const into = JSON.stringify(c.store.allEdges().filter((e) => e.dst === id));
    return () => {
      const after = c.store.row(id);
      expect(after?.body).toBe(before?.body as string);
      expect(after?.revision).toBe(before?.revision as number);
      expect(after?.superseded_by ?? null).toBeNull();
      expect(after?.archived).toBe(0);
      expect(JSON.stringify(c.store.edgesFrom(id))).toBe(edges);
      expect(JSON.stringify(c.store.allEdges().filter((e) => e.dst === id))).toBe(into);
    };
  }

  for (const how of ["changed", "corrected", "open", undefined] as const) {
    test(`remember {text, updates: <another folder's handoff>${how === undefined ? "" : `, how: ${how}`}}: the missing id's answer, the handoff unchanged`, async () => {
      const { c, id, t } = twins();
      const check = untouched(c, id);
      const args = (u: string): Record<string, unknown> => ({ text: WROTE, updates: u, ...(how === undefined ? {} : { how }) });
      const got = await serverIn(c, A, "sess-a1").call("remember", args(id));
      const missing = await serverIn(t, A, "sess-a1").call("remember", args(MISSING));
      const said = JSON.stringify(got.structuredContent);
      expect(said).not.toContain(SECRET);
      expect(said).not.toContain(handoffTitle(B));
      expect(said).not.toContain("titleCarried");
      expect(masked(got.structuredContent, id)).toBe(masked(missing.structuredContent, MISSING));
      expect(got.isError ?? false).toBe(missing.isError ?? false);
      check();
      const minted = String(got.structuredContent["id"]);
      expect(c.store.row(minted)?.title ?? null).not.toBe(handoffTitle(B));
    });
  }

  test("remember {text, updates: <its own folder's handoff>}: also the missing id's answer (only session_end's handoff field revises one)", async () => {
    const { c, id, t } = twins();
    const check = untouched(c, id);
    const got = await serverIn(c, B, "sess-b2").call("remember", { text: WROTE, updates: id, how: "changed" });
    const missing = await serverIn(t, B, "sess-b2").call("remember", { text: WROTE, updates: MISSING, how: "changed" });
    expect(masked(got.structuredContent, id)).toBe(masked(missing.structuredContent, MISSING));
    check();
  });

  test("session_end memories [{content, updates: <another folder's handoff>}]: the missing id's answer, the handoff unchanged", async () => {
    const { c, id, t } = twins();
    const check = untouched(c, id);
    const got = await serverIn(c, A, "sess-a1").call("session_end", { session: "sess-a1", memories: [{ content: WROTE, updates: id }] });
    const missing = await serverIn(t, A, "sess-a1").call("session_end", { session: "sess-a1", memories: [{ content: WROTE, updates: MISSING }] });
    const said = JSON.stringify(got.structuredContent);
    expect(said).not.toContain(SECRET);
    expect(said).not.toContain(handoffTitle(B));
    expect(masked(got.structuredContent, id)).toBe(masked(missing.structuredContent, MISSING));
    check();
  });

  test("a write with no updates, in words close to the handoff's, is not linked to it by content either", async () => {
    const c = open();
    const id = handoffIn(c, B, "sess-b1", `Next: ${SECRET}. Check the kiln log first.`);
    const check = untouched(c, id);
    const got = await serverIn(c, A, "sess-a1").call("remember", { text: `Next: ${SECRET}. Check the kiln log first, then the gate.`, how: "changed" });
    expect(JSON.stringify(got.structuredContent)).not.toContain("titleCarried");
    check();
  });

  test("remember {settle: {over or holds: <a handoff>}}: unknown-memory, worded as for a missing id", async () => {
    const { c, id, t } = twins();
    const check = untouched(c, id);
    const body = { type: "memory" as const, kind: "fact" as const, body: "The kiln log is read first now.", salience: { relevance: 0.6, emotional: 0.3, predictive: 0.6 } };
    const holds = c.store.put(body);
    const tholds = t.store.put(body);
    const settle = (h: string, over: string): Record<string, unknown> => ({ settle: { holds: h, over, how: "changed", why: "moved" } });
    const got = await serverIn(c, A, "sess-a1").call("remember", settle(holds, id));
    const missing = await serverIn(t, A, "sess-a1").call("remember", settle(tholds, MISSING));
    expect(JSON.stringify(got.structuredContent)).not.toContain("schema");
    expect(got.structuredContent["settle"]).toMatchObject({ reason: "unknown-memory" });
    expect(masked(got.structuredContent, id)).toBe(masked(missing.structuredContent, MISSING));
    expect(got.isError ?? false).toBe(missing.isError ?? false);
    const asHolds = await serverIn(c, A, "sess-a1").call("remember", settle(id, holds));
    const missingHolds = await serverIn(t, A, "sess-a1").call("remember", settle(MISSING, tholds));
    expect(masked(asHolds.structuredContent, id)).toBe(masked(missingHolds.structuredContent, MISSING));
    check();
  });
});
