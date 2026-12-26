/**
 * A LATER UPDATE HAS ITS OWN DAY (2026-12-26): what an `updates` that sends no
 * `occurredOn` does with the date of the memory it revises. Carried by a
 * correction, or by an update told the same day; otherwise left on the old
 * memory and named in the reply. Every write goes through a tool a session
 * calls (`remember`, `session_end`), and what it changes is read through
 * `recall` and the wake's own reading of a reminder. Hermetic: a fresh temp dir
 * per test, removed after; invented text.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openServer } from "../src/adapters/mcp/index.js";
import type { McpServer } from "../src/adapters/mcp/index.js";
import { WAKE_SHAPE_KEY } from "../src/core/counterpart-wake-shape.js";

type Payload = Record<string, unknown>;

let root: string;
let clock = 0;
const open: McpServer[] = [];

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-own-date-"));
  clock = Date.parse("2026-11-20T17:00:00Z");
});

afterEach(() => {
  for (const s of open.splice(0)) s.counterpart.close();
  rmSync(root, { recursive: true, force: true });
});

function server(timeZone = "UTC"): McpServer {
  const s = openServer({ dir: join(root, "store"), snapshotsDir: join(root, "snaps"), session: "sess_own_date", scope: "/proj/kiln", now: () => clock, storeNow: () => clock, timeZone });
  open.push(s);
  return s;
}
const at = (iso: string): void => void (clock = Date.parse(iso));

type Door = (s: McpServer, entry: Payload) => Promise<{ id: string; reply: Payload }>;
const DOORS: readonly (readonly [string, Door])[] = [
  [
    "remember",
    async (s, entry) => {
      const reply = (await s.call("remember", entry)).structuredContent;
      expect(reply["stored"]).toBe(true);
      return { id: String(reply["id"]), reply };
    },
  ],
  [
    "session_end",
    async (s, { text, ...rest }) => {
      const out = (await s.call("session_end", { memories: [{ content: text, ...rest }] })).structuredContent;
      const reply = (out["outcomes"] as Payload[])[0] as Payload;
      expect(reply["id"]).toMatch(/^mem_/);
      return { id: String(reply["id"]), reply };
    },
  ],
];

const BROKE = { text: "The kiln in the pottery studio broke: the lower element burned out.", title: "Kiln broke", occurredOn: "2026-11-18", saidBy: "owner", status: "done" };
const FIXED = { text: "The kiln in the pottery studio is fixed: the lower element was replaced.", title: "Kiln fixed" };
const on = (s: McpServer, id: string): string | null | undefined => s.counterpart.store.row(id)?.occurred_on;
const note = (was: string): string =>
  `This is a later update, so the earlier memory's date (${was}) was not carried over. If this happened then too, send it again with updates: this memory's id, how: "corrected" and occurredOn: "${was}", reworded a little (the same text counts as already stored).`;

for (const [door, write] of DOORS) {
  describe(`through ${door}`, () => {
    for (const how of [undefined, "changed", "open"] as const) {
      test(`told on a later day, how ${how ?? "left out"}: the old date is not carried, and the reply names it`, async () => {
        const s = server();
        const old = await write(s, BROKE);
        at("2026-12-02T17:00:00Z");
        const next = await write(s, { ...FIXED, updates: old.id, ...(how === undefined ? {} : { how }) });
        expect(on(s, next.id)).toBeNull();
        expect(on(s, old.id)).toBe("2026-11-18");
        const facts = next.reply["facts"] as Payload;
        expect(facts["occurredOnNotCarried"]).toBe("2026-11-18");
        expect(facts["occurredOnNote"]).toBe(note("2026-11-18"));
        // The other two are carried as before.
        expect(facts["carriedOver"]).toEqual(["saidBy", "status"]);
        expect(facts["occurredOn"]).toBeUndefined();
      });
    }

    test("a correction, on any later day, is of the same event: carried", async () => {
      const s = server();
      const old = await write(s, BROKE);
      at("2026-12-02T17:00:00Z");
      const next = await write(s, { text: "The kiln in the pottery studio broke: it was the upper element that burned out.", updates: old.id, how: "corrected" });
      expect(on(s, next.id)).toBe("2026-11-18");
      const facts = next.reply["facts"] as Payload;
      expect(facts["carriedOver"]).toEqual(["occurredOn", "saidBy", "status"]);
      expect(facts["occurredOnNotCarried"]).toBeUndefined();
    });

    test("told the same day as the memory it revises: a detail of the same thing, carried", async () => {
      const s = server();
      const old = await write(s, BROKE);
      at("2026-11-20T21:00:00Z");
      const next = await write(s, { text: "The kiln in the pottery studio broke: the lower element burned out mid-firing.", updates: old.id });
      expect(on(s, next.id)).toBe("2026-11-18");
      expect((next.reply["facts"] as Payload)["occurredOnNotCarried"]).toBeUndefined();
    });

    test("a date sent is kept, and \"none\" is none: neither says a date was left", async () => {
      const s = server();
      const old = await write(s, BROKE);
      at("2026-12-02T17:00:00Z");
      const next = await write(s, { ...FIXED, updates: old.id, occurredOn: "2026-12-01" });
      expect(on(s, next.id)).toBe("2026-12-01");
      expect((next.reply["facts"] as Payload)["occurredOnNotCarried"]).toBeUndefined();
      at("2026-12-04T17:00:00Z");
      const none = await write(s, { text: "The kiln in the pottery studio is fixed, though nobody noted the day.", updates: next.id, occurredOn: "none" });
      expect(on(s, none.id)).toBeNull();
      expect((none.reply["facts"] as Payload | undefined)?.["occurredOnNotCarried"]).toBeUndefined();
      expect((none.reply["ended"] as Payload[]).map((e) => [e["field"], e["was"]])).toEqual([["occurredOn", "2026-12-01"]]);
    });

    test("a question answered on a later day doesn't take the day it was asked; the old date is all the revised one had", async () => {
      const s = server();
      const asked = await write(s, { text: "Sam asked whether the pottery studio opens on Sundays.", occurredOn: "2026-11-18", status: "asked" });
      at("2026-12-02T17:00:00Z");
      const answered = await write(s, { text: "The pottery studio does open on Sundays, from ten.", updates: asked.id, status: "done" });
      expect(on(s, answered.id)).toBeNull();
      expect((answered.reply["facts"] as Payload)["occurredOnNotCarried"]).toBe("2026-11-18");
      // The date alone: no other field to carry, still said.
      const bare = await write(s, { text: "The glaze order for the pottery studio arrived short.", occurredOn: "2026-11" });
      at("2026-12-03T17:00:00Z");
      const full = await write(s, { text: "The glaze order for the pottery studio is complete now.", updates: bare.id });
      expect(on(s, full.id)).toBeNull();
      expect((full.reply["facts"] as Payload)["occurredOnNote"]).toBe(note("2026-11"));
    });

    test("recall finds the update by the day it was told, and the old memory by its own", async () => {
      const s = server();
      // Others around it: in a store of two, a word both hold tells nothing apart.
      for (const text of ["Ana grows tomatoes on the balcony.", "The library card runs out in spring.", "Ben prefers the early train.", "The bike has a slow puncture.", "Lunch with Priya was at the noodle place.", "The hallway lamp takes a small bulb."]) await write(s, { text });
      const old = await write(s, BROKE);
      at("2026-12-02T17:00:00Z");
      const next = await write(s, { ...FIXED, updates: old.id });
      at("2026-12-20T17:00:00Z");
      // The results themselves are numbered; what is only shown from outside the time asked is not.
      const found = async (question: string): Promise<string> =>
        String((await s.call("recall", { mode: "facts", question })).structuredContent["answer"]).split("\n").filter((l) => /^\d+\. /.test(l)).join("\n");
      expect(await found("what happened with the pottery studio kiln in early December?")).toContain(next.id);
      // On its own day the old one is there still, folded under what replaced it.
      const then = String((await s.call("recall", { mode: "facts", question: "what happened to the pottery studio kiln on 2026-11-18?" })).structuredContent["answer"]);
      expect(then).toContain(`earlier: "Kiln broke"`);
      expect(then).toContain(old.id);
    });

    test("the wake: a done update told on the day settles a reminder that names the same thing, listed or said outright", async () => {
      const s = server();
      const c = s.counterpart;
      c.store.setMeta(WAKE_SHAPE_KEY, "on");
      // The reminder, and beside it an older dated memory of the same thing, which is what the update revises.
      const due = await write(s, { text: "Pottery studio sale on Saturday 5 December, doors at ten.", title: "Pottery studio sale", eventDate: "2026-12-05", remind: "plain", saidBy: "owner", status: "planned" });
      const plan = await write(s, { text: "Sam booked the hall for the pottery studio sale.", title: "Hall booked for the pottery studio sale", occurredOn: "2026-11-18", status: "done" });
      at("2026-12-05T20:00:00Z");
      const wake = (): string => c.wake(20_000, { date: "2026-12-05" }, { scope: "/proj/kiln" }).text;
      const outright = (): string[] => c.plainDueToday({ at: "2026-12-05", scope: "/proj/kiln" }).map((r) => r.memoryId);
      expect(wake()).toContain(`[${due.id}]`);
      expect(outright()).toEqual([due.id]);
      await write(s, { text: "The pottery studio sale in the hall went well: eleven bowls sold.", title: "Pottery studio sale went well", updates: plan.id });
      expect(wake()).not.toContain(due.id);
      expect(outright()).toEqual([]);
    });
  });
}

test("the reply's way to send the date works: that memory's id, how corrected, the date, and reworded; the same words alone don't", async () => {
  const s = server();
  const old = (await s.call("remember", BROKE)).structuredContent;
  at("2026-12-02T17:00:00Z");
  const next = (await s.call("remember", { ...FIXED, updates: old["id"] })).structuredContent;
  const sent = { updates: next["id"], how: "corrected", occurredOn: "2026-11-18" };
  expect((await s.call("remember", { ...FIXED, ...sent })).structuredContent["reason"]).toBe("duplicate-content");
  const again = (await s.call("remember", { ...FIXED, ...sent, text: "The kiln in the pottery studio was fixed the day it broke: the lower element was replaced." })).structuredContent;
  expect(again["stored"]).toBe(true);
  expect(on(s, String(again["id"]))).toBe("2026-11-18");
});

test("the day is the person's, not UTC's: two evenings apart by midnight there", async () => {
  const s = server("America/Denver");
  at("2026-11-21T04:00:00Z"); // 9 pm on the 20th
  const old = (await s.call("remember", BROKE)).structuredContent;
  at("2026-11-21T06:30:00Z"); // 11:30 pm, the same evening
  const same = (await s.call("remember", { text: "The kiln in the pottery studio broke: the lower element burned out, and the fuse went.", updates: old["id"] })).structuredContent;
  expect(on(s, String(same["id"]))).toBe("2026-11-18");
  at("2026-11-21T07:30:00Z"); // half past midnight, the 21st
  const later = (await s.call("remember", { ...FIXED, updates: same["id"] })).structuredContent;
  expect(on(s, String(later["id"]))).toBeNull();
});
