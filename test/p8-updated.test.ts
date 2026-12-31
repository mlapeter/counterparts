/**
 * "UPDATED", NOT "CONFIRMED" (P8 §4, 2026-12-06, `core/updated.ts`).
 *
 * An open item says when it was last written: the wake's Still open and Coming
 * up print `updated MM-DD`, the `still open` and `coming up` handles carry
 * `updated`, and a facts answer says `updated MM-DD` on the learned line.
 *
 *   1. An item opened 11-01 and rewritten 11-04 (updates, still open) says
 *      11-04; one never rewritten says the day it was written; a plain fact
 *      says nothing.
 *   2. A dated open item says it under Coming up, and in both handles.
 *   3. A head the night wrote is not an authored write: the newest authored
 *      row under it is what the label says.
 *   4. The old wake road (shape off) is unchanged: the label rides the shaped wake only.
 *   5. A current state (a schema `current-state` element) says it in a facts answer.
 *
 * Through the doors: MCP `remember` and `recall`, the SessionStart hook's wake.
 * Hermetic: a fresh temp data dir per test, removed after.
 */
import { afterEach, beforeEach, describe, expect, setSystemTime, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openAdapter } from "../src/adapters/claude-code/index.js";
import { toHookInput } from "../src/adapters/claude-code/bin/hook.js";
import { runOnce } from "../src/adapters/claude-code/bin/runner.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { WAKE_SHAPE_KEY } from "../src/core/counterpart-wake-shape.js";
import { startOfLocalDay } from "../src/core/time.js";
import { carriesUpdated, updatedAt, updatedDay } from "../src/core/updated.js";
import { Counterpart } from "../src/core/counterpart.js";
import { recordCoverage } from "../src/core/coverage/index.js";
import { openServer } from "../src/adapters/mcp/index.js";
import { recordSession } from "../src/adapters/sessions.js";
import { localDate } from "../src/core/time.js";
import { FOLD_SOURCE, supersede as settleThroughDoor } from "../src/core/reconsolidation.js";

const ZONE = "UTC";
const SCOPE = "/work/studio";
const SESSION = "sess_p8_updated";

let dir: string;
const closers: { close(): void }[] = [];

beforeEach(() => {
  process.env["COUNTERPARTS_REQUIRE_EXPLICIT_DIR"] = "1";
  dir = mkdtempSync(join(tmpdir(), "counterparts-p8-updated-"));
});

afterEach(() => {
  setSystemTime();
  for (const c of closers.splice(0)) {
    try {
      c.close();
    } catch {
      /* already closed */
    }
  }
  rmSync(dir, { recursive: true, force: true });
});

function adapter(shaped = true): ReturnType<typeof openAdapter> {
  const a = openAdapter(
    { dataDir: dir, injectionBudgetBytes: 9_000, timeZone: ZONE },
    { command: "/bin/true", args: ["runner"], spawner: () => ({ pid: 1 }), embedder: null },
  );
  closers.push(a.counterpart);
  a.counterpart.store.setMeta(WAKE_SHAPE_KEY, shaped ? "on" : "off");
  return a;
}

function server(a: ReturnType<typeof openAdapter>): McpServer {
  return new McpServer({ counterpart: a.counterpart, session: SESSION, scope: SCOPE });
}

function dayOf(a: ReturnType<typeof openAdapter>, ymd: string, hour = 9): void {
  setSystemTime(new Date(startOfLocalDay(ymd, ZONE) + hour * 3_600_000));
  a.counterpart.store.advanceClock(ymd);
}

async function remember(s: McpServer, args: Record<string, unknown>): Promise<string> {
  const body = (await s.call("remember", args)).structuredContent;
  expect(body["stored"]).toBe(true);
  return body["id"] as string;
}

/** The wake a new session here gets, as the hook builds it. */
async function wake(a: ReturnType<typeof openAdapter>, session: string): Promise<string> {
  expect((await runOnce({ config: { dataDir: dir, injectionBudgetBytes: 9_000, timeZone: ZONE }, embedder: null })).ran).toBe(true);
  const input = toHookInput({ session_id: session, hook_event_name: "SessionStart", source: "startup", cwd: SCOPE }, { scope: SCOPE, timeZone: ZONE, env: {} });
  return a.sessionStart(input).injection ?? "";
}

/** The lines of one wake section, heading excluded. */
function section(text: string, heading: string): string[] {
  const lines = text.split("\n");
  const at = lines.indexOf(heading);
  const out: string[] = [];
  if (at >= 0) for (let i = at + 1; i < lines.length && lines[i] !== ""; i++) out.push(lines[i] ?? "");
  return out;
}

type Listed = { id: string; updated?: string };
async function door(s: McpServer, handle: string): Promise<Record<string, unknown>> {
  return (await s.call("recall", { handle })).structuredContent;
}

describe("updated, through the doors", () => {
  test("Still open, the still open handle and a facts answer say the last write; a never-rewritten item its own day; a plain fact nothing", async () => {
    const a = adapter();
    const s = server(a);
    dayOf(a, "2026-11-01");
    const first = await remember(s, { title: "Ship the kiln report", text: "Ship the kiln report to the guild.", unresolved: true });
    dayOf(a, "2026-11-02");
    const quiet = await remember(s, { title: "Order more glaze", text: "Order more celadon glaze for the spring batch.", unresolved: true });
    const fact = await remember(s, { title: "Kiln temperature", text: "The kiln runs at 1200C.", kind: "fact" });
    dayOf(a, "2026-11-04");
    const head = await remember(s, { title: "Ship the kiln report", text: "Ship the kiln report to the guild; the draft is half done.", unresolved: true, updates: first });
    dayOf(a, "2026-11-06");

    const open = section(await wake(a, "s-reader"), "Still open:");
    const kiln = open.find((l) => l.includes(head));
    const glaze = open.find((l) => l.includes(quiet));
    // Never rewritten since it was written: the age is said as the date (review of #958).
    expect(kiln).toMatch(/\(updated 11-04\) \[/);
    expect(glaze).toMatch(/\(updated 11-02\) \[/);

    const items = ((await door(s, "still open"))["items"] ?? []) as Listed[];
    expect(items.find((i) => i.id === head)?.updated).toBe("2026-11-04");
    expect(items.find((i) => i.id === quiet)?.updated).toBe("2026-11-02");
    expect(String((await door(s, "still open"))["note"])).toContain("not a check that it still holds");

    const facts = (await s.call("recall", { question: "kiln report guild", mode: "facts" })).structuredContent;
    const answer = String(facts["answer"]);
    const block = answer.split(/\n(?=\d+\. )/).find((b) => b.includes(head)) ?? "";
    // The same day as learned is said once (review of #958's low finding): no "updated" on the line.
    expect(block).toMatch(/learned 11-04[^\n]* · CURRENT/);
    expect(block).not.toContain(" · updated");

    // A plain fact carries no label anywhere.
    expect(updatedDay(a.counterpart.store, fact)).toBeNull();
    const factAnswer = String((await s.call("recall", { question: "kiln temperature", mode: "facts" })).structuredContent["answer"]);
    expect(factAnswer).toContain(fact);
    expect(factAnswer).not.toContain("updated");
  });

  test("a dated open item says it under Coming up and in both handles", async () => {
    const a = adapter();
    const s = server(a);
    dayOf(a, "2026-11-02");
    const due = await remember(s, { title: "Send the guild invoice", text: "Send the guild invoice before the fair.", unresolved: true, eventDate: "2026-11-07" });
    dayOf(a, "2026-11-06");
    const w = await wake(a, "s-reader");
    const coming = section(w, "Coming up:");
    expect(coming.find((l) => l.includes(due))).toContain("· updated 11-02");
    const later = ((await door(s, "coming up"))["later"] ?? []) as Listed[];
    expect(later.find((c) => c.id === due)?.updated).toBe("2026-11-02");
    const listed = ((await door(s, "still open"))["comingUp"] ?? []) as Listed[];
    expect(listed.find((c) => c.id === due)?.updated).toBe("2026-11-02");
  });

  test("a head the night wrote is not an authored write: the label says the row under it", async () => {
    const a = adapter();
    const s = server(a);
    dayOf(a, "2026-11-01");
    const authored = await remember(s, { title: "Fix the kiln door seal", text: "Fix the kiln door seal before the next firing.", unresolved: true });
    dayOf(a, "2026-11-05");
    const row = a.counterpart.store.row(authored);
    expect(row).toBeDefined();
    const folded = a.counterpart.store.supersede(authored, {
      type: "memory",
      kind: "fact",
      body: "Fix the kiln door seal before the next firing (gathered overnight).",
      title: "Fix the kiln door seal",
      source: "dreamed",
      meta: { unresolved: true },
    } as Parameters<typeof a.counterpart.store.supersede>[1]);
    expect(a.counterpart.store.row(folded)?.source).toBe("dreamed");
    expect(updatedAt(a.counterpart.store, folded)).toBe(row?.created_at ?? -1);
    expect(updatedDay(a.counterpart.store, folded)).toBe("2026-11-01");
  });

  test("a night row standing over two authored items through the door (a fold's pairs) says the newer one's day; a real fold is never open", async () => {
    const a = adapter();
    const s = server(a);
    const store = a.counterpart.store;
    dayOf(a, "2026-11-01");
    const older = await remember(s, { title: "Fix the kiln door seal", text: "Fix the kiln door seal before the next firing.", unresolved: true });
    dayOf(a, "2026-11-03");
    const newer = await remember(s, { title: "Replace the kiln door hinge", text: "Replace the kiln door hinge too.", unresolved: true });
    dayOf(a, "2026-11-05");
    const night = store.put({ type: "memory", kind: "fact", title: "Kiln door repairs", body: "The kiln door needs its seal and hinge done.", source: "dreamed", meta: { unresolved: true } });
    for (const over of [older, newer]) {
      const out = settleThroughDoor(store, { holds: night, over, how: "changed", source: FOLD_SOURCE, actor: "dream", actorId: "drm_00000000b001", why: "folded", day: store.livedDay(), closeFlags: false });
      expect(out.ok).toBe(true);
    }
    expect(updatedDay(store, night)).toBe("2026-11-03");
    // A dream's own fold carries no `unresolved` (`dream/index.ts`, the fold's meta): it never shows the label.
    const fold = store.put({ type: "memory", kind: "fact", title: "Kiln door, folded", body: "The kiln door work, gathered.", source: "dreamed", meta: { dreamed: true, fold: true } });
    expect(updatedDay(store, fold)).toBeNull();
  });

  test("a current state says it in a facts answer", async () => {
    const a = adapter();
    const s = server(a);
    dayOf(a, "2026-11-02");
    const schemas = a.counterpart.schemas;
    const entityId = schemas.mention({ name: "Kiln", kind: "entity", source: "The kiln in the studio", chunkRef: "c1", day: a.counterpart.store.livedDay() }).id as string;
    const stateId = schemas.addCurrentState({ entityId, statement: "The kiln is waiting on a new door seal", day: a.counterpart.store.livedDay(), statedOn: "2026-11-02", dimensions: { relevance: 0.6, emotional: 0.6, predictive: 0.6 } }).id as string;
    expect(updatedDay(a.counterpart.store, stateId)).toBe("2026-11-02");
    dayOf(a, "2026-11-06");
    const answer = String((await s.call("recall", { question: "kiln door seal", mode: "facts" })).structuredContent["answer"]);
    const block = answer.split(/\n(?=\d+\. )/).find((b) => b.includes(stateId)) ?? "";
    // Learned the day it was stated: "updated" would say the same day again.
    expect(block).toMatch(/learned 11-02[^\n]* · CURRENT/);
    expect(block).not.toContain(" · updated");
  });

  test("the old wake road (shape off) is unchanged", async () => {
    const a = adapter(false);
    const s = server(a);
    dayOf(a, "2026-11-01");
    await remember(s, { title: "Ship the kiln report", text: "Ship the kiln report to the guild.", unresolved: true });
    dayOf(a, "2026-11-06");
    const text = await wake(a, "s-reader");
    expect(text).toContain("Ship the kiln report");
    expect(text).not.toContain("updated 11-");
  });
});

describe("a write-up written days after its words (review of #958)", () => {
  /**
   * A stretch lived two days before `now` (the real clock when left out), written
   * up today through session_end's writeUp. Returns the facts answer's block for
   * the item, with the day it was lived and today, in the store's zone.
   */
  async function writtenUpTwoDaysLater(now?: string): Promise<{ block: string; lived: string; today: string }> {
    if (now !== undefined) setSystemTime(new Date(now));
    const MIN = 60_000;
    const DAY = 86_400_000;
    // The stretch (about 40 minutes) never crosses a midnight, in the test's zone or the
    // machine's (the server's store zone): across one, its words span two days and the
    // day it was lived is either (it failed near 00:00 UTC).
    const machine = Intl.DateTimeFormat().resolvedOptions().timeZone;
    let lived = Date.now() - 2 * DAY;
    while ([ZONE, machine].some((z) => localDate(lived, z) !== localDate(lived + 40 * MIN, z))) lived -= 60 * MIN;
    let at = lived;
    const c = Counterpart.open({ dir, now: () => at, timeZone: ZONE });
    closers.push(c);
    recordSession(dir, { sessionId: "old-p8", scope: SCOPE, phase: "start", at: lived });
    const turns: { role: "user" | "assistant"; text: string }[] = [];
    for (let i = 0; i < 4; i++) {
      at = lived + i * 10 * MIN;
      turns.push({ role: "user", text: `Piece ${String(i)}: the kiln door seal needs replacing before the next firing. `.repeat(8) });
      turns.push({ role: "assistant", text: `(piece ${String(i)}) understood.` });
      c.captureSpans({ session: "old-p8", scope: SCOPE, turns: [...turns] });
      c.boundary({ session: "old-p8", scope: SCOPE, kind: "stop" });
    }
    at = lived + 31 * MIN;
    c.boundary({ session: "old-p8", scope: SCOPE, kind: "session-end" });
    recordSession(dir, { sessionId: "old-p8", scope: SCOPE, phase: "end", at: lived + 31 * MIN });
    at = lived + 32 * MIN;
    recordCoverage(c.spans, c.store, { now: at, zone: ZONE, host: () => ({ endedAt: lived + 31 * MIN }) });
    c.close();
    closers.splice(closers.indexOf(c), 1);

    // Two days later, a new session writes it up.
    const starter = openAdapter({ dataDir: dir }, { command: "/bin/true", args: ["runner"], spawner: () => ({ pid: 4242 }), scope: { mode: "on", matched: SCOPE, entry: null } });
    const started = starter.sessionStart({ sessionId: "new-p8", scope: SCOPE, at: new Date().toISOString().slice(0, 10) });
    starter.counterpart.close();
    expect(started.ask ?? "").toContain("writeUp: old-p8");
    const s = openServer({ dir, scope: SCOPE });
    closers.push(s.counterpart);
    const fetched = (await s.call("session_end", { session: "new-p8", writeUp: "old-p8" })).structuredContent;
    expect(fetched["reason"]).toBe("part");
    const answered = (await s.call("session_end", { session: "new-p8", writeUp: "old-p8", part: 1, memories: [{ content: "Replace the kiln door seal before the next firing.", title: "Replace the kiln door seal", kind: "fact", unresolved: true }] })).structuredContent;
    expect(answered).toMatchObject({ reason: "written-up" });
    const items = ((await s.call("recall", { handle: "still open" })).structuredContent["items"] ?? []) as (Listed & { title: string })[];
    const item = items.find((i) => i.title === "Replace the kiln door seal");
    expect(item).toBeDefined();
    const row = s.counterpart.store.row(item?.id ?? "");
    // Written today, lived two days ago: the label says the lived day. Days in
    // the store's own zone (the server opens it in the machine's: CI runs UTC+14).
    const zone = s.counterpart.store.zone();
    expect(localDate(row?.created_at ?? 0, zone)).toBe(localDate(Date.now(), zone));
    // Not vacuous: the row's own dates are today's but for the day it was lived.
    expect(row?.learned_on).toBe(localDate(Date.now(), zone));
    expect(row?.happened_on).toBe(localDate(lived, zone));
    expect(item?.updated).toBe(localDate(lived, zone));
    const answer = String((await s.call("recall", { question: "kiln door seal firing", mode: "facts" })).structuredContent["answer"]);
    const block = answer.split(/\n(?=\d+\. )/).find((b) => b.includes(item?.id ?? "?")) ?? "";
    return { block, lived: localDate(lived, zone), today: localDate(Date.now(), zone) };
  }

  // A facts line says a day of this year as MM-DD and a day of another year
  // whole (`facts.ts#shortDate`). The first test ran on the real clock alone and
  // asked for `updated MM-DD`, so it failed on the first two days of 2027, when
  // "two days ago" was last year (2026-12-31). The clock is pinned for each
  // reading now, and the real clock keeps a test of its own that holds on any day.
  const said = (day: string, today: string): string => (day.slice(0, "YYYY".length) === today.slice(0, "YYYY".length) ? day.slice("YYYY-".length) : day);

  test("session_end's writeUp: the item says the day its stretch was lived, not the day it was written", async () => {
    // Mid-November: both days in one year, in every zone.
    const { block, lived, today } = await writtenUpTwoDaysLater("2026-11-20T18:00:00Z");
    expect([lived.slice(0, 4), today.slice(0, 4)]).toEqual(["2026", "2026"]);
    // Learned today, updated the lived day: the facts line says both, as they differ.
    expect(block).toMatch(/learned 11-2[01] [^\n]* · updated 11-1[89] · CURRENT/);
    expect(block).toContain(`learned ${today.slice(5)} `);
    expect(block).toContain(` · updated ${lived.slice(5)} · `);
  });

  test("written up across the year turn: the lived day of last year is said whole, today's short", async () => {
    // 2027-01-01 18:00 UTC: the 1st in Denver and UTC, the 2nd in Kiritimati; two days back is 2026 in all three.
    const { block, lived, today } = await writtenUpTwoDaysLater("2027-01-01T18:00:00Z");
    expect([lived.slice(0, 4), today.slice(0, 4)]).toEqual(["2026", "2027"]);
    expect(block).toMatch(/learned 01-0[12] [^\n]* · updated 2026-12-3[01] · CURRENT/);
    expect(block).toContain(`learned ${today.slice(5)} `);
    expect(block).toContain(` · updated ${lived} · `);
  });

  test("on the real clock, whatever the day: each date short in today's year, whole in another", async () => {
    const { block, lived, today } = await writtenUpTwoDaysLater();
    expect(lived).not.toBe(today);
    expect(block).toContain(`learned ${said(today, today)} `);
    expect(block).toContain(` · updated ${said(lived, today)} · `);
  });
});

describe("carriesUpdated", () => {
  test("open items and current states only", () => {
    expect(carriesUpdated({ unresolved: true })).toBe(true);
    expect(carriesUpdated({ role: "current-state" })).toBe(true);
    expect(carriesUpdated({ unresolved: false })).toBe(false);
    expect(carriesUpdated({ role: "belief" })).toBe(false);
    expect(carriesUpdated(null)).toBe(false);
  });
});
