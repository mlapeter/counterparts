#!/usr/bin/env node
/**
 * THE PLUGIN'S HOOK COMMAND, on whatever machine runs it (2026-12-22): the
 * exact string `hooks/hooks.json` ships, from a plugin folder with a space in
 * its path, in every shell Claude Code may hand it to. Plain Node, no
 * dependencies, no bun.
 *
 *   1. by hand: SessionStart's string through Git Bash and PowerShell (5.1
 *      and 7) on Windows, `sh -c` elsewhere, and a wake must come back. In
 *      PowerShell the placeholder is written `${env:CLAUDE_PLUGIN_ROOT}`, as
 *      Claude Code writes it there (code.claude.com/docs/en/hooks,
 *      "Reference scripts by path in PowerShell hooks");
 *   2. for real: Claude Code (from npm, `claude` on PATH) starts with the
 *      folder as its plugin and must log the wake. On a Windows runner, also
 *      with only Git's `cmd` folder on PATH, as Git's installer leaves it, and,
 *      with `--without-git` (CI only: it moves Git's folder aside), with no
 *      Git Bash, once with another `sh` on PATH and once with none. The last
 *      has nothing to run a shell script with, so there it must only fail
 *      without blocking anything. Each case also NOTES what the other
 *      documented form (`command` and `args`) does, which nothing here ships.
 *
 * Usage: node tools/door/plugin-hook.mjs [workdir] [--without-git]
 * Every run has a HOME of its own in the workdir, which must be outside the
 * real home.
 */
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const WIN = process.platform === "win32";
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const flags = new Set(process.argv.slice(2).filter((a) => a.startsWith("--")));
const positional = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const work = resolve(positional[0] ?? join(process.env.RUNNER_TEMP ?? tmpdir(), `plugin-hook-${process.pid}`));
const inside = (child, parent) => (WIN ? child.toLowerCase() : child).concat(sep).startsWith((WIN ? parent.toLowerCase() : parent).concat(sep));
const refuse = (why) => {
  console.error(`REFUSED: ${why}`);
  process.exit(1);
};
if (inside(work, homedir())) refuse(`the workdir (${work}) is inside the real home.`);
if ((process.env.COUNTERPARTS_DATA_DIR ?? "") !== "" || (process.env.COUNTERPARTS_CONFIG ?? "") !== "") refuse("COUNTERPARTS_DATA_DIR or COUNTERPARTS_CONFIG is inherited.");
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });
const WORK = realpathSync(work);
if (inside(WORK, homedir())) refuse(`the workdir resolves inside the real home (${WORK}).`);

let failed = 0;
const ok = (what) => console.log(`PASS  ${what}`);
const no = (what, detail = "") => {
  failed += 1;
  console.log(`FAIL  ${what}`);
  for (const line of String(detail).split(/\r?\n/).slice(0, 30)) console.log(`      ${line}`);
};
const note = (what) => console.log(`NOTE  ${what}`);

// ── the plugin folders ───────────────────────────────────────────────────────
// A copy, with a space in the path. Shell scripts are read with LF line ends: a
// Windows checkout may have given them CRLF, which is the checkout's business.
function pluginFolder(name) {
  const root = join(WORK, name);
  for (const part of ["src", "hooks/hooks.json", ".claude-plugin", "package.json"]) {
    mkdirSync(dirname(join(root, part)), { recursive: true });
    cpSync(join(REPO, part), join(root, part), { recursive: true });
  }
  const launcher = join(root, "src", "adapters", "plugin-run.sh");
  const text = readFileSync(launcher, "utf8");
  if (text.includes("\r")) note("this checkout gave plugin-run.sh CRLF line ends; the copy has LF");
  writeFileSync(launcher, text.replace(/\r\n/g, "\n"));
  // The hooks alone: no sidebar module, no memory server to start.
  const file = JSON.parse(readFileSync(join(root, "hooks", "hooks.json"), "utf8"));
  delete file.modules;
  const manifest = JSON.parse(readFileSync(join(root, ".claude-plugin", "plugin.json"), "utf8"));
  delete manifest.mcpServers;
  delete manifest.types;
  writeFileSync(join(root, ".claude-plugin", "plugin.json"), JSON.stringify(manifest));
  return { root, file, write: (f) => writeFileSync(join(root, "hooks", "hooks.json"), JSON.stringify(f)) };
}
const shipped = pluginFolder("plug in");
shipped.write(shipped.file);
const COMMAND = shipped.file.hooks.SessionStart[0].hooks[0].command;
console.log(`command   ${COMMAND}`);
console.log(`folder    ${shipped.root}`);
console.log(`node      ${process.version} (${process.platform} ${process.arch})`);
const split = pluginFolder("plug in, args");
for (const groups of Object.values(split.file.hooks)) {
  for (const g of groups) {
    g.hooks = g.hooks.map(({ command, ...rest }) => {
      const m = /^sh "([^"]+)" (\w+)$/.exec(command);
      if (m === null) refuse(`hooks.json's command is not sh "<script>" <mode>: ${command}`);
      return { ...rest, command: "sh", args: [m[1], m[2]] };
    });
  }
}
split.write(split.file);

const pathKey = Object.keys(process.env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
const FULL_PATH = process.env[pathKey] ?? "";
let homes = 0;
function fresh(root, path) {
  const home = join(WORK, `home-${++homes}`);
  const project = join(home, "project");
  const temp = join(home, "tmp");
  mkdirSync(project, { recursive: true });
  mkdirSync(temp);
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(COUNTERPARTS_|npm_|CLAUDE)/i.test(k)) delete env[k];
  env[pathKey] = path;
  Object.assign(env, { HOME: home, USERPROFILE: home, TMPDIR: temp, TEMP: temp, TMP: temp, COUNTERPARTS_UPDATE_CHECK: "off", DISABLE_AUTOUPDATER: "1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" });
  return { home, project, env, hookEnv: { ...env, CLAUDE_PLUGIN_ROOT: root, CLAUDE_PLUGIN_DATA: join(home, "data"), CLAUDE_PROJECT_DIR: project } };
}
const WAKE = /Now: /;

// ── 1. by hand ───────────────────────────────────────────────────────────────
const GIT_BASH = WIN ? ["C:\\Program Files\\Git\\bin\\bash.exe", "C:\\Program Files (x86)\\Git\\bin\\bash.exe"].find((p) => existsSync(p)) : undefined;
const inPowerShell = COMMAND.replaceAll("${CLAUDE_PLUGIN_ROOT}", "${env:CLAUDE_PLUGIN_ROOT}");
const ps = ["-NoProfile", "-NonInteractive", "-Command", inPowerShell];
const shells = WIN
  ? [["Git Bash", GIT_BASH ?? "bash", ["-c", COMMAND]], ["Windows PowerShell 5.1", "powershell.exe", ps], ["PowerShell 7", "pwsh.exe", ps]]
  : [["sh", "sh", ["-c", COMMAND]]];
for (const [name, exe, args] of shells) {
  const f = fresh(shipped.root, FULL_PATH);
  const input = JSON.stringify({ hook_event_name: "SessionStart", source: "startup", session_id: `by-hand-${homes}`, cwd: f.project, transcript_path: join(f.project, "t.jsonl") });
  const r = spawnSync(exe, args, { cwd: f.project, env: f.hookEnv, input, encoding: "utf8", timeout: 120_000, windowsHide: true });
  if (r.status === 0 && WAKE.test(r.stdout ?? "")) ok(`by hand, ${name}: SessionStart woke (${r.stdout.length} bytes)`);
  else no(`by hand, ${name}: no wake (exit ${r.status})`, `${r.error ?? ""}\n${r.stdout}\n${r.stderr}`);
}

// ── 2. Claude Code itself ────────────────────────────────────────────────────
function claude(root, path) {
  const f = fresh(root, path);
  const log = join(f.home, "debug.log");
  const args = ["--setting-sources", "project,local", "--strict-mcp-config", "--plugin-dir", root, "--debug-file", log, "--init-only"];
  // npm's `claude.cmd` needs a shell of its own; each argument quoted for it.
  const r = WIN
    ? spawnSync(process.env.ComSpec ?? "cmd.exe", ["/d", "/s", "/c", `"claude ${args.map((a) => `"${a}"`).join(" ")}"`], { cwd: f.project, env: f.env, input: "", encoding: "utf8", timeout: 180_000, windowsHide: true, windowsVerbatimArguments: true })
    : spawnSync("claude", args, { cwd: f.project, env: f.env, input: "", encoding: "utf8", timeout: 180_000 });
  const text = existsSync(log) ? readFileSync(log, "utf8") : "";
  const lines = text.split(/\r?\n/).filter((l) => /SessionStart|hook command|Git Bash|PowerShell/i.test(l)).map((l) => l.slice(0, 420));
  return { woke: text.split(/\r?\n/).some((l) => /SessionStart/.test(l) && WAKE.test(l)), said: [`claude exit ${r.status} ${r.error ?? ""}`, r.stdout, r.stderr, ...lines.slice(-12)].join("\n") };
}
function both(where, path, must = true) {
  const one = claude(shipped.root, path);
  if (must) {
    if (one.woke) ok(`Claude Code, ${where}: the wake is in its log`);
    else no(`Claude Code, ${where}: no wake`, one.said);
  } else {
    note(`Claude Code, ${where}: ${one.woke ? "woke" : `no wake\n${one.said.replace(/^/gm, "      ")}`}`);
    if (/blocked|exit code 2|status 2\b/i.test(one.said)) no(`Claude Code, ${where}: the failure blocks`, one.said);
    else ok(`Claude Code, ${where}: blocks nothing`);
  }
  const other = claude(split.root, path);
  note(`the same with command and args, ${where}: ${other.woke ? "woke" : `no wake\n${other.said.replace(/^/gm, "      ")}`}`);
}
both("this PATH", FULL_PATH);
if (WIN) {
  const dirs = FULL_PATH.split(delimiter);
  const has = (d, exe) => existsSync(join(d, exe));
  const noSh = dirs.filter((d) => d !== "" && !has(d, "sh.exe") && !has(d, "bash.exe"));
  both("Git Bash found, no sh on PATH (as Git's installer leaves it)", [...noSh, "C:\\Program Files\\Git\\cmd"].join(delimiter));
  if (flags.has("--without-git") && process.env.CI === "true") {
    const git = "C:\\Program Files\\Git";
    const aside = "C:\\Program Files\\Git-aside";
    renameSync(git, aside);
    try {
      const plain = noSh.filter((d) => !/\\Git\\/i.test(`${d}\\`) && !has(d, "git.exe"));
      const msys = "C:\\msys64\\usr\\bin";
      if (has(msys, "sh.exe")) both("no Git Bash (PowerShell), another sh on PATH", [...plain, msys].join(delimiter));
      else note("no other sh on this machine; skipped that case");
      both("no Git Bash (PowerShell) and no sh", plain.join(delimiter), false);
    } finally {
      renameSync(aside, git);
    }
  }
}
console.log(failed === 0 ? "\nall passed" : `\n${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
