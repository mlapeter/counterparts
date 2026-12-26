/**
 * PF2 (2026-12-14): EARLIER LINES KEEP WHAT THEY WERE — through the MCP
 * `recall` door (facts), on temp stores.
 *
 *   1. A matched memory folded more than one hop (A→B→C, A matched) shows in
 *      its head's earlier list; it used to vanish (`foldEarlier` deleted it
 *      and the head listed only its direct predecessors).
 *   2. An earlier line carries the older memory's status and its own date —
 *      happened, or due, including a due date a settle spent or a `done`
 *      revision moved off — cut at 100 characters, not 60.
 *   3. A status-differing pair reads for what it is: `plan: …, done <date>`,
 *      `asked: …, answered <date>`; never `earlier … changed`.
 *
 * Hermetic: every test makes its own temp store and removes it.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { McpServer } from "../src/adapters/mcp/index.js";
import { settle } from "../src/core/reconsolidation.js";
import { Counterpart } from "../src/core/counterpart.js";
import { findable } from "./store-fixture.js";

const ZONE = "America/Los_Angeles";
/** 2026-10-03, 15:00 local. */
const NOW = Date.parse("2026-10-03T22:00:00Z");
const SESSION = "aaaaaaaa-1111-2222-3333-444444444444";

let dir: string;
const open: Counterpart[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-pf2-"));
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

function brain(): Counterpart {
  const c = Counterpart.open({ dir: join(dir, "store"), now: () => NOW, timeZone: ZONE });
  findable(c.store);
  // The calendar today a session boundary keeps: a dated plan's hold is read against it.
  c.store.setMeta("lastActiveDate", "2026-10-03");
  open.push(c);
  for (const body of [
    "Ran the morning loop around the reservoir before breakfast.",
    "Prefers dense espresso over filter coffee at home.",
    "The garage door opener needs a new battery soon.",
    "The neighbour's cat sits on the fence every evening.",
  ])
    c.store.put({ type: "memory", kind: "fact", body });
  return c;
}

function server(c: Counterpart): McpServer {
  return new McpServer({ counterpart: c, session: SESSION, scope: "/scope/one", registryDir: join(dir, "store"), now: () => NOW });
}

async function recall(c: Counterpart, question: string): Promise<string> {
  const r = await server(c).call("recall", { question, mode: "facts" });
  return String(r.structuredContent["answer"]);
}

async function remember(c: Counterpart, args: Record<string, unknown>): Promise<string> {
  const r = await server(c).call("remember", args);
  const id = r.structuredContent["id"];
  expect(typeof id).toBe("string");
  return String(id);
}

/** The lines under a numbered result, up to the next result or a blank line. */
function block(answer: string, id: string): string[] {
  const lines = answer.split("\n");
  const at = lines.findIndex((l) => /^\d+\. /.test(l) && l.includes(id));
  expect(at).toBeGreaterThanOrEqual(0);
  const end = lines.findIndex((l, i) => i > at && (l === "" || /^\d+\. /.test(l)));
  return lines.slice(at, end === -1 ? undefined : end);
}

describe("part 1: a memory folded more than one hop still shows", () => {
  test("A→B→C→D (three hops), A and B matched: both on D's earlier list, best match first; neither a row", async () => {
    const c = brain();
    const a = c.store.put({ type: "memory", kind: "fact", title: "Deposit zqvendor zqinvoice 1200 by June 5", body: "The zqvendor deposit is $1,200 on the zqinvoice, due by June 5." });
    const b = c.store.put({ type: "memory", kind: "fact", title: "zqvendor deposit moved", body: "The deposit moved to the following week." });
    const mid = c.store.put({ type: "memory", kind: "fact", title: "Deposit split", body: "The deposit was split into two payments." });
    const head = c.store.put({ type: "memory", kind: "fact", title: "Deposit settled", body: "The deposit was folded into the final bill." });
    expect(settle(c.store, { holds: b, over: a, how: "changed", why: "moved", actor: "session" }).ok).toBe(true);
    expect(settle(c.store, { holds: mid, over: b, how: "changed", why: "split", actor: "session" }).ok).toBe(true);
    expect(settle(c.store, { holds: head, over: mid, how: "changed", why: "folded", actor: "session" }).ok).toBe(true);
    const answer = await recall(c, "zqvendor zqinvoice");
    const lines = block(answer, head);
    expect(lines[0]).toContain(head);
    const earlier = lines.filter((l) => / · mem_/.test(l) && !/^\d+\. /.test(l));
    // A matched best (both words), then B (one word): both deep, both shown, in that order.
    expect(earlier[0]).toContain(a);
    expect(earlier[0]).toContain("Deposit zqvendor zqinvoice 1200 by June 5");
    expect(earlier[1]).toContain(b);
    expect(answer).toContain("+1 more earlier");
    for (const id of [a, b, mid]) expect(answer).not.toMatch(new RegExp(`^\\d+\\. .*${id}`, "m"));
  });
});

describe("part 2: an earlier line keeps its own status and date, cut at 100", () => {
  test("a same-status pair: earlier, with its status, its happened date, and words past 60", async () => {
    const c = brain();
    const longTitle = "The zqboiler service visit with the technician from the gas company, booked for the old flat";
    const old = c.store.put({ type: "memory", kind: "fact", title: longTitle, body: "zqboiler serviced.", status: "done", occurredOn: "2026-08-14" });
    const now = c.store.put({ type: "memory", kind: "fact", title: "Boiler serviced again", body: "The boiler was serviced again, new valve.", status: "done", occurredOn: "2026-09-20" });
    expect(settle(c.store, { holds: now, over: old, how: "changed", why: "newer visit", actor: "session" }).ok).toBe(true);
    const answer = await recall(c, "zqboiler");
    const line = block(answer, now).find((l) => l.includes(old)) ?? "";
    expect(line.trimStart().startsWith("earlier: ")).toBe(true);
    expect(line).toContain(longTitle.slice(0, 85));
    expect(line).toContain("done");
    expect(line).toContain("happened 08-14");
    expect(line).toContain("changed 10-03");
    // Cut at 100, not 60: the title is 91 characters, so it is whole.
    expect(line).toContain(`"${longTitle}"`);
  });

  test("a plan's due date, spent by a settle, is on the plan's line", async () => {
    const c = brain();
    const plan = await remember(c, { title: "Goal: zqdraft by 10-15", text: "Finish the zqdraft of the grant by October 15.", status: "planned", eventDate: "2026-10-15" });
    const done = c.store.put({ type: "memory", kind: "fact", title: "Draft finished", body: "The grant draft is finished, two weeks early.", status: "done", occurredOn: "2026-10-01" });
    const out = settle(c.store, { holds: done, over: plan, how: "changed", why: "done early", actor: "session" });
    expect(out.ok).toBe(true);
    // The settle spent the date: it is off the plan now, kept in its version.
    expect(c.store.row(plan)?.event_date ?? null).toBeNull();
    expect(typeof c.store.readProse(plan).meta["reminderSpentBy"]).toBe("string");
    const answer = await recall(c, "zqdraft");
    const line = block(answer, done).find((l) => l.includes(plan)) ?? "";
    expect(line).toContain("due 10-15");
    expect(line.trimStart().startsWith("plan: ")).toBe(true);
    expect(line).toContain("closed 10-01");
    expect(line).not.toContain("changed");
  });

  test("a plan's due date, moved off by a `done` revision, is on the plan's line", async () => {
    const c = brain();
    const plan = await remember(c, { title: "Goal: zqessay by 10-20", text: "Send the zqessay to the editor by October 20.", status: "planned", eventDate: "2026-10-20" });
    const done = await remember(c, { title: "Essay sent", text: "Sent the essay to the editor today.", status: "done", occurredOn: "2026-10-02", updates: plan });
    expect(c.store.row(plan)?.event_date ?? null).toBeNull();
    // The other path: the revision moved the date off (`moveReminder`), not a settle's spend.
    expect(c.store.readProse(plan).meta["reminderMovedTo"]).toBe(done);
    expect(c.store.readProse(plan).meta["reminderSpentBy"]).toBeUndefined();
    const answer = await recall(c, "zqessay");
    const line = block(answer, done).find((l) => l.includes(plan)) ?? "";
    expect(line).toContain("due 10-20");
    expect(line.trimStart().startsWith("plan: ")).toBe(true);
    expect(line).toContain("closed 10-02");
  });
});

describe("part 3: a status-differing pair reads for what it is", () => {
  test("asked → done: `asked: …, closed <date>`", async () => {
    const c = brain();
    const asked = await remember(c, { title: "Craig asked about the zqlease renewal terms", text: "Craig asked whether the zqlease renews at the same rent.", status: "asked" });
    const answered = await remember(c, { title: "Lease renews at same rent", text: "Told Craig the lease renews at the same rent.", status: "done", updates: asked });
    const answer = await recall(c, "zqlease");
    const line = block(answer, answered).find((l) => l.includes(asked)) ?? "";
    expect(line.trimStart().startsWith("asked: ")).toBe(true);
    expect(line).toContain("closed 10-03");
    expect(line).not.toContain("earlier");
    expect(line).not.toContain("changed");
  });

  test("planned → planned (a reschedule) stays `earlier … changed`, with its status and due date", async () => {
    const c = brain();
    const old = c.store.put({ type: "memory", kind: "fact", title: "zqdentist on 10-20", body: "The zqdentist appointment is on October 20.", status: "planned", eventDate: "2026-10-20" });
    const now = c.store.put({ type: "memory", kind: "fact", title: "Dentist moved", body: "The dentist appointment moved to the end of the month.", status: "planned" });
    expect(settle(c.store, { holds: now, over: old, how: "changed", why: "rescheduled", actor: "owner" }).ok).toBe(true);
    const answer = await recall(c, "zqdentist");
    const line = block(answer, now).find((l) => l.includes(old)) ?? "";
    expect(line.trimStart().startsWith("earlier: ")).toBe(true);
    expect(line).toContain("planned");
    expect(line).toContain("due 10-20");
    expect(line).toContain("changed 10-03");
  });

  test("a done revision sent without occurredOn inherits the plan's date: closed reads the day it was learned, not the plan's", async () => {
    const c = brain();
    // A day already past and before the revision: only "not the plan's own day" tells it apart.
    const plan = await remember(c, { title: "Goal: zqrecital on 10-01", text: "The zqrecital rehearsal schedule ended with the show on October 1.", status: "planned", occurredOn: "2026-10-01" });
    const done = await remember(c, { title: "Recital called off", text: "The recital was called off; the hall flooded and nothing is rescheduled.", status: "done", updates: plan });
    // The probe's shape: the revision carried the plan's day over.
    expect(c.store.row(done)?.occurred_on).toBe("2026-10-01");
    const answer = await recall(c, "zqrecital");
    const line = block(answer, done).find((l) => l.includes(plan)) ?? "";
    expect(line.trimStart().startsWith("plan: ")).toBe(true);
    expect(line).toContain("for 10-01");
    expect(line).toContain("closed 10-03");
    expect(line).not.toContain("closed 10-01");
  });

  test("a deep label is read against its direct holder: A planned → B done → head planned reads `plan: …, closed <B's day>`", async () => {
    const c = brain();
    const a = c.store.put({ type: "memory", kind: "fact", title: "Plan to zqrepaint the porch", body: "Plan to zqrepaint the porch before the rains.", status: "planned" });
    const b = c.store.put({ type: "memory", kind: "fact", title: "Porch repainted", body: "The porch was repainted, two coats.", status: "done", occurredOn: "2026-09-25" });
    const head = c.store.put({ type: "memory", kind: "fact", title: "Next: stain the deck", body: "Next up is staining the deck in spring.", status: "planned" });
    expect(settle(c.store, { holds: b, over: a, how: "changed", why: "done", actor: "session" }).ok).toBe(true);
    expect(settle(c.store, { holds: head, over: b, how: "changed", why: "next step", actor: "session" }).ok).toBe(true);
    const answer = await recall(c, "zqrepaint");
    const line = block(answer, head).find((l) => l.includes(a)) ?? "";
    expect(line.trimStart().startsWith("plan: ")).toBe(true);
    expect(line).toContain("closed 09-25");
  });

  test("proposed → planned: `proposed: …, became a plan <date>`", async () => {
    const c = brain();
    const prop = c.store.put({ type: "memory", kind: "fact", title: "Maybe a zqcabin weekend in November", body: "Proposed a zqcabin weekend sometime in November.", status: "proposed" });
    const plan = c.store.put({ type: "memory", kind: "fact", title: "Cabin weekend booked", body: "The cabin weekend is booked for the second weekend.", status: "planned" });
    expect(settle(c.store, { holds: plan, over: prop, how: "changed", why: "booked", actor: "session" }).ok).toBe(true);
    const answer = await recall(c, "zqcabin");
    const line = block(answer, plan).find((l) => l.includes(prop)) ?? "";
    expect(line.trimStart().startsWith("proposed: ")).toBe(true);
    expect(line).toContain("became a plan 10-03");
  });

  test("a repeat's anchor is never shown as due", async () => {
    const c = brain();
    const old = await remember(c, { title: "zqyoga every Tuesday", text: "The zqyoga class is every Tuesday evening at the community hall.", eventDate: "2026-09-01", recurring: "weekly" });
    const now = c.store.put({ type: "memory", kind: "fact", title: "Yoga moved", body: "Yoga moved to Thursdays at the gym, same time." });
    expect(settle(c.store, { holds: now, over: old, how: "changed", why: "moved", actor: "owner" }).ok).toBe(true);
    const answer = await recall(c, "zqyoga");
    const line = block(answer, now).find((l) => l.includes(old)) ?? "";
    expect(line.length).toBeGreaterThan(0);
    expect(line).not.toContain("due");
    expect(line).not.toContain("09-01");
  });
});
