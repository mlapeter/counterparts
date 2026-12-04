/**
 * WK2-LEAK (2026-12-03): the model's copy of a plain reminder said "Plain
 * reminder (they asked to be told)", and claude.ai narrated it back in its own
 * voice: "Three things on your calendar. I'm required to tell you about all of
 * them, even the dentist." The label now says what the line is ("Their
 * reminder"), with no verb about asking, telling or owing, and every due one is
 * still listed.
 *
 *   1. The label, across every beat (day, opens, last-day, late, crossed).
 *   2. Through the door: a claude.ai wake in a temp store with two plain
 *      reminders due today lists both, with no obligation words.
 *
 * Hermetic (CLAUDE.md): a fresh temp directory per test, removed after; no
 * worker is started (a stub spawner); every word is invented.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CLAUDE_AI_HOST } from "../src/adapters/hosts.js";
import { plainContextLine, plainLine } from "../src/adapters/lifecycle.js";
import { openServer } from "../src/adapters/mcp/index.js";
import type { SpawnPlan } from "../src/adapters/spawn.js";
import { serveHttp } from "../src/adapters/remote/http.js";
import type { PlainReminder } from "../src/core/counterpart-types.js";

const OLD = "they asked to be told";
/** Words that read as a duty the model then says out loud. */
const OBLIGATION = /\b(asked|told|tell|must|required|requires|have to|need to|every|all of|don't skip|nothing hidden)\b/i;

/** The label: what precedes the person's own line (`plainLine`), which is theirs to word. */
function labelOf(r: PlainReminder): string {
  const line = plainContextLine(r);
  const body = plainLine(r);
  const at = line.indexOf(body);
  expect(at).toBeGreaterThan(0);
  expect(line.endsWith(`${body} [${r.memoryId}]`)).toBe(true);
  return line.slice(0, at);
}

const base = { memoryId: "mem_aaaaaaaaaaaa", windowKey: "k", eventDate: "2026-09-26", firstDay: "2026-09-26", lastDay: "2026-09-26", what: "Dentist at 3" } as const;
const BEATS: readonly [string, PlainReminder][] = [
  ["day", { ...base, precision: "day", beat: "day" } as PlainReminder],
  ["opens (month)", { ...base, precision: "month", beat: "opens", firstDay: "2026-09-01", lastDay: "2026-09-30" } as PlainReminder],
  ["opens (range)", { ...base, precision: "range", beat: "opens", lastDay: "2026-10-03" } as PlainReminder],
  ["last-day", { ...base, precision: "month", beat: "last-day" } as PlainReminder],
  ["late", { ...base, precision: "day", beat: "day", late: true, lastDay: "2026-09-24" } as PlainReminder],
  ["crossed", { ...base, precision: "day", beat: "day", crossFrom: "garden" } as PlainReminder],
];

describe("1. the label says what the line is, never a duty", () => {
  for (const [name, r] of BEATS) {
    test(name, () => {
      const label = labelOf(r);
      expect(label).toBe("Their reminder — ");
      expect(label).not.toMatch(OBLIGATION);
      expect(plainContextLine(r)).not.toContain(OLD);
    });
  }
});

let root: string;
const closers: (() => unknown)[] = [];
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "counterparts-wk2-leak-")));
});
afterEach(async () => {
  for (const c of closers.splice(0).reverse()) {
    try {
      await c();
    } catch {
      /* already closed */
    }
  }
  rmSync(root, { recursive: true, force: true });
});

let nextId = 1;
async function rpc(url: string, method: string, params?: Record<string, unknown>): Promise<Record<string, unknown>> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, ...(params === undefined ? {} : { params }) }),
  });
  expect(res.status).toBe(200);
  return (await res.json()) as Record<string, unknown>;
}
async function tool(url: string, name: string, args: Record<string, unknown>): Promise<{ text: string; structured: Record<string, unknown> }> {
  const body = await rpc(url, "tools/call", { name, arguments: args });
  const r = body["result"] as { content: { text: string }[]; structuredContent: Record<string, unknown> };
  return { text: r.content[0]?.text ?? "", structured: r.structuredContent };
}

const NOON = new Date("2026-09-26T12:00:00").getTime();

describe("2. through the claude.ai door", () => {
  test("two plain reminders due today: both listed, no obligation words", async () => {
    const s = openServer({
      dir: join(root, "store"),
      host: CLAUDE_AI_HOST,
      env: {},
      lifecycle: { spawner: (_plan: SpawnPlan) => ({ pid: 4242 }) },
      manifestVersion: () => null,
      now: () => NOON,
    });
    closers.push(() => s.counterpart.close());
    const http = await serveHttp({ server: s });
    closers.push(() => http.close());
    await rpc(http.url, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "claude-ai", version: "0.1.0" } });
    const session = String((await tool(http.url, "wake", {})).structured["session"]);
    const dentist = await tool(http.url, "remember", { session, kind: "fact", title: "Dentist", text: "Dentist appointment at 3pm.", eventDate: "2026-09-26", remind: "plain" });
    const seeds = await tool(http.url, "remember", { session, kind: "fact", title: "Seed order", text: "The seed order goes in today.", eventDate: "2026-09-26", remind: "plain" });
    const ids = [dentist, seeds].map((r) => String(r.structured["memoryId"] ?? r.structured["id"]));
    s.counterpart.rebrief({ budgetBytes: 9000, at: "2026-09-26" });

    const text = (await tool(http.url, "wake", {})).text;
    expect(text).toContain("Their reminder — Today: Dentist");
    expect(text).toContain("Their reminder — Today: Seed order");
    for (const id of ids) expect(text).toContain(`[${id}]`);
    expect(text).not.toContain(OLD);
    expect(text).not.toMatch(/required|must (tell|mention|say)|tell (them|you) about (all|every)|every one of|nothing hidden|don't skip/i);
    // Every reminder line's label is the plain one.
    const reminderLines = text.split("\n").filter((l) => l.includes("— Today: "));
    expect(reminderLines.length).toBe(2);
    for (const l of reminderLines) expect(l.slice(0, l.indexOf("— Today: "))).not.toMatch(OBLIGATION);
  });
});
