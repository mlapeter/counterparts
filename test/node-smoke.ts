/**
 * THE NODE SMOKE TEST — the package run under Node instead of Bun, end to end.
 *
 *   bun run test:node        (needs `node` 22.15+ on PATH)
 *
 * The suite proper is `bun test`, and it stays Bun's: this file is the smallest
 * proof that the same sources run under Node through `src/adapters/node-hooks.mjs`
 * (the type stripper and the `.js` → `.ts` resolver). It is named so `bun test`
 * does not collect it, and it uses only `node:test` and `node:assert`.
 *
 * What it proves, each against a fresh temp directory it removes:
 *   1. the store opens on `node:sqlite` and holds a row across a close, and a
 *      close frees the file at once and refuses a kept statement after it;
 *   2. the MCP server starts over stdio, answers `status`, and round-trips a
 *      `note` into a `recall`;
 *   3. a SessionStart hook runs end to end on a fake payload and injects a wake;
 *   4. `install`'s printed commands name Node, and the hook command it prints is
 *      one the hook reader recognises as ours;
 *   5. recall's meaning mode answers in this process (`mcp/meaning.ts`);
 *   6. the store is private (R1): a new store's database family 0600 in this
 *      process under umask 022, and the console as a child under umask 022
 *      leaves every file 0600 and every directory 0700, its backup copy too.
 *   7. a night child that fails signed out says why on the run's row (R4);
 *   8. a child's watchdog counts time awake (NT1): a real waiter stopped past it
 *      gets the rest of its time when it continues.
 *
 * Hermetic: every child gets HOME pointed into the temp directory and
 * `COUNTERPARTS_REQUIRE_EXPLICIT_DIR=1`, and nothing here names a default path.
 */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

import { openNightCounterpart, runNight } from "../src/adapters/claude-code/night-run.js";
import { hookCommand, runCommand } from "../src/adapters/cli/install.js";
import { isOurHookCommand } from "../src/adapters/cli/wire.js";
import { meaningRecall, renderMeaning } from "../src/adapters/mcp/meaning.js";
import { fetchLatest } from "../src/adapters/update-check.js";
import { NODE_HOOKS, currentRuntime, scriptArgs } from "../src/adapters/runtime.js";
import { Counterpart } from "../src/core/counterpart.js";
import { checkDatabase } from "../src/adapters/cli/commands-import.js";
import { dropTriggersAndViews } from "../src/core/store/index.js";
import { nightRunWords } from "../src/core/dream/index.js";
import { openDb } from "../src/core/store/db.js";
import { Store } from "../src/core/store/index.js";
import { SCHEMA_IDS_SQL, listSql } from "../src/core/store/reads-memories.js";
import { memoryWhere, notSourceCountSql } from "../src/core/store/shapes.js";
import type { MemoryFilter } from "../src/core/store/shapes.js";
import { SCHEMA_ROWS_SQL, schemaRowsWalking } from "../src/core/store/walk-seam.js";
import { Schemas } from "../src/core/schemas/index.js";
import { memoryTranscripts } from "../src/core/transcripts/index.js";
import { ftsAvailable, openTranscriptIndex } from "../src/core/transcripts/search.js";

// THE GUARD, ARMED HERE rather than trusted to the caller's shell: Node has no
// `test/preload.ts`, so this is what keeps a forgotten path from reaching a real
// `~/.counterparts`. Nothing above reads it at import time.
process.env["COUNTERPARTS_REQUIRE_EXPLICIT_DIR"] = "1";
// And no child asks npm for the newest version (U1b): the update check is off here.
process.env["COUNTERPARTS_UPDATE_CHECK"] = "off";

const HOOK = fileURLToPath(new URL("../src/adapters/claude-code/bin/hook.ts", import.meta.url));
const SERVE = fileURLToPath(new URL("../src/adapters/mcp/bin/serve.ts", import.meta.url));

let work = "";
let home = "";
let store = "";
let config = "";

function childEnv(extra: Record<string, string> = {}): Record<string, string> {
  return {
    PATH: process.env["PATH"] ?? "/usr/bin:/bin",
    HOME: home,
    USERPROFILE: home,
    COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1",
    COUNTERPARTS_UPDATE_CHECK: "off",
    ...extra,
  };
}

/** One run of `<node> --import node-hooks.mjs <script>`, stdin given whole. */
function run(script: string, args: readonly string[], input: string, env: Record<string, string>) {
  const res = spawnSync(process.execPath, [...scriptArgs(script, process.execPath), ...args], {
    input,
    env,
    cwd: work,
    encoding: "utf8",
    timeout: 60_000,
  });
  return { code: res.status, stdout: res.stdout ?? "", stderr: res.stderr ?? "" };
}

function rpc(lines: readonly object[]): string {
  return lines.map((l) => JSON.stringify(l)).join("\n") + "\n";
}

const INIT = [
  { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {} } },
  { jsonrpc: "2.0", method: "notifications/initialized" },
];

function responses(stdout: string): Map<number, Record<string, unknown>> {
  const out = new Map<number, Record<string, unknown>>();
  for (const line of stdout.split("\n")) {
    if (line.trim().length === 0) continue;
    const msg = JSON.parse(line) as Record<string, unknown>;
    if (typeof msg["id"] === "number") out.set(msg["id"], msg);
  }
  return out;
}

before(() => {
  work = mkdtempSync(join(tmpdir(), "counterparts-node-smoke-"));
  home = join(work, "home");
  store = join(work, "store");
  config = join(work, "claude-code.json");
  mkdirSync(home, { recursive: true });
  writeFileSync(config, JSON.stringify({ dataDir: store, injectionBudgetBytes: 9000 }), "utf8");
});

after(() => {
  if (work.length > 0) rmSync(work, { recursive: true, force: true });
});

describe("under Node", () => {
  test("this process is Node, not Bun", () => {
    assert.equal(currentRuntime(), "node");
    assert.equal(process.versions.bun, undefined);
  });

  test("the database binds node:sqlite and keeps a row across a close", () => {
    const path = join(work, "probe.sqlite");
    const db = openDb(path);
    try {
      assert.equal(db.driver, "node:sqlite");
      db.run("CREATE TABLE probe (v TEXT, n INTEGER)");
      // Booleans and undefined are the binding seam's to normalize (db.ts).
      db.run("INSERT INTO probe (v, n) VALUES (?, ?)", "kept", true);
    } finally {
      db.close();
    }
    const again = openDb(path);
    try {
      assert.deepEqual({ ...again.get<{ v: string; n: number }>("SELECT v, n FROM probe") }, { v: "kept", n: 1 });
    } finally {
      again.close();
    }
  });

  test("secure_delete is FAST, and a deleted row's words are gone from every file (node:sqlite ships it at 0)", () => {
    // Node's bundled SQLite defaults `secure_delete` to 0 (22.23 and 24.22,
    // measured 2026-10-26), where bun's is FAST: without the pragma a deleted
    // row stayed whole in the page's free space through a checkpoint and a close.
    const dir = join(work, "secure-delete");
    mkdirSync(dir);
    const path = join(dir, "probe.sqlite");
    const marker = "SECURE-DELETE-MARK-7f3a";
    const db = openDb(path, { wal: true });
    try {
      assert.equal(db.get<{ secure_delete: number }>("PRAGMA secure_delete")?.secure_delete, 2);
      db.run("CREATE TABLE probe (id INTEGER PRIMARY KEY, body TEXT)");
      db.run("INSERT INTO probe (body) VALUES (?)", "kept ".repeat(40));
      db.run("INSERT INTO probe (body) VALUES (?)", `${marker} a short memory ${marker}`);
      db.run("INSERT INTO probe (body) VALUES (?)", "kept ".repeat(40));
      db.get("PRAGMA wal_checkpoint(TRUNCATE)");
      assert.ok(readFileSync(path).toString("latin1").includes(marker), "the marker reached the file before the delete");
      db.run("DELETE FROM probe WHERE body LIKE ?", `${marker}%`);
      db.get("PRAGMA wal_checkpoint(TRUNCATE)");
    } finally {
      db.close();
    }
    for (const f of readdirSync(dir)) {
      assert.equal(readFileSync(join(dir, f)).toString("latin1").includes(marker), false, `${f} still holds the deleted words`);
    }
  });

  test("close() releases the file at once, refuses after, and ignores a second close", () => {
    // The probe `test/db-close.test.ts` uses under bun: switching a WAL file to
    // DELETE needs every other connection gone, and with no busy wait it
    // answers at once either way (review of #438).
    const free = (path: string): boolean => {
      const probe = openDb(path);
      try {
        probe.exec("PRAGMA busy_timeout = 0");
        try {
          return probe.get<{ journal_mode: string }>("PRAGMA journal_mode = DELETE")?.journal_mode === "delete";
        } catch {
          return false;
        }
      } finally {
        probe.close();
      }
    };
    const path = join(work, "close-probe.sqlite");
    const db = openDb(path, { wal: true });
    db.exec("CREATE TABLE t (v TEXT)");
    const kept = db.prepare("SELECT COUNT(*) AS n FROM t");
    db.run("INSERT INTO t (v) VALUES (?)", "one");
    assert.equal(kept.get<{ n: number }>()?.n, 1);
    assert.equal(free(path), false);
    db.close();
    assert.equal(free(path), true);
    assert.throws(() => kept.get(), (err: unknown) => (err as { code?: string }).code === "DB_CLOSED");
    assert.doesNotThrow(() => db.close());
  });

  test("a store is created and opens again at its schema", () => {
    const first = Store.open({ dir: store });
    const versions = first.schemaVersions();
    first.close();
    const again = Store.open({ dir: store });
    try {
      assert.deepEqual(again.schemaVersions(), versions);
    } finally {
      again.close();
    }
  });

  test("the read indexes plan under node:sqlite as under bun (L1 step 2): schemaIds and the told count, same answers", () => {
    const s = Store.open({ dir: join(work, "read-indexes") });
    try {
      type Ops = { all<T>(sql: string, ...a: unknown[]): T[]; get<T>(sql: string, ...a: unknown[]): T | undefined; run(sql: string, ...a: unknown[]): void };
      const ops = (s as unknown as { ops: Ops }).ops;
      for (let i = 0; i < 30; i++) s.put({ type: "memory", kind: "fact", body: `lived ${String(i)}` });
      for (let i = 0; i < 4; i++) s.put({ type: "schema", kind: "person", title: `P${String(i)}`, body: `card ${String(i)}`, meta: { role: "entity", name: `P${String(i)}`, aliases: [] } });
      ops.run("UPDATE memories SET source = 'told' WHERE body LIKE 'lived 2%'");
      ops.run("UPDATE memories SET source = NULL WHERE body LIKE 'lived 1%'");
      const plan = (sql: string, ...a: unknown[]): string =>
        ops.all<{ detail: string }>(`EXPLAIN QUERY PLAN ${sql}`, ...a).map((r) => r.detail).join(" | ");
      const version = ops.get<{ v: string }>("SELECT sqlite_version() AS v")?.v;
      const schemaPlan = plan(SCHEMA_IDS_SQL);
      assert.ok(schemaPlan.includes("memories_schema"), `sqlite ${String(version)}: ${schemaPlan}`);
      const [sql, ...args] = notSourceCountSql({ archived: false, notSource: "told" });
      const countPlan = plan(sql, ...args);
      assert.ok(countPlan.includes("COVERING INDEX memories_told"), `sqlite ${String(version)}: ${countPlan}`);
      assert.deepEqual(s.schemaIds(), s.list({ type: "schema" }));
      const walked = ops.get<{ n: number }>("SELECT COUNT(*) AS n FROM memories WHERE archived = 0 AND (source IS NULL OR source != 'told')")?.n;
      assert.equal(s.countMemories({ archived: false, notSource: "told" }), walked);
      // The bound read an older build runs: the walk's rows through one cached statement, either type in turn.
      const byType = (type: string): string[] =>
        ops.all<{ id: string; type: string }>("SELECT id, type FROM memories").filter((r) => r.type === type).map((r) => r.id).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      for (const type of ["schema", "memory", "schema"] as const) assert.deepEqual(s.list({ type }), byType(type));
      // And the cache VACUUM runs under node:sqlite (one that failed here would leave no mark and retry every boundary).
      assert.equal(s.vacuumCache("2026-12-01").reason, "vacuumed");
      assert.equal(s.vacuumCache("2026-12-01").reason, "not-due");
    } finally {
      s.close();
    }
  });

  test("the cold-open reads plan under node:sqlite as under bun (L1 cold open): the hinted schema list and the one-select load, same rows", () => {
    const s = Store.open({ dir: join(work, "cold-open") });
    try {
      type Ops = { all<T>(sql: string, ...a: unknown[]): T[]; get<T>(sql: string, ...a: unknown[]): T | undefined };
      const ops = (s as unknown as { ops: Ops }).ops;
      for (let i = 0; i < 40; i++) s.put({ type: "memory", kind: i % 2 === 0 ? "self" : "fact", body: `lived ${String(i)}` });
      for (let i = 0; i < 4; i++) s.put({ type: "schema", kind: "self", body: `self card ${String(i)}`, meta: { role: "page" } });
      for (let i = 0; i < 3; i++) s.put({ type: "schema", kind: "place", body: `place ${String(i)}`, meta: { role: "entity", name: `Place${String(i)}`, aliases: [] } });
      s.archive(s.list({ type: "schema", kind: "self" })[0] as string, "test");
      const plan = (sql: string, ...a: unknown[]): string =>
        ops.all<{ detail: string }>(`EXPLAIN QUERY PLAN ${sql}`, ...a).map((r) => r.detail).join(" | ");
      const version = ops.get<{ v: string }>("SELECT sqlite_version() AS v")?.v;
      const walk = (f: MemoryFilter): string[] => {
        const { clause, args } = memoryWhere(f);
        return ops.all<{ id: string }>(`SELECT id FROM memories ${clause}`, ...args).map((r) => r.id).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      };
      for (const f of [
        { type: "schema", kind: "self", archived: false },
        { type: "schema", kind: "self", archived: true },
        { type: "schema", kind: "place", archived: false },
        { type: "schema", archived: false },
      ] as MemoryFilter[]) {
        const { sql, args } = listSql(f, true);
        const p = plan(sql, ...args);
        assert.ok(p.includes("memories_schema") && !p.includes("TEMP B-TREE"), `sqlite ${String(version)} ${JSON.stringify(f)}: ${p}`);
        // `+archived` strips affinity and node binds numbers its own way: the rows, not only the plan.
        assert.deepEqual(s.list(f), walk(f));
      }
      assert.equal(s.list({ type: "schema", kind: "self", archived: false }).length, 3);
      const loadPlan = plan(SCHEMA_ROWS_SQL);
      assert.ok(loadPlan.includes("memories_schema") && !loadPlan.includes("TEMP B-TREE"), `sqlite ${String(version)}: ${loadPlan}`);
      const rows = schemaRowsWalking(s);
      assert.deepEqual(rows.map((r) => r.id), s.schemaIds());
      for (const r of rows) {
        const full = s.row(r.id) as unknown as Record<string, unknown>;
        for (const [k, v] of Object.entries(r)) assert.deepEqual(v, full[k], `${r.id}.${k}`);
      }
      assert.equal(Schemas.open({ store: s }).entities().length, 3);
    } finally {
      s.close();
    }
  });

  test("the MCP server answers status over stdio, and a note comes back from recall", () => {
    const canary = "The node smoke canary: the bicycle in the hallway is a green Brompton.";
    const res = run(
      SERVE,
      [],
      rpc([
        ...INIT,
        { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "status", arguments: {} } },
        { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "note", arguments: { text: canary } } },
        {
          jsonrpc: "2.0",
          id: 4,
          method: "tools/call",
          params: { name: "recall", arguments: { question: "what bicycle is in the hallway?", mode: "facts" } },
        },
      ]),
      childEnv({ COUNTERPARTS_DATA_DIR: store, COUNTERPARTS_CONFIG: config }),
    );
    assert.equal(res.code, 0, res.stderr);
    const got = responses(res.stdout);
    assert.ok(JSON.stringify(got.get(1) ?? {}).includes("serverInfo"), res.stdout);
    const status = JSON.stringify(got.get(2) ?? {});
    assert.ok(!status.includes('"isError":true') && status.includes("result"), status);
    const noted = JSON.stringify(got.get(3) ?? {});
    assert.ok(!noted.includes('"isError":true'), noted);
    const recalled = JSON.stringify(got.get(4) ?? {});
    assert.ok(!recalled.includes('"isError":true'), recalled);
    // Facts mode's answer is labeled lines in `answer`, the matched count beside it.
    assert.ok(recalled.includes("Brompton"), `recall did not return the note: ${recalled}\n${res.stderr}`);
    assert.ok(recalled.includes('\\"matched\\": 1'), `facts mode did not count one match: ${recalled}`);
  });

  test("one sentence in Japanese, Chinese, Thai and Korean is kept, and a word of each refused (Intl.Segmenter)", () => {
    const keep = ["母は京都に住んでいる。", "我妈妈住在北京。", "แม่ของฉันอยู่ที่เชียงใหม่", "엄마는 부산에 사신다.", "Yukiは東京で働いている。"];
    const refuse = ["プレースホルダー", "占位符", "กรุงเทพ", "감사합니다"];
    const res = run(
      SERVE,
      [],
      rpc([...INIT, ...[...keep, ...refuse].map((text, i) => ({ jsonrpc: "2.0", id: 10 + i, method: "tools/call", params: { name: "remember", arguments: { content: text, kind: "fact" } } }))]),
      childEnv({ COUNTERPARTS_DATA_DIR: join(work, "words"), COUNTERPARTS_CONFIG: config }),
    );
    assert.equal(res.code, 0, res.stderr);
    const got = responses(res.stdout);
    keep.forEach((t, i) => assert.ok(JSON.stringify(got.get(10 + i) ?? {}).includes('\\"stored\\": true'), `${t}: ${JSON.stringify(got.get(10 + i))}`));
    refuse.forEach((t, i) => assert.match(JSON.stringify(got.get(10 + keep.length + i) ?? {}), /content-too-(short|few-words)/, t));
  });

  test("the store is private under Node: a new store, the server's writes and a backup copy (R1)", () => {
    // In this process, under a loose umask: the core's own modes (the store
    // 0700, a new database 0600 with its -wal/-shm, a VACUUM INTO copy 0600).
    const dir = join(work, "private", "store");
    const prev = process.umask(0o022);
    try {
      const s = Store.open({ dir });
      s.put({ type: "memory", kind: "fact", body: "The node privacy canary: the kettle is on the left.", salience: { claimed: 0.5 }, origin: { session: "node-smoke-p", scope: work } });
      s.close();
    } finally {
      process.umask(prev);
    }
    const mode = (p: string): number => statSync(p).mode & 0o777;
    assert.equal(mode(dir), 0o700);
    for (const f of readdirSync(dir).filter((n) => n.startsWith("counterparts.sqlite"))) assert.equal(mode(join(dir, f)), 0o600, f);
    // The console as a child under umask 022: its own umask (077) and
    // `vacuumInto`'s chmod make the backup private.
    const out = join(work, "private", "backup");
    const cli = fileURLToPath(new URL("../src/adapters/cli/bin/counterparts.ts", import.meta.url));
    const res = spawnSync(
      "/bin/sh",
      ["-c", 'umask 022; exec "$@"', "sh", process.execPath, ...scriptArgs(cli, process.execPath), "backup", "--dir", dir, "--out", out],
      { env: childEnv(), cwd: work, encoding: "utf8", timeout: 60_000 },
    );
    assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}`);
    const walk = (p: string): string[] => {
      const st = statSync(p);
      const here = (st.mode & 0o077) === 0 ? [] : [`${p} ${(st.mode & 0o777).toString(8)}`];
      return st.isDirectory() ? [...here, ...readdirSync(p).flatMap((n) => walk(join(p, n)))] : here;
    };
    assert.deepEqual(walk(out), []);
    assert.deepEqual(walk(dir), []);
  });

  test("a SessionStart hook runs end to end and injects a wake", () => {
    const payload = JSON.stringify({
      hook_event_name: "SessionStart",
      session_id: "node-smoke-1",
      cwd: work,
      source: "startup",
      transcript_path: join(work, "transcript.jsonl"),
    });
    const res = run(HOOK, ["--config", config], payload, childEnv());
    assert.equal(res.code, 0, res.stderr);
    // Plain text is the context; the JSON form carries it beside a notice for
    // the person (`envelope.ts`), which this store may or may not have.
    const context = res.stdout.trimStart().startsWith("{")
      ? ((JSON.parse(res.stdout) as { hookSpecificOutput?: { additionalContext?: string } }).hookSpecificOutput
          ?.additionalContext ?? "")
      : res.stdout;
    assert.match(context, /^Now: /m, res.stdout);
  });

  test("install names Node in what it writes, and reads it back as ours", () => {
    const hook = hookCommand(undefined, process.execPath);
    assert.ok(hook.includes("--import") && hook.includes(NODE_HOOKS), hook);
    assert.ok(!hook.includes(" run "), hook);
    assert.ok(isOurHookCommand(hook), hook);
    assert.ok(isOurHookCommand(hookCommand(config, process.execPath)));
    assert.ok(runCommand(SERVE, process.execPath).endsWith(`"${SERVE}"`));
  });

  test("a night child that fails signed out says why on the row (R4, 2026-10-27), through the real runner and a stand-in claude", async () => {
    const dir = join(work, "night-r4");
    const bin = join(work, "night-r4-bin");
    mkdirSync(dir, { recursive: true });
    mkdirSync(bin, { recursive: true });
    const result = JSON.stringify({ type: "result", subtype: "success", is_error: true, api_error_status: null, terminal_reason: "api_error", result: "Not logged in · Please run /login", usage: { input_tokens: 0, output_tokens: 0 } });
    const stub = join(bin, "claude");
    writeFileSync(stub, ["#!/bin/sh", "cat > /dev/null", `printf '%s\\n' '${result}'`, "echo 'token=abcd1234wxyz5678' >&2", "exit 1"].join("\n"), "utf8");
    chmodSync(stub, 0o755);
    const cfg = { dataDir: dir, identity: { name: "Mike" }, injectionBudgetBytes: 20_000 };
    const seed = openNightCounterpart(cfg);
    try {
      seed.store.advanceClock("2026-09-10");
      for (let d = 11; d <= 20; d += 1) seed.store.advanceClock(`2026-09-${String(d)}`);
      for (const body of ["The migration runs before the container boots.", "Mike talks decisions through out loud.", "I say what I do not know first.", "Seat the valve before the pump runs."]) {
        const day = seed.store.livedDay();
        seed.store.put({ type: "memory", kind: "fact", body, salience: { relevance: 0.6, emotional: 0.3, predictive: 0.6 }, physics: { birthDay: day, lastUsedDay: day } });
      }
    } finally {
      seed.close();
    }
    const out = await runNight({ open: () => openNightCounterpart(cfg), config: cfg, run: "nrn_node_r4", session: "s1", scope: work, kind: { kind: "night" }, baseEnv: { PATH: "/usr/bin:/bin" }, command: stub });
    assert.equal(out.state, "could-not-start");
    assert.equal(out.reason, "signed-out");
    assert.equal(out.detail, "api_error: Not logged in · Please run /login");
    assert.equal(nightRunWords(out), "Claude Code was signed out: api_error: Not logged in · Please run /login");
    const c = openNightCounterpart(cfg);
    try {
      assert.equal(c.dreams.nightRun()?.reason, "signed-out");
    } finally {
      c.close();
    }
  });

  test("a watchdog counts time awake (NT1): stopped past it with SIGSTOP, a real waiter gets the rest of its time", async () => {
    const fixture = fileURLToPath(new URL("./fixtures/awake-child.ts", import.meta.url));
    const child = spawn(process.execPath, [...scriptArgs(fixture, process.execPath), "800", "50", "500"], { stdio: ["ignore", "pipe", "ignore"] });
    let out = "";
    const ready = new Promise<void>((done) => {
      child.stdout.on("data", (b: Buffer) => {
        out += b.toString("utf8");
        if (out.includes("ready")) done();
      });
    });
    const closed = new Promise<void>((done) => child.on("close", () => done()));
    await ready;
    await delay(150);
    child.kill("SIGSTOP");
    await delay(2_000);
    child.kill("SIGCONT");
    await closed;
    const r = JSON.parse(out.trim().split("\n").at(-1) ?? "{}") as { ms: number; timedOut: boolean };
    assert.equal(r.timedOut, true);
    assert.ok(r.ms >= 2_700, `killed at ${String(r.ms)} ms: the stop was charged`);
  });

  test("the update check's request runs under Node: a stub answer read, an endless body cut at the cap, a hang timed out (U1b)", async () => {
    const answer = (body: BodyInit) => async () => new Response(body, { status: 200 });
    const ok = await fetchLatest({ fetch: answer(JSON.stringify({ version: "0.9.1", counterparts: { updates: { tellBelow: "0.9.0" } } })) });
    assert.deepEqual(ok, { ok: true, latest: "0.9.1", tellBelow: "0.9.0", urgentBelow: null, tellBehind: 3, plugin: true });
    const endless = new ReadableStream<Uint8Array>({ pull: (c) => c.enqueue(new Uint8Array(4096)) });
    assert.deepEqual(await fetchLatest({ fetch: answer(endless) }), { ok: false, code: "too-large" });
    const hang = (_u: string, init: RequestInit) =>
      new Promise<Response>((_, reject) => init.signal?.addEventListener("abort", () => reject(new Error("aborted"))));
    assert.deepEqual(await fetchLatest({ fetch: hang, timeoutMs: 30 }), { ok: false, code: "timeout" });
  });

  test("import's look at a file reads it immutable under Node, writing nothing beside it, and its trigger sweep runs (OWN2)", () => {
    const dir = join(work, "import-look");
    const c = Counterpart.open({ dir, snapshotsDir: join(work, "import-look-snaps") });
    c.close();
    const file = join(work, "import-look.sqlite");
    writeFileSync(file, readFileSync(join(dir, "counterparts.sqlite")));
    const r = checkDatabase(file, file, {});
    assert.ok(r.ok, r.ok ? "" : r.why);
    assert.deepEqual(readdirSync(work).filter((n) => n.startsWith("import-look.sqlite-")), []);
    dropTriggersAndViews(file);
    const again = checkDatabase(file, file, {});
    assert.ok(again.ok, again.ok ? "" : again.why);
  });

  // P8 lane S: the transcript index needs FTS5. Where this runtime's SQLite has
  // it, the index answers; where it has none, the open says so (no second
  // engine). The line printed is the measurement for the runtimes we can't run here.
  test("the transcript index: FTS5 present answers a search, absent says unavailable", () => {
    const has = ftsAvailable();
    process.stdout.write(`# transcript index: FTS5 ${has ? "available" : "UNAVAILABLE"} on ${process.version} ${process.platform}\n`);
    const o = openTranscriptIndex(join(work, "cache", "transcripts.sqlite"));
    if (!has) {
      assert.equal(o.ok, false);
      return;
    }
    assert.ok(o.ok);
    if (!o.ok) return;
    const at = Date.now() - 60_000;
    o.index.refresh([memoryTranscripts("t", [{ session: "s", seq: 0, at, who: "owner", text: "the heron deployments shipped" }], { s: "/w" })], { now: Date.now(), deadline: Date.now() + 5000 });
    assert.equal(o.index.search("heron", () => true).hits.length, 1);
    o.index.close();
  });

  test("meaning mode arranges a card's arc in this process", () => {
    const c = Counterpart.open({ dir: join(work, "meaning"), snapshotsDir: join(work, "meaning-snaps") });
    try {
      const card = c.schemas.mention({ name: "Ada", kind: "person", source: "Ada", chunkRef: "card-Ada", aliases: [], day: c.store.livedDay() });
      assert.ok(card.ok, String(card.reason));
      // A claim, as the mint seam always leaves one (2026-10-10): a raw put that
      // claims nothing stands below reach, and meaning mode lists it as faded.
      const id = c.store.put({ type: "memory", kind: "fact", body: "Ada shipped the parser today.", salience: { claimed: 0.5 }, origin: { session: "node-smoke-m", scope: work } });
      const r = meaningRecall({ counterpart: c, sessionId: "node-smoke-m" }, "What has Ada been to me?");
      assert.equal(r.reason, "answered");
      assert.ok(r.shown.includes(id), JSON.stringify(r.shown));
      assert.match(renderMeaning(r), /^Ada · 1 session with no chapter · 1 moment/);
    } finally {
      c.close();
    }
  });
});
