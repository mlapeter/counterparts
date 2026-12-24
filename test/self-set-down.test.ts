/**
 * WHAT THE PAGE SETS DOWN (PG1, 2026-11-09; Mike's decision 11-07): a
 * nightly page write names what it takes out, the engine's sentence diff
 * catches what it did not name, each set-down line becomes a memory about me,
 * the next wake says it once, the night's writers are shown the ones life
 * touched since, and recall "set down" lists them.
 *
 * Two halves. THE DIFF, pure, on hand-built page pairs: the samples a
 * reviewer reads to judge "folded vs gone" (and `tools/set-down-diff.ts` runs
 * the same function on real pages). THE NIGHT, real path: `runNight` with a
 * stubbed claude in the seat whose children call the memory's MCP server as a
 * night child does — day's end through the dream tool's `writer` phase and
 * `self_page`, the reflection through the `reflect` tool — then the shaped
 * wake through `Counterpart#wake`, and the MCP `recall` handle.
 *
 * Hermetic: a fresh temp data dir per test, removed after; every word is
 * invented placeholder prose.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { runNight } from "../src/adapters/claude-code/index.js";
import type { NightAnswer } from "../src/adapters/claude-code/index.js";
import { ClaudeCodeAdapter } from "../src/adapters/claude-code/hooks.js";
import type { HookInput } from "../src/adapters/claude-code/hooks.js";
import type { ScopeVerdict } from "../src/adapters/scopes.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { NIGHT_LISTS_EVENT } from "../src/adapters/mcp/server-self-tools.js";
import type { ToolResult } from "../src/adapters/mcp/index.js";
import { Counterpart } from "../src/core/counterpart.js";
import type { Seat, SeatAct, SeatAsk } from "../src/core/counterpart.js";
import { SELF_TUNABLES, pageWriterNight } from "../src/core/self/index.js";
import { SET_DOWN_BACK_EVENT, SET_DOWN_EVENT, SET_DOWN_META, SET_DOWN_TAG, UNNAMED_WHY, UNSURE_WHY, askedOff, diffSetDowns, isQuoted, isSetDown, readSetDowns, recordSetDowns, setDownsNamedLines, setDownsTouched } from "../src/core/self/set-down.js";
import type { SetDownVerdict } from "../src/core/self/set-down.js";
import { SET_DOWN_LIMITS, WAKE_SHAPE_KEY } from "../src/core/self/tunables.js";

const S = SELF_TUNABLES as { PAGE_SPLIT: boolean };
const SPLIT_WAS = S.PAGE_SPLIT;
const SESSION = "s-set-down";
const DAY_MS = 86_400_000;
const BUDGET = 9_000;
let root: string;
let dir: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-set-down-"));
  dir = join(root, "store");
  S.PAGE_SPLIT = true;
});

afterEach(() => {
  S.PAGE_SPLIT = SPLIT_WAS;
  rmSync(root, { recursive: true, force: true });
});

const sc = (r: ToolResult): Record<string, unknown> => r.structuredContent;

function open(at: () => number = Date.now): Counterpart {
  return Counterpart.open({ dir, identity: { name: "Mike" }, now: at, timeZone: "UTC" });
}

// ── the diff, on hand-built pages: the reviewer's samples ───────────────────

describe("the sentence diff: reworded and folded are kept, the rest set down", () => {
  const BEFORE = [
    "## Lately",
    "",
    "Lately the work has been the night's children, one at a time.",
    "Before blaming a glaze, I check which kiln, shelf or clay body was used.",
    "",
    "## How I work",
    "",
    "- Kiln logs wander: check, then mend the log.",
    "- Form isn't a closing step.",
    "- Fire when dried; cone color, not clock time, tells batches apart.",
    "- I sketch slowly, without a plan, and keep what I liked.",
  ].join("\n");

  test("word for word kept: nothing; reworded: kept; split in two: kept", () => {
    const after = BEFORE.replace("- Fire when dried; cone color, not clock time, tells batches apart.", "- I fire once it's dried. Cone color, not clock time, tells the batches apart.");
    const d = diffSetDowns(BEFORE, after);
    expect(d.verdicts.map((v) => [v.outcome, v.line])).toEqual([["reworded", "Fire when dried; cone color, not clock time, tells batches apart."]]);
  });

  test("the writer's account is trusted as given: folded and reworded are kept wherever the words went, anything else is set down as named", () => {
    // A fold the words alone can't see (the review of #789: true folds scored 0.36 on real pages).
    const spread = BEFORE.replace(
      "Before blaming a glaze, I check which kiln, shelf or clay body was used.",
      "On 10-09 the wrong kiln ran for a day, on the right-looking shelf. I lost the batch to it. Now I check first.",
    );
    const d = diffSetDowns(BEFORE, spread, [{ line: "Before blaming a glaze, I check which kiln, shelf or clay body was used.", why: "folded into Lately's 10-09 story" }]);
    expect(d.verdicts.map((v) => [v.outcome, v.accounted])).toEqual([["folded", true]]);
    const r = diffSetDowns(BEFORE, spread, [{ line: "Before blaming a glaze, I check which kiln, shelf or clay body was used.", why: "reworded as the 10-09 story" }]);
    expect(r.verdicts.map((v) => v.outcome)).toEqual(["reworded"]);
    const after = BEFORE.replace("- Kiln logs wander: check, then mend the log.\n", "");
    const n = diffSetDowns(BEFORE, after, [
      { line: "Kiln logs wander: check, then mend the log.", why: "no longer lived" },
      { line: "I sketch slowly, without a plan, and keep what I liked.", why: "room" },
    ]);
    expect(n.verdicts.map((x) => [x.outcome, x.why])).toEqual([["named", "no longer lived"]]);
    expect(n.unmatchedNamed.map((x) => x.line)).toEqual(["I sketch slowly, without a plan, and keep what I liked."]);
  });

  test("not accounted for: a trim to a clause, or a word dropped, is the line still there", () => {
    const trimmed = BEFORE.replace("- I sketch slowly, without a plan, and keep what I liked.", "- I sketch slowly, without a plan.");
    expect(diffSetDowns(BEFORE, trimmed).verdicts.map((v) => [v.outcome, v.why])).toEqual([["reworded", "still on the page, trimmed or grown"]]);
    const word = BEFORE.replace("Before blaming a glaze, I check which kiln, shelf or clay body was used.", "Before blaming a glaze, I check which kiln or clay body was used.");
    expect(diffSetDowns(BEFORE, word).verdicts.map((v) => v.outcome)).toEqual(["reworded"]);
  });

  test("not accounted for and clearly gone (no words, no clause, no anchor left): quoted unnamed; otherwise a quiet 'maybe reworded'", () => {
    const after = BEFORE.replace("- Form isn't a closing step.\n", "");
    const gone = diffSetDowns(BEFORE, after).verdicts;
    expect(gone.map((v) => [v.outcome, v.why, isQuoted(v)])).toEqual([["unnamed", UNNAMED_WHY, true]]);
    // A clause kept ("never skip the glaze test" → "never skip it"): not quoted.
    const clauseBefore = "## How I work\n\n- Never skip the glaze test; the kiln log shows the cost each spring.\n- I fire slowly.";
    const clauseAfter = "## How I work\n\n- A separate tile goes in every firing; never skip the glaze.\n- I fire slowly.";
    expect(diffSetDowns(clauseBefore, clauseAfter).verdicts.map((v) => [v.outcome, v.why, isQuoted(v)])).toEqual([["unsure", UNSURE_WHY, false]]);
    // An anchor kept: a word only this line carried, now elsewhere on the page.
    const anchorBefore = "## Lately\n\n- Mira posts in the zqforum; the welcome carried a note in my voice.\n- I fire slowly.";
    const anchorAfter = "## Lately\n\n- One post a day in the zqforum, after approval.\n- I fire slowly.";
    expect(diffSetDowns(anchorBefore, anchorAfter).verdicts.map((v) => v.outcome)).toEqual(["unsure"]);
    // A root in a rewritten sentence ("Glazes over guesses." merged into "Glaze a test tile…, with a control").
    const rootBefore = "## How I work\n\n- Glaze a test tile first.\n- Glazes over guesses.";
    const rootAfter = "## How I work\n\n- Glaze a test tile first, with a control.";
    expect(diffSetDowns(rootBefore, rootAfter).verdicts.find((v) => v.line.startsWith("Glazes"))?.outcome).toBe("unsure");
  });

  test("common page words are not a fold: a short rule whose words recur elsewhere on the page is still set down", () => {
    // "check", "log", "mend" all appear on the new page, spread over unrelated sentences.
    const after = [
      "## Lately",
      "",
      "Lately I check on the night's children one at a time, and I log what each one did.",
      "I mend the shelf first.",
      "",
      "## How I work",
      "",
      "- Fire when dried; cone color, not clock time, tells batches apart.",
    ].join("\n");
    const v = diffSetDowns(BEFORE, after).verdicts.find((x) => x.line.startsWith("Kiln logs wander"));
    expect(isSetDown(v as SetDownVerdict)).toBe(true);
    expect(v?.share).toBeLessThan(0.7);
  });

  test("an opening of the line names it, as a claim's does", () => {
    const after = BEFORE.replace("- I sketch slowly, without a plan, and keep what I liked.\n", "").replace("- I sketch slowly, without a plan, and keep what I liked.", "");
    const d = diffSetDowns(BEFORE, after, [{ line: "I sketch slowly, without a plan", why: "no longer lived" }]);
    expect(d.verdicts.map((x) => [x.outcome, x.why])).toEqual([["named", "no longer lived"]]);
  });
});

// ── the night, real path ────────────────────────────────────────────────────

const PAGE = [
  "## Core",
  "",
  "I say what I do not know before I guess. I keep my word small and keep it.",
  "",
  "## Lately",
  "",
  "Lately the work has been the night's children, one at a time.",
  "Before blaming a glaze, I check which kiln, shelf or clay body was used.",
  "",
  "## How I work",
  "",
  "- Kiln logs wander: check, then mend the log.",
  "- Form isn't a closing step.",
  "- I test through the real doors before I call a thing done.",
  "- Fire when dried; cone color, not clock time, tells batches apart.",
].join("\n");

/** Day's end's page: a fold, a rewording, a named drop and an unnamed one. */
const WRITER_PAGE = [
  "## Core",
  "",
  "I say what I do not know before I guess. I keep my word small and keep it.",
  "",
  "## Lately",
  "",
  "Lately the work has been the night's children, one at a time. On 10-09 a wrong kiln cost a batch. The shelf looked right. Now I check what was used before blaming the glaze.",
  "",
  "## How I work",
  "",
  "- I test through the real doors before I call a thing done.",
  "- I fire once it's dried; cone color, not clock time, tells the batches apart.",
].join("\n");

const WRITER_NAMED = [
  { line: "Kiln logs wander: check, then mend the log.", why: "no longer lived" },
  { line: "Before blaming a glaze, I check which kiln, shelf or clay body was used.", why: "folded into Lately's 10-09 story" },
];

type Act = (ask: SeatAsk, s: McpServer, c: Counterpart) => Promise<void>;

function seat(acts: Partial<Record<SeatAct, Act>>, at: () => number): Seat<NightAnswer> {
  return {
    name: "test",
    async answer(ask) {
      const act = acts[ask.act];
      if (act !== undefined) {
        const c = open(at);
        try {
          const s = new McpServer({ counterpart: c, session: ask.session, scope: ask.scope, registryDir: dir, env: { COUNTERPARTS_NIGHT_CHILD: ask.act, COUNTERPARTS_NIGHT_RUN: ask.run } });
          await act(ask, s, c);
        } finally {
          c.close();
        }
      }
      return { refused: null, started: true, code: 0, timedOut: false, error: null, ms: 1 };
    },
  };
}

function night(s: Seat<NightAnswer>, run: string, at: () => number): ReturnType<typeof runNight> {
  return runNight({ open: () => open(at), config: { dataDir: dir }, now: at, run, session: SESSION, scope: "/proj", kind: { kind: "night" }, seat: s });
}

/** The page and a lived day before tonight, and the core memory the reflection cites. */
function setUp(at: () => number): { core: string } {
  const c = open(() => at() - DAY_MS);
  try {
    c.store.setMeta(WAKE_SHAPE_KEY, "on");
    c.revisePage(PAGE, { reason: "a first page", by: "owner" });
    const day = c.store.livedDay();
    const core = c.store.put({ type: "memory", kind: "self", body: "I say what I do not know before I guess; Mike asked for it.", salience: { relevance: 0.8, emotional: 0.4, predictive: 0.8 }, physics: { birthDay: day, lastUsedDay: day } });
    c.store.put({ type: "memory", kind: "fact", body: "A placeholder thing noticed yesterday, at the zqbench.", learnedOn: pageWriterNight(c.store).about });
    return { core };
  } finally {
    c.close();
  }
}

/** The reflection's finish through the reflect tool: Core with one sentence named as set down. */
const reflectionAct =
  (core: string, page: string, setDown: readonly { line: string; why: string }[], seen?: string[]): Act =>
  async (_ask, s) => {
    const b = sc(await s.call("reflect", { phase: "begin", session: SESSION }));
    seen?.push(JSON.stringify(b));
    const id = String(b["reflection"]);
    for (let p = 2; p <= Number(b["of"] ?? 1); p += 1) seen?.push(JSON.stringify(sc(await s.call("reflect", { phase: "part", session: SESSION, reflection: id, part: p }))));
    const f = await s.call("reflect", { phase: "finish", session: SESSION, reflection: id, entry: "A night of small things.", cites: [core], page: { text: page, cites: [core], setDown } });
    expect(f.isError ?? false).toBe(false);
  };

describe("a night that rewrites the page", () => {
  test("named, unnamed and folded at day's end, named by the reflection: three memories about me, the next wake says it once, recall lists them", async () => {
    let now = Date.parse("2026-11-08T07:00:00Z");
    const at = (): number => now;
    const { core } = setUp(at);
    let block = "";
    let wrote: Record<string, unknown> = {};
    await night(
      seat(
        {
          writer: async (_ask, s) => {
            const r = await s.call("dream", { phase: "writer", session: SESSION });
            block = String(sc(r)["read"]);
            wrote = sc(await s.call("self_page", { body: WRITER_PAGE, reason: "day's end", session: SESSION, ifVersion: sc(r)["ifVersion"], setDown: WRITER_NAMED }));
          },
          reflection: reflectionAct(core, "## Core\n\nI say what I do not know before I guess.", [{ line: "I keep my word small and keep it.", why: "retired by the 11-01 publishing ruling" }]),
        },
        at,
      ),
      "nrn_set_down",
      at,
    );
    // Day's end was asked to name what it sets down, and its answer says what was recorded.
    expect(block).toContain("pass `setDown`");
    expect(wrote["stored"]).toBe(true);
    expect(String(wrote["setDown"])).toContain("Set down 2 lines (1 as you named it, 1 you didn't account for");
    expect(String(wrote["setDown"])).toContain("2 gone word for word were folded or reworded");

    const c = open(at);
    try {
      const rows = readSetDowns(c.store);
      // Newest first: the reflection's, then day's end's two (the fold and the rewording are not set-downs).
      expect(rows.map((r) => `${r.by} ${String(r.named)} ${r.line}`).sort()).toEqual([
        "reflection true I keep my word small and keep it.",
        "writer false Form isn't a closing step.",
        "writer true Kiln logs wander: check, then mend the log.",
      ]);
      const drift = rows.find((r) => r.line.startsWith("Kiln logs wander"));
      if (drift === undefined) throw new Error("no set-down for Kiln logs wander");
      const row = c.store.row(drift.id);
      const doc = c.store.readProse(drift.id);
      expect(doc.title).toBe("Set down from my page 11-08: Kiln logs wander: check, then mend the log.");
      expect(doc.body.startsWith("Kiln logs wander: check, then mend the log.\n\n")).toBe(true);
      expect(doc.body).toContain("Why: no longer lived.");
      expect(row?.about).toBe("me");
      expect(row?.source).toBe("reflection");
      expect(c.store.tagsOf(drift.id).map((t) => t.tag)).toEqual([SET_DOWN_TAG]);
      expect(doc.meta["unresolved"]).toBeUndefined();
      const facts = doc.meta[SET_DOWN_META] as Record<string, unknown>;
      expect(facts["from"]).toBe(drift.from);
      expect(facts["section"]).toBe("How I work");
      expect(rows.find((r) => r.line.startsWith("Form"))?.why).toBe(UNNAMED_WHY);
      expect(rows.find((r) => r.line.startsWith("I keep"))?.why).toBe("retired by the 11-01 publishing ruling");
      // The log carries counts and ids, never a set-down line's words; what the
      // writer kept by its own word (folded) rides with its claim, for audit.
      const events = c.store.eventLog({ name: SET_DOWN_EVENT, sinceDay: 0, order: "asc", limit: 10 });
      expect(events).toHaveLength(2);
      for (const e of events) {
        expect(e.payload ?? "").not.toContain("Kiln logs wander");
        expect(e.payload ?? "").not.toContain("Form isn't");
        expect(e.payload ?? "").not.toContain("keep my word");
      }
      expect(JSON.parse(events[0]?.payload ?? "{}")).toMatchObject({
        by: "writer",
        named: 1,
        unnamed: 1,
        folded: 1,
        reworded: 1,
        writerFolded: 1,
        engineReworded: 1,
        writerClaims: [{ line: WRITER_NAMED[1]?.line, as: "folded", why: WRITER_NAMED[1]?.why }],
      });

      // The next morning's first wake, before its night: said once, with the line, and the door.
      now += DAY_MS;
      c.store.advanceClock(new Date(now).toISOString().slice(0, 10));
    } finally {
      c.close();
    }
    const m = open(at);
    try {
      const w = m.wake(BUDGET, { date: new Date(now).toISOString().slice(0, 10) }, { scope: "/proj", session: "s-morning" });
      expect(w.ok).toBe(true);
      const lines = w.text.split("\n").filter((l) => l.startsWith("Set down from my page last night:"));
      expect(lines).toEqual([`Set down from my page last night: "Kiln logs wander: check, then mend the log."; "Form isn't a closing step.", and 1 more (recall "set down")`]);
      // Told once: not again as news, nor anywhere else in the wake.
      expect(w.text.split("Kiln logs wander").length - 1).toBe(1);
      expect(w.text).not.toContain("Set down from my page 11-08");
      // Told once: a later session's wake that day doesn't tell it again.
      now += 3_600_000;
      const later = m.wake(BUDGET, { date: new Date(now).toISOString().slice(0, 10) }, { scope: "/proj", session: "s-later" });
      expect(later.ok).toBe(true);
      expect(later.text).not.toContain("Set down from my page last night");

      // recall "set down", through the MCP door: newest first, with why and date.
      const s = new McpServer({ counterpart: m, session: "s-morning", scope: "/proj", registryDir: dir });
      const r = sc(await s.call("recall", { handle: "set down" }));
      expect(r["total"]).toBe(3);
      const items = r["items"] as Record<string, unknown>[];
      expect(items[0]).toMatchObject({ line: "I keep my word small and keep it.", why: "retired by the 11-01 publishing ruling", date: "2026-11-08", named: true, section: "Core" });
      expect(items.find((i) => i["line"] === "Form isn't a closing step.")).toMatchObject({ named: false, why: UNNAMED_WHY });
    } finally {
      m.close();
    }
  });

  test("a quiet night (the page kept, a sentence only reworded): no memory, no event, no wake line", async () => {
    let now = Date.parse("2026-11-08T07:00:00Z");
    const at = (): number => now;
    const { core } = setUp(at);
    await night(
      seat(
        {
          writer: async (_ask, s) => {
            const r = await s.call("dream", { phase: "writer", session: SESSION });
            await s.call("self_page", { body: PAGE.replace("- Fire when dried; cone color, not clock time, tells batches apart.", "- I fire once dried; cone color, not clock time, tells batches apart."), reason: "day's end", session: SESSION, ifVersion: sc(r)["ifVersion"] });
          },
          reflection: reflectionAct(core, "## Core\n\nI say what I do not know before I guess. I keep my word small and keep it.", []),
        },
        at,
      ),
      "nrn_quiet",
      at,
    );
    now += DAY_MS;
    const c = open(at);
    try {
      c.store.advanceClock(new Date(now).toISOString().slice(0, 10));
      expect(readSetDowns(c.store)).toEqual([]);
      // The rewording is counted on the event, and nothing is set down.
      const events = c.store.eventLog({ name: SET_DOWN_EVENT, sinceDay: 0, order: "asc", limit: 10 });
      expect(events.map((e) => JSON.parse(e.payload ?? "{}") as Record<string, unknown>).every((p) => (p["ids"] as unknown[]).length === 0)).toBe(true);
      const w = c.wake(BUDGET, { date: new Date(now).toISOString().slice(0, 10) }, { scope: "/proj", session: "s-morning" });
      expect(w.text).not.toContain("Set down from my page");
    } finally {
      c.close();
    }
  });

  for (const [what, both, expected] of [
    ["beside another line: only the other is told, and it isn't counted", true, 'Set down from my page last night: "Kiln logs wander: check, then mend the log." (recall "set down")'],
    ["the only line: nothing is said", false, null],
  ] as const) {
    test(`a line somebody asked off isn't read back the next morning, through the real session start (${what})`, async () => {
      let now = Date.parse("2026-11-08T07:00:00Z");
      const at = (): number => now;
      const { core } = setUp(at);
      const asked = { line: "Form isn't a closing step.", why: "room", onRequest: true };
      const other = { line: "Kiln logs wander: check, then mend the log.", why: "no longer lived" };
      const down = both ? [asked, other] : [asked];
      await night(
        seat(
          {
            writer: async (_ask, s) => {
              const r = await s.call("dream", { phase: "writer", session: SESSION });
              const body = down.reduce((b, d) => b.replace(`- ${d.line}\n`, ""), PAGE);
              const w = sc(await s.call("self_page", { body, reason: "day's end", session: SESSION, ifVersion: sc(r)["ifVersion"], setDown: down }));
              expect(String(w["setDown"])).toContain(`Set down ${String(down.length)} line`);
            },
            reflection: reflectionAct(core, "## Core\n\nI say what I do not know before I guess. I keep my word small and keep it.", []),
          },
          at,
        ),
        "nrn_asked",
        at,
      );
      now += DAY_MS;
      const c = open(at);
      try {
        const date = new Date(now).toISOString().slice(0, 10);
        c.store.advanceClock(date);
        c.rebrief({ budgetBytes: BUDGET, at: date });
        const adapter = new ClaudeCodeAdapter({
          counterpart: c,
          config: { dataDir: dir, injectionBudgetBytes: BUDGET },
          now: at,
          scope: { mode: "on", matched: "/proj", entry: null } as ScopeVerdict,
          command: "/bin/true",
          args: ["runner"],
          spawner: () => ({ pid: 4242 }),
        });
        const out = adapter.sessionStart({ sessionId: "s-morning", scope: "/proj", at: date } as HookInput);
        expect(out.ok).toBe(true);
        expect(out.injection.split("\n").filter((l) => l.startsWith("Set down from my page"))).toEqual(expected === null ? [] : [expected]);
        expect(out.injection).not.toContain("closing step");
      } finally {
        c.close();
      }
    });
  }

  test("the way back: a set-down life touched since is named to day's end by section, id and count, never its words, and recall opens it (2026-12-23); brought back, it is said, and recall marks it on the page again; the next night's wake doesn't tell the old night's", async () => {
    let now = Date.parse("2026-11-08T07:00:00Z");
    const at = (): number => now;
    const { core } = setUp(at);
    await night(
      seat(
        {
          writer: async (_ask, s) => {
            const r = await s.call("dream", { phase: "writer", session: SESSION });
            await s.call("self_page", { body: WRITER_PAGE, reason: "day's end", session: SESSION, ifVersion: sc(r)["ifVersion"], setDown: WRITER_NAMED });
          },
          reflection: reflectionAct(core, "## Core\n\nI say what I do not know before I guess. I keep my word small and keep it.", []),
        },
        at,
      ),
      "nrn_first",
      at,
    );
    // The next day, life touches "Kiln logs wander": a newer memory says it again.
    now += DAY_MS;
    let driftId = "";
    {
      const c = open(at);
      try {
        c.store.advanceClock(new Date(now).toISOString().slice(0, 10));
        driftId = readSetDowns(c.store).find((r) => r.line.startsWith("Kiln logs wander"))?.id ?? "";
        expect(driftId).not.toBe("");
        const day = c.store.livedDay();
        c.store.put({ type: "memory", kind: "fact", body: "Kiln logs wandered again today: I had to check, then mend the log at the zqbench.", learnedOn: new Date(now).toISOString().slice(0, 10), physics: { birthDay: day, lastUsedDay: day } });
        // Form was recalled and used.
        const shape = readSetDowns(c.store).find((r) => r.line.startsWith("Form"))?.id ?? "";
        c.store.updatePhysics(shape, { uses: 1, lastUsedDay: day });
      } finally {
        c.close();
      }
    }
    now += DAY_MS;
    let block = "";
    let opened = "";
    let wrote: Record<string, unknown> = {};
    const bundle: string[] = [];
    await night(
      seat(
        {
          writer: async (_ask, s) => {
            const r = await s.call("dream", { phase: "writer", session: SESSION });
            block = String(sc(r)["read"]);
            opened = JSON.stringify(sc(await s.call("recall", { ids: [driftId] })));
            // Brought back, in its own words.
            wrote = sc(await s.call("self_page", { body: `${WRITER_PAGE}\n- Kiln logs wander: check, then mend the log.`, reason: "day's end", session: SESSION, ifVersion: sc(r)["ifVersion"] }));
          },
          reflection: reflectionAct(core, "## Core\n\nI say what I do not know before I guess. I keep my word small and keep it.", [], bundle),
        },
        at,
      ),
      "nrn_second",
      at,
    );
    // Day's end is told where each stood and that it came up, not its words or why; the memory that says one again is the day's own.
    expect(block).toContain(`- ${driftId} · How I work · said again in a newer memory`);
    expect(block).toMatch(/- mem_\w+ · How I work · came up 1 time\n/);
    expect(block).not.toContain("Kiln logs wander:");
    expect(block).not.toContain("Form isn't a closing step");
    expect(block).not.toContain("no longer lived)");
    expect(opened).toContain("Kiln logs wander");
    expect(block).toContain("Kiln logs wandered again today");
    expect(String(wrote["setDown"])).toContain(`Brought back: ${driftId}.`);
    // The reflection is not handed set-downs as lived memories about me (core, candidates, felt):
    // a set-down from a section that isn't its lane (How I work) is not in its bundle at all.
    expect(bundle.length).toBeGreaterThan(0);
    expect(bundle.join("\n")).not.toContain("Form isn't a finishing step");
    expect(bundle.join("\n")).not.toContain("Set down from my page");
    now += 60_000;
    const c = open(at);
    try {
      // Reading one at night doesn't count as it coming up.
      expect(c.store.row(driftId)?.uses).toBe(0);
      const back = c.store.eventLog({ name: SET_DOWN_BACK_EVENT, sinceDay: 0, order: "asc", limit: 10 });
      expect(back.map((e) => e.ref)).toEqual([driftId]);
      const s = new McpServer({ counterpart: c, session: "s-morning", scope: "/proj", registryDir: dir });
      const items = sc(await s.call("recall", { handle: "set down" }))["items"] as Record<string, unknown>[];
      expect(items.find((i) => i["id"] === driftId)?.["onPageAgain"]).toBe(true);
      // This morning's wake, a while after the night began: the newest night set nothing down, so the 11-08 night's lines are not told again.
      const w = c.wake(BUDGET, { date: new Date(now).toISOString().slice(0, 10) }, { scope: "/proj", session: "s-morning" });
      expect(w.text).not.toContain("Set down from my page");
    } finally {
      c.close();
    }
  });

  test("named back to day's end, a section no longer on the page isn't named: its heading may be what came off", () => {
    const c = open();
    try {
      c.revisePage("## Lately\n\nI sow in rows.\n\n## The present for Wren\n\nIt is a glasshouse.", { reason: "first", by: "writer" });
      c.revisePage("## Lately\n\nI rest on Sundays.", { reason: "the night", by: "writer", setDown: [{ line: "It is a glasshouse.", why: "room" }, { line: "I sow in rows.", why: "room" }] });
      for (const r of readSetDowns(c.store)) c.store.updatePhysics(r.id, { uses: 3, lastUsedDay: c.store.livedDay() });
      const page = c.selfPage()?.body ?? "";
      const text = (setDownsNamedLines(setDownsTouched(c.store, { page, lane: "rest", core: "Core" }), page) ?? []).join("\n");
      expect(text).toContain("· Lately · came up 3 times");
      expect(text).toContain("· a section since gone · came up 3 times");
      expect(text).not.toMatch(/Wren|glasshouse|sow in rows|room/);
    } finally {
      c.close();
    }
  });

  test("a reason that says somebody asked: the obvious wordings; the page's length, a ruling or room aren't one", () => {
    const off = (why: string): boolean => askedOff({ line: "I sow in rows.", why, named: true });
    for (const why of ["asked off", "Mike asked me to take it off", "told me to take it off", "Mike said to drop it", "per Mike", "Per Wren's note", "Wren requested it", "asked for a shorter page, and to drop this"]) expect([why, off(why)]).toEqual([why, true]);
    for (const why of ["room", "no longer lived", "retired by the newer ruling", "one lesson per line", "told in Lately now", "asked for shorter pages", "room; Mike wanted a shorter page."]) expect([why, off(why)]).toEqual([why, false]);
  });

  test("called a rewording, as somebody asked: recorded as set down; a plain rewording, or a fold that quotes the page, still isn't", () => {
    const before = "## Lately\n\nI sow in rows by the fence.";
    const after = "## Lately\n\nI plant in lines near the hedge.";
    const outcome = (why: string): string | undefined => diffSetDowns(before, after, [{ line: "I sow in rows by the fence.", why }]).verdicts[0]?.outcome;
    expect(outcome("Reworded, as Mike asked")).toBe("named");
    expect(outcome("reworded")).toBe("reworded");
    expect(outcome('folded into "Mike asked for a hedge"')).toBe("folded");
  });

  test("a page held past its room and kept at the run's end still names what it set down", () => {
    const c = open();
    try {
      c.revisePage(PAGE, { reason: "first", by: "owner" });
      const room = SELF_TUNABLES.PAGE_ROOM_BYTES;
      const long = WRITER_PAGE.replace("## How I work", `## How I work\n\n${"Small things, one after another, every day. ".repeat(Math.ceil(room / 40))}`);
      const held = c.revisePage(long, { by: "writer", reason: "the night", session: SESSION, setDown: WRITER_NAMED });
      expect(held.reason).toBe("past-room");
      expect(readSetDowns(c.store)).toEqual([]);
      const kept = c.self.keepHeldPage();
      expect(kept?.written).toBe(true);
      const rows = readSetDowns(c.store);
      expect(rows.find((r) => r.line.startsWith("Kiln logs wander"))).toMatchObject({ named: true, why: "no longer lived", by: "writer" });
      expect(rows.find((r) => r.line.startsWith("Form"))).toMatchObject({ named: false, why: UNNAMED_WHY });
    } finally {
      c.close();
    }
  });

  test("past one write's cap, never silent: the rest in ONE quiet memory with every line in full; a why is cut to its cap", () => {
    const c = open();
    try {
      const lines = Array.from({ length: SET_DOWN_LIMITS.MAX_PER_WRITE + 3 }, (_, i) => `Zqrule number ${String(i)} about glaze ${String(i)}x and kiln ${String(i)}y holds.`);
      const before = `## How I work\n\n${lines.map((l) => `- ${l}`).join("\n")}\n- I test first.`;
      const after = "## How I work\n\n- I test first.";
      const long = "no longer lived ".repeat(30);
      const r = recordSetDowns(c.store, {
        before: { body: before, version: 4, trace: null },
        after,
        version: 5,
        named: lines.map((line) => ({ line, why: long })),
        by: "writer",
        session: SESSION,
        date: "2026-11-08",
        day: c.store.livedDay(),
        pageId: "sch_test",
        claim: 0.4,
      });
      expect(r.over).toBe(3);
      expect(r.ids).toHaveLength(SET_DOWN_LIMITS.MAX_PER_WRITE + 1);
      const rows = readSetDowns(c.store);
      const rest = rows.find((x) => x.lines !== undefined);
      expect(rest?.quiet).toBe(true);
      expect(rest?.lines).toEqual(lines.slice(SET_DOWN_LIMITS.MAX_PER_WRITE));
      const body = c.store.readProse(rest?.id ?? "").body;
      for (const l of lines.slice(SET_DOWN_LIMITS.MAX_PER_WRITE)) expect(body).toContain(l);
      expect(c.store.readProse(rest?.id ?? "").title).toBe("Set down from my page 11-08: 3 more lines");
      for (const x of rows.filter((y) => y.lines === undefined)) expect(x.why.length).toBeLessThanOrEqual(SET_DOWN_LIMITS.WHY_CHARS);
    } finally {
      c.close();
    }
  });

  test("an owner's or a session's own edit is theirs: nothing is recorded", () => {
    const c = open();
    try {
      c.revisePage(PAGE, { reason: "first", by: "owner" });
      c.revisePage(WRITER_PAGE, { reason: "the owner trimmed it", by: "owner" });
      c.revisePage(PAGE, { reason: "a session", by: "session" });
      c.revisePage(WRITER_PAGE, { reason: "a session trimmed it", by: "session" });
      expect(readSetDowns(c.store)).toEqual([]);
      expect(c.store.eventLog({ name: SET_DOWN_EVENT, sinceDay: 0, order: "asc", limit: 10 })).toEqual([]);
    } finally {
      c.close();
    }
  });
});

// ── S1 (2026-11-30): the night's lists reach the engine, or the writer is told ──

describe("S1: day's end's and the reflection's setDown and claims, through the tools", () => {
  test("well formed: day's end's setDown (with a skill) and claims, and the reflection's page.setDown and page.claims, are recorded as the writers' own", async () => {
    const now = Date.parse("2026-11-08T07:00:00Z");
    const at = (): number => now;
    const { core } = setUp(at);
    let wrote: Record<string, unknown> = {};
    let finished: Record<string, unknown> = {};
    await night(
      seat(
        {
          writer: async (_ask, s) => {
            const r = await s.call("dream", { phase: "writer", session: SESSION });
            wrote = sc(
              await s.call("self_page", {
                body: WRITER_PAGE,
                reason: "day's end",
                session: SESSION,
                ifVersion: sc(r)["ifVersion"],
                setDown: [
                  ...WRITER_NAMED,
                  { line: "Fire when dried; cone color, not clock time, tells batches apart.", why: "reworded" },
                  { line: "Form isn't a closing step.", why: "moved to a skill", skill: "Form is part of the work, never a closing step." },
                ],
                claims: [{ text: "I test through the real doors before I call a thing done.", cites: [core] }],
              }),
            );
          },
          reflection: async (_ask, s) => {
            const b = sc(await s.call("reflect", { phase: "begin", session: SESSION }));
            const id = String(b["reflection"]);
            for (let p = 2; p <= Number(b["of"] ?? 1); p += 1) await s.call("reflect", { phase: "part", session: SESSION, reflection: id, part: p });
            finished = sc(
              await s.call("reflect", {
                phase: "finish",
                session: SESSION,
                reflection: id,
                entry: "A night of small things.",
                cites: [core],
                page: {
                  text: "## Core\n\nI say plainly what I do not know before I guess.",
                  cites: [core],
                  claims: [{ text: "I say plainly what I do not know before I guess.", cites: [core] }],
                  setDown: [
                    { line: "I say what I do not know before I guess.", why: "reworded" },
                    { line: "I keep my word small and keep it.", why: "retired by the 11-01 publishing ruling" },
                  ],
                },
              }),
            );
          },
        },
        at,
      ),
      "nrn_s1_shapes",
      at,
    );
    expect(wrote["stored"]).toBe(true);
    expect(wrote["notRead"]).toBeUndefined();
    expect(finished["notRead"]).toBeUndefined();
    const c = open(at);
    try {
      const events = c.store.eventLog({ name: SET_DOWN_EVENT, sinceDay: 0, order: "asc", limit: 10 }).map((e) => JSON.parse(e.payload ?? "{}") as Record<string, unknown>);
      const writer = events.find((e) => e["by"] === "writer");
      const reflection = events.find((e) => e["by"] === "reflection");
      expect(writer).toMatchObject({ sentNamed: 4, writerFolded: 1, writerReworded: 1, engineReworded: 0, unnamed: 0, unsure: 0 });
      expect((writer?.["writerClaims"] as unknown[]).length).toBe(2);
      expect(reflection).toMatchObject({ sentNamed: 2, writerReworded: 1, engineReworded: 0, named: 1 });
      expect((reflection?.["writerClaims"] as unknown[]).length).toBe(1);
      // The practice moved to a skill: a skill memory, named on its set-down.
      const moved = readSetDowns(c.store).find((r) => r.line === "Form isn't a closing step.");
      expect(moved?.why).toBe("moved to a skill");
      expect(c.store.row(String(moved?.skill))?.kind).toBe("skill");
      // Both writers' claims reached the page's trace.
      const revised = c.store.eventLog({ name: "self.page.revised", sinceDay: 0, order: "asc", limit: 10 }).map((e) => JSON.parse(e.payload ?? "{}") as Record<string, unknown>);
      expect(revised.find((e) => e["by"] === "writer")?.["claimsCited"]).toBe(1);
      expect(revised.find((e) => e["by"] === "reflection")?.["claimsCited"]).toBe(1);
      // The night's lists, counted: every entry sent was taken.
      const lists = c.store.eventLog({ name: NIGHT_LISTS_EVENT, sinceDay: 0, order: "asc", limit: 50 }).map((x) => JSON.parse(x.payload ?? "{}") as Record<string, unknown>);
      expect(lists.find((x) => x["tool"] === "self_page")).toMatchObject({ phase: "writer", received: { setDown: 4, claims: 1 }, accepted: { setDown: 4, claims: 1 } });
      expect(lists.find((x) => x["tool"] === "reflect")).toMatchObject({ phase: "finish", received: { page: 1, "page.claims": 1, "page.setDown": 2 }, accepted: { page: 1, "page.claims": 1, "page.setDown": 2 } });
    } finally {
      c.close();
    }
  });

  test("malformed: a setDown of strings, or entries without line, are said back rather than dropped without a word", async () => {
    const now = Date.parse("2026-11-08T07:00:00Z");
    const at = (): number => now;
    const { core } = setUp(at);
    let wrote: Record<string, unknown> = {};
    let finished: Record<string, unknown> = {};
    await night(
      seat(
        {
          writer: async (_ask, s) => {
            const r = await s.call("dream", { phase: "writer", session: SESSION });
            wrote = sc(
              await s.call("self_page", {
                body: WRITER_PAGE,
                reason: "day's end",
                session: SESSION,
                ifVersion: sc(r)["ifVersion"],
                setDown: ["Kiln logs wander: check, then mend the log.", { sentence: "Form isn't a closing step.", why: "room" }, WRITER_NAMED[1]],
              }),
            );
          },
          reflection: async (_ask, s) => {
            const b = sc(await s.call("reflect", { phase: "begin", session: SESSION }));
            const id = String(b["reflection"]);
            for (let p = 2; p <= Number(b["of"] ?? 1); p += 1) await s.call("reflect", { phase: "part", session: SESSION, reflection: id, part: p });
            finished = sc(
              await s.call("reflect", {
                phase: "finish",
                session: SESSION,
                reflection: id,
                entry: "A night of small things.",
                cites: [core],
                page: { text: "## Core\n\nI say what I do not know before I guess.", cites: [core], claims: ["I say what I do not know before I guess."], setDown: "I keep my word small and keep it." },
                feelings: ["warm", { id: core, emotion: "steady", core: "calm", strength: 0.5 }],
                beliefs: { filings: "none tonight" },
              }),
            );
          },
        },
        at,
      ),
      "nrn_s1_malformed",
      at,
    );
    expect(wrote["stored"]).toBe(true);
    expect(wrote["notRead"]).toEqual(["2 of 3 setDown entries were not read (each needs a line): send each as { line, why }."]);
    expect(finished["notRead"]).toEqual([
      "beliefs.filings was not a list, so none of it was read: send [{ belief, memory, stance }, …].",
      "1 of 2 feelings entries were not objects and were not read: send each as { id, core, emotion, strength, carried_by }.",
      "1 of 1 page.claims entries were not read (each needs a text): send each as { text, cites }.",
      "page.setDown was not a list, so none of it was read: send [{ line, why }, …].",
    ]);
    const c = open(at);
    try {
      const writer = c.store
        .eventLog({ name: SET_DOWN_EVENT, sinceDay: 0, order: "asc", limit: 10 })
        .map((e) => JSON.parse(e.payload ?? "{}") as Record<string, unknown>)
        .find((e) => e["by"] === "writer");
      // The one well-formed entry was read; the rest fell to the engine.
      expect(writer?.["sentNamed"]).toBe(1);
      // The night's rows count what was sent beside what was taken (S1 round 2).
      type Lists = { tool: string; phase: string; received: Record<string, number>; accepted: Record<string, number> };
      const lists = c.store.eventLog({ name: NIGHT_LISTS_EVENT, sinceDay: 0, order: "asc", limit: 50 }).map((x) => JSON.parse(x.payload ?? "{}") as Lists);
      expect(lists.find((x) => x.tool === "self_page")).toMatchObject({ phase: "writer", received: { setDown: 3 }, accepted: { setDown: 1 } });
      const r = lists.find((x) => x.tool === "reflect");
      expect(r?.received).toMatchObject({ page: 1, feelings: 2, beliefs: 1, "beliefs.filings": 1, "page.claims": 1, "page.setDown": 1 });
      expect(r?.accepted).toMatchObject({ "page.claims": 0, "page.setDown": 0 });
      expect(r?.accepted["feelings"] ?? 9).toBeLessThanOrEqual(1);
    } finally {
      c.close();
    }
  });

  test("omitted: day's end's page write and the reflection's finish with no lists still leave a night.lists row, with 0 for each", async () => {
    const now = Date.parse("2026-11-08T07:00:00Z");
    const at = (): number => now;
    const { core } = setUp(at);
    await night(
      seat(
        {
          writer: async (_ask, s) => {
            const r = await s.call("dream", { phase: "writer", session: SESSION });
            expect(sc(await s.call("self_page", { body: WRITER_PAGE, reason: "day's end", session: SESSION, ifVersion: sc(r)["ifVersion"] }))["stored"]).toBe(true);
          },
          reflection: async (_ask, s) => {
            const b = sc(await s.call("reflect", { phase: "begin", session: SESSION }));
            const id = String(b["reflection"]);
            for (let p = 2; p <= Number(b["of"] ?? 1); p += 1) await s.call("reflect", { phase: "part", session: SESSION, reflection: id, part: p });
            await s.call("reflect", { phase: "finish", session: SESSION, reflection: id, entry: "A night of small things.", cites: [core], page: { text: "## Core\n\nI say plainly what I do not know before I guess.", cites: [core] } });
          },
        },
        at,
      ),
      "nrn_s1_omitted",
      at,
    );
    const c = open(at);
    try {
      const lists = c.store.eventLog({ name: NIGHT_LISTS_EVENT, sinceDay: 0, order: "asc", limit: 50 }).map((x) => JSON.parse(x.payload ?? "{}") as Record<string, unknown>);
      expect(lists.find((x) => x["tool"] === "self_page")).toMatchObject({ phase: "writer", received: { setDown: 0, claims: 0 }, accepted: { setDown: 0, claims: 0 } });
      expect(lists.find((x) => x["tool"] === "reflect")).toMatchObject({ phase: "finish", received: { page: 1, "page.setDown": 0, "page.claims": 0, feelings: 0, share: 0 }, accepted: { page: 1, "page.setDown": 0 } });
    } finally {
      c.close();
    }
  });
});
