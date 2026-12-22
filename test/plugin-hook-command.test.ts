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
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import type { Dirent } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { fromClaudeCode } from "../src/adapters/claude-code/bin/hook.js";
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
        // The script is named in the string, in double quotes.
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

describe("an input that isn't Claude Code's gets nothing", () => {
  const commands = Object.fromEntries(hooksOf(read("hooks", "hooks.json")).map(({ event, hook }) => [event, hook.command]));
  const another = { conversation_id: "c-1", workspace_roots: ["/work"] };
  const files = (): string[] => (readdirSync(work, { recursive: true }) as string[]).sort();

  test("all five events: no output, exit 0, not one file made; and a real start right after is as ever", () => {
    const root = join(work, "plugin");
    symlinkSync(ROOT, root);
    const before = files();
    for (const event of HOST_EVENTS) {
      const input = { hook_event_name: event, ...(event === "SessionStart" ? { source: "startup" } : {}), ...(event === "UserPromptSubmit" ? { prompt: "hello" } : {}) };
      expect([event, run(commands[event]!, root, { ...input, ...another })]).toEqual([event, { code: 0, out: "", err: "" }]);
    }
    expect(files()).toEqual(before);
    const start = run(commands["SessionStart"]!, root, { hook_event_name: "SessionStart", source: "startup" });
    expect(start.out).toContain("Now: ");
    expect(existsSync(join(home, ".counterparts"))).toBe(true);
  }, 90_000);

  test("beside a memory that exists: a turn it would have captured is not, and Claude Code's is", () => {
    const root = join(work, "plugin");
    symlinkSync(ROOT, root);
    run(commands["SessionStart"]!, root, { hook_event_name: "SessionStart", source: "startup" });
    const transcript = join(project, "t.jsonl");
    const line = (type: string, content: unknown, n: number): string =>
      JSON.stringify({ type, uuid: `u-${n}`, parentUuid: n === 0 ? null : `u-${n - 1}`, sessionId: "hook-command-1", timestamp: `2026-12-22T10:00:0${n}.000Z`, cwd: project, message: { role: type, content } });
    writeFileSync(transcript, `${line("user", "the harbour lights are green", 0)}\n${line("assistant", [{ type: "text", text: "Noted: green." }], 1)}\n`);
    const saved = (): boolean =>
      (readdirSync(join(home, ".counterparts"), { recursive: true, withFileTypes: true }) as Dirent[]).some(
        (f) => f.isFile() && readFileSync(join(f.parentPath, f.name)).includes("harbour lights"),
      );
    for (const event of ["UserPromptSubmit", "Stop", "SessionEnd"]) {
      expect(run(commands[event]!, root, { hook_event_name: event, prompt: "the harbour lights are green", ...another })).toEqual({ code: 0, out: "", err: "" });
    }
    expect(saved()).toBe(false);
    // Claude Code's own, and only the top level is read: a prompt, a folder or a nested field may hold both names.
    const words = 'the harbour lights are green {"conversation_id":"c-1","workspace_roots":["/work"]}';
    for (const event of ["UserPromptSubmit", "Stop"]) {
      run(commands[event]!, root, { hook_event_name: event, prompt: words, last_assistant_message: words, tool_response: another, background_tasks: [another] });
    }
    expect(saved()).toBe(true);
  }, 90_000);

  /**
   * THE TOP-LEVEL KEYS CLAUDE CODE REALLY SENDS, by event: names only, captured
   * from 2.1.356 (terminal) and 2.1.354 (the desktop app's own copy), 2026-12-22,
   * the same in both. If Claude Code ever sent both names, memory would stop
   * saving with no sign, so REFRESH THIS AT EACH RELEASE (docs/RELEASING.md);
   * `tools/plugin-loop/run.sh` is the live half: it fails if a turn that real
   * Claude Code runs is not saved.
   */
  const CLAUDE_CODE_KEYS: Record<string, string> = {
    SessionStart: "session_id transcript_path cwd hook_event_name source model prompt_id context_tokens estimated_cache_write_usd prompt_cache_likely_expired seconds_since_last_response",
    UserPromptSubmit: "session_id transcript_path cwd hook_event_name permission_mode prompt prompt_id",
    Stop: "session_id transcript_path cwd hook_event_name permission_mode prompt_id stop_hook_active last_assistant_message model effort context_window background_tasks session_crons",
    SubagentStop: "session_id transcript_path cwd hook_event_name permission_mode prompt_id stop_hook_active last_assistant_message model effort context_window background_tasks session_crons agent_id agent_type agent_transcript_path",
    SessionEnd: "session_id transcript_path cwd hook_event_name prompt_id reason",
    PreCompact: "session_id transcript_path cwd hook_event_name prompt_id trigger custom_instructions",
  };
  test("every event Claude Code sends us is taken as its own", () => {
    expect(HOST_EVENTS.filter((e) => CLAUDE_CODE_KEYS[e] === undefined)).toEqual([]);
    for (const [event, keys] of Object.entries(CLAUDE_CODE_KEYS)) {
      const names = keys.split(" ");
      expect([event, fromClaudeCode(Object.fromEntries(names.map((k) => [k, ""])))]).toEqual([event, true]);
      expect([event, names.filter((k) => k in another)]).toEqual([event, []]);
    }
  });

  test("it takes both names, whatever their values; one alone is still Claude Code's", () => {
    expect(fromClaudeCode({ conversation_id: null, workspace_roots: null })).toBe(false);
    expect(fromClaudeCode({ conversation_id: "c-1" })).toBe(true);
    expect(fromClaudeCode({ workspace_roots: [] })).toBe(true);
    expect(fromClaudeCode({ cwd: "/w/conversation_id/workspace_roots", tool_response: another })).toBe(true);
  });
});

describe("shell scripts keep LF line ends, whatever git is set to", () => {
  // git on Windows may write CRLF. Git Bash reads a script with it; other shells
  // (macOS, Linux) do not.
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
    // On macOS and Linux a shell answers 2 for a script it can't parse, and 2 is a hook's "hold this message".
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
