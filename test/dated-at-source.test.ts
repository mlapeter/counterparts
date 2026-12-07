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
import { DATED_ASK_CLAUSE, DATED_RULE, DATE_HINT_SHOWN_EVENT, DATE_HINT_TUNABLES, SAME_DATED_TUNABLES, dateHints } from "../src/core/date-hint.js";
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
    expect(DATED_ASK_CLAUSE).toContain("if after today and not done");
    expect(DATED_ASK_CLAUSE).toContain("3 at most");
  });

  test("session_end's entry eventDate carries the whole rule; the description itself is as short as before", () => {
    const spec = toolSpec("session_end")!;
    const entry = (spec.inputSchema as { properties: { memories: { items: { properties: Record<string, { description: string }> } } } }).properties.memories.items.properties;
    expect(entry["eventDate"]?.description).toContain(DATED_RULE);
    expect(renderDescription(spec)).not.toContain(DATED_RULE);
    expect(DATED_RULE).toContain("the day the prep should start");
    // Two cases kept apart (Lab round 2): the counterpart's own checks plain; the owner's obligation it alone stated quiet.
    expect(DATED_RULE).toContain("Remind plain for a check or follow-up you set yourself");
    expect(DATED_RULE).toContain("quiet for an obligation of theirs that only you stated, until they confirm");
    expect(DATED_RULE).toContain('A bare \"ok\" or \"yes\" to something read out');
    expect(DATED_RULE).toContain("the real due day kept in the words");
    expect(DATED_RULE).not.toContain("range");
    // The clause sits last in the Stop ask's list: nothing that was there moved.
    const ask = stopAsk("SID", 2);
    expect(ask.indexOf(DATED_ASK_CLAUSE)).toBeGreaterThan(ask.indexOf("`retireHandoff`"));
    expect(ask.indexOf(DATED_ASK_CLAUSE)).toBeGreaterThan(ask.indexOf("`rated`"));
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

describe("who said it, in code (`speakerQuiets`): a plain sent with saidBy inferred or unreadable is stored quiet", () => {
  const remindOf = (srv: McpServer, id: unknown): unknown => (JSON.parse(srv.counterpart.store.row(String(id))?.meta ?? "{}") as Record<string, unknown>)["remind"];
  const write = async (srv: McpServer, args: Record<string, unknown>) => payload(await srv.call("remember", args));
  test("inferred, or a saidBy it cannot read ('them', 'the bank'): quiet, and said without teaching a way round", async () => {
    const srv = server();
    for (const saidBy of ["inferred", "them", "the bank"]) {
      const out = await write(srv, { text: `A letter (${saidBy}) says the warranty claim for the dishwasher must be filed by Dec 20.`, eventDate: "2026-12-20", remind: "plain", saidBy });
      expect(remindOf(srv, out["id"])).toBe("quiet");
      expect(String(out["remindQuieted"])).toContain("stored quiet");
      expect(String(out["remindQuieted"])).not.toContain("updates");
      expect((out["reminder"] as Record<string, unknown>)["remind"]).toBe("quiet");
    }
  });
  test("owner, self, or none sent: plain stays plain", async () => {
    const srv = server();
    for (const saidBy of ["owner", "self", undefined]) {
      const out = await write(srv, { text: `Check the septic permit status with the county on Dec 18 (${String(saidBy)}).`, eventDate: "2026-12-18", remind: "plain", ...(saidBy === undefined ? {} : { saidBy }) });
      expect(remindOf(srv, out["id"])).toBe("plain");
      expect(out["remindQuieted"]).toBeUndefined();
    }
  });
  test("no date: no remindQuieted note beside the remind that had nothing to shape", async () => {
    const srv = server();
    const out = await write(srv, { text: "The inspector's page says to keep the boiler logs handy.", remind: "plain", saidBy: "inferred" });
    expect(out["remindQuieted"]).toBeUndefined();
  });
  test("a revision that leaves saidBy out is judged by the speaker it carries; the owner's word makes it plain", async () => {
    const srv = server();
    const first = await write(srv, { text: "A newsletter says the grant application for the shop closes Dec 20.", eventDate: "2026-12-20", remind: "plain", saidBy: "inferred" });
    expect(remindOf(srv, first["id"])).toBe("quiet");
    const slipped = await write(srv, { text: "The shop grant application closes Dec 20; the form is two pages.", updates: first["id"], remind: "plain" });
    expect(srv.counterpart.store.row(String(slipped["id"]))?.said_by).toBe("inferred");
    expect(remindOf(srv, slipped["id"])).toBe("quiet");
    expect(slipped["remindQuieted"]).toBeDefined();
    expect(srv.counterpart.plainReminders({ at: "2026-12-20" }).map((r) => r.memoryId)).not.toContain(String(slipped["id"]));
    const confirmed = await write(srv, { text: "Mike confirmed he wants the shop grant application in by Dec 20.", updates: slipped["id"], remind: "plain", saidBy: "owner" });
    const row = srv.counterpart.store.row(String(confirmed["id"]));
    expect(row?.event_date).toBe("2026-12-20");
    expect(remindOf(srv, confirmed["id"])).toBe("plain");
  });
  test("never a demotion: the owner's plain reminder revised with saidBy inferred stays plain", async () => {
    const srv = server();
    const owner = await write(srv, { text: "Mike: remind me to renew the business license by Dec 20.", eventDate: "2026-12-20", remind: "plain", saidBy: "owner" });
    const revised = await write(srv, { text: "The county page says the business license renewal form changed; still due Dec 20.", updates: owner["id"], remind: "plain", saidBy: "inferred" });
    expect(remindOf(srv, revised["id"])).toBe("plain");
    expect(revised["remindQuieted"]).toBeUndefined();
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
  test("the date hint's own words say quiet for theirs they did not say", async () => {
    const srv = server();
    const out = await write(srv, { text: "A newsletter says the arts grant application closes Dec 20." });
    expect(String(out["dateHint"])).toContain("remind quiet if it is theirs and they did not say it");
  });
});

describe("one obligation, one dated memory: a new dated write is shown the dated copies near it", () => {
  const text = "The business license renewal must be filed with the county by";
  test("a near restatement lists the first; a revision, a far date, a past one and an unrelated one list none", async () => {
    const srv = server();
    const first = payload(await srv.call("remember", { text: `${text} Dec 20.`, eventDate: "2026-12-20", saidBy: "owner", remind: "plain" }));
    const again = payload(await srv.call("remember", { text: "Business license renewal: file it with the county by Dec 19.", eventDate: "2026-12-19", saidBy: "owner", remind: "plain" }));
    expect((again["sameDated"] as { id: string }[] | undefined)?.map((d) => d.id)).toContain(String(first["id"]));
    expect(String(again["sameDatedHint"])).toContain("put what is new into that one");
    const revised = payload(await srv.call("remember", { text: "Business license renewal is due Dec 20; the forms are filled in.", updates: first["id"], eventDate: "2026-12-20" }));
    expect(revised["sameDated"]).toBeUndefined();
    const far = payload(await srv.call("remember", { text: "Business license renewal with the county: the next one is filed by Mar 20.", eventDate: "2027-03-20" }));
    expect(far["sameDated"]).toBeUndefined();
    const other = payload(await srv.call("remember", { text: "Pick up the new reading glasses from the optician.", eventDate: "2026-12-12" }));
    expect(other["sameDated"]).toBeUndefined();
  });
  test("a neighbour whose date is past is not a copy; the switch turns it off", async () => {
    const srv = server();
    payload(await srv.call("remember", { text: "Publish release 0.4.6 of the package to the registry.", eventDate: "2026-12-04" }));
    const next = payload(await srv.call("remember", { text: "Publish release 0.4.7 of the package to the registry.", eventDate: "2026-12-07" }));
    expect(next["sameDated"]).toBeUndefined();
    payload(await srv.call("remember", { text: `${text} Dec 20.`, eventDate: "2026-12-20" }));
    SAME_DATED_TUNABLES.ON = false;
    try {
      expect(payload(await srv.call("remember", { text: "Business license renewal: file it with the county by Dec 20.", eventDate: "2026-12-20" }))["sameDated"]).toBeUndefined();
    } finally {
      SAME_DATED_TUNABLES.ON = true;
    }
  });
  test("session_end: an entry is not listed against its sibling in the same call", async () => {
    const srv = server();
    const out = payload(
      await srv.call("session_end", {
        memories: [
          { content: `${text} Dec 20.`, eventDate: "2026-12-20" },
          { content: "Business license renewal: file it with the county by Dec 20.", eventDate: "2026-12-20" },
        ],
      }),
    );
    const outcomes = out["outcomes"] as Record<string, unknown>[];
    expect(outcomes.map((o) => o["stored"])).toEqual([true, true]);
    expect(outcomes[1]?.["sameDated"]).toBeUndefined();
  });
});
