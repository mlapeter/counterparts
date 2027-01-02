/**
 * WHICH FOLDER AN OPEN MEANS (2027-01-01, `store/paths.ts#chosenDir`). A
 * mistake in the argument used to open the person's own store; now it is
 * refused in words. A call that names no folder still means the default, and
 * every door a person's install uses still opens it: the console, both hosts'
 * hooks, the memory server and the worker, each run as its own process with a
 * temp HOME and the explicit-dir guard off, which is how an install runs.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { loadConfig } from "../src/adapters/config.js";
import { Dashboard } from "../src/adapters/dashboard/index.js";
import { launchOptions } from "../src/adapters/mcp/bin/serve.js";
import { openServer } from "../src/adapters/mcp/index.js";
import { Counterpart } from "../src/core/counterpart.js";
import { SpanBuffer } from "../src/core/remember/spans.js";
import { Store, StoreError } from "../src/core/store/index.js";

let top: string;
beforeEach(() => {
  top = realpathSync(mkdtempSync(join(tmpdir(), "counterparts-folder-")));
});
afterEach(() => {
  rmSync(top, { recursive: true, force: true });
});

describe("a mistake in the argument", () => {
  const refusal = (f: () => unknown): { code: string; passed: unknown } => {
    try {
      f();
    } catch (err) {
      if (err instanceof StoreError) return { code: err.code, passed: err.detail["passed"] };
      throw err;
    }
    throw new Error("it opened");
  };
  const openers: [string, (o: unknown) => unknown][] = [
    ["Store.open", (o) => Store.open(o as never)],
    ["Counterpart.open", (o) => Counterpart.open(o as never)],
    ["SpanBuffer", (o) => new SpanBuffer(o as never)],
    ["openServer", (o) => openServer(o as never)],
    ["Dashboard.open", (o) => Dashboard.open(o as never)],
  ];
  for (const [name, open] of openers) {
    test(`${name} refuses it, says what was passed, and opens nothing`, () => {
      // A folder the environment names is no excuse either: the caller meant another.
      const prior = process.env["COUNTERPARTS_DATA_DIR"];
      process.env["COUNTERPARTS_DATA_DIR"] = join(top, "default");
      try {
        for (const [given, said] of [
          ["/a/folder", 'the string "/a/folder" instead of options'],
          [null, "null instead of options"],
          ["a line somebody wrote", "a string of 21 characters instead of options"],
          [7, "a number instead of options"],
          [["/a/folder"], "a list instead of options"],
          [{ dir: undefined }, "dir: undefined"],
          [{ dir: null, observer: true }, "dir: null"],
          [{ dir: "" }, "dir: a blank string"],
          [{ dir: "  " }, "dir: a blank string"],
          [{ dir: 7 }, "dir: a number"],
          [{ dir: new URL("file:///a/folder") }, "dir: an object"],
          [{ dataDir: "/a/folder" }, "dataDir, which is not an option"],
          [{ path: "/a/folder", observer: true }, "path, which is not an option"],
        ] as const) {
          expect([said, refusal(() => open(given))]).toEqual([said, { code: "DIR_ARGUMENT_REFUSED", passed: said }]);
        }
        expect(readdirSync(top)).toEqual([]);
      } finally {
        if (prior === undefined) delete process.env["COUNTERPARTS_DATA_DIR"];
        else process.env["COUNTERPARTS_DATA_DIR"] = prior;
      }
    });
  }

  test("a missing value where the options go is a mistake; no argument at all is the default", () => {
    const missing = undefined as unknown as { dir: string };
    expect(refusal(() => Store.open(missing))).toEqual({ code: "DIR_ARGUMENT_REFUSED", passed: "undefined instead of options" });
    expect(refusal(() => Counterpart.open(missing))).toEqual({ code: "DIR_ARGUMENT_REFUSED", passed: "undefined instead of options" });
  });

  test("a blank folder in the configuration, the environment or a flag is none, and is never passed on", () => {
    for (const blank of ["", "  "]) {
      expect("dataDir" in loadConfig({ dataDir: blank }).config).toBe(false);
      expect("dir" in launchOptions(["--dir", blank], {})).toBe(false);
      expect("dir" in launchOptions([], { COUNTERPARTS_DATA_DIR: blank })).toBe(false);
    }
  });
});

describe("a person's install, which names no folder, still opens its own store", () => {
  const SRC = fileURLToPath(new URL("../src/adapters/", import.meta.url));
  /** One door in a HOME of its own, as an install runs it; where each store file ended up. */
  function door(script: string, args: string[], o: { stdin?: string; config?: unknown; init?: boolean } = {}): { status: number | null; stores: string[]; stderr: string } {
    const home = join(top, "home");
    const work = join(top, "work");
    mkdirSync(join(home, ".counterparts"), { recursive: true });
    mkdirSync(work);
    if (o.config !== undefined) writeFileSync(join(home, ".counterparts", "claude-code.json"), JSON.stringify(o.config));
    // The guard is off here and nowhere else: this is the default itself, under a temp HOME.
    const env = { PATH: process.env["PATH"] ?? "", HOME: home, TZ: "UTC", COUNTERPARTS_UPDATE_CHECK: "off" };
    const run = (s: string, a: string[], input = "") => spawnSync(process.execPath, [join(SRC, s), ...a], { cwd: work, env, input, encoding: "utf8", timeout: 30_000 });
    if (o.init === true) expect(run("cli/bin/counterparts.mjs", ["init"]).status).toBe(0);
    const r = run(script, args, o.stdin);
    const stores = (readdirSync(top, { recursive: true }) as string[]).filter((f) => f.endsWith("counterparts.sqlite") && !f.includes("snapshots"));
    return { status: r.status, stores, stderr: r.stderr };
  }
  const OWN = [join("home", ".counterparts", "store", "counterparts.sqlite")];
  const wakes = JSON.stringify({ hook_event_name: "SessionStart", session_id: "sess-doors", source: "startup", cwd: "/" });
  const rpc = [
    { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "claude-code", version: "2.1.0" } } },
    { jsonrpc: "2.0", method: "notifications/initialized" },
    { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "remember", arguments: { content: "The ferry to the north island leaves at seven.", kind: "fact" } } },
  ].map((x) => `${JSON.stringify(x)}\n`).join("");

  for (const [what, script, args, o] of [
    ["the console", "cli/bin/counterparts.mjs", ["note", "The ferry leaves at seven each morning."], { init: true }],
    ["Claude Code's hook", "claude-code/bin/hook.ts", ["session-start"], { stdin: wakes }],
    ["Claude Code's hook, its configuration naming none", "claude-code/bin/hook.ts", ["session-start"], { stdin: wakes, config: { injectionBudgetBytes: 9000 } }],
    ["Claude Code's hook, its configuration naming a blank one", "claude-code/bin/hook.ts", ["session-start"], { stdin: wakes, config: { dataDir: "" } }],
    ["Codex's hook", "codex/bin/hook.ts", ["session-start"], { stdin: wakes }],
    ["the memory server", "mcp/bin/serve.ts", [], { stdin: rpc }],
    ["the worker", "claude-code/bin/runner.ts", [], {}],
  ] as const) {
    test(what, () => {
      const r = door(script, [...args], o);
      expect(r).toMatchObject({ status: 0, stores: OWN });
      expect(r.stderr).not.toContain("REFUSED");
      expect(existsSync(join(top, "work", "counterparts.sqlite"))).toBe(false);
    }, 60_000);
  }
});
