/**
 * `counterparts export --move-up <file>` (UP1, 2026-12-03): the file hosted's
 * "Bring your local memory" takes. Through the console's own `run`:
 *
 *   - the file is gzip of a plain Counterparts database, mode 600, with the
 *     memories, the folders (`folder_projects`, a memory's `origin_scope`) and
 *     the writer's version in `meta`; `gate_session` is empty in it and still
 *     full in the store, which is only read;
 *   - over the limit, old unlatched telemetry is trimmed on the copy and said;
 *     latched rows and recent ones stay;
 *   - a passphrase, `--out` or `--markdown` beside it is refused by name, and
 *     an existing file isn't replaced without `--overwrite`.
 *
 * Hermetic: one temp dir per test; every store named with --dir.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

import { run } from "../src/adapters/cli/index.js";
import type { Io } from "../src/adapters/cli/index.js";
import { HOSTED_QUOTA_BYTES, MOVE_UP_VERSION_KEY, moveUpExport } from "../src/adapters/cli/move-up.js";
import { DEFAULT_HOST } from "../src/adapters/hosts.js";
import { openServer } from "../src/adapters/mcp/index.js";
import type { SpawnPlan } from "../src/adapters/spawn.js";
import { Store } from "../src/core/store/index.js";

let root = "";
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "cp-up1-")));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function consoleIo(): { io: Io; out: string[]; err: string[] } {
  const out: string[] = [];
  const err: string[] = [];
  return { io: { out: (l) => out.push(l), err: (l) => err.push(l) }, out, err };
}

/** A local store with two memories, one in a folder, and a session's recall state. */
export async function localStore(dir: string): Promise<{ heron: string; kiln: string }> {
  const server = openServer({ dir, host: DEFAULT_HOST, env: {}, lifecycle: { spawner: (_p: SpawnPlan) => ({ pid: 4242 }) }, manifestVersion: () => null });
  let heron = "";
  let kiln = "";
  try {
    const a = await server.call("remember", { session: "s1", title: "Heron by the mill pond", text: "The heron nests by the mill pond every April." });
    heron = String((a.structuredContent as Record<string, unknown>)["id"]);
    const b = await server.call("remember", { session: "s1", title: "The kiln project", text: "The pottery kiln build uses firebrick from the old mill." });
    kiln = String((b.structuredContent as Record<string, unknown>)["id"]);
  } finally {
    server.counterpart.close();
  }
  const db = new Database(join(dir, "counterparts.sqlite"));
  try {
    db.run("INSERT INTO folder_projects (folder, project_id, via, created_at) VALUES (?, ?, ?, ?)", ["/work/kiln", "proj-kiln", "test", Date.now()]);
    db.run("UPDATE memories SET origin_scope = ? WHERE id = ?", ["/work/kiln", kiln]);
    db.run("INSERT INTO gate_session (session_id, kind, ref, turn, value, last_day) VALUES (?, ?, ?, ?, ?, ?)", ["s1", "cues", "t1", 1, "heron mill pond", 0]);
  } finally {
    db.close();
  }
  return { heron, kiln };
}

function opened(gz: string): Database {
  const plain = join(root, "opened.sqlite");
  writeFileSync(plain, gunzipSync(readFileSync(gz)));
  return new Database(plain, { readonly: true });
}

describe("UP1: export --move-up", () => {
  test("one gzipped database, private, folders kept, per-session state left out, the store itself untouched", async () => {
    const dir = join(root, "store");
    const { heron, kiln } = await localStore(dir);
    const c = consoleIo();
    const code = await run(["export", "--move-up", join(root, "out", "mine"), "--dir", dir], { io: c.io, env: {} });
    expect({ code, err: c.err }).toEqual({ code: 0, err: [] });
    const file = join(root, "out", "mine.sqlite.gz");
    expect(existsSync(file)).toBe(true);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    const said = c.out.join("\n");
    expect(said).toContain("NOT encrypted");
    expect(said).toContain("Left out: 1 rows of per-session recall state");
    expect(said).toContain("Folders travel as they are");
    expect(said).toContain("Bring your local memory");
    expect(said).not.toContain("Trimmed");

    const db = opened(file);
    try {
      const ids = db.query("SELECT id FROM memories").all().map((r) => (r as { id: string }).id);
      expect(ids).toContain(heron);
      expect(ids).toContain(kiln);
      expect(db.query("SELECT origin_scope AS s FROM memories WHERE id = ?").get(kiln)).toEqual({ s: "/work/kiln" });
      expect(db.query("SELECT project_id AS p FROM folder_projects WHERE folder = '/work/kiln'").get()).toEqual({ p: "proj-kiln" });
      expect(db.query("SELECT COUNT(*) AS n FROM gate_session").get()).toEqual({ n: 0 });
      expect((db.query("SELECT value FROM meta WHERE key = ?").get(MOVE_UP_VERSION_KEY) as { value: string }).value).toMatch(/\d+\.\d+/);
    } finally {
      db.close();
    }
    // The store in use: only read.
    const live = new Database(join(dir, "counterparts.sqlite"), { readonly: true });
    try {
      expect(live.query("SELECT COUNT(*) AS n FROM gate_session").get()).toEqual({ n: 1 });
      expect(live.query("SELECT COUNT(*) AS n FROM meta WHERE key = ?").get(MOVE_UP_VERSION_KEY)).toEqual({ n: 0 });
    } finally {
      live.close();
    }

    // An existing file isn't replaced without --overwrite.
    const again = consoleIo();
    expect(await run(["export", "--move-up", file, "--dir", dir], { io: again.io, env: {} })).toBe(2);
    expect(again.err.join("\n")).toContain("--overwrite");
    expect(await run(["export", "--move-up", file, "--overwrite", "--dir", dir], { io: consoleIo().io, env: {} })).toBe(0);
  });

  test("a file inside the store is refused; one in the folder that holds the store is fine", async () => {
    const dir = join(root, "store");
    await localStore(dir);
    const c = consoleIo();
    expect(await run(["export", "--move-up", join(dir, "inside"), "--dir", dir], { io: c.io, env: {} })).toBe(2);
    expect(c.err.join("\n")).toContain("refusing to write inside");
    expect(existsSync(join(dir, "inside.sqlite.gz"))).toBe(false);
    expect(await run(["export", "--move-up", join(root, "beside"), "--dir", dir], { io: consoleIo().io, env: {} })).toBe(0);
    expect(existsSync(join(root, "beside.sqlite.gz"))).toBe(true);
  });

  test("a passphrase, --out or --markdown beside it is refused by name, and nothing is written", async () => {
    const dir = join(root, "store");
    await localStore(dir);
    const pf = join(root, "pass.txt");
    writeFileSync(pf, "correct horse\n", { mode: 0o600 });
    for (const extra of [["--passphrase-file", pf], ["--out", join(root, "x")], ["--markdown"]]) {
      const c = consoleIo();
      const code = await run(["export", "--move-up", join(root, "m"), ...extra, "--dir", dir], { io: c.io, env: {} });
      expect(code).not.toBe(0);
      expect(c.err.join("\n")).toContain(extra[0]!);
      expect(existsSync(join(root, "m.sqlite.gz"))).toBe(false);
    }
  });

  test("over the limit: old unlatched telemetry is trimmed on the copy, said with its cost; latched and recent rows stay", async () => {
    const dir = join(root, "store");
    await localStore(dir);
    const db = new Database(join(dir, "counterparts.sqlite"));
    try {
      const pad = "x".repeat(2000);
      const ins = db.prepare("INSERT INTO events (at, day, name, ref, dedup_key, payload) VALUES (?, ?, ?, ?, ?, ?)");
      for (let day = 1; day <= 40; day++) for (let i = 0; i < 20; i++) ins.run(Date.now(), day, "recall.decision", null, null, `{"p":"${pad}"}`);
      ins.run(Date.now(), 1, "sleep.prune", null, "latched-1", "{}");
    } finally {
      db.close();
    }
    const store = Store.open({ dir, observer: true });
    try {
      const size = statSync(join(dir, "counterparts.sqlite")).size;
      const r = await moveUpExport(store, { file: join(root, "small"), version: "0.0.1", quotaBytes: Math.floor(size * 0.8) });
      expect(r.reason).toBe("");
      expect(r.trimmedEvents).toBeGreaterThan(0);
      expect(r.keptFromDay).toBe(27);
      const copy = opened(r.file);
      try {
        expect(copy.query("SELECT MIN(day) AS d FROM events WHERE dedup_key IS NULL AND name = 'recall.decision'").get()).toEqual({ d: 27 });
        expect(copy.query("SELECT COUNT(*) AS n FROM events WHERE dedup_key = 'latched-1'").get()).toEqual({ n: 1 });
      } finally {
        copy.close();
      }
      const { moveUpLines } = await import("../src/adapters/cli/move-up.js");
      expect(moveUpLines(r, 0).join("\n")).toContain("Trimmed to fit");
    } finally {
      store.close();
    }
    expect(HOSTED_QUOTA_BYTES).toBe(100 * 1024 * 1024);
  });
});
