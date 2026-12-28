/**
 * S1 (2026-11-30): a night field's entry keys are stated somewhere its writer
 * reads. Trim PR 2 (#822) published the night writers' list and object fields
 * bare, leaving the keys to the prompts' prose, and two prompts named none:
 * on 0.4.0 the page writer's `setDown` reached the engine on 1 of 6 writes.
 *
 * THE GUARD, mechanical: for every array or object field the night's tools
 * take (`self_page`, `reflect`, the tagging child's `dream`), either the
 * published schema gives each entry's shape, on every host, or every key of
 * the field's whole shape (`tools.ts#NIGHT_FIELD_SHAPES`) appears in the text
 * that field's writer is handed: its launch prompt and what its tools answer
 * before it writes, built by a real night (`runNight`, a seat whose children
 * call the memory's MCP server as a night child does). A prompt edit that
 * drops a key fails here; so does a field added bare with no prompt naming
 * its keys.
 *
 * Hermetic: a fresh temp data dir, removed after; placeholder prose only.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { runNight } from "../src/adapters/claude-code/index.js";
import type { NightAnswer } from "../src/adapters/claude-code/index.js";
import { McpServer, openServer } from "../src/adapters/mcp/index.js";
import type { SpawnPlan } from "../src/adapters/spawn.js";
import type { ToolResult } from "../src/adapters/mcp/index.js";
import { NIGHT_FIELD_SHAPES, toolDefinitions } from "../src/adapters/mcp/tools.js";
import { CLAUDE_AI_HOST, DESKTOP_HOST } from "../src/adapters/hosts.js";
import { Counterpart } from "../src/core/counterpart.js";
import type { Seat, SeatAsk } from "../src/core/counterpart.js";
import { pageWriterNight } from "../src/core/self/index.js";

type Schema = Record<string, unknown>;
const SESSION = "s-night-shapes";
const DAY_MS = 86_400_000;
let root: string;
let dir: string;
/** What each night writer was handed, by tool: its launch prompt and its tools' answers before it writes. */
const read: Record<"self_page" | "reflect" | "dream", string> = { self_page: "", reflect: "", dream: "" };
/** The same, as a claude.ai chat that runs the night itself is handed it (HN1): no night child, no tagging. */
const hosted: Record<"self_page" | "reflect" | "dream", string> = { self_page: "", reflect: "", dream: "" };

const sc = (r: ToolResult): Record<string, unknown> => r.structuredContent;
const open = (at: () => number): Counterpart => Counterpart.open({ dir, identity: { name: "Mike" }, now: at, timeZone: "UTC" });

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "counterparts-night-shapes-"));
  dir = join(root, "store");
  const now = Date.parse("2026-11-08T07:00:00Z");
  const at = (): number => now;
  const c = open(() => now - DAY_MS);
  try {
    c.revisePage("## Core\n\nI say what I do not know before I guess.\n\n## Lately\n\nLately the work has been the kiln logs.", { reason: "a first page", by: "owner" });
    const day = c.store.livedDay();
    c.store.put({ type: "memory", kind: "self", body: "I say what I do not know before I guess; Mike asked for it.", salience: { relevance: 0.8, emotional: 0.4, predictive: 0.8 }, physics: { birthDay: day, lastUsedDay: day } });
    c.store.put({ type: "memory", kind: "fact", body: "A placeholder thing noticed yesterday, at the zqbench.", learnedOn: pageWriterNight(c.store).about });
    c.store.put({ type: "memory", kind: "fact", body: "Mike glazed six bowls with the zqceladon and fired them on Tuesday.", learnedOn: pageWriterNight(c.store).about });
  } finally {
    c.close();
  }
  const seat: Seat<NightAnswer> = {
    name: "test",
    async answer(ask: SeatAsk) {
      const c = open(at);
      try {
        const s = new McpServer({ counterpart: c, session: ask.session, scope: ask.scope, registryDir: dir, env: { COUNTERPARTS_NIGHT_CHILD: ask.act, COUNTERPARTS_NIGHT_RUN: ask.run } });
        if (ask.act === "writer") {
          const w = sc(await s.call("dream", { phase: "writer", session: SESSION }));
          // Its instructions: the launch prompt, the block it reads and how to answer.
          read.self_page += [ask.prompt, w["read"], w["how"]].join("\n");
        } else if (ask.act === "reflection") {
          const b = sc(await s.call("reflect", { phase: "begin", session: SESSION }));
          // Its instructions: the launch prompt and begin's \`how\` (the bundle is data, not instructions).
          read.reflect += [ask.prompt, b["how"]].join("\n");
        } else if (ask.act === "tags") {
          const t = sc(await s.call("dream", { phase: "tags", session: SESSION }));
          read.dream += [ask.prompt, t["read"], t["how"]].join("\n");
        }
      } finally {
        c.close();
      }
      return { refused: null, started: true, code: 0, timedOut: false, error: null, ms: 1 };
    },
  };
  await runNight({ open: () => open(at), config: { dataDir: dir }, now: at, run: "nrn_night_shapes", session: SESSION, scope: "/proj", kind: { kind: "night" }, seat });

  // A CLAUDE.AI CHAT'S NIGHT (HN1): the day's first chat follows the launch prompt itself, through the same tools.
  // The server is opened each day, as the hosted door opens a tenant's store, so the store's day turns over.
  let clock = Date.parse("2026-11-06T18:00:00Z");
  const chatOn = (): McpServer =>
    openServer({ dir: join(root, "store-claude-ai"), host: CLAUDE_AI_HOST, env: {}, lifecycle: { spawner: (_plan: SpawnPlan) => ({ pid: 4242 }) }, manifestVersion: () => null, now: () => clock, storeNow: () => clock });
  for (const texts of [["Wren and I fixed the cold frame lid together."], ["The rain barrel overflows toward the shed.", "Wren talks plans through out loud first."]]) {
    const chat = chatOn();
    try {
      const day = String(sc(await chat.call("wake", {}))["session"]);
      for (const text of texts) await chat.call("remember", { session: day, text });
    } finally {
      chat.counterpart.close();
    }
    clock += DAY_MS;
  }
  const chat = chatOn();
  try {
    const night = String(sc(await chat.call("wake", { night: true }))["session"]);
    const launched = sc(await chat.call("dream", { phase: "launch", session: night }));
    const w = sc(await chat.call("dream", { phase: "writer", session: night }));
    hosted.self_page = [launched["prompt"], launched["how"], w["read"], w["how"]].join("\n");
    await chat.call("self_page", { body: "## Core\n\nI say what I do not know before I guess.", reason: "day's end", session: night, ifVersion: w["ifVersion"] });
    const begun = sc(await chat.call("dream", { phase: "begin", session: night }));
    await chat.call("dream", { phase: "journal", session: night, dream: begun["dream"], title: "The cold frame", text: "I dreamed the cold frame lid would not close." });
    const b = sc(await chat.call("reflect", { phase: "begin", session: night, dream: begun["dream"] }));
    hosted.reflect = [launched["prompt"], b["how"]].join("\n");
  } finally {
    chat.counterpart.close();
  }
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

const props = (s: unknown): Record<string, Schema> => ((s as Schema | undefined)?.["properties"] ?? {}) as Record<string, Schema>;
/** Shaped: an object with its properties, an array whose items are typed; and every list or object inside it, the same. */
function shaped(s: Schema | undefined): boolean {
  if (s === undefined) return false;
  if (s["type"] === "array") {
    const items = s["items"] as Schema | undefined;
    return items !== undefined && (items["type"] !== "object" && items["type"] !== "array" ? true : shaped(items));
  }
  if (s["type"] === "object") return s["properties"] !== undefined && Object.values(props(s)).every((p) => (p["type"] === "array" || p["type"] === "object" ? shaped(p) : true));
  return true;
}
/** Every key a field's whole shape names, nested ones too, each with the field or key it sits under. */
function keysOf(s: Schema, parent: string): [string, string, string[]][] {
  const node = s["type"] === "array" ? (s["items"] as Schema) : s;
  const here = Object.keys(props(node));
  return Object.entries(props(node)).flatMap(([k, v]): [string, string, string[]][] => [[k, parent, here], ...(v["type"] === "array" || v["type"] === "object" ? keysOf(v, k) : [])]);
}
/**
 * A key NAMED AS A KEY, not as a word, and where its own field is spoken of:
 * on a line that names the field (or that the key itself heads, as
 * "  filings (at most 3): …" heads the beliefs block), the key quoted
 * (\`key\`, "key"), followed by a colon, as its field's dotted path
 * (page.text), as a token in a { … } group, or in a comma list beside two
 * more of its entry's keys ("id, core, emotion, strength, carried_by"). "why"
 * in a sentence is not \`why\` the key, and claims' "text:" is not share's.
 */
function named(text: string, key: string, siblings: readonly string[], parent: string): boolean {
  const k = key.replace(/[^A-Za-z0-9_]/g, "");
  const tok = (x: string): string => `(?<![A-Za-z0-9_])${x}(?![A-Za-z0-9_])`;
  const listed = (seg: string, x: string): boolean => new RegExp(`(?:^|[\\s(—:])${x}(?:\\s*\\([^)]*\\)|\\s+0-1)?\\s*,|,\\s*${x}(?=[\\s,.)]|$)`).test(seg);
  for (const line of text.split("\n")) {
    if (!new RegExp(tok(parent)).test(line) && !new RegExp(`^\\s*-?\\s*\`?${k}\`?\\s*[(:]`).test(line)) continue;
    if (new RegExp(`[\`"']${k}[\`"']|${tok(k)}\\??\\s*:|${tok(parent)}\\.${k}(?![A-Za-z0-9_])`).test(line)) return true;
    for (const group of line.match(/\{[^{}]*\}/g) ?? []) if (new RegExp(`(?:^\\{|[\\s,])\\s*${k}\\??\\s*(?=[,}:])`).test(group)) return true;
    for (const seg of line.split(/\.\s/)) {
      if (listed(seg, k) && siblings.filter((x) => x !== key && listed(seg, x.replace(/[^A-Za-z0-9_]/g, ""))).length >= 2) return true;
    }
  }
  return false;
}

describe("S1: a night field's entry keys are stated where its writer reads", () => {
  test("the night ran its writers, and each was handed something to read", () => {
    expect(read.self_page).toContain("setDown");
    expect(read.reflect).toContain("page.setDown");
    expect(read.dream).toContain("tagged");
  });

  for (const [label, host] of [["Claude Code", false], ["Desktop", DESKTOP_HOST], ["claude.ai", CLAUDE_AI_HOST]] as const) {
    test(`${label}: every night list or object field is shaped, or its writer's prompt names each of its keys`, () => {
      const defs = toolDefinitions(host) as Schema[];
      const missing: string[] = [];
      for (const [tool, fields] of Object.entries(NIGHT_FIELD_SHAPES) as ["self_page" | "reflect" | "dream", Record<string, Schema>][]) {
        const published = props(defs.find((d) => d["name"] === tool)?.["inputSchema"]);
        for (const [field, whole] of Object.entries(fields)) {
          const p = published[field];
          if (p === undefined) continue; // not served on this host (claude.ai's tagging fields)
          if (shaped(p)) continue;
          const absent = keysOf(whole, field).filter(([k, parent, siblings]) => !named(read[tool], k, siblings, parent)).map(([k]) => k);
          if (absent.length > 0) missing.push(`${tool}.${field}: ${absent.join(", ")}`);
        }
      }
      expect(missing).toEqual([]);
    });
  }

  test("claude.ai's own night (a chat following the launch prompt): every bare field's keys are named in what that chat is handed", () => {
    expect(hosted.self_page).toContain("setDown");
    expect(hosted.reflect).toContain("page.setDown");
    const defs = toolDefinitions(CLAUDE_AI_HOST) as Schema[];
    const missing: string[] = [];
    for (const tool of ["self_page", "reflect"] as const) {
      const published = props(defs.find((d) => d["name"] === tool)?.["inputSchema"]);
      for (const [field, whole] of Object.entries(NIGHT_FIELD_SHAPES[tool])) {
        const p = published[field];
        if (p === undefined || shaped(p)) continue;
        const absent = keysOf(whole, field).filter(([k, parent, siblings]) => !named(hosted[tool], k, siblings, parent)).map(([k]) => k);
        if (absent.length > 0) missing.push(`${tool}.${field}: ${absent.join(", ")}`);
      }
    }
    expect(missing).toEqual([]);
  });

  test("every array or object field the night's tools publish is listed in NIGHT_FIELD_SHAPES (a new one is checked too)", () => {
    for (const tool of ["self_page", "reflect"] as const) {
      const published = props((toolDefinitions(false) as Schema[]).find((d) => d["name"] === tool)?.["inputSchema"]);
      for (const [field, p] of Object.entries(published)) {
        if ((p["type"] === "array" || p["type"] === "object") && !shaped(p)) expect(`${tool}.${field} ${String(NIGHT_FIELD_SHAPES[tool][field] !== undefined)}`).toBe(`${tool}.${field} true`);
      }
    }
  });

  test("the page writer's setDown and claims, and the reflection's page, carry their shapes: no prompt names their keys", () => {
    for (const host of [false, DESKTOP_HOST, CLAUDE_AI_HOST] as const) {
      const defs = toolDefinitions(host) as Schema[];
      const input = (n: string): Record<string, Schema> => props(defs.find((d) => d["name"] === n)?.["inputSchema"]);
      expect(Object.keys(props(input("self_page")["setDown"]?.["items"])).sort()).toEqual(["line", "onRequest", "skill", "why"]);
      expect(Object.keys(props(input("self_page")["claims"]?.["items"])).sort()).toEqual(["cites", "text"]);
      const page = props(input("reflect")["page"]);
      expect(Object.keys(props(page["setDown"]?.["items"])).sort()).toEqual(["line", "onRequest", "skill", "why"]);
      expect(Object.keys(props(page["claims"]?.["items"])).sort()).toEqual(["cites", "text"]);
    }
  });

});
