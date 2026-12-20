/**
 * THE FIRST MEETING (onboarding core, 2026-10-11). Hermetic: every test makes
 * its own temp directory (a store, a home, a scope registry) and removes it.
 *
 * What is held here: the state and its transitions; a fresh install against
 * an upgrade (the meeting, and dreaming on by default only for the first);
 * the style bundles, word for word, marked, never core; the folder question's
 * `/` entry; the no-double-offer rule; the second session's one memory; the
 * dashboard's `{ meet, where, style }`; doctor's dreaming line.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Counterpart } from "../src/core/counterpart.js";
import { AUTO_RESET_KEY, DREAMING_SETTING_KEY, dreamingSetting } from "../src/core/dream/index.js";
import {
  FIRST_LINE_OPEN,
  FROM_ONBOARDING,
  MEET_LINE_OPEN,
  ONBOARDING_ANSWERS_KEY,
  ONBOARDING_MEET_KEY,
  ANSWER_STEPS,
  MEET_NO_ANSWER,
  RETIRED_ANSWER_STEPS,
  ONBOARDING_AHA_KEY,
  ONBOARDING_DONE_KEY,
  ONBOARDING_OFFERED_KEY,
  ONBOARDING_STYLE_KEY,
  ONBOARDING_WHERE_KEY,
  ahaDue,
  PRONOUN_RULE,
  pushbackBaseline,
  RETENTION_LINE,
  beginNewInstall,
  meetState,
  meetingDay,
  meetingHold,
  MEET_HOLD_MS,
  noteOffered,
  offerDue,
  onboardingView,
  recordState,
  styleMemories,
  addressMemory,
} from "../src/core/onboarding.js";
import { Store } from "../src/core/store/index.js";
import { EXIT, run } from "../src/adapters/cli/index.js";
import type { Io } from "../src/adapters/cli/index.js";
import { ClaudeCodeAdapter, SCOPE_ASK_OPEN, openAdapter } from "../src/adapters/claude-code/index.js";
import { recordSession } from "../src/adapters/sessions.js";
import type { HookInput, SpawnPlan } from "../src/adapters/claude-code/index.js";
import { dreamingFindings } from "../src/adapters/claude-code/doctor.js";
import type { DoctorInput } from "../src/adapters/claude-code/doctor.js";
import { Dashboard } from "../src/adapters/dashboard/index.js";
import { router } from "../src/adapters/dashboard/web/server.js";
import { encodeMessage, openServer, serveStdio } from "../src/adapters/mcp/index.js";
import type { McpServer, Response } from "../src/adapters/mcp/index.js";
import { TOOLS, renderDescription } from "../src/adapters/mcp/tools.js";
import { lookupScope, readScopes, scopesPath, setScope, writeScopes } from "../src/adapters/scopes.js";
import { firstRunLine } from "../src/adapters/plugin.js";
import { storeId } from "../src/adapters/store-id.js";

let root: string;
let storeDir: string;
let proj: string;
let scopesFile: string;
const DAY1 = "2026-10-11";
const DAY2 = "2026-10-12";
/** The first offer's introduction, in the wake's line and in the script (ONB1: never in a repeat). */
const WAKE_INTRO = "introduce yourself in one warm line";
const SCRIPT_INTRO = "1. Introduce yourself in one warm line";
/** The repeat's short question (ONB1, 2026-12-03). */
const REPEAT_QUESTION = "Still up for getting to know each other?";
/** The `origin` question since Q1 (2026-11-03), for everyone. */
const INTO_LATELY = "What's something you've been into lately that has nothing to do with work — a show, a game, food, anything?";

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "counterparts-onboarding-")));
  storeDir = join(root, "cp", "store");
  proj = join(root, "proj");
  mkdirSync(proj, { recursive: true });
  scopesFile = scopesPath(join(root, "cp", "claude-code.json"));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/** A store as `install` leaves a new one. */
function newInstallStore(): void {
  const s = Store.open({ dir: storeDir });
  beginNewInstall(s);
  s.close();
}

function withStore<T>(fn: (s: Store) => T): T {
  const s = Store.open({ dir: storeDir });
  try {
    return fn(s);
  } finally {
    s.close();
  }
}

const open: McpServer[] = [];
afterEach(() => {
  for (const s of open.splice(0)) s.counterpart.close();
});

/** Noon on `day` in this process's zone, which is the zone a test store takes (CI runs Pacific/Kiritimati, +14, where noon UTC is already the next day). */
function localNoon(day: string): number {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, d, 12).getTime();
}

/** The server's clock, pinned to DAY1: its `meet` marks the offer with ITS day, and a test that compares that day with DAY2 must not depend on the day it runs. */
const SERVER_NOW = localNoon(DAY1);

function server(over: Parameters<typeof openServer>[0] = {}): McpServer {
  // HERMETIC: the meet's finish reads Claude Code's plugin record (whether a
  // sidebar is here), so every server here reads a configuration under the
  // temp root, never the real ~/.claude, and no plugin root it was not given.
  const base: Record<string, string | undefined> = over.env === undefined ? { ...process.env, CLAUDE_PLUGIN_ROOT: undefined, CLAUDE_CODE_PLUGIN_CACHE_DIR: undefined } : { ...over.env };
  const env: Record<string, string | undefined> = { ...base, CLAUDE_CONFIG_DIR: base["CLAUDE_CONFIG_DIR"] ?? join(root, "claude-config-none") };
  const cache = env["CLAUDE_CODE_PLUGIN_CACHE_DIR"];
  if (!String(env["CLAUDE_CONFIG_DIR"]).startsWith(root) || (cache !== undefined && !cache.startsWith(root))) {
    throw new Error(`a test server would read Claude Code's configuration outside the temp root: ${String(env["CLAUDE_CONFIG_DIR"])}`);
  }
  const s = openServer({ dir: storeDir, session: "sess-meet-1", scope: proj, scopesFile, now: () => SERVER_NOW, ...over, env });
  open.push(s);
  return s;
}

/**
 * A plugin's environment, hermetic: Claude Code's configuration under the
 * temp root (so the real `~/.claude` is never read), the `counterparts` plugin
 * recorded at a temp folder whose hooks.json names the sidebar's module only
 * with `modules` (the one plugin before the split), and a
 * `counterparts-sidebar` install recorded only with `sidebarRecorded`: its
 * copy depends on `counterparts >=0.3.32`, met by core at `coreVersion`
 * (default 0.3.32), and `sidebarDisabled` turns it off in the user settings.
 * `npm`: the npm server's environment (no CLAUDE_PLUGIN_ROOT).
 */
function pluginEnv(opts: { sidebarRecorded?: boolean; modules?: boolean; sidebarDisabled?: boolean; coreVersion?: string; npm?: boolean }): Record<string, string> {
  const configDir = join(root, "claude-config");
  const pluginRoot = join(root, "plugin-root");
  const sidebarRoot = join(root, "sb");
  rmSync(configDir, { recursive: true, force: true });
  mkdirSync(join(configDir, "plugins"), { recursive: true });
  mkdirSync(join(pluginRoot, "hooks"), { recursive: true });
  mkdirSync(join(sidebarRoot, ".claude-plugin"), { recursive: true });
  writeFileSync(join(sidebarRoot, ".claude-plugin", "plugin.json"), JSON.stringify({ name: "counterparts-sidebar", dependencies: [{ name: "counterparts", version: ">=0.3.32" }] }));
  const plugins: Record<string, unknown> = { "counterparts@counterparts": [{ scope: "user", installPath: pluginRoot, version: opts.coreVersion ?? "0.3.32" }] };
  if (opts.sidebarRecorded === true) plugins["counterparts-sidebar@counterparts"] = [{ scope: "user", installPath: sidebarRoot, version: "0.3.32" }];
  writeFileSync(join(configDir, "plugins", "installed_plugins.json"), JSON.stringify({ version: 2, plugins }));
  if (opts.sidebarDisabled === true) writeFileSync(join(configDir, "settings.json"), JSON.stringify({ enabledPlugins: { "counterparts-sidebar@counterparts": false } }));
  writeFileSync(join(pluginRoot, "hooks", "hooks.json"), JSON.stringify(opts.modules === true ? { hooks: {}, modules: ["./sidebar/hooks/full.tsx"] } : { hooks: {} }));
  return opts.npm === true ? { CLAUDE_CONFIG_DIR: configDir } : { CLAUDE_CONFIG_DIR: configDir, CLAUDE_PLUGIN_ROOT: pluginRoot };
}

function adapter(): ClaudeCodeAdapter {
  return openAdapter(
    { dataDir: storeDir, injectionBudgetBytes: 9_000 },
    { command: "/bin/true", args: ["runner"], spawner: () => ({ pid: 4242 }), configPath: join(root, "cp", "claude-code.json") },
  );
}

/** One SessionStart; what rode beside the wake. */
function start(sessionId: string, at: string, extra: Partial<HookInput> = {}): string {
  const a = adapter();
  try {
    return a.sessionStart({ sessionId, scope: proj, at, ...extra }).ask ?? "";
  } finally {
    a.counterpart.close();
  }
}

function consoleWith(): { io: Io; out: string[]; err: string[] } {
  const out: string[] = [];
  const err: string[] = [];
  return { io: { out: (l) => out.push(l), err: (l) => err.push(l) }, out, err };
}

// ── state ────────────────────────────────────────────────────────────────────

describe("the meeting's state", () => {
  test("absent is done (every store from before this build); a new install starts not_started", () => {
    withStore((s) => expect(meetState(s)).toBe("done"));
    newInstallStore();
    withStore((s) => expect(onboardingView(s)).toEqual({ meet: "not_started", where: null, style: null }));
  });

  test("offered, later, skipped, done — and a finished meeting stays finished", () => {
    newInstallStore();
    withStore((s) => {
      expect(noteOffered(s, { on: DAY1, session: "a", state: true })).toBe("offered");
      expect(recordState(s, "later", { on: DAY1, session: "a" })).toBe("later");
      expect(noteOffered(s, { on: DAY2, session: "b", state: true })).toBe("offered");
      expect(recordState(s, "skipped", { on: DAY2, session: "b" })).toBe("skipped");
      // A read alone does not undo "don't ask again" (review of #419).
      expect(noteOffered(s, { on: "2026-10-13", session: "b2", state: true })).toBe("skipped");
      expect(offerDue(s, { on: "2026-10-14", session: "b3" })).toEqual({ due: false, state: "skipped" });
      expect(recordState(s, "done", { on: DAY2, session: "b" })).toBe("done");
      expect(recordState(s, "later", { on: DAY2, session: "b" })).toBe("done");
      expect(noteOffered(s, { on: DAY2, session: "c", state: true })).toBe("done");
    });
  });

  test("the offer is due at most once a calendar day, never twice in a session; an offered left by an earlier day becomes later", () => {
    newInstallStore();
    withStore((s) => {
      expect(offerDue(s, { on: DAY1, session: "a" }).due).toBe(true);
      noteOffered(s, { on: DAY1, session: "a", state: false });
      expect(offerDue(s, { on: DAY1, session: "a" }).due).toBe(false);
      expect(offerDue(s, { on: DAY1, session: "b" }).due).toBe(false);
      // A `meet` read marked it offered; nobody answered; the next day it is `later` again.
      noteOffered(s, { on: DAY1, session: "b", state: true });
      expect(offerDue(s, { on: DAY2, session: "c" })).toEqual({ due: true, state: "later" });
      expect(meetState(s)).toBe("later");
      recordState(s, "skipped", { on: DAY2, session: "c" });
      expect(offerDue(s, { on: "2026-10-13", session: "d" }).due).toBe(false);
    });
  });
});

// ── install ──────────────────────────────────────────────────────────────────

describe("a fresh install against an upgrade", () => {
  const cfg = (): string => join(root, "cp", "claude-code.json");
  const home = (): string => {
    const h = join(root, "home");
    mkdirSync(h, { recursive: true });
    return h;
  };

  test("install into a new store: the meeting not_started, dreaming auto, the once-only reset marked chosen", async () => {
    const c = consoleWith();
    expect(await run(["install", "--config", cfg(), "--no-connect"], { io: c.io, env: {}, home: home() })).toBe(EXIT.ok);
    withStore((s) => {
      expect(s.getMeta(ONBOARDING_MEET_KEY)).toBe("not_started");
      expect(s.getMeta(DREAMING_SETTING_KEY)).toBe("auto");
      expect(s.getMeta(AUTO_RESET_KEY)).toBe("chosen");
    });
    // The first hook does not undo it (`Dreams#resetAutoOnce`).
    const c2 = Counterpart.open({ dir: storeDir });
    expect(c2.dreams.resetAutoOnce()).toBe(false);
    expect(c2.dreams.setting()).toBe("auto");
    c2.close();
  });

  test("an existing store is untouched: no meeting key (reads done) and its dreaming setting as it was", async () => {
    // A store from before this build: never set, and one with an explicit `ask`.
    withStore((s) => s.setMeta("store.example", "x"));
    const c = consoleWith();
    expect(await run(["install", "--config", cfg(), "--no-connect"], { io: c.io, env: {}, home: home() })).toBe(EXIT.ok);
    withStore((s) => {
      expect(s.getMeta(ONBOARDING_MEET_KEY)).toBeUndefined();
      expect(meetState(s)).toBe("done");
      expect(s.getMeta(DREAMING_SETTING_KEY)).toBeUndefined();
      expect(dreamingSetting(s)).toBe("ask");
    });
    // And a re-run over the store the first install made changes nothing either.
    withStore((s) => s.setMeta(DREAMING_SETTING_KEY, "off"));
    expect(await run(["install", "--config", cfg(), "--no-connect", "--force"], { io: consoleWith().io, env: {}, home: home() })).toBe(EXIT.ok);
    withStore((s) => expect(s.getMeta(DREAMING_SETTING_KEY)).toBe("off"));
  });

  test("the plugin's first-run line is one line: where it lives, that dreaming is on, and how to turn it off", () => {
    const line = firstRunLine(cfg(), home());
    expect(line).toContain("Counterparts is set up: a memory that stays on this computer, in ");
    expect(line).toContain('(Daily tidy-up, called dreaming, is on; say "no dreams" to turn it off.)');
    expect(line).not.toContain("\n");
    expect(line).not.toContain("counterparts dream");
  });

  test("doctor's dreaming line says what auto does and how to turn it off", () => {
    newInstallStore();
    withStore((s) => {
      const detail = dreamingFindings({ today: DAY1 } as unknown as DoctorInput, s)[0]?.detail ?? "";
      expect(detail).toStartWith("auto (the first session of each day starts the nightly run in the background;");
      expect(detail).toContain("counterparts dream --setting off");
    });
  });
});

// ── the tool ─────────────────────────────────────────────────────────────────

describe("the meet tool", () => {
  test("its description stays short", () => {
    const spec = TOOLS.find((t) => t.name === "meet");
    expect(spec).toBeDefined();
    expect(Buffer.byteLength(renderDescription(spec!), "utf8")).toBeLessThan(600);
  });

  test("no step: the script, and the offer recorded (offered)", async () => {
    newInstallStore();
    const s = server({ install: "npm" });
    const r = await s.call("meet", {});
    const p = r.structuredContent;
    expect(p["meet"]).toBe("offered");
    const script = String(p["script"]);
    expect(script).toContain("so I can carry what matters from one session to the next, and grow along with you.");
    expect(script).toContain("Every folder (recommended) · Just this folder");
    expect(script).toContain("AskUserQuestion");
    // B: the opening asks once — the dialog is the question.
    expect(script).toContain("don't also ask it in prose");
    expect(script).toContain("removing it: run counterparts uninstall in a terminal.");
    expect(script).toContain('name: "What should I call you?"');
    // C, as Mike set it 2026-11-03 (Q1): week, work, into lately, Saturday, easy to slightly deeper, and the rules.
    const order = [
      'week: "What\'s been the highlight, or the weirdest part, of your week?"',
      'work: "What are you working on right now?"',
      'origin: "What\'s something you\'ve been into lately that has nothing to do with work — a show, a game, food, anything?"',
      'saturday: "What would a really good Saturday look like for you?"',
    ];
    const at = order.map((q) => script.indexOf(q));
    expect(at.every((i) => i > 0)).toBe(true);
    expect([...at].sort((x, y) => x - y)).toEqual(at);
    // Q1: `love` is dropped, `work` reworded, the builder branch of `origin` gone, and the light swap is Saturday's alone.
    expect(script).not.toContain("love most about what you do");
    expect(script).not.toContain("   love:");
    expect(script).not.toContain("actually enjoying");
    expect(script).not.toContain("got you started building things");
    expect(script).not.toContain("For someone who doesn't build things");
    expect(script).toContain("If the answers are one word, swap saturday for a lighter one:");
    expect(script).not.toContain("swap love");
    expect(script).not.toContain("problem you've enjoyed solving");
    expect(script).toContain("never ask for pronouns");
    expect(script).toContain(PRONOUN_RULE);
    // D: retention is never paraphrased: the exact line, for when they ask.
    expect(script).toContain(RETENTION_LINE);
    expect(script).not.toContain("a few days at most");
    // An npm install is not told of the sidebar.
    expect(script).not.toContain("/counterparts shows");
  });

  test("the finish hands over the write-up, a few lines that show memory working, and a close that says what next", async () => {
    newInstallStore();
    const s = server({ install: "plugin", session: "s-fin", env: pluginEnv({ sidebarRecorded: true }) });
    await s.call("meet", {});
    await s.call("meet", { step: "name", answer: "Ada" });
    const r = await s.call("meet", { step: "done" });
    const next = String(r.structuredContent["next"]);
    expect(r.content[0]?.text).toBe(next);
    expect(next).toContain("session_end tool, session: s-fin");
    expect(next).toContain("chapter tool, session: s-fin");
    expect(next).toContain("Here's what I'll remember");
    expect(next).toContain("/counterparts shows the memory sidebar");
    expect(next).toContain("on the right, once this window is wide enough. Off, quiet and pause are at its bottom.");
    expect(next).toContain("Ask me anything about Counterparts, any time.");
    expect(next).toContain("What would you like to work on today? Or we can keep chatting — what's been on your mind lately?");
    expect(next).toContain("Next time you're here on another day, I'll have my first dream");
    expect(next).not.toContain("counterparts dream");
    expect(next).not.toContain("days at most");
  });

  test("the close names /counterparts only where a sidebar answers it: the sidebar plugin, or the one plugin before the split", async () => {
    const close = async (env: Record<string, string>): Promise<string> => {
      rmSync(storeDir, { recursive: true, force: true });
      newInstallStore();
      const s = server({ install: "plugin", env });
      await s.call("meet", {});
      const next = String((await s.call("meet", { step: "done" })).structuredContent["next"]);
      s.counterpart.close();
      open.splice(open.indexOf(s), 1);
      return next;
    };
    const sidebarLine = "/counterparts shows the memory sidebar";
    // Core alone (the split's `counterparts`, no sidebar recorded): no such line, and the close still opens its quote.
    const core = await close(pluginEnv({}));
    expect(core).not.toContain(sidebarLine);
    expect(core).toContain('   "Ask me anything about Counterparts, any time.');
    // The counterparts-sidebar plugin recorded beside it.
    const recorded = await close(pluginEnv({ sidebarRecorded: true }));
    expect(recorded).toContain(sidebarLine);
    expect(recorded).toContain("   Ask me anything about Counterparts, any time.");
    expect(recorded).not.toContain('"Ask me anything');
    // The one plugin from before the split: its hooks.json names the sidebar's module.
    expect(await close(pluginEnv({ modules: true }))).toContain(sidebarLine);
    // A sidebar recorded but turned off, or refused (its dependency's floor
    // above the core recorded beside it, as split.sh 4b leaves it): none here.
    expect(await close(pluginEnv({ sidebarRecorded: true, sidebarDisabled: true }))).not.toContain(sidebarLine);
    expect(await close(pluginEnv({ sidebarRecorded: true, coreVersion: "0.3.30" }))).not.toContain(sidebarLine);
  });

  test("the npm install's close names /counterparts beside the sidebar plugin, and not alone", async () => {
    const close = async (env: Record<string, string>): Promise<string> => {
      rmSync(storeDir, { recursive: true, force: true });
      newInstallStore();
      const s = server({ install: "npm", env });
      await s.call("meet", {});
      const next = String((await s.call("meet", { step: "done" })).structuredContent["next"]);
      s.counterpart.close();
      open.splice(open.indexOf(s), 1);
      return next;
    };
    const sidebarLine = "/counterparts shows the memory sidebar";
    expect(await close(pluginEnv({ npm: true, sidebarRecorded: true }))).toContain(sidebarLine);
    // The pre-split plugin beside the npm install draws its own sidebar (standing down for memory).
    expect(await close(pluginEnv({ npm: true, modules: true }))).toContain(sidebarLine);
    const alone = await close({ CLAUDE_CONFIG_DIR: join(root, "claude-config-none") });
    expect(alone).not.toContain(sidebarLine);
    expect(alone).toContain('   "Ask me anything about Counterparts, any time.');
    // Core alone beside it: no sidebar.
    expect(await close(pluginEnv({ npm: true }))).not.toContain(sidebarLine);
  });

  test("the close names the plugin's route, and a known name is not asked", async () => {
    newInstallStore();
    const c = Counterpart.open({ dir: storeDir, identity: { name: "Ada" } });
    c.close();
    const s = server({ install: "plugin" });
    const script = String((await s.call("meet", {})).structuredContent["script"]);
    expect(script).toContain("type /counterparts:uninstall in Claude Code.");
    expect(script).toContain("name: already known (Ada); don't ask it.");
  });

  test("an answer is one memory: the words sent, marked, about the owner, said by the owner", async () => {
    newInstallStore();
    const s = server();
    const r = await s.call("meet", { step: "work", answer: "Ada is building a tide-chart app; the annoying part is the timezone math." });
    const id = String(r.structuredContent["id"]);
    const read = s.counterpart.store.read(id);
    expect(read.doc.body).toBe(`Ada is building a tide-chart app; the annoying part is the timezone math. ${FROM_ONBOARDING}`);
    expect(read.about).toBe("owner");
    expect(s.counterpart.store.row(id)?.said_by).toBe("owner");
    expect(read.band).not.toBe("identity");
    // A step taken is an offer made.
    expect(meetState(s.counterpart.store)).toBe("offered");
    // Nothing is stored for a question with no answer.
    const before = s.counterpart.store.list({ type: "memory" }).length;
    expect((await s.call("meet", { step: "saturday" })).structuredContent).toMatchObject({ stored: 0 });
    expect(s.counterpart.store.list({ type: "memory" }).length).toBe(before);
  });

  test("a name is a memory, never the identity core", async () => {
    newInstallStore();
    const s = server();
    const r = await s.call("meet", { step: "name", answer: "Ada" });
    expect(s.counterpart.store.read(String(r.structuredContent["id"])).doc.body).toBe(`They like to be called Ada. ${FROM_ONBOARDING}`);
    expect(s.counterpart.ownerDisplayName()).toBeNull();
  });

  test("in the nightly run's children it refuses by name and marks nothing", async () => {
    newInstallStore();
    for (const child of ["dream", "reflection"]) {
      const r = await server({ session: `night-${child}`, env: { COUNTERPARTS_NIGHT_CHILD: child } }).call("meet", {});
      expect(r.structuredContent["reason"]).toBe("night-run");
    }
    for (const x of open.splice(0)) x.counterpart.close();
    withStore((s) => {
      expect(meetState(s)).toBe("not_started");
      expect(s.getMeta("onboarding.offered")).toBeUndefined();
    });
  });

  test("under observer it reads and writes nothing", async () => {
    newInstallStore();
    const s = server({ observer: true });
    expect((await s.call("meet", {})).structuredContent["meet"]).toBe("not_started");
    expect((await s.call("meet", { step: "later" })).structuredContent["stoodDown"]).toBe(true);
  });
});

// ── style ────────────────────────────────────────────────────────────────────

describe("the style bundles", () => {
  const EXACT: Record<"straight" | "think" | "friendly", string[]> = {
    straight: [
      "They like replies that lead with the conclusion. (chosen at onboarding: Straight to it)",
      "They like replies short by default, with more depth only when they ask for it. (chosen at onboarding: Straight to it)",
      "They like no preamble and no recap at the end. (chosen at onboarding: Straight to it)",
      "They like blunt feedback, said plainly. (chosen at onboarding: Straight to it)",
      `${pushbackBaseline()} (chosen at onboarding: Straight to it)`,
    ],
    think: [
      "They like to hear the reasoning behind an answer, not just the answer. (chosen at onboarding: Think it through with me)",
      "They like options laid out with their trade-offs. (chosen at onboarding: Think it through with me)",
      "They like to be asked before big changes are made. (chosen at onboarding: Think it through with me)",
      "They like disagreement that comes with its reasons. (chosen at onboarding: Think it through with me)",
      `${pushbackBaseline()} (chosen at onboarding: Think it through with me)`,
    ],
    friendly: [
      "They like a casual, easy tone. (chosen at onboarding: Friendly and easy)",
      "They like occasional dry humor. (chosen at onboarding: Friendly and easy)",
      "They like kind framing, with pushback still said when it is needed. (chosen at onboarding: Friendly and easy)",
      "They like frustration acknowledged briefly, then moving on. (chosen at onboarding: Friendly and easy)",
      `${pushbackBaseline()} (chosen at onboarding: Friendly and easy)`,
    ],
  };

  for (const choice of ["straight", "think", "friendly"] as const) {
    test(`${choice}: the exact memories, marked, about the owner, never core`, async () => {
      newInstallStore();
      const s = server();
      const r = await s.call("meet", { step: "style", answer: choice });
      const ids = r.structuredContent["ids"] as string[];
      expect(ids.map((id) => s.counterpart.store.read(id).doc.body)).toEqual(EXACT[choice]);
      for (const id of ids) {
        const read = s.counterpart.store.read(id);
        expect(read.band).toBe("episodic");
        expect(s.counterpart.store.row(id)?.kind).not.toBe("self");
        expect(read.about).toBe("owner");
        expect(s.counterpart.store.row(id)?.said_by).toBe("owner");
      }
      expect(onboardingView(s.counterpart.store).style).toBe(choice);
    });
  }

  // The script's test set: the say-back on Jarvis, Ted Lasso, Sherlock, Mr. Rogers.
  const CHARACTERS: [string, string[]][] = [
    ["Jarvis", ["dry, understated wit", "anticipates the next step before being asked", "calm under pressure"]],
    ["Ted Lasso", ["relentlessly encouraging", "folksy metaphors", "believes in them out loud"]],
    ["Sherlock", ["deductive and precise", "says the uncomfortable conclusion plainly"]],
    ["Mr. Rogers", ["gentle and patient", "takes feelings seriously", "never rushes"]],
  ];
  for (const [like, traits] of CHARACTERS) {
    test(`a character (${like}): the reference, each trait said back, and the pushback baseline`, () => {
      const made = styleMemories("character", { like, traits });
      expect(made.ok).toBe(true);
      if (!made.ok) return;
      const m = `(chosen at onboarding: like ${like})`;
      expect(made.texts).toEqual([
        `They like to be talked to a bit like ${like}: a style reference for tone, not a persona to play. ${m}`,
        ...traits.map((t) => `From that, they like: ${t}. ${m}`),
        `${pushbackBaseline()} ${m}`,
      ]);
    });
  }

  test("a style memory uses the person's name when the meeting knows it", () => {
    const made = styleMemories("straight", { name: "Ada" });
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    expect(made.texts[0]).toBe("Ada likes replies that lead with the conclusion. (chosen at onboarding: Straight to it)");
    expect(made.texts.at(-1)).toBe(`${pushbackBaseline("Ada")} (chosen at onboarding: Straight to it)`);
    expect(pushbackBaseline("Ada")).toContain("Ada wants honest pushback");
    expect(addressMemory("Ada", "Ada").ok).toBe(true);
    expect(made.texts.join(" ")).not.toContain("owner");
  });

  test("a character with no traits, and their own words, and a form of address", async () => {
    newInstallStore();
    expect(styleMemories("character", { like: "Jarvis" }).ok).toBe(false);
    expect(styleMemories("other", { traits: ["talk to me like a coworker on a long drive"] })).toEqual({
      ok: true,
      option: "their own words",
      texts: [
        'How they like to be talked to, in their words: "talk to me like a coworker on a long drive". (chosen at onboarding: their own words)',
        `${pushbackBaseline()} (chosen at onboarding: their own words)`,
      ],
    });
    const s = server();
    const r = await s.call("meet", { step: "address", answer: "your highness" });
    const ids = r.structuredContent["ids"] as string[];
    expect(s.counterpart.store.read(ids[0] ?? "").doc.body).toBe('They like to be addressed as "your highness". (chosen at onboarding: form of address)');
  });
});

// ── where ────────────────────────────────────────────────────────────────────

describe("where memory is on", () => {
  test("every folder: one `/` entry, on; no folder is unset, so the first-launch question never fires", async () => {
    newInstallStore();
    const s = server();
    await s.call("meet", { step: "where", answer: "every" });
    const reg = readScopes(scopesFile).registry;
    expect(reg?.scopes["/"]?.mode).toBe("on");
    expect(lookupScope(reg, join(root, "elsewhere")).mode).toBe("on");
    expect(onboardingView(s.counterpart.store).where).toBe("every");
  });

  test("just this folder: `/` off and this folder on", async () => {
    newInstallStore();
    const s = server();
    await s.call("meet", { step: "where", answer: "this" });
    const reg = readScopes(scopesFile).registry;
    expect(lookupScope(reg, proj).mode).toBe("on");
    expect(lookupScope(reg, join(proj, "sub")).mode).toBe("on");
    expect(lookupScope(reg, join(root, "elsewhere")).mode).toBe("off");
  });

  test("the script asks only while no folder has been set (a start-fresh store's meeting must not rewrite the owner's folders)", async () => {
    newInstallStore();
    expect(String((await server({ session: "w1" }).call("meet", {})).structuredContent["script"])).toContain("Every folder (recommended)");
    for (const x of open.splice(0)) x.counterpart.close();
    // An owner who has set one folder (as anyone who answered the first-launch question has).
    writeScopes(scopesFile, setScope(null, join(root, "secret"), "off", { at: DAY1 }));
    expect(String((await server({ session: "w2" }).call("meet", {})).structuredContent["script"])).not.toContain("Every folder (recommended)");
  });

  test("a Claude Desktop chat has no folder to set", async () => {
    newInstallStore();
    const s = server({ scope: "claude-desktop:" });
    expect((await s.call("meet", { step: "where", answer: "every" })).structuredContent["reason"]).toBe("no-folder");
    expect(String((await s.call("meet", {})).structuredContent["script"])).not.toContain("Every folder (recommended)");
  });
});

// ── the wake ─────────────────────────────────────────────────────────────────

describe("the wake's line: no double offer", () => {
  test("a new install's first session carries the offer and NOT the scope question; a second session that day carries neither", () => {
    newInstallStore();
    const first = start("s1", DAY1);
    expect(first).toContain(MEET_LINE_OPEN);
    expect(first).toContain("If their message asks to meet you or asks you to introduce yourself");
    // The sidebar's speak-first, word for word (2026-10-12): Claude reads it as this meeting.
    expect(first).toContain('\"Meet your new counterpart.\"), that is this meeting: begin it with that introduction.');
    expect(first).not.toContain(SCOPE_ASK_OPEN);
    // The mod reads the state: still not_started (only a `meet` call moves it), so its trigger may still fire in s1.
    withStore((s) => expect(meetState(s)).toBe("not_started"));
    expect(start("s2", DAY1)).not.toContain(MEET_LINE_OPEN);
  });

  test("a meet call makes it offered; the next day an unanswered offer is offered again, as later", async () => {
    newInstallStore();
    start("s1", DAY1);
    await server({ session: "s1" }).call("meet", {});
    for (const s of open.splice(0)) s.counterpart.close();
    const next = start("s2", DAY2);
    // ONB1: the repeat is the short question, without the introduction.
    expect(next).toContain(MEET_LINE_OPEN);
    expect(next).toContain(REPEAT_QUESTION);
    expect(next).not.toContain(WAKE_INTRO);
    withStore((s) => expect(meetState(s)).toBe("later"));
  });

  test("an offer nobody answers is made on two days, then stops; the state stays, so the mod and a person asking still can", async () => {
    newInstallStore();
    expect(start("s1", "2026-10-11")).toContain(MEET_LINE_OPEN);
    // A meet read on the second day counts as that day's offer, not a third.
    const second = localNoon("2026-10-12");
    await server({ session: "s2", now: () => second }).call("meet", {});
    for (const x of open.splice(0)) x.counterpart.close();
    expect(start("s2b", "2026-10-12")).not.toContain(MEET_LINE_OPEN);
    expect(start("s3", "2026-10-13")).not.toContain(MEET_LINE_OPEN);
    expect(start("s5", "2026-10-20")).not.toContain(MEET_LINE_OPEN);
    withStore((s) => expect(meetState(s)).toBe("later"));
    // A person who asks still gets the script.
    const script = await server({ session: "s6" }).call("meet", {});
    expect(String(script.structuredContent["script"])).toContain("THE FIRST MEETING");
  });

  test("ONB1: day 1 the offer with the intro, Later; day 2 once more, the short question and no intro, in the wake and the script; day 3 nothing", async () => {
    newInstallStore();
    const day = (d: string, session: string): McpServer => server({ session, now: () => localNoon(d) });
    // Day 1: the first offer, the introduction in the wake and in the script.
    const first = start("d1", "2026-10-11");
    expect(first).toContain(MEET_LINE_OPEN);
    expect(first).toContain(WAKE_INTRO);
    const s1 = day("2026-10-11", "d1");
    const script1 = String((await s1.call("meet", { session: "d1" })).structuredContent["script"]);
    expect(script1).toContain(SCRIPT_INTRO);
    expect(script1).toContain(FIRST_LINE_OPEN);
    expect(script1).not.toContain("I'm Claude");
    expect(script1).not.toContain(REPEAT_QUESTION);
    expect((await s1.call("meet", { session: "d1", step: "later" })).structuredContent).toMatchObject({ recorded: "later", meet: "later" });
    for (const x of open.splice(0)) x.counterpart.close();
    // Day 2: once more, the short question only.
    const second = start("d2", "2026-10-12");
    expect(second).toContain(MEET_LINE_OPEN);
    expect(second).toContain(REPEAT_QUESTION);
    expect(second).toContain("Now · Later · No thanks");
    expect(second).not.toContain(WAKE_INTRO);
    expect(second).not.toContain(FIRST_LINE_OPEN);
    // A second session that day: nothing.
    expect(start("d2b", "2026-10-12")).not.toContain(MEET_LINE_OPEN);
    const s2 = day("2026-10-12", "d2");
    const script2 = String((await s2.call("meet", { session: "d2" })).structuredContent["script"]);
    expect(script2).toContain("COUNTERPARTS: THE FIRST MEETING.");
    expect(script2).not.toContain(SCRIPT_INTRO);
    expect(script2).not.toContain(FIRST_LINE_OPEN);
    expect(script2).toContain(REPEAT_QUESTION);
    expect(script2).toContain('No thanks → meet {step: "skipped"}');
    // A second read the same day still asks no introduction.
    expect(String((await s2.call("meet", { session: "d2" })).structuredContent["script"])).not.toContain(SCRIPT_INTRO);
    expect((await s2.call("meet", { session: "d2", step: "later" })).structuredContent).toMatchObject({ recorded: "later", meet: "later" });
    for (const x of open.splice(0)) x.counterpart.close();
    // Day 3 and on: never again unless they ask.
    expect(start("d3", "2026-10-13")).not.toContain(MEET_LINE_OPEN);
    expect(start("d4", "2026-10-14")).not.toContain(MEET_LINE_OPEN);
    withStore((s) => expect(meetState(s)).toBe("later"));
    // A person who asks (the sidebar's row, /counterparts:meet) still gets the script, without the intro.
    const asked = String((await day("2026-10-20", "d9").call("meet", { session: "d9" })).structuredContent["script"]);
    expect(asked).toContain("If they asked to meet themselves");
    expect(asked).not.toContain(SCRIPT_INTRO);
  });

  test("ONB1: No thanks on the repeat is never asked again", async () => {
    newInstallStore();
    start("n1", "2026-10-11");
    await server({ session: "n1", now: () => localNoon("2026-10-11") }).call("meet", { session: "n1" });
    for (const x of open.splice(0)) x.counterpart.close();
    expect(start("n2", "2026-10-12")).toContain(REPEAT_QUESTION);
    await server({ session: "n2", now: () => localNoon("2026-10-12") }).call("meet", { session: "n2", step: "skipped" });
    for (const x of open.splice(0)) x.counterpart.close();
    withStore((s) => expect(meetState(s)).toBe("skipped"));
    expect(start("n3", "2026-10-13")).not.toContain(MEET_LINE_OPEN);
  });

  test("ONB1: a day-1 wake offer with no meet call (offered in prose, or not at all): day 2 is the short repeat, in the wake and the script; day 3 nothing", async () => {
    newInstallStore();
    expect(start("m1", "2026-10-11")).toContain(WAKE_INTRO);
    withStore((s) => expect(meetState(s)).toBe("not_started"));
    const day2 = start("m2", "2026-10-12");
    expect(day2).toContain(MEET_LINE_OPEN);
    expect(day2).toContain(REPEAT_QUESTION);
    expect(day2).not.toContain(WAKE_INTRO);
    expect(day2).not.toContain("properly met");
    // Claude reads the script on the "Now": still no intro.
    const script = String((await server({ session: "m2", now: () => localNoon("2026-10-12") }).call("meet", { session: "m2" })).structuredContent["script"]);
    expect(script).not.toContain(SCRIPT_INTRO);
    expect(script).toContain(REPEAT_QUESTION);
    for (const x of open.splice(0)) x.counterpart.close();
    expect(start("m3", "2026-10-13")).not.toContain(MEET_LINE_OPEN);
  });

  test("SCOPE1: a person who says Later on both offers is asked the scope question once the offer has stopped, never before", async () => {
    newInstallStore();
    const first = start("l1", "2026-10-11");
    expect(first).toContain(MEET_LINE_OPEN);
    expect(first).not.toContain(SCOPE_ASK_OPEN);
    await server({ session: "l1", now: () => localNoon("2026-10-11") }).call("meet", { session: "l1", step: "later" });
    for (const x of open.splice(0)) x.counterpart.close();
    expect(start("l1b", "2026-10-11")).not.toContain(SCOPE_ASK_OPEN);
    // Day 2: the repeat, still no scope question; nor later that day.
    const second = start("l2", "2026-10-12");
    expect(second).toContain(REPEAT_QUESTION);
    expect(second).not.toContain(SCOPE_ASK_OPEN);
    await server({ session: "l2", now: () => localNoon("2026-10-12") }).call("meet", { session: "l2", step: "later" });
    for (const x of open.splice(0)) x.counterpart.close();
    expect(start("l2b", "2026-10-12")).not.toContain(SCOPE_ASK_OPEN);
    // Day 3: the offer has stopped, so the scope question gets its turn.
    const third = start("l3", "2026-10-13");
    expect(third).not.toContain(MEET_LINE_OPEN);
    expect(third).toContain(SCOPE_ASK_OPEN);
    withStore((s) => expect(meetState(s)).toBe("later"));
  });

  test("SCOPE1: a person who never answers the offer is asked the scope question after the cap, not before", () => {
    newInstallStore();
    const d1 = start("q1", "2026-10-11");
    expect(d1).toContain(MEET_LINE_OPEN);
    expect(d1).not.toContain(SCOPE_ASK_OPEN);
    const d2 = start("q2", "2026-10-12");
    expect(d2).toContain(REPEAT_QUESTION);
    expect(d2).not.toContain(SCOPE_ASK_OPEN);
    const d3 = start("q3", "2026-10-15");
    expect(d3).not.toContain(MEET_LINE_OPEN);
    expect(d3).toContain(SCOPE_ASK_OPEN);
    withStore((s) => expect(meetState(s)).toBe("not_started"));
  });

  test("not for an upgraded store, a skipped or finished meeting, the nightly run, or a session nobody watches", () => {
    expect(start("s0", DAY1)).not.toContain(MEET_LINE_OPEN);
    newInstallStore();
    expect(start("s1", DAY1, { nightRun: true })).not.toContain(MEET_LINE_OPEN);
    expect(start("s2", DAY1, { entrypoint: "sdk-cli" })).not.toContain(MEET_LINE_OPEN);
    withStore((s) => recordState(s, "skipped", { on: DAY1, session: "s3" }));
    const later = start("s3", DAY2);
    expect(later).not.toContain(MEET_LINE_OPEN);
    // Skipped: the first-launch question is back for an unset folder.
    expect(later).toContain(SCOPE_ASK_OPEN);
  });

  test("the second session after the meeting carries one memory from it, once", async () => {
    newInstallStore();
    const s = server({ session: "s1" });
    await s.call("meet", {});
    await s.call("meet", { step: "origin", answer: "Ada has been rereading Middlemarch for how patient it is with its people." });
    const work = await s.call("meet", { step: "work", answer: "Ada is building a tide-chart app." });
    await s.call("meet", { step: "done" });
    const workId = String(work.structuredContent["id"]);
    for (const x of open.splice(0)) x.counterpart.close();
    // Not in the session that finished it.
    expect(start("s1", DAY1)).not.toContain("from your first meeting");
    const second = start("s2", DAY2);
    expect(second).toContain(`Counterparts: from your first meeting — "Ada is building a tide-chart app." (${workId}). Bring it up only if it fits naturally; no forced callback.`);
    expect(start("s3", DAY2)).not.toContain("from your first meeting");
  });
});

// ── the endpoint ─────────────────────────────────────────────────────────────

describe("GET /api/onboarding", () => {
  test("returns { meet, where, style, store } and no answer text", async () => {
    newInstallStore();
    const s = server();
    await s.call("meet", { step: "where", answer: "every" });
    await s.call("meet", { step: "style", answer: "think" });
    await s.call("meet", { step: "work", answer: "Ada is building a tide-chart app." });
    for (const x of open.splice(0)) x.counterpart.close();
    const dash = Dashboard.open({ dir: storeDir });
    try {
      const reply = router(new URL("http://127.0.0.1:4747/api/onboarding"), "127.0.0.1:4747", dash.source);
      expect(reply.status).toBe(200);
      expect(JSON.parse(reply.body)).toEqual({ meet: "offered", where: "every", style: "think", store: storeId(storeDir) });
      expect(reply.body).not.toContain("tide");
    } finally {
      dash.close();
    }
  });
});

// ── the marker ───────────────────────────────────────────────────────────────

describe("the wake's machine marker", () => {
  function injection(sessionId: string, at: string): string {
    const a = adapter();
    try {
      return a.sessionStart({ sessionId, scope: proj, at }).injection ?? "";
    } finally {
      a.counterpart.close();
    }
  }

  test("an upgraded store's wake says done (not absent)", () => {
    expect(injection("s0", DAY1)).toMatch(/^<!-- counterparts:(?:wake|session) meet=done /m);
  });

  for (const state of ["not_started", "offered", "later", "done", "skipped"] as const) {
    test(`meet=${state}: exactly the state word, first on the tag line, and no answer text`, async () => {
      newInstallStore();
      // An answer, a style and a folder are recorded, so their words are there to leak.
      const s = server();
      await s.call("meet", { step: "where", answer: "every" });
      await s.call("meet", { step: "style", answer: "straight" });
      await s.call("meet", { step: "work", answer: "Ada is building a tide-chart app." });
      for (const x of open.splice(0)) x.counterpart.close();
      withStore((st) => st.setMeta(ONBOARDING_MEET_KEY, state));
      const lines = injection(`s-${state}`, DAY1).split("\n");
      const markers = lines.filter((l) => /^<!-- counterparts:(?:wake|session) /.test(l) && l.includes("meet="));
      // In the wake's one tag since 2026-10-20 (`store-id.ts#ONE_TAG`): the
      // first field, whole, and once.
      expect(markers.length).toBe(1);
      expect(markers[0]).toMatch(new RegExp(`^<!-- counterparts:(?:wake|session) meet=${state} `));
      expect(markers[0]?.match(/meet=/g)?.length).toBe(1);
      expect(markers[0]?.match(/<!--/g)?.length).toBe(1);
      expect(markers[0]).not.toMatch(/tide|straight|every/);
    });
  }

  test("an offered from an earlier day: the marker says the settled state (later), as the line beside it does", async () => {
    newInstallStore();
    await server({ session: "s1" }).call("meet", {});
    for (const x of open.splice(0)) x.counterpart.close();
    const a = adapter();
    try {
      const out = a.sessionStart({ sessionId: "s2", scope: proj, at: DAY2 });
      expect(out.injection ?? "").toMatch(/^<!-- counterparts:(?:wake|session) meet=later /m);
      expect(out.ask ?? "").toContain(REPEAT_QUESTION);
    } finally {
      a.counterpart.close();
    }
    // Desktop's wake too: a day-1 read, a day-2 wake.
    rmSync(storeDir, { recursive: true, force: true });
    newInstallStore();
    await server({ session: "s1" }).call("meet", {});
    const day2 = localNoon(DAY2);
    const text = String((await server({ host: "claude-desktop", scope: "claude-desktop:", now: () => day2 }).call("wake", {})).structuredContent["wake"]);
    expect(text).toMatch(/^<!-- counterparts:(?:wake|session) meet=later /m);
  });

  test("Claude Desktop's wake carries it too, and the offer", async () => {
    newInstallStore();
    const s = server({ host: "claude-desktop", scope: "claude-desktop:" });
    const text = String((await s.call("wake", {})).structuredContent["wake"]);
    expect(text).toMatch(/^<!-- counterparts:(?:wake|session) meet=not_started /m);
    expect(text).toContain(MEET_LINE_OPEN);
  });
});

// ── the meeting holds the housekeeping (2026-10-12, round 1, A) ──────────────

describe("the meeting holds the dream and the write-up ask, through the real hooks", () => {
  const TURNS: HookInput["turns"] = Array.from({ length: 14 }, (_, i) => ({
    role: (i % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
    text: `Turn ${String(i)}: ${"a real exchange in the meeting, at the length people actually talk at, which is what the byte half of the pace measures. ".repeat(2)}`,
  }));

  test("a meeting across turns: no dream, no ask mid-way; the finish hands over the write-up and its Stop says nothing; the next day dreams", async () => {
    newInstallStore();
    let t = localNoon(DAY1) - 3_600_000;
    const now = (): number => t;
    const plans: SpawnPlan[] = [];
    const counterpart = Counterpart.open({ dir: storeDir, now });
    const hooks = new ClaudeCodeAdapter({
      counterpart,
      config: { dataDir: storeDir, injectionBudgetBytes: 20_000 },
      command: "/usr/bin/bun",
      args: ["run", "/pkg/bin/runner.ts"],
      nightArgs: ["run", "/pkg/bin/nightly.ts"],
      spawner: (p) => {
        plans.push(p);
        return { pid: 4242 };
      },
      configPath: join(root, "cp", "claude-code.json"),
      now,
    });
    const nights = (): number => plans.filter((p) => p.args.includes("/pkg/bin/nightly.ts")).length;
    const hook = (sessionId: string, at: string, over: Partial<HookInput> = {}): HookInput => {
      recordSession(storeDir, { sessionId, scope: proj, phase: "start" });
      return { sessionId, scope: proj, at, prompt: "hello", turns: [], ...over };
    };
    try {
      // Day one: the wake offers the meeting; the worker's cycle would have
      // made it lived day 1 — without the hold, three answers make a dream due.
      expect(hooks.sessionStart(hook("s1", DAY1)).ask ?? "").toContain(MEET_LINE_OPEN);
      counterpart.store.advanceClock(DAY1);
      const s = server({ session: "s1", now });
      await s.call("meet", {});
      for (const [step, answer] of [
        ["name", "Ada"],
        ["week", "Ada's week's highlight was a tide table that finally matched the harbour's."],
        ["work", "Ada is building a tide-chart app."],
        ["origin", "Ada has been into sea shanties lately."],
      ] as const) {
        t += 60_000;
        expect((await s.call("meet", { step, answer })).structuredContent["stored"]).toBe(1);
        // A prompt mid-meeting starts no run, catch-up included.
        hooks.userPromptSubmit(hook("s1", DAY1, { prompt: "an answer" }));
      }
      expect(nights()).toBe(0);
      expect(counterpart.dreams.status(DAY1).reason).toBe("meeting-day");
      expect(meetingDay(counterpart.store, DAY1)).toBe(true);
      // A Stop mid-meeting, with substance enough to be due: nothing asked, nothing advanced.
      expect(meetingHold(counterpart.store, "s1", t)).toBe("running");
      expect(hooks.stop(hook("s1", DAY1, { turns: TURNS })).ask).toBeNull();
      expect(counterpart.self.episodeState("s1").asks).toBe(0);
      // Another session is not held.
      expect(meetingHold(counterpart.store, "s-other", t)).toBeNull();
      // The finish: the write-up, in the session.
      t += 60_000;
      const fin = await s.call("meet", { step: "done" });
      expect(String(fin.structuredContent["next"])).toContain("session_end tool, session: s1");
      expect(meetingHold(counterpart.store, "s1", t)).toBe("finished");
      // Its Stop: paced (the write-up counts as the ask), not said.
      expect(hooks.stop(hook("s1", DAY1, { turns: TURNS })).ask).toBeNull();
      expect(counterpart.self.episodeState("s1").asks).toBe(1);
      expect(meetingHold(counterpart.store, "s1", t)).toBeNull();
      // And the next Stop on the same substance asks nothing either.
      expect(hooks.stop(hook("s1", DAY1, { turns: TURNS })).ask).toBeNull();
      // Still the meeting's day: no run.
      hooks.userPromptSubmit(hook("s1", DAY1, { prompt: "thanks!" }));
      expect(nights()).toBe(0);
      // The next lived day: the first dream starts.
      t = localNoon(DAY2);
      counterpart.store.advanceClock(DAY2);
      expect(meetingDay(counterpart.store, DAY2)).toBe(false);
      hooks.userPromptSubmit(hook("s2", DAY2, { prompt: "good morning" }));
      expect(nights()).toBe(1);
    } finally {
      counterpart.close();
    }
  });

  test("a meeting gone quiet stops holding after the hold window; `later` releases at once", async () => {
    newInstallStore();
    const s = server({ session: "s1" });
    await s.call("meet", {});
    expect(meetingHold(s.counterpart.store, "s1", SERVER_NOW)).toBe("running");
    expect(meetingHold(s.counterpart.store, "s1", SERVER_NOW + MEET_HOLD_MS + 1)).toBeNull();
    await s.call("meet", { step: "later" });
    expect(meetingHold(s.counterpart.store, "s1", SERVER_NOW)).toBeNull();
    // Day one holds the dream even after "later"; a later day's "later" does not.
    expect(meetingDay(s.counterpart.store, DAY1)).toBe(true);
    expect(meetingDay(s.counterpart.store, DAY2)).toBe(false);
  });

  test("review of #450: a later day's offer nobody took up (the wake offered, `meet` never called) does not hold that day's dream", () => {
    newInstallStore();
    withStore((st) => {
      noteOffered(st, { on: DAY1, session: "a", state: false });
      expect(meetingDay(st, DAY1)).toBe(true);
      noteOffered(st, { on: DAY2, session: "b", state: false });
      expect(meetState(st)).toBe("not_started");
      expect(meetingDay(st, DAY2)).toBe(false);
      // Begun that day (a read or a step moved it to `offered`): held.
      noteOffered(st, { on: DAY2, session: "b", state: true });
      expect(meetingDay(st, DAY2)).toBe(true);
    });
  });

  test("an upgraded store (no meeting keys) is never held", () => {
    withStore((st) => {
      expect(meetingDay(st, DAY1)).toBe(false);
      expect(meetingHold(st, "s1", SERVER_NOW)).toBeNull();
    });
  });
});

describe("the meeting binds to the session the model names", () => {
  test("a server launched without a session: `session` on each call, confirmed by the registry, is the one held", async () => {
    newInstallStore();
    recordSession(storeDir, { sessionId: "s9", scope: proj, phase: "start", at: SERVER_NOW });
    const s = server({ session: undefined });
    await s.call("meet", { session: "s9" });
    expect(meetingHold(s.counterpart.store, "s9", SERVER_NOW)).toBe("running");
    // A name the registry does not know is not taken.
    await s.call("meet", { session: "s-unknown", step: "name", answer: "Ada" });
    expect(meetingHold(s.counterpart.store, "s-unknown", SERVER_NOW)).toBeNull();
    await s.call("meet", { session: "s9", step: "week", answer: "Ada's week was all tide tables." });
    const fin = await s.call("meet", { session: "s9", step: "done" });
    expect(String(fin.structuredContent["next"])).toContain("session: s9");
    expect(meetingHold(s.counterpart.store, "s9", SERVER_NOW)).toBe("finished");
  });

  test("unbound, the finish still gives the close, and the write-up says which id to pass", async () => {
    newInstallStore();
    const s = server({ session: undefined });
    const fin = await s.call("meet", { step: "done" });
    const next = String(fin.structuredContent["next"]);
    expect(next).toContain("session: <your session id, as the wake names it>");
    expect(next).toContain("What would you like to work on today?");
  });
});

// ── H1 (2026-10-29): `started` is `origin`, and the misread gets plain words ──

describe("the `origin` step (was `started`), over Claude Code's stdio door", () => {
  let id = 1;
  /** One JSON-RPC exchange through the real stdio pump, as Claude Code sends it. */
  async function wire(s: McpServer, method: string, params?: Record<string, unknown>): Promise<Record<string, unknown>> {
    const out: Response[] = [];
    const line = encodeMessage({ jsonrpc: "2.0", id: id++, method, ...(params === undefined ? {} : { params }) } as never);
    await serveStdio(s, (async function* () {
      yield line;
    })(), { write: (chunk) => { for (const l of chunk.trim().split("\n")) out.push(JSON.parse(l) as Response); } });
    return (out[0] as unknown as { result: Record<string, unknown> }).result;
  }
  const meet = async (s: McpServer, args: Record<string, unknown>): Promise<{ structured: Record<string, unknown>; text: string; isError: boolean }> => {
    const r = await wire(s, "tools/call", { name: "meet", arguments: args });
    return { structured: r["structuredContent"] as Record<string, unknown>, text: (r["content"] as { text: string }[])[0]?.text ?? "", isError: r["isError"] === true };
  };

  test("the schema offers `origin`, never `started` or the retired `love`; the script names `origin` and says Now needs no call", async () => {
    newInstallStore();
    const s = server();
    const tools = (await wire(s, "tools/list"))["tools"] as { name: string; inputSchema: { properties: { step: { enum: string[] } } } }[];
    const steps = tools.find((t) => t.name === "meet")!.inputSchema.properties.step.enum;
    expect(steps).toContain("origin");
    expect(steps).not.toContain("started");
    expect(steps).not.toContain("love");
    expect(steps.filter((x) => (ANSWER_STEPS as readonly string[]).includes(x))).toEqual(["name", "week", "work", "origin", "saturday"]);
    const script = (await meet(s, {})).text;
    expect(script).toContain(`origin: "${INTO_LATELY}"`);
    expect(script).not.toContain("   started:");
    expect(script).toContain("Now → no meet call: go on to the next step.");
  });

  // Every onboarding meta row but the hold's (`onboarding.active`: any meet
  // call in a session is the meeting still going, and holds its write-up ask).
  const onboardingRows = (s: McpServer): Record<string, string | null> => {
    const out: Record<string, string | null> = {};
    for (const key of [ONBOARDING_MEET_KEY, ONBOARDING_ANSWERS_KEY, ONBOARDING_OFFERED_KEY, ONBOARDING_DONE_KEY, ONBOARDING_AHA_KEY, ONBOARDING_WHERE_KEY, ONBOARDING_STYLE_KEY]) {
      out[key] = s.counterpart.store.getMeta(key) ?? null;
    }
    return out;
  };

  test("H1b: every answer step sent with no answer, over stdio, is NOT an error: it says nothing was stored (stored 0) and moves no state", async () => {
    newInstallStore();
    const s = server();
    await meet(s, {});
    expect((await meet(s, { session: "sess-meet-1", step: "name", answer: "Ada" })).structured).toMatchObject({ recorded: "name", stored: 1 });
    const memories = s.counterpart.store.list({ type: "memory" }).length;
    const rows = onboardingRows(s);
    for (const step of [...ANSWER_STEPS, ...RETIRED_ANSWER_STEPS, "started"]) {
      for (const answer of [undefined, "", "   "]) {
        const r = await meet(s, { session: "sess-meet-1", step, ...(answer === undefined ? {} : { answer }) });
        expect(r.isError).toBe(false);
        expect(r.text).toBe(MEET_NO_ANSWER);
        expect(r.text.startsWith("Nothing stored")).toBe(true);
        expect(r.structured["stored"]).toBe(0);
        expect(r.structured["recorded"]).toBeUndefined();
        expect(r.structured["reason"]).toBeUndefined();
        expect(r.structured["step"]).toBe(step === "started" ? "origin" : step);
      }
    }
    expect(s.counterpart.store.list({ type: "memory" }).length).toBe(memories);
    expect(onboardingRows(s)).toEqual(rows);
    // Any other refusal stays an error.
    const unknown = await meet(s, { step: "nope" });
    expect(unknown.isError).toBe(true);
    expect(unknown.structured["reason"]).toBe("step-unknown");
    expect((await meet(s, { step: "address" })).structured["reason"]).toBe("answer-required");
    expect((await meet(s, { step: "style", answer: "" })).structured["reason"]).toBe("style-unknown");
  });

  test("H1b: a bare answer step on a meeting nobody has read yet is no offer made: the state stays not_started", async () => {
    newInstallStore();
    const s = server();
    const rows = onboardingRows(s);
    const r = await meet(s, { session: "sess-meet-1", step: "started" });
    expect(r.isError).toBe(false);
    expect(r.structured).toMatchObject({ stored: 0, meet: "not_started" });
    expect(onboardingRows(s)).toEqual(rows);
    expect(meetState(s.counterpart.store)).toBe("not_started");
  });

  test("a whole meeting through `origin`; `started` with an answer is still taken, recorded as `origin`", async () => {
    newInstallStore();
    const s = server();
    await meet(s, {});
    for (const [step, answer] of [
      ["name", "Ada"],
      ["week", "Ada's week was all tide tables."],
      ["work", "Ada is building a tide-chart app."],
      ["origin", "Ada has been into sea shanties lately."],
      ["saturday", "Ada's good Saturday is a long walk on the harbour wall."],
    ] as const) {
      const r = await meet(s, { step, answer });
      expect(r.isError).toBe(false);
      expect(r.structured).toMatchObject({ recorded: step, stored: 1 });
    }
    const answers = JSON.parse(s.counterpart.store.getMeta(ONBOARDING_ANSWERS_KEY) ?? "{}") as Record<string, string>;
    expect(Object.keys(answers).sort()).toEqual(["name", "origin", "saturday", "week", "work"]);
    // The old name, with an answer (a meeting in flight across the update, an older script): served as `origin`.
    const old = await meet(s, { step: "started", answer: "Ada started with a soldering iron, really." });
    expect(old.structured).toMatchObject({ recorded: "origin", stored: 1 });
    const after = JSON.parse(s.counterpart.store.getMeta(ONBOARDING_ANSWERS_KEY) ?? "{}") as Record<string, string>;
    expect(after["origin"]).toBe(String(old.structured["id"]));
    expect(after["started"]).toBeUndefined();
    expect((await meet(s, { step: "style", answer: "friendly" })).structured["recorded"]).toBe("style");
    expect((await meet(s, { step: "done" })).structured).toMatchObject({ recorded: "done", meet: "done" });
  });

  test("a meeting recorded before the rename still gives the second session its memory", () => {
    newInstallStore();
    withStore((st) => {
      st.setMeta(ONBOARDING_MEET_KEY, "done");
      st.setMeta("onboarding.done", JSON.stringify({ on: DAY1, session: "s1" }));
      st.setMeta(ONBOARDING_ANSWERS_KEY, JSON.stringify({ started: "mem-old" }));
      expect(ahaDue(st, "s2")).toEqual({ memoryId: "mem-old", step: "started" });
      st.setMeta(ONBOARDING_ANSWERS_KEY, JSON.stringify({ started: "mem-old", origin: "mem-new" }));
      expect(ahaDue(st, "s2")).toEqual({ memoryId: "mem-new", step: "origin" });
    });
  });

  // ── Q1 (2026-11-03): a meeting in flight across the question change ─────────
  //
  // The store keeps no "current step": a meeting in flight is the state row
  // (`offered`, or `later` when they paused it) and `onboarding.answers`, keyed
  // by step name. The window that started it holds the old script. Each case
  // starts the meeting through the real `meet` tool under the old script's
  // steps, stops it right before the step that changed, and resumes it in a
  // new session: the script read there is the new one, and the step the old
  // script would send next still lands.

  /** The answers row, as `meet` keeps it. */
  const answersOf = (s: McpServer): Record<string, string> => JSON.parse(s.counterpart.store.getMeta(ONBOARDING_ANSWERS_KEY) ?? "{}") as Record<string, string>;

  /** A meeting started in session `s-old`, answered up to (not including) the step that changed, then paused or dropped. */
  async function inFlight(answered: readonly (readonly [string, string])[], pause: "later" | "dropped"): Promise<{ s: McpServer; before: Record<string, string> }> {
    newInstallStore();
    const old = server({ session: "s-old" });
    await meet(old, { session: "s-old" });
    for (const [step, answer] of answered) {
      expect((await meet(old, { session: "s-old", step, answer })).structured).toMatchObject({ recorded: step, stored: 1 });
    }
    if (pause === "later") await meet(old, { session: "s-old", step: "later" });
    const before = answersOf(old);
    for (const x of open.splice(0)) x.counterpart.close();
    const s = server({ session: "s-new" });
    expect(meetState(s.counterpart.store)).toBe(pause === "later" ? "later" : "offered");
    // Resumed: the script handed back is the new one.
    const script = (await meet(s, { session: "s-new" })).text;
    expect(script).toContain('work: "What are you working on right now?"');
    expect(script).toContain(`origin: "${INTO_LATELY}"`);
    expect(script).not.toContain("   love:");
    return { s, before };
  }

  /** The rest of the meeting, on the new script's steps, then the finish. */
  async function finish(s: McpServer, rest: readonly (readonly [string, string])[]): Promise<void> {
    for (const [step, answer] of rest) {
      expect((await meet(s, { session: "s-new", step, answer })).structured).toMatchObject({ recorded: step, stored: 1 });
    }
    expect((await meet(s, { session: "s-new", step: "style", answer: "friendly" })).structured["recorded"]).toBe("style");
    expect((await meet(s, { session: "s-new", step: "done" })).structured).toMatchObject({ recorded: "done", meet: "done" });
  }

  test("Q1, in flight on the dropped `love`: the old script's answer still lands, under `love`, and `work`'s stays", async () => {
    const { s, before } = await inFlight([["name", "Ada"], ["week", "Ada's week was all tide tables."], ["work", "Ada is building a tide-chart app."]], "later");
    const r = await meet(s, { session: "s-new", step: "love", answer: "Ada loves the moment a model finally matches the sea." });
    expect(r.isError).toBe(false);
    expect(r.structured).toMatchObject({ recorded: "love", stored: 1 });
    const id = String(r.structured["id"]);
    expect(s.counterpart.store.read(id).doc.body).toBe(`Ada loves the moment a model finally matches the sea. ${FROM_ONBOARDING}`);
    const after = answersOf(s);
    expect(after["love"]).toBe(id);
    expect(after["work"]).toBe(before["work"]!);
    expect(meetState(s.counterpart.store)).toBe("offered");
    await finish(s, [["origin", "Ada has been into sea shanties lately."], ["saturday", "Ada's good Saturday is a long walk on the harbour wall."]]);
    expect(Object.keys(answersOf(s)).sort()).toEqual(["love", "name", "origin", "saturday", "week", "work"]);
    // The second session's line still picks the work answer first.
    expect(ahaDue(s.counterpart.store, "s-third")).toEqual({ memoryId: before["work"]!, step: "work" });
  });

  test("Q1, in flight on the reworded `work`: the step is the same, and its answer lands", async () => {
    const { s, before } = await inFlight([["name", "Ada"], ["week", "Ada's week was all tide tables."]], "dropped");
    const r = await meet(s, { session: "s-new", step: "work", answer: "Ada is building a tide-chart app." });
    expect(r.structured).toMatchObject({ recorded: "work", stored: 1 });
    expect(answersOf(s)).toEqual({ ...before, work: String(r.structured["id"]) });
    await finish(s, [["origin", "Ada has been into sea shanties lately."], ["saturday", "Ada's good Saturday is a long walk on the harbour wall."]]);
    expect(ahaDue(s.counterpart.store, "s-third")).toEqual({ memoryId: String(r.structured["id"]), step: "work" });
  });

  test("Q1, in flight on the reworded `origin` (the old script's last question): `origin`, or the older `started`, lands as `origin`", async () => {
    const { s, before } = await inFlight(
      [["name", "Ada"], ["week", "Ada's week was all tide tables."], ["work", "Ada is building a tide-chart app."], ["love", "Ada loves the moment a model finally matches the sea."], ["saturday", "Ada's good Saturday is a long walk on the harbour wall."]],
      "later",
    );
    const r = await meet(s, { session: "s-new", step: "started", answer: "Ada started building things by taking apart a barometer at nine." });
    expect(r.structured).toMatchObject({ recorded: "origin", stored: 1 });
    expect(answersOf(s)).toEqual({ ...before, origin: String(r.structured["id"]) });
    await finish(s, []);
    expect(Object.keys(answersOf(s)).sort()).toEqual(["love", "name", "origin", "saturday", "week", "work"]);
  });

  test("Q1: a whole meeting on the new script, start to finish, over stdio", async () => {
    newInstallStore();
    const s = server({ session: "s-q1" });
    const read = await meet(s, { session: "s-q1" });
    expect(read.structured["meet"]).toBe("offered");
    const lines = read.text.split("\n").filter((l) => /^ {3}(name|week|work|love|origin|saturday): /u.test(l)).map((l) => l.trim().split(":")[0]);
    expect(lines).toEqual(["name", "week", "work", "origin", "saturday"]);
    const ids: Record<string, string> = {};
    for (const [step, answer] of [
      ["name", "Ada"],
      ["week", "Ada's week was all tide tables."],
      ["work", "Ada is building a tide-chart app."],
      ["origin", "Ada has been into sea shanties lately."],
      ["saturday", "Ada's good Saturday is a long walk on the harbour wall."],
    ] as const) {
      const r = await meet(s, { session: "s-q1", step, answer });
      expect(r.structured).toMatchObject({ recorded: step, stored: 1 });
      ids[step] = String(r.structured["id"]);
    }
    expect((await meet(s, { session: "s-q1", step: "style", answer: "think" })).structured["recorded"]).toBe("style");
    const done = await meet(s, { session: "s-q1", step: "done" });
    expect(done.structured).toMatchObject({ recorded: "done", meet: "done" });
    expect(answersOf(s)).toEqual(ids);
    expect(s.counterpart.store.read(ids["origin"]!).doc.body).toBe(`Ada has been into sea shanties lately. ${FROM_ONBOARDING}`);
  });
});
