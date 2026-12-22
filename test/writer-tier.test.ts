/**
 * THE WRITER TIER (P2, 2026-12-17; `src/adapters/mcp/writer-tier.ts`).
 *
 * - `standard` (and absent, and any unknown word) serves every host's list
 *   exactly as before, through the function and through the `tools/list` door.
 * - `small` appends the writer's checklist on Claude Code and Codex only;
 *   Desktop's chat and claude.ai (hosted) keep their words, even when the
 *   server was told `small`.
 * - The registry is never mutated; the settle hints carry one line on a small
 *   tier's host and are byte for byte the core's otherwise.
 * - The configuration reads `writer.tier` leniently and quietly; the stdio
 *   entry point's `--writer-tier` beats it.
 *
 * Hermetic: a temp store per test.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { loadConfig, readWriterTier, writerTierOption } from "../src/adapters/config.js";
import { CLAUDE_AI_HOST, CODEX_HOST, DEFAULT_HOST, DESKTOP_HOST } from "../src/adapters/hosts.js";
import { launchOptions } from "../src/adapters/mcp/bin/serve.js";
import { encodeMessage, openServer, serveStdio } from "../src/adapters/mcp/index.js";
import type { McpServer, Response, ToolResult } from "../src/adapters/mcp/index.js";
import { TOOLS, renderDescription, toolDefinitions } from "../src/adapters/mcp/tools.js";
import { withTranscripts } from "../src/adapters/mcp/transcripts.js";
import {
  SMALL_CHAPTER_TEXT_NOTE,
  SMALL_CHAPTER_TITLE_NOTE,
  SMALL_HINT_NOTE,
  SMALL_HOW_NOTE,
  SMALL_WRITER_CHECKLIST,
  smallHint,
  smallWriterSpec,
  withWriterTier,
} from "../src/adapters/mcp/writer-tier.js";
import { NEIGHBOURS_HINT } from "../src/core/reconsolidation.js";
import type { Store } from "../src/core/store/index.js";

const ENV = "COUNTERPARTS_DATA_DIR";
const SESSION = "sess_writer_tier";
const HOSTS = [DEFAULT_HOST, CODEX_HOST, DESKTOP_HOST, CLAUDE_AI_HOST, "some-other-host"] as const;

let dir: string;
let priorEnv: string | undefined;
const open: { close(): void }[] = [];

beforeEach(() => {
  priorEnv = process.env[ENV];
  dir = mkdtempSync(join(tmpdir(), "counterparts-writer-tier-"));
  process.env[ENV] = dir;
});

afterEach(() => {
  for (const c of open.splice(0)) {
    try {
      c.close();
    } catch {
      /* already closed */
    }
  }
  if (priorEnv === undefined) delete process.env[ENV];
  else process.env[ENV] = priorEnv;
  rmSync(dir, { recursive: true, force: true });
});

function server(opts: Parameters<typeof openServer>[0] = {}): McpServer {
  // Each server its own store under the test's temp dir.
  const s = openServer({ dir: mkdtempSync(join(dir, "store-")), session: SESSION, scope: "/scope/one", env: {}, ...opts });
  open.push(s.counterpart);
  return s;
}

function rpc(id: number, method: string, params?: Record<string, unknown>): string {
  return encodeMessage({ jsonrpc: "2.0", id, method, ...(params === undefined ? {} : { params }) } as never);
}

/** tools/list through the real stdio pump, after an initialize as `client`. */
async function listed(s: McpServer, client = "claude-code"): Promise<Record<string, unknown>[]> {
  const out: Response[] = [];
  const input = (async function* () {
    yield rpc(1, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: client, version: "1" } });
    yield rpc(2, "tools/list");
  })();
  await serveStdio(s, input, {
    write: (chunk) => {
      for (const line of chunk.trim().split("\n")) out.push(JSON.parse(line) as Response);
    },
  });
  const list = out.find((r) => (r as { id?: unknown }).id === 2) as unknown as { result: { tools: Record<string, unknown>[] } };
  return list.result.tools;
}

function described(tools: readonly Record<string, unknown>[], name: string): string {
  return String(tools.find((t) => t["name"] === name)?.["description"]);
}

function prop(tools: readonly Record<string, unknown>[], name: string, ...path: string[]): string {
  let at = (tools.find((t) => t["name"] === name)?.["inputSchema"] ?? {}) as Record<string, unknown>;
  for (const key of path) at = ((at["properties"] as Record<string, unknown>)?.[key] ?? (at as Record<string, unknown>)[key]) as Record<string, unknown>;
  return String(at["description"]);
}

describe("the configuration's writer tier", () => {
  test("only small is kept; absent, standard, an unknown word or another shape reads as standard, quietly, the file still loaded", () => {
    expect(readWriterTier({ tier: "small" })).toBe("small");
    expect(readWriterTier({ tier: "  Small " })).toBe("small");
    for (const junk of [undefined, null, "small", ["small"], {}, { tier: "standard" }, { tier: "tiny" }, { tier: 1 }, { tier: null }]) {
      expect(readWriterTier(junk)).toBe("standard");
    }
    const small = loadConfig({ dataDir: "/x", writer: { tier: "small" } });
    expect(small.ok).toBe(true);
    expect(small.config.writer).toEqual({ tier: "small" });
    expect(writerTierOption(small.config)).toEqual({ writerTier: "small" });
    for (const writer of [{ tier: "standard" }, { tier: "smol" }, "small", 7, null]) {
      const read = loadConfig({ dataDir: "/x", writer });
      expect([read.ok, read.reason, read.config.observer, read.config.writer, read.config.dataDir]).toEqual([true, "loaded", undefined, undefined, "/x"]);
      expect(writerTierOption(read.config)).toEqual({});
    }
    expect(loadConfig({ dataDir: "/x" }).config.writer).toBeUndefined();
  });

  test("the stdio entry point's --writer-tier is read the same way, and absent is absent", () => {
    expect(launchOptions(["--writer-tier", "small"], {}).writerTier).toBe("small");
    expect(launchOptions(["--writer-tier", "standard"], {}).writerTier).toBe("standard");
    expect(launchOptions(["--writer-tier", "huge"], {}).writerTier).toBe("standard");
    expect("writerTier" in launchOptions([], {})).toBe(false);
  });
});

describe("standard is today's list, byte for byte", () => {
  test("the standard shape is the identity on every host, with and without transcripts; small is the identity off Claude Code and Codex", () => {
    for (const host of HOSTS) {
      const plain = JSON.stringify(toolDefinitions(host));
      expect(JSON.stringify(toolDefinitions(host, withWriterTier("standard", host)))).toBe(plain);
      const tr = JSON.stringify(toolDefinitions(host, withTranscripts));
      const std = withWriterTier("standard", host);
      expect(JSON.stringify(toolDefinitions(host, (s) => std(withTranscripts(s))))).toBe(tr);
      if (host !== DEFAULT_HOST && host !== CODEX_HOST) {
        expect(JSON.stringify(toolDefinitions(host, withWriterTier("small", host)))).toBe(plain);
      }
    }
  });

  test("through tools/list: no tier, and a server told standard, serve the registry's list on Claude Code and Codex", async () => {
    for (const host of [DEFAULT_HOST, CODEX_HOST]) {
      for (const opts of [{}, { writerTier: "standard" as const }]) {
        const tools = await listed(server({ host, ...opts }));
        expect(JSON.stringify(tools)).toBe(JSON.stringify(toolDefinitions(host)));
      }
    }
  });

  test("a small server whose client turns out to be Desktop's chat, and a claude.ai server, serve their lists unchanged", async () => {
    const desktop = await listed(server({ writerTier: "small" }), "claude-ai");
    expect(JSON.stringify(desktop)).toBe(JSON.stringify(toolDefinitions(DESKTOP_HOST)));
    const ai = await listed(server({ writerTier: "small", host: CLAUDE_AI_HOST }), "claude-ai");
    expect(JSON.stringify(ai)).toBe(JSON.stringify(toolDefinitions(CLAUDE_AI_HOST)));
  });
});

describe("small appends one block on Claude Code and Codex", () => {
  test("remember and session_end end with the checklist after their own words; how and the chapter fields carry their notes; nothing else moves", async () => {
    const before = JSON.stringify(TOOLS);
    for (const host of [DEFAULT_HOST, CODEX_HOST]) {
      const small = await listed(server({ host, writerTier: "small" }));
      const std = toolDefinitions(host);
      for (const name of ["remember", "session_end"]) {
        expect(described(small, name)).toBe(`${described(std, name)}\n\n${SMALL_WRITER_CHECKLIST}`);
      }
      expect(prop(small, "remember", "how")).toBe(`${prop(std, "remember", "how")}${SMALL_HOW_NOTE}`);
      expect(prop(small, "session_end", "memories", "items", "how")).toBe(`${prop(std, "session_end", "memories", "items", "how")}${SMALL_HOW_NOTE}`);
      expect(prop(small, "chapter", "title")).toBe(`${prop(std, "chapter", "title")}${SMALL_CHAPTER_TITLE_NOTE}`);
      expect(prop(small, "chapter", "text")).toBe(`${prop(std, "chapter", "text")}${SMALL_CHAPTER_TEXT_NOTE}`);
      expect(described(small, "chapter")).toBe(described(std, "chapter"));
      for (const t of std) {
        if (["remember", "session_end", "chapter"].includes(String(t["name"]))) continue;
        expect(JSON.stringify(small.find((x) => x["name"] === t["name"]))).toBe(JSON.stringify(t));
      }
    }
    // The shared registry, and the properties other lists spread, were not touched.
    expect(JSON.stringify(TOOLS)).toBe(before);
  });

  test("the checklist says each rule once, in general words", () => {
    for (const rule of [
      'a "never" or "not"',
      "even inside a request",
      "One fact per memory",
      "one line naming the fact",
      "(earlier 2)",
      "the day it means, from the day it was said",
      "no such word, no date",
      "not when you were told",
      '"prefers …"',
      "a line in the chapter",
    ]) {
      expect(SMALL_WRITER_CHECKLIST.split(rule).length - 1).toBe(1);
    }
  });
});

/**
 * THE SMALL TIER'S LENGTHS, RECORDED (the second set of pins beside
 * `description-cut.test.ts`'s): each description whole inside the 2,048
 * cut. When a number moves, update it; the diff is the record.
 */
describe("the small tier's lengths", () => {
  test("each small description is pinned and fits the 2,048-character cut", () => {
    const lengths = Object.fromEntries(
      TOOLS.map((t) => smallWriterSpec(t)).filter((s, i) => s !== TOOLS[i]).map((s) => [s.name, renderDescription(s).length]),
    );
    // remember 1,227 + 812, session_end 1,022 + 812 (the checklist and its blank line); chapter's description is unchanged.
    expect(lengths).toEqual({ remember: 2039, session_end: 1834, chapter: 531 });
    for (const n of Object.values(lengths)) expect(n).toBeLessThanOrEqual(2_048);
  });
});

describe("the settle hints", () => {
  test("the small note rides only a small tier on Claude Code or Codex", () => {
    expect(smallHint(NEIGHBOURS_HINT, "small", DEFAULT_HOST)).toBe(`${NEIGHBOURS_HINT}${SMALL_HINT_NOTE}`);
    expect(smallHint(NEIGHBOURS_HINT, "small", CODEX_HOST)).toBe(`${NEIGHBOURS_HINT}${SMALL_HINT_NOTE}`);
    for (const host of [DESKTOP_HOST, CLAUDE_AI_HOST, "some-other-host"]) expect(smallHint(NEIGHBOURS_HINT, "small", host)).toBe(NEIGHBOURS_HINT);
    for (const host of HOSTS) expect(smallHint(NEIGHBOURS_HINT, "standard", host)).toBe(NEIGHBOURS_HINT);
  });

  /** A store a few lived days in, so a new memory is not born on day 0. */
  function aged(store: Store): void {
    for (const d of ["2026-09-01", "2026-09-02", "2026-09-03", "2026-09-04"]) store.advanceClock(d);
  }
  function put(store: Store, body: string): string {
    const day = store.livedDay();
    return store.put({ type: "memory", kind: "fact", body, salience: { relevance: 0.6, emotional: 0.2, predictive: 0.6 }, physics: { birthDay: day, lastUsedDay: day } });
  }

  test("through remember: a small server's neighboursHint carries the note; a standard one's is the core's, exactly", async () => {
    const hintOf = async (tier: "small" | "standard"): Promise<unknown> => {
      const s = server({ writerTier: tier });
      aged(s.counterpart.store);
      put(s.counterpart.store, "The Pine building office has a rooftop garden and a small library.");
      put(s.counterpart.store, "The Pine building office rooftop garden is closed in winter.");
      const r: ToolResult = await s.call("remember", { text: "The Pine building office rooftop garden now opens in winter too." });
      return r.structuredContent["neighboursHint"];
    };
    expect(await hintOf("small")).toBe(`${NEIGHBOURS_HINT}${SMALL_HINT_NOTE}`);
    expect(await hintOf("standard")).toBe(NEIGHBOURS_HINT);
  });
});
