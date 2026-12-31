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
 *   3. installed: `claude plugin install` from a git repository of the folder,
 *      with git told to write CRLF (`core.autocrlf`, Git for Windows' default).
 *      `.gitattributes` keeps the launcher's LF, and the installed copy wakes
 *      a session and lets a prompt through; the same after an update from a
 *      release without it, whose own copy must at least not hold a prompt.
 *
 * Usage: node tools/door/plugin-hook.mjs [workdir] [--without-git]
 * Every run has a HOME of its own in the workdir, which must be outside the
 * real home.
 */
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, dirname, join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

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
  for (const part of ["src", "hooks/hooks.json", ".claude-plugin", "package.json", ".gitattributes"]) {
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
function fresh(root, path) { // a HOME of its own, and the two environments: Claude Code's and a hook's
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
function run(f, args) {
  // npm's `claude.cmd` needs a shell of its own; each argument quoted for it.
  return WIN
    ? spawnSync(process.env.ComSpec ?? "cmd.exe", ["/d", "/s", "/c", `"claude ${args.map((a) => `"${a}"`).join(" ")}"`], { cwd: f.project, env: f.env, input: "", encoding: "utf8", timeout: 180_000, windowsHide: true, windowsVerbatimArguments: true })
    : spawnSync("claude", args, { cwd: f.project, env: f.env, input: "", encoding: "utf8", timeout: 180_000 });
}
/** One start with the folder as a plugin, or, with no folder, with what this HOME has installed. */
function claude(root, path, f = fresh(root, path)) {
  const log = join(f.home, "debug.log");
  // An installed plugin is recorded in the user settings: this HOME's own, which nothing else has written.
  const args = [...(root === null ? [] : ["--setting-sources", "project,local", "--plugin-dir", root]), "--strict-mcp-config", "--debug-file", log, "--init-only"];
  const r = run(f, args);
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

// ── 3. installed by Claude Code, through git ─────────────────────────────────
function repository(name, attributes) {
  const from = pluginFolder(name);
  from.write(from.file);
  if (!attributes) rmSync(join(from.root, ".gitattributes"));
  const f = fresh(from.root, FULL_PATH);
  writeFileSync(join(f.home, ".gitconfig"), "[core]\n\tautocrlf = true\n[user]\n\tname = door\n\temail = door@example.invalid\n");
  const git = (...a) => spawnSync("git", ["-C", from.root, ...a], { env: f.env, encoding: "utf8", windowsHide: true });
  const market = join(f.home, "market");
  mkdirSync(join(market, ".claude-plugin"), { recursive: true });
  const release = (version) => {
    const file = join(from.root, ".claude-plugin", "plugin.json");
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), version }));
    git("add", "-A");
    git("commit", "-qm", version);
    git("tag", `v${version}`);
    writeFileSync(join(market, ".claude-plugin", "marketplace.json"), JSON.stringify({ name: "door", owner: { name: "door" }, plugins: [{ name: "counterparts", source: { source: "url", url: pathToFileURL(from.root).href, ref: `v${version}` } }] }));
  };
  git("init", "-q", "-b", "main");
  return { from, f, market, release, said: "", cli(...args) {
    const r = run(f, ["plugin", ...args]);
    this.said += `claude plugin ${args.join(" ")}: ${r.status} ${r.stdout}${r.stderr}\n`;
  } };
}
/** The installed copy: its version, its launcher's line ends, whether a session wakes, and a prompt's exit code. */
function read(r) {
  let record;
  try {
    record = JSON.parse(readFileSync(join(r.f.home, ".claude", "plugins", "installed_plugins.json"), "utf8")).plugins["counterparts@door"][0];
  } catch {
    return { good: false, what: "not installed", said: r.said };
  }
  const crlf = readFileSync(join(record.installPath, "src", "adapters", "plugin-run.sh"), "utf8").includes("\r");
  const start = claude(null, FULL_PATH, r.f);
  // In the shell Claude Code would use. 2 would hold the person's message.
  const input = JSON.stringify({ hook_event_name: "UserPromptSubmit", prompt: "hello", session_id: "installed", cwd: r.f.project, transcript_path: join(r.f.project, "t.jsonl") });
  const prompt = spawnSync(WIN ? (GIT_BASH ?? "bash") : "sh", ["-c", COMMAND], { cwd: r.f.project, env: { ...r.f.hookEnv, CLAUDE_PLUGIN_ROOT: record.installPath }, input, encoding: "utf8", timeout: 120_000, windowsHide: true });
  return {
    version: record.version,
    prompt: prompt.status,
    good: !crlf && start.woke && prompt.status === 0,
    what: `${record.version}, line ends ${crlf ? "CRLF" : "LF"}, ${start.woke ? "woke" : "no wake"}, a prompt's exit ${prompt.status}`,
    said: `${r.said}\n${start.said}\n${prompt.stderr}`,
  };
}
{
  const r = repository("source", true);
  r.release("0.0.1");
  r.cli("marketplace", "add", r.market);
  r.cli("install", "counterparts@door");
  const got = read(r);
  if (got.good) ok(`installed by Claude Code: ${got.what}`);
  else no(`installed by Claude Code: ${got.what}`, got.said);
}
{
  // An older release with no .gitattributes, then the next one with it, the launcher unchanged between them.
  const r = repository("source, older", false);
  r.release("0.0.1");
  r.cli("marketplace", "add", r.market);
  r.cli("install", "counterparts@door");
  const before = read(r);
  note(`installed without .gitattributes: ${before.what}`);
  if (before.prompt === 2) no("without .gitattributes, a prompt's exit is 2");
  cpSync(join(REPO, ".gitattributes"), join(r.from.root, ".gitattributes"));
  r.release("0.0.2");
  r.cli("marketplace", "update", "door");
  r.cli("update", "counterparts@door");
  const after = read(r);
  if (after.good && after.version === "0.0.2") ok(`then updated by Claude Code: ${after.what}`);
  else no(`then updated by Claude Code: ${after.what}`, after.said);
}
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
