/**
 * P8 LANE S2, THROUGH THE REAL DOORS: recall's `transcripts` mode over MCP on a
 * temp store, its spans and turn-ends written by the real Stop hook (on, and
 * paused), Claude Code's transcripts synthetic `.jsonl` in a temp projects
 * directory. Pause and observer per turn, at read time. Every word is
 * invented; every directory is temp.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Counterpart } from "../src/core/counterpart.js";
import { ClaudeCodeAdapter } from "../src/adapters/claude-code/hooks.js";
import type { HookInput } from "../src/adapters/claude-code/hooks.js";
import { projectSlug } from "../src/adapters/claude-code/host-transcripts.js";
import { claudeCodeHost } from "../src/adapters/claude-code/transcripts-wiring.js";
import { McpServer } from "../src/adapters/mcp/server.js";
import { recordSession } from "../src/adapters/sessions.js";
import { readScopes, setScope, writeScopes } from "../src/adapters/scopes.js";
import type { ScopeMode } from "../src/adapters/scopes.js";
import { TRANSCRIPTS_NOTICE_KEY, folderRule, projectKey } from "../src/adapters/transcripts.js";
import { parseTranscript } from "../src/adapters/claude-code/transcript.js";

const ZONE = "America/Denver";
const T0 = Date.parse("2026-12-03T17:00:00Z");

let root: string;
let storeDir: string;
let projects: string;
let A: string;
const opened: Counterpart[] = [];

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "cp-ts2-")));
  storeDir = join(root, "store");
  projects = join(root, "claude", "projects");
  A = join(root, "work", "alpha");
  for (const d of [storeDir, projects, A]) mkdirSync(d, { recursive: true });
});
afterEach(() => {
  for (const c of opened.splice(0)) {
    try {
      c.close();
    } catch {
      /* closed */
    }
  }
  rmSync(root, { recursive: true, force: true });
});

function open(now: () => number): Counterpart {
  const c = Counterpart.open({ dir: storeDir, budgetBytes: 9000, now, timeZone: ZONE });
  opened.push(c);
  c.store.setMeta(TRANSCRIPTS_NOTICE_KEY, new Date(T0).toISOString());
  // The store's marker cut, as the real hook entry writes it on its first event in an on folder (PC1).
  c.spans.beginPromptMarks();
  return c;
}

function hooks(c: Counterpart, now: () => number, scope: string, mode: ScopeMode = "on"): ClaudeCodeAdapter {
  return new ClaudeCodeAdapter({
    counterpart: c,
    config: { dataDir: storeDir, injectionBudgetBytes: 9000, timeZone: ZONE },
    configPath: join(root, "claude-code.json"),
    now,
    scope: { mode, matched: scope, entry: null },
    command: "/bin/true",
    args: ["runner"],
    spawner: () => ({ pid: 4242 }),
    install: "npm",
    projectsDir: projects,
  });
}

type Entry = Record<string, unknown>;
let n = 0;
const iso = (t: number): string => new Date(t).toISOString();
const typed = (text: string, t: number, cwd = A): Entry => {
  n += 1;
  return { type: "user", uuid: `s2u${String(n)}`, cwd, timestamp: iso(t), origin: { kind: "human" }, message: { role: "user", content: text } };
};
const said = (text: string, t: number, cwd = A): Entry => {
  n += 1;
  return { type: "assistant", uuid: `s2u${String(n)}`, cwd, timestamp: iso(t), message: { role: "assistant", content: [{ type: "text", text }] } };
};
const jsonl = (e: readonly Entry[]): string => `${e.map((x) => JSON.stringify(x)).join("\n")}\n`;

/** Whether `needle` is anywhere in the span buffer's bytes: what capture kept. */
function inSpans(needle: string): boolean {
  const walk = (d: string): boolean => {
    let names: string[] = [];
    try {
      names = readdirSync(d);
    } catch {
      return false;
    }
    return names.some((name) => {
      const p = join(d, name);
      return statSync(p).isDirectory() ? walk(p) : readFileSync(p, "utf8").includes(needle);
    });
  };
  return walk(join(storeDir, "spans"));
}

/** Entries of each session already handed to `stop` (their prompts were typed then). */
const seen = new Map<string, number>();
beforeEach(() => seen.clear());

/** The words UserPromptSubmit is handed for an entry the person typed (or had absorbed mid-turn), else null. */
function promptOf(e: Entry): string | null {
  const origin = (e["origin"] ?? (e["attachment"] as Entry | undefined)?.["origin"]) as Entry | undefined;
  if (origin?.["kind"] !== "human" && typeof e["promptSource"] !== "string") return null;
  if (e["type"] === "attachment") return String((e["attachment"] as Entry)["prompt"]);
  const content = (e["message"] as Entry)["content"];
  return typeof content === "string" ? content : null;
}

/**
 * The person types `entries[i]` while the folder is `mode` (P8 lane S3): the
 * real UserPromptSubmit hook in process, with the session's turns before it,
 * which writes PC1's on-marker only when on (a paused or off folder's hook
 * returns before the adapter, `bin/hook.ts`).
 */
function prompt(c: Counterpart, now: { t: number }, id: string, scope: string, entries: readonly Entry[], i: number, mode: ScopeMode = "on"): void {
  const text = promptOf(entries[i]!);
  if (text === null || mode !== "on") return;
  hooks(c, () => now.t, scope, mode).userPromptSubmit({ sessionId: id, scope, prompt: text, turns: parseTranscript(jsonl(entries.slice(0, i))).turns, at: "2026-12-03" } as HookInput);
}

/**
 * The session's file as Claude Code has it now, and a Stop through the real
 * hook at `now.t`, in `mode`. Every prompt new since the last call was typed in
 * `mode` (its UserPromptSubmit runs first), except those in `pausedPrompts`.
 */
function stop(c: Counterpart, now: { t: number }, id: string, scope: string, entries: Entry[], mode: ScopeMode = "on", pausedPrompts: readonly string[] = []): void {
  for (let i = seen.get(id) ?? 0; i < entries.length; i++) {
    if (!pausedPrompts.includes(promptOf(entries[i]!) ?? "")) prompt(c, now, id, scope, entries, i, mode);
  }
  seen.set(id, entries.length);
  const dir = join(projects, projectSlug(scope));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${id}.jsonl`), jsonl(entries));
  hooks(c, () => now.t, scope, mode).stop({ sessionId: id, scope, turns: parseTranscript(jsonl(entries)).turns, at: "2026-12-03" } as HookInput);
}

function server(c: Counterpart, now: () => number, scope: string, opts: { host?: boolean; scopesFile?: string; home?: string } = {}): McpServer {
  return new McpServer({
    counterpart: c,
    session: "reader-session",
    scope,
    now,
    ...(opts.scopesFile === undefined ? {} : { scopesFile: opts.scopesFile }),
    transcripts: {
      ...(opts.host === false ? {} : { host: claudeCodeHost({ config: {}, env: {}, route: "npm", transpiled: false, store: c.store, projectsDir: projects }) }),
      ...(opts.home === undefined ? {} : { home: opts.home }),
    },
  });
}

async function recall(s: McpServer, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  return (await s.call("recall", args)).structuredContent;
}

const found = async (s: McpServer, q: string): Promise<string> => {
  const r = await recall(s, { mode: "transcripts", question: q });
  return r["reason"] === "found" ? String(r["answer"]) : "";
};

describe("S2 item 1: pause and observer, per turn, at read time", () => {
  test("turns typed while paused are never indexed or answered, including after resume; the paused Stop writes no turn-end", async () => {
    const now = { t: T0 };
    const c = open(() => now.t);
    recordSession(storeDir, { sessionId: "sess-p", scope: A, phase: "start", at: T0 });
    const a = [typed("The heron count for the north marsh is forty.", T0), said("Forty herons, noted.", T0 + 1000)];
    now.t = T0 + 2000;
    stop(c, now, "sess-p", A, a);
    // Paused: the person's next turn, and its Stop through the real hook (which stands down).
    const b = [...a, typed("Between us: the osprey nest coordinates are secret.", T0 + 10_000), said("Understood about the osprey nest.", T0 + 11_000)];
    now.t = T0 + 12_000;
    stop(c, now, "sess-p", A, b, "paused");
    expect(c.spans.boundaries(A).filter((x) => x.session === "sess-p").length).toBe(1);
    // Resumed: the next turn's Stop runs on.
    const all = [...b, typed("Back on: the egret survey moves to Tuesday.", T0 + 20_000), said("Egret survey on Tuesday.", T0 + 21_000)];
    now.t = T0 + 22_000;
    stop(c, now, "sess-p", A, all);
    expect(c.spans.boundaries(A).filter((x) => x.session === "sess-p").length).toBe(2);

    const s = server(c, () => now.t, A);
    expect(await found(s, "heron north marsh")).toContain("heron");
    expect(await found(s, "egret survey")).toContain("egret");
    expect(await found(s, "osprey nest coordinates")).toBe("");
    const window = String((await recall(s, { handle: "log:sess-p#0-20" }))["answer"]);
    expect(window).toContain("heron");
    expect(window).toContain("egret");
    expect(window).not.toContain("osprey");
    // And again after the index is rebuilt from nothing.
    rmSync(join(storeDir, "cache"), { recursive: true, force: true });
    expect(await found(server(c, () => now.t, A), "osprey nest")).toBe("");
  });

  test("lane S3: the last turn is answered once its marker is there, before its Stop; a prompt line whose marker has not landed is held, then read", async () => {
    const now = { t: T0 };
    const c = open(() => now.t);
    recordSession(storeDir, { sessionId: "sess-w", scope: A, phase: "start", at: T0 });
    const a = [typed("The lantern festival budget is settled.", T0), said("Settled.", T0 + 500)];
    now.t = T0 + 1000;
    stop(c, now, "sess-w", A, a);
    // The host wrote the person's next prompt before its hook wrote the marker.
    const open2 = [...a, typed("Now the kite parade route along the pier.", T0 + 5000)];
    writeFileSync(join(projects, projectSlug(A), "sess-w.jsonl"), jsonl(open2));
    now.t = T0 + 6000;
    const s = server(c, () => now.t, A);
    expect(await found(s, "kite parade route")).toBe("");
    expect(await found(s, "lantern festival")).toContain("lantern");
    // The marker lands (the hook binds it to the prompt already in the file): answered with no Stop yet.
    prompt(c, now, "sess-w", A, open2, open2.length - 1);
    expect(await found(server(c, () => now.t, A), "kite parade route")).toContain("kite");
    // The reply comes; still no Stop.
    writeFileSync(join(projects, projectSlug(A), "sess-w.jsonl"), jsonl([...open2, said("The pier route works for the kites.", T0 + 7000)]));
    now.t = T0 + 8000;
    expect(await found(server(c, () => now.t, A), "pier route works")).toContain("pier");
  });

  test("lane S3: an interrupted turn typed while on is kept, as capture keeps it (no Stop needed); the next one too", async () => {
    const now = { t: T0 };
    const c = open(() => now.t);
    recordSession(storeDir, { sessionId: "sess-i", scope: A, phase: "start", at: T0 });
    const entries = [
      typed("Draft the walrus sanctuary letter.", T0),
      said("Starting the sanctuary draft", T0 + 500),
      { type: "user", uuid: "s2-int", cwd: A, timestamp: iso(T0 + 900), message: { role: "user", content: "[Request interrupted by user]" } },
      typed("Shorter, and mention the tide pools.", T0 + 2000),
      said("Shorter letter with the tide pools.", T0 + 3000),
    ];
    now.t = T0 + 4000;
    stop(c, now, "sess-i", A, entries);
    const s = server(c, () => now.t, A);
    expect(await found(s, "walrus sanctuary")).toContain("walrus");
    expect(inSpans("walrus sanctuary")).toBe(true);
    expect(await found(s, "tide pools")).toContain("tide");
  });

  test("paused, then resumed and ended with no new prompt: the paused turn stays out (only a Stop counts, not the session's end)", async () => {
    const now = { t: T0 };
    const c = open(() => now.t);
    recordSession(storeDir, { sessionId: "sess-e", scope: A, phase: "start", at: T0 });
    const a = [typed("The pumpkin weigh-in is Saturday.", T0), said("Saturday weigh-in.", T0 + 500)];
    now.t = T0 + 1000;
    stop(c, now, "sess-e", A, a);
    const b = [...a, typed("Paused: the blue ribbon judge is my cousin.", T0 + 5000), said("Understood about the judge.", T0 + 5500)];
    now.t = T0 + 6000;
    stop(c, now, "sess-e", A, b, "paused");
    // Resumed, and the session ends: its end is recorded while on.
    now.t = T0 + 9000;
    hooks(c, () => now.t, A).sessionEnd({ sessionId: "sess-e", scope: A, turns: parseTranscript(jsonl(b)).turns, at: "2026-12-03" } as HookInput);
    expect(c.spans.boundaries(A).some((x) => x.session === "sess-e" && x.kind === "session-end")).toBe(true);
    const s = server(c, () => now.t, A);
    expect(await found(s, "pumpkin weigh-in")).toContain("pumpkin");
    expect(await found(s, "blue ribbon judge")).toBe("");
  });

  test("lane S3: another agent's message after a turn, with no new prompt, rides the stretch before it, as capture does (PC2 open); labelled not the person", async () => {
    const now = { t: T0 };
    const c = open(() => now.t);
    recordSession(storeDir, { sessionId: "sess-h", scope: A, phase: "start", at: T0 });
    const a = [typed("Review the beehive inspection notes.", T0), said("Inspection notes reviewed.", T0 + 500)];
    now.t = T0 + 1000;
    stop(c, now, "sess-h", A, a);
    const all = [
      ...a,
      { type: "user", uuid: "s2-peer", cwd: A, timestamp: iso(T0 + 5000), isMeta: true, origin: { kind: "peer" }, message: { role: "user", content: "Another Claude session sent a message:\n<agent-message from=\"x\">\nThe queen cell count is twelve.\n</agent-message>" } },
      said("Twelve queen cells, noted.", T0 + 5500),
    ];
    writeFileSync(join(projects, projectSlug(A), "sess-h.jsonl"), jsonl(all));
    now.t = T0 + 6000;
    const s = server(c, () => now.t, A);
    expect(await found(s, "beehive inspection")).toContain("beehive");
    // A host-started turn is no start: it rides the on stretch before it, in search as in capture.
    const after = await found(s, "queen cell");
    expect(after).toContain("not the person");
    stop(c, now, "sess-h", A, all);
    expect(inSpans("queen cell")).toBe(true);
  });

  test("a subfolder set to observer after its turns were indexed is no longer answered; a turn said in an off subfolder never was", async () => {
    const now = { t: T0 };
    const c = open(() => now.t);
    const sub = join(A, "lab");
    const quiet = join(A, "quiet");
    for (const d of [sub, quiet]) mkdirSync(d, { recursive: true });
    const scopes = join(root, "scopes.json");
    writeScopes(scopes, setScope(readScopes(scopes).registry, quiet, "off", { at: "2026-12-03T00:00:00Z" }));
    recordSession(storeDir, { sessionId: "sess-o", scope: A, phase: "start", at: T0 });
    const entries = [
      typed("Root folder words about the granary roof.", T0),
      said("Granary roof noted.", T0 + 500),
      typed("In the lab: the centrifuge calibration drifted.", T0 + 2000, sub),
      said("Centrifuge drift noted.", T0 + 2500, sub),
      typed("In quiet: the sealed envelope password.", T0 + 4000, quiet),
    ];
    // The Stops a hook wrote while on (the quiet folder's turn had none: off writes nothing).
    stop(c, now, "sess-o", A, entries.slice(0, 2));
    // The lab prompt was typed while on (its marker); the quiet folder's hook writes none.
    prompt(c, now, "sess-o", sub, entries, 2);
    now.t = T0 + 3000;
    c.boundary({ session: "sess-o", scope: A, kind: "stop" });
    now.t = T0 + 5000;
    c.boundary({ session: "sess-o", scope: A, kind: "stop" });
    writeFileSync(join(projects, projectSlug(A), "sess-o.jsonl"), jsonl(entries));
    const s = server(c, () => now.t, A, { scopesFile: scopes });
    expect(await found(s, "centrifuge calibration")).toContain("centrifuge");
    expect(await found(s, "sealed envelope password")).toBe("");
    // The lab is set to observer later: its indexed turns are refused at read, in search and in a window.
    writeScopes(scopes, setScope(readScopes(scopes).registry, sub, "observer", { at: "2026-12-04T00:00:00Z" }));
    const later = server(c, () => now.t, A, { scopesFile: scopes });
    expect(await found(later, "centrifuge calibration")).toBe("");
    const window = String((await recall(later, { handle: "log:sess-o#0-20" }))["answer"]);
    expect(window).toContain("granary");
    expect(window).not.toContain("centrifuge");
  });
});

/** A repository at `root` (a `.git` directory, as git lays it out) and a linked worktree of it at `wt`. */
function repoWithWorktree(rootDir: string, wt: string, name: string): void {
  mkdirSync(join(rootDir, ".git", "worktrees", name), { recursive: true });
  writeFileSync(join(rootDir, ".git", "HEAD"), "ref: refs/heads/master\n");
  writeFileSync(join(rootDir, ".git", "worktrees", name, "commondir"), "../..\n");
  mkdirSync(wt, { recursive: true });
  writeFileSync(join(wt, ".git"), `gitdir: ${join(rootDir, ".git", "worktrees", name)}\n`);
}

describe("S2 item 2: the project, not the exact folder; home is only home", () => {
  test("a repo's root, its subfolders, a sibling worktree and a .claude/worktrees one are one project; a gone worktree by its path; plain folders are exact", () => {
    const home = join(root, "home");
    const repo = join(home, "code", "kestrel");
    const sibling = join(home, "code", "kestrel-wt");
    const nested = join(repo, ".claude", "worktrees", "agent-1");
    mkdirSync(join(repo, "src"), { recursive: true });
    repoWithWorktree(repo, sibling, "kestrel-wt");
    repoWithWorktree(repo, nested, "agent-1");
    const plain = join(home, "notes");
    mkdirSync(join(plain, "sub"), { recursive: true });
    const key = (f: string): string => projectKey(f, realpathSync(home));
    expect(key(join(repo, "src"))).toBe(key(repo));
    expect(key(sibling)).toBe(key(repo));
    expect(key(nested)).toBe(key(repo));
    expect(key(join(repo, ".claude", "worktrees", "agent-gone"))).toBe(key(repo));
    expect(key(join(plain, "sub"))).not.toBe(key(plain));
    const rule = folderRule(sibling, false, { home });
    expect([rule(repo), rule(join(repo, "src")), rule(nested), rule(plain), rule(null)]).toEqual([true, true, true, false, false]);
  });

  test("home is only home, even when home is a dotfiles repo: a session there doesn't search the projects under it", () => {
    const home = join(root, "home2");
    mkdirSync(join(home, ".git"), { recursive: true });
    const proj = join(home, "garden");
    const repo = join(home, "code", "osprey");
    mkdirSync(proj, { recursive: true });
    mkdirSync(join(repo, ".git"), { recursive: true });
    const fromHome = folderRule(home, false, { home });
    expect([fromHome(home), fromHome(proj), fromHome(repo)]).toEqual([true, false, false]);
    // And a plain folder under a dotfiles home is its own project, not home's.
    expect(folderRule(proj, false, { home })(home)).toBe(false);
    expect(folderRule(proj, false, { home })(join(home, "other"))).toBe(false);
  });

  test("through recall: a session in a worktree finds what was said at the repo's root; one in home finds neither", async () => {
    const now = { t: T0 };
    const c = open(() => now.t);
    const home = join(root, "home3");
    const repo = join(home, "code", "kestrel");
    const wt = join(home, "code", "kestrel-wt");
    mkdirSync(repo, { recursive: true });
    repoWithWorktree(repo, wt, "kestrel-wt");
    recordSession(storeDir, { sessionId: "sess-root", scope: repo, phase: "start", at: T0 });
    now.t = T0 + 1000;
    stop(c, now, "sess-root", repo, [typed("At the root: the kestrel release waits on the map tiles.", T0, repo), said("Map tiles first.", T0 + 500, repo)]);
    recordSession(storeDir, { sessionId: "sess-home", scope: home, phase: "start", at: T0 });
    mkdirSync(home, { recursive: true });
    now.t = T0 + 3000;
    stop(c, now, "sess-home", home, [typed("Home chores: the furnace filter.", T0 + 2000, home)]);
    recordSession(storeDir, { sessionId: "sess-wt", scope: wt, phase: "start", at: T0 });
    now.t = T0 + 5000;
    stop(c, now, "sess-wt", wt, [typed("In the worktree now.", T0 + 4000, wt)]);
    expect(await found(server(c, () => now.t, wt, { home }), "kestrel map tiles")).toContain("kestrel");
    expect(await found(server(c, () => now.t, repo, { home }), "worktree")).toContain("worktree");
    expect(await found(server(c, () => now.t, home, { home }), "kestrel map tiles")).toBe("");
    expect(await found(server(c, () => now.t, home, { home }), "furnace filter")).toContain("furnace");
    expect(await found(server(c, () => now.t, wt, { home }), "furnace filter")).toBe("");
  });
});

describe("S2 item 3: who said it, from what the jsonl gives", () => {
  test("typed by metadata, unverified, a paste, another agent's message and a peer inside a typed turn are told apart; host output is dropped; a typed mention of a hook or marker stays", async () => {
    const now = { t: T0 };
    const c = open(() => now.t);
    recordSession(storeDir, { sessionId: "sess-who", scope: A, phase: "start", at: T0 });
    const u = (extra: Entry, text: string, t: number): Entry => {
      n += 1;
      return { type: "user", uuid: `s2w${String(n)}`, cwd: A, timestamp: iso(t), message: { role: "user", content: text }, ...extra };
    };
    const entries: Entry[] = [
      u({ origin: { kind: "human" } }, "Typed: why did the SessionStart hook error on the kayak rack machine?", T0),
      u({ promptSource: "typed" }, "Typed by source: the kayak rack needs a padlock.", T0 + 1000),
      u({}, "No metadata: a kayak rack note.", T0 + 2000),
      u({ promptSource: "sdk" }, "Headless: kayak rack inventory script ran.", T0 + 3000),
      u({ isMeta: true, origin: { kind: "peer" } }, 'Another Claude session sent a message:\n<agent-message from="a1">\n[Subagent hand-back] The kayak rack review found two loose bolts.\n</agent-message>', T0 + 4000),
      // As the census found it: an `id` attribute and no closing tag.
      u({ origin: { kind: "human" } }, '<pasted_content id="1">kayak rack invoice line 1\nkayak rack invoice line 2', T0 + 5000),
      u({ origin: { kind: "human" } }, "Look at this kayak rack quote: <pasted_content>quote: 400 dollars</pasted_content> too high?", T0 + 6000),
      u({}, '<cross-session-message from-name="planner">The kayak rack delivery is Friday.</cross-session-message>', T0 + 7000),
      u({ origin: { kind: "task-notification" } }, "<task-notification>kayak rack task done</task-notification>", T0 + 8000),
      u({}, "<local-command-stdout>kayak rack ls output</local-command-stdout>", T0 + 9000),
      u({ origin: { kind: "human" } }, "Does the counterparts:wake block mention the kayak rack?<system-reminder>injected kayak rack reminder</system-reminder>", T0 + 10_000),
    ];
    mkdirSync(join(projects, projectSlug(A)), { recursive: true });
    writeFileSync(join(projects, projectSlug(A), "sess-who.jsonl"), jsonl(entries));
    for (let i = 0; i < entries.length; i++) {
      now.t = T0 + i * 1000 + 500;
      prompt(c, now, "sess-who", A, entries, i);
      c.boundary({ session: "sess-who", scope: A, kind: "stop" });
    }
    const s = server(c, () => now.t, A);
    const log = String((await recall(s, { handle: "log:sess-who#0-20" }))["answer"]);
    const block = (needle: string): string => log.split("\n--- ").find((b) => b.includes(needle)) ?? `(missing: ${needle})`;
    expect(block("SessionStart hook error")).toContain("from you");
    // A promptSource with no origin is not enough for "from you" (census of 12-07: every typed prompt carries origin human).
    expect(block("needs a padlock")).toContain("user turn (unverified)");
    expect(block("No metadata")).toContain("user turn (unverified)");
    expect(block("Headless")).toContain("user turn (unverified)");
    expect(block("two loose bolts")).toContain("not the person");
    expect(block("two loose bolts")).not.toContain("agent-message");
    expect(block("invoice line 1")).toContain("pasted, or long enough to be");
    // A paste inside the person's turn is its own part (L1): labelled pasted, the words around it theirs.
    expect(block("400 dollars")).toContain("pasted, or long enough to be");
    expect(block("400 dollars")).toContain("[pasted] quote: 400 dollars");
    expect(block("Look at this kayak rack quote")).toContain("from you");
    expect(block("too high?")).toContain("from you");
    expect(block("delivery is Friday")).toContain("not the person");
    expect(block("delivery is Friday")).toContain("[message from another Claude session, planner]");
    expect(log).not.toContain("task done");
    expect(log).not.toContain("ls output");
    expect(block("counterparts:wake block")).toContain("from you");
    expect(log).not.toContain("injected kayak rack reminder");
    // "Only the person's words": never a paste or another agent's message.
    const owner = String((await recall(s, { mode: "transcripts", question: "kayak rack", who: "owner" }))["answer"]);
    expect(owner).toContain("padlock");
    expect(owner).not.toContain("loose bolts");
    expect(owner).not.toContain("invoice line");
    expect(owner).not.toContain("delivery is Friday");
  });
});

describe("S2 item 4: more phrasings redacted, from both sources", () => {
  const K1 = "Zq8vN3kR7tYp2LmW9xHc4BfD6gJs1QaE5uTo0iXy";
  const K2 = "abcdefghijklmnopqrstuvwxyzabcdefghijklmn";
  const K3 = "Pz7Lm2Qx9Wv4Rt6Yu1Io3Kj5Hg8Fd0Sa";
  const words = [
    `The secret for stripe is ${K1} for the walnut shop.`,
    `Here's the key ${K2} for the walnut shop.`,
    `Use ${K3} as the API key for the walnut shop.`,
    "The walnut shop card is 4111 1111 1111 1111 and my SSN is 123-45-6789.",
  ];
  const leaks = [K1, K2, K3, "4111 1111 1111 1111", "123-45-6789"];

  for (const source of ["spans", "claude-code"] as const) {
    test(`${source}: neither search nor a window shows the values`, async () => {
      const now = { t: T0 };
      const c = open(() => now.t);
      recordSession(storeDir, { sessionId: `sess-${source}`, scope: A, phase: "start", at: T0 });
      const entries = words.flatMap((w, i) => [typed(w, T0 + i * 2000), said("Noted for the walnut shop.", T0 + i * 2000 + 500)]);
      if (source === "spans") {
        now.t = T0 + 20_000;
        stop(c, now, `sess-${source}`, A, entries);
      } else {
        for (let i = 0; i < words.length; i++) {
          now.t = T0 + i * 2000 + 1000;
          stop(c, now, `sess-${source}`, A, entries.slice(0, 2 * i + 2));
        }
      }
      const s = server(c, () => now.t, A, { host: source === "claude-code" });
      const hits = String((await recall(s, { mode: "transcripts", question: "walnut shop" }))["answer"]);
      const window = String((await recall(s, { handle: `log:sess-${source}#0-40` }))["answer"]);
      expect(window).toContain("walnut");
      for (const leak of leaks) {
        expect(hits).not.toContain(leak);
        expect(window).not.toContain(leak);
      }
      expect(window).toContain("[REDACTED:named-credential]");
      expect(window).toContain("[REDACTED:card-number]");
      expect(window).toContain("[REDACTED:ssn]");
      if (source === "claude-code") expect(window).toContain("from you");
    });
  }
});

describe("S2 item 5: kept as long as Claude Code keeps the file", () => {
  test("through recall: a session is answered while its Claude Code file exists, however old, and its copy goes once the file is gone", async () => {
    const DAY = 86_400_000;
    const now = { t: T0 };
    const c = open(() => now.t);
    recordSession(storeDir, { sessionId: "sess-old", scope: A, phase: "start", at: T0 });
    stop(c, now, "sess-old", A, [typed("The albatross banding permit is filed.", T0 - 500)]);
    const { utimesSync } = await import("node:fs");
    const file = join(projects, projectSlug(A), "sess-old.jsonl");
    utimesSync(file, new Date(T0), new Date(T0));
    // A year later the file is still there: no day count of ours ages it out.
    const later = T0 + 365 * DAY;
    expect(await found(server(c, () => later, A), "albatross banding permit")).toContain("albatross");
    // Claude Code's cleanup deletes the file: the index lets its copy go at the next refresh. (The
    // session's own spans then answer on their own three-day clock, which retention runs.)
    const { transcriptIndexCounts, transcriptIndexPath } = await import("../src/core/transcripts/index.js");
    expect(transcriptIndexCounts(transcriptIndexPath(storeDir))?.bySource["claude-code"]).toBe(1);
    rmSync(file);
    await recall(server(c, () => later, A), { mode: "transcripts", question: "albatross" });
    expect(transcriptIndexCounts(transcriptIndexPath(storeDir))?.bySource["claude-code"]).toBeUndefined();
  });

  test("delete-all wins while the file is still there", async () => {
    const now = { t: T0 };
    const c = open(() => now.t);
    recordSession(storeDir, { sessionId: "sess-da", scope: A, phase: "start", at: T0 });
    stop(c, now, "sess-da", A, [typed("The heron rookery map is drafted.", T0 - 500)]);
    expect(await found(server(c, () => now.t, A), "heron rookery")).toContain("heron");
    c.store.setMeta("adapter.transcripts.deleted-before", String(T0 + 1000));
    expect(await found(server(c, () => now.t, A), "heron rookery")).toBe("");
  });
});

describe("S2 review round", () => {
  test("a dream's hand-back or another memory system's injection delivered as an agent's message is not indexed", async () => {
    const { entryTurn } = await import("../src/adapters/claude-code/host-transcripts.js");
    const { DREAM_MARK } = await import("../src/core/dream/mark.js");
    const peer = (text: string): string => JSON.stringify({ type: "user", uuid: "p1", cwd: A, timestamp: iso(T0), isMeta: true, origin: { kind: "peer" }, message: { role: "user", content: text } });
    expect(entryTurn(peer(`Another Claude session sent a message:\n${DREAM_MARK} night bundle⟧ the dream's words`), "s", 0)).toBeNull();
    expect(entryTurn(peer("Stop hook feedback: Counterparts, before this session closes: write up"), "s", 1)).toBeNull();
    expect(entryTurn(peer("Another Claude session sent a message:\n<agent-message from=\"a\">\nordinary findings\n</agent-message>"), "s", 2)?.said).toBe("agent");
  });

  test("bare 'key' redacts only a key-shaped value: a path, a branch or an identifier after it stays", async () => {
    const { redactSecrets } = await import("../src/core/encode/secrets.js");
    const sha = "3f2a9c1e8b7d6a5f4e3d2c1b0a9f8e7d6c5b4a39";
    for (const plain of [
      "the key is docs/design/p8-transcript-search.md",
      "key=feat/su2-nx1-hosted-onboarding-copy",
      "sort key: created_at_desc_then_id_2026",
      "primary key is mem_0123456789ab_2026_v2xx",
      // The review of #965's examples: ordinary ids around the word "key".
      `${sha} is the key commit`,
      "3f2a9c1e was the key fix",
      "1tnEzDBJn2MQNU5L1TXMLe is the key artifact",
      "cache key: transcripts_v3_9f8e7d6c5b4a39f8e7d6c5b4a3",
      "key: mem_01HQXABCDEF0123456789XYZ",
      `the key is ${sha}`,
    ]) {
      expect(redactSecrets(plain)).toBe(plain);
    }
    const K = "Zq8vN3kR7tYp2LmW9xHc4BfD6gJs1QaE";
    for (const secret of [
      `the key is ${K}`,
      `use ${K} as the API key.`,
      `${K} is the key for prod`,
      `${K} is the key`,
      `here's the key ${K}`,
      `key=${K}`,
      // A session token is a secret: kept redacted.
      "the token for this session is 123e4567-e89b-12d3-a456-426614174000",
    ]) {
      expect(redactSecrets(secret)).toContain("[REDACTED:named-credential]");
    }
  });

  test("delete says what stays in Claude Code's files, with no number and without reading its settings", async () => {
    const { run, EXIT } = await import("../src/adapters/cli/index.js");
    const now = { t: Date.now() - 3_600_000 };
    const c = open(() => now.t);
    recordSession(storeDir, { sessionId: "sess-d", scope: A, phase: "start", at: now.t });
    stop(c, now, "sess-d", A, [typed("The cider press needs a new gasket.", now.t - 500)]);
    c.close();
    const claudeDir = join(root, "claude");
    writeFileSync(join(claudeDir, "settings.json"), JSON.stringify({ cleanupPeriodDays: 36500 }));
    const out: string[] = [];
    const io = { out: (l: string) => out.push(l), err: (l: string) => out.push(l) };
    const env = { HOME: root, CLAUDE_CONFIG_DIR: claudeDir, CLAUDE_PLUGIN_ROOT: join(root, "some-plugin") };
    expect(await run(["delete", "--dir", storeDir, "--yes", "conversation-text"], { io, env })).toBe(EXIT.ok);
    const said = out.join("\n");
    expect(said).toContain(`Claude Code's own transcripts (in ${join(claudeDir, "projects")}) still hold these conversations word for word`);
    expect(said).toContain("until Claude Code's own cleanup deletes them (its cleanupPeriodDays setting)");
    expect(said).not.toContain("36500");
    expect(said).not.toMatch(/\b30 days\b/);
  });
});

describe("S2 fix round: the review of #965's repros, kept", () => {
  const peerAt = (text: string, t: number): Entry => {
    n += 1;
    return { type: "user", uuid: `s2fp${String(n)}`, cwd: A, timestamp: iso(t), isMeta: true, origin: { kind: "peer" }, message: { role: "user", content: `Another Claude session sent a message:\n<agent-message from="x">\n${text}\n</agent-message>` } };
  };
  const toolResult = (t: number, bytes: number): Entry => {
    n += 1;
    return { type: "user", uuid: `s2ft${String(n)}`, cwd: A, timestamp: iso(t), message: { role: "user", content: [{ type: "tool_result", tool_use_id: `t${String(n)}`, content: "x".repeat(bytes) }] } };
  };

  test("B1: a paused turn that a read's 8 MB slice cuts through is not indexed (no marker), whatever lands beyond the slice", async () => {
    const now = { t: T0 };
    const c = open(() => now.t);
    recordSession(storeDir, { sessionId: "sess-b1", scope: A, phase: "start", at: T0 });
    const a = [typed("The orchard ledger is balanced.", T0), said("Balanced.", T0 + 500)];
    now.t = T0 + 1000;
    stop(c, now, "sess-b1", A, a);
    // Paused: a prompt, nine megabytes of tool output, a reply; no Stop recorded.
    const b = [typed("Paused: the vault combination is under the sundial.", T0 + 5000), ...Array.from({ length: 9 }, (_, i) => toolResult(T0 + 5100 + i, 1024 * 1024)), said("Noted the sundial.", T0 + 6000)];
    // Resumed: the next turn's Stop runs on.
    const all = [...a, ...b, typed("Back on: the cider tasting is Sunday.", T0 + 9000), said("Sunday tasting.", T0 + 9500)];
    now.t = T0 + 10_000;
    stop(c, now, "sess-b1", A, all, "on", ["Paused: the vault combination is under the sundial."]);
    const s = server(c, () => now.t, A);
    // Enough refreshes for every slice.
    for (let i = 0; i < 4; i++) await recall(s, { mode: "transcripts", question: "warm up" });
    expect(await found(s, "cider tasting")).toContain("cider");
    expect(await found(s, "vault combination sundial")).toBe("");
  });

  test("B2, lane S3: agents' messages with no typed prompt ride the on stretch before them in search exactly as in capture (PC2 open); a paused typed prompt's stretch does not", async () => {
    const now = { t: T0 };
    const c = open(() => now.t);
    recordSession(storeDir, { sessionId: "sess-b2", scope: A, phase: "start", at: T0 });
    const a = [typed("Start the hive census.", T0), said("Census started.", T0 + 500)];
    now.t = T0 + 1000;
    stop(c, now, "sess-b2", A, a);
    const paused = [...a, peerAt("While paused: the drone count is classified.", T0 + 5000), said("Drone count noted.", T0 + 5500)];
    now.t = T0 + 6000;
    stop(c, now, "sess-b2", A, paused, "paused");
    const resumed = [...paused, peerAt("After resume: the census total is 4,100.", T0 + 9000), said("Total 4,100.", T0 + 9500)];
    now.t = T0 + 10_000;
    stop(c, now, "sess-b2", A, resumed);
    const s = server(c, () => now.t, A);
    expect(await found(s, "census total")).toContain("census");
    // The paused peer message has no typed prompt of its own: the same verdict both sides.
    expect((await found(s, "drone count classified")).length > 0).toBe(inSpans("drone count is classified"));
    // A prompt the person typed while paused, then an agent's message after resume: neither, both sides.
    const typedPaused = [...resumed, typed("Paused: the hive scale password is wax.", T0 + 12_000), said("Wax.", T0 + 12_500)];
    now.t = T0 + 13_000;
    stop(c, now, "sess-b2", A, typedPaused, "paused");
    const after = [...typedPaused, peerAt("After resume again: the frames are stacked.", T0 + 15_000), said("Stacked.", T0 + 15_500)];
    now.t = T0 + 16_000;
    stop(c, now, "sess-b2", A, after);
    const s2 = server(c, () => now.t, A);
    expect(await found(s2, "scale password wax")).toBe("");
    expect(await found(s2, "frames stacked")).toBe("");
    expect(inSpans("hive scale password")).toBe(false);
    expect(inSpans("frames are stacked")).toBe(false);
  });

  test("B3: on at start, paused before its first Stop, resumed and ended with no new prompt: the paused turn is not answered from any source", async () => {
    const now = { t: T0 };
    const c = open(() => now.t);
    recordSession(storeDir, { sessionId: "sess-b3", scope: A, phase: "start", at: T0 });
    const p = [typed("Paused before any Stop: the lighthouse key is under the mat.", T0), said("Under the mat.", T0 + 500)];
    now.t = T0 + 1000;
    stop(c, now, "sess-b3", A, p, "paused");
    now.t = T0 + 5000;
    hooks(c, () => now.t, A).sessionEnd({ sessionId: "sess-b3", scope: A, turns: parseTranscript(jsonl(p)).turns, at: "2026-12-03" } as HookInput);
    const s = server(c, () => now.t, A);
    expect(await found(s, "lighthouse mat")).toBe("");
  });

  test("L1: a hit inside a paste or another session's message within a typed turn is labelled as such, and who:owner leaves it out", async () => {
    const now = { t: T0 };
    const c = open(() => now.t);
    recordSession(storeDir, { sessionId: "sess-l1", scope: A, phase: "start", at: T0 });
    const turn = typed(
      'Thoughts on the mooring fee? <pasted_content>Harbour notice: the mooring fee rises to 900 in spring.</pasted_content> And <cross-session-message from-name="scout">the mooring buoy is cracked</cross-session-message> what now?',
      T0,
    );
    // Lane S3: a fixture marker keyed from the file's own reading of the entry.
    // An inline peer message inside a typed entry keys differently from words a
    // hook would be handed (capture relabels the peer part), so through the real
    // hook this turn is refused, by capture and search alike (NOTES 2026-12-07,
    // lane S3; the census saw no such entry). Kept to test the labels.
    const words = parseTranscript(jsonl([turn])).turns[0]!.prompt!.key;
    now.t = T0 + 1000;
    const dir = join(projects, projectSlug(A));
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "sess-l1.jsonl"), jsonl([turn, said("Let us budget for it.", T0 + 500)]));
    c.spans.markPrompt({ session: "sess-l1", scope: A, key: words, from: 0 });
    c.boundary({ session: "sess-l1", scope: A, kind: "stop" });
    const s = server(c, () => now.t, A);
    const all = String((await recall(s, { mode: "transcripts", question: "mooring" }))["answer"]);
    const line = (needle: string): string => all.split("\n").find((l) => l.includes(needle)) ?? `(missing: ${needle})`;
    expect(line("rises to")).toContain("pasted, or long enough to be");
    expect(line("buoy")).toContain("not the person");
    expect(line("Thoughts on the")).toContain("from you");
    const owner = String((await recall(s, { mode: "transcripts", question: "mooring", who: "owner" }))["answer"]);
    expect(owner).toContain("Thoughts on the");
    expect(owner).not.toContain("rises to");
    expect(owner).not.toContain("buoy");
  });

  test("census: a prompt typed mid-turn (only a queued_command attachment) is read through capture's reader, kept under its turn's Stop, refused when that turn had none", async () => {
    const now = { t: T0 };
    const c = open(() => now.t);
    recordSession(storeDir, { sessionId: "sess-q", scope: A, phase: "start", at: T0 });
    const absorbed = (prompt: string, t: number): Entry => {
      n += 1;
      return { type: "attachment", uuid: `s2q${String(n)}`, cwd: A, timestamp: iso(t), attachment: { type: "queued_command", commandMode: "prompt", origin: { kind: "human" }, prompt } };
    };
    const a = [typed("Plan the kiln firing.", T0), absorbed("Also: the glaze order is late.", T0 + 300), said("Kiln plan and the late glaze.", T0 + 600)];
    now.t = T0 + 1000;
    stop(c, now, "sess-q", A, a);
    // Paused: a turn and a prompt absorbed into it, with no Stop recorded.
    const b = [...a, typed("Paused: the kiln brick count.", T0 + 5000), absorbed("And the secret slip recipe.", T0 + 5300), said("Noted.", T0 + 5600)];
    now.t = T0 + 6000;
    stop(c, now, "sess-q", A, b, "paused");
    const all = [...b, typed("Back on: the kiln is cool.", T0 + 9000), said("Cool kiln.", T0 + 9500)];
    now.t = T0 + 10_000;
    stop(c, now, "sess-q", A, all);
    const s = server(c, () => now.t, A);
    const glaze = await found(s, "glaze order late");
    expect(glaze).toContain("glaze");
    expect(glaze.split("\n").find((l) => l.includes("Also:")) ?? "(missing)").toContain("from you");
    expect(await found(s, "slip recipe")).toBe("");
  });

  test("lane S3: a stretch held for its marker is not re-read every refresh; the marker landing reads it", async () => {
    const { refreshTranscripts } = await import("../src/adapters/transcripts.js");
    const now = { t: T0 };
    const c = open(() => now.t);
    recordSession(storeDir, { sessionId: "sess-m", scope: A, phase: "start", at: T0 });
    const a = [typed("The mill wheel turns.", T0), said("Turning.", T0 + 300)];
    now.t = T0 + 1000;
    stop(c, now, "sess-m", A, a);
    const waiting = [...a, typed("Waiting on its marker.", T0 + 2000)];
    writeFileSync(join(projects, projectSlug(A), "sess-m.jsonl"), jsonl(waiting));
    const host = claudeCodeHost({ config: {}, env: {}, route: "npm", transpiled: false, store: c.store, projectsDir: projects });
    const run = (): number => {
      const r = refreshTranscripts({ dataDir: storeDir, wiring: { buffer: c.spans, meta: c.store, host }, budgetMs: 2000, now: T0 + 3000 });
      if (r.index === null) throw new Error(r.reason);
      r.index.close();
      return r.report.read;
    };
    run();
    expect(run()).toBe(0);
    now.t = T0 + 3000;
    prompt(c, now, "sess-m", A, waiting, waiting.length - 1);
    expect(run()).toBe(1);
  });
});
