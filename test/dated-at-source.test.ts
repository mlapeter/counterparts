/**
 * P8 lane W + P0 (2026-12-06): dated obligations asked for at the source, and
 * a write-time hint for a day ahead an undated entry names. Real-path tests go
 * through the MCP `remember` and `session_end` doors. Hermetic: a fresh temp
 * dir each test.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openServer, toolSpec } from "../src/adapters/mcp/index.js";
import type { McpServer, ToolResult } from "../src/adapters/mcp/index.js";
import { renderDescription } from "../src/adapters/mcp/tools.js";
import { desktopWriteUpAsk } from "../src/adapters/mcp/server-words.js";
import { stopAsk } from "../src/adapters/claude-code/hooks.js";
import { codexStopAsk } from "../src/adapters/codex/words.js";
import { horizonFor } from "../src/core/briefing.js";
import { DATED_ASK_CLAUSE, DATED_RULE, DATE_HINT_SHOWN_EVENT, DATE_HINT_TUNABLES, dateHints } from "../src/core/date-hint.js";
import { daysAheadNamed } from "../src/core/time.js";

let dir: string;
const open: { close(): void }[] = [];
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-dated-source-"));
});
afterEach(() => {
  for (const c of open.splice(0)) c.close();
  rmSync(dir, { recursive: true, force: true });
});

const TODAY = "2026-12-06";
function server(): McpServer {
  const s = openServer({ dir, session: "sess_dated", scope: "/scope/one" });
  open.push(s.counterpart);
  for (const d of ["2026-12-04", "2026-12-05", TODAY]) s.counterpart.store.advanceClock(d);
  return s;
}
const payload = (r: ToolResult): Record<string, unknown> => JSON.parse(r.content[0]?.text ?? "{}") as Record<string, unknown>;

describe("lane W: the asks say it once", () => {
  test("the Stop ask, the chat ask and Codex's carry the clause, with no field name", () => {
    for (const ask of [stopAsk("SID", 2), desktopWriteUpAsk("s1"), codexStopAsk("SID", 2, undefined)]) {
      expect(ask).toContain(DATED_ASK_CLAUSE);
    }
    expect(DATED_ASK_CLAUSE).not.toContain("eventDate");
    expect(DATED_ASK_CLAUSE).toContain("after today");
    expect(DATED_ASK_CLAUSE).toContain("3 at most");
  });

  test("session_end's served description carries the whole rule inside the first 2,048 characters", () => {
    const served = renderDescription(toolSpec("session_end")!).slice(0, 2_048);
    expect(served).toContain(DATED_RULE);
    // Who said it decides how it speaks, with the fields as they exist.
    expect(DATED_RULE).toContain("saidBy owner: remind plain");
    expect(DATED_RULE).toContain("quiet until they confirm");
    expect(DATED_RULE).toContain("a range opening when the prep should start");
  });
});

describe("daysAheadNamed", () => {
  test("names days still ahead, a year held, a yearless one only near", () => {
    expect(daysAheadNamed("The permit renewal is due Dec 20.", TODAY)).toEqual([{ day: "2026-12-20", words: "Dec 20" }]);
    expect(daysAheadNamed("Support ends 30 June 2027.", TODAY).map((d) => d.day)).toEqual(["2027-06-30"]);
    expect(daysAheadNamed("Merged 2026-12-01; next check 2026-12-18.", TODAY).map((d) => d.day)).toEqual(["2026-12-18"]);
    expect(daysAheadNamed("Results on 15 January; call before.", TODAY).map((d) => d.day)).toEqual(["2027-01-15"]);
  });
  test("names none: a day gone by, today, an ordinary word, another year, a version or a number", () => {
    for (const t of [
      "On 1 Dec the car was listed.",
      "Due Dec 6, today.",
      "the may 20 thing",
      "Born 12 March 1990.",
      "In 2025 the fair was Dec 14.",
      "Version 0.4.6 shipped; PR #16 merged; 16GB.",
    ]) expect(daysAheadNamed(t, TODAY)).toEqual([]);
  });
  test("a done record is never hinted; the switch turns it off", () => {
    expect(dateHints({ title: null, text: "Filed for Dec 20.", status: "done" }, TODAY)).toEqual([]);
    DATE_HINT_TUNABLES.ON = false;
    try {
      expect(dateHints({ title: null, text: "Due Dec 20.", status: null }, TODAY)).toEqual([]);
    } finally {
      DATE_HINT_TUNABLES.ON = true;
    }
  });
});

describe("lane P0: the write-time date hint, through the doors", () => {
  test("remember: an undated entry naming a day ahead is told which, nothing dated, and counted", async () => {
    const srv = server();
    const out = payload(await srv.call("remember", { text: "The county said the permit renewal is due Dec 20; Mike has the forms." }));
    const id = String(out["id"]);
    expect(out["dateHintDays"]).toEqual(["2026-12-20"]);
    expect(String(out["dateHint"])).toContain('2026-12-20 ("Dec 20")');
    expect(String(out["dateHint"])).toContain(`updates: ${id}`);
    expect(srv.counterpart.store.row(id)?.event_date).toBeNull();
    expect(srv.counterpart.store.eventLog({ name: DATE_HINT_SHOWN_EVENT, sinceDay: 0, order: "desc", limit: 10 }).map((r) => r.ref)).toEqual([id]);
  });

  test("remember: no hint with an eventDate, for a done record, or for a day gone by", async () => {
    const srv = server();
    expect(payload(await srv.call("remember", { text: "Permit renewal due Dec 20.", eventDate: "2026-12-20" }))["dateHint"]).toBeUndefined();
    expect(payload(await srv.call("remember", { text: "Renewed the permit, good through Dec 20.", status: "done" }))["dateHint"]).toBeUndefined();
    expect(payload(await srv.call("remember", { text: "The fair on Dec 1 was crowded." }))["dateHint"]).toBeUndefined();
  });

  test("one hint, not two: the date hint stands in for reminderHint; weekday words still get that one", async () => {
    const srv = server();
    const both = payload(await srv.call("remember", { text: "Remind Mike on Dec 20 to file the renewal." }));
    expect(both["dateHint"]).toBeDefined();
    expect(both["reminderHint"]).toBeUndefined();
    const weekday = payload(await srv.call("remember", { text: "Remind Mike Friday to call the county." }));
    expect(weekday["dateHint"]).toBeUndefined();
    expect(weekday["reminderHint"]).toBeDefined();
  });

  test("a revision that carries the date over is not hinted", async () => {
    const srv = server();
    const first = String(payload(await srv.call("remember", { text: "The county permit renewal for the shop.", eventDate: "2026-12-20" }))["id"]);
    const out = payload(await srv.call("remember", { text: "Permit renewal due Dec 20; forms are in.", updates: first }));
    expect(out["stored"]).toBe(true);
    expect(srv.counterpart.store.row(String(out["id"]))?.event_date).toBe("2026-12-20");
    expect(out["dateHint"]).toBeUndefined();
  });

  test("session_end: hinted on the undated entry only", async () => {
    const srv = server();
    const out = payload(
      await srv.call("session_end", {
        memories: [
          { content: "Mike was told the results come out on 15 January; he wants a call booked before." },
          { content: "The renewal is due Dec 20.", eventDate: "2026-12-20", saidBy: "owner", remind: "plain" },
          { content: "We cleaned up the build scripts." },
        ],
      }),
    );
    const outcomes = out["outcomes"] as Record<string, unknown>[];
    expect(outcomes.map((o) => o["stored"])).toEqual([true, true, true]);
    expect(outcomes[0]?.["dateHintDays"]).toEqual(["2027-01-15"]);
    expect(outcomes[1]?.["dateHint"]).toBeUndefined();
    expect(outcomes[2]?.["dateHint"]).toBeUndefined();
  });
});

describe("lead time: how a range comes back (the coordinator's question, 2026-12-06)", () => {
  test("a plain range opening for prep: said on its first day and its last; Coming up lists it as due on each day inside", async () => {
    const srv = server();
    const c = srv.counterpart;
    const out = payload(
      await srv.call("remember", { text: "Renewal due Dec 20; start the forms a week before.", eventDate: "2026-12-13..2026-12-20", saidBy: "owner", remind: "plain" }),
    );
    const id = String(out["id"]);
    const told = (at: string): string[] => c.plainReminders({ at }).filter((r) => r.memoryId === id).map((r) => r.beat);
    const today = (at: string): boolean => horizonFor(c.prospective, at).items.some((i) => i.id === id && i.today === true);
    // Before the window: not said, not due (its cue may warm recall, LEAD_DAYS before).
    expect(told("2026-12-11")).toEqual([]);
    expect(today("2026-12-11")).toBe(false);
    // First day: said once, and due.
    expect(told("2026-12-13")).toEqual(["opens"]);
    expect(today("2026-12-13")).toBe(true);
    // Inside: not said again, but due every day (the cost of a long prep window).
    expect(told("2026-12-16")).toEqual([]);
    expect(today("2026-12-16")).toBe(true);
    // Last day: said again.
    expect(told("2026-12-20")).toEqual(["last-day"]);
  });
});
