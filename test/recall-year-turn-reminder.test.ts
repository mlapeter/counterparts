/**
 * A REPEATING REMINDER JUST PAST ITS DAY: RECALL AND THE WAKE SAY THE SAME
 * THING (2026-12-31). A yearly reminder for December 31, read in the first
 * week of January: the wake's "Coming up" said "1 day overdue" while recall's
 * facts line said "due Fri 12-31, every December 31", the occurrence a year
 * on, with no year. Recall now reads the occurrence still open by the wake's
 * own rule (`prospective/windows.ts#recurringWindowAt`, and whether it was
 * closed as done), says how many days late it is and when it next comes, and
 * writes a due date half a year off or more with its year.
 *
 * Through the doors: MCP `remember` and `recall`, and the SessionStart hook
 * after the turn-end worker has lived the day. Hermetic: a fresh temp dir per
 * test, removed after; the clock is bun's, frozen; invented text.
 */
import { afterEach, beforeEach, describe, expect, setSystemTime, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openAdapter } from "../src/adapters/claude-code/index.js";
import { toHookInput } from "../src/adapters/claude-code/bin/hook.js";
import { runOnce } from "../src/adapters/claude-code/bin/runner.js";
import { dueDateWords } from "../src/adapters/mcp/facts.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { WAKE_SHAPE_KEY } from "../src/core/counterpart-wake-shape.js";
import { startOfLocalDay } from "../src/core/time.js";

const SCOPE = "/work/orchard";

let dir: string;
let zone = "UTC";
let sessions = 0;
const closers: { close(): void }[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-year-turn-"));
  zone = "UTC";
  sessions = 0;
});

afterEach(() => {
  setSystemTime();
  for (const c of closers.splice(0)) {
    try {
      c.close();
    } catch {
      /* already closed */
    }
  }
  rmSync(dir, { recursive: true, force: true });
});

type Adapter = ReturnType<typeof openAdapter>;

function adapter(): Adapter {
  const a = openAdapter({ dataDir: dir, injectionBudgetBytes: 9_000, timeZone: zone }, { command: "/bin/true", args: ["runner"], spawner: () => ({ pid: 1 }), embedder: null });
  closers.push(a.counterpart);
  // The shaped wake, whose "Coming up" counts the days ("1 day overdue"); the other road is read once below.
  a.counterpart.store.setMeta(WAKE_SHAPE_KEY, "on");
  return a;
}

/** Move the frozen clock and the store's lived day to `ymd`, 09:00 in the zone. */
function dayOf(a: Adapter, ymd: string, hour = 9): void {
  setSystemTime(new Date(startOfLocalDay(ymd, zone) + hour * 3_600_000));
  a.counterpart.store.advanceClock(ymd);
}

async function remember(s: McpServer, args: Record<string, unknown>): Promise<string> {
  const body = (await s.call("remember", args)).structuredContent;
  expect([args["text"], body["stored"]]).toEqual([args["text"], true]);
  return String(body["id"]);
}

/** The "Coming up" lines of the wake a new session here gets from the SessionStart hook, after the worker has lived the day. */
async function comingUp(a: Adapter): Promise<string> {
  expect((await runOnce({ config: { dataDir: dir, injectionBudgetBytes: 9_000, timeZone: zone }, embedder: null })).ran).toBe(true);
  sessions += 1;
  const input = toHookInput({ session_id: `sess_wake_${String(sessions)}`, hook_event_name: "SessionStart", cwd: SCOPE }, { scope: SCOPE, timeZone: zone, env: {} });
  const lines = (a.sessionStart(input).injection ?? "").split("\n");
  const at = lines.indexOf("Coming up:");
  if (at < 0) return "";
  const out: string[] = [];
  for (let i = at + 1; i < lines.length && lines[i] !== ""; i++) out.push(lines[i] ?? "");
  return out.join("\n");
}

/** The facts line of one memory, as `recall` answers over the tool door: the line that says when it is due. */
async function dueSaid(s: McpServer, question: string, id: string): Promise<string> {
  const answer = String((await s.call("recall", { question, mode: "facts" })).structuredContent["answer"]);
  const lines = answer.split("\n");
  const at = lines.findIndex((l) => l.includes(id));
  expect([question, at >= 0]).toEqual([question, true]);
  return (lines[at + 1] ?? "").trim();
}

const FILLER = ["The greenhouse door sticks in wet weather.", "Pruned the pear trees along the east wall.", "The cider press needs a new cloth.", "Ordered straw for the strawberry beds."];

async function seed(a: Adapter, s: McpServer): Promise<void> {
  dayOf(a, "2026-12-10");
  for (const text of FILLER) await remember(s, { text });
}

describe("a yearly reminder for December 31, read after the year turned", () => {
  for (const z of ["UTC", "America/Denver", "Pacific/Kiritimati"]) {
    test(`${z}: the wake and recall both say it is overdue on Jan 1 and Jan 4; after its week of grace both name the next one, with its year`, async () => {
      zone = z;
      const a = adapter();
      const s = new McpServer({ counterpart: a.counterpart, session: "sess_year_turn", scope: SCOPE });
      await seed(a, s);
      dayOf(a, "2026-12-12");
      const id = await remember(s, { title: "Orchard ledger", text: "Close the orchard ledger for the year and file the zqledger receipts.", eventDate: "2026-12-31", recurring: "yearly", remind: "quiet", status: "planned" });

      // Before its day: due, still this year's, no year needed.
      dayOf(a, "2026-12-28");
      expect(await dueSaid(s, "zqledger receipts", id)).toContain("due Thu 12-31, every December 31");

      // Jan 1: one day late, in both.
      dayOf(a, "2027-01-01");
      const wake1 = await comingUp(a);
      expect(wake1).toContain("1 day overdue");
      expect(wake1).toContain(id);
      const said1 = await dueSaid(s, "zqledger receipts", id);
      expect(said1).toContain("due Thu 2026-12-31, every December 31, 1 day overdue, next Fri 2027-12-31");
      // The wake's other road says the same day in its own words.
      a.counterpart.store.setMeta(WAKE_SHAPE_KEY, "off");
      expect(await comingUp(a)).toContain("was due yesterday, 2026-12-31, every December 31");
      a.counterpart.store.setMeta(WAKE_SHAPE_KEY, "on");

      // Jan 4: four days late, in both.
      dayOf(a, "2027-01-04");
      const wake4 = await comingUp(a);
      expect(wake4).toContain("4 days overdue");
      expect(wake4).toContain(id);
      expect(await dueSaid(s, "zqledger receipts", id)).toContain("due Thu 2026-12-31, every December 31, 4 days overdue, next Fri 2027-12-31");

      // Jan 7 is the last day of its grace; on Jan 8 neither calls it overdue, and recall names the next one whole.
      dayOf(a, "2027-01-07");
      expect(await comingUp(a)).toContain("7 days overdue");
      expect(await dueSaid(s, "zqledger receipts", id)).toContain("7 days overdue, next Fri 2027-12-31");
      dayOf(a, "2027-01-08");
      expect(await comingUp(a)).not.toContain("overdue");
      const after = await dueSaid(s, "zqledger receipts", id);
      expect(after).toContain("due Fri 2027-12-31, every December 31");
      expect(after).not.toContain("overdue");
    });
  }

  test("marked done on Jan 4: neither says overdue again, and recall names next year's with its year", async () => {
    const a = adapter();
    const s = new McpServer({ counterpart: a.counterpart, session: "sess_year_turn", scope: SCOPE });
    await seed(a, s);
    dayOf(a, "2026-12-12");
    const id = await remember(s, { title: "Orchard ledger", text: "Close the orchard ledger for the year and file the zqledger receipts.", eventDate: "2026-12-31", recurring: "yearly", remind: "quiet", status: "planned" });
    dayOf(a, "2027-01-04");
    expect(await dueSaid(s, "zqledger receipts", id)).toContain("4 days overdue");
    const done = (await s.call("remember", { title: "Ledger closed", text: "Closed the orchard ledger and filed the receipts.", updates: id, status: "done" })).structuredContent;
    expect(done["stored"]).toBe(true);
    expect(done["reminder"]).toMatchObject({ occurrenceClosed: true, occurrence: "2026-12-31", next: "2027-12-31" });
    expect(await comingUp(a)).not.toContain("overdue");
    const said = await dueSaid(s, "zqledger receipts", id);
    expect(said).toContain("due Fri 2027-12-31, every December 31");
    expect(said).not.toContain("overdue");
  });
});

describe("however it was saved, the two agree", () => {
  const LEDGER = { title: "Orchard ledger", text: "Close the orchard ledger for the year and file the zqledger receipts.", eventDate: "2026-12-31", recurring: "yearly" };

  for (const [name, more] of [["the tool's defaults (no remind, no status)", {}], ["a plain reminder", { remind: "plain" }]] as const) {
    test(`${name}: overdue in both on Jan 1 and Jan 4, in neither on Jan 8`, async () => {
      const a = adapter();
      const s = new McpServer({ counterpart: a.counterpart, session: "sess_year_turn", scope: SCOPE });
      await seed(a, s);
      dayOf(a, "2026-12-12");
      const id = await remember(s, { ...LEDGER, ...more });
      dayOf(a, "2027-01-01");
      expect(await comingUp(a)).toContain("1 day overdue");
      expect(await dueSaid(s, "zqledger receipts", id)).toContain("due Thu 2026-12-31, every December 31, 1 day overdue, next Fri 2027-12-31");
      dayOf(a, "2027-01-04");
      expect(await comingUp(a)).toContain("4 days overdue");
      expect(await dueSaid(s, "zqledger receipts", id)).toContain("4 days overdue, next Fri 2027-12-31");
      dayOf(a, "2027-01-08");
      expect(await comingUp(a)).not.toContain("overdue");
      expect(await dueSaid(s, "zqledger receipts", id)).toContain("due Fri 2027-12-31, every December 31");
    });
  }

  test("a yearly date saved a few days after it went by: the wake counts it overdue, and so does recall, to the same day", async () => {
    const a = adapter();
    const s = new McpServer({ counterpart: a.counterpart, session: "sess_year_turn", scope: SCOPE });
    await seed(a, s);
    dayOf(a, "2027-01-02");
    const id = await remember(s, { title: "Press serviced", text: "The zqpress is serviced every year on December 29.", eventDate: "2026-12-29", recurring: "yearly" });
    expect(await comingUp(a)).toContain("4 days overdue");
    expect(await dueSaid(s, "zqpress serviced", id)).toContain("due Tue 2026-12-29, every December 29, 4 days overdue, next Wed 2027-12-29");
    dayOf(a, "2027-01-05");
    expect(await comingUp(a)).toContain("7 days overdue");
    expect(await dueSaid(s, "zqpress serviced", id)).toContain("7 days overdue");
    dayOf(a, "2027-01-06");
    expect(await comingUp(a)).not.toContain("overdue");
    expect(await dueSaid(s, "zqpress serviced", id)).toContain("due Wed 2027-12-29, every December 29");
  });
});

describe("monthly and weekly repeats, across the year turn and at ordinary times", () => {
  test("a monthly reminder for the 28th: overdue in both for its week, then next month's; the same in June", async () => {
    const a = adapter();
    const s = new McpServer({ counterpart: a.counterpart, session: "sess_year_turn", scope: SCOPE });
    await seed(a, s);
    dayOf(a, "2026-12-12");
    const id = await remember(s, { title: "Water meter", text: "Read the zqmeter by the pump house and write the number down.", eventDate: "2026-11-28", recurring: "monthly", remind: "quiet", status: "planned" });
    dayOf(a, "2026-12-27");
    expect(await dueSaid(s, "zqmeter pump house", id)).toContain("due Mon 12-28, every month on the 28th");
    dayOf(a, "2027-01-02");
    expect(await comingUp(a)).toContain("5 days overdue");
    expect(await dueSaid(s, "zqmeter pump house", id)).toContain("due Mon 2026-12-28, every month on the 28th, 5 days overdue, next Thu 01-28");
    dayOf(a, "2027-01-05");
    expect(await comingUp(a)).not.toContain("overdue");
    const next = await dueSaid(s, "zqmeter pump house", id);
    expect(next).toContain("due Thu 01-28, every month on the 28th");
    expect(next).not.toContain("overdue");
    // An ordinary month: the same two readings.
    dayOf(a, "2027-06-30");
    expect(await comingUp(a)).toContain("2 days overdue");
    expect(await dueSaid(s, "zqmeter pump house", id)).toContain("due Mon 06-28, every month on the 28th, 2 days overdue, next Wed 07-28");
    dayOf(a, "2027-07-10");
    expect(await dueSaid(s, "zqmeter pump house", id)).toContain("due Wed 07-28, every month on the 28th");
  });

  test("a weekly reminder for Thursdays: overdue in both until the next one's lead begins, across the year turn", async () => {
    const a = adapter();
    const s = new McpServer({ counterpart: a.counterpart, session: "sess_year_turn", scope: SCOPE });
    await seed(a, s);
    dayOf(a, "2026-12-12");
    const id = await remember(s, { title: "Bins", text: "Put the zqbins out by the orchard gate.", eventDate: "2026-12-10", recurring: "weekly", remind: "quiet", status: "planned" });
    // Thursday 12-31 went by; Friday and Saturday are its grace, cut where next Thursday's lead begins.
    dayOf(a, "2027-01-01");
    expect(await comingUp(a)).toContain("1 day overdue");
    expect(await dueSaid(s, "zqbins orchard gate", id)).toContain("due Thu 2026-12-31, every Thursday, 1 day overdue, next Thu 01-07");
    dayOf(a, "2027-01-05");
    expect(await comingUp(a)).not.toContain("overdue");
    const next = await dueSaid(s, "zqbins orchard gate", id);
    expect(next).toContain("due Thu 01-07, every Thursday");
    expect(next).not.toContain("overdue");
    // On its day: due today, not overdue.
    dayOf(a, "2027-01-07");
    const today = await dueSaid(s, "zqbins orchard gate", id);
    expect(today).toContain("due Thu 01-07, every Thursday");
    expect(today).not.toContain("overdue");
  });
});

describe("a due date far off is written with its year", () => {
  test("half a year or more from today, either way, is whole; nearer keeps month and day", () => {
    expect(dueDateWords("2027-12-31", "2027-01-02")).toBe("Fri 2027-12-31");
    expect(dueDateWords("2027-12-31", "2027-07-15")).toBe("Fri 12-31");
    expect(dueDateWords("2027-03-01", "2027-01-02")).toBe("Mon 03-01");
    expect(dueDateWords("2026-12-31", "2027-01-02")).toBe("Thu 2026-12-31");
    expect(dueDateWords("2027-12-31", "2027-01-02", false)).toBe("2027-12-31");
    // A month or a range is said as before.
    expect(dueDateWords("2027-11", "2027-01-02")).toBe("2027-11");
  });
});
