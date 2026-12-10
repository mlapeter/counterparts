/**
 * P1 (2026-12-10, from the BEAM loss read, OM8): time windows in recall that
 * opened where nothing was asked, or cut what was. Through the MCP `recall`
 * door (facts mode, the only reader of `readTimeAsk`), each with a plain,
 * no-benchmark question beside the bench's shape.
 *
 *   a. a generic noun is no event anchor ("during our chats", "the recent period");
 *   b. a bare clock time is a time of day, not today ("after 9 PM");
 *   c. a range keeps both ends; a list of dates spans them all;
 *   d. in "how long after / between" a time is a landmark, not a fence;
 *   e. a window that leaves almost nothing ranks normally, its own matches first.
 *
 * Hermetic: every test makes its own temp store and removes it.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { McpServer } from "../src/adapters/mcp/index.js";
import type { ToolResult } from "../src/adapters/mcp/index.js";
import { Counterpart } from "../src/core/counterpart.js";
import { OPEN_START, readTimeAsk } from "../src/core/recall/index.js";
import { findable } from "./store-fixture.js";

const ZONE = "America/Los_Angeles";
/** 2026-10-03, 15:00 local (a Saturday). */
const NOW = Date.parse("2026-10-03T22:00:00Z");
const SESSION = "aaaaaaaa-1111-2222-3333-444444444444";
const clock = { now: NOW, zone: ZONE };

let dir: string;
const open: Counterpart[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-p1-"));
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
  open.push(c);
  return c;
}

const FILLER = [
  "Ran the morning loop around the reservoir before breakfast.",
  "The tax filing deadline moved to October this year.",
  "The garage door opener needs a new battery soon.",
  "The neighbour's cat sits on the fence every evening.",
  "The library closes early on Sundays now.",
];

function seed(c: Counterpart): void {
  for (const body of FILLER) c.store.put({ type: "memory", kind: "fact", body });
}

function server(c: Counterpart): McpServer {
  return new McpServer({ counterpart: c, session: SESSION, scope: "/scope/one", registryDir: join(dir, "store"), now: () => NOW });
}

async function facts(s: McpServer, question: string): Promise<{ answer: string; ids: string[] }> {
  const r: ToolResult = await s.call("recall", { question, mode: "facts" });
  const b = r.structuredContent;
  return { answer: String(b["answer"]), ids: (b["ids"] as string[] | undefined) ?? [] };
}

const timeLine = (answer: string): string => answer.split("\n").find((l) => l.startsWith("time:")) ?? "";

describe("a. a generic noun is no event anchor", () => {
  test("the reader: our chats, the recent period, the upcoming things, the past few months; a real event still anchors", () => {
    for (const q of [
      "Can you walk me through the order in which I brought up different safety features during our chats, in order?",
      "what did we decide during our chats about the budget?",
      "How many interviews have I secured for executive producer roles during the recent period?",
      "how my preparations have developed around the upcoming opportunities and challenges I've been discussing",
      "what came up during our conversations",
    ]) {
      expect(readTimeAsk(q, clock)?.anchor ?? null).toBeNull();
    }
    // A stretch the months reader knows, once it is not taken for an event.
    expect(readTimeAsk("what did we discuss during the past few months?", clock)?.said).toEqual({ from: "2026-07-03", to: "2026-10-03" });
    expect(readTimeAsk("what happened during the release?", clock)?.anchor).toEqual({ kind: "event", phrase: "release" });
    expect(readTimeAsk("around the cut-over what did we decide?", clock)?.anchor).toEqual({ kind: "event", phrase: "cut-over" });
  });

  test("through the tool: \"during our chats\" filters nothing, though a memory names chats", async () => {
    const c = brain();
    seed(c);
    const ids = [
      c.store.put({ type: "memory", kind: "fact", body: "Zqsneaker grip on wet floors mattered most to Mike.", occurredOn: "2026-03-02" }),
      c.store.put({ type: "memory", kind: "fact", body: "Zqsneaker heel padding for the long walks to work.", occurredOn: "2026-05-14" }),
      c.store.put({ type: "memory", kind: "fact", body: "Zqsneaker reflective strips for running after dark.", occurredOn: "2026-08-20" }),
    ];
    // On master this was the anchor: "chats" found it, and the window sat on its day.
    c.store.put({ type: "memory", kind: "fact", body: "Our weekly chats moved to Friday afternoons.", occurredOn: "2026-06-30" });
    const s = server(c);
    for (const q of ["Which zqsneaker features did I bring up during our chats?", "what zqsneaker things did we settle during our conversations?"]) {
      const got = await facts(s, q);
      expect(timeLine(got.answer)).toBe("");
      for (const id of ids) expect(got.ids).toContain(id);
    }
  });
});

describe("b. a bare clock time names no day", () => {
  test("the reader: no window for a clock alone; a clock with a day keeps both", () => {
    expect(readTimeAsk("what did I decide after 9 PM?", clock)).toBeNull();
    expect(readTimeAsk("How many days passed between the 3 PM meeting and when I moved the client call from 11 AM to 4 PM?", clock)).toBeNull();
    const yesterday = readTimeAsk("what did I do yesterday at 3pm?", clock);
    expect(yesterday?.said).toEqual({ from: "2026-10-02", to: "2026-10-02" });
    expect(yesterday?.clock).toEqual({ from: "2026-10-02 14:00", to: "2026-10-02 16:00" });
    expect(readTimeAsk("the deploy this morning", clock)?.clock).toEqual({ from: "2026-10-03 05:00", to: "2026-10-03 11:59" });
  });

  test("through the tool: \"what did I decide after 9 PM?\" finds the evening decisions of other days", async () => {
    const c = brain();
    seed(c);
    const a = c.store.put({ type: "memory", kind: "fact", body: "Decided after 9 PM to zqstop answering work email in the evenings.", occurredOn: "2026-09-12" });
    const b = c.store.put({ type: "memory", kind: "fact", body: "Late one night I decided the zqstop rule covers Slack too.", occurredOn: "2026-09-20" });
    const s = server(c);
    const got = await facts(s, "what did I decide about zqstop after 9 PM?");
    // Master read it as today 20:00-22:00 and cut both.
    expect(timeLine(got.answer)).toBe("");
    expect(got.ids).toContain(a);
    expect(got.ids).toContain(b);
  });
});
