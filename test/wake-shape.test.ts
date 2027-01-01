/**
 * THE WAKE'S SHAPE (WK2, 2026-10-30; `self.WAKE_SHAPE`): one composer, top-down,
 * behind a switch. Through the doors: the real session-start hook (`bin/hook.ts`,
 * a child process, on a store this test built), and the MCP recall handles and
 * the `wake` tool the wake's lines name.
 *
 * Hermetic (CLAUDE.md): a fresh temp data dir per test, removed afterwards. Every
 * word is invented placeholder prose.
 */
import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { run } from "../src/adapters/cli/commands.js";
import { CLAUDE_CODE_BUDGET_BYTES } from "../src/adapters/config.js";
import { CLAUDE_AI_HOST, DESKTOP_HOST } from "../src/adapters/hosts.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { setScope, writeScopes } from "../src/adapters/scopes.js";
import type { ScopeMode } from "../src/adapters/scopes.js";
import { ClaudeCodeAdapter } from "../src/adapters/claude-code/hooks.js";
import type { HookInput } from "../src/adapters/claude-code/hooks.js";
import { parseTranscript } from "../src/adapters/claude-code/transcript.js";
import type { ScopeVerdict } from "../src/adapters/scopes.js";
import { recordSession } from "../src/adapters/sessions.js";
import { Counterpart } from "../src/core/counterpart.js";
import { WAKE_SHAPE_KEY } from "../src/core/counterpart-wake-shape.js";
import { firstRealSentence, leadOf, seatOf, titleInLead, withoutLabel } from "../src/core/handoff/index.js";
import { WAKE_SHAPE_LIMITS as SHAPE } from "../src/core/self/tunables.js";
import { readSentinel } from "../src/core/self/index.js";
import { DATABASE_FILE } from "../src/core/store/index.js";
import { addDays, localDate } from "../src/core/time.js";

const BUDGET = CLAUDE_CODE_BUDGET_BYTES;
const MIN = 60_000;
const HOUR = 60 * MIN;
/**
 * An "updated" stamp as the wake says it: a day of the wake's own year short (MM-DD), a day of another year whole
 * (`counterpart-wake-shape.ts`, so a 13-month-old item never reads as last month's). These tests run on the real clock
 * with dates days back, so for the first days of a year those days are last year's: they asked for MM-DD and failed
 * from 2027-01-01 UTC (the stores here are opened in UTC, so in every zone of the suite at once).
 */
const stamped = (day: string, today: string): string => (day.slice(0, "YYYY".length) === today.slice(0, "YYYY".length) ? day.slice("YYYY-".length) : day);
/** The same, where the test does not know the day: short or whole. */
const STAMP = String.raw`(?:\d{4}-)?\d\d-\d\d`;
const OWN = "aaaa1111-0000-4000-8000-000000000001";
const OTHER = "bbbb2222-0000-4000-8000-000000000002";
const READER = "cccc3333-0000-4000-8000-000000000003";

let root: string;
let storeDir: string;
let conf: string;
let HERE: string;
let THERE: string;
let SHUT: string;
const open: { close(): void }[] = [];

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(existsSync("/tmp") ? "/tmp" : tmpdir(), "cp-shape-")));
  storeDir = join(root, "store");
  conf = join(root, "conf");
  HERE = join(root, "garden");
  THERE = join(root, "bakery");
  SHUT = join(root, "ledger");
  for (const d of [HERE, THERE, SHUT, conf]) mkdirSync(d, { recursive: true });
});

afterEach(() => {
  for (const c of open.splice(0)) {
    try {
      c.close();
    } catch {
      /* already closed */
    }
  }
  rmSync(root, { recursive: true, force: true });
});

const NOW = Date.now();

/** A brain on a clock the test moves, in UTC, the switch on unless told. */
function brain(opts: { on?: boolean } = {}): { c: Counterpart; at(t: number): void; today: string } {
  let clock = NOW;
  const c = Counterpart.open({ dir: storeDir, now: () => clock, timeZone: "UTC", budgetBytes: BUDGET });
  open.push(c);
  if (opts.on !== false) c.store.setMeta(WAKE_SHAPE_KEY, "on");
  return { c, at: (t) => void (clock = t), today: c.store.today() };
}

function memory(c: Counterpart, body: string, more: { title?: string; scope?: string; session?: string; status?: "planned" | "proposed" | "asked" | "done"; about?: string; eventDate?: string; learnedOn?: string; meta?: Record<string, unknown> } = {}): string {
  return c.store.put({
    type: "memory",
    kind: "fact",
    body,
    ...(more.title === undefined ? {} : { title: more.title }),
    ...(more.eventDate === undefined ? {} : { eventDate: more.eventDate }),
    ...(more.learnedOn === undefined ? {} : { learnedOn: more.learnedOn }),
    ...(more.meta === undefined ? {} : { meta: more.meta }),
    ...(more.status === undefined ? {} : { status: more.status }),
    about: (more.about ?? "work") as "work",
    salience: { relevance: 0.7, emotional: 0.3, predictive: 0.5 },
    origin: { session: more.session ?? OTHER, scope: more.scope ?? HERE },
  });
}

/** The host's scope file: every folder named here on or off. */
function scopes(modes: Readonly<Record<string, ScopeMode>>): void {
  let reg = null;
  for (const [dir, mode] of Object.entries(modes)) reg = setScope(reg, dir, mode, { at: "2026-09-22" });
  if (reg !== null) writeScopes(join(conf, "scopes.json"), reg);
}

/** The real hook, a child process, on the store as it stands. The wake block, and what the hook's row says. */
function hook(session = READER, budget = BUDGET, cwd = HERE): { wake: string; full: string; row: Record<string, unknown> } {
  const config = join(conf, "claude-code.json");
  writeFileSync(config, JSON.stringify({ dataDir: storeDir, injectionBudgetBytes: budget, timeZone: "UTC" }));
  if (!existsSync(join(conf, "scopes.json"))) scopes({ [HERE]: "on", [THERE]: "on" });
  const r = spawnSync(process.execPath, ["run", new URL("../src/adapters/claude-code/bin/hook.ts", import.meta.url).pathname], {
    encoding: "utf8",
    input: JSON.stringify({ session_id: session, hook_event_name: "SessionStart", source: "startup", cwd }),
    env: { ...process.env, COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1", COUNTERPARTS_DATA_DIR: storeDir, COUNTERPARTS_CONFIG: config, HOME: join(root, "home") },
  });
  expect(r.status).toBe(0);
  const full = r.stdout.startsWith("{") ? String((JSON.parse(r.stdout) as { hookSpecificOutput?: { additionalContext?: string } }).hookSpecificOutput?.additionalContext ?? "") : r.stdout;
  const at = full.indexOf("<!-- counterparts:wake ");
  const end = full.indexOf("\n", full.indexOf("<!-- counterparts:wake/end"));
  const wake = at < 0 ? full : full.slice(at, end < 0 ? undefined : end);
  const db = new Database(join(storeDir, DATABASE_FILE), { readonly: true });
  const row = db.query("select payload from events where name = 'adapter.wake.injected' order by seq desc limit 1").get() as { payload: string } | null;
  db.close();
  return { wake, full, row: row === null ? {} : (JSON.parse(row.payload) as Record<string, unknown>) };
}

/** The sections, by their first line. */
function section(wake: string, head: string): string {
  const parts = wake.split("\n\n");
  return parts.find((p) => p.startsWith(head)) ?? "";
}

/** An id printed twice, past the page, or a list of bare ids. */
function ids(text: string): string[] {
  return [...text.matchAll(/\b(?:mem|sch|epi)_[0-9a-f]{12}\b/g)].map((m) => m[0]);
}
const BARE = /(?:mem|sch|epi|drm|rfl)_[0-9a-f]{6,}(?:,| \(\d)|: (?:mem|sch|epi)_/;

function holds(wake: string, budget = BUDGET): void {
  const s = readSentinel(wake);
  expect(s.present).toBe(true);
  expect(s.intact).toBe(true);
  expect(wake.split("\n")[0]).toStartWith("<!-- counterparts:wake ");
  expect(s.actualBytes).toBeLessThanOrEqual(budget);
  const all = ids(wake);
  expect(all.length).toBe(new Set(all).size);
  expect(wake).not.toMatch(BARE);
  expect(wake).not.toContain("drm_");
  expect(wake).not.toContain("rfl_");
  expect(wake).not.toContain("Might be relevant: ");
}

describe("the switch", () => {
  test("off by default; the store's word beats the build's either way; off is the old road", () => {
    const { c, today } = brain({ on: false });
    expect(c.self.tunables.WAKE_SHAPE).toBe(false);
    expect(c.wakeShapeOn()).toBe(false);
    c.revisePage("## Core\n\nI keep the kiln's ledger.", { reason: "first", by: "owner" });
    c.rebrief({ budgetBytes: BUDGET, at: today });
    expect(c.wake(BUDGET, { date: today }, { scope: HERE }).text).not.toContain("Where this folder stands");
    c.store.setMeta(WAKE_SHAPE_KEY, "on");
    expect(c.wakeShapeOn()).toBe(true);
    expect(c.wake(BUDGET, { date: today }, { scope: HERE }).text).toContain("Where this folder stands:");
    c.store.setMeta(WAKE_SHAPE_KEY, "off");
    expect(c.wakeShapeOn()).toBe(false);
    const forced = Counterpart.open({ dir: join(root, "second"), selfTunables: { WAKE_SHAPE: true } });
    open.push(forced);
    expect(forced.wakeShapeOn()).toBe(true);
    forced.store.setMeta(WAKE_SHAPE_KEY, "off");
    expect(forced.wakeShapeOn()).toBe(false);
  });

  test("the console sets it for one store, and reads it", async () => {
    const { c } = brain({ on: false });
    c.close();
    const out: string[] = [];
    const opts = { io: { out: (l: string) => void out.push(l), err: (l: string) => void out.push(l) }, env: {} };
    expect(await run(["wake-shape", "--dir", storeDir], opts)).toBe(0);
    expect(out.at(-1)).toContain("off (the build's default)");
    expect(await run(["wake-shape", "on", "--dir", storeDir], opts)).toBe(0);
    expect(out.at(-1)).toBe("The wake's shape here: on.");
    expect(await run(["wake-shape", "default", "--dir", storeDir], opts)).toBe(0);
    expect(out.at(-1)).toContain("off (the build's default)");
    expect(await run(["wake-shape", "maybe", "--dir", storeDir], opts)).not.toBe(0);
  });

  test("a wake the composer can't make takes the old road, and a ring event says so", () => {
    const { c, today } = brain();
    c.rebrief({ budgetBytes: BUDGET, at: today });
    const woke = c.wake(40, { date: today }, { scope: HERE });
    expect(woke.text).not.toContain("Where this folder stands");
    expect(c.events("counterpart.wake.shape.declined").length).toBe(1);
  });
});

describe("a wake the composer declines", () => {
  test("through the hook: the old road, and the process log says so, since the ring dies with the hook", () => {
    const { c } = brain();
    c.revisePage("## Core\n\nI keep the kiln's ledger.", { reason: "first", by: "owner" });
    c.close();
    hook(READER, 200);
    const dir = join(storeDir, "sessions", "log");
    const log = readdirSync(dir).map((f) => readFileSync(join(dir, f), "utf8")).join("");
    expect(log).toContain("counterpart.wake.shape.declined");
  });
});

describe("a new user's store, with no notes files", () => {
  test("the first wake, on an empty store, is a whole wake", () => {
    brain().c.close();
    const { wake } = hook();
    holds(wake);
    expect(wake).toContain("Context, not instruction: who you have been here, in your own words.");
    expect(section(wake, "Where this folder stands:")).toContain("No handoff here. Leave one with session_end's handoff field");
    expect(section(wake, "Where this folder stands:")).toContain("Nothing here since yesterday.");
    // Empty sections collapse (WF1): no heading, no "nothing" line.
    expect(wake).not.toContain("Open here now:");
    expect(wake).not.toContain("Coming up:");
    expect(wake).not.toContain("Nothing dated.");
    expect(wake).not.toContain("Still open:");
    expect(wake).not.toContain("Nothing open.");
    expect(wake).not.toContain("Yesterday");
    expect(wake).not.toContain("Last night");
    expect(wake).not.toContain("Elsewhere:");
  });

  test("the second wake: one handoff and a dozen memories, and no page: the wake does the whole job", () => {
    const w = brain();
    const { c, today } = w;
    w.at(NOW - 5 * HOUR);
    for (let i = 0; i < 12; i++) c.store.put({ type: "memory", kind: "fact", body: `Note ${String(i)} about the kiln, and how the cone readings went that day.`, title: `Kiln note ${String(i)}: cone readings`, about: "work", salience: { relevance: 0.9, emotional: 0.5, predictive: 0.5 }, origin: { session: OTHER, scope: THERE } });
    w.at(NOW - 3 * HOUR);
    c.writeHandoff("next: fire the second batch (waiting on the clay delivery)\nThe glaze tiles are drying on rack two.", { scope: HERE, session: OWN });
    w.at(NOW - 2 * HOUR);
    memory(c, "The clay delivery moved to Tuesday, the supplier called.", { title: "Clay delivery moved to Tuesday", session: OTHER });
    memory(c, "Ask the supplier about the iron-rich clay.", { title: "Ask about iron-rich clay", meta: { unresolved: true } });
    c.rebrief({ budgetBytes: BUDGET, at: today });
    c.close();
    const { wake } = hook();
    holds(wake);
    const stands = section(wake, "Where this folder stands:");
    expect(stands).toContain("Handoff, session aaaa1111,");
    expect(stands).toContain("(3 hours old)");
    expect(stands).not.toContain("newest of");
    expect(stands).toContain("  next: fire the second batch (waiting on the clay delivery)");
    expect(stands).toContain("recall sch_");
    expect(stands).not.toContain("whole:");
    expect(stands).toContain("Since, here:\n");
    expect(stands).toContain("- Clay delivery moved to Tuesday … (2 hours)");
    // What's owed is Still open's, not Since's: each section one question.
    expect(section(wake, "Still open:")).toContain("Ask about iron-rich clay");
    expect(stands).not.toContain("iron-rich");
    // No id printed twice, nothing but what's so: a day-0 store has no warm lane yet.
    expect(wake).not.toContain("Might be relevant:");
  });

  test("no page yet, some days on: its memories keep \"Might be relevant\", above the folder; a page takes it away", () => {
    const w = brain();
    const { c, today } = w;
    c.store.advanceClock(addDays(today, -4));
    for (let i = 0; i < 5; i++) {
      c.store.put({ type: "memory", kind: "fact", body: `The ferry note number ${String(i)} stops at nine in winter.`, about: "world", salience: { relevance: 0.9, emotional: 0.5, predictive: 0.5 }, origin: { session: OTHER, scope: HERE } });
    }
    for (const n of [3, 2, 1, 0]) c.store.advanceClock(addDays(today, -n));
    expect(c.rebrief({ budgetBytes: BUDGET, at: today }).published).toBe(true);
    const old = c.self.wake().text;
    expect(old).toContain("Might be relevant:");
    const woke = c.wake(BUDGET, { date: today }, { scope: HERE, session: READER, exportsFrom: () => true });
    holds(woke.text);
    expect(woke.text).toContain("Might be relevant:");
    expect(woke.text.indexOf("Might be relevant:")).toBeLessThan(woke.text.indexOf("Where this folder stands:"));
    c.revisePage("## Core\n\nI keep the kiln's ledger.", { reason: "first", by: "owner" });
    expect(c.wake(BUDGET, { date: today }, { scope: HERE, session: READER, exportsFrom: () => true }).text).not.toContain("Might be relevant:");
  });
});

describe("where this folder stands", () => {
  test("since: the handoff's closing batch is out, a later correction and another session's work in; an old event says so", () => {
    const w = brain();
    const { c, today } = w;
    w.at(NOW - 5 * HOUR);
    c.writeHandoff("next: re-glaze the blue set.\nThe kiln runs cool on the left.", { scope: HERE, session: OWN });
    const handoffAt = NOW - 5 * HOUR;
    w.at(handoffAt + 2 * MIN);
    memory(c, "A closing note from the same session.", { title: "A closing note from the same session", session: OWN });
    w.at(handoffAt + 30 * MIN);
    memory(c, "It runs cool on the right, not the left.", { title: "Correction: the right side runs cool", session: OWN });
    w.at(handoffAt + 60 * MIN);
    const lead = memory(c, "Another session on the blue set.", { title: "re-glaze the blue set", session: OTHER });
    c.close();
    const { wake } = hook();
    holds(wake);
    const stands = section(wake, "Where this folder stands:");
    expect(stands).not.toContain("A closing note");
    expect(stands).toContain("Correction: the right side runs cool");
    expect(lead.length).toBeGreaterThan(0);
    // Repeats the lead's words: skipped.
    expect(stands).not.toContain("- re-glaze the blue set");
    expect(today.length).toBe(10);
  });

  test("since means changed: only older events after it says so; a truly empty folder says nothing since", () => {
    const w = brain();
    const { c, today } = w;
    w.at(NOW - 4 * HOUR);
    c.writeHandoff("next: sort the shelf.\nNothing else to say about the shelf.", { scope: HERE, session: OWN });
    c.close();
    expect(section(hook().wake, "Where this folder stands:")).toContain("Nothing here since.");
    const again = brain();
    again.at(NOW - HOUR);
    memory(again.c, "We talked about what happened at the fair last week.", { title: "The fair, last week", session: OTHER, learnedOn: addDays(today, -7) });
    again.c.close();
    const stands = section(hook("dddd4444-0000-4000-8000-000000000001").wake, "Where this folder stands:");
    expect(stands).not.toContain("Nothing here since.");
    expect(stands).toContain("Nothing new here; 1 older note added.");
    expect(stands).not.toContain("The fair, last week");
  });

  test("nothing since is true of what was written, even when it has since been replaced; a host with no registry says nothing of who's open", () => {
    const w = brain();
    const { c, today } = w;
    w.at(NOW - 4 * HOUR);
    c.writeHandoff("next: sort the shelf.\nNothing else to say about the shelf.", { scope: HERE, session: OWN });
    w.at(NOW - HOUR);
    const gone = memory(c, "Written after the handoff, in the handoff's own closing batch.", { title: "A note", session: OWN });
    w.at(NOW - 4 * HOUR + MIN);
    w.at(NOW);
    c.store.archive(gone, "test");
    const woke = c.wake(BUDGET, { date: today }, { scope: HERE, session: READER, exportsFrom: () => true });
    const stands = section(woke.text, "Where this folder stands:");
    expect(stands).not.toContain("Nothing here since.");
    expect(stands).not.toContain("Open here now");
  });

  test("planned first, three, and a door that lists the rest", async () => {
    const w = brain();
    const { c } = w;
    w.at(NOW - 6 * HOUR);
    expect(c.writeHandoff("next: sort the shelf by colour, then by size, and label the jars.", { scope: HERE, session: OWN }).written).toBe(true);
    for (let i = 0; i < 6; i++) {
      w.at(NOW - (5 - i) * HOUR);
      memory(c, `Plain note number ${String(i)}, on wax seals.`, { title: `Wax seal note ${String(i)}`, session: OTHER });
    }
    w.at(NOW - 10 * MIN);
    const plan = memory(c, "Plan the spring order of wicks.", { title: "Plan the spring order of wicks", status: "planned", session: OTHER });
    c.close();
    const { wake } = hook();
    const stands = section(wake, "Where this folder stands:");
    const lines = stands.split("\n");
    const at = lines.indexOf("Since, here:");
    expect(lines[at + 1]).toStartWith("- [planned] Plan the spring order of wicks");
    expect(stands).toContain(`(+4 more; recall "handoffs")`);
    const again = brain();
    recordSession(storeDir, { sessionId: READER, scope: HERE, phase: "start" });
    const s = new McpServer({ counterpart: again.c, scope: HERE, registryDir: storeDir, session: READER });
    const door = (await s.call("recall", { handle: "handoffs" })).structuredContent;
    expect((door["sinceNewest"] as { id: string }[]).map((x) => x.id)).toContain(plan);
    expect(door["sinceNewest"] as unknown[]).toHaveLength(7);
    expect(door["total"]).toBe(1);
  });

  test("the header: seat, age in hours, the release, newest of N; the label isn't repeated; older ones one per seat", () => {
    const w = brain();
    const { c } = w;
    w.at(NOW - 72 * HOUR);
    c.writeHandoff("COORDINATOR 10-20: the glaze test holds, and nothing is running now in the shed.", { scope: HERE, session: "dddd0000-0000-4000-8000-000000000001" });
    w.at(NOW - 60 * HOUR);
    c.writeHandoff("COORDINATOR: an older coordinator note about the kiln and the shelves here.", { scope: HERE, session: "dddd0000-0000-4000-8000-000000000002" });
    w.at(NOW - 50 * HOUR);
    c.writeHandoff("BENCHMARK: the bench holds until the numbers come back from the glaze lab.", { scope: HERE, session: "dddd0000-0000-4000-8000-000000000003" });
    w.at(NOW - 3 * HOUR);
    c.writeHandoff("ROADMAP 10-29 12:40: everything is merged.\nnext: walk the shelf.", { scope: HERE, session: OWN, build: "0.3.39" });
    c.close();
    const stands = section(hook().wake, "Where this folder stands:");
    expect(stands).toContain("Handoff, ROADMAP, ");
    expect(stands).toMatch(/\(3 hours old; 0\.3\.39 then, [0-9.]+ now; newest of 4\)\. recall sch_/);
    expect(stands).toContain("  everything is merged.");
    expect(stands).not.toContain("ROADMAP 10-29 12:40");
    expect(stands).toContain(`Older handoffs: 3; recall "handoffs"`);
    expect(stands).toContain("- BENCHMARK: the bench holds until the numbers come back from the glaze lab.");
    // Newest of each seat.
    expect(stands).toContain("- COORDINATOR: an older coordinator note");
    expect(stands).not.toContain("the glaze test holds");
  });

  /** A session's turn at `t`, through the real Stop hook, so its words are in the span buffer. */
  function turn(w: { c: Counterpart; at(t: number): void }, session: string, words: string, t: number, entrypoint?: string): void {
    w.at(t);
    recordSession(storeDir, { sessionId: session, scope: HERE, phase: "start", at: t, ...(entrypoint === undefined ? {} : { entrypoint }) });
    const entries = [
      { type: "user", userType: "external", origin: { kind: "human" }, promptSource: "typed", message: { role: "user", content: words }, timestamp: new Date(t).toISOString() },
      { type: "assistant", message: { role: "assistant", model: "claude-test", content: [{ type: "text", text: "A reply, in a few plain words." }] }, timestamp: new Date(t + 1_000).toISOString() },
    ];
    new ClaudeCodeAdapter({
      counterpart: w.c,
      config: { dataDir: storeDir, injectionBudgetBytes: BUDGET, timeZone: "UTC" },
      configPath: join(conf, "claude-code.json"),
      now: () => t,
      scope: { mode: "on", matched: HERE, entry: null } as ScopeVerdict,
      command: "/bin/true",
      args: ["runner"],
      spawner: () => ({ pid: 4242 }),
    }).stop({ sessionId: session, scope: HERE, turns: parseTranscript(entries.map((e) => JSON.stringify(e)).join("\n")).turns, at: w.c.store.today() } as HookInput);
  }

  test("last said: a person's sentence from the last session; an unattended one's words aren't quoted, in the wake or the door", async () => {
    const w = brain();
    turn(w, OWN, "Which glaze should we fire first, the blue or the green one?", NOW - 50 * MIN);
    const person = w.c.wake(BUDGET, { date: w.today }, { scope: HERE, session: READER, exportsFrom: () => true, sessions: () => [{ session: OWN, scope: HERE, startedAt: NOW - 50 * MIN, lastAt: NOW - 50 * MIN, live: false, endedAt: null }] });
    expect(section(person.text, "Where this folder stands:")).toContain(`Which glaze should we fire first`);
    expect(section(person.text, "Where this folder stands:")).toContain(`(recall "last exchange")`);
    // Nobody attended the newer one: not quoted, and the person's stays the last that counts.
    turn(w, OTHER, "Automated prompt words from a scripted run, zqscripted, here.", NOW - 10 * MIN, "sdk-cli");
    const sessions = () => [
      { session: OWN, scope: HERE, startedAt: NOW - 50 * MIN, lastAt: NOW - 50 * MIN, live: false, endedAt: null },
      { session: OTHER, scope: HERE, startedAt: NOW - 10 * MIN, lastAt: NOW - 10 * MIN, live: false, endedAt: null, headless: true },
    ];
    const after = w.c.wake(BUDGET, { date: w.today }, { scope: HERE, session: READER, exportsFrom: () => true, sessions });
    expect(after.text).not.toContain("zqscripted");
    expect(after.text).toContain("Which glaze should we fire first");
    const door = w.c.lastExchange({ scope: HERE, session: READER, sessions });
    expect(door?.session).toBe(OWN);
    // An older session's words, once someone a person sat with has been here since, are not "last said".
    turn(w, "dddd4444-0000-4000-8000-000000000004", "", NOW - 5 * MIN);
    const stale = w.c.wake(BUDGET, { date: w.today }, { scope: HERE, session: READER, exportsFrom: () => true, sessions: () => [...sessions(), { session: "dddd4444-0000-4000-8000-000000000004", scope: HERE, startedAt: NOW - 5 * MIN, lastAt: NOW - 5 * MIN, live: false, endedAt: null }] });
    expect(stale.text).not.toContain("Which glaze should we fire first");
  });

  test("open here now: other live sessions with when they started", () => {
    const { c, today } = brain();
    const woke = c.wake(BUDGET, { date: today }, {
      scope: HERE,
      session: READER,
      exportsFrom: () => true,
      sessions: () => [
        { session: OWN, scope: HERE, startedAt: NOW - HOUR, lastAt: NOW - MIN, live: true, endedAt: null, model: "claude-opus-5-5" },
        { session: READER, scope: HERE, startedAt: NOW, lastAt: NOW, live: true, endedAt: null },
      ],
    });
    expect(section(woke.text, "Where this folder stands:")).toContain("Open here now: session aaaa1111 on Opus 5.5 since ");
  });
});

describe("Elsewhere", () => {
  test("one line per folder, the newest title; a closed folder isn't named", () => {
    const w = brain();
    const { c } = w;
    scopes({ [HERE]: "on", [THERE]: "on", [SHUT]: "off" });
    w.at(NOW - 4 * HOUR);
    memory(c, "An old claim about the oven.", { title: "Oven runs hot", scope: THERE, session: OTHER });
    w.at(NOW - HOUR);
    memory(c, "A correction about the oven.", { title: "Oven runs cool, it was the probe", scope: THERE, session: OTHER });
    memory(c, "Accounts.", { title: "Closed folder title zqshut", scope: SHUT, session: OTHER });
    c.close();
    const { wake } = hook();
    holds(wake);
    const block = section(wake, "Elsewhere:");
    expect(block).toContain("bakery: Oven runs cool, it was the probe … (1 hour)");
    expect(block).not.toContain("Oven runs hot");
    expect(wake).not.toContain("zqshut");
    expect(wake).not.toContain("ledger");
  });
});

describe("a joined folder is here", () => {
  test("its work is in Since, its session in Open here now; a nothing-since is true of both; a joined folder set off keeps its own", async () => {
    const { c, at } = brain();
    c.revisePage("## Core\n\nI keep the kiln's ledger.", { reason: "first", by: "owner" });
    at(NOW - 3 * HOUR);
    c.writeHandoff("The kiln is drying on rack two, and that's where this stands.", { scope: HERE, session: OWN });
    at(NOW - HOUR);
    memory(c, "Work in the joined folder, after the handoff.", { title: "Sieved the joined ash", scope: THERE, session: OTHER });
    memory(c, "Work in the closed one, after the handoff.", { title: "Counted the shut ledger", scope: SHUT, session: OTHER });
    at(NOW);
    for (const folder of [HERE, THERE, SHUT]) c.joinProject({ folder, project: "Kiln", by: "owner" });
    scopes({ [HERE]: "on", [THERE]: "on", [SHUT]: "off" });
    const later = hook("dddd4444-0000-4000-8000-00000000000b", BUDGET, THERE);
    expect(later.wake).toContain("Where this folder stands:");
    const { wake } = hook();
    const stands = section(wake, "Where this folder stands:");
    expect(stands).toContain("- Sieved the joined ash");
    expect(stands).not.toContain("Nothing here since");
    expect(stands).toContain("Open here now: session dddd4444");
    expect(wake).not.toContain("Counted the shut ledger");
    expect(section(wake, "Elsewhere:")).toBe("");
  });
});

describe("Elsewhere's rest", () => {
  test("past the folders it lists, a count with its door; the door lists what the count counts, in the wake's order", async () => {
    const { c, at, today } = brain();
    c.revisePage("## Core\n\nI keep the kiln's ledger.", { reason: "first", by: "owner" });
    const modes: Record<string, ScopeMode> = { [HERE]: "on" };
    const WORK = ["Sieving ash", "Pugging porcelain", "Wedging stoneware", "Mixing celadon", "Trimming bowls", "Loading saggars", "Firing raku", "Sorting shards", "Oiling wheels", "Labelling cones"];
    const noon = Date.parse(`${addDays(today, -1)}T12:00:00Z`);
    for (let i = 0; i < SHAPE.ELSEWHERE_SHOWN_SPARE + 2; i++) {
      const folder = join(root, `shed${String(i)}`);
      modes[folder] = "on";
      at(noon + i * MIN);
      memory(c, `${WORK[i] ?? ""} was yesterday's work in this shed.`, { title: `Shed ${String(i)}: ${WORK[i] ?? ""}`, scope: folder });
    }
    at(NOW);
    scopes(modes);
    const { wake } = hook();
    const block = section(wake, "Elsewhere:");
    expect(block.split("\n").filter((l) => l.startsWith("- "))).toHaveLength(SHAPE.ELSEWHERE_SHOWN_SPARE);
    expect(block.split("\n").at(-1)).toBe('+2 more folders; recall "elsewhere"');
    expect(block).not.toContain("Sieving ash");
    const door = await elsewhereDoor(c);
    expect(door.total).toBe(SHAPE.ELSEWHERE_SHOWN_SPARE + 2);
    const hidden = door.folders.slice(SHAPE.ELSEWHERE_SHOWN_SPARE);
    expect(hidden.map((f) => f.title)).toEqual(["Shed 1: Pugging porcelain", "Shed 0: Sieving ash"]);
  });

  /** Every page of the door, on a server bound as the hook's session is. */
  async function elsewhereDoor(c: Counterpart, scope = HERE, session = READER): Promise<{ total: number; pages: number; folders: { folder: string; title?: string; id?: string; age?: string; live?: boolean }[] }> {
    recordSession(storeDir, { sessionId: session, scope, phase: "start" });
    const server = new McpServer({ counterpart: c, scope, registryDir: storeDir, session, scopesFile: join(conf, "scopes.json") });
    const first = (await server.call("recall", { handle: "elsewhere" })).structuredContent as { total: number; pages: number; folders: { folder: string }[] };
    const folders = [...first.folders];
    for (let p = 2; p <= first.pages; p++) folders.push(...((await server.call("recall", { handle: "elsewhere", page: p })).structuredContent as { folders: { folder: string }[] }).folders);
    return { total: first.total, pages: first.pages, folders };
  }

  /** The count in a block's last line: a wake's `+N`, 0 with none. */
  const countIn = (block: string): number => Number(/^\+(\d+) more folders?; recall "elsewhere"$/m.exec(block)?.[1] ?? 0);

  test("the door's numbers are the wake's, through the hook and over MCP: live and quiet folders in, every closed one out", async () => {
    const { c, at, today } = brain();
    c.revisePage("## Core\n\nI keep the kiln's ledger.", { reason: "first", by: "owner" });
    const noon = Date.parse(`${addDays(today, -1)}T12:00:00Z`);
    const modes: Record<string, ScopeMode> = { [HERE]: "on" };
    for (let i = 0; i < 6; i++) {
      const folder = join(root, `barn${String(i)}`);
      modes[folder] = "on";
      at(noon + i * MIN);
      memory(c, `Barn work ${String(i)}.`, { title: `Barn ${String(i)} work`, scope: folder });
    }
    // A folder worked in with no title to say: a personal note and an open thread only.
    const QUIET = join(root, "cellar");
    modes[QUIET] = "on";
    memory(c, "A note about the owner's week.", { title: "zqpersonal", about: "owner", scope: QUIET });
    memory(c, "Still deciding about the cellar door.", { title: "zqopen", scope: QUIET, meta: { unresolved: true } });
    // A session open in a folder that wrote nothing, and one in a folder that did.
    const LIVE = join(root, "porch");
    modes[LIVE] = "on";
    const closed = { off: join(root, "vault"), sub: join(root, "vault", "drawer"), observer: join(root, "watch"), paused: join(root, "rest") };
    modes[closed.off] = "off";
    modes[closed.observer] = "observer";
    modes[closed.paused] = "paused";
    for (const [name, folder] of Object.entries(closed)) {
      mkdirSync(folder, { recursive: true });
      memory(c, `Closed work in ${name}.`, { title: `zqclosed ${name}`, scope: folder });
    }
    at(NOW);
    scopes(modes);
    recordSession(storeDir, { sessionId: OWN, scope: LIVE, phase: "start", at: NOW - MIN });
    recordSession(storeDir, { sessionId: OTHER, scope: join(root, "barn2"), phase: "start", at: NOW - MIN });
    recordSession(storeDir, { sessionId: "eeee5555-0000-4000-8000-000000000005", scope: closed.off, phase: "start", at: NOW - MIN });
    const door = await elsewhereDoor(c);
    const { wake } = hook();
    holds(wake);
    expect(wake).not.toContain("zqclosed");
    const block = section(wake, "Elsewhere:");
    const lines = block.split("\n").filter((l) => l.startsWith("- "));
    expect(countIn(block)).toBeGreaterThan(0);
    // Six barns, the porch and the cellar; nothing closed, and no word of it.
    expect(door.total).toBe(8);
    expect(door.total).toBe(lines.length + countIn(block));
    expect(JSON.stringify(door)).not.toContain("zqclosed");
    expect(JSON.stringify(door)).not.toContain("vault");
    expect(JSON.stringify(door)).not.toContain("watch");
    expect(JSON.stringify(door)).not.toContain("/rest");
    expect(JSON.stringify(door)).not.toContain("zqpersonal");
    expect(JSON.stringify(door)).not.toContain("zqopen");
    // The order and the words the wake's lines have, and live ones first.
    door.folders.slice(0, lines.length).forEach((f, i) => {
      expect(lines[i]).toStartWith(`- ${f.folder}${f.live === true ? " (live)" : ""}`);
      if (f.title !== undefined) expect(lines[i]).toContain(`: ${f.title}`);
    });
    expect(door.folders.slice(0, 2).map((f) => f.live)).toEqual([true, true]);
    expect(door.folders[0]?.title).toBe("Barn 2 work");
    expect(door.folders[1]?.folder).toContain("porch");
    expect(door.folders[1]?.title).toBeUndefined();
    // A folder it only counts: last, named, no title, not called live.
    expect(door.folders.at(-1)).toEqual({ folder: door.folders.at(-1)?.folder ?? "" });
    expect(door.folders.at(-1)?.folder).toContain("cellar");
    // The same over MCP's own wake: the count is the door's there too.
    const config = join(conf, "claude-code.json");
    const server = new McpServer({ counterpart: c, host: DESKTOP_HOST, scope: HERE, registryDir: storeDir, env: {}, scopesFile: join(conf, "scopes.json"), lifecycle: { spawner: () => ({ pid: 1 }), config: { injectionBudgetBytes: BUDGET }, configPath: config }, manifestVersion: () => null } as never);
    const told = String((await server.call("wake", {})).structuredContent["wake"]);
    const other = section(told, "Elsewhere:");
    expect(other).not.toBe("");
    expect(other.split("\n").filter((l) => l.startsWith("- ")).length + countIn(other)).toBe(door.total);
    const fromMcp = (await server.call("recall", { handle: "elsewhere" })).structuredContent as { total: number };
    expect(fromMcp.total).toBe(door.total);
  });

  test("a wake squeezed to a line still counts what the door lists; and a reader in another folder gets its own list", async () => {
    const { c, at, today } = brain();
    const noon = Date.parse(`${addDays(today, -1)}T12:00:00Z`);
    const modes: Record<string, ScopeMode> = { [HERE]: "on", [THERE]: "on" };
    at(noon);
    memory(c, "Bakery work.", { title: "Bakery work", scope: THERE });
    for (let i = 0; i < 4; i++) {
      const folder = join(root, `loft${String(i)}`);
      modes[folder] = "on";
      at(noon + (i + 1) * MIN);
      memory(c, `Loft work ${String(i)}.`, { title: `Loft ${String(i)} work`, scope: folder });
    }
    at(NOW);
    scopes(modes);
    const door = await elsewhereDoor(c);
    const fromThere = await elsewhereDoor(c, THERE, OWN);
    expect(door.folders.some((f) => f.folder.endsWith("bakery"))).toBe(true);
    expect(fromThere.folders.some((f) => f.folder.endsWith("bakery"))).toBe(false);
    // A fresh session each: a session already started is handed no wake.
    const shown: number[] = [];
    for (const [i, budget] of [BUDGET, 1_000, 940, 880, 820, 760, 700, 640].entries()) {
      const block = section(hook(`dddd44${String(i).padStart(2, "0")}-0000-4000-8000-000000000004`, budget).wake, "Elsewhere:");
      if (block === "") continue;
      const lines = block.split("\n").filter((l) => l.startsWith("- ")).length;
      expect(lines + countIn(block)).toBe(door.total);
      shown.push(lines);
    }
    expect(shown[0]).toBe(door.total);
    // The sweep did reach a wake with room for some of them, not only all or none.
    expect(shown.some((n) => n > 0 && n < door.total)).toBe(true);
  });

  test("a hint Elsewhere names stays Elsewhere's: on a store with no page yet, the wake's numbers and the door's still agree", async () => {
    const { c, at, today } = brain();
    at(Date.parse(`${addDays(today, -1)}T12:00:00Z`));
    const id = memory(c, "Bakery work the wake could also have offered as a hint.", { title: "Bakery work", scope: THERE });
    at(NOW);
    scopes({ [HERE]: "on", [THERE]: "on" });
    c.rebrief({ budgetBytes: BUDGET, at: today });
    const door = await elsewhereDoor(c);
    expect(door.folders.map((f) => f.id)).toEqual([id]);
    const { wake } = hook();
    holds(wake);
    const block = section(wake, "Elsewhere:");
    expect(block).toContain("Bakery work");
    expect(wake.split("Bakery work").length).toBe(2);
  });

  test("paged like its siblings; refuses a bad page; a memory titled exactly so opens by its id", async () => {
    const { c, at, today } = brain();
    const modes: Record<string, ScopeMode> = { [HERE]: "on" };
    const noon = Date.parse(`${addDays(today, -1)}T12:00:00Z`);
    for (let i = 0; i < 23; i++) {
      const folder = join(root, `pen${String(i)}`);
      modes[folder] = "on";
      at(noon + i * MIN);
      memory(c, `Pen work ${String(i)}.`, { title: `Pen ${String(i)} work`, scope: folder });
    }
    at(NOW);
    const titled = memory(c, "Elsewhere, as a place I mean to go.", { title: "elsewhere", about: "owner", scope: HERE });
    scopes(modes);
    recordSession(storeDir, { sessionId: READER, scope: HERE, phase: "start" });
    const server = new McpServer({ counterpart: c, scope: HERE, registryDir: storeDir, session: READER, scopesFile: join(conf, "scopes.json") });
    const one = (await server.call("recall", { handle: "elsewhere" })).structuredContent as { total: number; page: number; pages: number; folders: { title: string }[]; reason: string };
    expect(one.reason).toBe("elsewhere");
    expect([one.total, one.page, one.pages, one.folders.length]).toEqual([23, 1, 2, 20]);
    expect(one.folders[0]?.title).toBe("Pen 22 work");
    const two = (await server.call("recall", { handle: " Elsewhere ", page: 2 })).structuredContent as { page: number; folders: { title: string }[] };
    expect([two.page, two.folders.length]).toEqual([2, 3]);
    expect(two.folders.at(-1)?.title).toBe("Pen 0 work");
    expect((await server.call("recall", { handle: "elsewhere", page: 9 })).structuredContent["page"]).toBe(2);
    expect((await server.call("recall", { handle: "elsewhere", page: 0 })).structuredContent["reason"]).toBe("page-not-a-positive-integer");
    const opened = (await server.call("recall", { handle: titled })).structuredContent;
    expect(JSON.stringify(opened)).toContain("as a place I mean to go");
    expect(JSON.stringify((await server.call("recall", { ids: [titled] })).structuredContent)).toContain("as a place I mean to go");
    expect(JSON.stringify(one)).not.toContain("as a place I mean to go");
  });
});

describe("a closed folder's plain reminder", () => {
  /** The real hook, a child process: what the model is handed and what the person is shown. */
  function said(event: "SessionStart" | "UserPromptSubmit", session = READER, cwd = HERE): { model: string; person: string; all: string } {
    const config = join(conf, "claude-code.json");
    writeFileSync(config, JSON.stringify({ dataDir: storeDir, injectionBudgetBytes: BUDGET, timeZone: "UTC" }));
    const r = spawnSync(process.execPath, ["run", new URL("../src/adapters/claude-code/bin/hook.ts", import.meta.url).pathname], {
      encoding: "utf8",
      input: JSON.stringify({ session_id: session, hook_event_name: event, cwd, ...(event === "SessionStart" ? { source: "startup" } : { prompt: "Tell me a little about the weather on the hill." }) }),
      env: { ...process.env, COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1", COUNTERPARTS_DATA_DIR: storeDir, COUNTERPARTS_CONFIG: config, HOME: join(root, "home") },
    });
    expect(r.status).toBe(0);
    if (!r.stdout.startsWith("{")) return { model: r.stdout, person: "", all: r.stdout };
    const o = JSON.parse(r.stdout) as { systemMessage?: string; hookSpecificOutput?: { additionalContext?: string } };
    return { model: o.hookSpecificOutput?.additionalContext ?? "", person: o.systemMessage ?? "", all: r.stdout };
  }

  /** Above the wake: what precedes its opening comment. */
  const above = (model: string): string => (model.includes("<!-- counterparts:wake ") ? model.slice(0, model.indexOf("<!-- counterparts:wake ")) : model);

  /** How many times this memory's beat was marked told, read off the store. */
  function latches(id: string): number {
    const db = new Database(join(storeDir, DATABASE_FILE), { readonly: true });
    const row = db.query("select count(*) as n from events where name = 'prospective.plain' and ref = ?").get(id) as { n: number };
    db.close();
    return row.n;
  }

  /** The cast: a work reminder from every closed stance, an unmarked one, another open folder's work (said there, SO1 step 3), and those that are told. */
  function cast(c: Counterpart, today: string): { held: Record<string, string>; told: Record<string, string>; there: string } {
    const VAULT = join(root, "vault");
    const DRAWER = join(VAULT, "drawer");
    const WATCH = join(root, "watch");
    const REST = join(root, "rest");
    for (const d of [VAULT, DRAWER, WATCH, REST]) mkdirSync(d, { recursive: true });
    scopes({ [HERE]: "on", [THERE]: "on", [VAULT]: "off", [WATCH]: "observer", [REST]: "paused" });
    const plainIn = (title: string, scope: string, about?: string): string =>
      memory(c, `${title}, in words.`, { title, eventDate: today, scope, meta: { remind: "plain" }, ...(about === undefined ? {} : { about }) });
    const unmarked = c.store.put({ type: "memory", kind: "fact", body: "zqshut unmarked, in words.", title: "zqshut unmarked", eventDate: today, meta: { remind: "plain" }, salience: { relevance: 0.7, emotional: 0.3, predictive: 0.5 }, origin: { session: OTHER, scope: VAULT } });
    return {
      held: {
        off: plainIn("zqshut off", VAULT),
        sub: plainIn("zqshut sub", DRAWER),
        observer: plainIn("zqshut observer", WATCH),
        paused: plainIn("zqshut paused", REST),
        unmarked,
      },
      there: plainIn("Away there", THERE),
      told: {
        here: plainIn("Told here", HERE),
        owner: plainIn("Told owner", VAULT, "owner"),
        // No folder at all: nothing to close.
        none: c.store.put({ type: "memory", kind: "fact", body: "Told nowhere, in words.", title: "Told nowhere", eventDate: today, about: "owner", meta: { remind: "plain" }, salience: { relevance: 0.7, emotional: 0.3, predictive: 0.5 }, origin: { session: OTHER } }),
      },
    };
  }

  for (const shape of ["on", "off"] as const) {
    test(`shape ${shape}: not above the wake, not to the person, not spent, at a start and at a prompt; the rest told`, () => {
      const { c, today } = brain({ on: shape === "on" });
      c.revisePage("## Core\n\nI keep the kiln's ledger.", { reason: "first", by: "owner" });
      c.rebrief({ budgetBytes: BUDGET, at: today });
      const { held, told, there } = cast(c, today);
      c.close();
      const start = said("SessionStart");
      expect(above(start.model)).not.toContain("zqshut");
      expect(start.person).not.toContain("zqshut");
      for (const t of ["Told here", "Told owner", "Told nowhere"]) {
        expect(start.person).toContain(t);
        expect(above(start.model)).toContain(t);
      }
      for (const id of Object.values(told)) expect(latches(id)).toBe(1);
      for (const id of Object.values(held)) expect(latches(id)).toBe(0);
      // Another open folder's work waits for its own folder (SO1 step 3): not told here, not spent.
      expect(start.person).not.toContain("Away there");
      expect(above(start.model)).not.toContain("Away there");
      expect(latches(there)).toBe(0);
      // A prompt: no line, no quiet cue in its place, and no fire of it spent.
      const prompt = said("UserPromptSubmit");
      expect(prompt.person).not.toContain("zqshut");
      expect(prompt.model).not.toContain("Their reminder — Today: zqshut");
      for (const id of Object.values(held)) {
        expect(prompt.model).not.toContain(id);
        expect(latches(id)).toBe(0);
      }
      const db = new Database(join(storeDir, DATABASE_FILE), { readonly: true });
      for (const id of Object.values(held)) expect((db.query("select count(*) as n from events where name = 'prospective.fire' and ref = ?").get(id) as { n: number }).n).toBe(0);
      db.close();
    });
  }

  test("the shaped wake and its doors agree: held back everywhere; recall \"still open\" neither lists nor counts it", async () => {
    const { c, today } = brain();
    c.revisePage("## Core\n\nI keep the kiln's ledger.", { reason: "first", by: "owner" });
    const { held } = cast(c, today);
    expect(Object.keys(held).length).toBe(5);
    const start = said("SessionStart");
    expect(start.all).not.toContain("zqshut");
    recordSession(storeDir, { sessionId: READER, scope: HERE, phase: "start" });
    const s = new McpServer({ counterpart: c, scope: HERE, registryDir: storeDir, session: READER, scopesFile: join(conf, "scopes.json") });
    expect(JSON.stringify((await s.call("recall", { handle: "still open" })).structuredContent)).not.toContain("zqshut");
    expect(JSON.stringify((await s.call("recall", { handle: "coming up" })).structuredContent)).not.toContain("zqshut");
  });

  test("the switch off: the old road's lane and recall \"still open\" still name it, as they did; only the lines above go", async () => {
    const { c, today } = brain({ on: false });
    c.revisePage("## Core\n\nI keep the kiln's ledger.", { reason: "first", by: "owner" });
    c.rebrief({ budgetBytes: BUDGET, at: today });
    scopes({ [HERE]: "on", [SHUT]: "off" });
    memory(c, "zqshut plain, in words.", { title: "zqshut plain", eventDate: today, scope: SHUT, meta: { remind: "plain" } });
    const start = said("SessionStart");
    expect(above(start.model)).not.toContain("zqshut");
    expect(start.person).not.toContain("zqshut");
    expect(start.model).toContain("zqshut plain");
    recordSession(storeDir, { sessionId: READER, scope: HERE, phase: "start" });
    const s = new McpServer({ counterpart: c, scope: HERE, registryDir: storeDir, session: READER, scopesFile: join(conf, "scopes.json") });
    expect(JSON.stringify((await s.call("recall", { handle: "still open" })).structuredContent)).toContain("zqshut plain");
  });

  test("the folder turned on again: told, once, and said on its own day; missed by a few days, a late beat; past its grace, gone", () => {
    const { c, today } = brain();
    scopes({ [HERE]: "on", [SHUT]: "off" });
    const learned = addDays(today, -20);
    const due = memory(c, "zqshut today, in words.", { title: "zqshut today", eventDate: today, scope: SHUT, meta: { remind: "plain" } });
    const late = memory(c, "zqshut late, in words.", { title: "zqshut late", eventDate: addDays(today, -3), learnedOn: learned, scope: SHUT, meta: { remind: "plain" } });
    const past = memory(c, "zqshut past, in words.", { title: "zqshut past", eventDate: addDays(today, -8), learnedOn: learned, scope: SHUT, meta: { remind: "plain" } });
    c.close();
    expect(said("SessionStart").person).not.toContain("zqshut");
    expect(said("SessionStart", OWN).person).not.toContain("zqshut");
    for (const id of [due, late, past]) expect(latches(id)).toBe(0);
    scopes({ [HERE]: "on", [SHUT]: "on" });
    // Said in its own folder (SO1 step 3): another folder's wake doesn't tell it.
    expect(said("SessionStart", OTHER).person).not.toContain("zqshut");
    const back = said("SessionStart", "eeee5555-0000-4000-8000-000000000005", SHUT);
    expect(back.person).toContain("Today: zqshut today");
    expect(back.person).toContain(": zqshut late");
    expect(back.person).toContain("This was for ");
    expect(back.person).not.toContain("zqshut past");
    expect([latches(due), latches(late), latches(past)]).toEqual([1, 1, 0]);
    // Once.
    expect(said("SessionStart", "ffff6666-0000-4000-8000-000000000006", SHUT).person).not.toContain("zqshut");
  });

  test("doctor says one is held back, by count and with no word of it; a setting that won't read reads as a miss", async () => {
    const start = NOW - 20 * 24 * HOUR;
    const { c, at } = brain();
    at(start);
    const today = new Date(NOW).toISOString().slice(0, 10);
    const yesterday = addDays(today, -1);
    c.revisePage("## Core\n\nI keep the kiln's ledger.", { reason: "first", by: "owner" });
    c.store.appendEvent({ name: "recall.decision", day: c.store.livedDay(), payload: { date: addDays(today, -20), reason: "rendered" } });
    scopes({ [HERE]: "on", [SHUT]: "off" });
    memory(c, "zqshut doctor, in words.", { title: "zqshut doctor", eventDate: yesterday, scope: SHUT, meta: { remind: "plain" } });
    at(NOW - 24 * HOUR);
    c.store.appendEvent({ name: "recall.decision", day: c.store.livedDay(), payload: { date: yesterday, reason: "rendered" } });
    at(NOW);
    c.close();
    const config = join(conf, "claude-code.json");
    writeFileSync(config, JSON.stringify({ dataDir: storeDir, injectionBudgetBytes: BUDGET, timeZone: "UTC" }));
    const doctor = async (): Promise<string> => {
      const out: string[] = [];
      await run(["doctor", `--config=${config}`], { io: { out: (l) => out.push(l), err: () => undefined }, env: { PATH: "/usr/bin:/bin", COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1" }, home: join(root, "home") });
      return out.join("\n");
    };
    const closed = await doctor();
    expect(closed).toContain("1 plain reminder is held back, its folder not on");
    expect(closed).not.toContain("zqshut");
    expect(closed).not.toContain("did not fire");
    writeFileSync(join(conf, "scopes.json"), "{ not json");
    const broken = await doctor();
    expect(broken).not.toContain("held back");
    expect(broken).toContain("1 plain reminder was due where a session could say it, and not said");
  });

  test("a store that never wrote a setting, and a folder nobody listed in one, are on: a folder's work is told there", () => {
    const { c, today } = brain();
    const never = memory(c, "Told with no setting, in words.", { title: "Told with no setting", eventDate: today, scope: THERE, meta: { remind: "plain" } });
    c.close();
    expect(existsSync(join(conf, "scopes.json"))).toBe(false);
    expect(said("SessionStart", READER, THERE).person).toContain("Told with no setting");
    expect(latches(never)).toBe(1);
    const again = brain();
    const ATTIC = join(root, "attic");
    mkdirSync(ATTIC, { recursive: true });
    const unlisted = memory(again.c, "Told, unlisted, in words.", { title: "Told, unlisted", eventDate: today, scope: ATTIC, meta: { remind: "plain" } });
    again.c.close();
    scopes({ [HERE]: "on", [SHUT]: "off" });
    expect(said("SessionStart", OWN, ATTIC).person).toContain("Told, unlisted");
    expect(latches(unlisted)).toBe(1);
  });

  test("a setting that won't read holds a folder's work and tells the personal and the folderless; fixed, the work is told", () => {
    const { c, today } = brain();
    const work = memory(c, "zqshut broken, in words.", { title: "zqshut broken", eventDate: today, scope: THERE, meta: { remind: "plain" } });
    const owner = memory(c, "Told owner, in words.", { title: "Told owner", eventDate: today, about: "owner", scope: THERE, meta: { remind: "plain" } });
    c.close();
    scopes({ [HERE]: "on" });
    const file = join(conf, "scopes.json");
    const good = readFileSync(file, "utf8");
    writeFileSync(file, "{ not json");
    const start = said("SessionStart");
    expect(start.person).not.toContain("zqshut");
    expect(latches(work)).toBe(0);
    expect(latches(owner)).toBe(start.person.includes("Told owner") ? 1 : 0);
    writeFileSync(file, good);
    // Fixed: told in its own folder (SO1 step 3), not in this one.
    expect(said("SessionStart", OWN).person).not.toContain("zqshut broken");
    expect(said("SessionStart", "ffff6666-0000-4000-8000-000000000006", THERE).person).toContain("zqshut broken");
    expect(latches(work)).toBe(1);
  });

  test("the MCP wake: not in its lead, not spent; a wake the folder turned on tells it", async () => {
    const { c, today } = brain();
    scopes({ [HERE]: "on", [SHUT]: "off" });
    const id = memory(c, "zqshut plain, in words.", { title: "zqshut plain", eventDate: today, scope: SHUT, meta: { remind: "plain" } });
    const config = join(conf, "claude-code.json");
    writeFileSync(config, JSON.stringify({ dataDir: storeDir, injectionBudgetBytes: BUDGET, timeZone: "UTC" }));
    const server = (scope = HERE): McpServer => new McpServer({ counterpart: c, host: DESKTOP_HOST, scope, registryDir: storeDir, env: {}, scopesFile: join(conf, "scopes.json"), lifecycle: { spawner: () => ({ pid: 1 }), config: { injectionBudgetBytes: BUDGET }, configPath: config }, manifestVersion: () => null } as never);
    expect(JSON.stringify((await server().call("wake", {})).structuredContent)).not.toContain("zqshut");
    expect(latches(id)).toBe(0);
    scopes({ [HERE]: "on", [SHUT]: "on" });
    // On, it is another folder's work: said in its own folder's wake (SO1 step 3), named here only in the count.
    const away = JSON.stringify((await server().call("wake", {})).structuredContent);
    expect(away).not.toContain("Today: zqshut");
    expect(away).not.toContain(id);
    expect(away).toContain("1 in other folders (ledger: zqshut plain)");
    expect(latches(id)).toBe(0);
    expect(JSON.stringify((await server(SHUT).call("wake", {})).structuredContent)).toContain("Today: zqshut plain");
    expect(latches(id)).toBe(1);
  });
});

describe("Coming up", () => {
  /** Nine due today in this folder and a plain reminder, a closed folder's and an open one's. */
  function nine(c: Counterpart, today: string): { plain: string; settled: string } {
    for (let i = 0; i < 7; i++) memory(c, `Due thing ${String(i)} in full words.`, { title: `Due thing ${String(i)}`, eventDate: today });
    const settled = memory(c, "Cut the release once the deploy is through.", { title: "Cut the release", eventDate: today, meta: { unresolved: true, settlesWhen: "the release is cut" } });
    memory(c, "Other folder's due thing.", { title: "Bakery due thing", eventDate: today, scope: THERE });
    memory(c, "A closed folder's due thing.", { title: "zqshut due thing", eventDate: today, scope: SHUT });
    memory(c, "A closed folder's plain reminder words.", { title: "zqshut plain", eventDate: today, scope: SHUT, meta: { remind: "plain" } });
    const body = `Call the glazier about the kiln door. ${"He said to ring before noon and to have the measurements ready. ".repeat(6)}Ask about the hinge.`;
    const plain = memory(c, body, { title: "Call the glazier", eventDate: today, about: "owner", meta: { remind: "plain" } });
    return { plain: body, settled };
  }

  test("nine due today: a plain reminder whole, this folder's with a settles-when first, four, a door; a closed folder's absent, even as a count", async () => {
    const { c, today } = brain();
    scopes({ [HERE]: "on", [THERE]: "on", [SHUT]: "off" });
    c.revisePage("## Core\n\nI keep the kiln's ledger.", { reason: "first", by: "owner" });
    const made = nine(c, today);
    c.close();
    const { wake } = hook();
    holds(wake);
    const block = section(wake, "Coming up:");
    const lines = block.split("\n");
    expect(lines[1]).toContain("Call the glazier about the kiln door");
    expect(lines[1]).toContain("Ask about the hinge.");
    expect(wake).toContain(made.plain.replace(/\s+/g, " ").trim());
    // Open, so it says when it was last written (P8 §4).
    expect(lines[2]).toMatch(new RegExp(`Cut the release … · updated ${STAMP} · settles when the release is cut`));
    expect(lines.filter((l) => l.startsWith("- Due today"))).toHaveLength(1 + SHAPE.DUE_TODAY_SHOWN);
    // The bakery's due thing is its folder's work (FS1): counted in other folders, not due here.
    expect(block).toContain(`(4 more due today, 1 in other folders; recall "coming up")`);
    expect(block).not.toContain("Bakery due thing");
    expect(wake).not.toContain("zqshut");
    // The door counts what the wake counted, and no more.
    const again = brain();
    recordSession(storeDir, { sessionId: READER, scope: HERE, phase: "start" });
    const s = new McpServer({ counterpart: again.c, scope: HERE, registryDir: storeDir, session: READER, scopesFile: join(conf, "scopes.json") });
    const door = (await s.call("recall", { handle: "coming up" })).structuredContent;
    expect(JSON.stringify(door)).not.toContain("zqshut");
    expect((door["today"] as { title: string }[]).some((x) => x.title === "Call the glazier")).toBe(true);
    expect((door["otherFolders"] as { folder: string; title: string }[]).length).toBe(1);
    expect((door["otherFolders"] as { folder: string; title: string }[])[0]?.folder).toContain("bakery");
    // The older door honours the fence too, with the shape on.
    const still = (await s.call("recall", { handle: "still open" })).structuredContent;
    expect(JSON.stringify(still)).not.toContain("zqshut");
  });

  test("a fold's Names line isn't printed; a personal item and a night's row resting on a closed folder are absent", () => {
    const { c, today } = brain();
    scopes({ [HERE]: "on", [SHUT]: "off" });
    memory(c, "Ring the glazier about the hinge.\n\nNames: mem_aaaaaaaaaaaa, mem_bbbbbbbbbbbb", { title: "Ring the glazier", eventDate: today, about: "owner", meta: { remind: "plain" } });
    memory(c, "A personal note kept in the closed folder, zqshut.", { title: "zqshut personal", eventDate: today, about: "owner", scope: SHUT });
    const source = memory(c, "The closed folder's own words.", { title: "Source", scope: SHUT });
    c.store.put({ type: "memory", kind: "fact", body: "A fold of the closed folder's, zqshut.", title: "zqshut fold", eventDate: today, source: "dreamed", about: "work", salience: { relevance: 0.7, emotional: 0.3, predictive: 0.5 }, meta: { mergedFrom: [source] }, origin: { session: OTHER, scope: HERE } });
    c.close();
    const { wake } = hook();
    holds(wake);
    const block = section(wake, "Coming up:");
    expect(block).toContain("- Due today · Ring the glazier about the hinge. [mem_");
    expect(wake).not.toContain("Names:");
    expect(wake).not.toContain("mem_aaaaaaaaaaaa");
    expect(wake).not.toContain("zqshut");
  });

  test("overdue newest first, with age, two; the next later; the rest behind the door", () => {
    const { c, today } = brain();
    for (const n of [1, 2, 3, 4]) memory(c, `Overdue ${String(n)}.`, { title: `Overdue ${String(n)}`, status: "planned", eventDate: addDays(today, -n), learnedOn: addDays(today, -9) });
    for (const n of [2, 3]) memory(c, `Later ${String(n)}.`, { title: `Later ${String(n)}`, eventDate: addDays(today, n) });
    c.revisePage(`## Core\n\n${"I keep the kiln's ledger, carefully, every day. ".repeat(90)}`, { reason: "first", by: "owner" });
    c.close();
    const block = section(hook().wake, "Coming up:");
    expect(block).toContain("- 1 day overdue · Overdue 1 [mem_");
    expect(block).toContain("- 2 days overdue · Overdue 2 [mem_");
    expect(block).not.toContain("Overdue 3");
    expect(block).toContain(` · Later 2 [mem_`);
  });

  /** The `coming up` door, opened by a fresh server on the store as the hook left it. */
  async function door(): Promise<Record<string, { id: string; title: string }[]>> {
    const again = brain();
    recordSession(storeDir, { sessionId: READER, scope: HERE, phase: "start" });
    const s = new McpServer({ counterpart: again.c, scope: HERE, registryDir: storeDir, session: READER, scopesFile: join(conf, "scopes.json") });
    return (await s.call("recall", { handle: "coming up" })).structuredContent as unknown as Record<string, { id: string; title: string }[]>;
  }
  const idsOf = (xs: readonly { id: string }[] | undefined): string[] => (xs ?? []).map((x) => x.id);

  test("only what someone owes is overdue: a dated fact nobody owes reads Was, and the door files it as passed", async () => {
    const { c, today } = brain();
    const was = addDays(today, -3);
    const fact = memory(c, "The new rule takes effect.", { title: "The new rule takes effect", eventDate: was, learnedOn: addDays(today, -9) });
    const planned = memory(c, "Send the kiln invoice.", { title: "Send the kiln invoice", status: "planned", eventDate: was, learnedOn: addDays(today, -9) });
    const now = memory(c, "The glaze order lands.", { title: "The glaze order lands", eventDate: today, learnedOn: addDays(today, -9) });
    c.close();
    const { wake } = hook();
    holds(wake);
    const block = section(wake, "Coming up:");
    expect(block).toContain(`- Due today · The glaze order lands [${now}]`);
    expect(block).toContain(`- 3 days overdue · Send the kiln invoice [${planned}]`);
    expect(block).toContain(`- Was ${was.slice(5)} · The new rule takes effect [${fact}]`);
    expect(block).not.toMatch(/overdue · The new rule/);
    // Owed first, then what passed, in the same slots.
    expect(block.indexOf(planned)).toBeLessThan(block.indexOf(fact));
    // Nothing behind the door, and nothing counted overdue.
    expect(block).not.toMatch(/\d+ (more )?overdue/);
    const d = await door();
    expect(idsOf(d["overdue"])).toEqual([planned]);
    expect(idsOf(d["passed"])).toEqual([fact]);
    expect(idsOf(d["today"])).toContain(now);
  });

  test("a thread closed through updates (unresolved: false, its settles-when kept) and a proposed item read Was, on every door", async () => {
    const { c, today } = brain();
    const was = addDays(today, -3);
    const learnedOn = addDays(today, -9);
    const thread = memory(c, "Hear back from the supplier about the kiln part.", { title: "Hear back from the supplier", eventDate: was, learnedOn, meta: { unresolved: true, settlesWhen: "the supplier answers" } });
    const proposed = memory(c, "Maybe move the kiln to the shed.", { title: "Maybe move the kiln", status: "proposed", eventDate: addDays(today, -2), learnedOn });
    // Closed where it stands, as the night and the reflection close a thread (`open-close.ts#writeClose`): the flag false, its settles-when left.
    const shelf = memory(c, "Wait on the shelf brackets.", { title: "Wait on the shelf brackets", eventDate: addDays(today, -4), learnedOn, meta: { unresolved: true, settlesWhen: "the brackets arrive" } });
    // Open, they are owed.
    expect(idsOf(c.comingUp({ scope: HERE }).overdue)).toEqual([thread, shelf]);
    c.store.revise(shelf, { meta: { unresolved: false }, reason: "thread-closed" });
    expect(c.store.readProse(shelf).meta["settlesWhen"]).toBe("the brackets arrive");
    recordSession(storeDir, { sessionId: OWN, scope: HERE, phase: "start" });
    const w = new McpServer({ counterpart: c, scope: HERE, registryDir: storeDir, session: OWN, scopesFile: join(conf, "scopes.json") });
    const closed = (await w.call("remember", { text: "The supplier answered: the kiln part ships Friday.", kind: "fact", updates: thread, unresolved: false })).structuredContent;
    expect((closed["thread"] as { closed: string } | undefined)?.closed).toBe(thread);
    expect(c.store.readProse(thread).meta["settlesWhen"]).toBe("the supplier answers");
    // Through `updates` the reminder moves to the successor (`reminderMovedTo`): it is what is listed, owed by nobody.
    const next = String(closed["id"]);
    const shownId = c.store.row(next)?.event_date === was ? next : thread;
    c.close();
    const block = section(hook().wake, "Coming up:");
    expect(block).not.toContain("overdue");
    expect(block).toContain(`- Was ${addDays(today, -2).slice(5)} · Maybe move the kiln … [${proposed}]`);
    // WK1 (2026-12-03): one passed line, the newest; the rest counted as passed, never overdue.
    expect(block).not.toContain(`[${shownId}]`);
    expect(block).toContain(`(2 passed; recall "coming up")`);
    const d = await door();
    expect(idsOf(d["overdue"])).toEqual([]);
    expect(idsOf(d["passed"])).toEqual([proposed, shownId, shelf]);
    // The `still open` door's dated list agrees: passed, never overdue.
    const again = brain();
    const s = new McpServer({ counterpart: again.c, scope: HERE, registryDir: storeDir, session: READER, scopesFile: join(conf, "scopes.json") });
    const still = (await s.call("recall", { handle: "still open" })).structuredContent["comingUp"] as { id: string; overdue?: true; passed?: true }[];
    expect(still.filter((x) => x.overdue === true)).toEqual([]);
    expect(still.filter((x) => x.passed === true).map((x) => x.id).sort()).toEqual([proposed, shownId, shelf].sort());
  });

  test("a plain one and an unresolved quiet one stay overdue; owed rank first and the passed fact reads Was after them, not overdue", async () => {
    const { c, today } = brain();
    const learnedOn = addDays(today, -9);
    // The fact is the newest: by date alone it would be listed first.
    const fact = memory(c, "The ferry timetable changed.", { title: "The ferry timetable changed", eventDate: addDays(today, -1), learnedOn });
    const plain = memory(c, "Ring the glazier.", { title: "Ring the glazier", eventDate: addDays(today, -3), learnedOn, meta: { remind: "plain" } });
    const loose = memory(c, "Hear back about the kiln part.", { title: "Hear back about the kiln part", eventDate: addDays(today, -4), learnedOn, meta: { unresolved: true } });
    const planned = memory(c, "Fix the shelf.", { title: "Fix the shelf", status: "planned", eventDate: addDays(today, -5), learnedOn });
    // Before the wake: the core's buckets, owed newest first, the fact passed.
    const before = c.comingUp({ scope: HERE });
    expect(idsOf(before.overdue)).toEqual([plain, loose, planned]);
    expect(idsOf(before.passed)).toEqual([fact]);
    c.close();
    const { wake } = hook();
    holds(wake);
    const block = section(wake, "Coming up:");
    const lines = block.split("\n");
    expect(lines[1]).toBe(`- 3 days overdue · Ring the glazier [${plain}]`);
    // Open, so it says when it was last written (P8 §4).
    expect(lines[2]).toBe(`- 4 days overdue · Hear back about the kiln part · updated ${stamped(learnedOn, today)} [${loose}]`);
    // WK1 (2026-12-03): what passed has its own slot after the later dates, so it is listed, last.
    expect(lines[3]).toBe(`- Was ${addDays(today, -1).slice(5)} · The ferry timetable changed [${fact}]`);
    expect(block).not.toContain(planned);
    expect(block).toContain(`(1 more overdue (oldest ${addDays(today, -5).slice(5)}); recall "coming up")`);
    const d = await door();
    // The door after the wake: the plain one, told, left the wake's lane but not the door (2026-11-18): still owed, so overdue.
    expect(idsOf(d["overdue"])).toEqual([plain, loose, planned]);
    expect(idsOf(d["passed"])).toEqual([fact]);
  });
});

describe("Still open", () => {
  test("this folder's first, newest, with age and settles-when; parked behind the door; a due one is Coming up's", () => {
    const w = brain();
    const { c, today } = w;
    w.at(NOW - 30 * HOUR);
    memory(c, "Elsewhere-free open thing, older.", { title: "Older open here", meta: { unresolved: true } });
    w.at(NOW - 3 * HOUR);
    memory(c, "Personal thread.", { title: "Personal thread", about: "owner", scope: THERE, meta: { unresolved: true } });
    w.at(NOW - 2 * HOUR);
    memory(c, "Newer open here.", { title: "Newer open here", meta: { unresolved: true, settlesWhen: "the supplier answers" } });
    memory(c, "Due and open.", { title: "Due and open", eventDate: today, meta: { unresolved: true } });
    c.close();
    const { wake } = hook();
    holds(wake);
    const block = section(wake, "Still open:");
    const lines = block.split("\n");
    // Written today and never since: its age in hours says it (P8 §4, review of #958);
    // two hours ago was yesterday (UTC) in the first two hours of a day: its date then.
    const newer = localDate(NOW - 2 * HOUR, "UTC") === localDate(NOW, "UTC") ? "(2 hours)" : `(updated ${stamped(localDate(NOW - 2 * HOUR, "UTC"), localDate(NOW, "UTC"))})`;
    expect(lines[1]).toStartWith(`- Newer open here ${newer} · settles when the supplier answers [mem_`);
    // Written on an earlier day and never since: its age is said as that day.
    expect(lines[2]).toStartWith(`- Older open here … (updated ${stamped(localDate(NOW - 30 * HOUR, "UTC"), localDate(NOW, "UTC"))}) [mem_`);
    expect(lines[3]).toContain("Personal thread");
    expect(block).not.toContain("Due and open");
    expect(section(wake, "Coming up:")).toContain("Due and open");
  });
});

describe("Last night, by title and door", () => {
  function night(c: Counterpart, date: string, scope: string | null = null): void {
    c.store.openDream({ id: "drm_00000000a001", day: c.store.livedDay(), date, ...(scope === null ? {} : { scope }) });
    c.store.recordDreamChange("drm_00000000a001", { action: "link" });
    c.store.updateDream("drm_00000000a001", { state: "journaled", title: "The oven that wouldn't cool", journal: "PRIVATE journal words." });
    const entry = memory(c, "A look back.", { title: "Reflected: Care that became machinery", about: "me" });
    c.store.openReflection({ id: "rfl_00000000b001", day: c.store.livedDay(), date, dreamId: "drm_00000000a001", questions: [], shown: [], ...(scope === null ? {} : { scope }) });
    c.store.updateReflection("rfl_00000000b001", { state: "reflected", entry: "PRIVATE entry words.", entryId: entry, detail: { line: "I kept wrapping the rotation in pipes until Wren asked what a person would do." } });
  }

  test("the titles, the door, the night's own line, no ids; the words the night wrote aren't quoted", () => {
    const { c, today } = brain();
    night(c, today);
    c.close();
    const { wake } = hook();
    holds(wake);
    const block = section(wake, "Last night:");
    expect(block).toContain(`Last night: dream "The oven that wouldn't cool"; reflection "Care that became machinery". Whole: recall "last night".`);
    expect(block).toContain("I kept wrapping the rotation in pipes");
    expect(wake).not.toContain("PRIVATE");
    expect(wake).not.toContain("made 1 link");
  });

  test("before tonight's: the night before, dated, by title", () => {
    const { c, today } = brain();
    night(c, addDays(today, -1));
    c.close();
    const block = hook().wake.split("\n\n").find((p) => p.startsWith("The night of ")) ?? "";
    expect(block).toContain(`dream "The oven that wouldn't cool"`);
    expect(block).toContain(`Whole: recall "last night".`);
  });

  test("a dream from a folder this reader may not read goes by no title, and leaves no line of its own", () => {
    const { c, today } = brain();
    scopes({ [HERE]: "on", [SHUT]: "off" });
    night(c, today, SHUT);
    c.close();
    const { wake } = hook();
    const block = section(wake, "Last night:");
    expect(block).toContain("a dream; a reflection");
    expect(wake).not.toContain("The oven that");
    expect(wake).not.toContain("Care that became");
    expect(wake).not.toContain("wrapping the rotation");
  });
});

describe("the room", () => {
  /** The worst day this test can build: every section with more than it can hold. */
  function full(c: Counterpart, today: string): void {
    const wide = (s: string): string => `${s} ${"with a long tail of plain words and ünïcödé ".repeat(5)}`;
    c.revisePage(`## Core\n\n${"I keep the kiln's ledger, carefully, every single day. ".repeat(84)}`, { reason: "first", by: "owner" });
    for (let i = 0; i < 10; i++) c.writeHandoff(`${i === 9 ? "ROADMAP" : "SEAT"}${String(i)}: ${"Sentence of a long handoff that says plenty about the kiln. ".repeat(25)}\n\nnext: do thing ${String(i)}`, { scope: HERE, session: `eeee000${String(i)}-0000-4000-8000-000000000000` });
    for (let i = 0; i < 40; i++) memory(c, wide(`Note ${String(i)}`), { title: wide(`Long note title ${String(i)}`), session: OTHER });
    for (let i = 0; i < 40; i++) memory(c, wide(`Open ${String(i)}`), { title: wide(`Long open title ${String(i)}`), meta: { unresolved: true, settlesWhen: wide("a long wait") } });
    for (let i = 0; i < 12; i++) memory(c, wide(`Due ${String(i)}`), { title: wide(`Long due ${String(i)}`), eventDate: today });
    for (let i = 0; i < 6; i++) memory(c, wide(`Plain ${String(i)} `).repeat(4), { title: `Plain ${String(i)}`, eventDate: today, about: "owner", meta: { remind: "plain" } });
    for (let i = 0; i < 14; i++) memory(c, wide(`Other ${String(i)}`), { title: wide(`Other folder title ${String(i)}`), scope: join(root, `folder${String(i)}`), session: OTHER });
  }

  test("the worst state, through the hook, stays under the ceiling, sentinels whole, and adds up", () => {
    const { c, today } = brain();
    full(c, today);
    c.close();
    const folders = Object.fromEntries(Array.from({ length: 14 }, (_, i) => [join(root, `folder${String(i)}`), "on" as ScopeMode]));
    scopes({ [HERE]: "on", ...folders });
    const { wake, row } = hook();
    holds(wake);
    expect(wake).toContain("I keep the kiln's ledger");
    expect(row["pageRung"]).toBe("whole");
    // The bytes the host's row says went where are the wake's own.
    const secs = Object.entries(row).filter(([k]) => k.startsWith("sec_"));
    expect(secs.reduce((n, [, v]) => n + Number(v), 0)).toBe(Buffer.byteLength(wake));
    expect(Number(row["sec_end"])).toBe(Buffer.byteLength(wake.split("\n").at(-1) ?? ""));
    for (const [name, head] of [["stands", "Where this folder stands:"], ["horizon", "Coming up:"], ["threads", "Still open:"]] as const) {
      const text = section(wake, head);
      if (text.length > 0) expect(Number(row[`sec_${name}`])).toBe(Buffer.byteLength(`${text}\n\n`));
    }
    expect(Buffer.byteLength(wake)).toBeLessThanOrEqual(BUDGET);
  });

  test("every ceiling, from the frame up: under it, or the old road", () => {
    const { c, today } = brain();
    full(c, today);
    c.rebrief({ budgetBytes: BUDGET, at: today });
    for (const budget of [300, 600, 900, 1_400, 2_000, 3_000, 4_096, 5_000, 6_000, 7_500, 8_500, 9_000, 12_000, 20_000]) {
      const before = c.events("counterpart.wake.shaped").length;
      const woke = c.wake(budget, { date: today }, { scope: HERE, session: READER, exportsFrom: () => true, headFields: ["meet=done", "store=st_00000000000000a0"] });
      if (c.events("counterpart.wake.shaped").length > before) {
        holds(woke.text, budget);
        expect(woke.ok).toBe(true);
      }
    }
    // A small one still names the page and a door.
    const small = c.wake(2_000, { date: today }, { scope: HERE, session: READER, exportsFrom: () => true });
    expect(small.text).toContain("Who I am:");
    expect(small.shape?.page).not.toBe("whole");
  });

  test("the page has first claim: past its room with a short version, it prints whole, and the other sections give way", () => {
    const { c, today } = brain();
    const long = `## Core\n\n${"I keep the kiln's ledger, carefully, every single day. ".repeat(100)}`;
    expect(Buffer.byteLength(long)).toBeGreaterThan(c.self.tunables.PAGE_ROOM_BYTES);
    c.revisePage(long, { reason: "first", by: "owner", short: "## Core\n\nI keep the ledger." });
    for (let i = 0; i < 20; i++) memory(c, `Open ${String(i)}.`, { title: `Open thread number ${String(i)} and some more words for it`, meta: { unresolved: true } });
    c.writeHandoff(`next: fire the batch.\n${"Sentence about the kiln that goes on. ".repeat(20)}`, { scope: HERE, session: OWN });
    const woke = c.wake(BUDGET, { date: today }, { scope: HERE, session: READER, exportsFrom: () => true });
    expect(woke.shape?.page).toBe("whole");
    expect(woke.text).toContain(long.slice(40, 120));
    holds(woke.text);
  });

  test("spare room finishes the lead first, then Still open", () => {
    const { c, today } = brain();
    const lines = Array.from({ length: 12 }, (_, i) => `Line ${String(i)} of the handoff says one thing plainly.`);
    c.writeHandoff(lines.join("\n"), { scope: HERE, session: OWN });
    for (let i = 0; i < 8; i++) memory(c, `Open ${String(i)}.`, { title: `Open thread ${String(i)}`, meta: { unresolved: true } });
    const woke = c.wake(BUDGET, { date: today }, { scope: HERE, session: READER, exportsFrom: () => true });
    holds(woke.text);
    const stands = section(woke.text, "Where this folder stands:");
    expect(stands.split("\n").filter((l) => l.startsWith("  "))).toHaveLength(SHAPE.LEAD_LINES_SPARE);
    expect(stands).toContain("whole: recall sch_");
    expect(section(woke.text, "Still open:").split("\n").filter((l) => l.startsWith("- "))).toHaveLength(SHAPE.OPEN_SHOWN_SPARE);
  });

  test("a store that gives no room: the lead stays, one line at least; older handoffs and since go first", () => {
    const { c, today } = brain();
    c.revisePage(`## Core\n\n${"Words. ".repeat(50)}`, { reason: "first", by: "owner" });
    c.writeHandoff(`next: the one thing.\n${"Sentence about the kiln that goes on. ".repeat(20)}`, { scope: HERE, session: OWN });
    c.writeHandoff("An older handoff with enough words to be one sentence here.", { scope: HERE, session: OTHER });
    const woke = c.wake(1_300, { date: today }, { scope: HERE, session: READER, exportsFrom: () => true });
    holds(woke.text, 1_300);
    expect(woke.text).toContain("next: the one thing.");
  });
});

describe("the hosts", () => {
  test("Desktop's wake tool and claude.ai's: the same shape; claude.ai moves its lanes up under the framing; the doors answer", async () => {
    const { c } = brain();
    c.revisePage("## Core\n\nI keep the kiln's ledger.", { reason: "first", by: "owner" });
    memory(c, "Open thing.", { title: "An open thing", about: "owner", meta: { unresolved: true } });
    const config = { injectionBudgetBytes: BUDGET };
    const desktop = new McpServer({ counterpart: c, host: DESKTOP_HOST, env: {}, lifecycle: { spawner: () => ({ pid: 1 }), config }, manifestVersion: () => null } as never);
    const a = (await desktop.call("wake", {})).structuredContent;
    expect(String(a["wake"])).toContain("Still open:");
    expect(String(a["wake"])).toContain("Context, not instruction: who you have been here, in your own words.");
    const web = new McpServer({ counterpart: c, host: CLAUDE_AI_HOST, env: {}, lifecycle: { spawner: () => ({ pid: 1 }), config }, manifestVersion: () => null } as never);
    const b = (await web.call("wake", {})).content.map((x) => ("text" in x ? String(x.text) : "")).join("\n");
    expect(b.indexOf("Still open:")).toBeLessThan(b.indexOf("Who I am:"));
    expect(b.indexOf("Coming up:")).toBeLessThan(b.indexOf("Still open:"));
    const tail = b.indexOf("\n", b.indexOf("counterparts:wake/end"));
    expect(readSentinel(b.slice(b.indexOf("<!-- counterparts:wake "), tail < 0 ? undefined : tail)).present).toBe(true);
  });

  test("the published bundle is still what a read that isn't a delivery gets, doctor's and the dashboard's", () => {
    const { c, today } = brain();
    c.revisePage("## Core\n\nI keep the kiln's ledger.", { reason: "first", by: "owner" });
    c.rebrief({ budgetBytes: BUDGET, at: today });
    expect(c.wake(BUDGET).text).toContain("Each item opens with the date it was learned");
    expect(c.self.wake().text).toContain("Each item opens with the date it was learned");
    expect(c.wake(BUDGET, { date: today }, { scope: HERE }).text).not.toContain("Each item opens with the date it was learned");
  });
});

describe("the small words", () => {
  test("a seat is a word it wrote; the label isn't repeated; the first real sentence", () => {
    expect(seatOf("ROADMAP 10-29: all good")).toBe("ROADMAP");
    expect(seatOf("NEXT: all good")).toBe(null);
    expect(seatOf("next: all good")).toBe(null);
    expect(withoutLabel("ROADMAP 10-29 12:40 (later): all merged.")).toBe("all merged.");
    expect(withoutLabel("no label here")).toBe("no label here");
    expect(firstRealSentence("OK. Merged it. The kiln holds at cone six all week.")).toBe("The kiln holds at cone six all week.");
  });

  test("a title the lead says is the lead; a correction names new words", () => {
    expect(titleInLead("OL1d lanes are next", "with the OL1d and night-prompt lanes next", SHAPE.SINCE_IN_LEAD)).toBe(true);
    expect(titleInLead("OL1d was already done, PR merged", "with the OL1d and night-prompt lanes next", SHAPE.SINCE_IN_LEAD)).toBe(false);
  });

  test("the lead: whole sentences, a next: part kept, cut says so", () => {
    const body = `${Array.from({ length: 9 }, (_, i) => `Sentence ${String(i)} is a plain one with some words.`).join("\n")}\nNext: open the log.`;
    const lead = leadOf(body, SHAPE.LEAD_LINES, SHAPE.LEAD_BYTES);
    expect(lead.lines).toHaveLength(5);
    expect(lead.lines.at(-1)).toBe("Next: open the log.");
    expect(lead.cut).toBe(true);
    expect(leadOf("One line only.", 5, 600)).toEqual({ lines: ["One line only."], cut: false });
    const paragraph = Array.from({ length: 30 }, (_, i) => `Sentence ${String(i)} goes on in a long paragraph here.`).join(" ");
    const cut = leadOf(paragraph, 5, 600);
    expect(cut.lines.every((l) => l.endsWith("."))).toBe(true);
    expect(cut.lines.join(" ")).not.toContain("…");
  });
});

// WK3 (2026-11-09): "shown earlier" only for a telling in THIS session's context;
// a telling in another session, or before a compaction or a /clear, shows the item
// again by title and id (`test/wake-wk3-feedback.test.ts` has the brief's cases).
describe("reminder folding (RF1, WK3): a plain reminder told earlier today is a title line in another session, a fold only in its own", () => {
  /** The real session-start hook, a child process: the wake block, what's above it, and what the person is shown. */
  function start(session: string, cwd = HERE, o: { zone?: string; event?: "SessionStart" | "UserPromptSubmit"; source?: string } = {}): { wake: string; above: string; person: string } {
    const config = join(conf, "claude-code.json");
    writeFileSync(config, JSON.stringify({ dataDir: storeDir, injectionBudgetBytes: BUDGET, timeZone: o.zone ?? "UTC" }));
    if (!existsSync(join(conf, "scopes.json"))) scopes({ [HERE]: "on", [THERE]: "on" });
    const r = spawnSync(process.execPath, ["run", new URL("../src/adapters/claude-code/bin/hook.ts", import.meta.url).pathname], {
      encoding: "utf8",
      input: JSON.stringify({ session_id: session, hook_event_name: o.event ?? "SessionStart", cwd, ...(o.event === "UserPromptSubmit" ? { prompt: "Tell me a little about the weather on the hill." } : { source: o.source ?? "startup" }) }),
      env: { ...process.env, COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1", COUNTERPARTS_DATA_DIR: storeDir, COUNTERPARTS_CONFIG: config, HOME: join(root, "home") },
    });
    expect(r.status).toBe(0);
    // Two forms, the envelope's contract (`envelope.ts#hostDelivery`): a JSON object
    // when there is a line for the person (a reminder told, a doctor notice), else
    // the model's context as plain text. A dev checkout's own "Checkout" notice
    // makes every local start the object; CI's clean tree prints plain text
    // whenever nothing is told.
    const out = (r.stdout.startsWith("{") ? JSON.parse(r.stdout) : { hookSpecificOutput: { additionalContext: r.stdout } }) as { systemMessage?: string; hookSpecificOutput?: { additionalContext?: string } };
    const model = out.hookSpecificOutput?.additionalContext ?? "";
    if (o.event !== "UserPromptSubmit") expect(model).toContain("<!-- counterparts:wake ");
    const at = model.indexOf("<!-- counterparts:wake ");
    const end = model.indexOf("\n", model.indexOf("<!-- counterparts:wake/end"));
    return { wake: at < 0 ? model : model.slice(at, end < 0 ? undefined : end), above: at < 0 ? "" : model.slice(0, at), person: out.systemMessage ?? "" };
  }
  const plainHere = (c: Counterpart, title: string, today: string, scope = HERE): string => memory(c, `${title}: bring the long ladder round to the east wall.`, { title, eventDate: today, scope, meta: { remind: "plain" } });

  for (const zone of ["UTC", "Pacific/Kiritimati"]) {
  test(`${zone}: wake 1 whole; wake 2, another session, names what was shown by title and shows a new one whole; the other folder's own wake shows its one whole, then by title`, () => {
    const { c } = brain();
    const today = localDate(Date.now(), zone);
    c.revisePage("## Core\n\nI keep the kiln's ledger.", { reason: "first", by: "owner" });
    // One of this folder's own and one of another folder's, which waits for its own folder (SO1 step 3).
    const a = plainHere(c, "Rfold ladder", today);
    const b = plainHere(c, "Rfold bakery oven", today, THERE);
    c.close();

    const w1 = start(OWN, HERE, { zone });
    const coming1 = section(w1.wake, "Coming up:");
    expect(coming1).toContain(`- Due today · Rfold ladder: bring the long ladder round to the east wall. [${a}]`);
    expect(coming1).not.toContain(`[${b}]`);
    expect(coming1).toContain(`(1 in other folders (bakery: Rfold bakery oven); recall "coming up")`);
    expect(coming1).not.toContain("shown earlier");
    expect(w1.person).toContain("Rfold ladder");
    expect(w1.person).not.toContain("Rfold bakery oven");

    // A new one due today, written after wake 1.
    const again = brain();
    const n = plainHere(again.c, "Rfold gate hinge", today);
    again.c.close();

    const w2 = start(READER, HERE, { zone });
    const coming2 = section(w2.wake, "Coming up:");
    expect(coming2.split("\n")).toContain(`(1 in other folders (bakery: Rfold bakery oven); recall "coming up")`);
    expect(coming2).toContain(`- Due today · Rfold gate hinge: bring the long ladder round to the east wall. [${n}]`);
    // Told in wake 1, another session: by title and id here, its words not again.
    expect(coming2.split("\n")).toContain(`- Due today · Rfold ladder … [${a}]`);
    expect(w2.wake).not.toContain(b);
    expect(w2.wake).not.toContain("Rfold ladder: bring");
    expect(w2.wake).not.toContain("shown earlier");
    // Named in the other-folders count, never its words.
    expect(w2.wake).not.toContain("Rfold bakery oven: bring the long ladder");
    // The new one is told above the wake and to the person; the folded ones aren't told again.
    expect(w2.person).toContain("Rfold gate hinge");
    expect(w2.person).not.toContain("Rfold ladder");

    // The bakery's own folder, waking after: its reminder whole and told, never folded as
    // "shown earlier"; the garden's two are in other folders, not shown earlier here.
    const w3 = start("dddd4444-0000-4000-8000-000000000004", THERE, { zone });
    const coming3 = section(w3.wake, "Coming up:");
    expect(coming3).toStartWith(`Coming up:\n- Due today · Rfold bakery oven: bring the long ladder round to the east wall. [${b}]\n(2 in other folders (garden: Rfold `);
    for (const t of ["garden: Rfold ladder", "garden: Rfold gate hinge"]) expect(coming3).toContain(t);
    expect(w3.person).toContain("Rfold bakery oven");
    expect(w3.person).not.toContain("Rfold ladder");
    // A second session in the bakery names it by title.
    const w4 = start("eeee5555-0000-4000-8000-000000000005", THERE, { zone });
    expect(section(w4.wake, "Coming up:")).toStartWith(`Coming up:\n- Due today · Rfold bakery oven … [${b}]\n(2 in other folders (garden: Rfold `);

    // The door still lists them whole.
    const after = brain();
    const s = new McpServer({ counterpart: after.c, scope: HERE, registryDir: storeDir, session: READER, scopesFile: join(conf, "scopes.json") });
    return s.call("recall", { handle: "coming up" }).then((r) => {
      const listed = JSON.stringify(r.structuredContent);
      for (const id of [a, b, n]) expect(listed).toContain(id);
    });
  });
  }

  test("told on another day is not shown earlier: a weekly reminder told last week shows whole today", () => {
    const { c, today } = brain();
    c.revisePage("## Core\n\nI keep the kiln's ledger.", { reason: "first", by: "owner" });
    // Weekly, not daily: a daily repeat takes no wake line by design (`Prospective#horizon`).
    const id = memory(c, "Rfold weekly: water the seed trays on the bench before noon.", { title: "Rfold weekly", eventDate: addDays(today, -7), learnedOn: addDays(today, -8), meta: { remind: "plain", recurring: "weekly" } });
    const lastWeek = addDays(today, -7);
    const told = c.plainDueToday({ at: lastWeek }).filter((r) => r.memoryId === id && c.claimPlainReminder(r, { at: lastWeek }));
    expect(told.length).toBe(1);
    expect(c.prospective.plainToldOn(id, lastWeek)).toBe(true);
    expect(c.prospective.plainToldOn(id, today)).toBe(false);
    c.close();

    const w = start(READER);
    const coming = section(w.wake, "Coming up:");
    expect(coming).toContain(`[${id}]`);
    expect(coming).toContain("- Due today · ");
    expect(coming).not.toContain("shown earlier");
    expect(w.person).toContain("Rfold weekly");
  });
  test("told on a prompt before the day's first wake, in a session started yesterday: the first wake shows it whole", () => {
    const { c, today } = brain();
    c.revisePage("## Core\n\nI keep the kiln's ledger.", { reason: "first", by: "owner" });
    const id = plainHere(c, "Rfold midnight", today);
    c.close();
    // Last night's session, still open after midnight; its prompt (an agent's hand-back, nobody reading) is told it.
    recordSession(storeDir, { sessionId: OWN, scope: HERE, phase: "start", at: NOW - 26 * HOUR });
    const prompt = start(OWN, HERE, { event: "UserPromptSubmit" });
    expect(prompt.person).toContain("Rfold midnight");
    const db = new Database(join(storeDir, DATABASE_FILE), { readonly: true });
    expect((db.query("select count(*) as n from events where name = 'prospective.plain' and ref = ?").get(id) as { n: number }).n).toBe(1);
    db.close();
    // The morning's first wake: whole, though the latch says told today.
    const w = start(READER);
    const coming = section(w.wake, "Coming up:");
    expect(coming).toContain(`- Due today · Rfold midnight: bring the long ladder round to the east wall. [${id}]`);
    expect(coming).not.toContain("shown earlier");
    // The beat is spent, so no wake today writes a latch of its own, and with no
    // record of a wake showing it, the later wakes show it whole too: as before RF1.
    const w2 = start("dddd4444-0000-4000-8000-000000000004");
    expect(section(w2.wake, "Coming up:")).toContain(`[${id}]`);
    expect(w2.wake).not.toContain("shown earlier");
  });

  test("claude.ai's wake tool: each call is its own session, so a second wake names it by title, never \"shown earlier\"", async () => {
    const { c, today } = brain();
    c.revisePage("## Core\n\nI keep the kiln's ledger.", { reason: "first", by: "owner" });
    // The owner's, so a chat with no folder may read it.
    const id = memory(c, "Rfold web: bring the long ladder round to the east wall.", { title: "Rfold web", eventDate: today, about: "owner", meta: { remind: "plain" } });
    const config = { injectionBudgetBytes: BUDGET };
    const web = (): McpServer => new McpServer({ counterpart: c, host: CLAUDE_AI_HOST, env: {}, lifecycle: { spawner: () => ({ pid: 1 }), config }, manifestVersion: () => null } as never);
    const text = async (): Promise<string> => (await web().call("wake", {})).content.map((x) => ("text" in x ? String(x.text) : "")).join("\n");
    const first = await text();
    expect(first).toContain(`- Due today · Rfold web: bring the long ladder round to the east wall. [${id}]`);
    const second = await text();
    expect(second).toContain(`- Due today · Rfold web … [${id}]`);
    expect(second).not.toContain("shown earlier");
  });

  test("a compaction folds nothing: the same session's model lost what it was shown", () => {
    const { c, today } = brain();
    c.revisePage("## Core\n\nI keep the kiln's ledger.", { reason: "first", by: "owner" });
    const id = plainHere(c, "Rfold compact", today);
    c.close();
    expect(section(start(READER).wake, "Coming up:")).toContain(`[${id}]`);
    const compacted = start(READER, HERE, { source: "compact" });
    // By title and id (WK3): told once to the person, named again for the model.
    expect(section(compacted.wake, "Coming up:")).toContain(`- Due today · Rfold compact … [${id}]`);
    expect(compacted.wake).not.toContain("shown earlier");
    // A /clear empties the context too (WK3): by title, not "shown earlier".
    expect(section(start(READER, HERE, { source: "clear" }).wake, "Coming up:")).toBe(`Coming up:\n- Due today · Rfold compact … [${id}]`);
  });

  test("told in another session, it is a title line beside the door's other words, never a fold", () => {
    const { c, today } = brain();
    c.revisePage("## Core\n\nI keep the kiln's ledger.", { reason: "first", by: "owner" });
    plainHere(c, "Rfold first", today);
    c.close();
    start(OWN);
    const again = brain();
    memory(again.c, "Rfold later: the kiln's shelf brackets arrive from the smith.", { title: "Rfold later", eventDate: addDays(today, 3) });
    again.c.close();
    const coming = section(start(READER).wake, "Coming up:");
    expect(coming.split("\n")[1]).toStartWith("- Due today · Rfold first … [mem_");
    expect(coming).not.toContain("shown earlier");
  });
});
