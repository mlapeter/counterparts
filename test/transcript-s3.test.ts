/**
 * P8 LANE S3: TRANSCRIPT SEARCH ADOPTS PC1'S ON-MARKER, THROUGH THE REAL DOORS.
 *
 * The prompts and Stops run as REAL hook processes (`bin/hook.ts`, as in
 * `pause-holds-in-capture.test.ts`) against a temp store and a temp registry,
 * on and paused; the session's file is a temp Claude Code `.jsonl` under a temp
 * projects directory, shaped like the host's. Search is recall's
 * `transcripts` mode over MCP on the same store. Every refusal has a marked
 * turn beside it that IS found, so a build that refused everything fails.
 * Every word is invented; every directory is temp.
 */
import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";

import { Counterpart } from "../src/core/counterpart.js";
import { readScopes, scopesPath, setScope, writeScopes } from "../src/adapters/scopes.js";
import { projectSlug } from "../src/adapters/claude-code/host-transcripts.js";
import { claudeCodeHost } from "../src/adapters/claude-code/transcripts-wiring.js";
import { transcriptsFindings } from "../src/adapters/claude-code/doctor-transcripts.js";
import { McpServer } from "../src/adapters/mcp/server.js";
import { TRANSCRIPTS_NOTICE_KEY } from "../src/adapters/transcripts.js";
import { localDate } from "../src/core/time.js";

setDefaultTimeout(180_000);

const HOOK_SCRIPT = resolve(import.meta.dir, "../src/adapters/claude-code/bin/hook.ts");
const ZONE = "America/Denver";

let work: string;
let store: string;
let configPath: string;
let home: string;
let emptyBin: string;
let project: string;
let projects: string;

beforeEach(() => {
  work = realpathSync(mkdtempSync(join(tmpdir(), "counterparts-s3-")));
  home = join(work, "home");
  emptyBin = join(work, "bin");
  store = join(work, "store");
  project = join(work, "project");
  projects = join(work, "claude", "projects");
  for (const d of [home, emptyBin, project, projects]) mkdirSync(d, { recursive: true });
  configPath = join(work, "claude-code.json");
  // `watchdogMs` past the claim staleness: no worker races the next hook (PC1's test, header).
  writeFileSync(configPath, JSON.stringify({ dataDir: store, injectionBudgetBytes: 9000, watchdogMs: 1e12, timeZone: ZONE }), "utf8");
  setMode("on");
});

afterEach(() => {
  rmSync(work, { recursive: true, force: true });
});

function setMode(mode: "on" | "paused", dir = project): void {
  const path = scopesPath(configPath);
  writeScopes(path, setScope(readScopes(path).registry, dir, mode, { at: new Date().toISOString() }));
}

// ── the session's file, shaped like the host's ──────────────────────────────

// Stamps follow the wall clock (strictly increasing), as the host's do: after the
// store's marker cut (written by the first hook) and before the next hook's Stop.
// The pre-cut test stamps its own.
let clock = 0;
const stamp = (at?: number): string => new Date(at ?? (clock = Math.max(Date.now(), clock + 1))).toISOString();
const file = (session: string): string => join(projects, projectSlug(project), `${session}.jsonl`);

const typed = (text: string, at?: number): Record<string, unknown> => ({
  type: "user",
  uuid: randomUUID(),
  cwd: project,
  timestamp: stamp(at),
  promptSource: "typed",
  origin: { kind: "human" },
  message: { role: "user", content: text },
});
const reply = (text: string): Record<string, unknown> => ({
  type: "assistant",
  uuid: randomUUID(),
  cwd: project,
  timestamp: stamp(),
  message: { role: "assistant", model: "claude-test", content: [{ type: "text", text }] },
});
/** A prompt typed while the model worked, absorbed into the running turn. */
const absorbed = (text: string, cwd = project): Record<string, unknown> => ({
  type: "attachment",
  uuid: randomUUID(),
  cwd,
  timestamp: stamp(),
  attachment: { type: "queued_command", commandMode: "prompt", origin: { kind: "human" }, prompt: text },
});
/** A `!` shell line and its output, as the host writes them (no metadata; measured 2.1.337). */
const bang = (command: string, output: string): Record<string, unknown>[] => [
  { type: "user", uuid: randomUUID(), cwd: project, timestamp: stamp(), message: { role: "user", content: `<bash-input>${command}</bash-input>` } },
  { type: "user", uuid: randomUUID(), cwd: project, timestamp: stamp(), message: { role: "user", content: `<bash-stdout>${output}</bash-stdout><bash-stderr></bash-stderr>` } },
];

function append(session: string, ...entries: Record<string, unknown>[]): void {
  mkdirSync(join(projects, projectSlug(project)), { recursive: true });
  appendFileSync(file(session), entries.map((e) => `${JSON.stringify(e)}\n`).join(""), "utf8");
}

// ── the hooks, as real processes ────────────────────────────────────────────

function runHook(event: string, session: string, prompt?: string, cwd = project): void {
  const payload = {
    hook_event_name: event,
    session_id: session,
    cwd,
    transcript_path: file(session),
    ...(prompt === undefined ? {} : { prompt }),
    ...(event === "Stop" ? { stop_hook_active: false } : {}),
  };
  const r = spawnSync(process.execPath, ["run", HOOK_SCRIPT, "--config", configPath], {
    input: JSON.stringify(payload),
    encoding: "utf8",
    env: { PATH: emptyBin, HOME: home, USERPROFILE: home, BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0", CLAUDE_PROJECT_DIR: project },
    timeout: 60_000,
  });
  expect(r.status).toBe(0);
}

/** The person types `text`: UserPromptSubmit fires, then the host writes the entry and the reply. */
function type(session: string, text: string, replyText = `reply to: ${text.slice(0, 40)}`): void {
  runHook("UserPromptSubmit", session, text);
  append(session, typed(text), reply(replyText));
}

/** Whether `needle` is anywhere in the span buffer's bytes: what capture kept. */
function inSpans(needle: string): boolean {
  const walk = (d: string): boolean => {
    if (!existsSync(d)) return false;
    return readdirSync(d).some((name) => {
      const p = join(d, name);
      return statSync(p).isDirectory() ? walk(p) : readFileSync(p, "latin1").includes(needle);
    });
  };
  return walk(join(store, "spans"));
}

// ── the reader's door ───────────────────────────────────────────────────────

/** A window of one session through recall's `log:` handle (the second door). */
async function window(session: string): Promise<string> {
  const c = Counterpart.open({ dir: store, budgetBytes: 9000, timeZone: ZONE });
  try {
    c.store.setMeta(TRANSCRIPTS_NOTICE_KEY, new Date().toISOString());
    const s = new McpServer({
      counterpart: c,
      session: "reader-session",
      scope: project,
      scopesFile: scopesPath(configPath),
      transcripts: { host: claudeCodeHost({ config: {}, env: {}, route: "npm", transpiled: false, store: c.store, projectsDir: projects }) },
    });
    return String((await s.call("recall", { handle: `log:${session}#0-30` })).structuredContent["answer"]);
  } finally {
    c.close();
  }
}

/**
 * What search answers once its index is up to date. One ask refreshes within
 * `QUERY_REFRESH_MS` and says so when it left a session for later; a runner
 * that stalls that long is not what these tests are about, so ask again.
 */
async function search(question: string, asker = "reader-session", wrap: (host: HostWiring) => HostWiring = (h) => h): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const answer = await ask(question, asker, wrap);
    if (!/not yet indexed|index was busy/.test(answer)) return answer.startsWith("No match") ? "" : answer;
  }
  throw new Error("the transcript index never caught up");
}

type HostWiring = ReturnType<typeof claudeCodeHost>;

async function ask(question: string, asker: string, wrap: (host: HostWiring) => HostWiring): Promise<string> {
  const c = Counterpart.open({ dir: store, budgetBytes: 9000, timeZone: ZONE });
  try {
    c.store.setMeta(TRANSCRIPTS_NOTICE_KEY, new Date().toISOString());
    const s = new McpServer({
      counterpart: c,
      session: asker,
      scope: project,
      scopesFile: scopesPath(configPath),
      transcripts: { host: wrap(claudeCodeHost({ config: {}, env: {}, route: "npm", transpiled: false, store: c.store, projectsDir: projects })) },
    });
    const r = (await s.call("recall", { mode: "transcripts", question })).structuredContent;
    expect(["found", "no-match"]).toContain(String(r["reason"]));
    return String(r["answer"]);
  } finally {
    c.close();
  }
}

/** The Stop boundaries this store recorded for a session (any scope). */
function stopsFor(session: string): number {
  const c = Counterpart.open({ dir: store, budgetBytes: 9000, timeZone: ZONE });
  try {
    return c.spans.scopes().reduce((n, scope) => n + c.spans.boundaries(scope).filter((b) => b.session === session && b.kind === "stop").length, 0);
  } finally {
    c.close();
  }
}

// ═════════════════════════════════════════════════════════════════════════════

describe("lane S3: search keeps a prompt's stretch only when PC1's on-marker vouches for it", () => {
  test("a marked on session is found; the straddle (typed paused, its Stop after resume) is refused in search as in capture", async () => {
    runHook("SessionStart", "sess-1");
    type("sess-1", "ALPHA the kayak permit renews in March");
    runHook("Stop", "sess-1");
    // Paused: the person types; the host writes the turn; no Stop lands while paused.
    setMode("paused");
    runHook("UserPromptSubmit", "sess-1", "SECRETSTRADDLE the safe combination is 4471");
    append("sess-1", typed("SECRETSTRADDLE the safe combination is 4471"), reply("SECRETREPLY noted the combination"));
    // Resumed before the turn's Stop: it lands while on.
    setMode("on");
    const before = stopsFor("sess-1");
    runHook("Stop", "sess-1");
    expect(stopsFor("sess-1")).toBe(before + 1);
    type("sess-1", "BRAVO the canoe rack goes up Friday");
    runHook("Stop", "sess-1");

    expect(await search("kayak permit")).toContain("ALPHA");
    expect(await search("canoe rack")).toContain("BRAVO");
    expect(await search("safe combination")).toBe("");
    expect(await search("SECRETREPLY")).toBe("");
    expect(inSpans("SECRETSTRADDLE")).toBe(false);
    const log = await window("sess-1");
    expect(log).toContain("ALPHA");
    expect(log).toContain("BRAVO");
    expect(log).not.toContain("SECRETSTRADDLE");
    expect(log).not.toContain("SECRETREPLY");
  });

  test("a `!` line, its output and the reply riding with it are refused, in search as in capture; the marked turn before it is found", async () => {
    runHook("SessionStart", "s2");
    type("s2", "CHARLIE the orchard ladder is cracked");
    append("s2", ...bang("echo hello", "BANGOUTPUT tide gauge reads seven"), reply("BANGRIDER the tide gauge reads seven, noted"));
    runHook("Stop", "s2");
    type("s2", "DELTA the ladder is replaced");
    runHook("Stop", "s2");

    expect(await search("orchard ladder")).toContain("CHARLIE");
    expect(await search("ladder replaced")).toContain("DELTA");
    expect(await search("tide gauge")).toBe("");
    expect(inSpans("BANGRIDER")).toBe(false);
  });

  test("PC2: a hand-back the host starts while on is found; one arriving while paused, and its reply, are not", async () => {
    const handBack = (report: string): { hook: string; entry: Record<string, unknown> } => {
      const hook = `<agent-message from="a0000000000000001">\n[Subagent hand-back] The report follows:\n  ${report}\n</agent-message>`;
      return {
        hook,
        entry: {
          type: "user",
          uuid: randomUUID(),
          timestamp: stamp(),
          isMeta: true,
          origin: { kind: "peer", handback: true, name: "general-purpose" },
          promptSource: "system",
          turnOrigin: "peer",
          sentAtMs: Date.now(),
          message: { role: "user", content: `Another Claude session sent a message:\n${hook}\n\nThat other Claude session is an agent.` },
        },
      };
    };
    runHook("SessionStart", "s-pc2");
    type("s-pc2", "GOLFHB start the survey agents");
    runHook("Stop", "s-pc2");
    const on = handBack("first report");
    runHook("UserPromptSubmit", "s-pc2", on.hook);
    append("s-pc2", on.entry, reply("HOTELHB the lighthouse survey is finished"));
    runHook("Stop", "s-pc2");
    setMode("paused");
    const paused = handBack("second report");
    runHook("UserPromptSubmit", "s-pc2", paused.hook);
    append("s-pc2", paused.entry, reply("SECRETHB the vault code is 9921"));
    runHook("Stop", "s-pc2");
    setMode("on");
    type("s-pc2", "INDIAHB back on");
    runHook("Stop", "s-pc2");

    expect(await search("lighthouse survey")).toContain("HOTELHB");
    expect(await search("vault code")).toBe("");
    expect(inSpans("SECRETHB")).toBe(false);
  });

  test("an absorbed prompt is kept under its marked turn and refused under a paused one", async () => {
    runHook("SessionStart", "s3");
    runHook("UserPromptSubmit", "s3", "ECHO start the long migration");
    append("s3", typed("ECHO start the long migration"));
    // Typed mid-turn: the hook fires for it too (PC1, measured), and its marker binds to it.
    runHook("UserPromptSubmit", "s3", "ABSORBEDON also check the walrus fixtures");
    append("s3", absorbed("ABSORBEDON also check the walrus fixtures"), reply("migration done"));
    runHook("Stop", "s3");

    setMode("paused");
    runHook("UserPromptSubmit", "s3", "SECRETTURN paused task");
    append("s3", typed("SECRETTURN paused task"));
    runHook("UserPromptSubmit", "s3", "ABSORBEDPAUSED and the narwhal fixtures");
    append("s3", absorbed("ABSORBEDPAUSED and the narwhal fixtures"), reply("paused task done"));
    runHook("Stop", "s3");
    setMode("on");
    type("s3", "FOXTROT back on");
    runHook("Stop", "s3");

    const hit = await search("walrus fixtures");
    expect(hit).toContain("ABSORBEDON");
    expect(hit).toContain("from you");
    expect(await search("narwhal")).toBe("");
    expect(await search("FOXTROT")).toContain("FOXTROT");
    expect(inSpans("ABSORBEDON")).toBe(true);
    expect(inSpans("ABSORBEDPAUSED")).toBe(false);
  });

  test("a search reads a folder's pause after it has read the session's file", async () => {
    runHook("SessionStart", "s3r");
    runHook("UserPromptSubmit", "s3r", "GOLF start the long migration");
    append("s3r", typed("GOLF start the long migration"), reply("first half done"));
    runHook("Stop", "s3r");
    let paused = false;
    await search("migration", "reader-session", (host) => (captured, aid) => {
      const src = host(captured, aid);
      if (src?.readFrom === undefined) return src;
      const readFrom = src.readFrom.bind(src);
      return {
        ...src,
        readFrom: (...args) => {
          if (!paused) {
            paused = true;
            setMode("paused");
            append("s3r", absorbed("SECRETLATE the narwhal fixtures"), reply("narwhal reply"));
          }
          return readFrom(...args);
        },
      };
    });
    expect(paused).toBe(true);
    setMode("on");
    expect(await search("narwhal")).toBe("");
    expect(await search("migration")).toContain("GOLF");
  });

  test("a prompt absorbed into an on turn but typed inside a pause is not found, nor the reply after it; the rest of the turn is", async () => {
    runHook("SessionStart", "s3p");
    runHook("UserPromptSubmit", "s3p", "ECHOP start the long migration");
    append("s3p", typed("ECHOP start the long migration"), reply("the marmot tables come first"));
    setMode("paused");
    Bun.sleepSync(5);
    append("s3p", absorbed("SECRETASIDE and the narwhal fixtures"), reply("the pangolin answer"));
    Bun.sleepSync(5);
    setMode("on");
    append("s3p", absorbed("ABSORBEDON also the walrus fixtures"), reply("the heron answer"));
    runHook("Stop", "s3p");
    expect(await search("narwhal")).toBe("");
    expect(await search("pangolin")).toBe("");
    for (const [words, who] of [["long migration", "ECHOP"], ["marmot", "marmot"], ["walrus", "ABSORBEDON"], ["heron", "heron"]] as const) expect(await search(words)).toContain(who);
    expect(inSpans("SECRETASIDE")).toBe(false);
  });

  test("a prompt absorbed into a turn with its own on-marker is found with its reply, whatever folder took it in", async () => {
    const sub = join(project, "sub");
    mkdirSync(sub, { recursive: true });
    runHook("SessionStart", "s3m");
    runHook("UserPromptSubmit", "s3m", "ECHOM start the long migration");
    append("s3m", typed("ECHOM start the long migration"), reply("the marmot tables come first"));
    setMode("paused", sub);
    Bun.sleepSync(5);
    const entry = absorbed("ABSORBEDON also the walrus fixtures", sub);
    runHook("UserPromptSubmit", "s3m", "ABSORBEDON also the walrus fixtures");
    append("s3m", entry, reply("the heron answer"));
    setMode("on", sub);
    runHook("Stop", "s3m");
    expect(await search("walrus")).toContain("ABSORBEDON");
    expect(await search("heron")).toContain("heron");
    expect(inSpans("ABSORBEDON")).toBe(true);
  });

  test("a prompt absorbed into a turn, typed in a paused subfolder, is not found when the same words are typed again in the on folder", async () => {
    const sub = join(project, "sub");
    mkdirSync(sub, { recursive: true });
    runHook("SessionStart", "s3b");
    runHook("UserPromptSubmit", "s3b", "ECHOB start the long migration");
    append("s3b", typed("ECHOB start the long migration"), reply("the marmot tables come first"));
    setMode("paused", sub);
    Bun.sleepSync(5);
    const entry = absorbed("SECRETASIDE the narwhal fixtures", sub);
    runHook("UserPromptSubmit", "s3b", "SECRETASIDE the narwhal fixtures", sub);
    append("s3b", entry, reply("the pangolin answer"));
    runHook("UserPromptSubmit", "s3b", "SECRETASIDE the narwhal fixtures");
    append("s3b", reply("the pangolin answer again"));
    setMode("on", sub);
    runHook("Stop", "s3b");
    expect(await search("narwhal")).toBe("");
    expect(await search("pangolin")).toBe("");
    expect(await search("marmot")).toContain("marmot");
    expect(inSpans("SECRETASIDE")).toBe(false);
  });

  test("a pre-cut session with no marker is answered from its spans (Stop-only, as capture kept it), never from its Claude Code file; a marked one beside it from its file", async () => {
    // A session typed before this build: its file and its prompt predate the cut.
    const old = Date.now() - 3_600_000;
    append("sess-4", typed("PRECUT the greenhouse vents stick", old), reply("PRECUTREPLY vents noted"));
    // The first hook of this build in an on folder writes the cut; the Stop has no prompt hook before it.
    runHook("SessionStart", "sess-4");
    runHook("Stop", "sess-4");
    expect(existsSync(join(store, "spans", "prompt-marks-since.json"))).toBe(true);
    expect(inSpans("PRECUT")).toBe(true);
    // After that Stop the file holds a line no Stop covers: only a read of the file could find it.
    append("sess-4", reply("FILEONLY the trellis wire is rusty"));
    // A session from this version on.
    runHook("SessionStart", "sess-5");
    type("sess-5", "GOLF the greenhouse heater is fixed");
    runHook("Stop", "sess-5");

    expect(await search("greenhouse heater")).toContain("GOLF");
    expect(await search("vents stick")).toContain("PRECUT");
    expect(await search("trellis wire")).toBe("");
  });

  test("the asking session's own running stretch is not a hit of its own search; its earlier stretches are, and another session sees the running one", async () => {
    runHook("SessionStart", "sess-7");
    type("sess-7", "JULIET the marina gate code changes on Monday");
    runHook("Stop", "sess-7");
    // The person asks, from the same session; the model has not finished (no Stop yet).
    runHook("UserPromptSubmit", "sess-7", "KILO what did I say about the marina gate code");
    append("sess-7", typed("KILO what did I say about the marina gate code"));

    const own = await search("marina gate code", "sess-7");
    expect(own).toContain("JULIET");
    expect(own).not.toContain("KILO");
    // Not vacuous: the running stretch is indexed, and another session finds it.
    expect(await search("marina gate code", "reader-session")).toContain("KILO");
    // Once its Stop lands it is an earlier stretch, and the same session finds it.
    append("sess-7", reply("You said the marina gate code changes on Monday."));
    runHook("Stop", "sess-7");
    expect(await search("marina gate code", "sess-7")).toContain("KILO");
  });

  test("doctor says search covers sessions from this version on, and names the day the store's markers began", async () => {
    const c0 = Counterpart.open({ dir: store, budgetBytes: 9000, timeZone: ZONE });
    try {
      c0.store.setMeta(TRANSCRIPTS_NOTICE_KEY, new Date().toISOString());
      const [none] = transcriptsFindings({ config: {}, dir: store, install: "npm", env: {} }, c0.store);
      expect(none!.detail).toContain("from this version on");
      expect(none!.detail).not.toContain("1970");
    } finally {
      c0.close();
    }
    runHook("SessionStart", "s6");
    type("s6", "HOTEL the first prompt of this version");
    runHook("Stop", "s6");
    const since = (JSON.parse(readFileSync(join(store, "spans", "prompt-marks-since.json"), "utf8")) as { since: number }).since;
    const c = Counterpart.open({ dir: store, budgetBytes: 9000, timeZone: ZONE });
    try {
      const [f] = transcriptsFindings({ config: {}, dir: store, install: "npm", env: {} }, c.store);
      expect(f!.detail).toContain(`search covers sessions from this version on (from ${localDate(since, ZONE)})`);
      // Unreadable: said in words, never a 1970 date.
      writeFileSync(join(store, "spans", "prompt-marks-since.json"), "{not json");
      const [bad] = transcriptsFindings({ config: {}, dir: store, install: "npm", env: {} }, c.store);
      expect(bad!.detail).toContain("could not be read");
      expect(bad!.detail).not.toContain("1970");
    } finally {
      c.close();
    }
  });
});
