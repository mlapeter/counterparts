/**
 * CORE'S SERVER SIDE, BUNDLED (2027-01-01, for fewer and smaller files: it was
 * 430, 14 MB). The `counterparts` plugin our marketplace ships
 * carries its TypeScript bundled (tools/plugin-bundle/bundle-js.ts, "CORE,
 * BUNDLED AS THE `.ts` TREE IT WAS"): a few dozen chunks, and a stub at the own
 * path of each script something starts. Two things it must not lose: it is not
 * the directory flavor (which the code tells by `.js`), and it runs under Node
 * as well as Bun. These check the plan, then the written plugin through its own
 * launcher, on both.
 *
 * Hermetic: a temp folder holds the bundle, the home and the store.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";

import { CHUNK_DIR, MARK, bundleSync, entryOutput, entryStub, markModuleUrl } from "../tools/plugin-bundle/bundle-js.js";
import { MAX_INSPECTED_BYTES, REPO, bunOnlyProblems, bundlePaths, isBundled, leftOutInUse, planBundle, traceFiles, writeBundle } from "../tools/plugin-bundle/build.js";

const core = planBundle(REPO, "core");
const paths = bundlePaths(core);
const js = paths.filter((p) => p.startsWith(`${CHUNK_DIR}/`));
const SCRIPTS = [
  "src/adapters/claude-code/bin/hook.ts",
  "src/adapters/claude-code/bin/nightly.ts",
  "src/adapters/claude-code/bin/runner.ts",
  "src/adapters/cli/bin/counterparts.ts",
  "src/adapters/codex/bin/hook.ts",
  "src/adapters/mcp/bin/serve.ts",
];

/** A Node new enough to run Counterparts, where this machine keeps one; null without. */
function findNode(): string | null {
  const versions = (dir: string, tail: string): string[] => (existsSync(dir) ? readdirSync(dir).map((v) => join(dir, v, tail)) : []);
  const tools = process.env["RUNNER_TOOL_CACHE"];
  const onPath = Bun.which("node") ?? "";
  const tries = [
    onPath,
    "/opt/homebrew/bin/node",
    "/usr/local/bin/node",
    // nvm's other versions, beside the one on PATH (the suite's HOME may be a throwaway).
    ...(onPath.includes("/.nvm/") ? versions(join(onPath, "../../.."), "bin/node") : []),
    ...(tools === undefined ? [] : [...versions(join(tools, "node"), "x64/bin/node"), ...versions(join(tools, "node"), "arm64/bin/node")]),
  ];
  for (const t of tries) {
    if (t === "" || !existsSync(t)) continue;
    const m = /^v(\d+)\.(\d+)/.exec(spawnSync(t, ["--version"], { encoding: "utf8" }).stdout ?? "");
    if (m === null) continue;
    const [major, minor] = [Number(m[1]), Number(m[2])];
    if (major > 23 || (major === 22 && minor >= 15) || (major === 23 && minor >= 5)) return t;
  }
  return null;
}
const NODE = findNode();

describe("the plan", () => {
  test("TypeScript is left only as the stubs of the scripts something starts; the rest is under src/chunks/", () => {
    expect(paths.filter(isBundled)).toEqual(SCRIPTS);
    for (const s of SCRIPTS) expect(core.generated[s]).toBe(entryStub(s, CHUNK_DIR));
    expect(js.length).toBeGreaterThan(30);
    expect(paths).toContain("src/adapters/plugin-run.sh");
    for (const m of ["launch.mjs", "node-hooks.mjs", "claude-code/bin/hook.mjs", "mcp/bin/serve.mjs", "cli/bin/counterparts.mjs"]) expect(core.copied).toContain(`src/adapters/${m}`);
  });

  test("no file is over 256 KiB but the vendored three.js, and the page's JavaScript is split to keep it so", () => {
    const over = paths.filter((p) => {
      const text = core.generated[p];
      return (text === undefined ? statSync(join(REPO, core.placed[p] ?? p)).size : Buffer.byteLength(text)) > MAX_INSPECTED_BYTES;
    });
    expect(over).toEqual(["src/adapters/dashboard/web/shared/vendor/three.module.min.js"]);
  });

  test("it does not read as the directory flavor: none of its files, and every module's own URL is its source's", () => {
    // host-wiring.ts tells that flavor by these; runtime.ts by its own URL's extension (TRANSPILED).
    expect(paths.filter((p) => p === "src/adapters/runtime.js" || p === "src/adapters/npm-live.js")).toEqual([]);
    const urls: string[] = [];
    const guarded: string[] = [];
    for (const f of js) {
      const text = core.generated[f]!;
      expect(text).not.toContain(MARK);
      const at = (rel: string): string => posix.join(posix.dirname(f), rel);
      for (const m of text.matchAll(/new URL\("([^"]+)", import\.meta\.url\)/g)) urls.push(at(m[1]!));
      for (const m of text.matchAll(/isEntryPoint\d*\(process\.argv\[1\], new URL\("([^"]+)", import\.meta\.url\)\.href\)/g)) guarded.push(at(m[1]!));
    }
    expect(urls).toContain("src/adapters/runtime.ts");
    expect(urls.filter((u) => u.endsWith(".js"))).toEqual([]);
    expect(guarded.sort()).toEqual(SCRIPTS);
  });

  test("it holds every traced source that carries code, and every file it imports is there", () => {
    const sources = traceFiles(REPO, "core").files.filter(isBundled);
    const inputs = core.bundled!.inputs;
    expect(inputs.filter((i) => isBundled(i) && !sources.includes(i))).toEqual([]);
    expect(leftOutInUse(REPO, sources, inputs)).toEqual([]);
    // The check can see one: a module every other leans on, taken out.
    expect(leftOutInUse(REPO, sources, inputs.filter((i) => i !== "src/adapters/runtime.ts")).length).toBeGreaterThan(5);
    const named = [...SCRIPTS, ...js].flatMap((f) =>
      [...core.generated[f]!.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)"(\.{1,2}\/[^"]+)"/g)].map((m) => posix.join(posix.dirname(f), m[1]!)),
    );
    expect([...new Set(named)].filter((n) => !paths.includes(n))).toEqual([]);
  });

  test("the same sources make the same bytes: a second build is the first (a release compares them)", () => {
    const again = bundleSync({ repo: REPO, entries: SCRIPTS, moduleExt: ".ts", entryDir: CHUNK_DIR });
    expect(again.problems).toEqual([]);
    expect(Object.keys(again.outputs).sort()).toEqual(js);
    expect(js.filter((f) => again.outputs[f] !== core.generated[f])).toEqual([]);
  }, 60_000);

  test("the pieces: where an entry lands, its stub, the URL it keeps, and what Node could not run", () => {
    expect(entryOutput("src/a/bin/x.ts")).toBe("src/a/bin/x.js");
    expect(entryOutput("src/a/bin/x.ts", "src/chunks")).toBe("src/chunks/a/bin/x.js");
    expect(entryStub("src/a/bin/x.ts", "src/chunks")).toContain('\nimport "../../chunks/a/bin/x.js";\n');
    expect(markModuleUrl("src/a.ts", "import.meta.url", ".ts").text).toBe(`${MARK}("src/a.ts")`);
    expect(bunOnlyProblems({ "a.js": 'var __require = import.meta.require;\nexport { __require };\nimport { x } from "./bun.js";\n' })).toEqual([]);
    expect(bunOnlyProblems({ "a.js": 'const y = __require("y");\n', "b.js": 'import { Database } from "bun:sqlite";\n' })).toHaveLength(2);
  });
});

describe("written, started by its own launcher", () => {
  let work = "";
  let out = "";
  beforeAll(() => {
    work = realpathSync(mkdtempSync(join(tmpdir(), "counterparts-core-js-")));
    out = join(work, "bundle");
    writeBundle(core, out);
  });
  afterAll(() => {
    rmSync(work, { recursive: true, force: true });
  });

  for (const [name, runtime] of [["Bun", process.execPath], ["Node", NODE]] as const) {
    // No Node 22.15+ on this machine: said as a skip, not passed.
    test.skipIf(runtime === null)(`${name}: a session wakes, the server lists its tools, a note is recalled, doctor reads it as the launcher's plugin`, () => {
      const home = join(work, `home-${name}`);
      const project = join(home, "project");
      const store = join(home, "cp", "store");
      const config = join(home, "cp", "claude-code.json");
      mkdirSync(project, { recursive: true });
      const launch = (args: string[], input = "") =>
        spawnSync("sh", [join(out, "src/adapters/plugin-run.sh"), ...args], {
          cwd: project,
          input,
          encoding: "utf8",
          timeout: 60_000,
          env: {
            HOME: home,
            PATH: "/usr/bin:/bin",
            TMPDIR: work,
            CLAUDE_PLUGIN_ROOT: out,
            COUNTERPARTS_RUNTIME: runtime!,
            COUNTERPARTS_BINARY_DOWNLOAD: "off",
            COUNTERPARTS_UPDATE_CHECK: "off",
            COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1",
            COUNTERPARTS_CONFIG: config,
            COUNTERPARTS_DATA_DIR: store,
          },
        });
      const install = launch(["cli", "install", "--config", config, "--name", "Loop", "--no-connect"]);
      expect([install.status, install.stderr]).toEqual([0, ""]);
      const wake = launch(["hook"], JSON.stringify({ hook_event_name: "SessionStart", session_id: "s1", cwd: project, source: "startup" }));
      expect(wake.status).toBe(0);
      expect(wake.stdout).toContain("Now:");
      const rpc = [
        { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {} } },
        { jsonrpc: "2.0", method: "notifications/initialized" },
        { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
        { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "note", arguments: { text: "The kettle in the studio is blue enamel." } } },
        { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "recall", arguments: { question: "which kettle is in the studio?", mode: "facts" } } },
      ];
      const mcp = launch(["mcp"], `${rpc.map((r) => JSON.stringify(r)).join("\n")}\n`);
      const reply = (id: number): string => mcp.stdout.split("\n").find((l) => l.includes(`"id":${String(id)}`)) ?? mcp.stderr;
      for (const tool of ["remember", "recall", "session_end"]) expect(reply(2)).toContain(`"name":"${tool}"`);
      expect(reply(4)).toContain("blue enamel");
      const doctor = launch(["cli", "doctor", "--config", config, "--dir", store]);
      expect(doctor.stdout).toMatch(/0 red, \d+ amber, \d+ green\./);
      expect(doctor.stderr).toBe("");
      // The flavor that never reads ~/.claude.json has no registration to speak of; this one looks.
      expect(doctor.stdout).toContain(".claude.json");
    }, 120_000);

    test.skipIf(runtime === null)(`${name}: every chunk loads on its own, the ones loaded on demand too`, () => {
      const home = join(work, `home-load-${name}`);
      mkdirSync(home, { recursive: true });
      // One process for them all: what is asked is that each file parses and links.
      // No entry's main-script guard fires (the script is `-e`).
      const code = `for (const f of ${JSON.stringify(js.map((f) => join(out, f)))}) { try { await import(f); } catch (e) { console.log(f, String(e)); } } process.exit(0);`;
      const args = name === "Bun" ? ["--no-install", "-e", code] : ["--import", join(out, "src/adapters/node-hooks.mjs"), "--input-type=module", "-e", code];
      const r = spawnSync(runtime!, args, { encoding: "utf8", timeout: 60_000, cwd: work, env: { HOME: home, PATH: "/usr/bin:/bin", COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1", COUNTERPARTS_UPDATE_CHECK: "off" } });
      expect([r.status, r.stdout.trim(), r.stderr.trim()]).toEqual([0, "", ""]);
    }, 90_000);
  }
});
