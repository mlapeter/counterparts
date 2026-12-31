/**
 * `probe-oq4 --since DAY`: only sessions that began on or after the day, whole.
 * Turns through the UserPromptSubmit hook, ratings through `rateShown`, the
 * read through the real command with `--dir`.
 *
 * Hermetic: every store is a fresh temp dir, removed after.
 */
import { afterEach, beforeEach, describe, expect, setSystemTime, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openAdapter } from "../src/adapters/claude-code/index.js";
import { toHookInput } from "../src/adapters/claude-code/bin/hook.js";
import { run, EXIT } from "../src/adapters/cli/commands.js";
import { hashArm } from "../src/core/recall/arms.js";
import { LT3P_ARM } from "../src/core/recall/index.js";
import { probeSince } from "../src/core/recall/probe.js";
import type { ProbeRow } from "../src/core/recall/probe.js";
import { findable } from "./store-fixture.js";

const ZONE = "UTC";
const SCOPE = "/work/since";
const BEFORE = "2026-12-20";
const SINCE = "2026-12-23";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "counterparts-since-"));
});

afterEach(() => {
  setSystemTime();
  rmSync(dir, { recursive: true, force: true });
});

const decision = (session: string, date: string | null, turn: number, at?: string): ProbeRow => ({
  name: "recall.decision",
  day: 1,
  payload: JSON.stringify({ session, date, turn }),
  ...(at === undefined ? {} : { at: Date.parse(at) }),
});

describe("the sessions a range keeps, pure", () => {
  test("by the session's beginning: before, ran on, start not held, on the day", () => {
    const rows = [
      decision("old", BEFORE, 1),
      decision("ran-on", BEFORE, 1),
      decision("ran-on", SINCE, 2),
      decision("cut", SINCE, 7),
      decision("on-the-day", SINCE, 1),
      // No `date` on the row: its `at`, in the zone.
      { name: "mcp.recall", day: 1, payload: JSON.stringify({ session: "lookup" }), at: Date.parse(`${SINCE}T00:30:00Z`) },
      { name: "recall.decision", day: 1, payload: "not json", at: Date.parse(`${SINCE}T09:00:00Z`) },
    ];
    const got = probeSince(rows, SINCE, { zone: ZONE });
    expect(got.sessions).toEqual({ counted: 2, before: 1, ranOn: 1, startNotHeld: 1 });
    expect(got.rowsLeftOut).toBe(4);
    expect(got.rows).toHaveLength(3);
    // The same moment is still the day before in a zone behind.
    expect(probeSince(rows.slice(5, 6), SINCE, { zone: "America/Denver" }).sessions.before).toBe(1);
  });

  test("a rolled-up day that names the session before the range leaves it out, whatever turn its held row says", () => {
    const rows = [decision("s", SINCE, 1)];
    const rolled = (firstDate: string | null) => [{ sessions: ["s"], spans: { "recall.decision": { firstDate } } }];
    expect(probeSince(rows, SINCE, { rolled: rolled(BEFORE) }).sessions.ranOn).toBe(1);
    expect(probeSince(rows, SINCE, { rolled: rolled(null) }).sessions.ranOn).toBe(1);
    expect(probeSince(rows, SINCE, { rolled: rolled(SINCE) }).sessions.counted).toBe(1);
  });
});

// ── through the real doors ─────────────────────────────────────────────────

const TURN = "the rotary compost tumbler again";

function sessionOn(prefix: string): string {
  for (let i = 0; ; i++) {
    const id = `${prefix}-${String(i)}`;
    if (hashArm(LT3P_ARM, id) === "new") return id;
  }
}

/** A straddling session and one begun on the day, each with turns, a rating, an open and a lookup. */
function world(): void {
  const a = openAdapter(
    { dataDir: dir, injectionBudgetBytes: 9_000, timeZone: ZONE, sessionArms: true },
    { command: "/bin/true", args: ["runner"], spawner: () => ({ pid: 1 }), embedder: null },
  );
  const store = findable(a.counterpart.store);
  for (let i = 0; i < 200; i++) store.put({ type: "memory", kind: "fact", body: `Unrelated record ${String(i)} about item${String(i)} and widget${String(i)}.` });
  const preference = store.put({
    type: "memory",
    kind: "fact",
    title: "Sam: tumbler write-ups go out plain",
    body: "Sam: write up the rotary compost tumbler as plain text, never in a quote block.",
    saidBy: "owner",
    about: "us",
  });
  const prompt = (session: string) =>
    a.userPromptSubmit(
      toHookInput(
        { session_id: session, hook_event_name: "UserPromptSubmit", cwd: SCOPE, prompt: TURN },
        { scope: SCOPE, timeZone: ZONE, env: { CLAUDE_CODE_ENTRYPOINT: "cli", CLAUDE_CODE_SESSION_ATTENDED: "1" }, dataDir: dir },
      ),
    );
  const after = (session: string, score: number): void => {
    a.counterpart.rateShown(session, [{ id: preference, score }], { at: SINCE });
    a.counterpart.noteAdapterEvent("recall.credit", { session, date: SINCE, expandedIds: [preference] });
    a.counterpart.noteAdapterEvent("mcp.recall", { session, path: "handle", ids: [preference] });
  };
  const straddle = sessionOn("straddle");
  const fresh = sessionOn("fresh");
  setSystemTime(new Date(`${BEFORE}T15:00:00.000Z`));
  prompt(straddle);
  setSystemTime(new Date(`${SINCE}T15:00:00.000Z`));
  prompt(straddle);
  prompt(fresh);
  after(straddle, 1);
  after(fresh, 3);
  a.counterpart.close();
}

async function probe(...more: string[]): Promise<{ code: number; out: string[]; err: string[] }> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await run(["probe-oq4", "--dir", dir, ...more], { io: { out: (l) => out.push(l), err: (l) => err.push(l) }, env: {} });
  return { code, out, err };
}

describe("counterparts probe-oq4 --since", () => {
  test("every table counts only the session that began on the day, and the top says so", async () => {
    world();
    const all = await probe();
    const got = await probe("--since", SINCE);
    expect(got.err).toEqual([]);
    expect(got.code).toBe(EXIT.ok);
    expect(got.out[0]).toBe(`since ${SINCE}: every table below counts only sessions whose first turn is on or after that day`);
    expect(got.out[1]).toStartWith("1 session(s) counted; left out: 0 dated before it, 1 that began before it and ran on, 0 whose");
    const lt3p = (lines: string[]): string => lines[lines.findIndex((l) => l.startsWith("LT3-P preferences by arm")) + 2] ?? "";
    expect(lt3p(all.out)).toMatch(/^new\s+2\s+3\s.*0\/1\/0\/1 \(0\)\s+2\s/);
    expect(lt3p(got.out)).toMatch(/^new\s+1\s+1\s.*0\/0\/0\/1 \(0\)\s+1\s/);
    expect(got.out.some((l) => l.startsWith(BEFORE))).toBe(false);
    expect(got.out).toContain("rows: 1 recall.decision, 1 recall.credit, 0 unparseable");
    expect(got.out.find((l) => l.startsWith("rows:") && l.includes("recall.rated"))).toBe("rows: 1 recall.rated");

    // A range that takes everything prints the same tables, under its two lines.
    const wide = await probe("--since", "2026-01-01");
    expect(wide.out.slice(3)).toEqual(all.out);
  });

  test("a bad, impossible or missing day is refused", async () => {
    world();
    // The console's own parser refuses a flag with no value, before the command.
    const bare = await probe("--since");
    expect(bare.code).not.toBe(EXIT.ok);
    expect(bare.out).toEqual([]);
    expect(bare.err.join("\n")).toContain("since");
    for (const bad of [["--since", "yesterday"], ["--since", "2026-02-30"], ["--since="]]) {
      const got = await probe(...bad);
      expect(got.code).toBe(EXIT.usage);
      expect(got.out).toEqual([]);
      expect(got.err.join("\n")).toContain("--since takes a day, YYYY-MM-DD");
    }
  });

  test("a session whose first turns were rolled up and dropped is left out; the summaries are named and not merged", async () => {
    world();
    setSystemTime(new Date(`${SINCE}T16:00:00.000Z`));
    const a = openAdapter({ dataDir: dir, timeZone: ZONE }, { command: "/bin/true", args: ["runner"], spawner: () => ({ pid: 1 }), embedder: null });
    const store = a.counterpart.store;
    store.appendEvent({ name: "recall.decision", day: 0, ref: "pruned", payload: { session: "pruned", date: BEFORE, turn: 1, footnotes: [] } });
    for (let i = 1; i <= 41; i++) store.advanceClock(new Date(Date.UTC(2026, 11, 23 + i)).toISOString().slice(0, 10));
    expect(store.pruneEvents().rolled).toBeGreaterThan(0);
    expect(store.eventLog({ name: "recall.decision", ref: "pruned" })).toEqual([]);
    // A later turn of the same session: by itself it looks like a beginning.
    store.appendEvent({ name: "recall.decision", day: 41, ref: "pruned", payload: { session: "pruned", date: SINCE, turn: 1, footnotes: ["mem_x"] } });
    a.counterpart.close();
    const got = await probe("--since", SINCE);
    expect(got.out[1]).toContain("1 that began before it and ran on");
    expect(got.out[2]).toStartWith("rolled-up days are not covered");
    expect(got.out.some((l) => l.startsWith(BEFORE))).toBe(false);
  });
});
