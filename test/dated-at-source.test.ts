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
  // The clock pinned to TODAY: the hint reads days ahead of the server's own today.
  const s = openServer({ dir, session: "sess_dated", scope: "/scope/one", now: () => Date.UTC(2026, 11, 6, 18), timeZone: "UTC" });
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
    expect(DATED_RULE).toContain("date it the day the prep should start");
    expect(DATED_RULE).not.toContain("range");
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

describe("lead time: how a range would come back (the record behind asking for a single day, 2026-12-06)", () => {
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

describe("who said it: quiet until the owner confirms, with the fields as they exist", () => {
  test("an assistant-said dated entry, then the owner's confirming revision: the date carries over, now plain", async () => {
    const srv = server();
    const first = payload(await srv.call("remember", { text: "Told Mike the license renewal must be filed by Dec 20.", eventDate: "2026-12-20", saidBy: "self" }));
    const firstMeta = JSON.parse(srv.counterpart.store.row(String(first["id"]))?.meta ?? "{}") as Record<string, unknown>;
    expect(firstMeta["remind"]).toBe("quiet");
    const confirmed = payload(
      await srv.call("remember", { text: "Mike confirmed the license renewal must be filed by Dec 20.", updates: first["id"], remind: "plain", saidBy: "owner" }),
    );
    const row = srv.counterpart.store.row(String(confirmed["id"]));
    expect(row?.event_date).toBe("2026-12-20");
    expect((JSON.parse(row?.meta ?? "{}") as Record<string, unknown>)["remind"]).toBe("plain");
    expect(row?.said_by).toBe("owner");
  });
});

describe("lead time, quiet: what Coming up would show of a quiet range", () => {
  test("listed (not due) from its lead days, due each day inside, past after its last, never said outright", async () => {
    const srv = server();
    const c = srv.counterpart;
    const id = String(payload(await srv.call("remember", { text: "The county inspection window; prep the paperwork first.", eventDate: "2026-12-13..2026-12-20" }))["id"]);
    const line = (at: string) => {
      const h = horizonFor(c.prospective, at);
      return [...h.items, ...h.moreItems].find((i) => i.id === id);
    };
    expect(line("2026-12-09")).toBeUndefined();
    expect(line("2026-12-10")?.today).toBeUndefined(); // in the horizon 3 lead days before, not due
    expect(line("2026-12-10")).toBeDefined();
    for (const at of ["2026-12-13", "2026-12-16", "2026-12-20"]) expect(line(at)?.today).toBe(true);
    expect(line("2026-12-21")?.past).toBe(true);
    for (const at of ["2026-12-13", "2026-12-20"]) expect(c.plainReminders({ at }).some((r) => r.memoryId === id)).toBe(false);
  });
});

describe("who said it, in code: plain beside saidBy self or inferred is stored quiet", () => {
  const remindOf = (srv: McpServer, id: unknown): unknown => (JSON.parse(srv.counterpart.store.row(String(id))?.meta ?? "{}") as Record<string, unknown>)["remind"];
  test("remember: saidBy self + plain is stored quiet and said; saidBy owner + plain stays plain", async () => {
    const srv = server();
    const self = payload(await srv.call("remember", { text: "A letter said the warranty claim must be filed by Dec 20.", eventDate: "2026-12-20", remind: "plain", saidBy: "self" }));
    expect(remindOf(srv, self["id"])).toBe("quiet");
    expect(String(self["remindQuieted"])).toContain('saidBy: "owner"');
    const owner = payload(await srv.call("remember", { text: "Mike: remind me to call the county about the septic permit on Dec 18.", eventDate: "2026-12-18", remind: "plain", saidBy: "owner" }));
    expect(remindOf(srv, owner["id"])).toBe("plain");
    expect(owner["remindQuieted"]).toBeUndefined();
    const unsaid = payload(await srv.call("remember", { text: "Remind me to renew the boat trailer registration on Dec 22.", eventDate: "2026-12-22", remind: "plain" }));
    expect(remindOf(srv, unsaid["id"])).toBe("plain");
  });
  test("session_end: an inferred plain entry is stored quiet, its owner sibling plain", async () => {
    const srv = server();
    const out = payload(
      await srv.call("session_end", {
        memories: [
          { content: "From the inspector's page: the boiler inspection report is due Dec 19.", eventDate: "2026-12-19", remind: "plain", saidBy: "inferred" },
          { content: "Mike asked to be reminded to book the boiler inspector on Dec 15.", eventDate: "2026-12-15", remind: "plain", saidBy: "owner" },
        ],
      }),
    );
    const outcomes = out["outcomes"] as Record<string, unknown>[];
    expect(remindOf(srv, outcomes[0]?.["id"])).toBe("quiet");
    expect(outcomes[0]?.["remindQuieted"]).toBeDefined();
    expect(remindOf(srv, outcomes[1]?.["id"])).toBe("plain");
    expect(outcomes[1]?.["remindQuieted"]).toBeUndefined();
  });
  test("the date hint's own words say quiet unless they said it", async () => {
    const srv = server();
    const out = payload(await srv.call("remember", { text: "A newsletter says the grant application closes Dec 20." }));
    expect(String(out["dateHint"])).toContain("remind quiet unless they said it themselves");
  });
});

describe("one obligation, one dated memory: a new dated write is shown the dated copies near it", () => {
  test("remember twice, as a second session would: the second lists the first; a revision and an unrelated date list none", async () => {
    const srv = server();
    const first = payload(await srv.call("remember", { text: "The business license renewal must be filed with the county by Dec 20.", eventDate: "2026-12-20", saidBy: "owner", remind: "plain" }));
    const again = payload(await srv.call("remember", { text: "Business license renewal: file it with the county by Dec 20.", eventDate: "2026-12-20", saidBy: "owner", remind: "plain" }));
    expect((again["sameDated"] as { id: string }[] | undefined)?.map((d) => d.id)).toContain(String(first["id"]));
    expect(String(again["sameDatedHint"])).toContain('eventDate: "none"');
    const revised = payload(await srv.call("remember", { text: "Business license renewal is due Dec 20; the forms are filled in.", updates: first["id"], eventDate: "2026-12-20" }));
    expect(revised["sameDated"]).toBeUndefined();
    const other = payload(await srv.call("remember", { text: "Pick up the new reading glasses from the optician.", eventDate: "2026-12-12" }));
    expect(other["sameDated"]).toBeUndefined();
  });
  test("session_end: an entry is not listed against its sibling in the same call", async () => {
    const srv = server();
    const out = payload(
      await srv.call("session_end", {
        memories: [
          { content: "The business license renewal must be filed with the county by Dec 20.", eventDate: "2026-12-20" },
          { content: "Business license renewal: file it with the county by Dec 20.", eventDate: "2026-12-20" },
        ],
      }),
    );
    const outcomes = out["outcomes"] as Record<string, unknown>[];
    expect(outcomes.map((o) => o["stored"])).toEqual([true, true]);
    expect(outcomes[1]?.["sameDated"]).toBeUndefined();
  });
});

