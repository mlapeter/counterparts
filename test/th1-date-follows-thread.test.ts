/**
 * THE DATE FOLLOWS THE THREAD (TH1, 2026-12-07).
 *
 * An undated open item x, revised with `updates: x` and an inferred date, gives
 * y: dated, quiet, marked unconfirmed; x points on with `threadMovedTo: y` but
 * holds no `dateMovedTo` (x never had a date). A later write naming x must reach
 * y for the date as it does for the thread — one obligation, one live dated row:
 *
 *   1. the owner's confirm naming x moves y's date to the new row, unmarked;
 *      y keeps no date and Coming up shows one line, without "unconfirmed";
 *   2. a self re-date naming x (`remind: plain`) moves y's date too: one dated
 *      row, still quiet and marked (only the owner confirms);
 *   3. a `done` naming x drops y's date as it closes y's thread.
 *
 * A done that restates a guessed date keeps "unconfirmed" (the coordinator's
 * call on the review of #967, reversing the brief's nit): the done is the
 * action, the date is still a guess. A `how: open` write keeps both rows live
 * and the item in Still open, split or dated from the start.
 *
 * Through the doors: MCP `remember` and `session_end`, recall's `still open`
 * handle, the wake. Hermetic: a fresh temp dir per test, removed in
 * `afterEach`; every word is invented placeholder prose.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { McpServer } from "../src/adapters/mcp/index.js";
import { Counterpart } from "../src/core/counterpart.js";
import { QUIETED_SAID_BY_META, unconfirmedOf } from "../src/core/prospective/index.js";
import { WAKE_SHAPE_KEY } from "../src/core/self/tunables.js";
import { addDays } from "../src/core/time.js";

const DAY = 24 * 3_600_000;
const ZONE = "UTC";
const BUDGET = 9_000;
const S = "1f0e0000-0000-4000-8000-0000000000a1";

let root: string;
let HERE: string;
const open: { close(): void }[] = [];

beforeEach(() => {
  process.env["COUNTERPARTS_REQUIRE_EXPLICIT_DIR"] = "1";
  root = realpathSync(mkdtempSync(join(existsSync("/tmp") ? "/tmp" : tmpdir(), "cp-th1-")));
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
  let now = Date.parse("2026-11-01T09:00:00Z");
  const c = Counterpart.open({ dir: join(root, "store"), budgetBytes: BUDGET, now: () => now, timeZone: ZONE });
  open.push(c);
  const today = (): string => new Date(now).toISOString().slice(0, 10);
  c.store.advanceClock(today());
  c.store.setMeta(WAKE_SHAPE_KEY, "on");
  return {
    c,
    today,
    tools: () => new McpServer({ counterpart: c, session: S, scope: HERE, now: () => now }),
    nextDay() {
      now += DAY;
      c.store.advanceClock(today());
    },
    wake(): string {
      const w = c.wake(BUDGET, { date: today() }, { scope: HERE, session: "1f0e0000-0000-4000-8000-0000000000a2" });
      expect(w.ok).toBe(true);
      return w.text;
    },
  };
}

async function remember(s: McpServer, args: Record<string, unknown>): Promise<string> {
  const r = await s.call("remember", { about: "work", ...args });
  expect(r.isError ?? false).toBe(false);
  return r.structuredContent["id"] as string;
}

async function sessionEnd(s: McpServer, entry: Record<string, unknown>): Promise<string> {
  const r = await s.call("session_end", { session: S, memories: [{ about: "work", ...entry }] });
  expect(r.isError ?? false).toBe(false);
  const out = r.structuredContent;
  expect(out["deposited"]).toBe(1);
  const first = ((out["outcomes"] ?? []) as { id?: unknown }[])[0];
  if (typeof first?.id === "string") return first.id;
  throw new Error(`no id in session_end result: ${JSON.stringify(out).slice(0, 400)}`);
}

async function stillOpen(s: McpServer): Promise<string[]> {
  const r = await s.call("recall", { handle: "still open" });
  expect(r.isError ?? false).toBe(false);
  return ((r.structuredContent["items"] ?? []) as { id: string }[]).map((x) => x.id);
}

type Door = "remember" | "session_end";
const DOORS: readonly Door[] = ["remember", "session_end"];
const write = (s: McpServer, door: Door, args: Record<string, unknown>): Promise<string> =>
  door === "remember" ? remember(s, args) : sessionEnd(s, { content: args["text"], ...Object.fromEntries(Object.entries(args).filter(([k]) => k !== "text")) });

const meta = (c: Counterpart, id: string): Record<string, unknown> => JSON.parse(c.store.row(id)?.meta ?? "{}") as Record<string, unknown>;
const marked = (c: Counterpart, id: string): boolean => meta(c, id)[QUIETED_SAID_BY_META] === true;
const dateOf = (c: Counterpart, id: string): string | null => c.store.row(id)?.event_date ?? null;
const section = (wake: string, head: string): string[] => {
  const lines = wake.split("\n");
  const at = lines.findIndex((l) => l.startsWith(head));
  if (at < 0) return [];
  const out: string[] = [];
  for (let i = at + 1; i < lines.length && lines[i] !== ""; i++) out.push(lines[i] ?? "");
  return out;
};
const linesNaming = (lines: string[], ids: readonly string[]): string[] => lines.filter((l) => ids.some((id) => l.includes(id)));

/** x undated and open; y revises it with an inferred date: dated, quiet, marked. */
async function splitItem(w: ReturnType<typeof world>, s: McpServer, door: Door): Promise<{ x: string; y: string; soon: string }> {
  const soon = addDays(w.today(), 4);
  const x = await write(s, door, { title: "Fix the kiln door seal", text: "Fix the kiln door seal before the next firing, somehow.", unresolved: true, settlesWhen: "the seal holds a firing" });
  w.nextDay();
  const y = await write(s, door, { title: "Fix the kiln door seal", text: "Fix the kiln door seal before the next firing, probably by Friday.", updates: x, eventDate: soon, saidBy: "inferred" });
  // The shape TH1 starts from: the thread moved, the date was never on x.
  expect(dateOf(w.c, y)).toBe(soon);
  expect(unconfirmedOf(w.c.store.row(y)!)).toBe(true);
  expect(meta(w.c, x)["threadMovedTo"]).toBe(y);
  expect(dateOf(w.c, x)).toBeNull();
  w.nextDay();
  return { x, y, soon };
}

describe("TH1: a write naming the first id reaches the row holding the date and the thread", () => {
  for (const door of DOORS) {
    test(`${door}: the owner's confirm naming x moves y's date and clears the mark`, async () => {
      const w = world();
      const s = w.tools();
      const { x, y, soon } = await splitItem(w, s, door);
      const z = await write(s, door, { title: "Fix the kiln door seal", text: "I'll fix the kiln door seal before the next firing, on Friday.", updates: x, saidBy: "owner" });
      // One dated row: the new one, with y's day, not marked.
      expect(dateOf(w.c, z)).toBe(soon);
      expect(dateOf(w.c, y)).toBeNull();
      expect(dateOf(w.c, x)).toBeNull();
      expect(marked(w.c, z)).toBe(false);
      expect(unconfirmedOf(w.c.store.row(z)!)).toBe(false);
      // The thread lives there too.
      expect(meta(w.c, z)["unresolved"]).toBe(true);
      const ids = await stillOpen(s);
      expect(ids).toContain(z);
      expect(ids).not.toContain(y);
      expect(ids).not.toContain(x);
      // The wake: one Coming up line, no "unconfirmed".
      const coming = linesNaming(section(w.wake(), "Coming up"), [x, y, z]);
      expect(coming.length).toBe(1);
      expect(coming[0]).toContain(z);
      expect(coming[0]).not.toContain("unconfirmed");
    });

    test(`${door}: a self re-date naming x moves y's date: one dated row, still marked`, async () => {
      const w = world();
      const s = w.tools();
      const { x, y } = await splitItem(w, s, door);
      const later = addDays(w.today(), 2);
      const z = await write(s, door, { title: "Fix the kiln door seal", text: "Fix the kiln door seal before the next firing; the firing moved to next week.", updates: x, eventDate: later, remind: "plain", saidBy: "self" });
      expect(dateOf(w.c, z)).toBe(later);
      expect(dateOf(w.c, y)).toBeNull();
      expect(dateOf(w.c, x)).toBeNull();
      // H2's rule: the assistant restating its own inference doesn't make it speak.
      expect(marked(w.c, z)).toBe(true);
      expect(unconfirmedOf(w.c.store.row(z)!)).toBe(true);
      const ids = await stillOpen(s);
      expect(ids).toContain(z);
      expect(ids).not.toContain(y);
      const coming = linesNaming(section(w.wake(), "Coming up"), [x, y, z]);
      expect(coming.length).toBe(1);
      expect(coming[0]).toContain(z);
      expect(coming[0]).toContain("unconfirmed");
    });

    test(`${door}: a done naming x drops y's date as it closes the thread`, async () => {
      const w = world();
      const s = w.tools();
      const { x, y } = await splitItem(w, s, door);
      const z = await write(s, door, { title: "Kiln door seal fixed", text: "The kiln door seal is fixed and held through a test firing.", updates: x, status: "done", saidBy: "owner" });
      expect(dateOf(w.c, y)).toBeNull();
      expect(dateOf(w.c, z)).toBeNull();
      expect(meta(w.c, y)["unresolved"]).toBe(false);
      const ids = await stillOpen(s);
      expect(ids).not.toContain(y);
      expect(ids).not.toContain(z);
      const wake = w.wake();
      expect(linesNaming(section(wake, "Coming up"), [x, y, z])).toEqual([]);
      expect(linesNaming(section(wake, "Still open"), [x, y, z])).toEqual([]);
    });

    // The brief's nit asked for no mark here; reversed on the review of #967:
    // the done is the action, the restated date is still the assistant's guess.
    test(`${door}: a self done that restates the date of a marked item keeps "unconfirmed"`, async () => {
      const w = world();
      const s = w.tools();
      const soon = addDays(w.today(), 3);
      const item = await write(s, door, { title: "Book the rotavator", text: "The rotavator probably needs booking for the dig.", eventDate: soon, saidBy: "inferred", unresolved: true });
      expect(unconfirmedOf(w.c.store.row(item)!)).toBe(true);
      w.nextDay();
      const done = await write(s, door, { title: "Rotavator booked", text: "The rotavator is booked with the hire shop for the dig.", updates: item, status: "done", eventDate: soon, saidBy: "self" });
      expect(marked(w.c, done)).toBe(true);
      expect(unconfirmedOf(w.c.store.row(done)!)).toBe(true);
      // The day before its date, as the review found it.
      w.nextDay();
      expect(addDays(w.today(), 1)).toBe(soon);
      const coming = linesNaming(section(w.wake(), "Coming up"), [item, done]);
      expect(coming.length).toBe(1);
      expect(coming[0]).toContain(done);
      expect(coming[0]).toContain("unconfirmed");
    });

    test(`${door}: a how-open write naming x keeps the open item in Still open (split)`, async () => {
      const w = world();
      const s = w.tools();
      const { x, y, soon } = await splitItem(w, s, door);
      const later = addDays(w.today(), 2);
      const z = await write(s, door, { title: "Order rope seal", text: "Order the rope seal for the kiln door from the supplier.", updates: x, how: "open", eventDate: later, saidBy: "self" });
      // `how: open` keeps both live: it doesn't reach through the thread to y's date.
      expect(dateOf(w.c, y)).toBe(soon);
      expect(dateOf(w.c, z)).toBe(later);
      expect(await stillOpen(s)).toContain(y);
    });

    test(`${door}: a how-open write naming the first id of a chain dated from the start keeps the open item in Still open`, async () => {
      const w = world();
      const s = w.tools();
      const soon = addDays(w.today(), 3);
      const x = await write(s, door, { title: "Fix the kiln door seal", text: "Fix the kiln door seal before the next firing.", eventDate: soon, unresolved: true, saidBy: "owner" });
      w.nextDay();
      // y takes x's date and thread (both pointers).
      const y = await write(s, door, { title: "Fix the kiln door seal", text: "Fix the kiln door seal before the next firing; rope seal it is.", updates: x, saidBy: "owner" });
      expect(dateOf(w.c, y)).toBe(soon);
      expect(meta(w.c, y)["unresolved"]).toBe(true);
      w.nextDay();
      const later = addDays(w.today(), 2);
      const z = await write(s, door, { title: "Order rope seal", text: "Order the rope seal for the kiln door from the supplier.", updates: x, how: "open", eventDate: later, saidBy: "self" });
      // The date moved from y (the carry's rule), but y, still open, isn't settled under z.
      expect(dateOf(w.c, z)).toBe(later);
      expect(await stillOpen(s)).toContain(y);
    });
  }

  // UR1's rule: a write naming x reaches only an OPEN thread's head. Once y is
  // answered, a later date naming x is a different question over a closed one.
  // DB4: the `how: open` answer carries and moves nothing, so y keeps its own
  // date (it was y's, sent on y, never moved from x); z, naming x, does not
  // reach through the answered thread to it.
  test("a re-date naming x after the thread was answered doesn't take the answer's date", async () => {
    const w = world();
    const s = w.tools();
    const { x, y, soon } = await splitItem(w, s, "remember");
    const answered = await remember(s, { title: "Kiln door seal plan", text: "The kiln door seal plan is settled: a new rope seal on Friday.", updates: y, unresolved: false, how: "open" });
    expect(dateOf(w.c, y)).toBe(soon);
    expect(dateOf(w.c, answered)).toBeNull();
    const later = addDays(w.today(), 2);
    const z = await remember(s, { title: "Fix the kiln door seal", text: "Fix the kiln door seal; the rope seal arrives later than planned.", updates: x, eventDate: later, saidBy: "owner" });
    const dated = [x, y, answered, z].filter((id) => dateOf(w.c, id) !== null);
    expect(dated).toEqual([y, z]);
  });

  test("a dropped date naming x (eventDate none) leaves no dated row and closes the thread", async () => {
    const w = world();
    const s = w.tools();
    const { x, y } = await splitItem(w, s, "remember");
    const z = await remember(s, { title: "Fix the kiln door seal", text: "No date for the kiln door seal after all; the firing is off.", updates: x, eventDate: "none", saidBy: "owner" });
    expect([x, y, z].filter((id) => dateOf(w.c, id) !== null)).toEqual([]);
    const ids = await stillOpen(s);
    expect(ids).not.toContain(y);
    expect(ids).not.toContain(z);
  });

  test("two hops: x, then y dated, then a text-only revision of y; a confirm naming x reaches the head", async () => {
    const w = world();
    const s = w.tools();
    const { x, y, soon } = await splitItem(w, s, "remember");
    const y2 = await remember(s, { title: "Fix the kiln door seal", text: "Fix the kiln door seal before the next firing; rope seal ordered.", updates: y, saidBy: "self" });
    expect(dateOf(w.c, y2)).toBe(soon);
    expect(marked(w.c, y2)).toBe(true);
    const z = await remember(s, { title: "Fix the kiln door seal", text: "I'll fix the kiln door seal on Friday, rope seal and all.", updates: x, saidBy: "owner" });
    expect([x, y, y2, z].filter((id) => dateOf(w.c, id) !== null)).toEqual([z]);
    expect(unconfirmedOf(w.c.store.row(z)!)).toBe(false);
    expect(await stillOpen(s)).toContain(z);
    const coming = linesNaming(section(w.wake(), "Coming up"), [x, y, y2, z]);
    expect(coming.length).toBe(1);
    expect(coming[0]).not.toContain("unconfirmed");
  });

  test("a done naming x is judged as one naming y by the update guard", async () => {
    const w = world();
    const s = w.tools();
    const { x } = await splitItem(w, s, "remember");
    const { y } = { y: meta(w.c, x)["threadMovedTo"] as string };
    // The control: the same unrelated done at a plain memory is held.
    const plain = await remember(s, { title: "Sharpen the chisels", text: "The chisels in the workshop need sharpening." });
    const ctl = await s.call("remember", { about: "work", title: "Glaze order sent", text: "Sent the glaze order to the supplier.", updates: plain, status: "done", saidBy: "owner" });
    expect((ctl.structuredContent["settled"] as { held?: boolean } | undefined)?.held).toBe(true);
    // Naming x reaches y's thread and date, as naming y would: not held.
    const r = await s.call("remember", { about: "work", title: "Glaze order posted", text: "Posted the glaze order off to the supplier today.", updates: x, status: "done", saidBy: "owner" });
    expect(r.isError ?? false).toBe(false);
    expect((r.structuredContent["settled"] as { held?: boolean } | undefined)?.held).toBeUndefined();
    expect(dateOf(w.c, y)).toBeNull();
    expect(meta(w.c, y)["unresolved"]).toBe(false);
  });

  test("an unrelated text-only change naming x is held, as on master", async () => {
    const w = world();
    const s = w.tools();
    const { x } = await splitItem(w, s, "remember");
    const r = await s.call("remember", { about: "work", title: "Glaze order sent", text: "Sent the glaze order to the supplier.", updates: x, how: "changed", saidBy: "owner" });
    expect(r.isError ?? false).toBe(false);
    expect((r.structuredContent["settled"] as { held?: boolean } | undefined)?.held).toBe(true);
  });

  for (const variant of ["no saidBy", "remind plain"] as const) {
    // Reversed on the review of #967: a guessed date stays a guess after a done.
    test(`a done restating the date of an inferred item (${variant}) still reads unconfirmed`, async () => {
      const w = world();
      const s = w.tools();
      const soon = addDays(w.today(), 3);
      const item = await remember(s, { title: "Book the rotavator", text: "The rotavator probably needs booking for the dig.", eventDate: soon, saidBy: "inferred", unresolved: true });
      w.nextDay();
      const extra = variant === "remind plain" ? { remind: "plain", saidBy: "self" } : {};
      const done = await remember(s, { title: "Rotavator booked", text: "The rotavator is booked with the hire shop for the dig.", updates: item, status: "done", eventDate: soon, ...extra });
      expect(unconfirmedOf(w.c.store.row(done)!)).toBe(true);
      w.nextDay();
      expect(addDays(w.today(), 1)).toBe(soon);
      const coming = linesNaming(section(w.wake(), "Coming up"), [item, done]);
      expect(coming.length).toBe(1);
      expect(coming[0]).toContain(done);
      expect(coming[0]).toContain("unconfirmed");
    });
  }
});
