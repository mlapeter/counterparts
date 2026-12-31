/**
 * UNDER OBSERVER, `recall` READS AND LEAVES NO TRACE (2026-12-31).
 *
 * An observer folder's hooks deliver the wake and offer footnotes ("expand an
 * id with recall"), and until this change the tool then refused: the whole of
 * `recall` stood down. `docs/observer-mode.md` §3 asks for both halves: it
 * reads normally, and it strengthens and deposits nothing.
 *
 * Two kinds of test:
 *
 *   - THE REAL DOOR. The stdio server a Claude Code install launches
 *     (`bin/serve.ts`), fed JSON-RPC on stdin in a real project folder, made an
 *     observer the two ways a folder really is: the environment variable (the
 *     store opens read-only), and the folder's own `observer` setting with no
 *     Claude Code markers (the store opens as a writer and the server applies
 *     the stance itself, so nothing at the store's seam would catch a write).
 *     Then the real hooks close the session. The whole data dir is compared
 *     before and after: every table of every database, every other file.
 *   - IN PROCESS, over the same `tools/call` handler, every handle the tool
 *     has, against a store with something in each list.
 *
 * Every word in here is invented.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { McpServer, openServer } from "../src/adapters/mcp/index.js";
import type { ToolResult } from "../src/adapters/mcp/index.js";
import { OBSERVER_READ_NOTE } from "../src/adapters/mcp/server-words.js";
import { Counterpart } from "../src/core/counterpart.js";

const REPO = join(import.meta.dir, "..");
const CLI = join(REPO, "src", "adapters", "cli", "bin", "counterparts.ts");
const SERVE = join(REPO, "src", "adapters", "mcp", "bin", "serve.ts");
const HOOK = join(REPO, "src", "adapters", "claude-code", "bin", "hook.ts");

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-observer-recall-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

// ── the whole data dir, as one comparable thing ─────────────────────────────

/**
 * Every table of every database under `dir`, row by row, and a hash of every
 * other file: keyed by what it is, so a difference names the table or file.
 * Compared by content, not bytes (a WAL checkpoint moves bytes and no row).
 */
function snapshot(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (path: string, rel: string): void => {
    const stat = statSync(path);
    if (stat.isDirectory()) {
      for (const name of readdirSync(path).sort()) walk(join(path, name), rel === "" ? name : `${rel}/${name}`);
      return;
    }
    if (/-(wal|shm)$/.test(rel)) return;
    if (!rel.endsWith(".sqlite")) {
      out.set(rel, createHash("sha256").update(readFileSync(path)).digest("hex"));
      return;
    }
    const db = new Database(path, { readonly: true });
    try {
      const tables = db.query("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[];
      for (const { name } of tables) {
        let rows: unknown[];
        try {
          rows = db.query(`SELECT * FROM "${name}"`).all();
        } catch {
          continue; // a virtual table whose module this handle lacks: its shadow tables are dumped beside it
        }
        const text = rows.map((r) => JSON.stringify(r, (_k, v: unknown) => (v instanceof Uint8Array ? `0x${Buffer.from(v).toString("hex")}` : v))).sort();
        out.set(`${rel}#${name}`, `${String(rows.length)} rows ${createHash("sha256").update(text.join("\n")).digest("hex")}`);
      }
    } finally {
      db.close();
    }
  };
  walk(dir, "");
  return out;
}

/** What differs between two snapshots, by name: empty when nothing moved. */
function moved(before: Map<string, string>, after: Map<string, string>): string[] {
  const names = new Set([...before.keys(), ...after.keys()]);
  return [...names].filter((n) => before.get(n) !== after.get(n)).sort().map((n) => `${n}: ${before.get(n) ?? "(absent)"} -> ${after.get(n) ?? "(absent)"}`);
}

/** The nth id of a list this test filled. */
const at = (ids: readonly string[], n: number): string => ids[n] as string;

/** How many durable event rows the store holds. */
function eventCount(dir: string): number {
  const db = new Database(join(dir, "counterparts.sqlite"), { readonly: true });
  try {
    return (db.query("SELECT COUNT(*) AS n FROM events").get() as { n: number }).n;
  } finally {
    db.close();
  }
}

/** The use counts of these memories, read straight off the store. */
function usesOf(dir: string, ids: readonly string[]): number[] {
  const c = Counterpart.open({ dir, observer: true });
  try {
    return ids.map((id) => c.store.physicsOf(id).uses);
  } finally {
    c.close();
  }
}

// ── the real door ───────────────────────────────────────────────────────────

const MEMORIES = [
  { title: "Manual for the boiler", text: "The boiler in the green shed wants its pilot relit after any power cut; the brass lever is behind the lower panel." },
  { title: "The ferry timetable", text: "The Thursday ferry to the far quay leaves at 07:40 and the last one back is 18:15, except in fog." },
  { title: "Juniper hedge", text: "The juniper hedge along the north wall was cut back hard in spring and should be left alone until autumn." },
] as const;

interface World {
  readonly dir: string;
  readonly config: string;
  /** The same store, as an observer: what a folder's `COUNTERPARTS_CONFIG` names beside `COUNTERPARTS_OBSERVER=1`. */
  readonly observerConfig: string;
  readonly project: string;
  readonly home: string;
  readonly ids: string[];
}

function env(w: { home: string }, extra: Record<string, string> = {}): Record<string, string> {
  // The transpiler cache is off: bun keeps it under HOME, and a process still
  // writing it when `afterEach` removes the root would put the directory back.
  return { PATH: "/usr/bin:/bin", HOME: w.home, USERPROFILE: w.home, COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1", BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0", ...extra };
}

function cli(w: { home: string }, args: readonly string[]): void {
  const r = Bun.spawnSync([process.execPath, "run", CLI, ...args], { env: env(w), stdout: "pipe", stderr: "pipe" });
  if (r.exitCode !== 0) throw new Error(`counterparts ${args.join(" ")} failed: ${r.stderr.toString()}${r.stdout.toString()}`);
}

const INIT = { id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "claude-code", version: "2.1.0" } } };
const tool = (id: number, name: string, args: Record<string, unknown>): Record<string, unknown> => ({ id, method: "tools/call", params: { name, arguments: args } });

/** The stdio memory server, in the project folder, fed these lines; each answer's `structuredContent` by id. */
function serve(w: World, lines: readonly Record<string, unknown>[], extra: Record<string, string> = {}): Map<number, Record<string, unknown>> {
  const out = Bun.spawnSync([process.execPath, "run", SERVE], {
    env: env(w, { COUNTERPARTS_CONFIG: w.config, COUNTERPARTS_DATA_DIR: w.dir, ...extra }),
    cwd: w.project,
    stdin: Buffer.from(lines.map((l) => JSON.stringify({ jsonrpc: "2.0", ...l })).join("\n") + "\n"),
    stdout: "pipe",
    stderr: "pipe",
  });
  const answers = new Map<number, Record<string, unknown>>();
  for (const line of out.stdout.toString().split("\n")) {
    if (line.trim() === "") continue;
    const msg = JSON.parse(line) as { id?: number; result?: { structuredContent?: Record<string, unknown> } };
    if (typeof msg.id === "number" && msg.result !== undefined) answers.set(msg.id, msg.result.structuredContent ?? {});
  }
  if (answers.size === 0) throw new Error(`no answers from the stdio server: ${out.stderr.toString().slice(0, 2000)}`);
  return answers;
}

/** One real hook process in the project folder. */
function hook(w: World, event: string, session: string, payload: Record<string, unknown> = {}, config: string = w.config): void {
  const r = Bun.spawnSync([process.execPath, "run", HOOK, "--config", config], {
    env: env(w),
    stdin: Buffer.from(JSON.stringify({ hook_event_name: event, session_id: session, cwd: w.project, ...(event === "SessionStart" ? { source: "startup" } : {}), ...payload })),
    stdout: "pipe",
    stderr: "pipe",
  });
  if (r.exitCode !== 0) throw new Error(`${event} hook failed: ${r.stderr.toString().slice(0, 2000)}`);
}

/** A store with three memories, written through the ordinary server's `remember` in a folder set on. */
function world(): World {
  const home = join(root, "home");
  const dir = join(root, "store");
  const config = join(root, "claude-code.json");
  const observerConfig = join(root, "observer.json");
  const project = join(root, "project");
  mkdirSync(home, { recursive: true });
  mkdirSync(project, { recursive: true });
  writeFileSync(config, JSON.stringify({ dataDir: dir }), "utf8");
  writeFileSync(observerConfig, JSON.stringify({ dataDir: dir, observer: true }), "utf8");
  cli({ home }, ["init", "--dir", dir, "--name", "Wren"]);
  cli({ home }, ["scope", project, "--on", "--config", config]);
  const w: World = { dir, config, observerConfig, project, home, ids: [] };
  // An ordinary session was here first, as on any install: its wake makes the
  // store's own files (the salt its store marker is cut from among them).
  hook(w, "SessionStart", "5e55-earlier");
  const wrote = serve(w, [INIT, ...MEMORIES.map((m, i) => tool(10 + i, "remember", { title: m.title, text: m.text, kind: "fact" }))]);
  for (let i = 0; i < MEMORIES.length; i++) {
    const id = wrote.get(10 + i)?.["id"];
    if (typeof id !== "string") throw new Error(`remember did not store: ${JSON.stringify(wrote.get(10 + i))}`);
    w.ids.push(id);
  }
  return w;
}

/** A Claude Code transcript in which the assistant opened these ids with recall and then quoted one. */
function transcriptOpening(w: World, ids: readonly string[]): string {
  const line = (role: "user" | "assistant", content: unknown): string => JSON.stringify({ type: role, message: { role, content } });
  const path = join(root, "transcript.jsonl");
  writeFileSync(
    path,
    [
      line("user", "What do we know about the boiler and the ferry?"),
      line("assistant", [{ type: "tool_use", id: "toolu_1", name: "mcp__counterparts__recall", input: { ids: [...ids] } }]),
      line("user", [{ type: "tool_result", tool_use_id: "toolu_1", content: "(the bodies)" }]),
      line("assistant", `Read them. ${MEMORIES[0].text} And: ${MEMORIES[1].text}`),
    ].join("\n"),
  );
  return path;
}

/** The observer session's recalls: a question in each mode, ids, a title, and the doors that stay shut. */
function observerCalls(w: World): Record<string, unknown>[] {
  return [
    INIT,
    tool(2, "recall", { question: "when does the Thursday ferry leave", mode: "facts" }),
    tool(3, "recall", { question: "how did the hedge go", mode: "meaning" }),
    tool(4, "recall", { ids: [at(w.ids, 0), at(w.ids, 2)] }),
    tool(5, "recall", { handle: "The ferry timetable" }),
    tool(6, "recall", { handle: "Manual for the boiler" }),
    tool(7, "recall", { handle: "manual" }),
    tool(8, "recall", { handle: "last exchange" }),
    tool(9, "recall", { mode: "transcripts", question: "ferry" }),
    tool(10, "recall", { handle: "transcripts" }),
    tool(11, "recall", { handle: "still open" }),
    tool(12, "remember", { text: "An observer writes nothing, this included." }),
    tool(13, "session_end", { memories: [{ content: "Nor this." }] }),
  ];
}

function expectObserverAnswers(w: World, a: Map<number, Record<string, unknown>>): void {
  // A question, facts: the memory comes back in the answer, and the answer says what kind of read it was.
  expect(a.get(2)?.["path"]).toBe("question");
  expect(String(a.get(2)?.["answer"])).toContain("07:40");
  expect(a.get(2)?.["ids"]).toContain(at(w.ids, 1));
  expect(a.get(2)?.["observerRead"]).toBe(OBSERVER_READ_NOTE);
  expect(a.get(2)?.["stoodDown"]).toBeUndefined();
  // A question, meaning: answered, not refused.
  expect(a.get(3)?.["mode"]).toBe("meaning");
  expect(typeof a.get(3)?.["answer"]).toBe("string");
  expect(a.get(3)?.["observerRead"]).toBe(OBSERVER_READ_NOTE);
  // Ids: both bodies.
  const byId = (a.get(4)?.["memories"] ?? []) as { id: string; excerpt: string }[];
  expect(byId.map((m) => m.id).sort()).toEqual([at(w.ids, 0), at(w.ids, 2)].sort());
  expect(byId.find((m) => m.id === at(w.ids, 2))?.excerpt).toContain("juniper hedge");
  expect(a.get(4)?.["observerRead"]).toBe(OBSERVER_READ_NOTE);
  // A title.
  expect(((a.get(5)?.["memories"] ?? []) as { id: string }[]).map((m) => m.id)).toEqual([at(w.ids, 1)]);
  // A memory titled like the manual opens as a memory; the manual itself still lists its sections.
  const boiler = (a.get(6)?.["memories"] ?? []) as { id: string; excerpt: string }[];
  expect(boiler.map((m) => m.id)).toEqual([at(w.ids, 0)]);
  expect(boiler[0]?.excerpt).toContain("brass lever");
  expect(a.get(7)?.["reason"]).toBe("manual");
  expect(Number(a.get(7)?.["sections"])).toBeGreaterThan(0);
  // The folder's own session logs and its last exchange are not what an observer reads.
  for (const n of [8, 9, 10]) {
    expect(a.get(n)?.["stoodDown"]).toBe(true);
    expect(a.get(n)?.["tool"]).toBe("recall");
    expect(a.get(n)?.["observerRead"]).toBeUndefined();
  }
  expect(a.get(11)?.["reason"]).toBe("still-open");
  // Writes stand down as before.
  expect(a.get(12)?.["stoodDown"]).toBe(true);
  expect(a.get(13)?.["stoodDown"]).toBe(true);
}

describe("the real door: an observer folder's recall reads, and the store is as it was", () => {
  test("the environment variable: answers come back, nothing moves, and the observer hooks' ending credits nothing", () => {
    const w = world();
    // The setup a folder really has: its hooks on an observer configuration, its server told by the variable.
    const observer = { COUNTERPARTS_OBSERVER: "1", COUNTERPARTS_CONFIG: w.observerConfig };
    const before = snapshot(w.dir);
    const usesBefore = usesOf(w.dir, w.ids);
    const eventsBefore = eventCount(w.dir);

    hook(w, "SessionStart", "5e55-observer", {}, w.observerConfig);
    const a = serve(w, observerCalls(w), observer);
    expectObserverAnswers(w, a);
    // The session ends as it really would: its hooks, under the same stance,
    // handed a transcript that opened two memories by id and quoted them.
    const transcript = transcriptOpening(w, [at(w.ids, 0), at(w.ids, 1)]);
    hook(w, "Stop", "5e55-observer", { transcript_path: transcript, stop_hook_active: false }, w.observerConfig);
    hook(w, "SessionEnd", "5e55-observer", { transcript_path: transcript, reason: "other" }, w.observerConfig);

    expect(moved(before, snapshot(w.dir))).toEqual([]);
    expect(usesOf(w.dir, w.ids)).toEqual(usesBefore);

    // THE CONTROL: the same recalls and the same kind of ending in an
    // ordinary session do leave a trace, so the comparison above can see one.
    // Its ending read the two opens off the transcript and wrote its credit
    // row (the credit itself is refused on a memory's first day, which is why
    // the row is what is held here). PreCompact, not Stop: every ending runs
    // the same pass, and a Stop would start the detached worker.
    hook(w, "SessionStart", "5e55-ordinary");
    const b = serve(w, observerCalls(w).slice(0, 5));
    expect(b.get(2)?.["observerRead"]).toBeUndefined();
    hook(w, "PreCompact", "5e55-ordinary", { transcript_path: transcript, trigger: "manual" });
    const db = new Database(join(w.dir, "counterparts.sqlite"), { readonly: true });
    try {
      const names = (db.query("SELECT name, payload FROM events ORDER BY rowid").all() as { name: string; payload: string }[]).slice(eventsBefore);
      expect(names.filter((r) => r.name === "mcp.recall").length).toBe(4);
      const credit = names.find((r) => r.name === "recall.credit");
      expect((JSON.parse(credit?.payload ?? "{}") as { expandedIds?: string[] }).expandedIds?.sort()).toEqual([at(w.ids, 0), at(w.ids, 1)].sort());
    } finally {
      db.close();
    }
  }, 120_000);

  test("the folder's own observer setting, no Claude Code markers: the store is writable and still nothing moves", () => {
    const w = world();
    cli(w, ["scope", w.project, "--observer", "--config", w.config]);
    const before = snapshot(w.dir);
    const usesBefore = usesOf(w.dir, w.ids);
    const eventsBefore = eventCount(w.dir);

    hook(w, "SessionStart", "5e55-folder");
    const a = serve(w, observerCalls(w));
    expectObserverAnswers(w, a);
    const transcript = transcriptOpening(w, [at(w.ids, 0), at(w.ids, 1)]);
    hook(w, "Stop", "5e55-folder", { transcript_path: transcript, stop_hook_active: false });
    hook(w, "SessionEnd", "5e55-folder", { transcript_path: transcript, reason: "other" });

    expect(moved(before, snapshot(w.dir))).toEqual([]);
    expect(usesOf(w.dir, w.ids)).toEqual(usesBefore);
    expect(eventCount(w.dir)).toBe(eventsBefore);
  }, 120_000);
});

// ── in process: every handle, over the tool-call handler ────────────────────

describe("in process: every handle an observer's recall has", () => {
  const SESSION = "0b5e7fe7-0000-4000-8000-000000000001";
  const SCOPE = "/work/harbour";

  async function rpc(s: McpServer, id: number, name: string, args: Record<string, unknown>): Promise<ToolResult> {
    const res = (await s.handle({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } })) as { result?: ToolResult } | null;
    if (res?.result === undefined) throw new Error(`no result for ${name}`);
    return res.result;
  }

  /** A store with memories, an open thread, a dated one, a handoff and a chat's delete on hold. */
  async function seeded(dir: string): Promise<{ ids: string[]; held: string }> {
    const s = openServer({ dir, session: SESSION, scope: SCOPE });
    try {
      const ids: string[] = [];
      for (const m of MEMORIES) {
        const r = await s.call("remember", { title: m.title, text: m.text, kind: "fact" });
        ids.push(String(r.structuredContent["id"]));
      }
      await s.call("remember", { title: "Ask the harbour office about the mooring", text: "Still to ask the harbour office whether the east mooring is free in June.", unresolved: true });
      await s.call("remember", { title: "Chimney sweep", text: "The chimney sweep comes on the ninth.", eventDate: "2099-03-09" });
      const gone = await s.call("remember", { title: "A wrong note about the tide", text: "The tide table on the kitchen wall is for the wrong harbour and should not be trusted." });
      const held = String(gone.structuredContent["id"]);
      await s.call("recall", { ids: [held] });
      await s.call("remember", { remove: { id: held } });
      await s.call("session_end", { session: SESSION, handoff: "Left the ferry notes half sorted; the timetable is the one to trust.", memories: [] });
      return { ids, held };
    } finally {
      s.counterpart.close();
    }
  }

  test("a launch-directory observer (a writable store): each reads, the lists included, and no table or file moves", async () => {
    const dir = join(root, "store");
    const { ids } = await seeded(dir);
    const c = Counterpart.open({ dir });
    const s = new McpServer({ counterpart: c, session: SESSION, scope: SCOPE, launchObserver: true });
    try {
      expect(c.observer).toBe(false);
      expect(s.observer).toBe(true);
      // After the open: a writer's open may settle things of its own.
      const before = snapshot(dir);

      const asks: Record<string, unknown>[] = [
        { question: "when does the Thursday ferry leave" },
        { query: "boiler pilot" },
        { question: "how did the hedge go", mode: "meaning" },
        { question: "what's still open" },
        { ids },
        { ids: [at(ids, 0)], part: 1 },
        { handle: at(ids, 1) },
        { handle: "Manual for the boiler" },
        { handle: "manual" },
        { handle: "still open" },
        { handle: "coming up" },
        { handle: "handoffs" },
        { handle: "handoffs here" },
        { handle: "elsewhere" },
        { handle: "last dream" },
        { handle: "last night" },
        { handle: "set down" },
        { handle: "deleted" },
        { handle: "no memory has this title" },
      ];
      let n = 0;
      for (const args of asks) {
        const res = await rpc(s, ++n, "recall", args);
        const body = res.structuredContent;
        expect({ args, stoodDown: body["stoodDown"] }).toEqual({ args, stoodDown: undefined });
        expect({ args, note: body["observerRead"] }).toEqual({ args, note: OBSERVER_READ_NOTE });
      }
      // What came back is the memory, not a shell of an answer.
      expect(String((await rpc(s, 100, "recall", { question: "when does the Thursday ferry leave" })).structuredContent["answer"])).toContain("07:40");
      expect(((await rpc(s, 101, "recall", { handle: "Manual for the boiler" })).structuredContent["memories"] as { id: string }[])[0]?.id).toBe(at(ids, 0));
      expect(Number((await rpc(s, 102, "recall", { handle: "still open" })).structuredContent["total"])).toBeGreaterThan(0);
      expect(Number((await rpc(s, 103, "recall", { handle: "deleted" })).structuredContent["total"])).toBe(1);
      expect(Number((await rpc(s, 104, "recall", { handle: "handoffs" })).structuredContent["total"])).toBe(1);

      // The doors that stay shut, and the writes.
      expect((await rpc(s, 110, "recall", { handle: "last exchange" })).structuredContent["stoodDown"]).toBe(true);
      expect((await rpc(s, 111, "remember", { text: "Nothing is written here." })).structuredContent["stoodDown"]).toBe(true);
      expect((await rpc(s, 112, "session_end", { session: SESSION, memories: [{ content: "Nor here." }] })).structuredContent["stoodDown"]).toBe(true);

      expect(moved(before, snapshot(dir))).toEqual([]);
      // Told apart from an ordinary read and from a stand-down, on the ring only: ids and words never.
      const reads = s.events("mcp.observer.read");
      expect(reads.length).toBe(asks.length + 5);
      for (const e of reads) expect(Object.keys(e.data ?? {}).sort()).toEqual(["path", "reason", "tool"]);
      expect(s.events("mcp.observer.standdown").length).toBe(3);
    } finally {
      c.close();
    }
  });

  test("where the session logs are offered, an observer's ask for them stands down; a title is still a title elsewhere", async () => {
    const dir = join(root, "store");
    await seeded(dir);
    const c = Counterpart.open({ dir });
    try {
      const wired = new McpServer({ counterpart: c, session: SESSION, scope: SCOPE, launchObserver: true, transcripts: {} });
      for (const args of [{ handle: "transcripts" }, { handle: "log:abcd1234#1-2" }, { mode: "transcripts", question: "ferry" }]) {
        const body = (await rpc(wired, 1, "recall", args)).structuredContent;
        expect({ args, stoodDown: body["stoodDown"], tool: body["tool"] }).toEqual({ args, stoodDown: true, tool: "recall" });
      }
      // Not wired (as on a chat host): the words are an ordinary handle and an unknown mode, as for any session.
      const bare = new McpServer({ counterpart: c, session: SESSION, scope: SCOPE, launchObserver: true });
      expect((await rpc(bare, 2, "recall", { handle: "transcripts" })).structuredContent["reason"]).toBe("handle-unknown");
      expect((await rpc(bare, 3, "recall", { mode: "transcripts", question: "ferry" })).structuredContent["reason"]).toBe("mode-unknown");
    } finally {
      c.close();
    }
  });

  test("the store's own observer bit: the same reads, and nothing moves", async () => {
    const dir = join(root, "store");
    const { ids } = await seeded(dir);
    const before = snapshot(dir);
    const s = openServer({ dir, session: SESSION, scope: SCOPE, observer: true });
    try {
      for (const args of [{ question: "boiler pilot" }, { ids }, { handle: "The ferry timetable" }, { handle: "deleted" }, { handle: "still open" }]) {
        const body = (await rpc(s, 1, "recall", args)).structuredContent;
        expect({ args, stoodDown: body["stoodDown"], note: body["observerRead"] }).toEqual({ args, stoodDown: undefined, note: OBSERVER_READ_NOTE });
      }
    } finally {
      s.counterpart.close();
    }
    expect(moved(before, snapshot(dir))).toEqual([]);
  });

  test("an ordinary session is unchanged: no observer field, and its recall still leaves its row", async () => {
    const dir = join(root, "store");
    const { ids } = await seeded(dir);
    const before = snapshot(dir);
    const s = openServer({ dir, session: SESSION, scope: SCOPE });
    try {
      const body = (await rpc(s, 1, "recall", { ids: [at(ids, 0)] })).structuredContent;
      expect(body["observerRead"]).toBeUndefined();
      expect(s.events("mcp.observer.read")).toHaveLength(0);
    } finally {
      s.counterpart.close();
    }
    expect(existsSync(dir)).toBe(true);
    expect(moved(before, snapshot(dir)).some((line) => line.includes("#events"))).toBe(true);
  });
});
