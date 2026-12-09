/**
 * AS1 (2026-12-09): an answer is offered the open ask it answers. A 12-07
 * memory ended "Ask how Miles's first ski day went."; the answer, saved
 * without `updates`, was shown three closer neighbours and not the ask, so the
 * ask stayed live and a sibling session asked again. The write-time neighbour
 * list now puts a same-subject memory that carries an open ask first, with a
 * plain line on it. Real path: `remember` and `session_end` through MCP.
 * Hermetic: every test makes its own temp store and removes it.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openServer } from "../src/adapters/mcp/index.js";
import type { McpServer, ToolResult } from "../src/adapters/mcp/index.js";
import { OPEN_ASK_NOTE } from "../src/core/reconsolidation.js";

const ENV = "COUNTERPARTS_DATA_DIR";

let dir: string;
let priorEnv: string | undefined;
const open: { close(): void }[] = [];

beforeEach(() => {
  priorEnv = process.env[ENV];
  dir = mkdtempSync(join(tmpdir(), "counterparts-open-ask-"));
  process.env[ENV] = dir;
});

afterEach(() => {
  for (const c of open.splice(0)) {
    try {
      c.close();
    } catch {
      /* already closed */
    }
  }
  if (priorEnv === undefined) delete process.env[ENV];
  else process.env[ENV] = priorEnv;
  rmSync(dir, { recursive: true, force: true });
});

function server(session: string): McpServer {
  const s = openServer({ dir, session, scope: "/scope/one" });
  open.push(s.counterpart);
  return s;
}

function body(r: ToolResult): Record<string, unknown> {
  return r.structuredContent;
}

async function remember(s: McpServer, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const out = body(await s.call("remember", args));
  expect(typeof out["id"]).toBe("string");
  return out;
}

/**
 * The incident's shape, from an EARLIER session: the ask is one line at the
 * end of a longer memory, and several closer memories on the same subject sit
 * beside it (each of which would outrank it on similarity alone).
 */
async function seed(): Promise<{ ask: string; unrelated: string }> {
  const s = server("sess_earlier");
  const store = s.counterpart.store;
  for (const d of ["2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07"]) store.advanceClock(d);
  const ask = (
    await remember(s, {
      title: "Miles ski school weekend",
      text:
        "Miles starts ski school this weekend with his class at the mountain. Mike packed his rental boots, goggles and the lift ticket on Friday night; the bus leaves the school at seven and comes back by four. Ask how Miles's first ski day went.",
      saidBy: "owner",
    })
  )["id"] as string;
  await remember(s, { title: "Miles first ski day nerves", text: "Miles was nervous about his first ski day and the ski lift." });
  await remember(s, { title: "Miles first ski day gear", text: "Miles's first ski day gear: helmet, goggles, rental skis from the ski shop." });
  await remember(s, { title: "Miles ski day friends", text: "Miles's friends Theo and Ana go on the ski day too, first ski day for all three." });
  const unrelated = (
    await remember(s, { title: "Dentist follow-up", text: "Mike's dentist appointment is booked. Ask whether the crown still hurts after the cleaning." })
  )["id"] as string;
  s.counterpart.close();
  open.splice(open.indexOf(s.counterpart), 1);
  return { ask, unrelated };
}

const ANSWER = {
  title: "Miles's first ski day",
  text: "Mike said Miles loved his first ski day: he fell a few times on the ski lift, then made it down the green run by lunch.",
  saidBy: "owner",
};

describe("AS1: an answer is offered the open ask it answers", () => {
  test("remember: the ask is listed first, with the plain line, and the unrelated ask is not", async () => {
    const { ask, unrelated } = await seed();
    const s = server("sess_later");
    const out = await remember(s, ANSWER);
    const neighbours = out["neighbours"] as Record<string, unknown>[];
    expect(Array.isArray(neighbours)).toBe(true);
    expect(neighbours[0]?.["id"]).toBe(ask);
    expect(neighbours[0]?.["openAsk"]).toBe(OPEN_ASK_NOTE);
    expect(OPEN_ASK_NOTE).toContain("this looks like the answer to an open ask: close it with updates");
    expect(neighbours.map((n) => n["id"])).not.toContain(unrelated);
    // Only the ask carries the line.
    expect(neighbours.slice(1).every((n) => n["openAsk"] === undefined)).toBe(true);
  });

  test("session_end: the same, on the entry's own neighbours", async () => {
    const { ask, unrelated } = await seed();
    const s = server("sess_later");
    const r = body(await s.call("session_end", { memories: [{ title: ANSWER.title, content: ANSWER.text, saidBy: "owner" }] }));
    const outcomes = r["outcomes"] as Record<string, unknown>[];
    const neighbours = outcomes[0]?.["neighbours"] as Record<string, unknown>[];
    expect(Array.isArray(neighbours)).toBe(true);
    expect(neighbours[0]?.["id"]).toBe(ask);
    expect(neighbours[0]?.["openAsk"]).toBe(OPEN_ASK_NOTE);
    expect(neighbours.map((n) => n["id"])).not.toContain(unrelated);
  });

  test("followed through MCP, the close holds: a later write on the subject is not offered the ask again", async () => {
    const { ask } = await seed();
    const s = server("sess_later");
    const answer = (await remember(s, ANSWER))["id"] as string;
    // The route the line names: the answer is already stored, so settle alone.
    const settled = body(await s.call("remember", { settle: { holds: answer, over: ask, how: "changed", why: "answered" } }));
    expect((settled["settle"] as Record<string, unknown>)["ok"]).toBe(true);
    const later = await remember(s, { title: "Miles ski day photos", text: "Mike shared photos of Miles's first ski day on the green run." });
    const neighbours = (later["neighbours"] as Record<string, unknown>[] | undefined) ?? [];
    expect(neighbours.some((n) => n["openAsk"] !== undefined)).toBe(false);
  });

  test("followed by updates (with unresolved: false, or status: done), the close holds too", async () => {
    for (const close of [{ unresolved: false }, { status: "done" }]) {
      const { ask } = await seed();
      const s = server("sess_later");
      const out = await remember(s, { ...ANSWER, updates: ask, ...close });
      expect(((out["neighbours"] as Record<string, unknown>[] | undefined) ?? []).some((n) => n["openAsk"] !== undefined)).toBe(false);
      const later = await remember(s, { title: "Miles ski day photos", text: "Mike shared photos of Miles's first ski day on the green run." });
      const neighbours = (later["neighbours"] as Record<string, unknown>[] | undefined) ?? [];
      expect(neighbours.some((n) => n["openAsk"] !== undefined)).toBe(false);
      s.counterpart.close();
      open.splice(0);
      rmSync(dir, { recursive: true, force: true });
      dir = mkdtempSync(join(tmpdir(), "counterparts-open-ask-"));
      process.env[ENV] = dir;
    }
  });

  for (const [name, fields] of [
    ["status: asked", { status: "asked" }],
    ["status: planned", { status: "planned" }],
    ["unresolved: true", { unresolved: true }],
  ] as const) {
    test(`an ask carried by ${name} alone (no "Ask" sentence) is offered first`, async () => {
      const s = server("sess_earlier");
      for (const d of ["2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07"]) s.counterpart.store.advanceClock(d);
      const ask = (await remember(s, { title: "Miles first ski day: how it went", text: "Find out from Mike how Miles's first ski day went.", ...fields }))["id"] as string;
      await remember(s, { title: "Miles first ski day nerves", text: "Miles was nervous about his first ski day and the ski lift." });
      await remember(s, { title: "Miles first ski day gear", text: "Miles's first ski day gear: helmet, goggles, rental skis from the ski shop." });
      await remember(s, { title: "Miles ski day friends", text: "Miles's friends Theo and Ana go on the ski day too, first ski day for all three." });
      s.counterpart.close();
      open.splice(0);
      const later = server("sess_later");
      const neighbours = (await remember(later, ANSWER))["neighbours"] as Record<string, unknown>[];
      expect(neighbours[0]?.["id"]).toBe(ask);
      expect(neighbours[0]?.["openAsk"]).toBe(OPEN_ASK_NOTE);
    });
  }

  test("a long memory whose only tie to the answer is its \"Ask …\" sentence is still offered", async () => {
    const s = server("sess_earlier");
    for (const d of ["2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07"]) s.counterpart.store.advanceClock(d);
    const ask = (
      await remember(s, {
        title: "Saturday errands and the week ahead",
        text:
          "Saturday: Mike picked up the dry cleaning, returned the library books, bought groceries for the week (oat milk, apples, rice, coffee beans), took the recycling to the depot, booked the car service for Tuesday morning, called the plumber about the kitchen tap, paid the electricity bill, and planned dinners through Wednesday. Ask how Miles's first ski day went.",
      })
    )["id"] as string;
    s.counterpart.close();
    open.splice(0);
    const later = server("sess_later");
    const neighbours = ((await remember(later, ANSWER))["neighbours"] as Record<string, unknown>[] | undefined) ?? [];
    expect(neighbours[0]?.["id"]).toBe(ask);
    expect(neighbours[0]?.["openAsk"]).toBe(OPEN_ASK_NOTE);
  });

  test("a protected memory is never offered as an open ask (its settle would be refused)", async () => {
    const { ask } = await seed();
    const s = server("sess_later");
    s.counterpart.store.updatePhysics(ask, { protected: true });
    const neighbours = ((await remember(s, ANSWER))["neighbours"] as Record<string, unknown>[] | undefined) ?? [];
    expect(neighbours.some((n) => n["openAsk"] !== undefined)).toBe(false);
  });

  test("a write that is itself an ask is not told it answers one", async () => {
    const { ask } = await seed();
    const s = server("sess_later");
    const out = await remember(s, { title: "Miles ski day again", text: "Ask Miles whether he wants a second ski day after his first ski day.", status: "asked" });
    const neighbours = (out["neighbours"] as Record<string, unknown>[] | undefined) ?? [];
    expect(neighbours.some((n) => n["openAsk"] !== undefined)).toBe(false);
    void ask;
  });
});
