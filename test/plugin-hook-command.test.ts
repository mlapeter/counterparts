/**
 * HOOK COMMANDS ARE WRITTEN AS ONE STRING (2026-12-22): every hooks file we
 * ship says each command whole, `sh "<script>" <mode>`, the shell form of
 * Claude Code's hooks (code.claude.com/docs/en/hooks, "Exec form and shell
 * form"). The host passes the string to a shell, which expands
 * `${CLAUDE_PLUGIN_ROOT}` inside the double quotes, so the path may hold a
 * space or a `$`. On Windows the same string runs in Git Bash and in
 * PowerShell: `tools/door/plugin-hook.mjs` (windows.yml).
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { HOST_EVENTS } from "../src/adapters/cli/install.js";
import { ATTRIBUTES, LAUNCHER, attributesFor, bundlePaths, coreRoots, directoryRoots, planBundle, shebangCommand, writeBundle } from "../tools/plugin-bundle/build.js";

const ROOT = resolve(import.meta.dir, "..");
const CLOUD = join(ROOT, "hosted", "plugin", "counterparts-cloud");

interface Hook {
  readonly type: string;
  readonly command: string;
  readonly timeout?: number;
}

/** Every hook a hooks file names, with its event. */
function hooksOf(text: string): { event: string; hook: Hook }[] {
  const file = JSON.parse(text) as { hooks?: Record<string, { hooks: Hook[] }[]> };
  return Object.entries(file.hooks ?? {}).flatMap(([event, groups]) => groups.flatMap((g) => g.hooks.map((hook) => ({ event, hook }))));
}
const read = (...path: string[]): string => readFileSync(join(ROOT, ...path), "utf8");

let work: string;
let home: string;
let project: string;
beforeEach(() => {
  work = realpathSync(mkdtempSync(join(tmpdir(), "counterparts-hook-command-")));
  home = join(work, "home");
  project = join(home, "project");
  mkdirSync(project, { recursive: true });
  mkdirSync(join(work, "tmp"));
});
afterEach(() => {
  rmSync(work, { recursive: true, force: true });
});

/** A hook's command as Claude Code runs it on macOS and Linux: `sh -c`, its JSON on stdin, the root in the environment. */
function run(command: string, root: string, input: Record<string, unknown>, extra: Record<string, string> = {}): { code: number | null; out: string; err: string } {
  const r = spawnSync("/bin/sh", ["-c", command], {
    cwd: project,
    encoding: "utf8",
    timeout: 60_000,
    input: JSON.stringify({ session_id: "hook-command-1", cwd: project, transcript_path: join(project, "t.jsonl"), ...input }),
    env: {
      PATH: "/usr/bin:/bin",
      HOME: home,
      USERPROFILE: home,
      TMPDIR: join(work, "tmp"),
      BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0",
      COUNTERPARTS_RUNTIME: process.execPath,
      COUNTERPARTS_UPDATE_CHECK: "off",
      CLAUDE_PLUGIN_ROOT: root,
      CLAUDE_PLUGIN_DATA: join(work, "data"),
      CLAUDE_PROJECT_DIR: project,
      ...extra,
    },
  });
  return { code: r.status, out: r.stdout ?? "", err: r.stderr ?? "" };
}

describe("every shipped hook is one command string", () => {
  const files: [string, string, number][] = [
    ["hooks/hooks.json", read("hooks", "hooks.json"), 5],
    ["the core bundle's", coreRoots(ROOT).hooks, 5],
    ["the directory bundle's", directoryRoots(ROOT).hooks, 5],
    ["the cloud plugin's", readFileSync(join(CLOUD, "hooks", "hooks.json"), "utf8"), 2],
    ["the sidebar plugin's (a module, no commands)", read("hooks", "sidebar", "hooks", "hooks.json"), 0],
  ];
  for (const [name, text, count] of files) {
    test(name, () => {
      const hooks = hooksOf(text);
      expect(hooks).toHaveLength(count);
      for (const { hook } of hooks) {
        expect(hook.type).toBe("command");
        expect(Object.keys(hook)).not.toContain("args");
        // The script is named in the string, in double quotes; never a program's name alone.
        expect(hook.command).toMatch(/^(sh )?"\$\{CLAUDE_PLUGIN_ROOT\}\/[A-Za-z0-9_./-]+"( (hook|prompt|stop))?$/);
        expect(hook.command.startsWith("sh ")).toBe(!name.includes("directory"));
      }
    });
  }
});

describe("the string starts the real hook, whatever the plugin's folder is called", () => {
  const commands = Object.fromEntries(hooksOf(read("hooks", "hooks.json")).map(({ event, hook }) => [event, hook.command]));

  for (const folder of ["plug in", "plug $HOME in", "plain"]) {
    test(`"${folder}": SessionStart wakes, and every other event runs clean`, () => {
      const root = join(work, folder);
      symlinkSync(ROOT, root);
      const start = run(commands["SessionStart"]!, root, { hook_event_name: "SessionStart", source: "startup" });
      expect(start.err).toBe("");
      expect(start.code).toBe(0);
      const said = JSON.parse(start.out) as { hookSpecificOutput?: { additionalContext?: string } };
      expect(said.hookSpecificOutput?.additionalContext).toContain("Now: ");
      for (const event of HOST_EVENTS.filter((e) => e !== "SessionStart")) {
        const r = run(commands[event]!, root, { hook_event_name: event, ...(event === "UserPromptSubmit" ? { prompt: "hello" } : {}) });
        expect([event, r.code, r.err]).toEqual([event, 0, ""]);
      }
    }, 90_000);
  }

  test("the cloud plugin's, from a folder with a space: the prompt hook answers, the stop hook is quiet", () => {
    const root = join(work, "cloud $HOME plug in");
    symlinkSync(CLOUD, root);
    const cloud = Object.fromEntries(hooksOf(readFileSync(join(CLOUD, "hooks", "hooks.json"), "utf8")).map(({ event, hook }) => [event, hook.command]));
    const on = { CLAUDE_CODE_REMOTE: "true" };
    // No key: the script says so itself and asks nothing of the network.
    const prompt = run(cloud["UserPromptSubmit"]!, root, { hook_event_name: "UserPromptSubmit", prompt: "What did we plan for the garden this week?" }, on);
    expect([prompt.code, prompt.err]).toEqual([0, ""]);
    expect((JSON.parse(prompt.out) as { hookSpecificOutput: { additionalContext: string } }).hookSpecificOutput.additionalContext).toContain("Counterparts");
    const stop = run(cloud["Stop"]!, root, { hook_event_name: "Stop" }, on);
    expect(stop).toEqual({ code: 0, out: "", err: "" });
  });
});

describe("shell scripts keep LF line ends, whatever git is set to", () => {
  // A CRLF launcher is a script no shell reads, and git on Windows may write one.
  test("the ones we ship have them", () => {
    for (const script of ["src/adapters/plugin-run.sh", "hosted/plugin/counterparts-cloud/scripts/wake.sh"]) expect(read(script)).not.toContain("\r");
  });

  for (const flavor of ["full", "core", "directory", "sidebar"] as const) {
    test(`the ${flavor} bundle: every shell script it holds is covered by its own .gitattributes`, () => {
      const plan = planBundle(ROOT, flavor);
      const files = bundlePaths(plan);
      const scripts = files.filter((f) => f.endsWith(".sh"));
      expect(scripts).toEqual(flavor === "full" || flavor === "core" ? ["src/adapters/plugin-run.sh"] : []);
      expect(files.includes(ATTRIBUTES)).toBe(scripts.length > 0);
      if (scripts.length === 0) return;
      // Asked of git itself, in a repository of the bundle, with core.autocrlf on.
      const out = join(work, "bundle");
      writeBundle(plan, out);
      const git = (...a: string[]): string => spawnSync("git", ["-c", "core.autocrlf=true", "-C", out, ...a], { encoding: "utf8", env: { PATH: process.env["PATH"] ?? "/usr/bin:/bin", HOME: home } }).stdout.trim();
      git("init", "-q");
      expect(git("check-attr", "eol", "--", ...scripts)).toBe(scripts.map((f) => `${f}: eol: lf`).join("\n"));
    }, 60_000);
  }

  test("a bundle with a script and no such line is refused", () => {
    const problems: string[] = [];
    expect(attributesFor(work, ["a.ts"], problems)).toEqual([]);
    expect(problems).toEqual([]);
    expect(attributesFor(work, ["a.ts", "b.sh"], problems)).toEqual([]);
    expect(problems).toEqual(['.gitattributes has no "*.sh text eol=lf" line, and the bundle holds b.sh']);
    writeFileSync(join(work, ".gitattributes"), "*.sh text eol=lf\n");
    expect(attributesFor(work, ["b.sh"], problems)).toEqual([".gitattributes"]);
  });

  test("a launcher that got CRLF anyway says so and exits 1, never 2", () => {
    // 2 is a hook's "hold this message", and it is what a shell answers for a script it can't parse.
    const root = join(work, "crlf");
    mkdirSync(join(root, "src", "adapters"), { recursive: true });
    writeFileSync(join(root, "src", "adapters", "plugin-run.sh"), read("src", "adapters", "plugin-run.sh").replace(/\n/g, "\r\n"));
    const command = hooksOf(read("hooks", "hooks.json"))[0]!.hook.command;
    for (const shell of ["/bin/sh", "/bin/bash", "/bin/dash", "/bin/zsh"].filter((p) => existsSync(p))) {
      const direct = spawnSync(shell, [join(root, "src", "adapters", "plugin-run.sh"), "hook"], { input: "{}", encoding: "utf8" });
      expect([shell, direct.status, direct.stdout]).toEqual([shell, 1, ""]);
      expect(direct.stderr).toContain("CRLF line ends");
    }
    expect(run(command, root, {}).code).toBe(1);
  });
});

describe("the bundler reads a launcher command in either shape", () => {
  test("one string comes out as one string; `sh` and `args` come out as a command and its args", () => {
    const problems: string[] = [];
    expect(shebangCommand({ type: "command", command: `sh "${LAUNCHER}" hook` }, problems, "a")).toEqual({
      type: "command",
      command: '"${CLAUDE_PLUGIN_ROOT}/src/adapters/claude-code/bin/hook.js"',
    });
    expect(shebangCommand({ command: "sh", args: [LAUNCHER, "hook"] }, problems, "b")).toEqual({
      command: "${CLAUDE_PLUGIN_ROOT}/src/adapters/claude-code/bin/hook.js",
      args: [],
    });
    const other = { command: "echo hello" };
    expect(shebangCommand(other, problems, "c")).toBe(other);
    expect(problems).toEqual([]);
    shebangCommand({ command: `sh "${LAUNCHER}" nope` }, problems, "d");
    expect(problems).toEqual(["d runs the launcher in a mode with no entry: nope"]);
  });
});
