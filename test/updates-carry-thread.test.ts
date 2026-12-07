/**
 * WHAT AN `updates` WRITE CARRIES OVER (UR1, 2026-12-06).
 *
 *   1. A revision of an open item that does not restate `unresolved` keeps it
 *      open: the thread moves to the new row (as a restated `unresolved: true`
 *      moves it), with its `settlesWhen`. `unresolved: false` still closes, and
 *      a `status: "done"` revision with no `unresolved` closes too.
 *   2. A done close-out of a dated plain reminder is not a plain reminder: a
 *      done write that sends a date does not inherit `remind: plain`, and the
 *      mechanisms reading (`fired.ts#plainDueReading`) skips a done one-off as
 *      the firing path does.
 *
 * Through the doors: MCP `remember` and `session_end`, recall's `still open`
 * handle, the wake, `Prospective#plainDue`, `firedReport`.
 *
 * Hermetic: a fresh temp dir per test, removed in `afterEach`; every word is
 * invented placeholder prose.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { McpServer } from "../src/adapters/mcp/index.js";
import { firedReport } from "../src/adapters/fired.js";
import { Counterpart } from "../src/core/counterpart.js";
import { WAKE_SHAPE_KEY } from "../src/core/self/tunables.js";

const DAY = 24 * 3_600_000;
const ZONE = "UTC";
const BUDGET = 9_000;
const S = "1f0e0000-0000-4000-8000-0000000000f1";

let root: string;
let HERE: string;
const open: { close(): void }[] = [];

beforeEach(() => {
  process.env["COUNTERPARTS_REQUIRE_EXPLICIT_DIR"] = "1";
  root = realpathSync(mkdtempSync(join(existsSync("/tmp") ? "/tmp" : tmpdir(), "cp-updates-carry-")));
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
      const w = c.wake(BUDGET, { date: today() }, { scope: HERE, session: "1f0e0000-0000-4000-8000-0000000000f2" });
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

const inStillOpen = (wake: string, id: string): boolean => {
  const lines = wake.split("\n");
  const at = lines.findIndex((l) => l.startsWith("Still open"));
  if (at < 0) return false;
  for (let i = at + 1; i < lines.length && lines[i] !== ""; i++) if ((lines[i] ?? "").includes(id)) return true;
  return false;
};

type Door = "remember" | "session_end";
const DOORS: readonly Door[] = ["remember", "session_end"];
const write = (s: McpServer, door: Door, args: Record<string, unknown>): Promise<string> =>
  door === "remember" ? remember(s, args) : sessionEnd(s, { content: args["text"], ...Object.fromEntries(Object.entries(args).filter(([k]) => k !== "text")) });

describe("1. a revision of an open item keeps it open unless it closes it", () => {
  for (const door of DOORS) {
    test(`${door}: revised without unresolved, the thread moves to the new row with its settlesWhen`, async () => {
      const w = world();
      const s = w.tools();
      const item = await remember(s, { text: "Open: does the kiln order need a second supplier before spring?", unresolved: true, settlesWhen: "the supplier answers" });
      expect(await stillOpen(s)).toContain(item);
      w.nextDay();
      const rev = await write(s, door, { text: "Open: the kiln order may need a second supplier; the first one is slow to answer.", updates: item });
      expect(rev).not.toBe(item);
      const meta = w.c.store.readProse(rev).meta;
      expect(meta["unresolved"]).toBe(true);
      expect(meta["settlesWhen"]).toBe("the supplier answers");
      // One thread, on the newest row.
      expect(w.c.store.readProse(item).meta["unresolved"]).toBe(false);
      const ids = await stillOpen(s);
      expect(ids).toContain(rev);
      expect(ids).not.toContain(item);
      expect(inStillOpen(w.wake(), rev)).toBe(true);
    });

    test(`${door}: revised with unresolved: false, it is gone`, async () => {
      const w = world();
      const s = w.tools();
      const item = await remember(s, { text: "Open: does the kiln order need a second supplier before spring?", unresolved: true });
      w.nextDay();
      const rev = await write(s, door, { text: "The kiln order is fine with one supplier; it answered today.", updates: item, unresolved: false });
      expect(w.c.store.readProse(rev).meta["unresolved"]).not.toBe(true);
      const ids = await stillOpen(s);
      expect(ids).not.toContain(item);
      expect(ids).not.toContain(rev);
      expect(inStillOpen(w.wake(), rev)).toBe(false);
    });

    for (const how of [undefined, "open"] as const) {
      test(`${door}: a done close-out with no unresolved${how === undefined ? "" : ` (how: ${how})`} closes it`, async () => {
        const w = world();
        const s = w.tools();
        const item = await remember(s, { text: "Open: does the kiln order need a second supplier before spring?", unresolved: true });
        w.nextDay();
        const rev = await write(s, door, { text: "Kiln order placed with the second supplier today.", title: "Kiln order placed", updates: item, status: "done", ...(how === undefined ? {} : { how }) });
        expect(w.c.store.readProse(rev).meta["unresolved"]).not.toBe(true);
        expect(w.c.store.readProse(item).meta["unresolved"]).not.toBe(true);
        const ids = await stillOpen(s);
        expect(ids).not.toContain(item);
        expect(ids).not.toContain(rev);
      });
    }
  }

  for (const door of DOORS) {
    test(`${door}: after a carried revision, a write that still names the first id reaches the thread`, async () => {
      const w = world();
      const s = w.tools();
      const item = await remember(s, { text: "Open: does the kiln order need a second supplier before spring?", unresolved: true });
      const rev = await write(s, door, { text: "Open: the kiln order may need a second supplier; the first one is slow.", updates: item });
      // Revised again by the first id: still exactly one open row, the newest.
      const rev2 = await write(s, door, { text: "Open: the kiln order may need a second supplier; asked the first one again.", updates: item });
      let ids = await stillOpen(s);
      expect(ids.filter((id) => [item, rev, rev2].includes(id))).toEqual([rev2]);
      // Closed by the first id: gone.
      await write(s, door, { text: "The kiln order stays with the first supplier; it answered.", updates: item, unresolved: false });
      ids = await stillOpen(s);
      expect(ids.filter((id) => [item, rev, rev2].includes(id))).toEqual([]);
    });

    test(`${door}: after a carried revision, a done close-out naming the first id closes it`, async () => {
      const w = world();
      const s = w.tools();
      const item = await remember(s, { text: "Open: does the kiln order need a second supplier before spring?", unresolved: true });
      const rev = await write(s, door, { text: "Open: the kiln order may need a second supplier; the first one is slow.", updates: item });
      expect(await stillOpen(s)).toContain(rev);
      await write(s, door, { text: "Kiln order placed with the second supplier.", title: "Kiln order placed", updates: item, status: "done" });
      const ids = await stillOpen(s);
      expect(ids).not.toContain(rev);
      expect(ids).not.toContain(item);
    });
  }

  for (const door of DOORS) {
    test(`${door}: a sent how: changed does not close it: the thread goes on, on the new row, until a close`, async () => {
      const w = world();
      const s = w.tools();
      const item = await remember(s, { text: "Open: does the kiln order need a second supplier before spring?", unresolved: true });
      const rev = await write(s, door, { text: "The kiln order stays with the first supplier.", updates: item, how: "changed" });
      expect(w.c.store.readProse(rev).meta["unresolved"]).toBe(true);
      let ids = await stillOpen(s);
      expect(ids).not.toContain(item);
      expect(ids).toContain(rev);
      await write(s, door, { text: "The kiln order is settled with the first supplier.", updates: rev, unresolved: false });
      ids = await stillOpen(s);
      expect(ids).not.toContain(rev);
    });

    for (const dated of [false, true]) {
      test(`${door}: eventDate "none" closes an open ${dated ? "dated" : "undated"} item`, async () => {
        const w = world();
        const s = w.tools();
        const item = await remember(s, { text: "Open: does the kiln order need a second supplier before spring?", unresolved: true, ...(dated ? { eventDate: "2026-11-20" } : {}) });
        expect(await stillOpen(s)).toContain(item);
        const rev = await write(s, door, { text: "No second supplier needed for the kiln order after all.", title: "Kiln order: one supplier", updates: item, eventDate: "none" });
        expect(w.c.store.readProse(rev).meta["unresolved"]).not.toBe(true);
        expect(w.c.store.readProse(item).meta["unresolved"]).not.toBe(true);
        expect(w.c.store.row(rev)?.event_date ?? null).toBeNull();
        const ids = await stillOpen(s);
        expect(ids).not.toContain(item);
        expect(ids).not.toContain(rev);
      });
    }

    test(`${door}: a later, different question over a closed one is not reached by a write naming the first id`, async () => {
      const w = world();
      const s = w.tools();
      const a = await remember(s, { text: "Open: does the kiln order need a second supplier before spring?", unresolved: true });
      const b = await write(s, door, { text: "The kiln order stays with the first supplier; it answered.", updates: a, unresolved: false });
      const c = await write(s, door, { text: "Open: will the first supplier deliver the kiln shelves before March?", updates: b, unresolved: true });
      expect(await stillOpen(s)).toContain(c);
      const d = await write(s, door, { text: "The kiln order paperwork is filed with the first supplier.", updates: a });
      expect(w.c.store.readProse(d).meta["unresolved"]).toBeUndefined();
      expect(w.c.store.readProse(c).meta["unresolved"]).toBe(true);
      const e = await write(s, door, { text: "Kiln order invoice paid to the first supplier.", title: "Kiln invoice paid", updates: a, status: "done" });
      expect(w.c.store.readProse(e).meta["unresolved"]).not.toBe(true);
      expect(w.c.store.readProse(c).meta["unresolved"]).toBe(true);
      const ids = await stillOpen(s);
      expect(ids).toContain(c);
      expect(ids).not.toContain(d);
      expect(ids).not.toContain(e);
    });
    test(`${door}: an open, dated plain reminder closed with done and no date: gone from Still open, undated, not due`, async () => {
      const w = world();
      const s = w.tools();
      const due = "2026-11-04";
      const plan = await remember(s, { text: "Send the glaze supplier the signed order.", status: "planned", eventDate: due, remind: "plain", unresolved: true });
      w.nextDay();
      const done = await write(s, door, { text: "Sent the glaze supplier the signed order.", title: "Glaze order sent", updates: plan, status: "done" });
      expect(w.c.store.row(done)?.event_date ?? null).toBeNull();
      const ids = await stillOpen(s);
      expect(ids).not.toContain(plan);
      expect(ids).not.toContain(done);
      const dueIds = w.c.prospective.plainDue({ at: due }).map((d) => d.memoryId);
      expect(dueIds).not.toContain(plan);
      expect(dueIds).not.toContain(done);
    });
  }


  test("a row settled over while still flagged (the pre-UR1 shape) is not reopened by a bare revision naming it", async () => {
    const w = world();
    const s = w.tools();
    const a = await remember(s, { text: "Open: does the kiln order need a second supplier before spring?", unresolved: true });
    const b = await remember(s, { text: "The kiln order stays with the first supplier.", updates: a, how: "changed" });
    // The shape a how: changed revision left before UR1: A settled over and still flagged, B unflagged, no pointer.
    w.c.store.revise(a, { meta: { unresolved: true, threadMovedTo: null }, reason: "test" });
    w.c.store.revise(b, { meta: { unresolved: null }, reason: "test" });
    expect(await stillOpen(s)).not.toContain(a);
    const c = await remember(s, { text: "The kiln order paperwork is filed.", updates: a });
    expect(w.c.store.readProse(c).meta["unresolved"]).toBeUndefined();
    const ids = await stillOpen(s);
    expect(ids).not.toContain(a);
    expect(ids).not.toContain(c);
  });

  test("through the door today: A, B (how: changed) at A, then C bare at A — exactly one open row, the newest", async () => {
    const w = world();
    const s = w.tools();
    const a = await remember(s, { text: "Open: does the kiln order need a second supplier before spring?", unresolved: true });
    const b = await remember(s, { text: "The kiln order may stay with the first supplier.", updates: a, how: "changed" });
    const c = await remember(s, { text: "The kiln order paperwork is filed.", updates: a });
    const ids = (await stillOpen(s)).filter((id) => [a, b, c].includes(id));
    expect(ids).toEqual([c]);
  });

  test("how: open keeps both live, so the old one stays open on its own flag and nothing moves", async () => {
    const w = world();
    const s = w.tools();
    const item = await remember(s, { text: "Open: does the kiln order need a second supplier before spring?", unresolved: true });
    const rev = await remember(s, { text: "One view: a second supplier would cost more.", updates: item, how: "open" });
    expect(w.c.store.readProse(item).meta["unresolved"]).toBe(true);
    expect(w.c.store.readProse(rev).meta["unresolved"]).toBeUndefined();
    expect(await stillOpen(s)).toContain(item);
  });

  test("the reply says the item stayed open when unresolved was not sent", async () => {
    const w = world();
    const s = w.tools();
    const item = await remember(s, { text: "Open: does the kiln order need a second supplier before spring?", unresolved: true });
    const r = await s.call("remember", { about: "work", text: "Open: the kiln order may need a second supplier.", updates: item });
    expect(r.structuredContent["thread"]).toMatchObject({ closed: item, carriedOn: true });
    expect(String((r.structuredContent["thread"] as { note?: unknown }).note)).toContain('unresolved: false, status: "done" or eventDate: "none"');
  });

  test("an item that was not open is not opened by a revision", async () => {
    const w = world();
    const s = w.tools();
    const plain = await remember(s, { text: "The kiln order goes to the first supplier." });
    const rev = await remember(s, { text: "The kiln order goes to the second supplier.", updates: plain });
    expect(w.c.store.readProse(rev).meta["unresolved"]).toBeUndefined();
    expect(await stillOpen(s)).not.toContain(rev);
  });
});

describe("2. done close-outs of a plain reminder", () => {
  for (const door of DOORS) test(`${door}: a revision that is not done keeps the plain reminder, which still fires on its day`, async () => {
    const w = world();
    const s = w.tools();
    const due = "2026-11-04";
    const plan = await remember(s, { text: "Follow up on the glaze supplier's quote.", status: "planned", eventDate: due, remind: "plain", unresolved: true });
    w.nextDay();
    const rev = await write(s, door, { text: "Follow up on the glaze supplier's quote; they asked for a week.", updates: plan });
    const row = w.c.store.row(rev);
    expect(row?.event_date).toBe(due);
    expect(w.c.store.readProse(rev).meta["remind"]).toBe("plain");
    expect(w.c.store.readProse(rev).meta["unresolved"]).toBe(true);
    expect(w.c.prospective.plainDue({ at: due }).map((d) => d.memoryId)).toContain(rev);
  });

  for (const door of DOORS) {
    test(`${door}: a done write that sends a date at a plain reminder does not inherit plain, and the reading does not count it`, async () => {
      const w = world();
      const s = w.tools();
      const due = "2026-11-04";
      const plan = await remember(s, { text: "Follow up on the glaze supplier's pull request.", status: "planned", eventDate: due, remind: "plain" });
      expect(w.c.store.readProse(plan).meta["remind"]).toBe("plain");
      w.nextDay();
      const done = await write(s, door, { text: "Glaze supplier pull request opened today.", title: "Glaze PR opened", updates: plan, status: "done", eventDate: due });
      expect(w.c.store.row(done)?.status).toBe("done");
      expect(w.c.store.readProse(done).meta["remind"]).not.toBe("plain");
      expect(w.c.prospective.plainDue({ at: due }).map((d) => d.memoryId)).not.toContain(done);
      // A session ran on its day; the week after, the reading counts no miss.
      while (w.today() < due) w.nextDay();
      w.c.store.appendEvent({ name: "recall.decision", day: w.c.store.livedDay(), payload: { date: due, reason: "rendered" } });
      for (let i = 0; i < 3; i++) w.nextDay();
      const plainRow = firedReport(w.c.store, w.today()).rows.find((r) => r.id === "prospective-plain");
      expect(plainRow?.occasionMissed ?? 0).toBe(0);
    });
  }
});
