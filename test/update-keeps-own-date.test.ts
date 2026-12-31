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
import { recordSession } from "../src/adapters/sessions.js";
import { CODEX_HOST } from "../src/adapters/hosts.js";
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

function server(timeZone = "UTC", dir = "store", session = "sess_own_date"): McpServer {
  const s = openServer({ dir: join(root, dir), registryDir: join(root, dir), snapshotsDir: join(root, "snaps"), session, scope: "/proj/kiln", now: () => clock, storeNow: () => clock, timeZone });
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
  `This is a later update, so the earlier memory's date (${was}) was not carried over. If it does have a date, send it again with updates: this memory's id, how: "corrected" and occurredOn: "${was}", or the day it did happen.`;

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
      const on = async (day: string): Promise<{ matched: unknown; lines: string[] }> => {
        const r = (await s.call("recall", { mode: "facts", question: `what happened to the pottery studio kiln on ${day}?` })).structuredContent;
        return { matched: r["matched"], lines: String(r["answer"]).split("\n") };
      };
      const then = await on("2026-11-18");
      expect(then.matched).toBe(1);
      const first = then.lines.findIndex((l) => l.startsWith("1. "));
      expect(then.lines[first]).toContain(next.id);
      expect(then.lines.slice(first).find((l) => l.startsWith(`   earlier: "Kiln broke"`))).toContain(old.id);
      // And it is that day that finds it: a day nothing happened on finds nothing.
      expect((await on("2026-11-19")).matched).toBe(0);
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
      await write(s, { text: "The pottery studio sale in the hall went well: eleven bowls sold.", title: "Pottery studio sale went well", updates: plan.id, status: "done" });
      expect(wake()).not.toContain(due.id);
      expect(outright()).toEqual([]);
    });

    test("a detail added late to an earlier visit doesn't settle the next one's reminder, unless the write says it was done", async () => {
      const VISIT = { text: "The dentist appointment went fine: a cleaning, no cavities.", title: "Dentist appointment went fine", occurredOn: "2026-11-10", saidBy: "owner", status: "done" };
      const run = async (dir: string, more: Payload): Promise<boolean[]> => {
        const s = server("UTC", dir);
        const c = s.counterpart;
        c.store.setMeta(WAKE_SHAPE_KEY, "on");
        at("2026-11-12T15:00:00Z");
        const visit = await write(s, VISIT);
        at("2026-12-01T15:00:00Z");
        const due = await write(s, { text: "Dentist appointment on Monday 14 December at nine, for the crown.", title: "Dentist appointment", eventDate: "2026-12-14", remind: "plain", saidBy: "owner", status: "planned" });
        const seen = async (): Promise<boolean[]> => [
          c.wake(20_000, { date: "2026-12-14" }, { scope: "/proj/kiln" }).text.includes(`[${due.id}]`),
          c.plainDueToday({ at: "2026-12-14", scope: "/proj/kiln" }).some((r) => r.memoryId === due.id),
          String((await s.call("recall", { mode: "facts", question: "what is due today?" })).structuredContent["answer"]).includes(due.id),
        ];
        at("2026-12-13T19:00:00Z");
        const once = await write(s, { text: "The dentist appointment went fine: a cleaning, no cavities; the insurance paid for all of it.", updates: visit.id, ...more });
        at("2026-12-14T08:00:00Z");
        const first = await seen();
        // A second detail, on the undated one: still that earlier visit.
        if (first[0] === true) {
          await write(s, { text: "The dentist appointment went fine: a cleaning, no cavities; the insurance paid all but ten dollars.", updates: once.id });
          expect(await seen()).toEqual(first);
        }
        return first;
      };
      expect(await run("bare", {})).toEqual([true, true, true]);
      expect(await run("status", { status: "done" })).toEqual([false, false, false]);
      expect(await run("date", { occurredOn: "2026-12-13" })).toEqual([false, false, false]);
    });

    test("a `done` sent for this time stands through a fix of its words: the reminder stays settled", async () => {
      const s = server();
      s.counterpart.store.setMeta(WAKE_SHAPE_KEY, "on");
      at("2026-11-12T15:00:00Z");
      const visit = await write(s, { text: "The dentist appointment went fine: a cleaning, no cavities.", title: "Dentist appointment went fine", occurredOn: "2026-11-10", saidBy: "owner", status: "done" });
      at("2026-12-01T15:00:00Z");
      const due = await write(s, { text: "Dentist appointment on Monday 14 December at nine, for the crown.", title: "Dentist appointment", eventDate: "2026-12-14", remind: "plain", saidBy: "owner", status: "planned" });
      const listed = (): boolean => s.counterpart.wake(20_000, { date: "2026-12-14" }, { scope: "/proj/kiln" }).text.includes(due.id);
      at("2026-12-14T17:00:00Z");
      expect(listed()).toBe(true);
      const done = await write(s, { text: "The dentist appointment went fine: the crown is on.", updates: visit.id, status: "done" });
      expect(listed()).toBe(false);
      await write(s, { text: "The dentist appointment went fine: Rosa put the crown on.", updates: done.id, how: "corrected" });
      expect(listed()).toBe(false);
    });

    test("a date taken off (\"none\") leaves a carried `done` settling nothing; a `done` sent for this time still does", async () => {
      const s = server();
      const c = s.counterpart;
      const V = { text: "The dentist appointment went fine: a cleaning, no cavities.", title: "Dentist appointment went fine" };
      at("2026-11-12T15:00:00Z");
      const visit = await write(s, { ...V, occurredOn: "2026-11-10", saidBy: "owner", status: "done" });
      at("2026-12-01T15:00:00Z");
      const due = await write(s, { text: "Dentist appointment on Tuesday 15 December at nine, for the crown.", title: "Dentist appointment", eventDate: "2026-12-15", remind: "plain", saidBy: "owner", status: "planned" });
      const state = (): boolean[] => [
        c.plainDueToday({ at: "2026-12-15", scope: "/proj/kiln" }).some((r) => r.memoryId === due.id),
        c.comingUp({ scope: "/proj/kiln" }).today.some((r) => r.id === due.id),
      ];
      // The day before: the same words with the date taken off, then other words, each with no status.
      at("2026-12-14T17:00:00Z");
      const same = await write(s, { ...V, updates: visit.id, occurredOn: "none" });
      const other = await write(s, { text: "The dentist appointment went fine: a cleaning, and Rosa found no cavities.", updates: same.id, occurredOn: "none" });
      expect([same.id, other.id].map((id) => [c.store.row(id)?.occurred_on, c.store.row(id)?.status])).toEqual([[null, "done"], [null, "done"]]);
      at("2026-12-15T09:00:00Z");
      expect(state()).toEqual([true, true]);
      // Tomorrow's visit, said done.
      at("2026-12-15T17:00:00Z");
      await write(s, { text: "The dentist appointment went fine: the crown is on.", updates: other.id, status: "done" });
      expect(state()).toEqual([false, false]);
    });

    test("recall still says when the earlier one happened, after one later detail and after two", async () => {
      const s = server();
      for (const text of ["Ana grows tomatoes on the balcony.", "The library card runs out in spring.", "Ben prefers the early train.", "The bike has a slow puncture.", "The piano was tuned by Lena."]) await write(s, { text });
      const lines = async (): Promise<string[]> => String((await s.call("recall", { mode: "facts", question: "When was Mia's birthday party?" })).structuredContent["answer"]).split("\n");
      at("2026-11-09T15:00:00Z");
      const party = await write(s, { text: "Mia's birthday party was at the climbing hall, twelve kids came.", title: "Mia's birthday party", occurredOn: "2026-11-08", status: "done" });
      at("2026-11-09T17:00:00Z");
      const same = await write(s, { text: "Mia's birthday party was at the climbing hall, thirteen kids came.", title: "Mia's birthday party", updates: party.id });
      // The same date on both: the memory's own line says it.
      expect((await lines()).find((l) => l.includes("earlier:"))).toBe(`   earlier: "Mia's birthday party" (learned 11-09), changed 11-09 · ${party.id}`);
      at("2026-12-02T15:00:00Z");
      const cake = await write(s, { text: "Mia's birthday party was at the climbing hall; the cake was lemon and thirteen kids came.", title: "Mia's birthday party", updates: same.id });
      const told = `(happened Sun 11-08, learned 11-09)`;
      expect(await lines()).toContain(`   earlier: "Mia's birthday party" ${told}, changed 12-02 · ${same.id}`);
      at("2026-12-04T15:00:00Z");
      await write(s, { text: "Mia's birthday party was at the climbing hall; the cake was lemon, baked by Priya.", title: "Mia's birthday party", updates: cake.id });
      const twice = await lines();
      expect(twice).toContain(`   earlier: "Mia's birthday party" (learned 12-02), changed 12-04 · ${cake.id}`);
      expect(twice).toContain(`   earlier: "Mia's birthday party" ${told} · ${same.id}`);
      // One that only corrects an undated one has no `earlier:` of its own, and still says it.
      await write(s, { text: "Mia's birthday party was at the climbing hall; the cake was lemon, baked by Lena.", title: "Mia's birthday party", updates: String(/mem_\w+/.exec(twice.find((l) => l.startsWith("1. ")) ?? "")), how: "corrected" });
      expect(await lines()).toContain(`   earlier: "Mia's birthday party" ${told} · ${same.id}`);
    });

    test("the reply's way to send the date works: the same words, that memory's id, how corrected and a date; sent twice it is a repeat", async () => {
      const s = server();
      const raw = async (entry: Payload): Promise<Payload> => {
        if (door === "remember") return (await s.call("remember", entry)).structuredContent;
        const { text, ...rest } = entry;
        return ((await s.call("session_end", { memories: [{ content: text, ...rest }] })).structuredContent["outcomes"] as Payload[])[0] as Payload;
      };
      const old = await write(s, BROKE);
      at("2026-12-02T17:00:00Z");
      const next = await write(s, { ...FIXED, updates: old.id });
      const sent = { ...FIXED, updates: next.id, how: "corrected", occurredOn: "2026-11-18" };
      // Not a change of date, or not of a memory it names: a repeat, as ever.
      for (const same of [FIXED, { ...FIXED, occurredOn: "2026-11-18" }, { ...FIXED, updates: next.id }, { ...FIXED, updates: next.id, occurredOn: "none" }, { ...FIXED, updates: old.id, occurredOn: "none" }]) expect((await raw(same))["reason"]).toBe("duplicate-content");
      const again = await write(s, sent);
      expect(on(s, again.id)).toBe("2026-11-18");
      expect((again.reply["facts"] as Payload)["occurredOnNotCarried"]).toBeUndefined();
      expect((await raw(sent))["reason"]).toBe("duplicate-content");
      // Another day, then none, then the first again: each is a change from what stands.
      const moved = await write(s, { ...FIXED, updates: again.id, how: "corrected", occurredOn: "2026-12-01" });
      expect(on(s, moved.id)).toBe("2026-12-01");
      const none = await write(s, { ...FIXED, updates: moved.id, occurredOn: "none" });
      expect(on(s, none.id)).toBeNull();
      expect((none.reply["ended"] as Payload[]).map((e) => e["note"])).toEqual([
        `When it happened (2026-12-01) was not carried over. To keep it, send it again with updates: this memory's id, how: "corrected" and occurredOn: "2026-12-01".`,
      ]);
      // Naming an earlier version instead would leave two that hold.
      expect((await raw({ ...FIXED, updates: moved.id, how: "corrected", occurredOn: "2026-11-30" }))["reason"]).toBe("duplicate-content");
      const back = await write(s, { ...FIXED, updates: none.id, how: "corrected", occurredOn: "2026-12-01" });
      expect(on(s, back.id)).toBe("2026-12-01");
      expect((await raw({ ...FIXED, updates: none.id, how: "corrected", occurredOn: "2026-12-01" }))["reason"]).toBe("duplicate-content");
    });
  });
}

test("a reader app's same words with another date stay a repeat", async () => {
  const s = server();
  const old = (await s.call("remember", BROKE)).structuredContent;
  at("2026-12-02T17:00:00Z");
  const reader = openServer({ dir: join(root, "store"), registryDir: join(root, "store"), snapshotsDir: join(root, "snaps"), session: "sess_reader", scope: "/proj/kiln", host: CODEX_HOST, now: () => clock, storeNow: () => clock, timeZone: "UTC" });
  open.push(reader);
  const got = (await reader.call("remember", { ...BROKE, updates: old["id"], occurredOn: "2026-12-01" })).structuredContent;
  expect([got["stored"], got["reason"]]).toEqual([false, "duplicate-content"]);
  expect(on(s, String(old["id"]))).toBe("2026-11-18");
});

test("a night's merge keeps where the date is: recall still says when", async () => {
  const s = server();
  for (const text of ["Ana grows tomatoes on the balcony.", "The library card runs out in spring.", "Ben prefers the early train."]) await s.call("remember", { text });
  const say = async (entry: Payload): Promise<string> => String((await s.call("remember", entry)).structuredContent["id"]);
  at("2026-11-09T15:00:00Z");
  const party = await say({ text: "Mia's birthday party was at the climbing hall, twelve kids came.", title: "Mia's birthday party", occurredOn: "2026-11-08", status: "done", about: "owner" });
  const cake = await say({ text: "At Mia's birthday party in the climbing hall Priya brought the cake.", status: "done", about: "owner" });
  at("2026-12-02T15:00:00Z");
  const detail = await say({ text: "Mia's birthday party was at the climbing hall; the cake was lemon.", updates: party, about: "owner" });
  at("2026-12-03T09:00:00Z");
  const begun = s.counterpart.dreams.begin({ session: "sess_night", scope: "/proj/kiln" });
  if (!begun.ok) throw new Error(begun.reason);
  const out = s.counterpart.dreams.propose({ dream: begun.bundle.dream, session: "sess_night", changes: [{ action: "merge", ids: [detail, cake], title: "Mia's birthday party", text: "Mia's birthday party at the climbing hall: a lemon cake that Priya brought." }] });
  if (!out.ok) throw new Error(out.reason);
  expect(out.results.map((r) => r.ok)).toEqual([true]);
  const merged = String((out.results[0] as { id?: string }).id);
  const answer = String((await s.call("recall", { mode: "facts", question: "When was Mia's birthday party?" })).structuredContent["answer"]);
  expect(answer.split("\n").find((l) => l.startsWith("1. "))).toContain(merged);
  expect(answer).toContain(`   earlier: "Mia's birthday party" (happened Sun 11-08, learned 11-09) · ${party}`);
});

test("a write-up the next morning is of the day it writes up: the same day keeps the date, a later one doesn't", async () => {
  const s = server();
  const c = s.counterpart;
  const runner = server("UTC", "store", "sess_runner"); // another session writes them up
  const old = String((await s.call("remember", BROKE)).structuredContent["id"]); // told on the 20th
  // A session on `day` that talked and ended unwritten, then written up the next morning.
  const writtenUp = async (session: string, day: string, next: string, memories: Payload[]): Promise<Payload[]> => {
    at(`${day}T18:00:00Z`);
    recordSession(join(root, "store"), { sessionId: session, scope: "/proj/kiln", phase: "start", at: clock });
    const turns: { role: "user" | "assistant"; text: string }[] = [];
    for (let i = 0; i < 6; i++) {
      at(`${day}T18:${String(10 + i * 8)}:00Z`);
      turns.push({ role: "user", text: `${session} ${String(i)}: the kiln in the studio needs its lower element looked at before the next firing.` }, { role: "assistant", text: `(${session} ${String(i)}) understood.` });
      c.captureSpans({ session, scope: "/proj/kiln", turns: [...turns] });
    }
    expect(c.episodeAsk(session, { turns: 9, bytes: 6_000 }).asked).toBe(true);
    c.boundary({ session, scope: "/proj/kiln", kind: "stop" });
    c.boundary({ session, scope: "/proj/kiln", kind: "session-end" });
    recordSession(join(root, "store"), { sessionId: session, scope: "/proj/kiln", phase: "end", at: clock });
    at(`${next}T14:00:00Z`);
    recordSession(join(root, "store"), { sessionId: "sess_runner", scope: "/proj/kiln", phase: "start", at: clock, mayWriteUp: [session] });
    const fetched = (await runner.call("session_end", { writeUp: session })).structuredContent;
    expect([fetched["reason"], fetched["part"]]).toEqual(["part", 1]);
    return (await runner.call("session_end", { writeUp: session, part: 1, memories })).structuredContent["outcomes"] as Payload[];
  };
  const [detail] = await writtenUp("sess_the_same_day", "2026-11-20", "2026-11-21", [{ content: "The kiln in the pottery studio broke: the lower element burned out mid-firing.", updates: old }]);
  const kept = String(detail?.["id"]);
  expect(on(s, kept)).toBe("2026-11-18");
  // And the other way: that write-up is of the 20th, so a detail told awake on the 21st is a later one.
  const awake = (await s.call("remember", { text: "The kiln in the pottery studio broke: the lower element burned out, and Sam smelled it.", updates: kept })).structuredContent;
  expect(awake["reason"]).toBe("minted");
  expect((awake["facts"] as Payload)["occurredOnNotCarried"]).toBe("2026-11-18");
  const words = { content: "The kiln in the pottery studio is fixed: Sam put a new element in.", title: "Kiln fixed" };
  const [later] = await writtenUp("sess_a_later_day", "2026-12-02", "2026-12-03", [{ ...words, updates: kept }]);
  expect(on(s, String(later?.["id"]))).toBeNull();
  expect((later?.["facts"] as Payload)["occurredOnNotCarried"]).toBe("2026-11-18");
  // The same words with the day it did happen land through this door too, and a resend is a repeat.
  const dated = { ...words, updates: String(later?.["id"]), how: "corrected", occurredOn: "2026-12-01" };
  const [first] = await writtenUp("sess_the_way_back", "2026-12-04", "2026-12-05", [dated]);
  expect(on(s, String(first?.["id"]))).toBe("2026-12-01");
  const [resent] = await writtenUp("sess_sent_again", "2026-12-06", "2026-12-07", [dated]);
  expect(resent?.["reason"]).toBe("duplicate-content");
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
