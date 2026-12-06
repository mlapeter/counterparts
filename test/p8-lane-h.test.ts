/**
 * P8 LANE H (2026-12-06): a handoff line says what its session did after it,
 * from metadata only; a quiet dated item not in the owner's words says
 * "unconfirmed"; Coming up's updated-day runs restart at each kind of line.
 *
 *   1. A handoff the session's last turn wrote says nothing more. One the
 *      session went on after says how many turns, and that it ended (or is
 *      still open), with the last turn's time. No word of the log is printed.
 *   2. Older handoff lines say it too.
 *   3. `remind: "plain"` with `saidBy: "inferred"` or an unreadable speaker is
 *      stored quiet and shows "unconfirmed" in Coming up; the owner's confirm
 *      takes it off; an owner's own quiet item never has it. A dated open item
 *      past the horizon shows it in Still open.
 *   4. Coming up: a due-today line and the overdue line under it with the same
 *      updated day each say it.
 *
 * Through the doors: MCP `session_end` and `remember`, the real Stop and
 * SessionEnd hook methods, the SessionStart hook (a child process) for the
 * wake. Hermetic: a fresh temp dir per test, removed after. Every word is
 * invented placeholder prose.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { McpServer } from "../src/adapters/mcp/index.js";
import { setScope, writeScopes } from "../src/adapters/scopes.js";
import type { ScopeVerdict } from "../src/adapters/scopes.js";
import { ClaudeCodeAdapter } from "../src/adapters/claude-code/hooks.js";
import type { HookInput } from "../src/adapters/claude-code/hooks.js";
import { parseTranscript } from "../src/adapters/claude-code/transcript.js";
import { recordSession } from "../src/adapters/sessions.js";
import { Counterpart } from "../src/core/counterpart.js";
import { WAKE_SHAPE_KEY } from "../src/core/counterpart-wake-shape.js";
import { REMIND_QUIETED_META, unconfirmedOf } from "../src/core/prospective/index.js";
import { addDays, localDate, localStamp } from "../src/core/time.js";

const BUDGET = 9_000;
const MIN = 60_000;
const HOUR = 60 * MIN;
const OWN = "aaaa1111-0000-4000-8000-000000000001";
const OLDER = "dddd4444-0000-4000-8000-000000000004";
const READER = "cccc3333-0000-4000-8000-000000000003";
const ZONE = "UTC";

let root: string;
let storeDir: string;
let conf: string;
let HERE: string;
const open: { close(): void }[] = [];

beforeEach(() => {
  process.env["COUNTERPARTS_REQUIRE_EXPLICIT_DIR"] = "1";
  root = realpathSync(mkdtempSync(join(existsSync("/tmp") ? "/tmp" : tmpdir(), "cp-p8h-")));
  storeDir = join(root, "store");
  conf = join(root, "conf");
  HERE = join(root, "garden");
  for (const d of [HERE, conf]) mkdirSync(d, { recursive: true });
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

function brain(): { c: Counterpart; at(t: number): void; now(): number } {
  let clock = NOW;
  const c = Counterpart.open({ dir: storeDir, now: () => clock, timeZone: ZONE, budgetBytes: BUDGET });
  open.push(c);
  c.store.setMeta(WAKE_SHAPE_KEY, "on");
  return { c, at: (t) => void (clock = t), now: () => clock };
}

function adapter(w: { c: Counterpart }, t: number): ClaudeCodeAdapter {
  return new ClaudeCodeAdapter({
    counterpart: w.c,
    config: { dataDir: storeDir, injectionBudgetBytes: BUDGET, timeZone: ZONE },
    configPath: join(conf, "claude-code.json"),
    now: () => t,
    scope: { mode: "on", matched: HERE, entry: null } as ScopeVerdict,
    command: "/bin/true",
    args: ["runner"],
    spawner: () => ({ pid: 4242 }),
  });
}

function turnsOf(words: string, t: number): HookInput["turns"] {
  const entries = [
    { type: "user", userType: "external", origin: { kind: "human" }, promptSource: "typed", message: { role: "user", content: words }, timestamp: new Date(t).toISOString() },
    { type: "assistant", message: { role: "assistant", model: "claude-test", content: [{ type: "text", text: "A reply, in a few plain words." }] }, timestamp: new Date(t + 1_000).toISOString() },
  ];
  return parseTranscript(entries.map((e) => JSON.stringify(e)).join("\n")).turns;
}

/** A turn-end of `session` at `t`, through the real Stop hook. */
function turn(w: { c: Counterpart; at(t: number): void }, session: string, words: string, t: number): void {
  w.at(t);
  recordSession(storeDir, { sessionId: session, scope: HERE, phase: "start", at: t });
  adapter(w, t).stop({ sessionId: session, scope: HERE, turns: turnsOf(words, t), at: w.c.store.today() } as HookInput);
}

/** The host closing `session` at `t`, through the real SessionEnd hook. */
function end(w: { c: Counterpart; at(t: number): void }, session: string, t: number): void {
  w.at(t);
  adapter(w, t).sessionEnd({ sessionId: session, scope: HERE, turns: [], at: w.c.store.today() } as HookInput);
}

/** A handoff left through MCP `session_end`, as a session leaves one. */
async function handoff(w: { c: Counterpart; at(t: number): void; now(): number }, session: string, body: string, t: number): Promise<string> {
  w.at(t);
  const s = new McpServer({ counterpart: w.c, session, scope: HERE, now: () => w.now() });
  const out = (await s.call("session_end", { session, memories: [], handoff: body })).structuredContent;
  expect(JSON.stringify(out)).toContain("sch_");
  return String(/sch_[0-9a-f]+/.exec(JSON.stringify(out))?.[0]);
}

/** The real SessionStart hook, a child process, on the store as it stands. */
function hook(budget = BUDGET, session = READER): string {
  const config = join(conf, "claude-code.json");
  writeFileSync(config, JSON.stringify({ dataDir: storeDir, injectionBudgetBytes: budget, timeZone: ZONE }));
  if (!existsSync(join(conf, "scopes.json"))) writeScopes(join(conf, "scopes.json"), setScope(null, HERE, "on", { at: "2026-09-22" }));
  const r = spawnSync(process.execPath, ["run", new URL("../src/adapters/claude-code/bin/hook.ts", import.meta.url).pathname], {
    encoding: "utf8",
    input: JSON.stringify({ session_id: session, hook_event_name: "SessionStart", source: "startup", cwd: HERE }),
    env: { ...process.env, COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1", COUNTERPARTS_DATA_DIR: storeDir, COUNTERPARTS_CONFIG: config, HOME: join(root, "home") },
  });
  expect(r.status).toBe(0);
  const full = r.stdout.startsWith("{") ? String((JSON.parse(r.stdout) as { hookSpecificOutput?: { additionalContext?: string } }).hookSpecificOutput?.additionalContext ?? "") : r.stdout;
  const at = full.indexOf("<!-- counterparts:wake ");
  const stop = full.indexOf("\n", full.indexOf("<!-- counterparts:wake/end"));
  return at < 0 ? full : full.slice(at, stop < 0 ? undefined : stop);
}

/** The brain's bundle brought up to date and the store closed, as a boundary's worker leaves it. */
function settle(w: { c: Counterpart }): void {
  w.c.rebrief({ budgetBytes: BUDGET, at: w.c.store.today() });
  w.c.close();
}

function section(wake: string, head: string): string {
  return wake.split("\n\n").find((p) => p.startsWith(head)) ?? "";
}

const clock = (t: number): string => localStamp(t, ZONE).split(" ")[1] ?? "";
/** The clause's clock: its date too when the last turn-end isn't on the handoff's day. */
const clockFrom = (t: number, from: number): string => (localDate(t, ZONE) === localDate(from, ZONE) ? clock(t) : localStamp(t, ZONE));

describe("H0: what a handoff's session did after it", () => {
  test("written in the session's last turn: nothing more is said", async () => {
    const w = brain();
    const t0 = NOW - 3 * HOUR;
    turn(w, OWN, "Let's wrap up the seed order for today.", t0);
    await handoff(w, OWN, "next: order the bean seeds (waiting on the catalogue)\nThe beds are dug.", t0 + MIN);
    // The Stop that closes the turn the handoff was written in.
    turn(w, OWN, "Thanks, that's all.", t0 + 2 * MIN);
    end(w, OWN, t0 + 3 * MIN);
    settle(w);
    const stands = section(hook(), "Where this folder stands:");
    expect(stands).toContain("Handoff, session aaaa1111,");
    expect(stands).toMatch(/\(\d+ hours old\)\. recall sch_/);
    expect(stands).not.toContain("more turn");
  });

  test("the session went on and ended: turns after and the last turn's time; no log words", async () => {
    const w = brain();
    const t0 = NOW - 5 * HOUR;
    turn(w, OWN, "Let's write the handoff before the next part.", t0);
    await handoff(w, OWN, "next: order the bean seeds (waiting on the catalogue)\nThe beds are dug.", t0 + MIN);
    turn(w, OWN, "Now the compost bins, zqlogwords one.", t0 + 2 * MIN);
    turn(w, OWN, "And the hedge, zqlogwords two.", t0 + 30 * MIN);
    turn(w, OWN, "Then the shed roof, zqlogwords three.", t0 + 60 * MIN);
    turn(w, OWN, "Last, the water butt, zqlogwords four.", t0 + 90 * MIN);
    end(w, OWN, t0 + 2 * HOUR);
    settle(w);
    const wake = hook();
    const stands = section(wake, "Where this folder stands:");
    // Three turns after the one that wrote it; the last turn-end's time, not the close's.
    const head = stands.split("\n").find((l) => l.startsWith("Handoff, ")) ?? "";
    expect(head).toContain(`old; then 3 more turns, ended ${clockFrom(t0 + 90 * MIN, t0 + MIN)}`);
    expect(wake).not.toContain("zqlogwords");
    // "Last said" carries no clause.
    expect(stands.split("\n").find((l) => l.startsWith("Last said ")) ?? "").toMatch(/\(recall "last exchange"\)$/);
  });

  test("silent: a couple of quick turns after the handoff, then the end, is no cause", async () => {
    const w = brain();
    const t0 = NOW - 3 * HOUR;
    turn(w, OWN, "Write the handoff now please.", t0);
    await handoff(w, OWN, "next: order the bean seeds\nThe beds are dug.", t0 + MIN);
    turn(w, OWN, "Thanks.", t0 + 2 * MIN);
    turn(w, OWN, "One more thing, the hose.", t0 + 5 * MIN);
    turn(w, OWN, "And the tap.", t0 + 10 * MIN);
    end(w, OWN, t0 + 11 * MIN);
    settle(w);
    const stands = section(hook(), "Where this folder stands:");
    expect(stands).toContain("Handoff, session aaaa1111,");
    expect(stands).not.toContain("more turn");
    expect(stands).not.toContain("later session");
  });

  test("cause by turns: five quick turns after the handoff", async () => {
    const w = brain();
    const t0 = NOW - 3 * HOUR;
    turn(w, OWN, "Write the handoff now please.", t0);
    await handoff(w, OWN, "next: order the bean seeds\nThe beds are dug.", t0 + MIN);
    turn(w, OWN, "Thanks.", t0 + 2 * MIN);
    for (let k = 1; k <= 5; k++) turn(w, OWN, `Quick follow-up number ${String(k)}.`, t0 + (2 + k) * MIN);
    end(w, OWN, t0 + 9 * MIN);
    settle(w);
    const head = section(hook(), "Where this folder stands:").split("\n").find((l) => l.startsWith("Handoff, ")) ?? "";
    expect(head).toContain(`old; then 5 more turns, ended ${clockFrom(t0 + 7 * MIN, t0 + MIN)}`);
  });

  test("cause by a later session: another session captured here after the handoff", async () => {
    const w = brain();
    const t0 = NOW - 5 * HOUR;
    turn(w, OWN, "Write the handoff now please.", t0);
    await handoff(w, OWN, "next: order the bean seeds\nThe beds are dug.", t0 + MIN);
    turn(w, OWN, "Thanks.", t0 + 2 * MIN);
    end(w, OWN, t0 + 3 * MIN);
    turn(w, OLDER, "Checking on the beds in a new session.", t0 + HOUR);
    end(w, OLDER, t0 + HOUR + MIN);
    settle(w);
    const head = section(hook(), "Where this folder stands:").split("\n").find((l) => l.startsWith("Handoff, ")) ?? "";
    expect(head).toContain("old; 1 later session here)");
    expect(head).not.toContain("more turn");
  });

  test("still open: said so (cause: 30 minutes past the handoff)", async () => {
    const w = brain();
    const t0 = NOW - 2 * HOUR;
    turn(w, OWN, "Write the handoff now please.", t0);
    await handoff(w, OWN, "next: order the bean seeds\nThe beds are dug.", t0 + MIN);
    turn(w, OWN, "Carry on with the hedge.", t0 + 2 * MIN);
    turn(w, OWN, "And the shed.", t0 + 20 * MIN);
    turn(w, OWN, "And the gate.", t0 + 45 * MIN);
    settle(w);
    const stands = section(hook(), "Where this folder stands:");
    expect(stands).toContain("old; then 2 more turns, still open");
  });

  test("stepped down (past 12 hours, a session here since): the pointer line says it too", async () => {
    const w = brain();
    const t0 = NOW - 30 * HOUR;
    turn(w, OWN, "Write the handoff now please.", t0);
    await handoff(w, OWN, "next: order the bean seeds\nThe beds are dug.", t0 + MIN);
    turn(w, OWN, "Carry on with the hedge.", t0 + 2 * MIN);
    turn(w, OWN, "And the shed.", t0 + 20 * MIN);
    turn(w, OWN, "And the gate.", t0 + 40 * MIN);
    end(w, OWN, t0 + HOUR);
    // Another session worked here since, and left a memory.
    const t1 = NOW - 3 * HOUR;
    turn(w, OLDER, "The netting is up on the brassicas now.", t1);
    w.at(t1 + MIN);
    const out = (await new McpServer({ counterpart: w.c, session: OLDER, scope: HERE, now: () => w.now() }).call("remember", { title: "Netting up on the brassicas", text: "The netting went up on the brassica bed by the gate today." })).structuredContent;
    expect(out["stored"]).toBe(true);
    end(w, OLDER, t1 + 2 * MIN);
    settle(w);
    const stands = section(hook(), "Where this folder stands:");
    const pointer = stands.split("\n").find((l) => l.startsWith("Last handoff, ")) ?? "";
    expect(pointer).toContain(`old; then 2 more turns, ended ${clockFrom(t0 + 40 * MIN, t0 + MIN)}; 1 session here since): recall sch_`);
  });

  test("an older handoff's line says it too", async () => {
    const w = brain();
    const t0 = NOW - 20 * HOUR;
    turn(w, OLDER, "BENCH: start.", t0);
    await handoff(w, OLDER, "BENCH: the bench waits on the soil test.", t0 + MIN);
    turn(w, OLDER, "More bench work.", t0 + 2 * MIN);
    turn(w, OLDER, "Even more bench work.", t0 + 40 * MIN);
    turn(w, OLDER, "Last bench work.", t0 + 50 * MIN);
    end(w, OLDER, t0 + HOUR);
    const t1 = NOW - 2 * HOUR;
    turn(w, OWN, "GARDEN: start.", t1);
    await handoff(w, OWN, "GARDEN: next is the bean order.", t1 + MIN);
    turn(w, OWN, "Done.", t1 + 2 * MIN);
    end(w, OWN, t1 + 3 * MIN);
    settle(w);
    const stands = section(hook(), "Where this folder stands:");
    expect(stands).toContain("Older handoffs: 1");
    const older = stands.split("\n").find((l) => l.startsWith("- BENCH:")) ?? "";
    // The count alone on an older line; the lead's line carries the clock.
    // GARDEN's session captured here after BENCH's handoff: a later session, said too.
    expect(older).toMatch(/\(\d\d-\d\d; then 2 more turns; 1 later session here; sch_[0-9a-f]+\)$/);
  });
});

describe("unconfirmed: a quiet dated item not in the owner's words", () => {
  test("inferred or an unreadable speaker says it in Coming up; the owner's confirm takes it off; the owner's own quiet item never has it", async () => {
    const w = brain();
    const s = new McpServer({ counterpart: w.c, session: OWN, scope: HERE, now: () => w.now() });
    const today = w.c.store.today();
    const soon = addDays(today, 3);
    const write = async (args: Record<string, unknown>): Promise<string> => {
      const out = (await s.call("remember", args)).structuredContent;
      expect(out["stored"]).toBe(true);
      return String(out["id"]);
    };
    const inferred = await write({ title: "Renew the allotment lease", text: "The allotment lease seems to need renewing.", eventDate: soon, remind: "plain", saidBy: "inferred" });
    const letter = await write({ title: "File the water rebate form", text: "A letter says the water rebate form must be filed.", eventDate: soon, remind: "plain", saidBy: "the council" });
    const owners = await write({ title: "Sow the winter beans", text: "Sow the winter beans this week.", eventDate: soon, saidBy: "owner" });
    // The mark is on the row for the unreadable speaker (its said_by is empty).
    expect(JSON.parse(w.c.store.row(letter)?.meta ?? "{}")[REMIND_QUIETED_META]).toBe(true);
    expect(w.c.store.row(letter)?.said_by ?? null).toBeNull();
    settle(w);
    const coming = section(hook(), "Coming up:").split("\n");
    expect(coming.find((l) => l.includes(inferred))).toContain("Renew the allotment lease · unconfirmed");
    expect(coming.find((l) => l.includes(letter))).toContain(" · unconfirmed");
    expect(coming.find((l) => l.includes(owners))).not.toContain("unconfirmed");

    // The owner confirms: a plain head, no mark.
    const w2 = brain();
    const s2 = new McpServer({ counterpart: w2.c, session: OWN, scope: HERE, now: () => w2.now() });
    const confirmed = String((await s2.call("remember", { updates: letter, title: "File the water rebate form", text: "The water rebate form must be filed; I checked the letter.", remind: "plain", saidBy: "owner" })).structuredContent["id"]);
    settle(w2);
    // A plain reminder is said on its day; until then the row is what says it.
    const wake = hook();
    expect(wake).not.toContain("File the water rebate form · unconfirmed");
    const reopened = Counterpart.open({ dir: storeDir, timeZone: ZONE, budgetBytes: BUDGET });
    open.push(reopened);
    const row = reopened.store.row(confirmed);
    expect(row?.said_by).toBe("owner");
    expect(JSON.parse(row?.meta ?? "{}")[REMIND_QUIETED_META]).toBeUndefined();
    expect(unconfirmedOf(row as NonNullable<typeof row>)).toBe(false);
  });

  test("the hand-back path marks it too: session_end's memories", async () => {
    const w = brain();
    const s = new McpServer({ counterpart: w.c, session: OWN, scope: HERE, now: () => w.now() });
    // Inside Coming up's horizon (a later date past it is "Since" news, not a dated line).
    const soon = addDays(w.c.store.today(), 2);
    const out = (await s.call("session_end", { session: OWN, memories: [{ title: "Book the rotavator hire", content: "The rotavator hire probably needs booking before the dig.", kind: "fact", eventDate: soon, remind: "plain", saidBy: "inferred" }] })).structuredContent;
    const id = /mem_[0-9a-f]{12}/.exec(JSON.stringify(out))?.[0] ?? "";
    expect(id).not.toBe("");
    const row = w.c.store.row(id);
    expect(JSON.parse(row?.meta ?? "{}")[REMIND_QUIETED_META]).toBe(true);
    expect(unconfirmedOf(row as NonNullable<typeof row>)).toBe(true);
    settle(w);
    const line = section(hook(), "Coming up:").split("\n").find((l) => l.includes(id)) ?? "";
    expect(line).toContain("Book the rotavator hire · unconfirmed");
  });

  test("a dated open item past the horizon says it in Still open", async () => {
    const w = brain();
    const s = new McpServer({ counterpart: w.c, session: OWN, scope: HERE, now: () => w.now() });
    const far = addDays(w.c.store.today(), 90);
    const id = String((await s.call("remember", { title: "Replace the greenhouse panes", text: "The greenhouse panes probably want replacing before spring.", eventDate: far, saidBy: "inferred", unresolved: true })).structuredContent["id"]);
    settle(w);
    const wake = hook();
    const line = wake.split("\n").find((l) => l.includes(id) && l.startsWith("- ")) ?? "";
    expect(line).toContain("Replace the greenhouse panes");
    expect(line).toContain(" · unconfirmed");
  });
});

describe("Coming up: an updated day per kind of line", () => {
  test("a due-today line and the overdue line under it each say their updated day", async () => {
    const w = brain();
    const today = w.c.store.today();
    const yesterday = addDays(today, -1);
    const s = new McpServer({ counterpart: w.c, session: OWN, scope: HERE, now: () => w.now() });
    const write = async (args: Record<string, unknown>): Promise<string> => {
      const out = (await s.call("remember", args)).structuredContent;
      expect(out["stored"]).toBe(true);
      return String(out["id"]);
    };
    const due = await write({ title: "Water the seedlings", text: "Water the tomato seedlings in the cold frame before noon.", eventDate: today, unresolved: true, saidBy: "owner" });
    const late = await write({ title: "Turn the compost", text: "Turn the compost heap by the shed and check its moisture.", eventDate: yesterday, unresolved: true, saidBy: "owner" });
    settle(w);
    const coming = section(hook(), "Coming up:").split("\n");
    const a = coming.find((l) => l.includes(due)) ?? "";
    const b = coming.find((l) => l.includes(late)) ?? "";
    expect(a).toContain("· updated ");
    expect(b).toContain("overdue");
    expect(b).toContain("· updated ");
  });
});
