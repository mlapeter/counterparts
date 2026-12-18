/**
 * A FAILED NIGHT CHILD SAYS WHY (2026-10-27, R4).
 *
 * Night run nrn_8f332b7d176d failed with every child exiting 1 in a few
 * seconds, and its row said only "claude exited with an error (exit 1)": the
 * children keep no transcript, and nothing the host said was kept. Now the
 * failing child's own line — its `stream-json` error result, else its last
 * STDERR line — lands on the row's `detail`, on its child's line, on the
 * event, in the words, and in doctor; scrubbed of anything token- or
 * key-shaped. A line that reads as a lost sign-in (the 10-27 cause: an
 * account switched mid-run) ends the run `could-not-start` / `signed-out`, so
 * the next session's existing fallback line says so and asks.
 *
 * Through the real night runner and the real starter, with a stand-in
 * `claude` (a shell script) as the command; one case through `bin/nightly.ts`
 * with the stand-in first on PATH. The result line is the one 2.1.311 wrote
 * with no sign-in (measured 10-27). Hermetic: a fresh temp store per test.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

import { childErrorText, childFailure, oneLine, scrubSecrets, signedOutShaped } from "../src/adapters/claude-code/child-error.js";
import { startChild } from "../src/adapters/claude-code/child.js";
import type { ChildPlan } from "../src/adapters/claude-code/child.js";
import { nightRunFindings } from "../src/adapters/claude-code/doctor.js";
import type { DoctorInput } from "../src/adapters/claude-code/doctor.js";
import { catchUpOf, catchUpWords } from "../src/adapters/claude-code/night-catch-up.js";
import { openNightCounterpart, runNight } from "../src/adapters/claude-code/night-run.js";
import type { AdapterConfig } from "../src/adapters/config.js";
import { recordSession } from "../src/adapters/sessions.js";
import { SCOPE_ENV, SESSION_ENV } from "../src/adapters/spawn.js";
import { openServer } from "../src/adapters/mcp/index.js";
import { Counterpart, NIGHT_WRITE_UP_EVENT } from "../src/core/counterpart.js";
import type { CounterpartEvent } from "../src/core/counterpart.js";
import { NIGHT_RUN_EVENT, nightRunWords } from "../src/core/dream/index.js";
import type { PutInput } from "../src/core/store/index.js";
import { TUNABLES as SCHEMAS_TUNABLES } from "../src/core/schemas/index.js";

let root: string;
let dir: string;
let bin: string;
const closers: { close(): void }[] = [];

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-night-error-"));
  dir = join(root, "store");
  bin = join(root, "bin");
  mkdirSync(dir);
  mkdirSync(bin);
  (SCHEMAS_TUNABLES as { TAGS_NIGHT: boolean }).TAGS_NIGHT = false;
});

afterEach(() => {
  (SCHEMAS_TUNABLES as { TAGS_NIGHT: boolean }).TAGS_NIGHT = true;
  for (const c of closers.splice(0)) {
    try {
      c.close();
    } catch {
      /* already closed */
    }
  }
  rmSync(root, { recursive: true, force: true });
});

const config = (over: Partial<AdapterConfig> = {}): AdapterConfig => ({ dataDir: dir, identity: { name: "Mike" }, injectionBudgetBytes: 20_000, ...over });

/** What `claude -p --output-format stream-json --verbose` wrote on 2.1.311 with no sign-in (trimmed). */
const NOT_LOGGED_IN = [
  JSON.stringify({ type: "system", subtype: "init", session_id: "9cd7b3c1-1763-4a0d-b8a2-4bcdbde57e83", tools: [], mcp_servers: [] }),
  JSON.stringify({ type: "assistant", message: { model: "<synthetic>", role: "assistant", content: [{ type: "text", text: "Not logged in · Please run /login" }], usage: { input_tokens: 0, output_tokens: 0 } } }),
  JSON.stringify({
    type: "result",
    subtype: "success",
    is_error: true,
    api_error_status: null,
    terminal_reason: "api_error",
    result: "Not logged in · Please run /login",
    num_turns: 1,
    duration_ms: 60,
    total_cost_usd: 0,
    usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
  }),
];

const KEY = "sk-ant-api03-Zx9Qw8Er7Ty6Ui5Op4As3Df2Gh1Jk0LzXcVbNm";
const JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.c2lnbmF0dXJlMTIzNDU2";

/** A stand-in `claude`: reads its prompt, records how often it ran, then runs `body`. */
function stub(body: string[], name = "claude"): string {
  const path = join(bin, name);
  writeFileSync(path, ["#!/bin/sh", "cat > /dev/null", `echo run >> ${JSON.stringify(join(bin, "runs"))}`, ...body].join("\n"), "utf8");
  chmodSync(path, 0o755);
  return path;
}

/** Print each line on STDOUT, shell-quoted. */
const printLines = (lines: readonly string[]): string[] => lines.map((l) => `printf '%s\\n' '${l.replace(/'/g, "'\\''")}'`);

function mem(c: Counterpart, body: string, over: Partial<PutInput> = {}): string {
  const day = c.store.livedDay();
  return c.store.put({ type: "memory", kind: "fact", body, salience: { relevance: 0.6, emotional: 0.3, predictive: 0.6 }, physics: { birthDay: day, lastUsedDay: day }, ...over });
}

/** Lived days behind the store and four new memories: the dream is due. Returns the store's today. */
function lived(): string {
  const c = openNightCounterpart(config());
  try {
    c.store.advanceClock("2026-09-10");
    for (let d = 11; d <= 20; d += 1) c.store.advanceClock(`2026-09-${String(d)}`);
    mem(c, "The migration step must run before the container boots, or it boots empty.");
    mem(c, "Run the migration before starting the container, otherwise the container starts empty.");
    mem(c, "Mike likes to talk decisions through out loud before he commits to one.", { kind: "person" });
    mem(c, "I say what I do not know before I guess.", { kind: "self" });
    return c.store.today();
  } finally {
    c.close();
  }
}

function nightOf(command: string, events: CounterpartEvent[], over: Partial<Parameters<typeof runNight>[0]> = {}): Parameters<typeof runNight>[0] {
  const cfg = over.config ?? config();
  return {
    open: () => openNightCounterpart(cfg, (e) => events.push(e)),
    config: cfg,
    run: "nrn_r4",
    session: "s1",
    scope: root,
    kind: { kind: "night" },
    baseEnv: { PATH: "/usr/bin:/bin" },
    command,
    onEvent: (e) => events.push(e),
    ...over,
  };
}

function opened(): Counterpart {
  const c = openNightCounterpart(config());
  closers.push(c);
  return c;
}

/** The newest night-run event row's payload. */
function nightEvent(c: Counterpart): Record<string, unknown> {
  const row = c.store.eventLog({ name: NIGHT_RUN_EVENT, order: "desc", limit: 1 })[0];
  return JSON.parse(row?.payload ?? "{}") as Record<string, unknown>;
}

function runs(): number {
  try {
    return readFileSync(join(bin, "runs"), "utf8").trim().split("\n").length;
  } catch {
    return 0;
  }
}

// ═══════════════════════════════════════════════════════════════════════════

describe("the line itself: read from what the child said, one line, bounded, scrubbed", () => {
  test("an error result wins; a successful last result says nothing; else the last STDERR line; nothing for exit 0 or a watchdog", () => {
    expect(childErrorText({ code: 1, timedOut: false, output: NOT_LOGGED_IN.join("\n") })).toBe("api_error: Not logged in · Please run /login");
    const ok = JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "Here is what I remembered about Mike's day." });
    // A successful result's text is prose, never read: its STDERR is.
    expect(childErrorText({ code: 1, timedOut: false, output: ok, stderr: "boom\n" })).toBe("boom");
    expect(childErrorText({ code: 1, timedOut: false, output: ok })).toBeNull();
    expect(childErrorText({ code: 1, timedOut: false, stderr: "a warning\nerror: unknown option '--tools'\n\n" })).toBe("error: unknown option '--tools'");
    expect(childErrorText({ code: 0, timedOut: false, stderr: "error: x" })).toBeNull();
    expect(childErrorText({ code: null, timedOut: true, stderr: "error: x" })).toBeNull();
    expect(childErrorText({ code: 1, timedOut: false })).toBeNull();
    const status = JSON.stringify({ type: "result", subtype: "error_during_execution", is_error: true, api_error_status: 529, result: "Overloaded" });
    expect(childErrorText({ code: 1, timedOut: false, output: status })).toBe("error_during_execution 529: Overloaded");
  });

  test("scrubbed by shape, not by name: keys, tokens, labelled values and long digit-bearing runs; words and short numbers stay", () => {
    const line = scrubSecrets(`API Error: 401 invalid x-api-key ${KEY} Authorization: Bearer ${JWT} token=abcd1234wxyz password: hunter22 request req_011CUabcdefGHIJ123456789`);
    expect(line).not.toContain(KEY);
    expect(line).not.toContain(JWT);
    expect(line).not.toContain("abcd1234wxyz");
    expect(line).not.toContain("hunter22");
    expect(line).not.toContain("req_011CUabcdefGHIJ123456789");
    expect(line).toContain("API Error: 401 invalid x-api-key");
    expect(scrubSecrets("Not logged in · Please run /login")).toBe("Not logged in · Please run /login");
    expect(scrubSecrets("Invalid API key provided")).toBe("Invalid API key provided");
    const long = oneLine(`first\nsecond\t\u001b[31mred\u001b[0m ${"word ".repeat(200)}`);
    expect(long.length).toBeLessThanOrEqual(300);
    expect(long).not.toContain("\n");
    expect(long.startsWith("first second red word")).toBe(true);
  });

  test("a lost sign-in, loosely — but not a bare 401 or a bare OAuth (review of #656)", () => {
    for (const s of ["api_error: Not logged in · Please run /login", "API Error: 401 Unauthorized", "authentication_error: invalid x-api-key", "Invalid API key · Please run /login", "OAuth token has expired", "error: token revoked"]) expect(signedOutShaped(s)).toBe(true);
    for (const s of ["error: unknown option '--tools'", "Overloaded", "exit 1", "error_max_turns", null, "the memory text mentions the OAuth flow", "retry after 401 seconds", "error: 401 rows were read"]) expect(signedOutShaped(s)).toBe(false);
  });

  test("signed out is read only from the host's own words: an api_error result, a 401 status, or STDERR — never another result's text (review of #656)", () => {
    const api = childFailure({ code: 1, timedOut: false, output: NOT_LOGGED_IN.join("\n") });
    expect(api).toEqual({ line: "api_error: Not logged in · Please run /login", signedOut: true });
    const status = childFailure({ code: 1, timedOut: false, output: JSON.stringify({ type: "result", subtype: "error_during_execution", is_error: true, api_error_status: 401, result: "Request failed" }) });
    expect(status?.signedOut).toBe(true);
    // A result that is not the host's API error: its text may be the model's — never read, never signed out.
    const prose = JSON.stringify({ type: "result", subtype: "error_max_turns", is_error: true, result: "Mike said he was not logged in at the clinic; I remembered the OAuth flow he set up." });
    const turns = childFailure({ code: 1, timedOut: false, output: prose, stderr: "warn: slow\nError: Reached max turns (40)\n" });
    expect(turns).toEqual({ line: "error_max_turns — Error: Reached max turns (40)", signedOut: false });
    expect(childFailure({ code: 1, timedOut: false, output: prose })).toEqual({ line: "error_max_turns", signedOut: false });
    // An api_error whose words are not a sign-in.
    expect(childFailure({ code: 1, timedOut: false, output: JSON.stringify({ type: "result", subtype: "success", is_error: true, terminal_reason: "api_error", result: "API Error: 529 Overloaded" }) })).toEqual({ line: "api_error: API Error: 529 Overloaded", signedOut: false });
    // STDERR alone: its words decide.
    expect(childFailure({ code: 1, timedOut: false, stderr: "Error: Invalid API key · Please run /login\n" })?.signedOut).toBe(true);
    expect(childFailure({ code: 1, timedOut: false, stderr: "retry after 401 seconds\n" })?.signedOut).toBe(false);
  });

  test("STDERR: the last line that reads as an error, else the last; OSC and ANSI out; home paths to ~", () => {
    expect(childErrorText({ code: 1, timedOut: false, stderr: "Error: permission denied for the hook\nbye\n" })).toBe("Error: permission denied for the hook");
    expect(childErrorText({ code: 1, timedOut: false, stderr: "starting\nbye\n" })).toBe("bye");
    const osc = "\u001b]0;claude — title\u0007\u001b]8;;https://example.com\u001b\\link\u001b]8;;\u001b\\ \u001b[31merror: failed at /Users/someone/proj/x.ts\u001b[0m";
    const line = childErrorText({ code: 1, timedOut: false, stderr: osc });
    expect(line).toBe("link error: failed at ~/proj/x.ts");
    expect(childErrorText({ code: 1, timedOut: false, stderr: `error: cannot read ${homedir()}/.claude/settings.json` })).toBe("error: cannot read ~/.claude/settings.json");
    expect(childErrorText({ code: 1, timedOut: false, stderr: "error: cannot read /home/alice/notes" })).toBe("error: cannot read ~/notes");
  });

  test("STDERR: a deny rule the host does not know, and its warnings, are never why (board card #215)", () => {
    // Measured on 2.1.322: STDERR held only these while the reason went to STDOUT.
    const unknown = 'Permission deny rule "REPL" matches no known tool — check for typos.';
    const warn = "⚠ claude.ai connectors are disabled because ANTHROPIC_API_KEY or another auth source is set";
    const ends = "Warning: this sign-in ends between 2026-12-25 and 2026-12-28 (in 7 days at the earliest).";
    expect(childErrorText({ code: 1, timedOut: false, stderr: `${unknown}\nrequest failed: ECONNRESET\n${warn}\n` })).toBe("request failed: ECONNRESET");
    expect(childErrorText({ code: 1, timedOut: false, stderr: `${unknown}\nstarting\n${ends}\n` })).toBe("starting");
    // Nothing but warnings: said as what it is, not as the reason.
    expect(childErrorText({ code: 1, timedOut: false, stderr: `${unknown}\n` })).toBe(`no reason given (only a warning: ${unknown})`);
    expect(childFailure({ code: 1, timedOut: false, stderr: `${ends}\n` })?.signedOut).toBe(false);
    // Beside an error result's own label, a warning adds nothing.
    const maxTurns = JSON.stringify({ type: "result", subtype: "error_max_turns", is_error: true, result: "the model's words" });
    expect(childErrorText({ code: 1, timedOut: false, output: maxTurns, stderr: `${unknown}\n${warn}\n` })).toBe("error_max_turns");
    // The host's own result still wins over any of it.
    const result = JSON.stringify({ type: "result", subtype: "success", is_error: true, terminal_reason: "api_error", api_error_status: 401, result: "Invalid API key · Fix external API key" });
    expect(childFailure({ code: 1, timedOut: false, output: result, stderr: `${unknown}\n${warn}\n` })).toEqual({ line: "api_error 401: Invalid API key · Fix external API key", signedOut: true });
  });

  test("scrubbed: JSON and quoted values, labels with no separator, Basic auth, every cookie, pw=, and digitless prefixed keys (review of #656)", () => {
    const cases: [string, string][] = [
      ['{"token":"v1secretvalue"}', "v1secretvalue"],
      ['{"access_token": "abcDEFghi"}', "abcDEFghi"],
      ['{"password":"hunter22"}', "hunter22"],
      ["{'api_key': 'quotedsecret'}", "quotedsecret"],
      ["x-api-key abc123def456", "abc123def456"],
      ["api key abc123def456", "abc123def456"],
      ["authorization=Basic dXNlcjpwYXNz", "dXNlcjpwYXNz"],
      ["Authorization: Basic dXNlcjpwYXNz", "Basic"],
      ["cookie: sid=abc; theme=dark; csrf=xyz", "theme=dark"],
      ["cookie: sid=abc; theme=dark; csrf=xyz", "csrf=xyz"],
      ["login pw=opensesame", "opensesame"],
      ["ghp_abcdefghijklmnopqrstuvwxyzABCD", "ghp_abcdefghijklmnopqrstuvwxyzABCD"],
      ["xoxb-abcdefghij-klmnopqrst", "xoxb-abcdefghij-klmnopqrst"],
      ["AKIAABCDEFGHIJKLMNOP", "AKIAABCDEFGHIJKLMNOP"],
    ];
    for (const [text, secret] of cases) {
      const out = scrubSecrets(text);
      expect(out, text).not.toContain(secret);
      expect(out, text).toContain("[redacted]");
    }
    // Words stay words.
    expect(scrubSecrets("Invalid API key provided")).toBe("Invalid API key provided");
    expect(scrubSecrets("Invalid API key · Please run /login")).toBe("Invalid API key · Please run /login");
  });

  test("the real starter keeps the tail of STDERR, every child", async () => {
    const plan: ChildPlan = { command: stub(["echo one >&2", "echo 'two: the last' >&2", "exit 3"]), args: [], stdin: "x", env: { PATH: "/usr/bin:/bin" }, timeoutMs: 10_000 };
    const r = await startChild(plan);
    expect(r.code).toBe(3);
    expect(r.stderr).toContain("two: the last");
    expect(childErrorText(r)).toBe("two: the last");
  });
});

describe("through the real night runner, a stand-in claude", () => {
  test("a child that prints a stream-json error result (signed out) and exits 1: `signed-out`, said on the row, each child, the event, the words, doctor and the next session's line", async () => {
    const today = lived();
    const events: CounterpartEvent[] = [];
    const out = await runNight(nightOf(stub([...printLines(NOT_LOGGED_IN), "exit 1"]), events, { date: today }));
    expect(out).toMatchObject({ state: "could-not-start", reason: "signed-out", code: 1, detail: "api_error: Not logged in · Please run /login" });
    // Each child that ran says it; the reflection was not started after a quick exit.
    const dream = out.children?.find((ch) => ch.child === "dream");
    expect(dream?.detail).toBe("api_error: Not logged in · Please run /login");
    expect(out.children?.find((ch) => ch.child === "reflection")?.skipped).toBe("quick-exit");
    expect(nightRunWords(out)).toBe("Claude Code was signed out: api_error: Not logged in · Please run /login");
    const c = opened();
    expect(c.dreams.nightRun()).toMatchObject({ reason: "signed-out", detail: "api_error: Not logged in · Please run /login" });
    expect(c.dreams.nightRun()?.children?.find((ch) => ch.child === "dream")?.detail).toBe("api_error: Not logged in · Please run /login");
    const ev = nightEvent(c);
    expect(ev).toMatchObject({ state: "could-not-start", reason: "signed-out", detail: "api_error: Not logged in · Please run /login" });
    expect((ev["childDetails"] as Record<string, string>)["dream"]).toBe("api_error: Not logged in · Please run /login");
    const f = nightRunFindings({ today, config: config() } as unknown as DoctorInput, c.store)[0];
    expect(f?.detail).toContain("could not start");
    expect(f?.detail).toContain("Claude Code was signed out: api_error: Not logged in");
    expect(f?.fix).toContain("signed in");
    // THE NEXT SESSION'S LINE, the existing fallback: says it, and asks.
    expect(c.dreams.setSetting("auto", { by: "owner" }).ok).toBe(true);
    const offer = c.dreams.offer({ at: today, session: "s2" });
    expect(offer?.headless).toBe(false);
    expect(offer?.notice).toContain("I couldn't start dreaming on my own: Claude Code was signed out");
    expect(offer?.notice).toContain('Say "dream" to do it here.');
  });

  test("a child that only writes STDERR and exits 1: its last line, through the plain retry, on a `quick-exit` row", async () => {
    const events: CounterpartEvent[] = [];
    const out = await runNight(nightOf(stub(["echo 'warming up' >&2", "echo \"error: unknown option '--no-session-persistence'\" >&2", "exit 1"]), events, { date: lived() }));
    // Nothing on STDOUT and a quick exit: the child was retried plain once, and that one said the same.
    expect(runs()).toBe(2);
    expect(out).toMatchObject({ state: "could-not-start", reason: "quick-exit", code: 1, detail: "error: unknown option '--no-session-persistence'" });
    expect(nightRunWords(out)).toContain("claude stopped straight away (exit 1): error: unknown option '--no-session-persistence' — is it logged in?");
    expect(nightEvent(opened())["detail"]).toBe("error: unknown option '--no-session-persistence'");
  });

  test("a child that prints a secret-shaped string: scrubbed before the row, the event and the process log", async () => {
    const events: CounterpartEvent[] = [];
    const said = JSON.stringify({ type: "result", subtype: "success", is_error: true, api_error_status: 401, result: `API Error: 401 {"error":{"type":"authentication_error","message":"invalid x-api-key ${KEY}"}} Authorization: Bearer ${JWT}` });
    const out = await runNight(nightOf(stub([...printLines([said]), `echo 'auth header Bearer ${JWT} key=${KEY}' >&2`, "exit 1"]), events, { date: lived() }));
    expect(out.reason).toBe("signed-out");
    expect(out.detail).toContain("error 401: API Error: 401");
    expect(out.detail).toContain("[redacted]");
    const c = opened();
    expect(c.store.getMeta("dream.night") ?? "").toContain("[redacted]");
    // The process log saw the run (it carries its state and reason, not the line).
    expect(events.some((e) => e.name === NIGHT_RUN_EVENT)).toBe(true);
    expect(JSON.parse(c.store.eventLog({ name: NIGHT_RUN_EVENT, order: "desc", limit: 1 })[0]?.payload ?? "{}").detail).toContain("[redacted]");
    const everywhere = [JSON.stringify(out), c.store.getMeta("dream.night") ?? "", ...c.store.eventLog({ limit: 200 }).map((r) => r.payload ?? ""), JSON.stringify(events)].join("\n");
    expect(everywhere).toContain("[redacted]");
    expect(everywhere).not.toContain(KEY);
    expect(everywhere).not.toContain(JWT);
    expect(everywhere).not.toContain("Zx9Qw8Er7Ty6");
  });

  test("end to end through bin/nightly.ts, the stand-in first on PATH: the row says signed out", () => {
    lived();
    stub([...printLines(NOT_LOGGED_IN), "exit 1"]);
    const configPath = join(root, "claude-code.json");
    writeFileSync(configPath, JSON.stringify({ dataDir: dir, owner: true, identity: { name: "Mike" } }), "utf8");
    const nightly = join(import.meta.dir, "..", "src", "adapters", "claude-code", "bin", "nightly.ts");
    const proc = Bun.spawnSync([process.execPath, "run", nightly], {
      env: {
        PATH: `${bin}:/usr/bin:/bin`,
        HOME: root,
        COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1",
        COUNTERPARTS_CONFIG: configPath,
        COUNTERPARTS_DATA_DIR: dir,
        COUNTERPARTS_SESSION: "s1",
        COUNTERPARTS_SCOPE: root,
        COUNTERPARTS_NIGHT_RUN: "nrn_r4e2e",
        COUNTERPARTS_NIGHT_KIND: "night",
      },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(proc.exitCode).toBe(0);
    expect(opened().dreams.nightRun()).toMatchObject({ run: "nrn_r4e2e", state: "could-not-start", reason: "signed-out", detail: "api_error: Not logged in · Please run /login" });
  }, 30_000);
});

describe("signed out only when nothing began (review of #656)", () => {
  test("a dream child that began a dream, then lost its sign-in: not `signed-out` — the line is kept, and the next session resumes rather than asks", async () => {
    const today = lived();
    const events: CounterpartEvent[] = [];
    const out = await runNight(
      nightOf("claude", events, {
        date: today,
        // The real seat and child reader; the child itself begins a dream in the store, then fails signed out.
        start: async () => {
          const c = openNightCounterpart(config());
          try {
            const d = c.dreams.begin({ session: "s1" });
            if (!d.ok) throw new Error(d.reason);
          } finally {
            c.close();
          }
          return { code: 1, timedOut: false, error: null, output: NOT_LOGGED_IN.join("\n") };
        },
      }),
    );
    expect(out.reason).not.toBe("signed-out");
    expect(out).toMatchObject({ state: "failed", reason: "exit", code: 1, detail: "api_error: Not logged in · Please run /login" });
    const c = opened();
    expect(c.dreams.setSetting("auto", { by: "owner" }).ok).toBe(true);
    expect(c.dreams.offer({ at: today, session: "s2" })?.notice ?? "").not.toContain("signed out");
  });
});

describe("the write-up runner, failing mid-batch", () => {
  const HOUR = 3_600_000;

  /** A session that talked yesterday in `scope` and ended: owed a write-up. */
  function owed(id: string, scope: string): void {
    const d = new Date();
    let at = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - 14 * HOUR;
    const c = Counterpart.open({ dir, now: () => at });
    try {
      recordSession(dir, { sessionId: id, scope, phase: "start", at });
      const turns: { role: "user" | "assistant"; text: string }[] = [];
      for (let i = 0; i < 6; i++) {
        at += 8 * 60_000;
        turns.push({ role: "user", text: `${id} #${String(i)}: the relief valve on loop ${String(i)} is seated before the pump runs, or the loop loses pressure.` });
        turns.push({ role: "assistant", text: `(${id} #${String(i)}) Understood — seat the valve on loop ${String(i)} first.` });
        c.captureSpans({ session: id, scope, turns: [...turns] });
      }
      c.boundary({ session: id, scope, kind: "stop" });
      c.boundary({ session: id, scope, kind: "session-end" });
      recordSession(dir, { sessionId: id, scope, phase: "end", at: at + 1 });
    } finally {
      c.close();
    }
  }

  test("it writes one part through the door, then its real child exits 1 saying why on STDERR: the write-up row, its words, and the night's row carry the line", async () => {
    const proj = join(root, "proj");
    mkdirSync(proj);
    owed("old-1", proj);
    const failing = stub(["echo 'request failed: ECONNRESET token=abcd1234wxyz5678' >&2", "exit 1"], "claude-writeup");
    const events: CounterpartEvent[] = [];
    const out = await runNight(
      nightOf(failing, events, {
        kind: { kind: "night", dreamSkipped: "too-little-new" },
        // The batch's child: one part fetched and answered through the real door, as its tool would; then the real stand-in, which fails.
        startCatchUp: async (plan) => {
          const runner = plan.env[SESSION_ENV] as string;
          const s = openServer({ dir, session: runner, scope: plan.env[SCOPE_ENV] as string });
          try {
            const f = (await s.call("session_end", { session: runner, writeUp: "old-1" })).structuredContent;
            if (f["reason"] === "part") {
              await s.call("session_end", { session: runner, writeUp: "old-1", part: f["part"] as number, memories: [{ content: "Written up from old-1: the relief valve is seated before the pump runs.", kind: "fact" }] });
            }
          } finally {
            s.counterpart.close();
          }
          return await startChild(plan);
        },
      }),
    );
    const said = "request failed: ECONNRESET token=[redacted]";
    expect(out).toMatchObject({ state: "failed", reason: "exit", code: 1, detail: `catch-up: ${said}` });
    expect(nightRunWords(out)).toBe(`claude exited with an error (exit 1): catch-up: ${said}`);
    const c = opened();
    const row = catchUpOf(c.store, "nrn_r4");
    expect(row).toMatchObject({ state: "failed", code: 1, detail: said, batches: 1 });
    expect(catchUpWords(row as NonNullable<typeof row>)).toContain(`before it failed (${said})`);
    const payload = JSON.parse(c.store.eventLog({ name: NIGHT_WRITE_UP_EVENT, order: "desc", limit: 1 })[0]?.payload ?? "{}") as Record<string, unknown>;
    expect(payload["detail"]).toBe(said);
    expect(JSON.stringify(events)).not.toContain("abcd1234wxyz5678");
    expect(JSON.stringify(payload)).not.toContain("abcd1234wxyz5678");
  });

  /**
   * A stand-in for 2.1.322 (measured 12-18, board card #215): it has no `REPL`,
   * warns of the deny rule on STDERR, and writes why it failed to STDOUT — as
   * one `result` object under `--output-format json`, else as a bare line.
   */
  function host322(result: Record<string, unknown> | null, code: number, name: string): string {
    const text = result === null ? "" : String(result["result"]);
    return stub(
      [
        `echo 'Permission deny rule "REPL" matches no known tool — check for typos.' >&2`,
        ...(result === null
          ? []
          : [`case " $* " in *" --output-format json "*) printf '%s\\n' '${JSON.stringify(result).replace(/'/g, "'\\''")}' ;; *) printf '%s\\n' '${text}' ;; esac`]),
        `echo '⚠ claude.ai connectors are disabled because another auth source is set' >&2`,
        `exit ${String(code)}`,
      ],
      name,
    );
  }

  test("its real child warns of an unknown deny rule and fails signed out: the row says signed out, not the warning (board card #215)", async () => {
    const proj = join(root, "proj");
    mkdirSync(proj);
    owed("old-1", proj);
    const host = host322({ type: "result", subtype: "success", is_error: true, terminal_reason: "api_error", api_error_status: null, result: "Not logged in · Please run /login" }, 1, "claude-322");
    const events: CounterpartEvent[] = [];
    // The real seat, planner and starter: only the command is the stand-in.
    const out = await runNight(nightOf(host, events, { kind: { kind: "night", dreamSkipped: "too-little-new" } }));
    const said = "api_error: Not logged in · Please run /login";
    expect(out).toMatchObject({ state: "could-not-start", reason: "signed-out", code: 1, detail: `catch-up: ${said}` });
    const row = catchUpOf(opened().store, "nrn_r4");
    expect(row).toMatchObject({ state: "failed", code: 1, detail: said });
    expect(JSON.stringify(out)).not.toContain("matches no known tool");
  });

  test("its real child warns of an unknown deny rule and exits 0: the warning is no failure (board card #215)", async () => {
    const proj = join(root, "proj");
    mkdirSync(proj);
    owed("old-1", proj);
    const host = host322({ type: "result", subtype: "success", is_error: false, result: "done" }, 0, "claude-322-ok");
    const events: CounterpartEvent[] = [];
    const out = await runNight(nightOf(host, events, { kind: { kind: "night", dreamSkipped: "too-little-new" } }));
    expect(out.state).toBe("done");
    expect(out.detail ?? null).toBeNull();
  });
});
