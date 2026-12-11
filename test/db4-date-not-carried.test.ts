/**
 * DB4 (2026-12-11, from the OM22 review §4b): a date is not carried where it
 * does not belong.
 *
 *   1. A `how: open` write (a disagreement, both kept) carries and moves no
 *      date: the memory it disputes keeps its own, and Coming up still lists it.
 *      An open write sent `status: done` does not spend it either.
 *   2. A revision that sends no `eventDate` but whose words name another day
 *      ahead ("moved to Nov 3") does not inherit the old day: it is left
 *      undated, the old date goes to its version, and the reply's `dateHint`
 *      names the day. The title and the open thread carry as before.
 *   3. A revision naming no other day still carries (N7), and a prep-day
 *      memory restated ("due …; prep from …") keeps its date.
 *   4. A plain `done` still closes, and Coming up keeps the other item.
 *
 * Through the doors: MCP `remember` and `session_end`, recall's `coming up`
 * and `still open` handles. Hermetic: a fresh temp dir per test, removed in
 * `afterEach`; every word is invented placeholder prose.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { McpServer } from "../src/adapters/mcp/index.js";
import { Counterpart } from "../src/core/counterpart.js";
import { namedOtherDays } from "../src/core/date-hint.js";
import { Prospective } from "../src/core/prospective/index.js";
import { addDays } from "../src/core/time.js";

const ZONE = "UTC";
const BUDGET = 9_000;
const S = "db400000-0000-4000-8000-0000000000a1";
/** 2026-11-01. */
const NOW = Date.parse("2026-11-01T09:00:00Z");

let root: string;
let HERE: string;
const open: { close(): void }[] = [];

beforeEach(() => {
  process.env["COUNTERPARTS_REQUIRE_EXPLICIT_DIR"] = "1";
  root = realpathSync(mkdtempSync(join(existsSync("/tmp") ? "/tmp" : tmpdir(), "cp-db4-")));
  HERE = join(root, "shop");
  mkdirSync(HERE, { recursive: true });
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

function world() {
  const c = Counterpart.open({ dir: join(root, "store"), budgetBytes: BUDGET, now: () => NOW, timeZone: ZONE });
  open.push(c);
  const today = new Date(NOW).toISOString().slice(0, 10);
  c.store.advanceClock(today);
  const s = new McpServer({ counterpart: c, session: S, scope: HERE, now: () => NOW });
  return {
    c,
    today,
    s,
    /** The ids of `ids` the `coming up` door lists, in any of its groups. */
    async comingUp(ids: readonly string[]): Promise<string[]> {
      const r = await s.call("recall", { handle: "coming up" });
      expect(r.isError ?? false).toBe(false);
      const listed = Object.values(r.structuredContent)
        .filter((v): v is { id?: unknown }[] => Array.isArray(v))
        .flat()
        .map((x) => x?.id);
      return ids.filter((id) => listed.includes(id));
    },
  };
}

type Door = "remember" | "session_end";
const DOORS: readonly Door[] = ["remember", "session_end"];

/** One write through a door: its id and the whole reply (for `session_end`, the entry's outcome). */
async function write(s: McpServer, door: Door, args: Record<string, unknown>): Promise<{ id: string; out: Record<string, unknown> }> {
  if (door === "remember") {
    const r = await s.call("remember", { about: "work", ...args });
    expect(r.isError ?? false).toBe(false);
    return { id: r.structuredContent["id"] as string, out: r.structuredContent };
  }
  const entry = { about: "work", content: args["text"], ...Object.fromEntries(Object.entries(args).filter(([k]) => k !== "text")) };
  const r = await s.call("session_end", { session: S, memories: [entry] });
  expect(r.isError ?? false).toBe(false);
  expect(r.structuredContent["deposited"]).toBe(1);
  const first = ((r.structuredContent["outcomes"] ?? []) as Record<string, unknown>[])[0] ?? {};
  if (typeof first["id"] !== "string") throw new Error(`no id in session_end result: ${JSON.stringify(r.structuredContent).slice(0, 400)}`);
  return { id: first["id"], out: first };
}

const dateOf = (c: Counterpart, id: string): string | null => c.store.row(id)?.event_date ?? null;
const meta = (c: Counterpart, id: string): Record<string, unknown> => JSON.parse(c.store.row(id)?.meta ?? "{}") as Record<string, unknown>;

async function stillOpen(s: McpServer): Promise<string[]> {
  const r = await s.call("recall", { handle: "still open" });
  expect(r.isError ?? false).toBe(false);
  return ((r.structuredContent["items"] ?? []) as { id: string }[]).map((x) => x.id);
}

describe("1. an open write carries and moves no date", () => {
  for (const door of DOORS) {
    test(`${door}: an open denial leaves the date on the memory it disputes, and Coming up still lists that one`, async () => {
      const w = world();
      const soon = addDays(w.today, 3);
      const course = await write(w.s, "remember", { title: "Zqpottery course starts", text: "The zqpottery course at the community studio starts then.", eventDate: soon, remind: "plain", saidBy: "owner" });
      const denial = await write(w.s, door, { title: "Never took the zqpottery course", text: "I never took the zqpottery course; I only looked at the listing.", updates: course.id, how: "open", saidBy: "owner" });
      expect(dateOf(w.c, course.id)).toBe(soon);
      expect(dateOf(w.c, denial.id)).toBeNull();
      expect(meta(w.c, course.id)["reminderMovedTo"]).toBeUndefined();
      expect(meta(w.c, denial.id)["reminderFrom"]).toBeUndefined();
      expect(denial.out["reminder"]).toBeUndefined();
      expect(await w.comingUp([course.id, denial.id])).toEqual([course.id]);
    });

    test(`${door}: an open write sent done at a plain reminder still spends it (no nagging), and takes no date itself`, async () => {
      const w = world();
      const soon = addDays(w.today, 2);
      const plan = await write(w.s, "remember", { title: "Zqmichael presents the kiln report", text: "Zqmichael presents the kiln report to the guild.", eventDate: soon, remind: "plain", saidBy: "owner" });
      const other = await write(w.s, door, { title: "Kiln report presented", text: "Zqmichael presented the kiln report early, this morning.", updates: plan.id, how: "open", status: "done", saidBy: "owner" });
      expect(dateOf(w.c, plan.id)).toBeNull();
      expect(dateOf(w.c, other.id)).toBeNull();
      expect(await w.comingUp([plan.id, other.id])).toEqual([]);
    });

    test(`${door}: an open write with eventDate "none" clears the date it names`, async () => {
      const w = world();
      const soon = addDays(w.today, 2);
      const plan = await write(w.s, "remember", { title: "Zqglaze firing", text: "The zqglaze firing is booked.", eventDate: soon, remind: "plain", saidBy: "owner" });
      const other = await write(w.s, door, { title: "Zqglaze firing off", text: "One view: the zqglaze firing may not happen at all.", updates: plan.id, how: "open", eventDate: "none", saidBy: "owner" });
      expect(dateOf(w.c, plan.id)).toBeNull();
      expect(dateOf(w.c, other.id)).toBeNull();
      expect(JSON.stringify(other.out)).not.toContain("No date was dropped");
      expect(await w.comingUp([plan.id, other.id])).toEqual([]);
    });
  }

  test("an open write with its own date keeps its own, and the disputed one keeps its", async () => {
    const w = world();
    const soon = addDays(w.today, 3);
    const later = addDays(w.today, 8);
    const a = await write(w.s, "remember", { title: "Zqglaze order due", text: "The zqglaze order is due then.", eventDate: soon, remind: "plain", saidBy: "owner" });
    const b = await write(w.s, "remember", { title: "Zqglaze order due later", text: "Another note says the zqglaze order is due later.", updates: a.id, how: "open", eventDate: later, saidBy: "owner" });
    expect(dateOf(w.c, a.id)).toBe(soon);
    expect(dateOf(w.c, b.id)).toBe(later);
  });
});

describe("2. another day named is not inherited over", () => {
  for (const door of DOORS) {
    test(`${door}: "moved to Nov 3" with no eventDate is left undated with a dateHint; the old date leaves; the title carries`, async () => {
      const w = world();
      const soon = addDays(w.today, 1);
      const x = await write(w.s, "remember", { title: "Zqkiln report deadline", text: "The zqkiln report is due to the guild.", eventDate: soon, remind: "plain", saidBy: "owner" });
      expect(await w.comingUp([x.id])).toEqual([x.id]);
      const y = await write(w.s, door, { text: "The zqkiln report deadline moved to Nov 3.", updates: x.id, saidBy: "owner" });
      expect(dateOf(w.c, y.id)).toBeNull();
      expect(dateOf(w.c, x.id)).toBeNull();
      expect(String(y.out["dateHint"])).toContain("2026-11-03");
      expect(y.out["dateHintDays"]).toEqual(["2026-11-03"]);
      const reminder = y.out["reminder"] as Record<string, unknown>;
      expect(reminder["notCarried"]).toBe(soon);
      expect(String(reminder["note"])).toContain("Not carried over");
      // Not a close: the title carries.
      expect(w.c.store.row(y.id)?.title).toBe("Zqkiln report deadline");
      // Coming up: nothing fires on the old day.
      expect(await w.comingUp([x.id, y.id])).toEqual([]);
      // The writer takes the hint: dated on the new day, back in Coming up.
      const z = await write(w.s, "remember", { text: "The zqkiln report is now due Nov 3.", updates: y.id, eventDate: "2026-11-03", saidBy: "owner" });
      expect(dateOf(w.c, z.id)).toBe("2026-11-03");
      expect(await w.comingUp([x.id, y.id, z.id])).toEqual([z.id]);
    });
  }

  test("a plain reminder rescheduled in words: the reply says to resend remind plain, and once dated it is said on the new day", async () => {
    const w = world();
    const x = await write(w.s, "remember", { title: "Zqcall the glazier", text: "Call the zqglazier about the hinge.", eventDate: addDays(w.today, 1), remind: "plain", saidBy: "owner" });
    const y = await write(w.s, "remember", { text: "Calling the zqglazier moved to Nov 3.", updates: x.id, saidBy: "owner" });
    const r = y.out["reminder"] as Record<string, unknown>;
    expect(r["notCarriedRemind"]).toBe("plain");
    expect(String(r["note"])).toContain("remind: plain");
    expect(String(y.out["dateHint"])).toContain("remind: plain");
    expect(String(y.out["dateHint"])).not.toContain("remind quiet");
    const z = await write(w.s, "remember", { text: "Call the zqglazier about the hinge on Nov 3.", updates: y.id, eventDate: "2026-11-03", remind: "plain", saidBy: "owner" });
    expect(new Prospective({ store: w.c.store }).plainDue({ at: "2026-11-03" }).map((d) => d.memoryId)).toContain(z.id);
  });

  for (const door of DOORS) {
    test(`${door}: a plain reminder rescheduled in words, then dated with NO remind sent, is said plain on the new day`, async () => {
      const w = world();
      const x = await write(w.s, "remember", { title: "Zqcall the glazier", text: "Call the zqglazier about the hinge.", eventDate: addDays(w.today, 1), remind: "plain", saidBy: "owner" });
      const y = await write(w.s, door, { text: "Calling the zqglazier moved to Nov 3.", updates: x.id, saidBy: "owner" });
      expect(dateOf(w.c, y.id)).toBeNull();
      expect(meta(w.c, y.id)["notCarriedRemind"]).toBe("plain");
      const z = await write(w.s, "remember", { text: "Call the zqglazier about the hinge on Nov 3.", updates: y.id, eventDate: "2026-11-03", saidBy: "owner" });
      expect(meta(w.c, z.id)["remind"]).toBe("plain");
      expect(new Prospective({ store: w.c.store }).plainDue({ at: "2026-11-03" }).map((d) => d.memoryId)).toContain(z.id);
    });
  }

  test("a done dated at the undated row takes no plain mode back: it is quiet", async () => {
    const w = world();
    const x = await write(w.s, "remember", { title: "Zqcall the glazier", text: "Call the zqglazier about the hinge.", eventDate: addDays(w.today, 1), remind: "plain", saidBy: "owner" });
    const y = await write(w.s, "remember", { text: "Calling the zqglazier moved to Nov 3.", updates: x.id, saidBy: "owner" });
    const z = await write(w.s, "remember", { title: "Called the zqglazier", text: "Called the zqglazier about the hinge on Nov 3.", updates: y.id, status: "done", eventDate: "2026-11-03", saidBy: "owner" });
    expect(meta(w.c, z.id)["remind"]).not.toBe("plain");
    expect(new Prospective({ store: w.c.store }).plainDue({ at: "2026-11-03" }).map((d) => d.memoryId)).not.toContain(z.id);
  });

  test("a quiet one stays quiet when dated with no remind sent", async () => {
    const w = world();
    const x = await write(w.s, "remember", { title: "Zqcall the glazier", text: "Call the zqglazier about the hinge.", eventDate: addDays(w.today, 1), remind: "quiet", saidBy: "owner" });
    const y = await write(w.s, "remember", { text: "Calling the zqglazier moved to Nov 3.", updates: x.id, saidBy: "owner" });
    const z = await write(w.s, "remember", { text: "Call the zqglazier about the hinge on Nov 3.", updates: y.id, eventDate: "2026-11-03", saidBy: "owner" });
    expect(meta(w.c, z.id)["remind"]).toBe("quiet");
    expect(new Prospective({ store: w.c.store }).plainDue({ at: "2026-11-03" }).map((d) => d.memoryId)).not.toContain(z.id);
  });

  test("an open item re-dated in words only stays open, on the new row", async () => {
    const w = world();
    const x = await write(w.s, "remember", { title: "Zqkiln report deadline", text: "The zqkiln report is due to the guild.", eventDate: addDays(w.today, 1), remind: "plain", saidBy: "owner", unresolved: true });
    const y = await write(w.s, "remember", { text: "The zqkiln report deadline moved to Nov 3.", updates: x.id, saidBy: "owner" });
    expect(dateOf(w.c, y.id)).toBeNull();
    const ids = await stillOpen(w.s);
    expect(ids).toContain(y.id);
    expect(ids).not.toContain(x.id);
  });
});

describe("3. a revision naming no other day still carries", () => {
  test("no day named: the date carries (N7)", async () => {
    const w = world();
    const soon = addDays(w.today, 3);
    const x = await write(w.s, "remember", { title: "Zqkiln report deadline", text: "The zqkiln report is due to the guild.", eventDate: soon, remind: "plain", saidBy: "owner" });
    const y = await write(w.s, "remember", { text: "The zqkiln report is due to the guild; the outline is drafted.", updates: x.id, saidBy: "owner" });
    expect(dateOf(w.c, y.id)).toBe(soon);
    expect(dateOf(w.c, x.id)).toBeNull();
    expect(y.out["dateHint"]).toBeUndefined();
  });

  test("the same day named again: the date carries", async () => {
    const w = world();
    const x = await write(w.s, "remember", { title: "Zqkiln report deadline", text: "The zqkiln report is due to the guild.", eventDate: "2026-11-05", remind: "plain", saidBy: "owner" });
    const y = await write(w.s, "remember", { text: "The zqkiln report is due Nov 5; the outline is drafted.", updates: x.id, saidBy: "owner" });
    expect(dateOf(w.c, y.id)).toBe("2026-11-05");
  });

  test("\"moved from Nov 5 to Nov 9\": the old day named beside the new does not hold the date", async () => {
    const w = world();
    const x = await write(w.s, "remember", { title: "Zqgive notice", text: "Give zqnotice to the vendor.", eventDate: "2026-11-05", remind: "plain", saidBy: "owner" });
    const y = await write(w.s, "remember", { text: "Zqnotice to the vendor moved from Nov 5 to Nov 9.", updates: x.id, saidBy: "owner" });
    expect(dateOf(w.c, y.id)).toBeNull();
    expect(y.out["dateHintDays"]).toEqual(["2026-11-09"]);
  });

  // Review of #991: words that restate the old day keep it, whatever other day they name.
  test("the reader: the old day restated keeps the date; \"from <old> to <new>\" does not", () => {
    const prior = { date: "2026-11-04", title: "Zqthing to do", text: "A zqthing to do on its day." };
    const read = (text: string): string[] => namedOtherDays({ title: null, text }, prior, "2026-11-01").map((d) => d.day);
    expect(read('He wrote "deadline Nov 9" in the thread, but it is still Nov 4 for us.')).toEqual([]);
    expect(read("Prep: stop coffee from Nov 4, before the Nov 6 procedure.")).toEqual([]);
    expect(read("Shop for zqinsurance by Nov 4; the policy renews Jan 1, 2027.")).toEqual([]);
    expect(read("Keep the Nov 4 booking; ignore the 2026-11-07 slot.")).toEqual([]);
    expect(read("It moved from Nov 4 to Nov 9.")).toEqual(["2026-11-09"]);
    expect(read("Moved to Nov 9.")).toEqual(["2026-11-09"]);
  });

  test("through the door: a quoted other deadline beside \"still\" the old day keeps the date", async () => {
    const w = world();
    const x = await write(w.s, "remember", { title: "Zqgive notice", text: "Give zqnotice to the vendor.", eventDate: "2026-11-04", remind: "plain", saidBy: "owner" });
    const y = await write(w.s, "remember", { text: 'Give zqnotice to the vendor: he quoted "deadline Nov 9", but it is still Nov 4.', updates: x.id, saidBy: "owner" });
    expect(dateOf(w.c, y.id)).toBe("2026-11-04");
    expect(y.out["dateHintDays"]).toBeUndefined();
  });

  test("a prep-day memory restated (\"due …; prep from …\") keeps its prep date", async () => {
    const w = world();
    const x = await write(w.s, "remember", { title: "Zqguild filing", text: "Zqguild filing due Nov 20; prep from Nov 6.", eventDate: "2026-11-06", remind: "plain", saidBy: "owner" });
    const y = await write(w.s, "remember", { text: "Zqguild filing due Nov 20; prep from Nov 6. The forms are printed.", updates: x.id, saidBy: "owner" });
    expect(dateOf(w.c, y.id)).toBe("2026-11-06");
    expect(y.out["dateHint"]).toBeUndefined();
  });
});

describe("4. a done still closes", () => {
  test("a done at one item: it leaves Coming up, the other dated item stays", async () => {
    const w = world();
    const soon = addDays(w.today, 2);
    const later = addDays(w.today, 3);
    const a = await write(w.s, "remember", { title: "Zqsend the kiln invoice", text: "Send the zqkiln invoice to the guild.", eventDate: soon, remind: "plain", saidBy: "owner" });
    const b = await write(w.s, "remember", { title: "Zqorder more clay", text: "Order more zqclay from the supplier.", eventDate: later, remind: "plain", saidBy: "owner" });
    const done = await write(w.s, "remember", { text: "Sent the zqkiln invoice to the guild.", updates: a.id, status: "done", saidBy: "owner" });
    expect(dateOf(w.c, a.id)).toBeNull();
    expect(dateOf(w.c, done.id)).toBeNull();
    expect(await w.comingUp([a.id, b.id, done.id])).toEqual([b.id]);
  });
});
