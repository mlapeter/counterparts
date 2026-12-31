/**
 * THE HOOKS HONOUR `COUNTERPARTS_OBSERVER` (2026-12-31).
 *
 * The variable stood the MCP server and the console down, and the hook entry
 * point never read it: a folder that set only the variable (no observer
 * configuration, no folder setting) had hooks that captured, credited and
 * started the worker. Held here through the real hook and server processes in
 * a temp project with ONLY the variable set: the whole data dir is compared
 * before and after a session, and an ordinary session is the control.
 *
 * Every word in here is invented.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Counterpart } from "../src/core/counterpart.js";

const REPO = join(import.meta.dir, "..");
const CLI = join(REPO, "src", "adapters", "cli", "bin", "counterparts.ts");
const SERVE = join(REPO, "src", "adapters", "mcp", "bin", "serve.ts");
const HOOK = join(REPO, "src", "adapters", "claude-code", "bin", "hook.ts");

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-hooks-observer-env-"));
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

/** The use counts of these memories, read straight off the store. */
function usesOf(dir: string, ids: readonly string[]): number[] {
  const c = Counterpart.open({ dir, observer: true });
  try {
    return ids.map((id) => c.store.physicsOf(id).uses);
  } finally {
    c.close();
  }
}

const MEMORIES = [
  { title: "The ferry timetable", text: "The Thursday ferry to the far quay leaves at 07:40 and the last one back is 18:15, except in fog." },
  { title: "Juniper hedge", text: "The juniper hedge along the north wall was cut back hard in spring and should be left alone until autumn." },
] as const;

interface World {
  readonly dir: string;
  readonly config: string;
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

/** The stdio memory server in the project folder; each answer's `structuredContent` by id. */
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

/** One real hook process in the project folder, on the ordinary configuration; what it printed. */
function hook(w: World, event: string, session: string, payload: Record<string, unknown> = {}, extra: Record<string, string> = {}): { stdout: string; stderr: string } {
  const r = Bun.spawnSync([process.execPath, "run", HOOK, "--config", w.config], {
    env: env(w, extra),
    stdin: Buffer.from(JSON.stringify({ hook_event_name: event, session_id: session, cwd: w.project, ...(event === "SessionStart" ? { source: "startup" } : {}), ...(event === "UserPromptSubmit" ? { prompt: "What do we know about the ferry?" } : {}), ...payload })),
    stdout: "pipe",
    stderr: "pipe",
  });
  if (r.exitCode !== 0) throw new Error(`${event} hook failed: ${r.stderr.toString().slice(0, 2000)}`);
  return { stdout: r.stdout.toString(), stderr: r.stderr.toString() };
}

/** A store with two memories, written through the ordinary server in a folder set on, after an ordinary session's wake. */
function world(): World {
  const home = join(root, "home");
  const dir = join(root, "store");
  const config = join(root, "claude-code.json");
  const project = join(root, "project");
  mkdirSync(home, { recursive: true });
  mkdirSync(project, { recursive: true });
  writeFileSync(config, JSON.stringify({ dataDir: dir }), "utf8");
  cli({ home }, ["init", "--dir", dir, "--name", "Wren"]);
  cli({ home }, ["scope", project, "--on", "--config", config]);
  const w: World = { dir, config, project, home, ids: [] };
  hook(w, "SessionStart", "5e55-earlier");
  const wrote = serve(w, [INIT, ...MEMORIES.map((m, i) => tool(10 + i, "remember", { title: m.title, text: m.text, kind: "fact" }))]);
  for (let i = 0; i < MEMORIES.length; i++) {
    const id = wrote.get(10 + i)?.["id"];
    if (typeof id !== "string") throw new Error(`remember did not store: ${JSON.stringify(wrote.get(10 + i))}`);
    w.ids.push(id);
  }
  return w;
}

/** A Claude Code transcript in which the assistant opened these ids with recall and then quoted them. */
function transcriptOpening(ids: readonly string[]): string {
  const line = (role: "user" | "assistant", content: unknown): string => JSON.stringify({ type: role, message: { role, content } });
  const path = join(root, "transcript.jsonl");
  writeFileSync(
    path,
    [
      line("user", "What do we know about the ferry and the hedge?"),
      line("assistant", [{ type: "tool_use", id: "toolu_1", name: "mcp__counterparts__recall", input: { ids: [...ids] } }]),
      line("user", [{ type: "tool_result", tool_use_id: "toolu_1", content: "(the bodies)" }]),
      line("assistant", `Read them. ${MEMORIES[0].text} And: ${MEMORIES[1].text}`),
    ].join("\n"),
  );
  return path;
}

function eventsSince(dir: string, from: number): { name: string; payload: string }[] {
  const db = new Database(join(dir, "counterparts.sqlite"), { readonly: true });
  try {
    return (db.query("SELECT name, payload FROM events ORDER BY rowid").all() as { name: string; payload: string }[]).slice(from);
  } finally {
    db.close();
  }
}

describe("a folder with only COUNTERPARTS_OBSERVER set", () => {
  test("its hooks are observers: a whole session, two ids recalled, leaves the data dir as it was and credits nothing", () => {
    const w = world();
    const only = { COUNTERPARTS_OBSERVER: "1" };
    const before = snapshot(w.dir);
    const usesBefore = usesOf(w.dir, w.ids);
    const eventsBefore = eventsSince(w.dir, 0).length;
    const transcript = transcriptOpening(w.ids);

    // The wake is still delivered: an observer reads.
    expect(hook(w, "SessionStart", "5e55-variable", {}, only).stdout.length).toBeGreaterThan(0);
    hook(w, "UserPromptSubmit", "5e55-variable", { transcript_path: transcript }, only);
    serve(w, [INIT, tool(2, "recall", { ids: [...w.ids] })], only);
    hook(w, "Stop", "5e55-variable", { transcript_path: transcript, stop_hook_active: false }, only);
    hook(w, "PreCompact", "5e55-variable", { transcript_path: transcript, trigger: "manual" }, only);
    hook(w, "SessionEnd", "5e55-variable", { transcript_path: transcript, reason: "other" }, only);

    expect(moved(before, snapshot(w.dir))).toEqual([]);
    expect(usesOf(w.dir, w.ids)).toEqual(usesBefore);
    expect(eventsSince(w.dir, eventsBefore)).toEqual([]);

    // THE CONTROL: the same session without the variable leaves its trace, and
    // its ending reads the two opens off the transcript into a credit row (the
    // credit itself is refused on a memory's first day). PreCompact, not Stop:
    // every ending runs the same pass, and a Stop would start the detached worker.
    hook(w, "SessionStart", "5e55-ordinary");
    hook(w, "PreCompact", "5e55-ordinary", { transcript_path: transcript, trigger: "manual" });
    const rows = eventsSince(w.dir, eventsBefore);
    const credit = rows.find((r) => r.name === "recall.credit");
    expect((JSON.parse(credit?.payload ?? "{}") as { expandedIds?: string[] }).expandedIds?.sort()).toEqual([...w.ids].sort());
    expect(moved(before, snapshot(w.dir)).length).toBeGreaterThan(0);
  }, 120_000);

  test("a value nobody can read stands the hooks down too, and says so on stderr; `0` leaves them on", () => {
    const w = world();
    const before = snapshot(w.dir);
    const junk = hook(w, "SessionStart", "5e55-junk", {}, { COUNTERPARTS_OBSERVER: "maybe" });
    expect(junk.stderr).toContain("COUNTERPARTS_OBSERVER is set to 'maybe'");
    hook(w, "PreCompact", "5e55-junk", {}, { COUNTERPARTS_OBSERVER: "maybe" });
    expect(moved(before, snapshot(w.dir))).toEqual([]);
    hook(w, "SessionStart", "5e55-zero", {}, { COUNTERPARTS_OBSERVER: "0" });
    expect(moved(before, snapshot(w.dir)).length).toBeGreaterThan(0);
  }, 120_000);
});
