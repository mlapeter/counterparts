/**
 * THE WAKE'S LANES DO WHAT THEY WERE MEANT FOR (2026-10-01, lane 8).
 *
 * Craft is this directory's work, composed at delivery for the directory the
 * session opens in; Nearby is what is personal. Every memory here is invented
 * for the test.
 *
 * Hermetic: every test makes its own temp directory and removes it. The clock
 * is pinned and the zone is UTC.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Counterpart } from "../src/core/counterpart.js";
import {
  FRAMING,
  SELF_TUNABLES,
  WORK_HERE_HEADING,
  WORK_OVERFLOW_EVENT,
  excerptOf,
  isWorkMemory,
  readSentinel,
  rotateWork,
} from "../src/core/self/index.js";
import type { AboutMark } from "../src/core/store/index.js";
import type { Kind } from "../src/core/types.js";
import { stopAsk } from "../src/adapters/claude-code/hooks.js";
import { McpServer, desktopWriteUpAsk } from "../src/adapters/mcp/server.js";
import { wakeArrivalFindings } from "../src/adapters/claude-code/doctor.js";
import { renderDescription, toolSpec } from "../src/adapters/mcp/tools.js";
import { recordSession } from "../src/adapters/sessions.js";

const ZONE = "UTC";
const NOW = Date.UTC(2026, 9, 1, 15, 0);
const BUDGET = 9_000;

let root: string;
let storeDir: string;
let WORKSHOP: string;
let LIBRARY: string;
const open: { close(): void }[] = [];

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "counterparts-wake-lanes-")));
  storeDir = join(root, "store");
  WORKSHOP = join(root, "workshop");
  LIBRARY = join(root, "library");
  mkdirSync(WORKSHOP, { recursive: true });
  mkdirSync(LIBRARY, { recursive: true });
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

function counterpart(tunables?: Record<string, unknown>): Counterpart {
  const c = Counterpart.open({
    dir: storeDir,
    now: () => NOW,
    timeZone: ZONE,
    ...(tunables === undefined ? {} : { selfTunables: tunables }),
  });
  open.push(c);
  return c;
}

function put(
  c: Counterpart,
  body: string,
  opts: { kind?: Kind; about?: AboutMark; scope?: string; title?: string; born?: number; meta?: Record<string, unknown> } = {},
): string {
  return c.store.put({
    type: "memory",
    kind: opts.kind ?? "fact",
    body,
    salience: { relevance: 0.9, emotional: 0.8, predictive: 0.8 },
    ...(opts.title === undefined ? {} : { title: opts.title }),
    ...(opts.about === undefined ? {} : { about: opts.about, aboutBy: "writer" as const }),
    ...(opts.scope === undefined ? {} : { origin: { scope: opts.scope } }),
    ...(opts.meta === undefined ? {} : { meta: opts.meta }),
    ...(opts.born === undefined ? {} : { physics: { birthDay: opts.born, lastUsedDay: opts.born } }),
  });
}

function wake(c: Counterpart, scope: string, budget = BUDGET): string {
  c.rebrief({ budgetBytes: budget, at: "2026-10-01" });
  return c.wake(budget, { date: "2026-10-01" }, { scope, session: "s-reader", exportsFrom: () => true }).text;
}

/** The lines under one heading, up to the next blank line. */
function under(text: string, heading: string): string[] {
  const lines = text.split("\n");
  const at = lines.indexOf(heading);
  if (at < 0) return [];
  const out: string[] = [];
  for (let i = at + 1; i < lines.length && (lines[i] ?? "").length > 0; i++) out.push(lines[i] as string);
  return out;
}

describe("what is work (self/work.ts#isWorkMemory)", () => {
  const base = { originScope: "/w", journal: false } as const;
  test("marked: work is work, any kind; the personal marks are not", () => {
    for (const kind of ["fact", "skill", "self", "person", "entity", "place"] as Kind[]) {
      expect(isWorkMemory({ ...base, about: "work", kind })).toBe(true);
    }
    for (const about of ["me", "us", "owner", "world"]) {
      expect(isWorkMemory({ ...base, about, kind: "fact" })).toBe(false);
      expect(isWorkMemory({ ...base, about, kind: "skill" })).toBe(false);
    }
  });

  test("unmarked: by kind — a skill is work; a fact, entity or place is work when it has a directory", () => {
    expect(isWorkMemory({ ...base, about: null, kind: "skill" })).toBe(true);
    expect(isWorkMemory({ about: null, kind: "skill", originScope: null, journal: false })).toBe(true);
    for (const kind of ["fact", "entity", "place"] as Kind[]) {
      expect(isWorkMemory({ ...base, about: null, kind })).toBe(true);
      expect(isWorkMemory({ about: null, kind, originScope: null, journal: false })).toBe(false);
      expect(isWorkMemory({ about: null, kind, originScope: "  ", journal: false })).toBe(false);
    }
    expect(isWorkMemory({ ...base, about: null, kind: "self" })).toBe(false);
    expect(isWorkMemory({ ...base, about: null, kind: "person" })).toBe(false);
  });

  test("a name scope is not a directory: an unmarked Desktop chat fact stays personal (review of #313)", () => {
    expect(isWorkMemory({ about: null, kind: "fact", originScope: "claude-desktop:", journal: false })).toBe(false);
    expect(isWorkMemory({ about: null, kind: "fact", originScope: "claude-desktop:proj", journal: false })).toBe(false);
    expect(isWorkMemory({ about: null, kind: "fact", originScope: "relative/dir", journal: false })).toBe(false);
    expect(isWorkMemory({ about: null, kind: "fact", originScope: "C:\\work\\proj", journal: false })).toBe(true);
    // A skill is how a job is done wherever it was written; marked work is work.
    expect(isWorkMemory({ about: null, kind: "skill", originScope: "claude-desktop:", journal: false })).toBe(true);
  });

  test("an unmarked person or self memory is personal wherever it was written", () => {
    for (const kind of ["person", "self"] as Kind[]) {
      expect(isWorkMemory({ about: null, kind, originScope: "/w", journal: false })).toBe(false);
    }
  });

  test("a journal copy is never work, whatever its mark", () => {
    expect(isWorkMemory({ ...base, about: "work", kind: "self", journal: true })).toBe(false);
  });
});

describe("Nearby is personal; work waits for its directory", () => {
  test("a work-marked memory and an unmarked fact from a directory leave Nearby; the personal ones stay", () => {
    const c = counterpart({ HINTS_IN_WAKE: true });
    put(c, "Dana's sister is moving to the coast in the spring.", { kind: "person", scope: WORKSHOP });
    put(c, "Lunch by the window was the best part of the week.", { scope: "claude-desktop:" });
    const work = put(c, "The parser rejects a trailing comma in the config file.", { about: "work", scope: WORKSHOP });
    const unmarked = put(c, "The build cache lives under the project's tmp folder.", { scope: WORKSHOP });
    const skill = put(c, "I run the narrow test file before the whole suite.", { kind: "skill" });
    put(c, "Dana likes a short answer first and the reasons after.", { about: "owner", scope: WORKSHOP });
    put(c, "The ferry stops running at nine in winter.");
    const text = wake(c, LIBRARY);
    const nearby = under(text, FRAMING.hints).join("\n");
    expect(nearby).toContain("Dana likes a short answer first");
    expect(nearby).toContain("The ferry stops running at nine");
    expect(nearby).toContain("sister is moving to the coast");
    expect(nearby).toContain("Lunch by the window");
    // Not in any lane. The "Today, elsewhere" line may name the workshop's
    // work as what was done there (2026-10-20, an experiment) — never its body.
    const lanes = text.split("\n").filter((l) => !l.startsWith("Today, elsewhere: ")).join("\n");
    for (const id of [work, unmarked]) expect(lanes).not.toContain(id);
    expect(lanes).not.toContain("trailing comma");
    expect(lanes).not.toContain("build cache");
    // An unmarked skill is craft, and craft travels (2026-10-21,
    // `PROJECTS_TRAVEL`): a work line in any folder, never Nearby.
    expect(nearby).not.toContain("narrow test file");
    expect(under(text, WORK_HERE_HEADING).join("\n")).toContain(skill);
    // The stored bundle has no craft lane any more: it is composed per directory.
    expect(text).not.toContain(FRAMING.craft);
    expect(readSentinel(text).intact).toBe(true);
  });

  test("the switch off is the lanes as they were: skill above the warm floor is craft, a fact is Nearby", () => {
    // And the craft lane in the wake, as it was before 2026-10-16 (`CRAFT_IN_WAKE`).
    const c = counterpart({ CRAFT_AT_DELIVERY: false, CRAFT_IN_WAKE: true, HINTS_IN_WAKE: true });
    put(c, "The build cache lives under the project's tmp folder.", { scope: WORKSHOP, about: "work" });
    put(c, "I run the narrow test file before the whole suite.", { kind: "skill" });
    const text = wake(c, WORKSHOP);
    expect(under(text, FRAMING.craft).join("\n")).toContain("narrow test file");
    expect(under(text, FRAMING.hints).join("\n")).toContain("build cache");
    expect(text).not.toContain(WORK_HERE_HEADING);
  });
});

describe("the craft lane, composed at delivery for the session's directory", () => {
  test("a session in the workshop gets the workshop's work; one in the library does not", () => {
    const c = counterpart();
    const w1 = put(c, "The parser rejects a trailing comma in the config file.", { about: "work", scope: WORKSHOP, title: "Trailing commas" });
    const w2 = put(c, "I run the narrow test file before the whole suite.", { kind: "skill", scope: WORKSHOP });
    const lib = put(c, "The catalogue sorts by the second word of a title.", { about: "work", scope: LIBRARY });
    const here = wake(c, WORKSHOP);
    const lines = under(here, WORK_HERE_HEADING);
    expect(lines.length).toBe(2);
    expect(lines.join("\n")).toContain(w1);
    expect(lines.join("\n")).toContain(w2);
    // Not as work here; "Today, elsewhere" may name it as the library's (2026-10-20).
    const elsewhere = (t: string): string => t.split("\n").filter((l) => !l.startsWith("Today, elsewhere: ")).join("\n");
    expect(elsewhere(here)).not.toContain(lib);
    // Title, an excerpt, and the id the recall tool expands.
    expect(lines.find((l) => l.includes(w1))).toMatch(/^- (?:20\d\d-\d\d-\d\d|[A-Z][a-z]{2} \d{1,2}) · Trailing commas — The parser rejects .*\(mem_[0-9a-f]+\)$/);
    const there = wake(c, LIBRARY);
    expect(under(there, WORK_HERE_HEADING)).toEqual([expect.stringContaining(lib)]);
    expect(elsewhere(there)).not.toContain(w1);
  });

  test("newest first, then strength; at most WORK_HERE_MAX lines", () => {
    const c = counterpart();
    const ids: string[] = [];
    for (let i = 0; i < SELF_TUNABLES.WORK_HERE_MAX + 2; i++) {
      ids.push(put(c, `Workshop finding number ${String(i)}: the jig needs a shim on the left.`, { about: "work", scope: WORKSHOP, born: i }));
    }
    const lines = under(wake(c, WORKSHOP), WORK_HERE_HEADING);
    expect(lines.length).toBe(SELF_TUNABLES.WORK_HERE_MAX);
    const newestFirst = [...ids].reverse().slice(0, SELF_TUNABLES.WORK_HERE_MAX);
    lines.forEach((l, i) => expect(l).toContain(newestFirst[i] as string));
  });

  test("rotateWork: all of them when they fit; past WORK_HERE_MAX the newest stays and the rest take turns by lived day (2026-10-02)", () => {
    const ranked = ["a", "b", "c", "d", "e", "f", "g", "h"];
    expect(rotateWork(ranked.slice(0, 3), 4, 9)).toEqual(["a", "b", "c"]);
    expect(rotateWork(ranked, 4, 0)).toEqual(["a", "b", "c", "d"]);
    expect(rotateWork(ranked, 4, 1)).toEqual(["a", "e", "f", "g"]);
    // Shown in ranked order, whichever came round.
    expect(rotateWork(ranked, 4, 2)).toEqual(["a", "b", "c", "h"]);
    // Over a week every line has been shown.
    const seen = new Set<string>();
    for (let day = 0; day < 7; day++) for (const l of rotateWork(ranked, 4, day)) seen.add(l);
    expect(seen.size).toBe(ranked.length);
    expect(rotateWork(ranked, 1, 5)).toEqual(["a"]);
    expect(rotateWork(ranked, 0, 5)).toEqual([]);
  });

  test("more work than the wake shows: the lines rotate from one lived day to the next, and one durable row per directory per day says so", () => {
    const c = counterpart();
    const ids: string[] = [];
    for (let i = 0; i < SELF_TUNABLES.WORK_HERE_POOL; i++) {
      ids.push(put(c, `Workshop finding number ${String(i)}: the jig needs a shim on the left.`, { about: "work", scope: WORKSHOP, born: i }));
    }
    const newest = ids[ids.length - 1] as string;
    const first = under(wake(c, WORKSHOP), WORK_HERE_HEADING);
    expect(first.length).toBe(SELF_TUNABLES.WORK_HERE_MAX);
    expect(first[0]).toContain(newest);
    // The same day, the same lines, and still one row.
    expect(under(wake(c, WORKSHOP), WORK_HERE_HEADING)).toEqual(first);
    const rows = (): Record<string, unknown>[] =>
      c.store.eventLog({ name: WORK_OVERFLOW_EVENT, order: "asc" }).map((r) => JSON.parse(r.payload ?? "{}") as Record<string, unknown>);
    expect(rows()).toEqual([
      expect.objectContaining({ scope: WORKSHOP, cause: "cap", found: SELF_TUNABLES.WORK_HERE_POOL, shown: SELF_TUNABLES.WORK_HERE_MAX, max: SELF_TUNABLES.WORK_HERE_MAX }),
    ]);
    // The next lived day: the newest stays first, the others move on.
    c.store.advanceClock("2026-10-02");
    const next = under(wake(c, WORKSHOP), WORK_HERE_HEADING);
    expect(next[0]).toContain(newest);
    expect(next).not.toEqual(first);
    expect(rows().length).toBe(2);
    // A directory with no more than fits writes nothing.
    put(c, "The library's ladder has a loose rung.", { about: "work", scope: LIBRARY });
    wake(c, LIBRARY);
    expect(rows().length).toBe(2);
  });

  test("work lines with no room leave a `room` row, and doctor's Wake line counts it", () => {
    const c = counterpart();
    for (let i = 0; i < 4; i++) {
      put(c, `Workshop finding ${String(i)}: ${"the jig needs a shim on the left side, and the fence drifts. ".repeat(2)}`, { about: "work", scope: WORKSHOP, born: i });
    }
    const full = c.wake(BUDGET, { date: "2026-10-01" }, { scope: WORKSHOP, session: "s-reader" });
    wake(c, WORKSHOP);
    const workBytes = new TextEncoder().encode(`${[WORK_HERE_HEADING, ...under(full.text, WORK_HERE_HEADING)].join("\n")}\n\n`).length;
    const squeezed = c.wake(full.bytes - workBytes + 10, { date: "2026-10-01" }, { scope: WORKSHOP, session: "s-reader" });
    const shown = under(squeezed.text, WORK_HERE_HEADING).length;
    expect(shown).toBeLessThan(4);
    const row = c.store.eventLog({ name: WORK_OVERFLOW_EVENT }).map((r) => JSON.parse(r.payload ?? "{}") as Record<string, unknown>)[0];
    expect(row).toMatchObject({ cause: "room", found: 4, shown });
    const line = wakeArrivalFindings(c.store)[0];
    expect(line?.severity).toBe("green");
    expect(line?.detail).toContain(`"Work here" lines that did not fit, in 1 directory-day`);
  });

  test("not a thread, not a reminder, not a journal copy, not settled over — and never shown twice", () => {
    const c = counterpart();
    const shown = put(c, "The glue sets in twenty minutes at room temperature.", { about: "work", scope: WORKSHOP });
    const open = put(c, "Which clamp fits the long board is still an open question.", { about: "work", scope: WORKSHOP, meta: { unresolved: true } });
    const copy = put(c, "Chapter copy: a long day at the bench.", { about: "work", scope: WORKSHOP, kind: "self", meta: { episodeId: "epi_000000000001" } });
    // The retired confidential mark (2026-10-21) leaves a work memory in the lane like any other.
    const secret = put(c, "The supplier's account terms are private.", { about: "work", scope: WORKSHOP, meta: { confidential: true } });
    const text = wake(c, WORKSHOP);
    const lines = under(text, WORK_HERE_HEADING);
    expect(lines.length).toBe(2);
    expect(lines.join("\n")).toContain(shown);
    expect(lines.join("\n")).toContain(secret);
    // The unresolved work memory is a thread, shown store-wide, once.
    expect(under(text, FRAMING.threads).join("\n")).toContain("Which clamp fits");
    expect(text.split(open).length - 1).toBeLessThanOrEqual(1);
    expect(text).not.toContain(copy);
    // No id anywhere in the bundle twice.
    const ids = text.match(/mem_[0-9a-f]{12}/g) ?? [];
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("it sits above Last here and the handoff, and gives way to them", () => {
    const c = counterpart();
    for (let i = 0; i < 4; i++) {
      put(c, `Workshop finding ${String(i)}: ${"the jig needs a shim on the left side, and the fence drifts. ".repeat(2)}`, { about: "work", scope: WORKSHOP, born: i });
    }
    c.writeHandoff("The cabinet doors are hung; the drawers still need runners.", { scope: WORKSHOP, session: "s-writer-0000" });
    const text = wake(c, WORKSHOP);
    const work = text.indexOf(WORK_HERE_HEADING);
    const handoff = text.indexOf("Where this folder stands");
    expect(work).toBeGreaterThan(0);
    expect(handoff).toBeGreaterThan(work);
    // A ceiling with room for the handoff and not for the work: the handoff stays.
    const full = c.wake(BUDGET, { date: "2026-10-01" }, { scope: WORKSHOP, session: "s-reader" });
    const workBytes = new TextEncoder().encode(`${[WORK_HERE_HEADING, ...under(full.text, WORK_HERE_HEADING)].join("\n")}\n\n`).length;
    // +45: the squeezed wake, at another ceiling, is the published bundle,
    // whose preface says "(composed at the last boundary)" — 32 bytes the
    // assembled one at the full ceiling leaves out (the short preface, 2026-10-16).
    const tight = full.bytes - workBytes + 45;
    const squeezed = c.wake(tight, { date: "2026-10-01" }, { scope: WORKSHOP, session: "s-reader" });
    expect(squeezed.bytes).toBeLessThanOrEqual(tight);
    expect(squeezed.text).toContain("Where this folder stands");
    expect(under(squeezed.text, WORK_HERE_HEADING).length).toBeLessThan(4);
    expect(readSentinel(squeezed.text).intact).toBe(true);
  });

  test("the boundary reserves the work lines' room, once there is work in a directory sessions open in", () => {
    const c = counterpart();
    const before = c.rebrief({ budgetBytes: BUDGET, at: "2026-10-01" }).composeBudget ?? 0;
    put(c, "The parser rejects a trailing comma in the config file.", { about: "work", scope: WORKSHOP });
    c.captureSpans({ session: "s-writer-0000", scope: WORKSHOP, turns: [{ role: "user", text: "the drawers, then the doors" }] });
    const after = c.rebrief({ budgetBytes: BUDGET, at: "2026-10-01" }).composeBudget ?? 0;
    expect(after).toBeLessThan(before);
    expect(before - after).toBeLessThanOrEqual(BUDGET / 8);
  });
});

describe("the chapter tool takes an `about` mark, carried to the chapter's memory copy (item 2)", () => {
  const S = "d1d2d3d4-0000-4000-8000-00000000000d";

  function server(c: Counterpart, scope: string): McpServer {
    recordSession(storeDir, { sessionId: S, scope, phase: "start", at: NOW });
    return new McpServer({ counterpart: c, session: S, scope, registryDir: storeDir, now: () => NOW });
  }

  function copyOf(c: Counterpart, episodeId: string): { id: string; about: string | null; by: string | null } {
    const ids = c.store.list({ type: "memory", archived: false, originRef: episodeId });
    expect(ids.length).toBe(1);
    const row = c.store.row(ids[0] as string);
    return { id: ids[0] as string, about: row?.about ?? null, by: row?.about_by ?? null };
  }

  test("work keeps the copy home; a later chapter's me replaces it at once and carries it into another directory's wake", async () => {
    const c = counterpart();
    const mcp = server(c, WORKSHOP);
    const first = await mcp.call("chapter", { session: S, title: "Hanging the cabinet doors", text: "I hung the cabinet doors and set the hinges by eye.", about: "work" });
    const out = first.structuredContent as Record<string, unknown>;
    expect(out["stored"]).toBe(true);
    expect(out["about"]).toBe("work");
    const epi = out["episodeId"] as string;
    c.ingestEpisode({ sessionId: S });
    expect(copyOf(c, epi)).toMatchObject({ about: "work", by: "writer" });
    expect(wake(c, LIBRARY)).not.toContain("A chapter about me from");

    const second = await mcp.call("chapter", { session: S, text: "Then I noticed I had been enjoying the quiet of the work.", about: "me" });
    expect((second.structuredContent as Record<string, unknown>)["about"]).toBe("me");
    // On the live copy at once, before any regrowth.
    expect(copyOf(c, epi).about).toBe("me");
    // Regrown with the second chapter's words, the copy keeps the mark.
    c.ingestEpisode({ sessionId: S });
    expect(copyOf(c, epi)).toMatchObject({ about: "me", by: "writer" });
    expect(wake(c, LIBRARY)).toContain("A chapter about me from");
  });

  test("a reflection's mark on the copy survives the copy regrowing", async () => {
    const c = counterpart();
    const mcp = server(c, WORKSHOP);
    const r = await mcp.call("chapter", { session: S, title: "Sanding", text: "I sanded the drawer fronts down to the grain." });
    const epi = (r.structuredContent as Record<string, unknown>)["episodeId"] as string;
    c.ingestEpisode({ sessionId: S });
    expect(copyOf(c, epi).about).toBeNull();
    c.store.setAbout(copyOf(c, epi).id, "us", { by: "reflection" });
    await mcp.call("chapter", { session: S, text: "And then we talked about what the shop is for." });
    c.ingestEpisode({ sessionId: S });
    expect(copyOf(c, epi)).toMatchObject({ about: "us", by: "reflection" });
  });

  test("a mark outside the five is refused before anything is written", async () => {
    const c = counterpart();
    const mcp = server(c, WORKSHOP);
    const r = await mcp.call("chapter", { session: S, text: "I hung the cabinet doors and set the hinges by eye.", about: "building" });
    expect(r.isError).toBe(true);
    expect((r.structuredContent as Record<string, unknown>)["reason"]).toBe("about-malformed");
    expect(c.store.list({ type: "episode" })).toEqual([]);
  });

  test("the about field asks for owner or us on anything personal", () => {
    const about = (toolSpec("remember")?.inputSchema as { properties: Record<string, { description: string }> }).properties["about"];
    // Shortened in trim PR 2, verbatim on both write tools (the design's §6: about decides what crosses folders).
    expect(about?.description).toContain("Mark anything personal owner or us so it reaches every folder");
    expect(about?.description).not.toContain("Leave it out when unsure");
  });

  test("the tool asks for it", () => {
    const about = (toolSpec("chapter")?.inputSchema as { properties: Record<string, { description: string; enum: string[] }> }).properties["about"];
    expect(about?.enum).toEqual(["me", "us", "owner", "work", "world"]);
    // Shortened in trim PR 2.
    expect(about?.description).toContain("Please set it: me, us or owner carries the chapter to other folders; work stays here.");
  });
});

describe("the `unresolved` flag: set by note and session_end, closed by updates (item 3)", () => {
  const S = "e1e2e3e4-0000-4000-8000-00000000000e";

  function server(c: Counterpart): McpServer {
    recordSession(storeDir, { sessionId: S, scope: WORKSHOP, phase: "start", at: NOW });
    return new McpServer({ counterpart: c, session: S, scope: WORKSHOP, registryDir: storeDir, now: () => NOW });
  }

  const flagged = (c: Counterpart, id: string): boolean => c.store.readProse(id).meta["unresolved"] === true;
  // Read in the folder the thread was written in: another folder's work is not in its Still open (O2).
  const stillOpen = (c: Counterpart, dir: string = WORKSHOP): string => under(wake(c, dir), FRAMING.threads).join("\n");

  test("note sets it; the thread is under Still open; updates with unresolved: false closes it", async () => {
    const c = counterpart();
    const mcp = server(c);
    const r = await mcp.call("remember", { text: "I promised to send Dana the cut list for the bookshelf by Friday.", unresolved: true });
    const id = (r.structuredContent as Record<string, unknown>)["id"] as string;
    expect(flagged(c, id)).toBe(true);
    expect(stillOpen(c)).toContain("the cut list for the bookshelf");

    // A revision that says nothing about the thread leaves it open.
    await mcp.call("remember", { text: "The cut list for the bookshelf needs the shelf depth first.", updates: id, how: "open" });
    expect(flagged(c, id)).toBe(true);

    const done = await mcp.call("remember", { text: "Sent Dana the cut list for the bookshelf on Thursday.", updates: id, unresolved: false, how: "open" });
    expect((done.structuredContent as Record<string, unknown>)["thread"]).toEqual({ closed: id });
    expect(flagged(c, id)).toBe(false);
    expect(stillOpen(c)).not.toContain("the cut list for the bookshelf");
  });

  test("a session_end entry sets it; `unresolved: true` on an update carries the thread to the newer memory", async () => {
    const c = counterpart();
    const mcp = server(c);
    const first = await mcp.call("session_end", { session: S, memories: [{ content: "Which finish to use on the walnut top is still an open question.", unresolved: true }] });
    const id = ((first.structuredContent as Record<string, unknown>)["outcomes"] as Record<string, unknown>[])[0]?.["id"] as string;
    expect(flagged(c, id)).toBe(true);
    const moved = await mcp.call("session_end", {
      session: S,
      memories: [{ content: "The walnut finish is down to oil or shellac; still to choose.", updates: id, how: "open", unresolved: true }],
    });
    const outcome = ((moved.structuredContent as Record<string, unknown>)["outcomes"] as Record<string, unknown>[])[0] ?? {};
    expect(outcome["thread"]).toEqual({ closed: id });
    expect(flagged(c, id)).toBe(false);
    expect(flagged(c, outcome["id"] as string)).toBe(true);
    const open = stillOpen(c);
    expect(open).toContain("oil or shellac");
    expect(open).not.toContain("Which finish to use");
  });

  test("how: changed with the answer settles the old one; the thread goes on until a close (UR1)", async () => {
    const c = counterpart();
    const mcp = server(c);
    const r = await mcp.call("remember", { text: "Whether the shop lease renews in spring is still an open question.", unresolved: true });
    const id = (r.structuredContent as Record<string, unknown>)["id"] as string;
    await mcp.call("remember", { text: "The shop lease renewed for two more years.", updates: id, how: "changed" });
    expect(stillOpen(c)).not.toContain("shop lease renews");
    // A `how: changed` closes nothing (UR1, coordinator's call): the answer carries the thread on.
    expect(stillOpen(c)).toContain("shop lease renewed");
  });

  test("closing passes the revision step's checks first: protected, from any folder (review of #313; the folder check went with the yours/guest split, 2026-10-21)", async () => {
    const openThread = (c: Counterpart, body: string, opts: { scope?: string; meta?: Record<string, unknown>; protect?: boolean } = {}): string =>
      c.store.put({
        type: "memory",
        kind: "fact",
        body,
        salience: { relevance: 0.9, emotional: 0.5, predictive: 0.5 },
        meta: { unresolved: true, ...(opts.meta ?? {}) },
        origin: { scope: opts.scope ?? WORKSHOP },
        ...(opts.protect === true ? { physics: { protected: true } } : {}),
      });
    const close = async (c: Counterpart, id: string, scope = WORKSHOP): Promise<Record<string, unknown> | undefined> =>
      (await c.submitJot({ content: `Answered now: the question in ${id} is settled for good.`, updates: id, unresolved: false }, { session: "s-closer", scope })).thread as
        | Record<string, unknown>
        | undefined;

    const owner = counterpart();
    const guarded = openThread(owner, "Whether the bench gets a vise is an open question the owner protected.", { protect: true });
    expect(await close(owner, guarded)).toEqual({ from: guarded, closed: false, refused: "protected-refuses-revision" });
    expect(flagged(owner, guarded)).toBe(true);
    // One written elsewhere closes too.
    const elsewhere = openThread(owner, "Whether the library extends its hours is an open question.", { scope: LIBRARY });
    expect(await close(owner, elsewhere)).toEqual({ from: elsewhere, closed: true });
    owner.close();

    const guest = Counterpart.open({ dir: storeDir, now: () => NOW, timeZone: ZONE });
    open.push(guest);
    const there = openThread(guest, "Whether the catalogue gets a second shelf is still open.", { scope: LIBRARY });
    expect(await close(guest, there, WORKSHOP)).toEqual({ from: there, closed: true });
    expect(flagged(guest, there)).toBe(false);
    // The retired confidential mark (2026-10-21) refuses nothing.
    const secret = openThread(guest, "Whether the supplier renews the private terms is still open.", { meta: { confidential: true } });
    expect(await close(guest, secret)).toEqual({ from: secret, closed: true });
    const mine = openThread(guest, "Whether the shop opens on Saturdays is still an open question.");
    expect(await close(guest, mine)).toEqual({ from: mine, closed: true });
    expect(flagged(guest, mine)).toBe(false);
  });

  test("the close and the list agree: a thread written in another folder is closed from here and leaves Still open", async () => {
    const c = Counterpart.open({ dir: storeDir, now: () => NOW, timeZone: ZONE });
    open.push(c);
    const there = c.store.put({
      type: "memory",
      kind: "fact",
      body: "Whether the reading room gets a second lamp is still open.",
      salience: { relevance: 0.9, emotional: 0.5, predictive: 0.5 },
      meta: { unresolved: true },
      origin: { scope: LIBRARY },
    });
    expect(stillOpen(c, LIBRARY)).toContain("the reading room gets a second lamp");
    const done = await c.submitJot({ content: "The reading room's second lamp is in and working.", updates: there, unresolved: false }, { session: "s-closer", scope: WORKSHOP });
    expect(done.thread).toEqual({ from: there, closed: true });
    expect(stillOpen(c, LIBRARY)).not.toContain("the reading room gets a second lamp");
  });

  test("the lane is small: at most THREADS_MAX, person-scoped first, oldest first", () => {
    expect(SELF_TUNABLES.THREADS_MAX).toBe(5);
  });
});

describe("the write-up ask says to close what got done (item 4)", () => {
  test("the Stop ask, the Desktop write-up ask and session_end's served description each say it; the field says how", () => {
    const clause = "`updates` anything dated or open now done";
    const ask = stopAsk("123e4567-e89b-12d3-a456-426614174000", 2);
    expect(ask).toContain(clause);
    // The widest it gets: a real UUID and a four-digit chapter, under the 610
    // pin — 474 since 2026-10-10 (01 C1's attention ask; the 10-character
    // margin this held was spent on "what you read, what they said, what happened");
    // 535 on 2026-10-12 (the pronoun rule); 610 on 2026-10-14 (the ratings clause);
    // 720 on 2026-10-22 (what open means, `OPEN_MEANS`); 770 on 2026-10-27 (its
    // settlesWhen invitation, F1); 810 on 2026-12-01 (a new handoff replaces
    // your own; `retireHandoff` is for others'); 900 on 2026-12-06 (the
    // dated-obligation clause, P8 lane W); 970 on 2026-12-15 (a feeling's level, MW1).
    // 1,000 on 2026-12-18 (`lineEnough` beside each score, FR2); 1,070 on 2026-12-21 (what changed since).
    expect(stopAsk("7c973b1c-d40a-47e5-92bb-8cdb1823a06d", 1234).length).toBeLessThanOrEqual(1_070);
    expect(desktopWriteUpAsk("s1")).toContain(clause);
    // Inside the 2,048 characters Claude Code serves of a tool description.
    expect(renderDescription(toolSpec("session_end")!).slice(0, 2_048)).toContain(clause);
    const entry = (toolSpec("session_end")?.inputSchema as { properties: { memories: { items: { properties: Record<string, { description: string }> } } } })
      .properties.memories.items.properties;
    expect(entry["updates"]?.description).toContain('with `eventDate: "none"` or `unresolved: false`');
    const note = (toolSpec("remember")?.inputSchema as { properties: Record<string, { description: string }> }).properties;
    expect(note["updates"]?.description).toContain('with `eventDate: "none"` or `unresolved: false`');
  });
});

describe("excerptOf", () => {
  test("whole when short; cut at a word with an ellipsis when long", () => {
    expect(excerptOf("short and sweet", 60)).toBe("short and sweet");
    const cut = excerptOf("one two three four five six seven eight nine ten", 20);
    expect(cut.endsWith("…")).toBe(true);
    expect(cut.length).toBeLessThanOrEqual(21);
    expect(cut).toBe("one two three four…");
  });
});
