/**
 * P8 LANE H (2026-12-06): a quiet dated item not in the owner's words says
 * "unconfirmed"; Coming up's updated-day runs restart at each kind of line; and
 * `handoff/after.ts`, an internal helper (H0's wake clause was dropped the same
 * day), says what a handoff's session did after it, for H1.
 *
 *   1. The helper, by the board's rule (2 owner turns or 15 minutes after the
 *      write, or a later session here): nothing for a last-turn handoff; cause
 *      by owner turns, by time, by a later session; the prepper-box shape. The
 *      wake renders none of it.
 *   2. `remind: "plain"` with `saidBy: "inferred"` or an unreadable speaker is
 *      stored quiet and shows "unconfirmed" in Coming up; the owner's confirm
 *      takes it off; an owner's own quiet item never has it. A dated open item
 *      past the horizon shows it in Still open.
 *   3. Coming up: a due-today line and the overdue line under it with the same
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
import { listSessions, recordSession } from "../src/adapters/sessions.js";
import { Counterpart } from "../src/core/counterpart.js";
import { WAKE_SHAPE_KEY } from "../src/core/counterpart-wake-shape.js";
import { QUIETED_SAID_BY_META, unconfirmedOf } from "../src/core/prospective/index.js";
import { afterHandoffs } from "../src/core/handoff/after.js";
import type { AfterHandoff } from "../src/core/handoff/after.js";
import type { Handoff } from "../src/core/handoff/index.js";
import { ownerWords } from "../src/core/handoff/last-exchange.js";
import { addDays } from "../src/core/time.js";

const BUDGET = 9_000;
const MIN = 60_000;
const HOUR = 60 * MIN;
const OWN = "aaaa1111-0000-4000-8000-000000000001";
const OLDER = "dddd4444-0000-4000-8000-000000000004";
const READER = "cccc3333-0000-4000-8000-000000000003";
/** A second reader: the hook gives one session one wake. */
const SECOND = "eeee5555-0000-4000-8000-000000000005";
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
  transcripts.clear();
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

/** Each session's transcript as the host keeps it, growing turn by turn. */
const transcripts = new Map<string, Record<string, unknown>[]>();

function turnsOf(session: string, words: string, t: number): HookInput["turns"] {
  const entries = transcripts.get(session) ?? [];
  transcripts.set(session, entries);
  entries.push(
    { type: "user", userType: "external", origin: { kind: "human" }, promptSource: "typed", message: { role: "user", content: words }, timestamp: new Date(t).toISOString() },
    { type: "assistant", message: { role: "assistant", model: "claude-test", content: [{ type: "text", text: "A reply, in a few plain words." }] }, timestamp: new Date(t + 1_000).toISOString() },
  );
  return parseTranscript(entries.map((e) => JSON.stringify(e)).join("\n")).turns;
}

/** A turn-end of `session` at `t`, through the real Stop hook: the owner's `words`, then a reply. */
function turn(w: { c: Counterpart; at(t: number): void }, session: string, words: string, t: number): void {
  w.at(t);
  recordSession(storeDir, { sessionId: session, scope: HERE, phase: "start", at: t });
  adapter(w, t).stop({ sessionId: session, scope: HERE, turns: turnsOf(session, words, t), at: w.c.store.today() } as HookInput);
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


/** What the helper says of the one live handoff here, by the board's rule (2 owner turns, 15 minutes). */
function afterOf(w: { c: Counterpart }, reader: string | null = READER): AfterHandoff | undefined {
  const h = w.c.handoffs.readAll(HERE)[0];
  expect(h).toBeDefined();
  const reg = new Map(listSessions(storeDir).map((r) => [r.sessionId, { lastAt: Math.max(r.lastBoundaryAt, r.endedAt ?? 0), endedAt: r.endedAt }] as const));
  return afterHandoffs(w.c.spans, [{ id: h?.id ?? "", scope: HERE, session: h?.session ?? null, at: w.c.handoffs.writtenAt(h as Handoff) }], {
    rule: { ownerTurns: 2, activeMs: 15 * MIN },
    registry: (s) => reg.get(s),
    ownerWords,
    skip: new Set(reader === null ? [] : [reader]),
  }).get(h?.id ?? "");
}

describe("handoff/after.ts: what a handoff's session did after it (internal; H0's wake clause was dropped)", () => {
  test("written in the session's last turn: nothing, and the wake says nothing more", async () => {
    const w = brain();
    const t0 = NOW - 3 * HOUR;
    turn(w, OWN, "Let's wrap up the seed order for today.", t0);
    await handoff(w, OWN, "next: order the bean seeds (waiting on the catalogue)\nThe beds are dug.", t0 + MIN);
    // The Stop that closes the turn the handoff was written in.
    turn(w, OWN, "Write the handoff, please.", t0 + 2 * MIN);
    end(w, OWN, t0 + 3 * MIN);
    expect(afterOf(w)).toBeUndefined();
    settle(w);
    const stands = section(hook(), "Where this folder stands:");
    expect(stands).toMatch(/\(\d+ hours old\)\. recall sch_/);
  });

  test("ran past it by owner turns: two after the turn that wrote it", async () => {
    const w = brain();
    const t0 = NOW - 3 * HOUR;
    turn(w, OWN, "Let's write the handoff before the next part.", t0);
    await handoff(w, OWN, "next: order the bean seeds\nThe beds are dug.", t0 + MIN);
    turn(w, OWN, "Write the handoff, please.", t0 + 2 * MIN);
    turn(w, OWN, "Now the compost bins.", t0 + 4 * MIN);
    turn(w, OWN, "And the hedge.", t0 + 6 * MIN);
    end(w, OWN, t0 + 7 * MIN);
    const a = afterOf(w);
    expect(a?.ranOn).toBe(true);
    expect(a?.ownerTurns).toBe(2);
    expect(a?.ended).toBe(true);
    expect(a?.later).toBe(0);
  });

  test("ran past it by time: one owner turn, but active 20 minutes after it", async () => {
    const w = brain();
    const t0 = NOW - 3 * HOUR;
    turn(w, OWN, "Let's write the handoff before the next part.", t0);
    await handoff(w, OWN, "next: order the bean seeds\nThe beds are dug.", t0 + MIN);
    turn(w, OWN, "Write the handoff, please.", t0 + 2 * MIN);
    turn(w, OWN, "Now the compost bins.", t0 + 21 * MIN);
    const a = afterOf(w);
    expect(a?.ownerTurns).toBe(1);
    expect(a?.ranOn).toBe(true);
    expect(a?.lastAt).toBe(t0 + 21 * MIN);
    expect(a?.ended).toBe(false);
  });

  test("a later session captured in the same folder; the reader isn't one", async () => {
    const w = brain();
    const t0 = NOW - 5 * HOUR;
    turn(w, OWN, "Write the handoff now please.", t0);
    await handoff(w, OWN, "next: order the bean seeds\nThe beds are dug.", t0 + MIN);
    turn(w, OWN, "Thanks.", t0 + 2 * MIN);
    end(w, OWN, t0 + 3 * MIN);
    turn(w, OLDER, "Checking on the beds in a new session.", t0 + HOUR);
    end(w, OLDER, t0 + HOUR + MIN);
    const a = afterOf(w);
    expect(a?.ranOn).toBe(false);
    expect(a?.later).toBe(1);
    expect(afterOf(w, OLDER)).toBeUndefined();
  });

  test("the prepper-box shape: handoff 18:36, three owner turns after, ended 18:56; the wake renders none of it", async () => {
    const w = brain();
    const t = NOW - 5 * HOUR;
    turn(w, OWN, "Let's write the handoff for the prepper box.", t - 2 * MIN);
    await handoff(w, OWN, "next: the launch is pending (waiting on the listing)\nThe box copy is done.", t);
    turn(w, OWN, "Write the handoff, please.", t + MIN);
    turn(w, OWN, "Actually, the launch went out, zqownerone.", t + 5 * MIN);
    turn(w, OWN, "And the listing is live, zqownertwo.", t + 10 * MIN);
    turn(w, OWN, "Close out the launch thread, zqownerthree.", t + 15 * MIN);
    end(w, OWN, t + 20 * MIN);
    const a = afterOf(w);
    expect(a).toMatchObject({ ownerTurns: 3, ranOn: true, ended: true, lastAt: t + 20 * MIN, later: 0 });
    settle(w);
    const wake = hook();
    const stands = section(wake, "Where this folder stands:");
    expect(stands).toContain("Handoff, session aaaa1111,");
    expect(stands).not.toMatch(/more turn|later session|ended \d/);
    expect(wake).not.toContain("zqownerone");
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
    expect(JSON.parse(w.c.store.row(letter)?.meta ?? "{}")[QUIETED_SAID_BY_META]).toBe(true);
    expect(w.c.store.row(letter)?.said_by ?? null).toBeNull();
    settle(w);
    const coming = section(hook(), "Coming up:").split("\n");
    expect(coming.find((l) => l.includes(inferred))).toContain("Renew the allotment lease … · unconfirmed");
    expect(coming.find((l) => l.includes(letter))).toContain(" · unconfirmed");
    expect(coming.find((l) => l.includes(owners))).not.toContain("unconfirmed");

    // The owner confirms, moving it to today: a plain head, no mark, said today without the label.
    const w2 = brain();
    const s2 = new McpServer({ counterpart: w2.c, session: OWN, scope: HERE, now: () => w2.now() });
    const confirmed = String((await s2.call("remember", { updates: letter, title: "File the water rebate form", text: "The water rebate form must be filed today; I checked the letter.", eventDate: w2.c.store.today(), remind: "plain", saidBy: "owner" })).structuredContent["id"]);
    settle(w2);
    const line = section(hook(BUDGET, SECOND), "Coming up:").split("\n").find((l) => l.includes(confirmed)) ?? "";
    expect(line).toStartWith("- Due today · ");
    expect(line).toContain("water rebate form must be filed today");
    expect(line).not.toContain("unconfirmed");
    const reopened = Counterpart.open({ dir: storeDir, timeZone: ZONE, budgetBytes: BUDGET });
    open.push(reopened);
    const row = reopened.store.row(confirmed);
    expect(row?.said_by).toBe("owner");
    expect(JSON.parse(row?.meta ?? "{}")[QUIETED_SAID_BY_META]).toBeUndefined();
    expect(unconfirmedOf(row as NonNullable<typeof row>)).toBe(false);
  });

  test("revisions keep it until the owner says it: a text-only edit and a self edit keep it; the owner's clears it", async () => {
    const w = brain();
    const s = new McpServer({ counterpart: w.c, session: OWN, scope: HERE, now: () => w.now() });
    const soon = addDays(w.c.store.today(), 2);
    const write = async (args: Record<string, unknown>): Promise<string> => {
      const out = (await s.call("remember", args)).structuredContent;
      expect(out["stored"]).toBe(true);
      return String(out["id"]);
    };
    const marked = (id: string): boolean => JSON.parse(w.c.store.row(id)?.meta ?? "{}")[QUIETED_SAID_BY_META] === true;
    const d0 = await write({ title: "Pay the allotment levy", text: "A notice says the allotment levy must be paid.", eventDate: soon, remind: "plain", saidBy: "the committee" });
    expect(marked(d0)).toBe(true);
    // A text-only revision: no saidBy, no remind.
    const d1 = await write({ updates: d0, title: "Pay the allotment levy", text: "A notice says the allotment levy must be paid, by bank transfer." });
    expect(marked(d1)).toBe(true);
    // The assistant re-asserts it as its own: still not the owner's word.
    const d2 = await write({ updates: d1, title: "Pay the allotment levy", text: "The allotment levy must be paid by bank transfer.", saidBy: "self" });
    expect(w.c.store.row(d2)?.said_by).toBe("self");
    expect(marked(d2)).toBe(true);
    // An inference re-asserted as self keeps it too.
    // Dated a day later, so Coming up's later-dates cap keeps the lines below in view.
    const i0 = await write({ title: "Mend the shed door", text: "The shed door probably needs mending before the frost.", eventDate: addDays(soon, 1), saidBy: "inferred" });
    const i1 = await write({ updates: i0, title: "Mend the shed door", text: "The shed door needs mending before the frost.", saidBy: "self" });
    expect(marked(i1)).toBe(true);
    // A self revision sending plain: still quiet, still marked (review of #963).
    const p0 = await write({ title: "Order the seed potatoes", text: "The seed potatoes probably need ordering soon.", eventDate: soon, saidBy: "inferred" });
    const p1 = await write({ updates: p0, title: "Order the seed potatoes", text: "Order the seed potatoes this week.", remind: "plain", saidBy: "self" });
    const p2 = await write({ updates: d2, title: "Pay the allotment levy", text: "Pay the allotment levy by bank transfer this week.", remind: "plain", saidBy: "self" });
    for (const id of [p1, p2]) {
      expect(JSON.parse(w.c.store.row(id)?.meta ?? "{}")["remind"]).not.toBe("plain");
      expect(marked(id)).toBe(true);
    }
    // A fresh self check, nothing revised: plain as before (lane W).
    const own = await write({ title: "Check the frost cloth", text: "My own check: the frost cloth is still pegged down.", eventDate: addDays(soon, 1), remind: "plain", saidBy: "self" });
    expect(JSON.parse(w.c.store.row(own)?.meta ?? "{}")["remind"]).toBe("plain");
    expect(unconfirmedOf(w.c.store.row(i1) as NonNullable<ReturnType<typeof w.c.store.row>>)).toBe(true);
    settle(w);
    const coming = section(hook(), "Coming up:").split("\n");
    expect(coming.find((l) => l.includes(p1))).toContain("Order the seed potatoes … · unconfirmed");
    expect(coming.find((l) => l.includes(p2))).toContain("Pay the allotment levy … · unconfirmed");
    // The owner says it (quiet still): the mark is gone.
    const w2 = brain();
    const s2 = new McpServer({ counterpart: w2.c, session: OWN, scope: HERE, now: () => w2.now() });
    const d3 = String((await s2.call("remember", { updates: p2, title: "Pay the allotment levy", text: "I'll pay the allotment levy by bank transfer.", saidBy: "owner" })).structuredContent["id"]);
    expect(JSON.parse(w2.c.store.row(d3)?.meta ?? "{}")[QUIETED_SAID_BY_META]).toBeUndefined();
    settle(w2);
    const after = section(hook(BUDGET, SECOND), "Coming up:").split("\n").find((l) => l.includes(d3)) ?? "";
    expect(after).toContain("Pay the allotment levy");
    expect(after).not.toContain("unconfirmed");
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
    expect(JSON.parse(row?.meta ?? "{}")[QUIETED_SAID_BY_META]).toBe(true);
    expect(unconfirmedOf(row as NonNullable<typeof row>)).toBe(true);
    settle(w);
    const line = section(hook(), "Coming up:").split("\n").find((l) => l.includes(id)) ?? "";
    expect(line).toContain("Book the rotavator hire … · unconfirmed");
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
