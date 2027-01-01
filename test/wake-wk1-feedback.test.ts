/**
 * WK1 (2026-12-03): FOUR POINTS FROM A COUNTERPART'S WAKE, through the real doors.
 *
 *   1. Who said it: the write-time words (remember's and session_end's text
 *      and title) say whose words a quote is, and that someone's "your line"
 *      is their attribution, not fact. On every host's list, claude.ai's too.
 *   2. An open window (a range not at its last day) reads "Due by <last>
 *      (window open)" when owed, "Through <last>" when nobody owes it, among
 *      the later dates; on its last day "Due today".
 *   3. A past item nobody owes (a recorded result with a check date) still
 *      reads "Was <date>", but after the later dates and one line at most,
 *      the rest counted "N passed": it never takes the lead or overdue slots.
 *   4. Carried forward never carries an ask waiting on the owner: those are
 *      said once, as the owed line ("Waiting on …"), or not at all.
 *
 * The real SessionStart hook (a child process) and claude.ai's wake tool
 * through the HTTP door. Hermetic (CLAUDE.md): a fresh temp dir per test,
 * removed afterwards; the hook runs with COUNTERPARTS_REQUIRE_EXPLICIT_DIR=1
 * and a temp HOME. Every word is invented placeholder prose.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CLAUDE_CODE_BUDGET_BYTES } from "../src/adapters/config.js";
import { CLAUDE_AI_HOST } from "../src/adapters/hosts.js";
import { openServer, toolDefinitions } from "../src/adapters/mcp/index.js";
import type { SpawnPlan } from "../src/adapters/spawn.js";
import { serveHttp } from "../src/adapters/remote/http.js";
import { setScope, writeScopes } from "../src/adapters/scopes.js";
import { Counterpart } from "../src/core/counterpart.js";
import { WAKE_SHAPE_KEY } from "../src/core/counterpart-wake-shape.js";
import { addDays } from "../src/core/time.js";

const BUDGET = CLAUDE_CODE_BUDGET_BYTES;
const READER = "cccc3333-0000-4000-8000-0000000000w1";
const OTHER = "bbbb2222-0000-4000-8000-0000000000w1";

let root: string;
let storeDir: string;
let conf: string;
let HERE: string;
const closers: (() => unknown)[] = [];

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(existsSync("/tmp") ? "/tmp" : tmpdir(), "cp-wk1-")));
  storeDir = join(root, "store");
  conf = join(root, "conf");
  HERE = join(root, "garden");
  for (const d of [HERE, conf]) mkdirSync(d, { recursive: true });
});

afterEach(async () => {
  for (const c of closers.splice(0).reverse()) {
    try {
      await c();
    } catch {
      /* already closed */
    }
  }
  rmSync(root, { recursive: true, force: true });
});

function brain(): { c: Counterpart; today: string } {
  const c = Counterpart.open({ dir: storeDir, timeZone: "UTC", budgetBytes: BUDGET, identity: { name: "Wren" } });
  closers.push(() => c.close());
  c.store.setMeta(WAKE_SHAPE_KEY, "on");
  return { c, today: c.store.today() };
}

type More = { title?: string; status?: "planned" | "asked" | "done"; eventDate?: string; learnedOn?: string; occurredOn?: string; meta?: Record<string, unknown> };
function memory(c: Counterpart, body: string, more: More = {}): string {
  return c.store.put({
    type: "memory",
    kind: "fact",
    body,
    ...(more.title === undefined ? {} : { title: more.title }),
    ...(more.eventDate === undefined ? {} : { eventDate: more.eventDate }),
    ...(more.learnedOn === undefined ? {} : { learnedOn: more.learnedOn }),
    ...(more.occurredOn === undefined ? {} : { occurredOn: more.occurredOn }),
    ...(more.meta === undefined ? {} : { meta: more.meta }),
    ...(more.status === undefined ? {} : { status: more.status }),
    about: "work",
    salience: { relevance: 0.7, emotional: 0.3, predictive: 0.5 },
    origin: { session: OTHER, scope: HERE },
  });
}

/** The real SessionStart hook, a child process: the wake block as the model gets it. */
function hook(): string {
  const config = join(conf, "claude-code.json");
  writeFileSync(config, JSON.stringify({ dataDir: storeDir, injectionBudgetBytes: BUDGET, timeZone: "UTC" }));
  if (!existsSync(join(conf, "scopes.json"))) writeScopes(join(conf, "scopes.json"), setScope(null, HERE, "on", { at: "2026-09-22" }));
  const r = spawnSync(process.execPath, ["run", new URL("../src/adapters/claude-code/bin/hook.ts", import.meta.url).pathname], {
    encoding: "utf8",
    input: JSON.stringify({ session_id: READER, hook_event_name: "SessionStart", source: "startup", cwd: HERE }),
    env: { ...process.env, COUNTERPARTS_REQUIRE_EXPLICIT_DIR: "1", COUNTERPARTS_DATA_DIR: storeDir, COUNTERPARTS_CONFIG: config, HOME: join(root, "home") },
  });
  expect(r.status).toBe(0);
  const model = r.stdout.startsWith("{") ? String((JSON.parse(r.stdout) as { hookSpecificOutput?: { additionalContext?: string } }).hookSpecificOutput?.additionalContext ?? "") : r.stdout;
  if (process.env["WK1_DUMP"] === "1") console.log(model);
  return model;
}

function section(wake: string, head: string): string {
  return wake.split("\n\n").find((p) => p.startsWith(head)) ?? "";
}

const md = (ymd: string): string => ymd.slice(5);

describe("1. who said it, at write time", () => {
  test("remember's and session_end's text and title say whose words a quote is, on Claude Code's list and claude.ai's", () => {
    for (const host of [false, CLAUDE_AI_HOST] as const) {
      const defs = toolDefinitions(host) as { name: string; inputSchema: { properties: Record<string, { description?: string; items?: { properties: Record<string, { description?: string }> } }> } }[];
      const remember = defs.find((d) => d.name === "remember")?.inputSchema.properties;
      const entry = defs.find((d) => d.name === "session_end")?.inputSchema.properties["memories"]?.items?.properties;
      for (const text of [remember?.["text"]?.description, entry?.["content"]?.description]) {
        expect(text).toContain("Say whose words a quote is");
        expect(text).toContain('"your line" from someone else is their attribution, not fact');
      }
      for (const title of [remember?.["title"]?.description, entry?.["title"]?.description]) expect(title).toContain("Name whose words a quoted title is.");
      const status = defs.find((d) => d.name === "remember")?.inputSchema.properties["status"]?.description;
      expect(status).toContain("One ask per memory.");
    }
  });
});

describe("2 and 3. Coming up, through the session-start hook", () => {
  test("an open window reads Due by its last day among the later dates; one on its last day is due today; a passed result comes last, one line", () => {
    const { c, today } = brain();
    const learnedOn = addDays(today, -30);
    // The live shape: planned, `remind: plain`, a six-week range.
    const window = memory(c, "Decide on the retirement plan before the year closes.", { title: "Decide on the retirement plan", status: "planned", eventDate: `${addDays(today, -18)}..${addDays(today, 28)}`, learnedOn, meta: { remind: "plain" } });
    const closing = memory(c, "Send the seed catalogue order within the week.", { title: "Send the seed catalogue order", status: "planned", eventDate: `${addDays(today, -6)}..${today}`, learnedOn });
    const late = memory(c, "Fix the cold frame hinge.", { title: "Fix the cold frame hinge", status: "planned", eventDate: addDays(today, -2), learnedOn });
    // Dated sooner than the window ends: listed before it, with the later dates.
    const soon = memory(c, "Pick up the frost cloth.", { title: "Pick up the frost cloth", status: "planned", eventDate: addDays(today, 2), learnedOn });
    // The live case: a recorded result (no status, no thread flag) dated by the day it was to be checked.
    const result = memory(c, "Evidence for claim 1: on the 27th I took the neighbour's story as mine and corrected it a minute later. A hit.", { title: "Claim 1 hit: took the neighbour's story as mine", eventDate: addDays(today, -6), occurredOn: addDays(today, -37), learnedOn: addDays(today, -37), meta: { remind: "quiet" } });
    // An older passed one: counted, not lined.
    const older = memory(c, "Evidence for claim 2: the reviewer said it can't really fail.", { title: "Claim 2 can't fail, says the reviewer", eventDate: addDays(today, -7), occurredOn: addDays(today, -38), learnedOn: addDays(today, -38) });
    c.close();
    const block = section(hook(), "Coming up:");
    const lines = block.split("\n");
    expect(lines[1]).toBe(`- Due today (${md(addDays(today, -6))}–${md(today)}) · Send the seed catalogue order … [${closing}]`);
    expect(lines[2]).toBe(`- 2 days overdue · Fix the cold frame hinge [${late}]`);
    expect(lines[3]).toBe(`- ${md(addDays(today, 2))} · Pick up the frost cloth [${soon}]`);
    expect(lines[4]).toBe(`- Due by ${md(addDays(today, 28))} (window open) · Decide on the retirement plan … [${window}]`);
    expect(block).not.toMatch(/Due today \([^)]*\) · Decide/);
    expect(lines[5]).toBe(`- Was ${md(addDays(today, -6))} · Claim 1 hit: took the neighbour's story as mine … [${result}]`);
    expect(block).not.toContain(older);
    expect(block).toContain('1 passed; recall "coming up")');
  });

  test("a window nobody owes (a trip) runs Through its last day", () => {
    const { c, today } = brain();
    const trip = memory(c, "The coast trip runs over the long weekend.", { title: "Coast trip", eventDate: `${addDays(today, -1)}..${addDays(today, 3)}`, learnedOn: addDays(today, -20) });
    c.close();
    expect(section(hook(), "Coming up:").split("\n")[1]).toBe(`- Through ${md(addDays(today, 3))} · Coast trip … [${trip}]`);
  });

  test("an overdue open item leads; a passed result beside it reads Was after it, nothing hidden", () => {
    const { c, today } = brain();
    memory(c, "Evidence for claim 2: the reviewer said it can't really fail.", { title: "Claim 2 can't fail, says the reviewer", eventDate: addDays(today, -5), occurredOn: addDays(today, -35), learnedOn: addDays(today, -35) });
    const open = memory(c, "Hear back about the hinge part.", { title: "Hear back about the hinge part", eventDate: addDays(today, -3), learnedOn: addDays(today, -10), meta: { unresolved: true } });
    c.close();
    const block = section(hook(), "Coming up:");
    const lines = block.split("\n");
    // Open, so it says when it was last written (P8 §4).
    // A day of the wake's own year is said short, a day of another year whole (`counterpart-wake-shape.ts`): ten days
    // back is last year's for the first ten days of a year, and this asked for MM-DD until 2027-01-01.
    const learned = addDays(today, -10);
    expect(lines[1]).toBe(`- 3 days overdue · Hear back about the hinge part · updated ${learned.slice(0, 4) === today.slice(0, 4) ? learned.slice(5) : learned} [${open}]`);
    expect(lines[2]).toMatch(/^- Was \d\d-\d\d · Claim 2 can't fail, says the reviewer … \[mem_/);
  });
});

describe("2 and 3. Coming up, through claude.ai's wake tool", () => {
  test("the window and the passed result read the same through the HTTP door", async () => {
    // Noon of the real local day: the store dates memories by the wall clock, so a fixed date here went stale (red on 12-10).
    const NOON = ((d) => (d.setHours(12, 0, 0, 0), d.getTime()))(new Date());
    const s = openServer({ dir: join(root, "store-chat"), host: CLAUDE_AI_HOST, env: {}, lifecycle: { spawner: (_plan: SpawnPlan) => ({ pid: 4242 }) }, manifestVersion: () => null, now: () => NOON });
    closers.push(() => s.counterpart.close());
    s.counterpart.store.setMeta(WAKE_SHAPE_KEY, "on");
    const today = s.counterpart.store.today();
    const put = (body: string, more: More): string => s.counterpart.store.put({ type: "memory", kind: "fact", body, about: "owner", salience: { relevance: 0.7, emotional: 0.3, predictive: 0.5 }, ...more });
    const window = put("Decide on the retirement plan before the year closes.", { title: "Decide on the retirement plan", status: "planned", eventDate: `${addDays(today, -18)}..${addDays(today, 28)}`, learnedOn: addDays(today, -30) });
    const result = put("Evidence for claim 1: I took the neighbour's story as mine. A hit.", { title: "Claim 1 hit: took the neighbour's story as mine", eventDate: addDays(today, -7), occurredOn: addDays(today, -37), learnedOn: addDays(today, -37) });
    s.counterpart.rebrief({ budgetBytes: 9000, at: today });
    const http = await serveHttp({ server: s });
    closers.push(() => http.close());
    let id = 1;
    const rpc = async (method: string, params?: Record<string, unknown>): Promise<Record<string, unknown>> =>
      (await (await fetch(http.url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: id++, method, ...(params === undefined ? {} : { params }) }) })).json()) as Record<string, unknown>;
    await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "claude-ai", version: "0.1.0" } });
    const woke = (await rpc("tools/call", { name: "wake", arguments: {} }))["result"] as { content: { text: string }[] };
    const text = woke.content[0]?.text ?? "";
    expect(text).toContain(`- Due by ${md(addDays(today, 28))} (window open) · Decide on the retirement plan … [${window}]`);
    expect(text).not.toContain(`Due today (${md(addDays(today, -18))}`);
    // The result is listed, last, as what it was.
    expect(text).toContain(`- Was ${md(addDays(today, -7))} · Claim 1 hit: took the neighbour's story as mine … [${result}]`);
    expect(text.indexOf(`[${window}]`)).toBeLessThan(text.indexOf(`[${result}]`));
  });
});

describe("4. Carried forward", () => {
  test("never an ask waiting on the owner: an open thread of mine is carried instead", () => {
    const { c, today } = brain();
    c.revisePage("## Core\n\nI keep the garden's ledger.\n\n## Lately\n\nOn 11-03 I left the cold frame open overnight, and the seedlings froze.", { reason: "first", by: "owner" });
    const mine = ["Order more seed trays", "Fix the shelf bracket", "Sweep the potting shed", "Label the test rows", "Oil the wheelbarrow", "Reply about the compost order"].map((t) => memory(c, `${t}, still to do.`, { title: t, meta: { unresolved: true } }));
    // Newest, so first in line: several asks, the shape the live case had (untitled, status asked).
    const asks = ["Garden decisions waiting on the owner: the budget, which frame, the name, a reviewer, and the default.", "Garden asks for the owner: the fence colour and the hose length."].map((b) => memory(c, b, { status: "asked", meta: { unresolved: true, settlesWhen: "the owner picks" } }));
    const dream = "drm_00000000w101";
    c.store.openDream({ id: dream, day: c.store.livedDay(), date: today });
    c.store.recordDreamChange(dream, { action: "link" });
    c.store.updateDream(dream, { state: "journaled", title: "The cold frame", journal: "PRIVATE journal words." });
    const entry = memory(c, "A look back at the week.", { title: "Reflected: a ledger with a frame line" });
    c.store.openReflection({ id: "rfl_00000000w101", day: c.store.livedDay(), date: today, dreamId: dream, questions: [], shown: [] });
    c.store.updateReflection("rfl_00000000w101", { state: "reflected", entry: "PRIVATE entry words.", entryId: entry, detail: { line: "The frozen seedlings from 11-03 still weigh on me: an open frame, a lost night." } });
    c.close();
    const wake = hook();
    const last = section(wake, "Last night:");
    const carried = /Carried forward: (.*) \[(mem_[0-9a-f]+)\]/.exec(last);
    expect(carried).not.toBeNull();
    expect(asks).not.toContain(carried?.[2] ?? "");
    expect(mine).toContain(carried?.[2] ?? "");
    // The ask still surfaces, as the owed line, once.
    const waiting = /^- Waiting on Wren[^\n]*\[(mem_[0-9a-f]+)\]$/m.exec(section(wake, "Still open:"));
    expect(waiting).not.toBeNull();
    expect(asks).toContain(waiting?.[1] ?? "");
    expect(wake.split(waiting?.[1] ?? "x").length - 1).toBe(1);
  });
});
