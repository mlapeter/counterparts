/**
 * GM2b (2026-12-03): the `ended` note reads the reminder WHERE IT NOW LIVES.
 *
 * GM2's review added `ended` beside a revision whose `recurring` or `occurredOn` was "none": the
 * repeat it ended, said with how to keep it. It read the row the revision named. But after a
 * reminder has MOVED (a revision that reschedules it, `carryReminder` + `moveReminder`), the old
 * id stays live with its date cleared, and the date and the repeat live on its successor. A later
 * revision of the OLD id with `recurring: "none"` still ends the repeat (`carryReminder` resolves
 * the holder through `reminderHolder`), but the note looked at the old row, found no repeat, and
 * said nothing. Now it resolves the holder the same way.
 *
 * Through the MCP doors (`remember`, `session_end`) on a temp store. Hermetic (CLAUDE.md).
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Counterpart } from "../src/core/counterpart.js";
import { McpServer } from "../src/adapters/mcp/index.js";

let dir: string;
const open: { close(): void }[] = [];
const SESSION = "sess_gm2b";
const clock = Date.parse("2026-11-02T09:00:00Z");

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-gm2b-"));
});

afterEach(() => {
  for (const c of open.splice(0)) {
    try {
      c.close();
    } catch {
      /* already closed */
    }
  }
  rmSync(dir, { recursive: true, force: true });
});

function server(): McpServer {
  const counterpart = Counterpart.open({ dir, now: () => clock, timeZone: "UTC" });
  open.push(counterpart);
  counterpart.store.advanceClock("2026-11-02");
  return new McpServer({ counterpart, session: SESSION, scope: "/scope/one", now: () => clock });
}

async function remember(s: McpServer, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const body = (await s.call("remember", args)).structuredContent;
  expect(body["stored"]).toBe(true);
  return body;
}

/** A weekly class, then a reschedule of it: the reminder (and its repeat) moves to the successor. */
async function movedWeekly(s: McpServer): Promise<{ old: string; holder: string }> {
  const first = await remember(s, { text: "Pottery class with Jun every week at the studio on Elm.", eventDate: "2026-11-10", recurring: "weekly" });
  const old = String(first["id"]);
  const moved = await remember(s, { text: "Pottery class with Jun at the studio on Elm moved to Wednesdays.", updates: old, eventDate: "2026-11-11", recurring: "weekly" });
  const holder = String(moved["id"]);
  expect((moved["reminder"] as Record<string, unknown>)["recurring"]).toBe("weekly");
  // The old id stays live, its date gone to the successor.
  expect(s.counterpart.store.row(old)?.event_date ?? null).toBeNull();
  expect(s.counterpart.store.row(holder)?.event_date).toBe("2026-11-11");
  return { old, holder };
}

type Ended = { field: string; was: string; note: string }[];

describe("GM2b: the ended note after a reminder moved", () => {
  test("remember: revising the OLD id with recurring \"none\" ends the repeat and says so", async () => {
    const s = server();
    const { old } = await movedWeekly(s);
    const once = await remember(s, { text: "Pottery class with Jun at the studio on Elm is a one-off now, not weekly.", updates: old, recurring: "none" });
    expect((once["reminder"] as Record<string, unknown> | undefined)?.["recurring"]).toBeUndefined();
    const ended = once["ended"] as Ended | undefined;
    expect(ended?.map((e) => [e.field, e.was])).toEqual([["recurring", "weekly"]]);
    expect(ended?.[0]?.note).toContain("weekly repeat ended");
  });

  test("session_end: the same revision of the old id says what it ended", async () => {
    const s = server();
    const { old } = await movedWeekly(s);
    const out = (await s.call("session_end", { session: SESSION, memories: [{ content: "Pottery class with Jun at the studio on Elm is a one-off now, not weekly.", updates: old, recurring: "none" }] })).structuredContent;
    const outcome = (out["outcomes"] as Record<string, unknown>[])[0] ?? {};
    expect(outcome["stored"]).toBe(true);
    expect((outcome["ended"] as Ended | undefined)?.map((e) => [e.field, e.was])).toEqual([["recurring", "weekly"]]);
  });

  test("the holder's own id still reports, as before", async () => {
    const s = server();
    const { holder } = await movedWeekly(s);
    const once = await remember(s, { text: "Pottery class with Jun on Wednesdays is a one-off now, not weekly.", updates: holder, recurring: "none" });
    expect((once["ended"] as Ended | undefined)?.map((e) => [e.field, e.was])).toEqual([["recurring", "weekly"]]);
  });
});
