/**
 * THE CLAUDE CODE PLUGIN PROTOTYPE (2026-10-09): its files, the launcher, the
 * double-install guard and the first run.
 *
 * Hermetic like every test here: each case mints its own temp directory with a
 * temp HOME inside it, and every child process gets a curated `env` naming
 * that HOME (`test/preload.ts`, "where this guard stops"). `PATH` is a
 * directory with nothing in it, so no `git` grades the agent's own worktree
 * and no runtime is found by accident; the launcher is pinned to this test's
 * own bun through `COUNTERPARTS_RUNTIME`.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  rmdirSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { HOOK_SCRIPT, HOST_EVENTS, MCP_SCRIPT, MCP_SERVER_NAME, readHost } from "../src/adapters/cli/install.js";
import { doctorFindings } from "../src/adapters/claude-code/doctor.js";
import type { Finding, HostReading } from "../src/adapters/claude-code/doctor.js";
import { Counterpart } from "../src/core/counterpart.js";
import { TOOL_NAMES } from "../src/adapters/mcp/tools.js";
import { Store } from "../src/core/store/index.js";
import { isOurHookCommand as wireIsOurs, readMcp } from "../src/adapters/cli/wire.js";
import { readDesktop } from "../src/adapters/cli/desktop.js";
import { readsHostUserConfig } from "../src/adapters/runtime.js";
import { HOST_SESSION_ENV } from "../src/adapters/claude-code/night-run.js";
import { NPM_MCP_NAME, claudeUserFiles, isOurHookCommand, npmWiring, pluginInstall, readOurHook, sidebarPluginRecorded } from "../src/adapters/host-wiring.js";
import {
  PACKAGE_ROOT,
  ensureFirstRun,
  firstRunLine,
  firstRunLockPath,
  firstRunNoticePath,
  hookGate,
  keepOne,
  installRoute,
  mcpGate,
  npmConsoleCommand,
  npmDoctorCommand,
  pluginDoctorLine,
  pluginOrigin,
  runningAsPlugin,
  takeFirstRunNotice,
  twiceNoticePath,
} from "../src/adapters/plugin.js";
import type { ConfigChoice } from "../src/adapters/config-path.js";
import {
  NPM_LIVE_HOOKS_MAX_AGE_MS,
  NPM_LIVE_MAX_AGE_MS,
  NPM_LIVE_NAME,
  NPM_LIVE_REFRESH_MS,
  noteNpmLive,
  npmLivePath,
  npmMarkerReading,
  npmWiringForGate,
  npmWiringFromMarker,
  readNpmLive,
  removeNpmLive,
} from "../src/adapters/npm-live.js";
import { runOnce, runnerConfig } from "../src/adapters/claude-code/bin/runner.js";
import { FIRST_SPLIT_RELEASE, versionAtLeast } from "../tools/plugin-bundle/build.js";

const ROOT = resolve(import.meta.dir, "..");
const LAUNCHER = join(ROOT, "src", "adapters", "plugin-run.sh");
const LAUNCHER_ARG = "${CLAUDE_PLUGIN_ROOT}/src/adapters/plugin-run.sh";

let work: string;
let home: string;
let project: string;
let emptyBin: string;
/** The processes' own temp directory, where the first run's lock and notice
 *  live (`plugin.ts#firstRunLockPath`): inside this test's directory, so
 *  nothing a spawned hook or server leaves there outlives the test. */
let tmp: string;

beforeEach(() => {
  work = realpathSync(mkdtempSync(join(tmpdir(), "counterparts-plugin-")));
  home = join(work, "home");
  project = join(home, "project");
  emptyBin = join(work, "bin");
  tmp = join(work, "tmp");
  mkdirSync(project, { recursive: true });
  mkdirSync(emptyBin, { recursive: true });
  mkdirSync(tmp, { recursive: true });
});

afterEach(() => {
  rmSync(work, { recursive: true, force: true });
});

function readJson(path: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
}

/** The environment Claude Code gives the plugin's processes, pointed at this
 *  test's HOME and this checkout as the plugin root. */
function pluginEnv(extra: Record<string, string> = {}): Record<string, string> {
  return {
    PATH: emptyBin,
    HOME: home,
    USERPROFILE: home,
    BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0",
    CLAUDE_PLUGIN_ROOT: ROOT,
    CLAUDE_PLUGIN_DATA: join(home, ".claude", "plugins", "data", "counterparts-counterparts"),
    CLAUDE_PROJECT_DIR: project,
    COUNTERPARTS_RUNTIME: process.execPath,
    TMPDIR: tmp,
    ...extra,
  };
}

function payload(event: string, session = "plugin-test-1"): string {
  return JSON.stringify({
    hook_event_name: event,
    session_id: session,
    cwd: project,
    transcript_path: join(project, "t.jsonl"),
    ...(event === "SessionStart" ? { source: "startup" } : {}),
    ...(event === "UserPromptSubmit" ? { prompt: "hello" } : {}),
  });
}

function launch(mode: string, input: string, env: Record<string, string>): { code: number; stdout: string; stderr: string } {
  const r = spawnSync("/bin/sh", [LAUNCHER, mode], { input, encoding: "utf8", env, timeout: 60_000 });
  return { code: r.status ?? -1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

function systemMessage(stdout: string): string | null {
  if (stdout.trim().length === 0) return null;
  const v = (JSON.parse(stdout) as Record<string, unknown>)["systemMessage"];
  return typeof v === "string" ? v : null;
}

/** A live `<runtime> run <hook.ts>` line, exactly as `connect` writes it. */
function liveHookCommand(): string {
  return `"${process.execPath}" run "${HOOK_SCRIPT}"`;
}

function writeSettings(hooks: Record<string, string[]>): void {
  mkdirSync(join(home, ".claude"), { recursive: true });
  const value: Record<string, unknown> = {};
  for (const [event, commands] of Object.entries(hooks)) {
    value[event] = [{ hooks: commands.map((command) => ({ type: "command", command })) }];
  }
  writeFileSync(join(home, ".claude", "settings.json"), JSON.stringify({ hooks: value }), "utf8");
}

function defaultChoice(): ConfigChoice {
  return { path: join(home, ".counterparts", "claude-code.json"), source: "default", refusal: null };
}

/** An environment for the first run's own child: this HOME, no guard. */
function firstRunEnv(): Record<string, string | undefined> {
  return { PATH: emptyBin, HOME: home, USERPROFILE: home, BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0", TMPDIR: tmp };
}

/** The notice a plugin's first run leaves for SessionStart, where this test's processes look for it. */
function noticeIn(): string {
  return firstRunNoticePath(defaultChoice().path, tmp);
}

// ── the files Claude Code reads ─────────────────────────────────────────────

describe("the plugin's files", () => {
  const pkg = readJson(join(ROOT, "package.json"));

  test("plugin.json names the plugin, keeps the package's version, and launches the server from the plugin root", () => {
    const manifest = readJson(join(ROOT, ".claude-plugin", "plugin.json"));
    expect(manifest["name"]).toBe("counterparts");
    // Setting `version` pins plugin users to it until it changes, so it moves
    // with the npm release and only with it.
    expect(manifest["version"]).toBe(pkg["version"]);
    const servers = manifest["mcpServers"] as Record<string, { command: string; args: string[] }>;
    expect(Object.keys(servers)).toEqual(["counterparts"]);
    expect(servers["counterparts"]).toEqual({ command: "sh", args: [LAUNCHER_ARG, "mcp"] });
  });

  test("hooks.json wires exactly the five events `install` wires, each to the launcher", () => {
    const file = readJson(join(ROOT, "hooks", "hooks.json"));
    const hooks = file["hooks"] as Record<string, { hooks: { type: string; command: string }[] }[]>;
    expect(Object.keys(hooks).sort()).toEqual([...HOST_EVENTS].sort());
    for (const event of HOST_EVENTS) {
      expect(hooks[event]).toEqual([{ hooks: [{ type: "command", command: `sh "${LAUNCHER_ARG}" hook` }] }]);
    }
  });

  test("marketplace.json pins the plugin to a release tag — never a branch, HEAD, or the checkout itself", () => {
    // A `./` source, a branch, or no `ref` at all would hand a stranger
    // whatever master holds. The pin names a release tag, and each release
    // moves it (docs/plugin.md, "Releasing"). Until the first release that
    // carries the plugin's files, it names that release, whose tag doesn't
    // exist yet, so an install fails rather than fetch unreleased code: 0.3.12
    // and earlier have no plugin to install. If #328 misses 0.3.13, raise
    // FIRST_PLUGIN_RELEASE (and the pin) to the release it ships in.
    const FIRST_PLUGIN_RELEASE = "0.3.13";
    const market = readJson(join(ROOT, ".claude-plugin", "marketplace.json"));
    expect(market["name"]).toBe("counterparts");
    const plugins = market["plugins"] as { name: string; source: unknown; version?: unknown }[];
    // Two plugins from the split's release on (docs/plugin.md "Two plugins"):
    // memory, under the name every install already has, and the sidebar. The
    // release commit that reaches FIRST_SPLIT_RELEASE adds the sidebar's entry;
    // before it, an entry would list a plugin nobody can install yet.
    const split = versionAtLeast(String(pkg["version"]), FIRST_SPLIT_RELEASE);
    expect(plugins.map((p) => p.name)).toEqual(split ? ["counterparts", "counterparts-sidebar"] : ["counterparts"]);
    // Where each may come from: this repository, or the generated bundle's
    // own repository (tools/plugin-bundle/build.ts; docs/plugin.md, "The
    // bundle"), tagged with the same release.
    const homes: Record<string, string[]> = {
      counterparts: ["https://github.com/mlapeter/counterparts.git", "https://github.com/counterparts-ai/counterparts-plugin.git"],
      "counterparts-sidebar": ["https://github.com/counterparts-ai/counterparts-sidebar.git"],
    };
    const semver = (v: string): number[] => v.replace(/^v/, "").split(".").map(Number);
    const below = (a: string, b: string): boolean => {
      const [x, y] = [semver(a), semver(b)];
      for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return (x[i] ?? 0) < (y[i] ?? 0);
      return false;
    };
    const version = String(pkg["version"]);
    const expected = below(version, FIRST_PLUGIN_RELEASE) ? `v${FIRST_PLUGIN_RELEASE}` : `v${version}`;
    for (const entry of plugins) {
      // plugin.json's version is the one Claude Code uses; one in the entry too
      // would only be a second number to keep in step.
      expect(entry.version).toBeUndefined();
      const source = entry.source as Record<string, unknown>;
      expect(typeof source).toBe("object");
      // A git URL over HTTPS, not a `github` source: Claude Code clones a
      // `github` source over SSH, which fails for anyone without a GitHub SSH key
      // ("Permission denied (publickey)", 2026-10-13). Anthropic's own marketplace
      // uses `url` sources too.
      expect(source["source"]).toBe("url");
      expect(homes[entry.name]).toContain(String(source["url"]));
      const ref = String(source["ref"] ?? "");
      // A tag shaped like a release: not main, master, HEAD, refs/…, or a sha.
      expect(ref).toMatch(/^v\d+\.\d+\.\d+$/);
      if (source["sha"] !== undefined) expect(String(source["sha"])).toMatch(/^[0-9a-f]{40}$/);
      expect(Object.keys(source).sort()).toEqual(source["sha"] === undefined ? ["ref", "source", "url"] : ["ref", "sha", "source", "url"]);
      // Both pins move together, in the release commit: memory and the
      // sidebar are one release (the sidebar reads core's status file).
      if (ref !== expected) {
        throw new Error(
          `package.json is ${version} and marketplace.json pins ${entry.name} at ${ref}; the pin must be ${expected}. ` +
            `Move the pins in the release commit: docs/plugin.md, "Releasing".`,
        );
      }
    }
  });

  test("the npm tarball is untouched: none of the plugin's own files is in `files`", () => {
    const files = pkg["files"] as string[];
    for (const f of [".claude-plugin", ".claude-plugin/", "hooks", "hooks/", "commands", "commands/"]) {
      expect(files).not.toContain(f);
    }
  });

  test("/counterparts:doctor grants exactly the one command it runs, and no plugin command grants more", () => {
    // Claude Code substitutes ${CLAUDE_PLUGIN_ROOT} in a plugin command's
    // `allowed-tools` (2.1.295), so the rule is the launcher's absolute path,
    // `cli doctor`, and nothing else — not `Bash(sh:*)`, which let any `sh …`
    // run unprompted while the command ran.
    const text = readFileSync(join(ROOT, "commands", "doctor.md"), "utf8");
    const grant = /^allowed-tools:\s*(.+)$/m.exec(text)?.[1]?.trim();
    const run = `sh "${LAUNCHER_ARG}" cli doctor`;
    expect(grant).toBe(`Bash(${run})`);
    expect(text).toContain(`\n${run}\n`);
    for (const name of readdirSync(join(ROOT, "commands"))) {
      const body = readFileSync(join(ROOT, "commands", name), "utf8");
      for (const m of body.matchAll(/^allowed-tools:\s*(.+)$/gm)) {
        expect(m[1] ?? "").not.toMatch(/:\*|\*|^Bash\s*(,|$)|Bash\(\s*\)/);
      }
    }
  });

  test("/counterparts:meet grants only the meet tool, under either server name, and runs nothing else", () => {
    // The first meeting's way in for someone with no sidebar button (quiet view,
    // or the offers stopped): it hands the model the `meet` tool's own script.
    const text = readFileSync(join(ROOT, "commands", "meet.md"), "utf8");
    const grant = /^allowed-tools:\s*(.+)$/m.exec(text)?.[1]?.trim();
    expect(grant).toBe("mcp__counterparts__meet, mcp__plugin_counterparts_counterparts__meet");
    expect(text).not.toMatch(/Bash/);
    // The names are only right while the tool, the npm server's name and the
    // plugin's own server key are: rename any of them and the grant grants nothing.
    expect(TOOL_NAMES).toContain("meet");
    expect(NPM_MCP_NAME).toBe("counterparts");
    const manifest = JSON.parse(readFileSync(join(ROOT, ".claude-plugin", "plugin.json"), "utf8")) as { name: string; mcpServers: Record<string, unknown> };
    expect(`mcp__plugin_${manifest.name}_${Object.keys(manifest.mcpServers)[0]}__meet`).toBe("mcp__plugin_counterparts_counterparts__meet");
  });

  test("/counterparts:dashboard grants exactly the one command it runs, and asks for it in the background", () => {
    // The dashboard runs until it is stopped: in the foreground it would hold
    // the Bash call until the call timed out, then die with it.
    const text = readFileSync(join(ROOT, "commands", "dashboard.md"), "utf8");
    const grant = /^allowed-tools:\s*(.+)$/m.exec(text)?.[1]?.trim();
    const run = `sh "${LAUNCHER_ARG}" cli dashboard`;
    expect(grant).toBe(`Bash(${run})`);
    expect(text).toContain(`\n${run}\n`);
    expect(text).toContain("run_in_background: true");
  });

  test("/counterparts:uninstall grants the plan and the keep call, and no form that deletes or parks", () => {
    // There is no scripted delete (cli/uninstall.ts#uninstallJson): the typed
    // confirmation must come from the person at a terminal. A model could fake
    // a TTY (script(1)), so this grant is the guard: exact rules, no wildcard,
    // and a Bash rule without `:*` matches only its exact command.
    const text = readFileSync(join(ROOT, "commands", "uninstall.md"), "utf8");
    const line = /^allowed-tools:\s*(.+)$/m.exec(text)?.[1]?.trim() ?? "";
    const grants = [...line.matchAll(/Bash\((.*?)\)(?=,\s*Bash\(|$)/g)].map((m) => m[1] ?? "");
    const run = (args: string): string => `sh "${LAUNCHER_ARG}" cli ${args}`;
    const plan = run("uninstall --json");
    const keep = run("uninstall --keep-memories --json");
    expect(grants).toEqual([plan, keep]);
    expect(line).toBe(`Bash(${plan}), Bash(${keep})`);
    const permits = (command: string): boolean => grants.includes(command);
    expect(permits(plan)).toBe(true);
    expect(permits(keep)).toBe(true);
    for (const refused of [
      run("uninstall"),
      run("uninstall --config /x/claude-code.json"),
      run("uninstall --delete-memories"),
      run("uninstall --delete-memories --json"),
      run("uninstall --park"),
      run("uninstall --park --json"),
      run("uninstall --json --config /x/claude-code.json"),
      run("uninstall --keep-memories --json --config /x/claude-code.json"),
      run("uninstall --json --keep-memories"),
      run("uninstall --json --delete-memories"),
      run("uninstall --keep-memories --json --delete-memories"),
      `${plan}; rm -rf ~/.counterparts`,
      `${plan} && sh "${LAUNCHER_ARG}" cli uninstall`,
    ]) {
      expect(permits(refused)).toBe(false);
    }
    // The only runnable commands the file hands a model are the two it grants;
    // the terminal command for a delete is built for the person, never fenced
    // with the launcher variable.
    const fenced = [...text.matchAll(/```\n([\s\S]*?)```/g)].flatMap((m) => (m[1] ?? "").split("\n")).map((l) => l.trim());
    const withRoot = fenced.filter((l) => l.includes("${CLAUDE_PLUGIN_ROOT}"));
    expect(withRoot).toEqual([plan, keep]);
    expect(text).toContain(`\n${plan}\n`);
    expect(text).toContain(`\n${keep}\n`);
    // The question is asked, with both answers, and a delete runs nothing.
    expect(text).toContain("AskUserQuestion");
    expect(text).toContain("Keep my memories (just uninstall)");
    expect(text).toContain("Delete my memories too (can't be undone)");
    expect(text).toContain("terminalArgs");
    expect(text).not.toMatch(/DELETE MEMORIES/);
    // A delete disables the plugin BEFORE the terminal run: an enabled plugin's
    // next start installs a fresh base again (the test below proves it).
    const disable = text.indexOf("Disable plugin");
    expect(disable).toBeGreaterThan(-1);
    expect(disable).toBeLessThan(text.indexOf("Quit Claude Code completely"));
  });

  test("no top-level bin/ (chat and Cowork refuse such a plugin) and no root .mcp.json (it would be every dev session's project config)", () => {
    expect(existsSync(join(ROOT, "bin"))).toBe(false);
    expect(existsSync(join(ROOT, ".mcp.json"))).toBe(false);
  });

  test("the server name the plugin guard looks for is the one `connect` registers", () => {
    expect(NPM_MCP_NAME).toBe(MCP_SERVER_NAME);
  });

  test("the move left wire.ts recognising exactly what it recognised", () => {
    expect(wireIsOurs).toBe(isOurHookCommand);
  });

  test("the headless night run strips the plugin's variables from its child", () => {
    expect(HOST_SESSION_ENV).toContain("CLAUDE_PLUGIN_ROOT");
    expect(HOST_SESSION_ENV).toContain("CLAUDE_PLUGIN_DATA");
  });
});

// ── which process is the plugin's ───────────────────────────────────────────

describe("runningAsPlugin", () => {
  test("only when CLAUDE_PLUGIN_ROOT is this package", () => {
    expect(runningAsPlugin({}, ROOT)).toBe(false);
    expect(runningAsPlugin({ CLAUDE_PLUGIN_ROOT: "" }, ROOT)).toBe(false);
    expect(runningAsPlugin({ CLAUDE_PLUGIN_ROOT: ROOT }, ROOT)).toBe(true);
    expect(runningAsPlugin({ CLAUDE_PLUGIN_ROOT: work }, ROOT)).toBe(false);
    expect(runningAsPlugin({ CLAUDE_PLUGIN_ROOT: ROOT })).toBe(true);
    expect(realpathSync(PACKAGE_ROOT)).toBe(realpathSync(ROOT));
  });

  test("through a symlink, the same plugin", () => {
    const link = join(work, "link");
    symlinkSync(ROOT, link);
    expect(runningAsPlugin({ CLAUDE_PLUGIN_ROOT: link }, ROOT)).toBe(true);
  });
});

// How doctor names a fix that installs something (2026-10-11).
describe("installRoute", () => {
  test("the plugin when this is its copy, npm with no plugin root at all, both when another copy is named", () => {
    expect(installRoute({ CLAUDE_PLUGIN_ROOT: ROOT }, ROOT, null)).toBe("plugin");
    expect(installRoute({}, ROOT, null)).toBe("npm");
    expect(installRoute({ CLAUDE_PLUGIN_ROOT: "  " }, ROOT, null)).toBe("npm");
    expect(installRoute({ CLAUDE_PLUGIN_ROOT: work }, ROOT, null)).toBe("either");
  });
});

// ── the npm wiring, read ────────────────────────────────────────────────────

describe("npmWiring and the two gates", () => {
  test("nothing wired: nobody stands down", () => {
    const w = npmWiring({ home, env: {}, cwd: project });
    expect(w).toEqual({ hooks: [], mcp: [] });
    expect(hookGate(w, home)).toEqual({ standDown: false, line: null });
    expect(mcpGate(w, home)).toEqual({ standDown: false, instructions: null });
  });

  test("live npm hooks, an installed plugin: its hooks stand down, and keeping one install is recommended, both ways named", () => {
    writeSettings({ SessionStart: [liveHookCommand()], Stop: [liveHookCommand()] });
    const w = npmWiring({ home, env: {}, cwd: project });
    expect(w.hooks.map((h) => [h.event, h.live])).toEqual([
      ["SessionStart", true],
      ["Stop", true],
    ]);
    const gate = hookGate(w, home, pluginOrigin({ home, env: {}, root: join(home, ".claude", "plugins", "cache", "m", "counterparts", "0.3.13") }));
    expect(gate.standDown).toBe(true);
    expect(gate.line).toContain("installed twice");
    expect(gate.line).toContain("~/.claude/settings.json");
    expect(gate.line).not.toContain("nothing needs to change");
    expect(gate.line).toContain("Keeping one install is simpler, and nothing is lost either way");
    expect(gate.line).toContain("to keep only the plugin, run `counterparts disconnect` in a terminal and restart Claude Code");
    // The marketplace is read off the install cache's path.
    expect(gate.line).toContain("to keep only the npm install, run `/plugin uninstall counterparts@m`");
    // Without a path that says, our own marketplace's id.
    expect(hookGate(w, home).line).toContain("`/plugin uninstall counterparts@counterparts`");
  });

  test("live npm wiring, the plugin run from a folder (--plugin-dir): expected, and nothing is suggested", () => {
    writeSettings({ SessionStart: [liveHookCommand()] });
    const dev = { installed: false, root: join(home, "src", "counterparts") };
    const gate = hookGate(npmWiring({ home, env: {}, cwd: project }), home, dev);
    expect(gate.standDown).toBe(true);
    expect(gate.line).toContain("running from a folder (~/src/counterparts)");
    expect(gate.line).toContain("Nothing to do.");
    expect(gate.line).not.toContain("disconnect");
    const entry = { type: "stdio", command: process.execPath, args: ["run", MCP_SCRIPT], env: {} };
    writeFileSync(join(home, ".claude.json"), JSON.stringify({ mcpServers: { counterparts: entry } }));
    const server = mcpGate(npmWiring({ home, env: {}, cwd: project }), home, dev);
    expect(server.standDown).toBe(true);
    expect(server.instructions).toContain("Nothing needs to change");
    expect(server.instructions).not.toContain("`counterparts disconnect`");
    // An install's server names both ways out, for the person, and asks nothing of the model.
    const installed = mcpGate(npmWiring({ home, env: {}, cwd: project }), home).instructions ?? "";
    expect(installed).toContain("For the person, if it comes up: keeping one install is simpler, and nothing is lost either way");
    expect(installed).toContain("`counterparts disconnect`");
    expect(installed).toContain("`/plugin uninstall counterparts@counterparts`");
    expect(installed).toContain("Which one to keep is theirs to decide");
    expect(installed).not.toContain("Nothing needs to change");
  });

  test("pluginOrigin: under Claude Code's plugins directory, or the recorded install path, is an install; anything else is a folder", () => {
    const cached = join(home, ".claude", "plugins", "cache", "m", "counterparts", "0.3.13");
    mkdirSync(cached, { recursive: true });
    expect(pluginOrigin({ home, env: {}, root: cached })).toEqual({ installed: true, root: cached, id: "counterparts@m" });
    const dev = join(work, "checkout");
    mkdirSync(dev, { recursive: true });
    expect(pluginOrigin({ home, env: {}, root: dev })).toEqual({ installed: false, root: dev });
    // A folder marketplace is read in place: the recorded installPath is an install too.
    writeFileSync(
      join(home, ".claude", "plugins", "installed_plugins.json"),
      JSON.stringify({ version: 2, plugins: { "counterparts@local": [{ scope: "user", installPath: dev, version: "0.3.13" }] } }),
    );
    expect(pluginOrigin({ home, env: {}, root: dev })).toEqual({ installed: true, root: dev, id: "counterparts@local" });
    // CLAUDE_CODE_PLUGIN_CACHE_DIR moves the plugins directory.
    const moved = join(work, "plugin-cache");
    mkdirSync(join(moved, "cache", "x"), { recursive: true });
    // Too short a path under it to name a marketplace and a plugin: an install, with no id.
    expect(pluginOrigin({ home, env: { CLAUDE_CODE_PLUGIN_CACHE_DIR: moved }, root: join(moved, "cache", "x") })).toEqual({ installed: true, root: join(moved, "cache", "x") });
    expect(pluginOrigin({ home, env: { CLAUDE_CODE_PLUGIN_CACHE_DIR: moved }, root: cached }).installed).toBe(false);
  });

  test("keepOne: npm-only, today's words exactly; beside the counterparts-sidebar plugin, nothing needs to change", () => {
    const cached = join(home, ".claude", "plugins", "cache", "counterparts", "counterparts", "0.3.29");
    mkdirSync(cached, { recursive: true });
    const record = (plugins: Record<string, unknown>): void =>
      writeFileSync(join(home, ".claude", "plugins", "installed_plugins.json"), JSON.stringify({ version: 2, plugins }));
    const today =
      "Keeping one install is simpler, and nothing is lost either way: to keep only the plugin, run `counterparts disconnect` " +
      "in a terminal and restart Claude Code; to keep only the npm install, run `/plugin uninstall counterparts@counterparts`.";
    // No record, and a record of counterparts alone: the advice as it was.
    expect(pluginOrigin({ home, env: {}, root: cached })).toEqual({ installed: true, root: cached, id: "counterparts@counterparts" });
    expect(keepOne(pluginOrigin({ home, env: {}, root: cached }))).toBe(today);
    record({ "counterparts@counterparts": [{ scope: "user", installPath: cached, version: "0.3.29" }] });
    expect(keepOne(pluginOrigin({ home, env: {}, root: cached }))).toBe(today);
    // The sidebar plugin installed too: uninstalling this one would turn it off.
    record({
      "counterparts@counterparts": [{ scope: "user", installPath: cached, version: "0.3.29" }],
      "counterparts-sidebar@counterparts": [{ scope: "user", installPath: join(work, "sb"), version: "0.3.29" }],
    });
    const origin = pluginOrigin({ home, env: {}, root: cached });
    expect(origin.sidebar).toBe(true);
    const line = keepOne(origin);
    expect(line).toContain("To keep only the plugin instead, run `counterparts disconnect`");
    expect(line).toMatch(/^Nothing needs to change: this plugin stays installed, standing down, because the counterparts-sidebar plugin needs it/);
    expect(line).not.toContain("Keeping one install is simpler");
    expect(keepOne(origin, "lower")).toMatch(/^nothing needs to change/);
    expect(line).not.toContain("to keep only the npm install, run");
    // A folder copy is no install: no sidebar question, nothing suggested.
    expect(pluginOrigin({ home, env: {}, root: join(work, "checkout") }).sidebar).toBeUndefined();
  });

  test("a dead npm entry runs nothing, so the plugin carries on and names it", () => {
    writeSettings({ SessionStart: [`"${join(work, "gone", "bun")}" run "${join(work, "gone", "src", "adapters", "claude-code", "bin", "hook.ts")}"`] });
    const gate = hookGate(npmWiring({ home, env: {}, cwd: project }), home);
    expect(gate.standDown).toBe(false);
    expect(gate.line).toContain("no longer runs");
  });

  test("somebody else's hooks, and a wrapper around ours, are not the npm wiring", () => {
    writeSettings({ SessionStart: ["~/bin/log.sh", `~/bin/log.sh && ${liveHookCommand()}`] });
    expect(npmWiring({ home, env: {}, cwd: project }).hooks).toEqual([]);
  });

  test("project and local settings count too", () => {
    mkdirSync(join(project, ".claude"), { recursive: true });
    writeFileSync(
      join(project, ".claude", "settings.local.json"),
      JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", command: liveHookCommand() }] }] } }),
    );
    const w = npmWiring({ home, env: {}, cwd: project });
    expect(w.hooks.map((h) => h.file)).toEqual([join(project, ".claude", "settings.local.json")]);
  });

  test("CLAUDE_CONFIG_DIR moves both files to its top level (measured on 2.1.295)", () => {
    const cfg = join(work, "cfg");
    expect(claudeUserFiles(home, { CLAUDE_CONFIG_DIR: cfg })).toEqual({
      settings: join(cfg, "settings.json"),
      globalConfig: join(cfg, ".claude.json"),
    });
    mkdirSync(cfg, { recursive: true });
    writeFileSync(
      join(cfg, "settings.json"),
      JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", command: liveHookCommand() }] }] } }),
    );
    expect(npmWiring({ home, env: { CLAUDE_CONFIG_DIR: cfg }, cwd: project }).hooks).toHaveLength(1);
    // And ~/.claude/settings.json is NOT read when the variable moves it.
    expect(npmWiring({ home: join(work, "elsewhere"), env: { CLAUDE_CONFIG_DIR: cfg }, cwd: null }).hooks).toHaveLength(1);
  });

  test("a live `counterparts` server in the user or local scope stands the plugin's server down", () => {
    const entry = { type: "stdio", command: process.execPath, args: ["run", MCP_SCRIPT], env: {} };
    writeFileSync(join(home, ".claude.json"), JSON.stringify({ mcpServers: { counterparts: entry } }));
    let gate = mcpGate(npmWiring({ home, env: {}, cwd: project }), home);
    expect(gate.standDown).toBe(true);
    expect(gate.instructions).toContain("standing down");
    writeFileSync(
      join(home, ".claude.json"),
      JSON.stringify({ mcpServers: { other: entry }, projects: { [project]: { mcpServers: { counterparts: entry } } } }),
    );
    gate = mcpGate(npmWiring({ home, env: {}, cwd: project }), home);
    expect(gate.standDown).toBe(true);
    expect(gate.instructions).toContain("local scope");
  });

  test("each process reads only its own half: the hook never parses ~/.claude.json", () => {
    writeSettings({ Stop: [liveHookCommand()] });
    // Both halves are wired, so each side's empty half is the option at work.
    writeFileSync(
      join(home, ".claude.json"),
      JSON.stringify({ mcpServers: { counterparts: { command: process.execPath, args: ["run", MCP_SCRIPT] } } }),
    );
    const hookSide = npmWiring({ home, env: {}, cwd: project, read: { mcp: false } });
    expect(hookSide.hooks).toHaveLength(1);
    expect(hookSide.mcp).toEqual([]);
    const serverSide = npmWiring({ home, env: {}, cwd: project, read: { hooks: false } });
    expect(serverSide.hooks).toEqual([]);
    expect(serverSide.mcp).toHaveLength(1);
  });

  // VERSION SKEW (2026-10-09, seen live): 0.3.14's `connect` added two Bun
  // flags, a plugin built before them did not read the line as ours, and every
  // session got two wakes and two recall blocks. The stand-down reads the
  // SCRIPT, so the next flag cannot do that again.
  test("a flag this build has never heard of still reads as the npm wiring, and the plugin stands down", () => {
    const bun = `"${process.execPath}"`;
    const hook = `"${HOOK_SCRIPT}"`;
    const future = [
      `${bun} --smol --no-env-file "--config=${join(work, "c.toml")}" run ${hook}`,
      `${bun} --no-env-file run --prefer-offline ${hook}`,
      `${bun} --config=x --foo=bar run ${hook} --config "${join(home, ".counterparts", "claude-code.json")}"`,
      `${bun} --prefer-offline ${hook}`,
    ];
    for (const command of future) {
      // The writer's question stays strict: `connect` rewrites only what it can fully parse.
      expect(isOurHookCommand(command)).toBe(false);
      expect(readOurHook(command)).toMatchObject({ shape: "script", exe: process.execPath, script: HOOK_SCRIPT });
    }
    writeSettings({ SessionStart: future.slice(0, 2), UserPromptSubmit: future.slice(2) });
    const w = npmWiring({ home, env: {}, cwd: project });
    expect(w.hooks).toHaveLength(4);
    expect(w.hooks.every((h) => h.live)).toBe(true);
    expect(hookGate(w, home).standDown).toBe(true);
  });

  test("every shape a version writes reads as ours, and says whether Bun reads the project's .env", () => {
    const bun = process.execPath;
    expect(readOurHook(`"${bun}" run "${HOOK_SCRIPT}"`)).toMatchObject({ shape: "script", projectEnv: "read" });
    expect(readOurHook(`"${bun}" --no-env-file "--config=/e.toml" run "${HOOK_SCRIPT}"`)).toMatchObject({ projectEnv: "ignored" });
    expect(readOurHook(`"/usr/bin/node" --import "/x/src/adapters/node-hooks.mjs" "${HOOK_SCRIPT}"`)).toMatchObject({ shape: "script", projectEnv: "ignored" });
    expect(readOurHook(`"${bun}" --no-env-file "/x/src/adapters/claude-code/bin/hook.mjs"`)).toMatchObject({ shape: "script" });
    expect(readOurHook("counterparts-hook")).toMatchObject({ shape: "shim" });
    expect(readOurHook(`/usr/local/bin/counterparts-hook --config "/c.json"`)).toMatchObject({ shape: "shim" });
    expect(readOurHook(`"/d/counterparts-0.3.15-darwin-arm64" hook`)).toMatchObject({ shape: "binary" });
    expect(readOurHook(`"/d/counterparts" --smol hook --config "/c.json"`)).toMatchObject({ shape: "binary" });
  });

  test("our flags around another script, or our script behind another, are not ours", () => {
    const bun = `"${process.execPath}"`;
    const other = join(work, "other", "script.ts");
    const notOurs = [
      `${bun} --no-env-file "--config=${join(work, "c.toml")}" run "${other}"`,
      `${bun} --no-env-file run "${other}" "${HOOK_SCRIPT}"`,
      `${bun} --smol --config=x "${other}"`,
      `${bun} --no-env-file run "${HOOK_SCRIPT}" && echo done`,
      `"/d/counterparts" mcp`,
      `${bun} --no-env-file`,
      `${bun} run`,
      "echo counterparts-hook",
      // Review of #355: another tool's Claude Code hook at a lookalike path,
      // under our exact flags and under the runtimes this reading accepts.
      `${bun} --no-env-file "--config=${join(work, "c.toml")}" run "/opt/othertool/claude-code/bin/hook.ts"`,
      `tsx "/opt/othertool/claude-code/bin/hook.ts"`,
      `deno run -A "/opt/othertool/packages/claude-code/bin/hook.ts"`,
      `node "/opt/othertool/claude-code/bin/hook.mjs"`,
      `node --import "/x/src/adapters/node-hooks.mjs" "${other}"`,
      // Our path inside a snippet, beside our name, or behind a redirect.
      `${bun} -e "import('${HOOK_SCRIPT}')"`,
      `${bun} run "${HOOK_SCRIPT}.bak"`,
      `${bun} run "${join(work, "src", "adapters", "claude-code", "bin", "myhook.ts")}"`,
      `${bun} run "${HOOK_SCRIPT}" 2>/dev/null`,
    ];
    for (const command of notOurs) expect({ command, read: readOurHook(command) }).toEqual({ command, read: null });
    writeSettings({ SessionStart: notOurs });
    expect(npmWiring({ home, env: {}, cwd: project }).hooks).toEqual([]);
  });

  test("a registration whose runtime is gone does not stand anybody down", () => {
    const entry = { type: "stdio", command: join(work, "gone", "bun"), args: ["run", MCP_SCRIPT] };
    writeFileSync(join(home, ".claude.json"), JSON.stringify({ mcpServers: { counterparts: entry } }));
    expect(mcpGate(npmWiring({ home, env: {}, cwd: project }), home).standDown).toBe(false);
  });
});

// ── the first run ───────────────────────────────────────────────────────────

describe("ensureFirstRun", () => {
  const lockIn = (): string => firstRunLockPath(defaultChoice().path, tmp);

  test("a named configuration is never created for the person", () => {
    const r = ensureFirstRun({
      choice: { path: join(work, "named.json"), source: "--config", refusal: null },
      env: firstRunEnv(),
      home,
      lockPath: lockIn(),
      noticePath: noticeIn(),
    });
    expect(r.state).toBe("skipped");
    expect(existsSync(join(home, ".counterparts"))).toBe(false);
    expect(readdirSync(tmp)).toEqual([]);
  });

  test("the explicit-dir guard stands it down", () => {
    const r = ensureFirstRun({
      choice: defaultChoice(),
      env: { ...firstRunEnv(), COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1" },
      home,
      lockPath: lockIn(),
      noticePath: noticeIn(),
    });
    expect(r.state).toBe("skipped");
    expect(existsSync(join(home, ".counterparts"))).toBe(false);
    expect(readdirSync(tmp)).toEqual([]);
  });

  test("creates exactly what `counterparts install` creates, once, and leaves the notice for SessionStart", () => {
    const r = ensureFirstRun({ choice: defaultChoice(), env: firstRunEnv(), home, lockPath: lockIn(), noticePath: noticeIn() });
    expect(r.state).toBe("created");
    // Not this process's line to say: the notice carries it to the session's
    // first SessionStart, whichever process made the install.
    expect(r.line).toBeNull();
    expect(existsSync(noticeIn())).toBe(true);
    const config = readJson(defaultChoice().path);
    expect(config["dataDir"]).toBe(join(realpathSync(home), ".counterparts", "store"));
    expect(existsSync(join(home, ".counterparts", "store", "counterparts.sqlite"))).toBe(true);
    expect(existsSync(lockIn())).toBe(false);
    const again = ensureFirstRun({ choice: defaultChoice(), env: firstRunEnv(), home, lockPath: lockIn(), noticePath: noticeIn() });
    expect(again).toEqual({ state: "existed", line: null });
    // Taken once, by one caller; the line it stands for names the new memory.
    expect(takeFirstRunNotice(noticeIn())).toBe(true);
    expect(takeFirstRunNotice(noticeIn())).toBe(false);
    const line = firstRunLine(defaultChoice().path, home);
    expect(line).toStartWith("Counterparts is set up: a memory that stays on this computer, in ~/.counterparts.");
    expect(line).not.toContain("\n");
  });

  test("a memory parked beside it is named in the first-run line, and left where it is", () => {
    const parked = join(home, ".counterparts.parked-2026-10-01");
    mkdirSync(join(parked, "store"), { recursive: true });
    mkdirSync(join(home, ".counterparts.parked-someday"), { recursive: true });
    const r = ensureFirstRun({ choice: defaultChoice(), env: firstRunEnv(), home, lockPath: lockIn(), noticePath: noticeIn() });
    expect(r.state).toBe("created");
    const line = firstRunLine(defaultChoice().path, home);
    expect(line).toContain("A memory set aside earlier is still at ~/.counterparts.parked-2026-10-01, untouched");
    expect(line).not.toContain("someday");
    expect(existsSync(join(parked, "store"))).toBe(true);
  });

  /** A console that installs only when the notice is already there, as a hook
   *  looking the moment the configuration appears would need it. */
  function noticeFirstConsole(exit = 0): string {
    const script = join(work, "console.ts");
    const config = defaultChoice().path;
    writeFileSync(
      script,
      `import { existsSync, mkdirSync, writeFileSync } from "node:fs";\n` +
        `if (!existsSync(${JSON.stringify(noticeIn())})) process.exit(3);\n` +
        `mkdirSync(${JSON.stringify(dirname(config))}, { recursive: true });\n` +
        `writeFileSync(${JSON.stringify(config)}, "{}");\n` +
        `process.exit(${String(exit)});\n`,
    );
    return script;
  }

  test("the notice is left before the install runs, so the configuration never appears without it", () => {
    const r = ensureFirstRun({ choice: defaultChoice(), env: firstRunEnv(), home, lockPath: lockIn(), noticePath: noticeIn(), cliScript: noticeFirstConsole() });
    expect(r).toEqual({ state: "created", line: null });
    expect(existsSync(noticeIn())).toBe(true);
  });

  test("a failed install takes its notice back", () => {
    const r = ensureFirstRun({ choice: defaultChoice(), env: firstRunEnv(), home, lockPath: lockIn(), noticePath: noticeIn(), cliScript: noticeFirstConsole(1) });
    expect(r.state).toBe("failed");
    expect(r.line).toContain("could not set up its memory");
    expect(existsSync(noticeIn())).toBe(false);
  });

  test("a notice that cannot be left: the process that made the install says the line itself", () => {
    const r = ensureFirstRun({
      choice: defaultChoice(),
      env: firstRunEnv(),
      home,
      lockPath: lockIn(),
      noticePath: join(work, "no", "such", "dir", "notice"),
    });
    expect(r.state).toBe("created");
    expect(r.line).toContain("Counterparts is set up");
  });

  test("a symlink waiting at the notice's name (a shared /tmp) is never written through", () => {
    const target = join(work, "somebody-elses-file");
    writeFileSync(target, "keep\n");
    symlinkSync(target, noticeIn());
    const r = ensureFirstRun({ choice: defaultChoice(), env: firstRunEnv(), home, lockPath: lockIn(), noticePath: noticeIn() });
    expect(r.state).toBe("created");
    expect(readFileSync(target, "utf8")).toBe("keep\n");
    // Ours to remove here (this test's own directory), so a fresh notice replaced it.
    expect(lstatSync(noticeIn()).isSymbolicLink()).toBe(false);
    expect(r.line).toBeNull();
  });

  test("a concurrent first run is waited for, and joined", async () => {
    mkdirSync(lockIn());
    // Another process "installs" while this one waits (the wait blocks this
    // thread, so the writer has to be a separate process).
    const config = defaultChoice().path;
    const writer = spawn("/bin/sh", ["-c", `sleep 0.4; mkdir -p "${join(home, ".counterparts")}"; echo '{}' > "${config}"`], {
      env: { ...firstRunEnv(), PATH: "/bin:/usr/bin" } as NodeJS.ProcessEnv,
    });
    const r = ensureFirstRun({ choice: defaultChoice(), env: firstRunEnv(), home, lockPath: lockIn(), noticePath: noticeIn(), waitMs: 10_000 });
    await new Promise((done) => writer.on("exit", done));
    expect(r.state).toBe("joined");
    // The install and its notice are the other process's; this one says nothing.
    expect(r.line).toBeNull();
    expect(existsSync(noticeIn())).toBe(false);
  });

  test("a stale lock is taken over", () => {
    mkdirSync(lockIn());
    const old = new Date(Date.now() - 10 * 60_000);
    utimesSync(lockIn(), old, old);
    const r = ensureFirstRun({ choice: defaultChoice(), env: firstRunEnv(), home, lockPath: lockIn(), noticePath: noticeIn() });
    expect(r.state).toBe("created");
  });

  test("a lock dated ahead — the clock stepped back — is stale too, not waited out (review of #382)", () => {
    // Before: its age read negative, so fresh, and the first run waited its
    // whole bound and failed.
    mkdirSync(lockIn());
    const ahead = new Date(Date.now() + 10 * 60_000);
    utimesSync(lockIn(), ahead, ahead);
    const t0 = Date.now();
    const r = ensureFirstRun({ choice: defaultChoice(), env: firstRunEnv(), home, lockPath: lockIn(), noticePath: noticeIn(), waitMs: 10_000, uid: process.getuid?.() ?? null });
    expect(r.state).toBe("created");
    expect(Date.now() - t0).toBeLessThan(5_000);
  });

  /**
   * A LOCK SOMEBODY ELSE PLANTED (2026-10-11, from the review of #365): in a
   * shared `/tmp` the lock's name is known and another user can make it
   * first. Before, it was waited on to the bound and the first run failed;
   * now only this user's own directory is waited on, and anything else is
   * passed over, left where it is, and the install runs.
   */
  test("a lock that is not this user's directory never blocks: passed over, left in place, the install made", () => {
    const fresh = { choice: defaultChoice(), env: firstRunEnv(), home, lockPath: lockIn(), noticePath: noticeIn(), waitMs: 10_000 };
    // Another user's directory (this test owns it, so the uid is said to be another's).
    mkdirSync(lockIn());
    const t0 = Date.now();
    const r = ensureFirstRun({ ...fresh, uid: (process.getuid?.() ?? 0) + 1 });
    expect(r.state).toBe("created");
    expect(Date.now() - t0).toBeLessThan(5_000);
    expect(existsSync(lockIn())).toBe(true);
    expect(existsSync(defaultChoice().path)).toBe(true);
    rmSync(join(home, ".counterparts"), { recursive: true, force: true });
    rmdirSync(lockIn());
    // A file at the lock's name, and a link there to a directory: neither is a lock.
    for (const plant of [(): void => writeFileSync(lockIn(), "planted\n"), (): void => symlinkSync(work, lockIn())]) {
      plant();
      const t1 = Date.now();
      expect(ensureFirstRun(fresh).state).toBe("created");
      expect(Date.now() - t1).toBeLessThan(5_000);
      expect(lstatSync(lockIn()).isDirectory()).toBe(false);
      rmSync(join(home, ".counterparts"), { recursive: true, force: true });
      rmSync(lockIn(), { force: true });
    }
    // This user's own live lock is still waited on, as before.
    mkdirSync(lockIn());
    expect(ensureFirstRun({ ...fresh, waitMs: 300, uid: process.getuid?.() ?? null }).state).toBe("failed");
  });

  test("a live lock that never yields a configuration times out, writing nothing", () => {
    mkdirSync(lockIn());
    const r = ensureFirstRun({ choice: defaultChoice(), env: firstRunEnv(), home, lockPath: lockIn(), noticePath: noticeIn(), waitMs: 300 });
    expect(r.state).toBe("failed");
    expect(r.detail).toContain("timed out");
    expect(existsSync(join(home, ".counterparts"))).toBe(false);
    expect(existsSync(noticeIn())).toBe(false);
  });
});

// ── the launcher, end to end (no Claude Code; the plugin's processes as it runs them) ──

describe("plugin-run.sh", () => {
  /** An npm install's layout in the work dir: its hook script and, unless told not to, its console printing what it was asked. */
  function fakeInstall(withCli = true): string {
    const root = join(work, "npm-install");
    mkdirSync(join(root, "src", "adapters", "claude-code", "bin"), { recursive: true });
    writeFileSync(join(root, "src", "adapters", "claude-code", "bin", "hook.ts"), "// a stand-in hook\n");
    if (withCli) {
      mkdirSync(join(root, "src", "adapters", "cli", "bin"), { recursive: true });
      writeFileSync(
        join(root, "src", "adapters", "cli", "bin", "counterparts.ts"),
        'console.log(`wired doctor ran: ${process.argv.slice(2).join(" ")} (plugin root: ${process.env.CLAUDE_PLUGIN_ROOT ?? "none"})`);\n',
      );
    }
    writeSettings({ SessionStart: [`"${process.execPath}" run "${join(root, "src", "adapters", "claude-code", "bin", "hook.ts")}" --config "${join(work, "claude-code.json")}"`] });
    return root;
  }

  function pathCounterparts(): string {
    const bin = join(work, "path-bin");
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, "counterparts"), '#!/bin/sh\necho "PATH doctor ran: $*"\n');
    chmodSync(join(bin, "counterparts"), 0o755);
    return bin;
  }

  function doctor(env: Record<string, string>): { status: number | null; stdout: string } {
    const e = { ...env };
    delete e["CLAUDE_PLUGIN_ROOT"]; // a Bash call from the command carries none; the launcher sets it
    const r = spawnSync("/bin/sh", [LAUNCHER, "cli", "doctor"], { encoding: "utf8", env: e, timeout: 60_000 });
    return { status: r.status, stdout: r.stdout ?? "" };
  }

  test("/counterparts:doctor beside a live npm install: says the plugin stands down, then runs THAT install's doctor with its runtime and config", () => {
    fakeInstall();
    const r = doctor(pluginEnv({ PATH: `${pathCounterparts()}:${emptyBin}` }));
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("is standing down: the npm install is the live one here (its hooks in ~/.claude/settings.json)");
    expect(r.stdout).toContain("This plugin (running from "); // this checkout is a folder, not an install
    expect(r.stdout).toContain(`wired doctor ran: doctor --config ${join(work, "claude-code.json")} (plugin root: none)`);
    expect(r.stdout).not.toContain("PATH doctor"); // PATH's `counterparts` might be another install
  });

  test("/counterparts:doctor: the wired install's console can't be found, so PATH's `counterparts`; neither, so how to run it", () => {
    fakeInstall(false);
    expect(doctor(pluginEnv({ PATH: `${pathCounterparts()}:${emptyBin}` })).stdout).toContain("PATH doctor ran: doctor");
    const none = doctor(pluginEnv());
    expect(none.status).toBe(0);
    expect(none.stdout).toContain("is standing down");
    expect(none.stdout).toContain("Run `counterparts doctor` in a terminal.");
  });

  /** `/counterparts:dashboard`'s one command, `sh plugin-run.sh cli dashboard`, as the Bash call runs it. */
  function dashboard(env: Record<string, string>): { status: number | null; stdout: string; stderr: string } {
    const e = { ...env };
    delete e["CLAUDE_PLUGIN_ROOT"];
    const r = spawnSync("/bin/sh", [LAUNCHER, "cli", "dashboard", "--no-open"], { encoding: "utf8", env: e, timeout: 60_000 });
    return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
  }

  test("DB1 /counterparts:dashboard beside a live npm install: says the plugin stands down, then runs THAT install's dashboard, with its version", () => {
    const root = fakeInstall();
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "counterparts", version: "9.9.9" }));
    const r = dashboard(pluginEnv({ PATH: `${pathCounterparts()}:${emptyBin}` }));
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("is standing down: the npm install is the live one here (its hooks in ~/.claude/settings.json)");
    expect(r.stdout).toContain("the wired npm install's own dashboard (`counterparts dashboard`, 9.9.9), not this plugin's copy");
    expect(r.stdout).toContain(`wired doctor ran: dashboard --no-open --config ${join(work, "claude-code.json")} (plugin root: none)`);
    expect(r.stdout).not.toContain("PATH doctor");
    // The bundled copy never ran: it would have refused for want of a configuration.
    expect(r.stderr).not.toContain("refused");
  });

  test("DB1 /counterparts:dashboard: the wired install's console can't be found, so PATH's `counterparts`", () => {
    fakeInstall(false);
    const r = dashboard(pluginEnv({ PATH: `${pathCounterparts()}:${emptyBin}` }));
    expect(r.stdout).toContain("is standing down");
    expect(r.stdout).toContain("PATH doctor ran: dashboard --no-open");
  });

  test("DB1 /counterparts:dashboard with no npm install: the plugin's own build runs, unchanged (even with a `counterparts` on PATH)", () => {
    const r = dashboard(pluginEnv({ PATH: `${pathCounterparts()}:${emptyBin}` }));
    expect(r.stdout).not.toContain("standing down");
    expect(r.stdout).not.toContain("PATH doctor");
    // The bundled copy's own answer on a home with no install (binds no port, opens nothing).
    expect(r.stderr).toContain("refused: there is no configuration at");
  });

  test("DB1 stopping the plugin's dashboard task stops the npm install's dashboard it started", async () => {
    const root = fakeInstall();
    const pidFile = join(work, "child.pid");
    writeFileSync(
      join(root, "src", "adapters", "cli", "bin", "counterparts.ts"),
      `require("node:fs").writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));\nsetInterval(() => {}, 1000);\n`,
    );
    const e: Record<string, string> = pluginEnv();
    delete e["CLAUDE_PLUGIN_ROOT"];
    const p = spawn("/bin/sh", [LAUNCHER, "cli", "dashboard", "--no-open"], { env: e, stdio: "ignore" });
    const deadline = Date.now() + 30_000;
    while (!existsSync(pidFile) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
    const child = Number(readFileSync(pidFile, "utf8"));
    expect(child).toBeGreaterThan(0);
    const exited = new Promise<void>((r) => p.on("exit", () => r()));
    p.kill("SIGTERM");
    await exited;
    const gone = Date.now() + 5_000;
    const alive = (): boolean => {
      try {
        process.kill(child, 0);
        return true;
      } catch {
        return false;
      }
    };
    while (alive() && Date.now() < gone) await new Promise((r) => setTimeout(r, 50));
    const left = alive();
    if (left) process.kill(child, "SIGKILL"); // never leave it behind, even on a failure
    expect(left).toBe(false);
  }, 60_000);

  test("DB1 Health through the dashboard's own doctor action: a plugin-copy dashboard beside a live npm install names both builds", async () => {
    const root = fakeInstall();
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "counterparts", version: "9.9.9" }));
    const dir = join(work, "store");
    Store.open({ dir }).close();
    const { runAction } = await import("../src/adapters/dashboard/web/actions.js");
    const res = await runAction("doctor", {}, { dir, home, env: { HOME: home, PATH: emptyBin, CLAUDE_PLUGIN_ROOT: ROOT, CLAUDE_PROJECT_DIR: project } });
    const report = JSON.parse((res.body.out ?? []).join("\n")) as { findings?: { key: string; detail: string }[] };
    const updates = (report.findings ?? []).find((f) => f.key === "updates");
    expect(updates?.detail).toContain("This reading is the Claude Code plugin's own copy, Counterparts ");
    expect(updates?.detail).toContain("your npm install, Counterparts 9.9.9, is the live one");
  });

  test("DB1 a dashboard given --dir gets no --config from the wiring", () => {
    const root = fakeInstall();
    const w = { hooks: [{ file: "f", event: "Stop", command: `"${process.execPath}" run "${join(root, "src", "adapters", "claude-code", "bin", "hook.ts")}" --config "/c.json"`, live: true }], mcp: [] };
    expect(npmConsoleCommand(w, ["dashboard"])?.args.slice(-3)).toEqual(["dashboard", "--config", "/c.json"]);
    expect(npmConsoleCommand(w, ["dashboard", "--dir", "/s"])?.args.slice(-3)).toEqual(["dashboard", "--dir", "/s"]);
  });

  test("npmDoctorCommand reads a node-wired entry too, and skips one it can't read", () => {
    const root = fakeInstall();
    const hook = join(root, "src", "adapters", "claude-code", "bin", "hook.ts");
    const hooksMjs = join(root, "src", "adapters", "node-hooks.mjs");
    expect(
      npmDoctorCommand({ hooks: [{ file: "f", event: "Stop", command: `"/usr/bin/node" --import "${hooksMjs}" "${hook}"`, live: true }], mcp: [] }),
    ).toEqual({ exe: "/usr/bin/node", args: ["--import", hooksMjs, join(root, "src", "adapters", "cli", "bin", "counterparts.ts"), "doctor"] });
    expect(npmDoctorCommand({ hooks: [{ file: "f", event: "Stop", command: "~/bin/wrapper.sh", live: true }], mcp: [] })).toBeNull();
  });

  test("SessionStart on a machine with no install: first run, then the wake", () => {
    const r = launch("hook", payload("SessionStart"), pluginEnv());
    expect(r.code).toBe(0);
    const out = JSON.parse(r.stdout) as { systemMessage?: string; hookSpecificOutput?: { additionalContext?: string } };
    expect(out.systemMessage).toContain("Counterparts is set up");
    expect(out.hookSpecificOutput?.additionalContext ?? "").toContain("Now:");
    expect(existsSync(join(home, ".counterparts", "claude-code.json"))).toBe(true);
    // The second session says nothing about a first run.
    const again = launch("hook", payload("SessionStart", "plugin-test-2"), pluginEnv());
    expect(again.stdout).not.toMatch(/first run|Counterparts is set up/);
  });

  test("the npm hooks live: SessionStart says so once, a prompt says nothing, and no store is made", () => {
    writeSettings({ SessionStart: [liveHookCommand()], UserPromptSubmit: [liveHookCommand()] });
    const start = launch("hook", payload("SessionStart"), pluginEnv());
    expect(start.code).toBe(0);
    // Launched from this checkout, not from Claude Code's plugins directory: a
    // folder beside the npm install, which is expected and needs nothing done.
    expect(systemMessage(start.stdout)).toContain("running from a folder");
    expect(systemMessage(start.stdout)).not.toContain("disconnect");
    expect(start.stdout).not.toContain("additionalContext");
    const prompt = launch("hook", payload("UserPromptSubmit"), pluginEnv());
    expect(prompt.stdout).toBe("");
    expect(existsSync(join(home, ".counterparts"))).toBe(false);
    // Said once (2026-10-13): the next session start stands down just as quietly.
    const again = launch("hook", payload("SessionStart", "plugin-test-2"), pluginEnv());
    expect(again.stderr).toContain("plugin hook stood down");
    expect(again.stdout).toBe("");
    expect(existsSync(twiceNoticePath(defaultChoice().path, pluginEnv()))).toBe(true);
  });

  test("a dead npm entry is said at every session start, not once", () => {
    writeSettings({ SessionStart: [`"${join(work, "gone", "bun")}" run "${join(work, "gone", "src", "adapters", "claude-code", "bin", "hook.ts")}"`] });
    for (const session of ["dead-1", "dead-2"]) {
      const start = launch("hook", payload("SessionStart", session), pluginEnv());
      expect(systemMessage(start.stdout) ?? "").toContain("no longer runs");
    }
  });

  // THE SHAPES AN NPM INSTALL WIRES, each of which must make the plugin stand
  // down (2026-10-09: a plugin copy that predated #349 could not read the
  // `--no-env-file "--config=…"` shape 0.3.14's `connect` writes, did not stand
  // down, and Mike got a second wake and a second recall on every prompt).
  for (const shape of ["0.3.13 and before", "0.3.14 (--no-env-file, --config=)", "single binary"] as const) {
    test(`all five npm hooks live in the ${shape} shape: the plugin stands down, says so once, wakes nothing, opens no store`, () => {
      const npm = join(work, "npm-install");
      const hookTs = join(npm, "src", "adapters", "claude-code", "bin", "hook.ts");
      mkdirSync(dirname(hookTs), { recursive: true });
      writeFileSync(hookTs, "// a stand-in hook\n");
      writeFileSync(join(npm, "src", "adapters", "empty-bunfig.toml"), "");
      const bin = join(work, "npm-bin");
      mkdirSync(bin, { recursive: true });
      if (!existsSync(join(bin, "bun"))) symlinkSync(process.execPath, join(bin, "bun"));
      const binary = join(bin, "counterparts");
      writeFileSync(binary, "#!/bin/sh\nexit 0\n");
      chmodSync(binary, 0o755);
      const command =
        shape === "0.3.13 and before"
          ? `"bun" run "${hookTs}"`
          : shape === "0.3.14 (--no-env-file, --config=)"
            ? `"bun" --no-env-file "--config=${join(npm, "src", "adapters", "empty-bunfig.toml")}" run "${hookTs}"`
            : `"${binary}" hook`;
      writeSettings({ SessionStart: [command], UserPromptSubmit: [command], Stop: [command], SessionEnd: [command], PreCompact: [command] });
      const env = pluginEnv({ PATH: `${bin}:${emptyBin}`, COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1" });
      const start = launch("hook", payload("SessionStart"), env);
      expect(start.code).toBe(0);
      expect(start.stderr).toContain("plugin hook stood down");
      const said = systemMessage(start.stdout) ?? "";
      expect(said).toContain("running from a folder");
      expect(said).toContain("Nothing to do.");
      expect(start.stdout).not.toContain("additionalContext"); // no wake
      const prompt = launch("hook", payload("UserPromptSubmit"), env);
      expect(prompt.code).toBe(0);
      expect(prompt.stdout).toBe(""); // no recall
      expect(prompt.stderr).toContain("plugin hook stood down");
      // No store opened: the gate stops the hook before the plugin's first run,
      // which is where a store would be chosen. (With the gate broken, the
      // explicit-dir guard above refuses that first run, so the folder below
      // stays absent either way; the "first run" lines are what tell.)
      expect(start.stderr).not.toContain("first run");
      expect(prompt.stderr).not.toContain("first run");
      expect(existsSync(join(home, ".counterparts"))).toBe(false);
    });
  }

  test("a plugin that did not stand down beside a settings hook: each event once, by claim", async () => {
    // The 2026-10-09 shape: both wirings run, over one store. (Here the plugin
    // misses the npm wiring because none is in settings; on the owner's machine
    // it was an older plugin that could not read 0.3.14's line.)
    expect(launch("hook", payload("SessionStart", "claim-setup"), pluginEnv()).code).toBe(0);
    const settingsEnv = pluginEnv();
    delete settingsEnv["CLAUDE_PLUGIN_ROOT"];
    delete settingsEnv["CLAUDE_PLUGIN_DATA"];
    const start = (args: readonly string[], env: Record<string, string>, input: string): Promise<{ stdout: string; stderr: string }> =>
      new Promise((done, fail) => {
        const child = spawn(args[0] ?? "", args.slice(1), { env, stdio: ["pipe", "pipe", "pipe"] });
        let stdout = "";
        let stderr = "";
        child.stdout.on("data", (b: Buffer) => (stdout += b.toString("utf8")));
        child.stderr.on("data", (b: Buffer) => (stderr += b.toString("utf8")));
        child.on("error", fail);
        child.on("close", () => done({ stdout, stderr }));
        child.stdin.end(input);
      });
    for (const event of ["SessionStart", "UserPromptSubmit"]) {
      const input = payload(event, "claim-both");
      const [plugin, settings] = await Promise.all([
        start(["/bin/sh", LAUNCHER, "hook"], pluginEnv(), input),
        start([process.execPath, "run", HOOK_SCRIPT], settingsEnv, input),
      ]);
      const lost = [plugin, settings].filter((r) => r.stderr.includes("stood down by claim"));
      expect(lost).toHaveLength(1);
      expect(lost[0]?.stdout).toBe("");
    }
    const s = Store.open({ dir: join(home, ".counterparts", "store") });
    try {
      const rows = s.eventLog({ name: "adapter.hook.claim.lost" }).map((r) => JSON.parse(r.payload ?? "{}") as Record<string, unknown>);
      expect(rows).toHaveLength(2);
      for (const row of rows) expect([row["lost"], row["won"]].sort()).toEqual(["plugin", "settings"]);
    } finally {
      s.close();
    }
  }, 120_000);

  test("not launched as the plugin (no CLAUDE_PLUGIN_ROOT): no first run", () => {
    const env = pluginEnv();
    delete env["CLAUDE_PLUGIN_ROOT"];
    const r = launch("hook", payload("SessionStart"), { ...env, COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1" });
    expect(r.code).toBe(0);
    expect(r.stdout).not.toMatch(/first run|Counterparts is set up/);
    expect(existsSync(join(home, ".counterparts", "claude-code.json"))).toBe(false);
  });

  test("no runtime: SessionStart says what to install, every other event is silent, the server exits 127", () => {
    // The single binary's download is off, so this never reaches the network
    // whatever `.claude-plugin/binaries.json` holds (test/plugin-binary.test.ts
    // covers the download).
    const env = pluginEnv({ COUNTERPARTS_RUNTIME: join(work, "no", "bun"), COUNTERPARTS_BINARY_DOWNLOAD: "off" });
    const start = launch("hook", payload("SessionStart"), env);
    expect(start.code).toBe(0);
    const out = JSON.parse(start.stdout) as { systemMessage: string; hookSpecificOutput: { hookEventName: string } };
    expect(out.systemMessage).toContain("Bun 1.3+ or Node.js 22.15+");
    expect(out.hookSpecificOutput.hookEventName).toBe("SessionStart");
    expect(launch("hook", payload("Stop"), env)).toEqual({ code: 0, stdout: "", stderr: "" });
    const server = launch("mcp", "", env);
    expect(server.code).toBe(127);
    expect(server.stderr).toContain("Bun 1.3+ or Node.js 22.15+");
  });

  test("a Node older than 22.15 is not a runtime", () => {
    const fake = join(emptyBin, "node");
    writeFileSync(fake, "#!/bin/sh\necho v20.19.1\n", { mode: 0o755 });
    const r = launch("mcp", "", pluginEnv({ COUNTERPARTS_RUNTIME: fake, COUNTERPARTS_BINARY_DOWNLOAD: "off" }));
    expect(r.code).toBe(127);
  });

  const rpc = (lines: object[]): string => lines.map((l) => JSON.stringify(l)).join("\n") + "\n";
  const handshake = rpc([
    { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "claude-code", version: "test" } } },
    { jsonrpc: "2.0", method: "notifications/initialized" },
    { jsonrpc: "2.0", id: 2, method: "tools/list" },
  ]);
  const responses = (stdout: string): Record<string, unknown>[] =>
    stdout
      .split("\n")
      .filter((l) => l.trim().length > 0)
      .map((l) => JSON.parse(l) as Record<string, unknown>);

  test("the server, npm registration live: the protocol, no tools, the reason in instructions, nothing opened", () => {
    const entry = { type: "stdio", command: process.execPath, args: ["run", MCP_SCRIPT] };
    writeFileSync(join(home, ".claude.json"), JSON.stringify({ mcpServers: { counterparts: entry } }));
    const r = launch("mcp", handshake, pluginEnv());
    const [init, list] = responses(r.stdout);
    expect((init?.["result"] as { instructions: string }).instructions).toContain("standing down");
    expect((list?.["result"] as { tools: unknown[] }).tools).toEqual([]);
    expect(existsSync(join(home, ".counterparts"))).toBe(false);
  });

  test("the server on a machine with no install: first run, then every tool", () => {
    const r = launch("mcp", handshake, pluginEnv());
    const [, list] = responses(r.stdout);
    const tools = (list?.["result"] as { tools: { name: string }[] }).tools.map((t) => t.name);
    expect(tools).toContain("recall");
    expect(tools).toContain("remember");
    expect(existsSync(join(home, ".counterparts", "claude-code.json"))).toBe(true);
  });

  // ── the first-run line, whichever side makes the install ──────────────────
  //
  // 0.3.15's plugin loop, step 12: with the sidebar mod's `"modules"` in
  // hooks.json, Claude Code starts the plugin's SessionStart command after its
  // hooks worker, and the server's first run has finished by then. The hook
  // found the configuration there and said nothing, so a new user was never
  // told a memory had been set up.

  const FIRST_RUN_LINE = "Counterparts is set up: a memory that stays on this computer, in ~/.counterparts.";
  const wake = (stdout: string): { systemMessage?: string; hookSpecificOutput?: { additionalContext?: string } } =>
    JSON.parse(stdout) as { systemMessage?: string; hookSpecificOutput?: { additionalContext?: string } };

  test("server first (the order since the sidebar module): the session's first SessionStart says the line, once", () => {
    const server = launch("mcp", handshake, pluginEnv());
    expect(existsSync(join(home, ".counterparts", "claude-code.json"))).toBe(true);
    // The server has no channel to the person: nothing in its instructions,
    // and the notice waits for the hook.
    expect(server.stdout).not.toMatch(/first run|Counterparts is set up/);
    expect(existsSync(noticeIn())).toBe(true);

    const start = launch("hook", payload("SessionStart"), pluginEnv());
    expect(start.code).toBe(0);
    const out = wake(start.stdout);
    expect(out.systemMessage).toContain(FIRST_RUN_LINE);
    expect(out.hookSpecificOutput?.additionalContext ?? "").toContain("Now:");
    expect(existsSync(noticeIn())).toBe(false);

    // Never again: not at the next session, not from a server started after it.
    launch("mcp", handshake, pluginEnv());
    const again = launch("hook", payload("SessionStart", "plugin-test-2"), pluginEnv());
    expect(again.stdout).not.toMatch(/first run|Counterparts is set up/);
    expect(again.stdout).toContain("Now:");
  });

  test("hook first: the hook makes the install and says the line; the server after it says and leaves nothing", () => {
    const start = launch("hook", payload("SessionStart"), pluginEnv());
    expect(start.code).toBe(0);
    expect(wake(start.stdout).systemMessage).toContain(FIRST_RUN_LINE);
    expect(existsSync(noticeIn())).toBe(false);

    const server = launch("mcp", handshake, pluginEnv());
    expect(server.stderr).not.toContain("plugin first run");
    expect(existsSync(noticeIn())).toBe(false);
    expect(launch("hook", payload("SessionStart", "plugin-test-2"), pluginEnv()).stdout).not.toMatch(/first run|Counterparts is set up/);
  });

  test("a prompt made the install (the plugin enabled mid-session): the next SessionStart says the line", () => {
    const prompt = launch("hook", payload("UserPromptSubmit"), pluginEnv());
    expect(prompt.code).toBe(0);
    expect(prompt.stdout).not.toMatch(/first run|Counterparts is set up/);
    expect(existsSync(join(home, ".counterparts", "claude-code.json"))).toBe(true);
    const start = launch("hook", payload("SessionStart", "plugin-test-2"), pluginEnv());
    expect(wake(start.stdout).systemMessage).toContain(FIRST_RUN_LINE);
  });

  test(
    "the hook and the server together: whichever makes the install, the SessionStart says the line exactly once",
    async () => {
      const run = (mode: string, input: string): Promise<{ stdout: string; stderr: string }> =>
        new Promise((done, fail) => {
          const child = spawn("/bin/sh", [LAUNCHER, mode], { env: pluginEnv(), stdio: ["pipe", "pipe", "pipe"] });
          let stdout = "";
          let stderr = "";
          child.stdout.on("data", (b: Buffer) => (stdout += b.toString("utf8")));
          child.stderr.on("data", (b: Buffer) => (stderr += b.toString("utf8")));
          child.on("error", fail);
          child.on("close", () => done({ stdout, stderr }));
          child.stdin.end(input);
        });
      const [hook, server] = await Promise.all([run("hook", payload("SessionStart")), run("mcp", handshake)]);
      expect(existsSync(join(home, ".counterparts", "claude-code.json"))).toBe(true);
      expect((wake(hook.stdout).systemMessage ?? "").split("Counterparts is set up").length - 1).toBe(1);
      expect(server.stdout).not.toMatch(/first run|Counterparts is set up/);
      expect(existsSync(noticeIn())).toBe(false);
    },
    120_000,
  );

  test("the npm hooks live: a first run the plugin's server made is never announced, then or after a move to the plugin", () => {
    // The plugin's server made the install (no npm server registered), but the
    // npm install's hooks are live: the npm install speaks for this memory.
    launch("mcp", handshake, pluginEnv());
    expect(existsSync(noticeIn())).toBe(true);
    writeSettings({ SessionStart: [liveHookCommand()], UserPromptSubmit: [liveHookCommand()] });
    const start = launch("hook", payload("SessionStart"), pluginEnv());
    expect(start.stderr).toContain("plugin hook stood down");
    expect(start.stdout).not.toMatch(/first run|Counterparts is set up/);
    expect(existsSync(noticeIn())).toBe(false);
    // The npm hooks removed: the plugin wakes on the same memory, and the first
    // run is not news any more.
    writeSettings({});
    const moved = launch("hook", payload("SessionStart", "plugin-test-2"), pluginEnv());
    expect(moved.stdout).toContain("Now:");
    expect(moved.stdout).not.toMatch(/first run|Counterparts is set up/);
  });
});

// ── the npm install's own processes (review of #328) ────────────────────────
//
// The owner runs Counterparts from the npm install, and this PR's runtime code
// ships in that same package. These run the hook and the server exactly as
// `connect` wires them — `<runtime> run <script>`, no launcher, no guard (the
// owner's host has none) — with the plugin ALSO recorded installed and enabled,
// and once more with a `CLAUDE_PLUGIN_ROOT` inherited from somewhere, naming
// another copy. Nothing of the plugin's may happen in any of them: no first
// run, no stand-down, no line of its own, and the same bytes either way.

describe("the npm install's hook and server never take themselves for the plugin", () => {
  // A version past the plugin's floor (`update-check.ts#PLUGIN_FLOOR`), so no line here is about an older plugin.
  const OTHER_COPY = (): string => join(home, ".claude", "plugins", "cache", "counterparts", "counterparts", "9.0.0");

  /** The npm wiring's environment: no plugin variables, no explicit-dir guard. */
  function npmEnv(extra: Record<string, string> = {}): Record<string, string> {
    return {
      PATH: emptyBin,
      HOME: home,
      USERPROFILE: home,
      // The suite's own zone, not a fixed one: the in-process runner dates the
      // store's first day in this zone, so a child in another zone can read
      // tomorrow (Denver after 18:00 vs UTC) and wake on day 2 instead of day 1.
      TZ: Intl.DateTimeFormat().resolvedOptions().timeZone,
      BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0",
      CLAUDE_PROJECT_DIR: project,
      ...extra,
    };
  }

  function npmHook(event: string, env: Record<string, string>, session = "npm-test-1"): { code: number; stdout: string; stderr: string } {
    const r = spawnSync(process.execPath, ["run", HOOK_SCRIPT], { input: payload(event, session), encoding: "utf8", env, timeout: 60_000 });
    return { code: r.status ?? -1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
  }

  /** The owner's machine: an install, the npm hooks and server wired, and the
   *  plugin recorded installed and enabled beside them. */
  function bothInstalled(): void {
    expect(ensureFirstRun({ choice: defaultChoice(), env: firstRunEnv(), home, lockPath: firstRunLockPath(defaultChoice().path, tmp), noticePath: noticeIn() }).state).toBe("created");
    const hooks: Record<string, string[]> = {};
    for (const e of HOST_EVENTS) hooks[e] = [liveHookCommand()];
    writeSettings(hooks);
    const settings = readJson(join(home, ".claude", "settings.json"));
    writeFileSync(join(home, ".claude", "settings.json"), JSON.stringify({ ...settings, enabledPlugins: { "counterparts@counterparts": true } }));
    writeFileSync(join(home, ".claude.json"), JSON.stringify({ mcpServers: { counterparts: { type: "stdio", command: process.execPath, args: ["run", MCP_SCRIPT] } } }));
    mkdirSync(join(home, ".claude", "plugins"), { recursive: true });
    mkdirSync(OTHER_COPY(), { recursive: true });
    writeFileSync(
      join(home, ".claude", "plugins", "installed_plugins.json"),
      JSON.stringify({ version: 2, plugins: { "counterparts@counterparts": [{ scope: "user", installPath: OTHER_COPY(), version: "9.0.0" }] } }),
    );
  }

  const PLUGIN_WORDS = /first run|installed twice|standing down|stood down|plugin/i;
  /** The temp directory's own name says "plugin"; only what the process said counts. */
  const said = (s: string): string => s.split(work).join("<work>");
  /** The clock line is the only thing two runs a minute apart may disagree on. */
  const steady = (s: string): string => s.replace(/Now: [^\n"\\]*/g, "Now: <now>");

  test(
    "no install: the npm hook makes nothing and says nothing of the plugin's, on any event",
    () => {
      for (const event of HOST_EVENTS) {
        const r = npmHook(event, npmEnv());
        expect(r.code).toBe(0);
        expect(said(r.stdout + r.stderr)).not.toMatch(PLUGIN_WORDS);
      }
      // The first run's one mark. (The default store itself is master's to make or
      // not: an unguarded hook with no configuration opens it, as it always has.)
      expect(existsSync(join(home, ".counterparts", "claude-code.json"))).toBe(false);
    },
    120_000,
  );

  test(
    "installed both ways: every event of the npm hook runs in full, and an inherited CLAUDE_PLUGIN_ROOT changes not a byte",
    async () => {
      bothInstalled();
      // Somebody who has met already: the first meeting's offer is said once a
      // day, so the second arm would differ by it, and it is not what this
      // test is about (`core/onboarding.ts#offerDue`).
      const met = Store.open({ dir: join(home, ".counterparts", "store") });
      met.setMeta("onboarding.meet", "done");
      met.close();
      // The day's wake, published BEFORE either arm. A first-run install wakes
      // under Claude Code's ceiling (2026-10-12), so the worker the first arm's
      // Stop spawns would otherwise publish one between the two arms, and the
      // second would wake on it while the first woke on the bootstrap line.
      // Re-renders the same day, with nothing new, are byte for byte.
      // The transcript index too (P8 lane S): the worker that first arm's Stop
      // starts makes it, and the wake's check line shows once it exists.
      expect((await runOnce({ config: runnerConfig(defaultChoice().path, {}).config, embedder: null, transcripts: {} })).ran).toBe(true);
      const plain: string[] = [];
      for (const event of HOST_EVENTS) {
        const r = npmHook(event, npmEnv(), "npm-test-plain");
        expect(r.code).toBe(0);
        expect(said(r.stdout + r.stderr)).not.toMatch(PLUGIN_WORDS);
        plain.push(steady(JSON.stringify(r).replaceAll("npm-test-plain", "<session>")));
      }
      // The wake is the npm hook's own, delivered — not a stand-down.
      expect(plain[0]).toContain("Now: <now>");
      const inherited: string[] = [];
      for (const event of HOST_EVENTS) {
        // The same length as the first arm's id: the wake's head names its
        // session (`session=…`, WK3), so the id counts in its `bytes=`.
        const r = npmHook(event, npmEnv({ CLAUDE_PLUGIN_ROOT: OTHER_COPY(), CLAUDE_PLUGIN_DATA: join(home, "plugin-data") }), "npm-test-inher");
        inherited.push(steady(JSON.stringify(r).replaceAll("npm-test-inher", "<session>")));
      }
      expect(inherited).toEqual(plain);
    },
    120_000,
  );

  test("a plugin first run's notice waiting: the npm hook neither says it nor takes it", () => {
    bothInstalled(); // its first run left the notice in this test's temp directory
    expect(existsSync(noticeIn())).toBe(true);
    for (const env of [npmEnv({ TMPDIR: tmp }), npmEnv({ TMPDIR: tmp, CLAUDE_PLUGIN_ROOT: OTHER_COPY() })]) {
      const r = npmHook("SessionStart", env);
      expect(r.code).toBe(0);
      expect(r.stdout + r.stderr).not.toMatch(/first run|Counterparts is set up/);
      expect(existsSync(noticeIn())).toBe(true);
    }
  });

  test(
    "installed both ways: the npm server offers every tool, with or without an inherited CLAUDE_PLUGIN_ROOT",
    () => {
      bothInstalled();
      const handshake =
        [
          { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "claude-code", version: "test" } } },
          { jsonrpc: "2.0", method: "notifications/initialized" },
          { jsonrpc: "2.0", id: 2, method: "tools/list" },
        ]
          .map((l) => JSON.stringify(l))
          .join("\n") + "\n";
      const serve = (env: Record<string, string>): { init: Record<string, unknown>; tools: string[]; stderr: string } => {
        const r = spawnSync(process.execPath, ["run", MCP_SCRIPT], { input: handshake, encoding: "utf8", env, timeout: 60_000 });
        const lines = (r.stdout ?? "")
          .split("\n")
          .filter((l) => l.trim().length > 0)
          .map((l) => JSON.parse(l) as Record<string, unknown>);
        const init = (lines[0]?.["result"] ?? {}) as Record<string, unknown>;
        const tools = ((lines[1]?.["result"] as { tools?: { name: string }[] } | undefined)?.tools ?? []).map((t) => t.name);
        return { init, tools, stderr: r.stderr ?? "" };
      };
      const plain = serve(npmEnv());
      expect(plain.tools.length).toBe(10);
      expect(said(String(plain.init["instructions"] ?? ""))).not.toMatch(PLUGIN_WORDS);
      expect(said(plain.stderr)).not.toMatch(PLUGIN_WORDS);
      const inherited = serve(npmEnv({ CLAUDE_PLUGIN_ROOT: OTHER_COPY(), CLAUDE_PLUGIN_DATA: join(home, "plugin-data") }));
      expect(inherited.tools).toEqual(plain.tools);
      expect(inherited.init).toEqual(plain.init);
      expect(inherited.stderr).toBe(plain.stderr);
    },
    120_000,
  );
});

// ── doctor, for a plugin install ────────────────────────────────────────────

describe("doctor's Claude Code line knows the plugin", () => {
  const ID = "counterparts@counterparts";

  function recordPlugin(enabled?: boolean, file = join(home, ".claude", "settings.json")): void {
    mkdirSync(join(home, ".claude", "plugins"), { recursive: true });
    writeFileSync(
      join(home, ".claude", "plugins", "installed_plugins.json"),
      JSON.stringify({
        version: 2,
        plugins: { [ID]: [{ scope: "user", installPath: join(home, "cache", "9.0.0"), version: "9.0.0" }] },
      }),
    );
    if (enabled !== undefined) {
      mkdirSync(join(file, ".."), { recursive: true });
      const was = existsSync(file) ? readJson(file) : {};
      writeFileSync(file, JSON.stringify({ ...was, enabledPlugins: { [ID]: enabled } }));
    }
  }

  function hostFinding(host: HostReading): Finding {
    const dir = join(work, "store");
    Counterpart.open({ dir }).close();
    const store = Store.open({ dir });
    try {
      const found = doctorFindings({
        configPath: join(work, "claude-code.json"),
        configReason: "loaded",
        config: { dataDir: dir },
        dir,
        store,
        today: "2026-10-09",
        refusals: {},
        host,
      }).find((f) => f.key === "host");
      if (found === undefined) throw new Error("no host finding");
      return found;
    } finally {
      store.close();
    }
  }

  test("pluginInstall reads Claude Code's record and the enabled switch, local settings last", () => {
    expect(pluginInstall({ home, env: {}, cwd: project })).toBeNull();
    recordPlugin();
    expect(pluginInstall({ home, env: {}, cwd: project })).toEqual({
      id: ID,
      installPath: join(home, "cache", "9.0.0"),
      version: "9.0.0",
      scope: "user",
      projectPath: null,
      enabled: true,
      standsDown: null,
      readsMarker: false,
    });
    recordPlugin(false);
    expect(pluginInstall({ home, env: {}, cwd: project })?.enabled).toBe(false);
    recordPlugin(true, join(project, ".claude", "settings.local.json"));
    expect(pluginInstall({ home, env: {}, cwd: project })?.enabled).toBe(true);
  });

  test("the plugin alone is connected — not \"run counterparts connect\"", () => {
    recordPlugin();
    const f = hostFinding(readHost(home, project, {}));
    expect(f.severity).toBe("green");
    expect(f.detail).toContain("connected as the Claude Code plugin (counterparts@counterparts 9.0.0)");
    expect(f.fix).toBe("");
  });

  test("a disabled plugin is no install: the line is what it always was", () => {
    recordPlugin(false);
    const f = hostFinding(readHost(home, project, {}));
    expect(f.severity).toBe("amber");
    expect(f.detail).toContain("no hook of ours is connected");
  });

  test("the npm wiring alone (the owner's machine): green, and not a word about a plugin", () => {
    const hooks: Record<string, string[]> = {};
    for (const e of HOST_EVENTS) hooks[e] = [liveHookCommand()];
    writeSettings(hooks);
    writeFileSync(
      join(home, ".claude.json"),
      JSON.stringify({ mcpServers: { counterparts: { type: "stdio", command: process.execPath, args: ["run", MCP_SCRIPT] } } }),
    );
    // Another plugin installed changes nothing: only `counterparts@…` is ours.
    mkdirSync(join(home, ".claude", "plugins"), { recursive: true });
    writeFileSync(
      join(home, ".claude", "plugins", "installed_plugins.json"),
      JSON.stringify({ version: 2, plugins: { "design@knowledge-work": [{ scope: "user", installPath: join(home, "x"), version: "1.0.0" }] } }),
    );
    const f = hostFinding(readHost(home, project, {}));
    expect(f.severity).toBe("green");
    expect(f.detail).not.toMatch(/plugin/i);
    expect(f.fix).toBe("");
  });

  test("a hook line a later version wrote, with flags this build does not know: connected, and its runtime kept", () => {
    const hooks: Record<string, string[]> = {};
    for (const e of HOST_EVENTS) hooks[e] = [`"${process.execPath}" --smol --no-env-file "--config=/e.toml" run "${HOOK_SCRIPT}"`];
    writeSettings(hooks);
    const host = readHost(home, project, {});
    expect(host.events).toEqual([...HOST_EVENTS].sort());
    expect(host.runtimes).toEqual([
      { exe: process.execPath, kind: "bun", present: true, used: ["hooks"], projectEnv: [] },
    ]);
  });

  test("the plugin AND the npm wiring: amber, and both ways out", () => {
    const hooks: Record<string, string[]> = {};
    for (const e of HOST_EVENTS) hooks[e] = [liveHookCommand()];
    writeSettings(hooks);
    writeFileSync(
      join(home, ".claude.json"),
      JSON.stringify({ mcpServers: { counterparts: { type: "stdio", command: process.execPath, args: ["run", MCP_SCRIPT] } } }),
    );
    recordPlugin(true);
    const f = hostFinding(readHost(home, project, {}));
    expect(f.severity).toBe("amber");
    expect(f.detail).toContain("ALSO installed as the Claude Code plugin");
    expect(f.fix).toContain("counterparts disconnect");
    expect(f.fix).toContain("claude plugin uninstall counterparts@counterparts");
  });

  // THE NPM DOCTOR BESIDE AN INSTALLED PLUGIN: which flavor sits at its
  // installPath decides whether "stands down" is true (review of #481).
  function npmBesidePlugin(flavorFile: string): Finding {
    const hooks: Record<string, string[]> = {};
    for (const e of HOST_EVENTS) hooks[e] = [liveHookCommand()];
    writeSettings(hooks);
    writeFileSync(
      join(home, ".claude.json"),
      JSON.stringify({ mcpServers: { counterparts: { type: "stdio", command: process.execPath, args: ["run", MCP_SCRIPT] } } }),
    );
    recordPlugin(true);
    const at = join(home, "cache", "9.0.0", "src", "adapters", flavorFile);
    mkdirSync(dirname(at), { recursive: true });
    writeFileSync(at, "");
    const host = readHost(home, project, {});
    expect(host.mcpRead).toBe(true);
    return hostFinding(host);
  }
  /** A counterparts-sidebar install recorded beside the plugin, its copy at cache/sb. */
  function recordSidebar(): void {
    const file = join(home, ".claude", "plugins", "installed_plugins.json");
    const recorded = readJson(file) as { plugins: Record<string, unknown> };
    recorded.plugins["counterparts-sidebar@counterparts"] = [{ scope: "user", installPath: join(home, "cache", "sb"), version: "0.3.32" }];
    writeFileSync(file, JSON.stringify(recorded));
  }

  test("npm's doctor beside the DIRECTORY flavor of the plugin: both run, said truthfully, remove one", () => {
    const f = npmBesidePlugin("runtime.js");
    expect(f.severity).toBe("amber");
    expect(f.detail).toContain("so both are running, on the same memory");
    expect(f.detail).toContain("wired twice until a later version");
    expect(f.detail).not.toContain("stands down");
    expect(f.fix).toContain("keeping one is simpler, and nothing is lost either way");
    expect(f.fix).toContain("claude plugin uninstall counterparts@counterparts");
    expect(f.fix).toContain("`/plugin uninstall counterparts@counterparts` inside Claude Code");
  });

  test("npm's doctor beside a directory flavor that reads the marker: stands down once the marker holds, both run until then", () => {
    mkdirSync(join(home, "cache", "9.0.0", "src", "adapters"), { recursive: true });
    writeFileSync(join(home, "cache", "9.0.0", "src", "adapters", "npm-live.js"), "");
    let f = npmBesidePlugin("runtime.js");
    expect(f.detail).toContain("has no word from this install yet, so both are running");
    // The npm side's write (a hook, `connect`): from now on the plugin stands down.
    mkdirSync(dirname(defaultChoice().path), { recursive: true });
    writeFileSync(defaultChoice().path, "{}");
    expect(noteNpmLive({ configPath: defaultChoice().path, home, env: {}, build: "0.3.25" })).toBe("written");
    const host = readHost(home, project, {});
    f = hostFinding({ ...host, npmMarker: npmMarkerReading(defaultChoice().path, {}) });
    expect(f.detail).toContain("which stands down while this wiring is live");
    expect(f.detail).not.toContain("both are running");
    expect(f.fix).toContain("keeping one is simpler");
  });

  test("doctor's Installed twice: today's exact words without the sidebar plugin; beside it and standing down, green with nothing to fix", () => {
    const today =
      "Installed twice; keeping one is simpler, and nothing is lost either way: to keep only the plugin, run `counterparts disconnect` " +
      "and restart Claude Code; to keep only this install, run `claude plugin uninstall counterparts@counterparts` " +
      "(or `/plugin uninstall counterparts@counterparts` inside Claude Code).";
    const f = npmBesidePlugin("plugin-run.sh");
    expect(f.severity).toBe("amber");
    expect(f.fix).toBe(today);
    // The counterparts-sidebar plugin recorded too: the setup we recommend an
    // npm user who wants the sidebar. The plugin stands down; nothing to fix.
    recordSidebar();
    const host = readHost(home, project, {});
    expect(host.sidebarPlugin).toBe(true);
    const beside = hostFinding(host);
    expect(beside.severity).toBe("green");
    expect(beside.detail).toContain("is installed for the counterparts-sidebar plugin, which needs it, and stands down while this wiring is live");
    expect(beside.fix).toBe("");
    // Turned off in the settings, the sidebar is not there: the advice as it was.
    writeFileSync(join(home, ".claude", "settings.json"), JSON.stringify({ ...readJson(join(home, ".claude", "settings.json")), enabledPlugins: { "counterparts@counterparts": true, "counterparts-sidebar@counterparts": false } }));
    expect(readHost(home, project, {}).sidebarPlugin).toBe(false);
    expect(hostFinding(readHost(home, project, {})).fix).toBe(today);
  });

  test("doctor beside the sidebar plugin when both really run (the directory flavor): amber, and never says to uninstall or leave it as it is", () => {
    npmBesidePlugin("runtime.js");
    recordSidebar();
    const f = hostFinding(readHost(home, project, {}));
    expect(f.severity).toBe("amber");
    expect(f.detail).toContain("so both are running");
    expect(f.fix).toContain("Keep it installed (the counterparts-sidebar plugin needs it) and update it, `claude plugin update counterparts@counterparts`");
    expect(f.fix).toContain("keep only the plugin: run `counterparts disconnect`");
    expect(f.fix).not.toContain("plugin uninstall");
    expect(f.fix).not.toContain("leave the plugin");
  });

  test("a counterparts-sidebar install refused for an older counterparts (still recorded) is no sidebar beside it", () => {
    npmBesidePlugin("plugin-run.sh");
    const sb = join(home, "cache", "sb");
    mkdirSync(join(sb, ".claude-plugin"), { recursive: true });
    writeFileSync(join(sb, ".claude-plugin", "plugin.json"), JSON.stringify({ name: "counterparts-sidebar", dependencies: [{ name: "counterparts", version: ">=99.0.0" }] }));
    recordSidebar();
    expect(sidebarPluginRecorded({ home, env: {}, cwd: project })).toBe(false);
    expect(hostFinding(readHost(home, project, {})).severity).toBe("amber");
    // Its floor met by the counterparts recorded beside it: there.
    writeFileSync(join(sb, ".claude-plugin", "plugin.json"), JSON.stringify({ name: "counterparts-sidebar", dependencies: [{ name: "counterparts", version: ">=0.0.1" }] }));
    expect(sidebarPluginRecorded({ home, env: {}, cwd: project })).toBe(true);
  });

  test("npm's doctor beside the LAUNCHER flavor of the plugin: it stands down", () => {
    const f = npmBesidePlugin("plugin-run.sh");
    expect(f.detail).toContain("which stands down while this wiring is live");
    expect(f.detail).not.toContain("both are running");
  });

  test("pluginInstall reads the flavor from installPath", () => {
    recordPlugin();
    expect(pluginInstall({ home, env: {}, cwd: null })?.standsDown).toBeNull();
    const dir = join(home, "cache", "9.0.0", "src", "adapters");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "runtime.js"), "");
    expect(pluginInstall({ home, env: {}, cwd: null })?.standsDown).toBe(false);
    writeFileSync(join(dir, "plugin-run.sh"), "");
    expect(pluginInstall({ home, env: {}, cwd: null })?.standsDown).toBe(true);
  });

  // THE PLUGIN DIRECTORY'S BUILD (2026-10-14): it never opens ~/.claude.json
  // (`runtime.ts#readsHostUserConfig`), so doctor has no MCP clause, and its
  // plugin does not stand down beside the npm install.
  test("the directory build: the plugin alone is connected, and ~/.claude.json is not read", () => {
    recordPlugin();
    // A directory where the file should be: read, it is "could not be read".
    mkdirSync(join(home, ".claude.json"));
    expect(readHost(home, project, {}).mcpUnreadable).toBe(true);
    const host = readHost(home, project, {}, false);
    expect(host.mcpRead).toBe(false);
    expect(host.mcpUnreadable).toBe(false);
    const f = hostFinding(host);
    expect(f.severity).toBe("green");
    expect(f.detail).toContain("connected as the Claude Code plugin (counterparts@counterparts 9.0.0)");
  });

  test("the directory build beside the npm wiring: amber, says both run, names no ~/.claude.json and offers no registration", () => {
    const hooks: Record<string, string[]> = {};
    for (const e of HOST_EVENTS) hooks[e] = [liveHookCommand()];
    writeSettings(hooks);
    writeFileSync(
      join(home, ".claude.json"),
      JSON.stringify({ mcpServers: { counterparts: { type: "stdio", command: process.execPath, args: ["run", MCP_SCRIPT] } } }),
    );
    recordPlugin(true);
    const host = readHost(home, project, {}, false);
    expect(host.mcp).toBe(false);
    expect(host.runtimes.flatMap((r) => r.used)).toEqual(["hooks"]);
    const f = hostFinding({ ...host, claudeOnPath: false, mcpAddLine: "claude mcp add counterparts" });
    expect(f.severity).toBe("amber");
    expect(f.detail).toContain("all 5 hook events are connected");
    expect(f.detail).toContain("reads none of Claude Code's files and has no word from this install yet, so both are running, on the same memory");
    expect(f.detail).not.toContain("stands down");
    expect(f.detail).not.toContain(".claude.json");
    // With the npm install's marker beside the configuration, it stands down.
    const marked = hostFinding({ ...host, npmMarker: { hooks: true, server: true } });
    expect(marked.detail).toContain("which stands down while this wiring is live");
    expect(f.data["mcpFile"]).toBeNull();
    expect(f.fix).not.toContain("registers the memory tools");
    expect(f.fix).not.toContain("claude mcp add");
    expect(f.fix).toContain("claude plugin uninstall counterparts@counterparts");
  });
});

// ── the npm install's marker, for the directory flavor (2026-10-15) ─────────
//
// The directory build reads none of Claude Code's files, so it stands down by
// a marker the npm install writes beside the configuration (`npm-live.ts`).
describe("the npm install's marker (npm-live.ts)", () => {
  const configPath = (): string => defaultChoice().path;
  function configured(): void {
    mkdirSync(dirname(configPath()), { recursive: true });
    writeFileSync(configPath(), "{}");
  }
  function wireBoth(): void {
    const hooks: Record<string, string[]> = {};
    for (const e of HOST_EVENTS) hooks[e] = [liveHookCommand()];
    writeSettings(hooks);
    writeFileSync(
      join(home, ".claude.json"),
      JSON.stringify({ mcpServers: { counterparts: { type: "stdio", command: process.execPath, args: ["run", MCP_SCRIPT], env: {} } } }),
    );
  }
  /** The directory flavor's view, from source (`readsUserConfig: false`). */
  function directory(read?: { hooks?: boolean; mcp?: boolean }, now?: number) {
    return npmWiringForGate({ home, env: {}, cwd: project, configPath: configPath(), readsUserConfig: false, ...(read === undefined ? {} : { read }), ...(now === undefined ? {} : { now }) });
  }

  test("the npm side writes a reading of the user-level wiring: owner-only, the live hook and server, the build and when", () => {
    configured();
    wireBoth();
    expect(noteNpmLive({ configPath: configPath(), home, env: {}, build: "0.3.25", now: 1_000 })).toBe("written");
    expect(statSync(npmLivePath(configPath())).mode & 0o777).toBe(0o600);
    const m = readNpmLive(configPath());
    expect(m?.build).toBe("0.3.25");
    expect(m?.writtenAt).toBe(1_000);
    expect(m?.claudeConfigDir).toBeNull();
    expect(m?.hooks).toEqual({ file: join(home, ".claude", "settings.json"), command: liveHookCommand() });
    expect(m?.server?.exe).toBe(process.execPath);
    expect(m?.server?.script).toBe(MCP_SCRIPT);
    expect(m?.server?.file).toBe(join(home, ".claude.json"));
    // Cheap after that: fresh until a day has passed, or the build or the Claude Code directory changes.
    expect(noteNpmLive({ configPath: configPath(), home, env: {}, build: "0.3.25", now: 1_000 + NPM_LIVE_REFRESH_MS - 1 })).toBe("fresh");
    expect(noteNpmLive({ configPath: configPath(), home, env: {}, build: "0.3.25", now: 1_000 + NPM_LIVE_REFRESH_MS })).toBe("written");
    expect(noteNpmLive({ configPath: configPath(), home, env: {}, build: "0.3.26", now: 1_000 + NPM_LIVE_REFRESH_MS })).toBe("written");
    // No temp file is left beside it.
    expect(readdirSync(dirname(configPath())).filter((n) => n.includes(".tmp"))).toEqual([]);
  });

  test("a project's wiring is not the user's: a hook in one project's settings writes no hooks half", () => {
    configured();
    mkdirSync(join(project, ".claude"), { recursive: true });
    writeFileSync(join(project, ".claude", "settings.json"), JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", command: liveHookCommand() }] }] } }));
    expect(noteNpmLive({ configPath: configPath(), home, env: {}, build: null })).toBe("written");
    expect(readNpmLive(configPath())).toMatchObject({ hooks: null, server: null });
    expect(directory()).toEqual({ hooks: [], mcp: [] });
  });

  test("skipped with no install, and in a build that reads none of Claude Code's files", () => {
    wireBoth();
    expect(noteNpmLive({ configPath: configPath(), home, env: {}, build: null })).toBe("skipped");
    configured();
    expect(noteNpmLive({ configPath: configPath(), home, env: {}, build: null, readsUserConfig: false })).toBe("skipped");
    expect(existsSync(npmLivePath(configPath()))).toBe(false);
  });

  test("the directory flavor with a live marker stands down, hooks and server, with the keep-one line", () => {
    configured();
    wireBoth();
    noteNpmLive({ configPath: configPath(), home, env: {}, build: "0.3.25" });
    // Claude Code's files are gone from under it: the marker alone decides.
    rmSync(join(home, ".claude.json"));
    rmSync(join(home, ".claude", "settings.json"));
    const origin = pluginOrigin({ home, env: {}, root: join(home, ".claude", "plugins", "cache", "claude-plugins-official", "counterparts", "0.3.25") });
    expect(origin).toMatchObject({ installed: true, id: "counterparts@claude-plugins-official" });
    const hooks = hookGate(directory({ mcp: false }), home, origin);
    expect(hooks.standDown).toBe(true);
    expect(hooks.line).toContain("the npm install (its hooks in ~/.claude/settings.json) and this plugin");
    expect(hooks.line).toContain("`/plugin uninstall counterparts@claude-plugins-official`");
    const server = mcpGate(directory({ hooks: false }), home, origin);
    expect(server.standDown).toBe(true);
    expect(server.instructions).toContain("user scope, ~/.claude.json");
    expect(server.instructions).toContain("Which one to keep is theirs to decide");
    expect(npmMarkerReading(configPath(), {})).toEqual({ hooks: true, server: true });
    // The full flavor never looks at it: with nothing wired, nothing stands down.
    expect(npmWiringForGate({ home, env: {}, cwd: project, configPath: configPath(), readsUserConfig: true })).toEqual({ hooks: [], mcp: [] });
  });

  test("a stale marker stands nothing down: its program gone, too old, another Claude Code directory, or none at all", () => {
    configured();
    expect(hookGate(directory(), home).standDown).toBe(false);
    // An npm install removed without `counterparts uninstall`: the program it names is gone.
    const gone = join(work, "gone", "src", "adapters", "claude-code", "bin", "hook.ts");
    const marker = {
      version: 1,
      build: "0.3.25",
      claudeConfigDir: null,
      writtenAt: Date.now(),
      hooks: { file: join(home, ".claude", "settings.json"), command: `"${process.execPath}" run "${gone}"` },
      server: { file: join(home, ".claude.json"), scope: "user", exe: process.execPath, script: gone.replace("claude-code/bin/hook.ts", "mcp/bin/serve.ts"), command: "x" },
    };
    writeFileSync(npmLivePath(configPath()), JSON.stringify(marker));
    expect(directory().hooks.map((h) => h.live)).toEqual([false]);
    expect(directory().mcp.map((m) => m.live)).toEqual([false]);
    expect(hookGate(directory(), home).standDown).toBe(false);
    expect(mcpGate(directory(), home).standDown).toBe(false);
    expect(npmMarkerReading(configPath(), {})).toEqual({ hooks: false, server: false });
    // Live programs, but written more than a week ago (or a week ahead): not believed.
    const live = { ...marker, hooks: { ...marker.hooks, command: liveHookCommand() }, server: { ...marker.server, script: MCP_SCRIPT } };
    writeFileSync(npmLivePath(configPath()), JSON.stringify(live));
    expect(hookGate(directory(), home).standDown).toBe(true);
    expect(mcpGate(directory(), home).standDown).toBe(true);
    expect(hookGate(directory(undefined, live.writtenAt + NPM_LIVE_MAX_AGE_MS + 1), home).standDown).toBe(false);
    expect(mcpGate(directory(undefined, live.writtenAt - NPM_LIVE_MAX_AGE_MS - 1), home).standDown).toBe(false);
    expect(mcpGate(directory(undefined, live.writtenAt + NPM_LIVE_MAX_AGE_MS - 1), home).standDown).toBe(true);
    // The hooks half is believed for two days only: an npm hook beside it rewrites it at every session start.
    expect(hookGate(directory(undefined, live.writtenAt + NPM_LIVE_HOOKS_MAX_AGE_MS - 1), home).standDown).toBe(true);
    expect(hookGate(directory(undefined, live.writtenAt + NPM_LIVE_HOOKS_MAX_AGE_MS + 1), home).standDown).toBe(false);
    expect(mcpGate(directory(undefined, live.writtenAt + NPM_LIVE_HOOKS_MAX_AGE_MS + 1), home).standDown).toBe(true);
    // Another Claude Code configuration directory's wiring says nothing about this one: it has a file of its own,
    // and a default-named file that claims another directory is not believed either.
    expect(npmWiringFromMarker({ configPath: configPath(), env: { CLAUDE_CONFIG_DIR: join(work, "other") } })).toEqual({ hooks: [], mcp: [] });
    writeFileSync(npmLivePath(configPath()), JSON.stringify({ ...live, claudeConfigDir: join(work, "other") }));
    expect(directory()).toEqual({ hooks: [], mcp: [] });
    writeFileSync(npmLivePath(configPath()), JSON.stringify(live));
    // A shape this build does not know.
    writeFileSync(npmLivePath(configPath()), JSON.stringify({ ...live, version: 2 }));
    expect(directory()).toEqual({ hooks: [], mcp: [] });
    writeFileSync(npmLivePath(configPath()), "not json");
    expect(directory()).toEqual({ hooks: [], mcp: [] });
    expect(removeNpmLive(configPath())).toBe(true);
    expect(removeNpmLive(configPath())).toBe(false);
  });

  test("one file per Claude Code directory: two of them sharing one memory keep their own reading", () => {
    configured();
    const other = join(work, "claude-b");
    mkdirSync(other, { recursive: true });
    writeSettings({ Stop: [liveHookCommand()] });
    noteNpmLive({ configPath: configPath(), home, env: {}, build: null });
    expect(noteNpmLive({ configPath: configPath(), home, env: { CLAUDE_CONFIG_DIR: other }, build: null })).toBe("written");
    const named = npmLivePath(configPath(), { CLAUDE_CONFIG_DIR: other });
    expect(named).not.toBe(npmLivePath(configPath()));
    expect(NPM_LIVE_NAME.test(named.split("/").pop() ?? "")).toBe(true);
    // B's settings (at $CLAUDE_CONFIG_DIR/settings.json) hold nothing; A's reading is untouched.
    expect(readNpmLive(configPath(), { CLAUDE_CONFIG_DIR: other })?.hooks).toBeNull();
    expect(readNpmLive(configPath())?.hooks).not.toBeNull();
    expect(noteNpmLive({ configPath: configPath(), home, env: {}, build: null })).toBe("fresh");
    expect(removeNpmLive(configPath(), { CLAUDE_CONFIG_DIR: other })).toBe(true);
    expect(existsSync(npmLivePath(configPath()))).toBe(true);
  });

  test("the npm install's server writes it at its start; the plugin's does not", async () => {
    expect(ensureFirstRun({ choice: defaultChoice(), env: firstRunEnv(), home, lockPath: firstRunLockPath(configPath(), tmp), noticePath: noticeIn() }).state).toBe("created");
    wireBoth();
    const npmEnv = { PATH: emptyBin, HOME: home, USERPROFILE: home, BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0", CLAUDE_PROJECT_DIR: project, TMPDIR: tmp };
    // The plugin's server, beside the npm registration: stands down, writes nothing.
    launch("mcp", "", pluginEnv());
    expect(existsSync(npmLivePath(configPath()))).toBe(false);
    const r = spawnSync(process.execPath, ["run", MCP_SCRIPT], { input: "", encoding: "utf8", env: npmEnv, timeout: 60_000 });
    expect(r.signal).toBeNull();
    expect(readNpmLive(configPath())?.server?.script).toBe(MCP_SCRIPT);
  }, 120_000);

  test("a half the npm install does not have stands nothing down: hooks only, and the plugin's server serves", () => {
    configured();
    writeSettings({ Stop: [liveHookCommand()] });
    noteNpmLive({ configPath: configPath(), home, env: {}, build: null });
    expect(hookGate(directory(), home).standDown).toBe(true);
    expect(mcpGate(directory(), home).standDown).toBe(false);
  });

  test("written by the npm install's hook, never by the plugin's", () => {
    expect(ensureFirstRun({ choice: defaultChoice(), env: firstRunEnv(), home, lockPath: firstRunLockPath(configPath(), tmp), noticePath: noticeIn() }).state).toBe("created");
    // The plugin alone: its hooks run and write no marker.
    for (const name of ["SessionStart", "UserPromptSubmit"]) expect(launch("hook", payload(name), pluginEnv()).code).toBe(0);
    expect(existsSync(npmLivePath(configPath()))).toBe(false);
    // The npm install's hook, wired in settings: it writes one.
    wireBoth();
    const npmEnv = { PATH: emptyBin, HOME: home, USERPROFILE: home, BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0", CLAUDE_PROJECT_DIR: project, TMPDIR: tmp };
    const r = spawnSync(process.execPath, ["run", HOOK_SCRIPT], { input: payload("UserPromptSubmit", "npm-marker-1"), encoding: "utf8", env: npmEnv, timeout: 60_000 });
    expect(r.status).toBe(0);
    const m = readNpmLive(configPath());
    expect(m?.hooks?.command).toBe(liveHookCommand());
    expect(m?.server?.script).toBe(MCP_SCRIPT);
    // Under the explicit-dir guard it writes nothing: a configuration nobody named is not touched.
    removeNpmLive(configPath());
    spawnSync(process.execPath, ["run", HOOK_SCRIPT], { input: payload("UserPromptSubmit", "npm-marker-2"), encoding: "utf8", env: { ...npmEnv, COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1" }, timeout: 60_000 });
    expect(existsSync(npmLivePath(configPath()))).toBe(false);
  }, 120_000);
});

// ── a paused folder with two wirings (rulings brief #19, 2026-10-10) ────────
//
// A paused folder's SessionStart says one line, and says it before anything
// is opened — so before the per-event claim, which needs the store's claims
// file and may not be written in a paused folder. What keeps the line to ONE
// beside the npm install is the plugin's gate, which stands the plugin down
// before it ever reads the scope registry.

describe("a paused folder with two wirings", () => {
  const SOURCES = ["startup", "resume", "clear", "compact"] as const;
  // `project` is `<HOME>/project`, so the folder is named `~/project` (review of #362).
  const PAUSED = "Counterparts memory is paused in ~/project;";

  /** The npm wiring's environment: no plugin variables, no explicit-dir guard. */
  function npmEnv(): Record<string, string> {
    return { PATH: emptyBin, HOME: home, USERPROFILE: home, BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0", CLAUDE_PROJECT_DIR: project };
  }

  function npmHook(input: string): { code: number; stdout: string; stderr: string } {
    const r = spawnSync(process.execPath, ["run", HOOK_SCRIPT], { input, encoding: "utf8", env: npmEnv(), timeout: 60_000 });
    return { code: r.status ?? -1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
  }

  function event(name: string, session: string, source?: string): string {
    return JSON.stringify({ hook_event_name: name, session_id: session, cwd: project, ...(source === undefined ? {} : { source }) });
  }

  /** An install, and `project` paused in the registry beside its configuration. */
  function pausedInstall(): string {
    expect(ensureFirstRun({ choice: defaultChoice(), env: firstRunEnv(), home, lockPath: firstRunLockPath(defaultChoice().path, tmp), noticePath: noticeIn() }).state).toBe("created");
    const base = dirname(defaultChoice().path);
    writeFileSync(join(base, "scopes.json"), JSON.stringify({ version: 1, scopes: { [project]: { mode: "paused", since: "2026-10-10T00:00:00.000Z" } } }));
    return base;
  }

  /** Every file under `dir`, with its size and mtime. */
  function snapshot(dir: string): Record<string, string> {
    const out: Record<string, string> = {};
    const walk = (d: string): void => {
      for (const entry of readdirSync(d, { withFileTypes: true })) {
        const p = join(d, entry.name);
        if (entry.isDirectory()) {
          out[`${p}/`] = "dir";
          walk(p);
        } else {
          const st = statSync(p);
          out[p] = `${String(st.size)}@${String(st.mtimeMs)}`;
        }
      }
    };
    walk(dir);
    return out;
  }

  const count = (s: string): number => s.split(PAUSED).length - 1;

  test("the plugin stands down beside the npm hooks: the notice ONCE, from the npm hook, and nothing written", () => {
    const base = pausedInstall();
    const hooks: Record<string, string[]> = {};
    for (const e of HOST_EVENTS) hooks[e] = [liveHookCommand()];
    writeSettings(hooks);
    const before = snapshot(base);
    // The install's store is there, so "nothing moved" covers it.
    expect(Object.keys(before).some((p) => p.startsWith(`${join(base, "store")}/`))).toBe(true);
    for (const source of SOURCES) {
      const input = event("SessionStart", "two-wirings", source);
      const plugin = launch("hook", input, pluginEnv());
      const npm = npmHook(input);
      expect([plugin.code, npm.code]).toEqual([0, 0]);
      expect(plugin.stderr).toContain("plugin hook stood down");
      // The plugin's own stand-down line, at the first start only, and no pause notice of its own.
      if (source === SOURCES[0]) expect(systemMessage(plugin.stdout) ?? "").toContain("running from a folder");
      else expect(plugin.stdout).toBe("");
      expect(count(plugin.stdout)).toBe(0);
      expect(systemMessage(npm.stdout)).toBe(`${PAUSED} \`counterparts scope ~/project --resume\` turns it back on.`);
      // Once across both: the person's line, in the npm hook's systemMessage only.
      expect(count(`${systemMessage(plugin.stdout) ?? ""}\n${systemMessage(npm.stdout) ?? ""}`)).toBe(1);
    }
    for (const name of ["UserPromptSubmit", "Stop", "SessionEnd", "PreCompact"]) {
      expect(launch("hook", event(name, "two-wirings"), pluginEnv()).stdout).toBe("");
      expect(npmHook(event(name, "two-wirings")).stdout).toBe("");
    }
    // Nothing under the install moved: no session record, no claims file, no log line.
    expect(snapshot(base)).toEqual(before);
  }, 120_000);

  test("a plugin that did NOT stand down (its gate missed the npm wiring): the claim is never reached, so each says it once, and nothing is written", async () => {
    // The shape the claim backs up in an ordinary folder ("a plugin that did not
    // stand down beside a settings hook", above): no npm wiring in settings, so
    // the plugin's gate sees none and both run. In a paused folder neither gets
    // as far as the claim, which is a write — so each wiring says the line once,
    // two lines in all. Doctor's "Installed twice" line is what names this shape.
    const base = pausedInstall();
    const before = snapshot(base);
    const start = (args: readonly string[], env: Record<string, string>, input: string): Promise<{ stdout: string; stderr: string }> =>
      new Promise((done, fail) => {
        const child = spawn(args[0] ?? "", args.slice(1), { env, stdio: ["pipe", "pipe", "pipe"] });
        let stdout = "";
        let stderr = "";
        child.stdout.on("data", (b: Buffer) => (stdout += b.toString("utf8")));
        child.stderr.on("data", (b: Buffer) => (stderr += b.toString("utf8")));
        child.on("error", fail);
        child.on("close", () => done({ stdout, stderr }));
        child.stdin.end(input);
      });
    const input = event("SessionStart", "gate-missed", "startup");
    const [plugin, settings] = await Promise.all([
      start(["/bin/sh", LAUNCHER, "hook"], pluginEnv(), input),
      start([process.execPath, "run", HOOK_SCRIPT], npmEnv(), input),
    ]);
    expect(plugin.stderr).not.toContain("stood down");
    expect(settings.stderr).not.toContain("stood down");
    // The plugin's command is its own launcher: a plugin install puts no
    // `counterparts` on PATH.
    expect(systemMessage(plugin.stdout)).toBe(
      `${PAUSED} \`sh ${join(ROOT, "src", "adapters", "plugin-run.sh")} cli scope ~/project --resume\` turns it back on.`,
    );
    expect(systemMessage(settings.stdout)).toBe(`${PAUSED} \`counterparts scope ~/project --resume\` turns it back on.`);
    expect(snapshot(base)).toEqual(before);
    expect(existsSync(join(base, "store", "sessions", "claims"))).toBe(false);
  }, 120_000);
});

// ── /counterparts:uninstall: the keep call drops the plan's --config ────────

describe("/counterparts:uninstall's two calls read one configuration", () => {
  /** A Bash call from the command: no CLAUDE_PLUGIN_ROOT of its own (the launcher sets it), run in `cwd`. */
  function cli(args: readonly string[], env: Record<string, string>, cwd: string): { code: number; stdout: string; stderr: string } {
    const e = { ...env };
    delete e["CLAUDE_PLUGIN_ROOT"];
    const r = spawnSync("/bin/sh", [LAUNCHER, "cli", ...args], { encoding: "utf8", env: e, cwd, timeout: 60_000 });
    return { code: r.status ?? -1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
  }

  function json(stdout: string): Record<string, unknown> {
    return JSON.parse(stdout.trim()) as Record<string, unknown>;
  }

  /** An install at `choice`, made the way the plugin's first run makes one. */
  function installAt(choice: ConfigChoice): void {
    expect(ensureFirstRun({ choice, env: firstRunEnv(), home, lockPath: firstRunLockPath(choice.path, tmp), noticePath: firstRunNoticePath(choice.path, tmp) }).state).toBe("created");
  }

  /** The plan, then the keep call EXACTLY as granted, from a different cwd (Claude Code's Bash keeps a `cd`). */
  function planThenKeep(env: Record<string, string>): { plan: Record<string, unknown>; keep: Record<string, unknown> } {
    const p = cli(["uninstall", "--json"], env, project);
    expect(p.code).toBe(0);
    const plan = json(p.stdout);
    const k = cli(["uninstall", "--keep-memories", "--json"], env, work);
    const keep = json(k.stdout);
    // What the grant drops from the plan's keepArgs is a --config naming the very file both read.
    expect(plan["keepArgs"]).toEqual(["uninstall", "--keep-memories", "--json", "--config", plan["configPath"]]);
    expect(keep["mode"]).toBe("keep");
    expect(keep["configPath"]).toBe(plan["configPath"]);
    return { plan, keep };
  }

  beforeEach(() => {
    // Decoys a search from the working directory would find first: there is no such search.
    for (const dir of [project, work]) {
      mkdirSync(join(dir, ".counterparts"), { recursive: true });
      writeFileSync(join(dir, ".counterparts", "claude-code.json"), JSON.stringify({ dataDir: join(dir, "decoy-store") }));
      writeFileSync(join(dir, "claude-code.json"), JSON.stringify({ dataDir: join(dir, "decoy-store") }));
    }
  });

  test("the default: with or without CLAUDE_PLUGIN_DATA, whatever the cwd, both read ~/.counterparts/claude-code.json", () => {
    installAt(defaultChoice());
    for (const env of [pluginEnv(), (({ CLAUDE_PLUGIN_DATA: _, ...rest }) => rest)(pluginEnv())]) {
      const { plan } = planThenKeep(env);
      expect(plan["configPath"]).toBe(defaultChoice().path);
    }
  }, 120_000);

  test("COUNTERPARTS_CONFIG reaches both calls alike, so the dropped --config names the same file", () => {
    installAt(defaultChoice());
    // A second install, named only by the variable (the first run makes only the default).
    const other = join(work, "elsewhere", "claude-code.json");
    mkdirSync(join(work, "elsewhere", "store"), { recursive: true });
    writeFileSync(other, JSON.stringify({ dataDir: join(work, "elsewhere", "store") }));
    const { plan } = planThenKeep(pluginEnv({ COUNTERPARTS_CONFIG: other }));
    expect(plan["configPath"]).toBe(other);
  }, 120_000);

  test("after a delete at the terminal, an ENABLED plugin's next session start installs a fresh base again", () => {
    // Why the command has the person disable the plugin before the terminal delete.
    installAt(defaultChoice());
    const base = dirname(defaultChoice().path);
    rmSync(base, { recursive: true, force: true });
    launch("hook", payload("SessionStart"), pluginEnv());
    expect(existsSync(defaultChoice().path)).toBe(true);
  }, 120_000);

  test("COUNTERPARTS_REQUIRE_EXPLICIT_DIR=1 refuses both calls alike, before either reads or changes anything", () => {
    installAt(defaultChoice());
    const env = pluginEnv({ COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1" });
    for (const args of [["uninstall", "--json"], ["uninstall", "--keep-memories", "--json"]]) {
      const r = cli(args, env, project);
      expect(r.code).toBe(2);
      expect(r.stdout).toBe("");
      expect(r.stderr).toContain("COUNTERPARTS_REQUIRE_EXPLICIT_DIR=1 and no configuration was named");
    }
    expect(existsSync(defaultChoice().path)).toBe(true);
  }, 120_000);
});

// ── the plugin directory's build never reads ~/.claude.json (2026-10-14) ────
//
// The owner's decision for Anthropic's directory: that build (the transpiled
// tree, `runtime.ts#readsHostUserConfig`) never opens Claude Code's user
// configuration. Every reader of it takes the flag, so each is held here from
// source; `plugin-bundle.test.ts` runs the written tree against a file no read
// could get past.
describe("the directory build never reads ~/.claude.json", () => {
  function wireBoth(): void {
    const hooks: Record<string, string[]> = {};
    for (const e of HOST_EVENTS) hooks[e] = [liveHookCommand()];
    writeSettings(hooks);
    writeFileSync(
      join(home, ".claude.json"),
      JSON.stringify({ mcpServers: { counterparts: { type: "stdio", command: process.execPath, args: ["run", MCP_SCRIPT], env: {} } } }),
    );
  }

  test("the helper: the sources read it, the transpiled tree does not", () => {
    expect(readsHostUserConfig()).toBe(true);
    expect(readsHostUserConfig(false)).toBe(true);
    expect(readsHostUserConfig(true)).toBe(false);
  });

  test("no stand-down detection: npmWiring finds nothing, so neither gate stands down and doctor runs its own", () => {
    wireBoth();
    const full = npmWiring({ home, env: {}, cwd: project });
    expect(hookGate(full, home).standDown).toBe(true);
    expect(mcpGate(full, home).standDown).toBe(true);
    const w = npmWiring({ home, env: {}, cwd: project, readsUserConfig: false });
    expect(w).toEqual({ hooks: [], mcp: [] });
    expect(hookGate(w, home)).toEqual({ standDown: false, line: null });
    expect(mcpGate(w, home)).toEqual({ standDown: false, instructions: null });
    expect(pluginDoctorLine(w, home)).toBeNull();
  });

  test("doctor's Desktop reading names no Code-tab clash it could only learn from ~/.claude.json", () => {
    wireBoth();
    const desktop = join(home, "Library", "Application Support", "Claude");
    mkdirSync(desktop, { recursive: true });
    writeFileSync(
      join(desktop, "claude_desktop_config.json"),
      JSON.stringify({ mcpServers: { counterparts: { command: process.execPath, args: ["run", MCP_SCRIPT], env: {} } } }),
    );
    expect(readDesktop(home, {}).codeTab).toBe(true);
    const read = readDesktop(home, {}, false);
    expect(read.state).toBe("entry");
    expect(read.codeTab).toBe(false);
    expect(read.codeDataDir).toBeNull();
  });

  test("uninstall's MCP reading is \"not looked\", never \"not registered\"", () => {
    wireBoth();
    expect(readMcp(home, {}, "", undefined, process.execPath).present).toBe(true);
    const r = readMcp(home, {}, "", undefined, process.execPath, MCP_SCRIPT, false);
    expect(r).toEqual({ file: join(home, ".claude.json"), present: false, matches: false, unreadable: false, notRead: true });
  });
});
