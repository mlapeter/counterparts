/**
 * THE PER-DIRECTORY HANDOFF (E1) — the row, its exemptions, the pointer at the
 * wake, the expiry, and the proof that a store with no handoff composes exactly
 * the wake it composed before this module existed.
 *
 * Hermetic by construction (CLAUDE.md): every test makes a fresh temp data dir
 * in `beforeEach` and removes only that path in `afterEach`, on failure too.
 *
 * The handoff bodies here are NEUTRAL PLACEHOLDER PROSE, for the reason the
 * page's fixtures are: a fixture that reads like real working context is one
 * somebody later mistakes for some.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { episodeGate } from "../src/core/bridge.js";
import { Counterpart } from "../src/core/counterpart.js";
import {
  HANDOFF_EXCERPT_BYTES,
  HANDOFF_KIND,
  HANDOFF_LIFE_DAYS,
  HANDOFF_MAX_BYTES,
  HANDOFF_RESERVE_MARGIN_BYTES,
  HANDOFF_RESERVE_MAX_BYTES,
  HANDOFF_CLEARED_EVENT,
  HANDOFF_REFUSED_EVENT,
  HANDOFF_ROLE,
  HANDOFF_SHOWN_EVENT,
  HANDOFF_WRITTEN_EVENT,
  Handoffs,
  excerpt,
  findHandoffRow,
  handoffRows,
  handoffTitle,
  isHandoffRow,
  PLAN_STATUSES,
  SINCE_READ,
  SINCE_SHOWN,
  SINCE_TITLE_BYTES,
  planWord,
  sinceLine,
  modelWords,
  readHandoff,
  reserveBytes,
  WIDEST_POINTER_SINCE,
} from "../src/core/handoff/index.js";
import type { Handoff, PlanSince } from "../src/core/handoff/index.js";
import { STANDS_OTHERS, standsLadder } from "../src/core/handoff/index.js";
import type { StandsRung } from "../src/core/handoff/index.js";
import { isHandoff } from "../src/core/recall/index.js";
import { runCycle } from "../src/core/sleep/index.js";
import { Store } from "../src/core/store/index.js";
import { localDate } from "../src/core/time.js";
import { PREFACE_RESERVE_BYTES, PUBLISHED_WORDS, readSentinel } from "../src/core/self/index.js";
import { MECHANISMS, firedReport } from "../src/adapters/fired.js";
import { DURABLE_EVENT_NAMES } from "../src/adapters/dashboard/registries.js";
import { NARRATORS, REF_KIND } from "../src/adapters/dashboard/web/narrate.js";
import { TOOL_NAMES, openServer, toolSpec } from "../src/adapters/mcp/index.js";
import { openAdapter } from "../src/adapters/claude-code/index.js";
import { canonicalScope, recordSession } from "../src/adapters/sessions.js";
import { run as cliRun } from "../src/adapters/cli/index.js";

const HERE = "/tmp/placeholder-project-a";
const THERE = "/tmp/placeholder-project-b";
const BODY = "Placeholder: the parser rewrite is half done; the failing case is the empty input.";
const BODY_TWO = "Placeholder: the parser rewrite landed; next is the error messages.";
// A handoff is stamped from the store's own clock (`store.today()`), not from the
// date a wake is composed for — so the pointer's date is the day the suite runs.
// Pinning it to the day these tests were written made them fail the next morning.
const WRITTEN_ON = localDate(Date.now()); // the person's day since 2026-09-25 (docs/time.md)
// Since 2026-09-30 the line says WHEN it was written, to the minute, in the
// store's zone — "written 09-30 14:05" — computed at delivery (`PointerSince`).
// Since WK1 (2026-10-30) the block's entry says WHO first, then when, then its id.
const WRITTEN_LINE = new RegExp(
  `Where this folder stands: a handoff from [^\\n]*, written ${WRITTEN_ON.slice(5)} \\d{2}:\\d{2} \\(sch_[0-9a-f]+\\): `,
);

/** The block's ladder for one folder's live handoffs, as the delivery builds it (`handoff/#standsLadder`), with no "how current" words. */
function ladderOf(s: Store, h: Handoffs, scope: string, day: number = s.livedDay()): StandsRung[] {
  return standsLadder({ handoffs: h.readAll(scope, day).map((handoff) => ({ handoff, at: h.writtenAt(handoff), since: null })), day });
}

let dir: string;
let priorEnv: string | undefined;
const open: { close(): void }[] = [];

beforeEach(() => {
  priorEnv = process.env["COUNTERPARTS_DATA_DIR"];
  dir = mkdtempSync(join(tmpdir(), "counterparts-handoff-"));
  process.env["COUNTERPARTS_DATA_DIR"] = dir;
});

afterEach(() => {
  for (const s of open.splice(0)) {
    try {
      s.close();
    } catch {
      /* already closed by the test */
    }
  }
  rmSync(dir, { recursive: true, force: true });
  if (priorEnv === undefined) delete process.env["COUNTERPARTS_DATA_DIR"];
  else process.env["COUNTERPARTS_DATA_DIR"] = priorEnv;
});

function store(opts: Parameters<typeof Store.open>[0] = {}): Store {
  const s = Store.open({ dir, ...opts });
  open.push(s);
  return s;
}

/** A `Handoffs` with the REAL battery, which is what the root injects. */
function handoffs(s: Store, observer = false): Handoffs {
  return new Handoffs({ store: s, gate: episodeGate(), observer });
}

function counterpart(opts: Parameters<typeof Counterpart.open>[0] = {}): Counterpart {
  const c = Counterpart.open({ dir, ...opts });
  open.push(c.store);
  return c;
}

function eventNames(s: Store): string[] {
  return s.eventLog({ limit: 1000 }).map((r) => r.name);
}

/** Every id box 3 holds a vector for. Box 3 has no public reader for this and
 *  the question — "did anything embed a row it must not" — has no other answer. */
function vectorIds(s: Store): string[] {
  const cache = (s as unknown as { cache: { all: (sql: string) => { memory_id: string }[] } }).cache;
  return cache.all("SELECT memory_id FROM embeddings").map((r) => r.memory_id);
}

/** A console the CLI can write to, and answer prompts from. */
function consoleLines(answers: readonly string[] = []): {
  io: CliIo;
  out: string[];
  err: string[];
} {
  const out: string[] = [];
  const err: string[] = [];
  const queue = [...answers];
  return {
    io: {
      out: (line: string) => out.push(line),
      err: (line: string) => err.push(line),
      ...(answers.length > 0
        ? { prompt: async (): Promise<string> => queue.shift() ?? "" }
        : {}),
    },
    out,
    err,
  };
}

function runCli(argv: readonly string[], io: Parameters<typeof cliRun>[1]["io"]): Promise<number> {
  return cliRun(argv, { io, env: { COUNTERPARTS_DATA_DIR: dir } });
}

type CliIo = Parameters<typeof cliRun>[1]["io"];

// ── the row ─────────────────────────────────────────────────────────────────

describe("the handoff's row", () => {
  test("a blank store has no handoff for any directory", () => {
    const s = store();
    expect(findHandoffRow(s, HERE)).toBeNull();
    expect(readHandoff(s, HERE)).toBeNull();
    expect(handoffs(s).read(HERE)).toBeNull();
    expect(handoffs(s).anyLive()).toBe(false);
  });

  test("the seam writes ONE schema row, filed under the directory, and NOT protected", () => {
    const s = store();
    const out = handoffs(s).write({ body: BODY, scope: HERE, session: "s1" });
    expect(out.written).toBe(true);
    expect(out.reason).toBe("created");
    expect(out.version).toBe(0);
    expect(out.showsForDays).toBe(HANDOFF_LIFE_DAYS);

    const id = out.id as string;
    const row = s.row(id);
    expect(row?.type).toBe("schema");
    expect(row?.kind).toBe(HANDOFF_KIND);
    expect(row?.archived).toBe(0);
    // NOT PROTECTED is the load-bearing half: `protected` is the one flag that
    // would stop `pruneVerdict` ever letting this row go, and a handoff is the
    // one standing row in the store that is MEANT to be let go.
    expect(row?.protected).toBe(0);

    const doc = s.readProse(id);
    expect(doc.meta["role"]).toBe(HANDOFF_ROLE);
    expect(doc.meta["scope"]).toBe(HERE);
    expect(doc.meta["writtenDay"]).toBe(s.livedDay());
    expect(doc.meta["writtenOn"]).toBe(s.today());
    expect(doc.meta["session"]).toBe("s1");
    expect(doc.title).toBe(handoffTitle(HERE));
    expect(doc.body).toBe(BODY);
    expect(out.gate).toBeNull();
    expect(out.redacted).toBeNull();
  });

  test("two directories keep two rows, and neither can see the other's", () => {
    const s = store();
    const h = handoffs(s);
    h.write({ body: BODY, scope: HERE });
    h.write({ body: BODY_TWO, scope: THERE });
    expect(h.read(HERE)?.body).toBe(BODY);
    expect(h.read(THERE)?.body).toBe(BODY_TWO);
    expect(s.list({ type: "schema", kind: HANDOFF_KIND, archived: false })).toHaveLength(2);
  });

  test("a newer handoff from the SAME session REVISES its row; the one it replaced is kept as a version", () => {
    const s = store();
    const h = handoffs(s);
    const first = h.write({ body: BODY, scope: HERE, session: "s1" });
    const second = h.write({ body: BODY_TWO, scope: HERE, session: "s1" });
    expect(second.reason).toBe("revised");
    expect(second.id).toBe(first.id as string);
    expect(second.version).toBe(1);
    // ONE row, still.
    expect(s.list({ type: "schema", kind: HANDOFF_KIND, archived: false })).toHaveLength(1);
    expect(h.read(HERE)?.body).toBe(BODY_TWO);
    // And the loser is readable, which is what "last writer wins, loser kept"
    // means: one session revising its own pointer at a later ask.
    const versions = s.versions(first.id as string);
    expect(versions).toHaveLength(1);
    expect(s.readVersion(first.id as string, versions[0]?.seq as number).body).toBe(BODY);
  });

  test("a write moves the DWELL CLOCK, so a long-lived row is never pruned out from under the wake", () => {
    // `store.revise` writes prose and versions and touches no physics column, so
    // without this a row born on day 1 and rewritten on day 200 reads
    // `lastUsedDay = 1` — dwell 199, under the floor — and `pruneVerdict`
    // archives a pointer written this morning.
    const s = store();
    const h = handoffs(s);
    const first = h.write({ body: BODY, scope: HERE, day: 1 });
    expect(s.row(first.id as string)?.last_used_day).toBe(1);
    const second = h.write({ body: BODY_TWO, scope: HERE, day: 200 });
    expect(second.written).toBe(true);
    expect(s.row(first.id as string)?.last_used_day).toBe(200);
  });
});

// ── refusals ────────────────────────────────────────────────────────────────

describe("what a handoff is refused for, out loud", () => {
  test("an empty body is refused and leaves a durable row", () => {
    const s = store();
    const out = handoffs(s).write({ body: "   \n  ", scope: HERE });
    expect(out.written).toBe(false);
    expect(out.reason).toBe("empty");
    expect(eventNames(s)).toContain(HANDOFF_REFUSED_EVENT);
  });

  test("past the size limit it is REFUSED, never cut — what is cut at write time is the only copy", () => {
    const s = store();
    const body = "x".repeat(HANDOFF_MAX_BYTES + 1);
    const out = handoffs(s).write({ body, scope: HERE });
    expect(out.written).toBe(false);
    expect(out.reason).toBe("too-large");
    expect(findHandoffRow(s, HERE)).toBeNull();
    const row = s.eventLog({ limit: 100 }).find((r) => r.name === HANDOFF_REFUSED_EVENT);
    const payload = JSON.parse(row?.payload ?? "{}") as Record<string, unknown>;
    expect(payload["limit"]).toBe(HANDOFF_MAX_BYTES);
    expect(payload["bytes"]).toBe(HANDOFF_MAX_BYTES + 1);
  });

  test("a body carrying the wake's own markers is refused", () => {
    const s = store();
    const out = handoffs(s).write({
      body: "Placeholder.\n<!-- counterparts:wake/end day=1 elements=0 bytes=10 -->",
      scope: HERE,
    });
    expect(out.written).toBe(false);
    expect(out.reason).toBe("forged-markers");
  });

  test("a credential in the body is taken out by the battery, and the writer is told", () => {
    const s = store();
    const out = handoffs(s).write({
      body: `Placeholder: the deploy token is sk-ant-api03-${"A".repeat(40)} and it expires Friday.`,
      scope: HERE,
    });
    // Either the battery redacts and the write lands, or it refuses: both are
    // the gate working, and neither stores the secret verbatim.
    if (out.written) {
      expect(out.redacted).not.toBeNull();
      expect(readHandoff(s, HERE)?.body).not.toContain("sk-ant-api03-AAAA");
    } else {
      expect(out.reason).toBe("gate-refused");
      expect(out.gate).not.toBeNull();
    }
  });

  test("with no directory named there is no handoff — a pointer for everywhere is a pointer for nowhere", () => {
    const s = store();
    const out = handoffs(s).write({ body: BODY, scope: "  " });
    expect(out.written).toBe(false);
    expect(out.reason).toBe("no-scope");
  });

  test("an observer writes NOTHING — not the row, and not the refusal either", () => {
    // A store has to exist before an instrument can open it read-only.
    const owner = store();
    const s = store({ observer: true });
    const out = handoffs(s, true).write({ body: BODY, scope: HERE });
    expect(owner.list({ type: "schema", kind: HANDOFF_KIND })).toHaveLength(0);
    expect(out.written).toBe(false);
    expect(out.reason).toBe("observer");
    expect(findHandoffRow(s, HERE)).toBeNull();
    // An instrument that logged its own refusal would be changing the store it
    // is reading (observer-mode G3).
    expect(eventNames(s)).not.toContain(HANDOFF_REFUSED_EVENT);
  });
});

// ── never a memory ──────────────────────────────────────────────────────────

describe("it is never a memory", () => {
  test("it never surfaces in recall, and the door to it is its id", async () => {
    const c = counterpart({ budgetBytes: 9_000 });
    c.writeHandoff(BODY, { scope: HERE, session: "s1" });
    // A memory with the same words, so the cue is demonstrably live.
    c.store.put({
      type: "memory",
      kind: "fact",
      body: "The parser rewrite is the piece of work in flight.",
      learnedOn: c.store.today(),
      salience: { relevance: 0.8 },
    });
    const out = c.recallForTurn({ sessionId: "s1", text: "where did the parser rewrite get to?" });
    const reached = [...out.decision.surfaced, ...out.decision.footnotes];
    expect(reached).not.toContain(c.readHandoff(HERE)?.id as string);
  });

  test("expanding it by id credits NOTHING — working context never reinforces", () => {
    const c = counterpart({ budgetBytes: 9_000 });
    const written = c.writeHandoff(BODY, { scope: HERE, session: "s1" });
    const id = written.id as string;
    const before = c.store.row(id);
    expect(before?.uses).toBe(0);
    expect(before?.reinforced_days).toBe(0);

    const summary = c.creditReferences("s1", {
      assistantTurns: [`I read ${id} and picked up where it left off.`],
      expansions: [id],
    });
    expect(summary.credited).toBe(0);
    const after = c.store.row(id);
    expect(after?.uses).toBe(0);
    expect(after?.reinforced_days).toBe(0);
  });

  test("a full sleep cycle leaves it live, unmerged, unpromoted and out of every lane", () => {
    const c = counterpart({ budgetBytes: 9_000 });
    const id = c.writeHandoff(BODY, { scope: HERE, session: "s1" }).id as string;
    // A second row with the SAME words, which is what dedup exists to merge.
    c.store.put({
      type: "memory",
      kind: "fact",
      body: BODY,
      learnedOn: c.store.today(),
      salience: { relevance: 0.5 },
    });
    for (let i = 2; i < 8; i++) {
      runCycle({
        store: c.store,
        date: `2026-09-0${i}`,
        render: () => ({ bytes: 1 }),
      });
    }
    const row = c.store.row(id);
    expect(row?.archived).toBe(0);
    expect(row?.superseded_by).toBeNull();
    expect(row?.promoted_identity).toBe(0);
    expect(row?.band).not.toBe("identity");
    expect(c.readHandoff(HERE)?.body).toBe(BODY);
    // And it is in no briefing lane: `scanActive` lists `{ type: "memory" }`.
    const brief = c.rebrief({ budgetBytes: 9_000 });
    expect(brief.rendered).toBe(true);
    const woke = c.wake(9_000);
    expect(woke.text).not.toContain(BODY);
  });

  test("the predicates agree — `recall/`'s structural read and `handoff/`'s row read", () => {
    const s = store();
    const id = handoffs(s).write({ body: BODY, scope: HERE }).id as string;
    expect(isHandoff(s.readProse(id))).toBe(true);
    expect(isHandoffRow(s, id)).toBe(true);
    const other = s.put({ type: "memory", kind: "fact", body: "Placeholder." });
    expect(isHandoffRow(s, other)).toBe(false);
    expect(isHandoff(s.readProse(other))).toBe(false);
  });
});

// ── the pointer at the wake ─────────────────────────────────────────────────

describe("the pointer at the wake", () => {
  test("the directory that has one is handed two lines of it, with its id", () => {
    const c = counterpart({ budgetBytes: 9_000 });
    c.writeHandoff(BODY, { scope: HERE, session: "s1" });
    c.rebrief({ budgetBytes: 9_000, at: "2026-09-20" });
    const woke = c.wake(9_000, { date: "2026-09-20" }, { scope: HERE, session: "s2" });
    const id = c.readHandoff(HERE)?.id as string;
    expect(woke.text).toMatch(WRITTEN_LINE);
    expect(woke.text).toContain(BODY);
    expect(woke.text).toContain(id);
    expect(woke.text).toContain("Expand it by its id with recall");
  });

  test("another directory's wake carries nothing of it", () => {
    const c = counterpart({ budgetBytes: 9_000 });
    c.writeHandoff(BODY, { scope: HERE });
    c.rebrief({ budgetBytes: 9_000, at: "2026-09-20" });
    const woke = c.wake(9_000, { date: "2026-09-20" }, { scope: THERE });
    expect(woke.text).not.toContain("Where this folder stands");
    expect(woke.text).not.toContain(BODY);
  });

  test("the SENTINEL still verifies, and its lane counts are untouched by the pointer", () => {
    const c = counterpart({ budgetBytes: 9_000 });
    c.store.put({
      type: "memory",
      kind: "self",
      body: "Placeholder identity element.",
      band: "identity",
      learnedOn: c.store.today(),
      salience: { relevance: 0.8, emotional: 0.5, predictive: 0.5 },
      physics: { promotedIdentity: true },
    });
    c.rebrief({ budgetBytes: 9_000, at: "2026-09-20" });
    const plain = c.wake(9_000, { date: "2026-09-20" }, { scope: THERE });
    c.writeHandoff(BODY, { scope: HERE });
    const withPointer = c.wake(9_000, { date: "2026-09-20" }, { scope: HERE });

    const a = readSentinel(plain.text);
    const b = readSentinel(withPointer.text);
    expect(a.intact).toBe(true);
    // The pointer is FURNITURE: the bundle is bigger and carries no more
    // elements, so the counts are the same and both numbers are still true.
    expect(b.intact).toBe(true);
    expect(b.statedElements).toBe(a.statedElements);
    expect(b.statedBytes).toBe(withPointer.bytes);
    expect(withPointer.bytes).toBeGreaterThan(plain.bytes);
    expect(withPointer.sentinel).toBe(b.line);
    // The HEADER states the delivered total too, from the other end (§1 G2).
    expect(withPointer.text.split("\n")[0]).toContain(`bytes=${withPointer.bytes}`);
  });

  test("the pointer sits at the FOOT of the bundle, above the sentinel and below every lane", () => {
    const c = counterpart({ budgetBytes: 9_000 });
    c.writeHandoff(BODY, { scope: HERE });
    c.rebrief({ budgetBytes: 9_000, at: "2026-09-20" });
    const text = c.wake(9_000, { date: "2026-09-20" }, { scope: HERE }).text;
    const lines = text.split("\n");
    const pointerAt = lines.findIndex((l) => l.startsWith("Where this folder stands"));
    expect(pointerAt).toBeGreaterThan(0);
    expect(lines[lines.length - 1]).toContain("counterparts:wake/end");
    expect(pointerAt).toBeLessThan(lines.length - 1);
  });

  test("a read that is NOT a delivery gets the published bundle, pointer and all left off", () => {
    const c = counterpart({ budgetBytes: 9_000 });
    c.writeHandoff(BODY, { scope: HERE });
    c.rebrief({ budgetBytes: 9_000, at: "2026-09-20" });
    // The dashboard and replay read this way: no `delivery`, no preface, and so
    // no pointer either — a bundle nobody is being handed is nobody's directory.
    const woke = c.wake(9_000);
    expect(woke.text).not.toContain("Where this folder stands");
  });

  test("shown writes ONE durable row, after the splice, naming the age and the cost", () => {
    const c = counterpart({ budgetBytes: 9_000 });
    c.writeHandoff(BODY, { scope: HERE });
    c.rebrief({ budgetBytes: 9_000, at: "2026-09-20" });
    const before = c.wake(9_000, { date: "2026-09-20" }, { scope: THERE });
    expect(eventNames(c.store)).not.toContain(HANDOFF_SHOWN_EVENT);
    expect(before.text).not.toContain("Where this folder stands");

    c.wake(9_000, { date: "2026-09-20" }, { scope: HERE, session: "s2" });
    const row = c.store.eventLog({ limit: 200 }).find((r) => r.name === HANDOFF_SHOWN_EVENT);
    expect(row).toBeDefined();
    const payload = JSON.parse(row?.payload ?? "{}") as Record<string, unknown>;
    expect(payload["session"]).toBe("s2");
    expect(payload["ageDays"]).toBe(0);
    expect(typeof payload["bytes"]).toBe("number");
    expect(payload["bytes"] as number).toBeGreaterThan(0);
  });

  test("the block never grows past its reserve, at the widest it can be", () => {
    // The reserve is what the boundary subtracts from the ceiling; a block that
    // could outgrow it is a wake that blows the host's cliff by its own last
    // line. Widest: a full-width excerpt, a real id, a six-digit lived day.
    const widest: Handoff = {
      id: "sch_ffffffffffff",
      scope: HERE,
      body: "Ω".repeat(HANDOFF_MAX_BYTES / 2),
      bytes: HANDOFF_MAX_BYTES,
      writtenOn: "2026-09-20",
      writtenDay: 999_999,
      session: "s1",
      version: 9,
    };
    const block = standsLadder({ handoffs: [{ handoff: widest, at: null, since: null }], day: 999_999 })[0]?.block as string;
    expect(block).toBeDefined();
    expect(new TextEncoder().encode(block).length).toBeLessThanOrEqual(HANDOFF_RESERVE_MAX_BYTES);
    // …with the widest "how current" words the delivery can add, too.
    const current = standsLadder({ handoffs: [{ handoff: widest, at: null, since: WIDEST_POINTER_SINCE }], day: 999_999 })[0]?.block as string;
    expect(new TextEncoder().encode(current).length).toBeLessThanOrEqual(HANDOFF_RESERVE_MAX_BYTES);
    // And the excerpt itself stays inside its own cap.
    expect(new TextEncoder().encode(excerpt(widest.body)).length).toBeLessThanOrEqual(
      HANDOFF_EXCERPT_BYTES,
    );
    // …and on plain ASCII too, where the cut lands on a different boundary.
    expect(
      new TextEncoder().encode(excerpt("word ".repeat(200))).length,
    ).toBeLessThanOrEqual(HANDOFF_EXCERPT_BYTES);
  });

  test("a ceiling with no room drops the pointer whole rather than cutting it", () => {
    const c = counterpart({ budgetBytes: 9_000 });
    c.writeHandoff(BODY, { scope: HERE });
    // Composed at a generous ceiling, delivered at a mean one: one boundary's
    // lag, which is how every wake fact behaves.
    c.rebrief({ budgetBytes: 9_000, at: "2026-09-20" });
    const woke = c.wake(300, { date: "2026-09-20" }, { scope: HERE });
    expect(woke.text).not.toContain("Where this folder stands");
    expect(eventNames(c.store)).not.toContain(HANDOFF_SHOWN_EVENT);
    expect(c.events("counterpart.handoff.noroom")).toHaveLength(1);
  });
});

// ── the expiry ──────────────────────────────────────────────────────────────

describe("it expires, in lived days", () => {
  test("the pointer shows through the fortnight and stops the day after", () => {
    const s = store();
    const h = handoffs(s);
    const written = h.write({ body: BODY, scope: HERE, day: 10 });
    expect(written.written).toBe(true);
    const at = (day: number): Handoff | null => h.read(HERE, day);
    expect(at(10)?.body).toBe(BODY);
    // FOURTEEN lived days counting the one it was written on, so the last day
    // it shows is `writtenDay + 13` and the first it does not is `+ 14`.
    expect(at(10 + HANDOFF_LIFE_DAYS - 1)?.body).toBe(BODY);
    expect(at(10 + HANDOFF_LIFE_DAYS)).toBeNull();
    // The ROW is still there — nothing new forgets it. The ordinary prune does.
    expect(findHandoffRow(s, HERE)).not.toBeNull();
    expect(h.readAny(HERE)?.body).toBe(BODY);
  });

  test("an expired pointer is never spliced, and no row claims it was shown", () => {
    const c = counterpart({ budgetBytes: 9_000 });
    c.writeHandoff(BODY, { scope: HERE, day: 0 });
    // The lived clock advances ONE day per distinct date the store is told
    // about — that is the point of it, and a fortnight of use takes a fortnight
    // of dates whatever the wall clock did in between.
    for (let i = 1; i <= HANDOFF_LIFE_DAYS + 1; i++) {
      c.store.advanceClock(`2026-10-${String(i).padStart(2, "0")}`);
    }
    expect(c.store.livedDay()).toBeGreaterThan(HANDOFF_LIFE_DAYS);
    c.rebrief({ budgetBytes: 9_000, at: "2026-10-20" });
    const woke = c.wake(9_000, { date: "2026-10-20" }, { scope: HERE });
    expect(woke.text).not.toContain("Where this folder stands");
    expect(eventNames(c.store)).not.toContain(HANDOFF_SHOWN_EVENT);
  });

  test("a handoff with no recorded lived day has already run out", () => {
    // Only reachable on a hand-minted row. An undated pointer cannot be aged,
    // and showing one forever is the failure the expiry exists to prevent.
    const s = store();
    const id = s.put({
      type: "schema",
      kind: HANDOFF_KIND,
      title: handoffTitle(HERE),
      body: BODY,
      meta: { role: HANDOFF_ROLE, scope: HERE },
    });
    expect(readHandoff(s, HERE)?.id).toBe(id);
    expect(handoffs(s).read(HERE)).toBeNull();
  });

  test("writing again renews it — the clock runs from the last write, not the first", () => {
    const s = store();
    const h = handoffs(s);
    h.write({ body: BODY, scope: HERE, day: 0 });
    h.write({ body: BODY_TWO, scope: HERE, day: 12 });
    expect(h.read(HERE, 20)?.body).toBe(BODY_TWO);
    expect(h.read(HERE, 12 + HANDOFF_LIFE_DAYS - 1)?.body).toBe(BODY_TWO);
    expect(h.read(HERE, 12 + HANDOFF_LIFE_DAYS)).toBeNull();
  });
});

// ── the reserve ─────────────────────────────────────────────────────────────

describe("the reserve is conditional, which is what keeps a blank store honest", () => {
  test("no handoff anywhere ⇒ the compose budget is master's, to the byte", () => {
    const c = counterpart();
    const report = c.rebrief({ budgetBytes: 9_000 });
    // `PREFACE_RESERVE_BYTES` (160 until 2026-10-10, then 293), and it is the whole of the subtraction.
    expect(report.composeBudget).toBe(9_000 - PREFACE_RESERVE_BYTES);
  });

  test("one live handoff ANYWHERE ⇒ room is reserved, sized to the block that EXISTS", () => {
    const c = counterpart();
    c.writeHandoff(BODY, { scope: HERE });
    const blocks = c.handoffs.liveBlockBytes();
    expect(blocks).toHaveLength(1);
    const report = c.rebrief({ budgetBytes: 9_000 });
    expect(report.composeBudget).toBe(9_000 - PREFACE_RESERVE_BYTES - ((blocks[0] as number) + HANDOFF_RESERVE_MARGIN_BYTES));
    // …and the block that exists is well under the ceiling the flat reserve
    // used to take: the review measured 295 bytes of ceiling spent on nothing.
    expect((blocks[0] as number) + HANDOFF_RESERVE_MARGIN_BYTES).toBeLessThan(HANDOFF_RESERVE_MAX_BYTES);
  });

  test("a ceiling too small for the share rule reserves NOTHING, so no lane pays for it", () => {
    // The review's measurement (MAJOR-1): at a 1,200-byte ceiling a session in
    // a directory with NO handoff lost 4 of its 6 identity elements to a
    // store-wide reserve it would never be handed anything for.
    const a = counterpart();
    for (let i = 0; i < 40; i++) {
      a.store.put({
        id: `mem_reserve0000${String(i).padStart(2, "0")}`,
        type: "memory",
        kind: "self",
        body: `Placeholder identity element ${i}, long enough to compete for a tight budget.`,
        band: "identity",
        learnedOn: a.store.today(),
        salience: { relevance: 0.9, emotional: 0.6, predictive: 0.6 },
        physics: { promotedIdentity: true },
      });
    }
    const before = a.rebrief({ budgetBytes: 1_200, at: "2026-09-20" });
    a.writeHandoff(BODY, { scope: HERE });
    const after = a.rebrief({ budgetBytes: 1_200, at: "2026-09-20" });
    // The COMPOSE BUDGET is the property: nothing was taken out of it, so no
    // lane was trimmed for a pointer this ceiling will not carry. (The element
    // COUNT is not comparable across two boundaries — the identity lane rotates
    // at every one, by design.)
    expect(after.composeBudget).toBe(before.composeBudget);
    expect(after.composeBudget).toBe(1_200 - PREFACE_RESERVE_BYTES);
    expect(a.handoffs.liveBlockBytes()).toHaveLength(1);
    // A session in ANOTHER directory is handed nothing and has lost nothing.
    const woke = a.wake(1_200, { date: "2026-09-20" }, { scope: THERE });
    expect(woke.text).not.toContain("Where this folder stands");
  });

  test("the share rule is one comparison, and it is stated where it is decided", () => {
    // Pure, so the rule can be read without a store in the room.
    expect(reserveBytes([], 9_000)).toBe(0);
    expect(reserveBytes([250], 9_000)).toBe(250 + HANDOFF_RESERVE_MARGIN_BYTES);
    // Never past the measured widest block.
    expect(reserveBytes([10_000], 1_000_000)).toBe(HANDOFF_RESERVE_MAX_BYTES);
    // Off below the share: a 250-byte block needs 8 × 298 = 2,384 bytes of ceiling.
    expect(reserveBytes([250], 2_383)).toBe(0);
    expect(reserveBytes([250], 2_384)).toBe(250 + HANDOFF_RESERVE_MARGIN_BYTES);
    // The WIDEST live block decides, not the first.
    expect(reserveBytes([100, 300, 200], 9_000)).toBe(300 + HANDOFF_RESERVE_MARGIN_BYTES);
  });

  test("once every handoff has expired the reserve goes away again", () => {
    const c = counterpart();
    c.writeHandoff(BODY, { scope: HERE, day: 0 });
    for (let i = 1; i <= HANDOFF_LIFE_DAYS + 1; i++) {
      c.store.advanceClock(`2026-10-${String(i).padStart(2, "0")}`);
    }
    expect(c.rebrief({ budgetBytes: 9_000 }).composeBudget).toBe(9_000 - PREFACE_RESERVE_BYTES);
  });

  test("the reserved room is enough: a full store still delivers the pointer inside the ceiling", () => {
    // The failure this guards is silent and slow — a store whose composition
    // fills the ceiling drops the pointer at every wake and only
    // `handoff.shown` going quiet says so.
    const c = counterpart();
    for (let i = 0; i < 60; i++) {
      c.store.put({
        type: "memory",
        kind: "self",
        body: `Placeholder identity element ${i}, written long enough to compete for the budget.`,
        band: "identity",
        learnedOn: c.store.today(),
        salience: { relevance: 0.9, emotional: 0.6, predictive: 0.6 },
        physics: { promotedIdentity: true },
      });
    }
    c.writeHandoff(BODY, { scope: HERE });
    // 3,640, not 2,500: since the pointer says how current it is (2026-09-30)
    // its reserve is sized to the widest of those words, and since it says how
    // to retire it (review of #295) the share rule turns it on from 3,640 bytes
    // for this one (a 407-byte block, plus the margin, times eight).
    for (const budget of [3_640, 4_096, 9_000]) {
      c.rebrief({ budgetBytes: budget, at: "2026-09-20" });
      const woke = c.wake(budget, { date: "2026-09-20" }, { scope: HERE });
      expect(woke.text).toContain("Where this folder stands");
      expect(woke.bytes).toBeLessThanOrEqual(budget);
    }
  });
});

// ── the registries ──────────────────────────────────────────────────────────

describe("the owner can see it fire", () => {
  test("all three names are registered, and two mechanisms account for them", () => {
    expect(DURABLE_EVENT_NAMES).toContain(HANDOFF_WRITTEN_EVENT);
    expect(DURABLE_EVENT_NAMES).toContain(HANDOFF_SHOWN_EVENT);
    expect(DURABLE_EVENT_NAMES).toContain(HANDOFF_REFUSED_EVENT);
    const ids = MECHANISMS.map((m) => m.id);
    expect(ids).toContain("handoff-written");
    expect(ids).toContain("handoff-shown");
  });

  test("the fired view reads both rows once a session has left one and one has been handed it", () => {
    const c = counterpart({ budgetBytes: 9_000 });
    c.writeHandoff(BODY, { scope: HERE, session: "s1" });
    c.rebrief({ budgetBytes: 9_000, at: "2026-09-20" });
    c.wake(9_000, { date: "2026-09-20" }, { scope: HERE, session: "s2" });
    const report = firedReport(c.store, c.store.today(), { probes: false });
    const written = report.rows.find((m) => m.id === "handoff-written");
    const shown = report.rows.find((m) => m.id === "handoff-shown");
    expect(written?.total).toBeGreaterThan(0);
    expect(shown?.total).toBeGreaterThan(0);
    expect(written?.state).not.toBe("blind");
    expect(shown?.state).not.toBe("blind");
  });
});

// ── the field on the ask ────────────────────────────────────────────────────

describe("the field on the session_end ask", () => {
  const SESSION = "sess_handoff_1";

  function mcp(opts: Parameters<typeof openServer>[0] = {}): ReturnType<typeof openServer> {
    const s = openServer({ dir, session: SESSION, scope: HERE, ...opts });
    open.push(s.counterpart);
    return s;
  }

  function payload(result: { structuredContent?: unknown }): Record<string, unknown> {
    return (result.structuredContent ?? {}) as Record<string, unknown>;
  }

  test("the tool ADVERTISES it, as a field and never as a tool of its own", () => {
    const schema = toolSpec("session_end")?.inputSchema as Record<string, unknown>;
    const props = schema["properties"] as Record<string, Record<string, unknown>>;
    expect(props["handoff"]?.["type"]).toBe("string");
    // Not required, and not inside an entry: it is about the DIRECTORY, not
    // about any one thing that was learned.
    expect(schema["required"] ?? []).not.toContain("handoff");
    const item = (props["memories"]?.["items"] as Record<string, unknown>)["properties"] as Record<
      string,
      unknown
    >;
    expect(item["handoff"]).toBeUndefined();
    // And it stays the same list of tools: a field is not a door.
    expect(TOOL_NAMES).not.toContain("handoff");
  });

  test("a dump carrying the field lands both halves, and the result says so", async () => {
    const s = mcp();
    const out = payload(
      await s.call("session_end", {
        session: SESSION,
        memories: [{ content: "The parser rewrite needs the empty-input case before it can land." }],
        handoff: BODY,
      }),
    );
    expect(out["deposited"]).toBe(1);
    const handoff = out["handoff"] as Record<string, unknown>;
    expect(handoff["written"]).toBe(true);
    expect(handoff["reason"]).toBe("created");
    expect(handoff["showsForDays"]).toBe(HANDOFF_LIFE_DAYS);
    expect(s.counterpart.readHandoff(HERE)?.body).toBe(BODY);
  });

  test("no field, no handoff — a session that finished what it started leaves nothing", async () => {
    const s = mcp();
    const out = payload(
      await s.call("session_end", {
        session: SESSION,
        memories: [{ content: "The empty-input case is handled and the rewrite is done." }],
      }),
    );
    expect(out["handoff"]).toBeUndefined();
    expect(s.counterpart.readHandoff(HERE)).toBeNull();
  });

  test("a malformed memories array still leaves the handoff — the two halves are not one fate", async () => {
    const s = mcp();
    // NOT an array at all: the caller sent the wrong TYPE and wants to be told.
    // The handoff still lands, which is what "not one fate" means. (Changed
    // 2026-11-13, review of #818: a string is read as one entry now, so the
    // wrong type here is a number.)
    const out = payload(
      await s.call("session_end", { session: SESSION, memories: 42, handoff: BODY }),
    );
    expect(out["reason"]).toBe("memories-required");
    expect((out["handoff"] as Record<string, unknown>)["written"]).toBe(true);
    expect(s.counterpart.readHandoff(HERE)?.body).toBe(BODY);
  });

  /**
   * NEW-USER FINDING #12 (2026-09-21). A handoff plus an EMPTY list came back
   * as an error naming a missing field, while the handoff it had just asked for
   * was already on disk. The ask's own last line says "nothing worth keeping is
   * a real answer"; this is that sentence made true on the door.
   */
  test("a handoff with an EMPTY memories array is a SUCCESS that says no memories were sent", async () => {
    const s = mcp();
    const result = await s.call("session_end", { session: SESSION, memories: [], handoff: BODY });
    expect(result.isError).toBeUndefined();
    const out = payload(result);
    expect(out["reason"]).toBe("handoff-only");
    expect(out["entries"]).toBe(0);
    expect(out["deposited"]).toBe(0);
    expect(out["outcomes"]).toEqual([]);
    expect((out["handoff"] as Record<string, unknown>)["written"]).toBe(true);
    expect(s.counterpart.readHandoff(HERE)?.body).toBe(BODY);
  });

  test("a CLEAR with no memories is a success too — retiring a pointer is landing something", async () => {
    const s = mcp();
    await s.call("session_end", {
      session: SESSION,
      memories: [{ content: "The parser rewrite landed and the directory is finished with." }],
      handoff: BODY,
    });
    const out = payload(await s.call("session_end", { session: SESSION, memories: [], handoff: "" }));
    expect(out["reason"]).toBe("handoff-only");
    expect((out["handoff"] as Record<string, unknown>)["reason"]).toBe("cleared");
    expect(s.counterpart.readHandoff(HERE)).toBeNull();
  });

  test("an empty list on its own is 'nothing new' — an ANSWER since B1 (2026-09-23); leaving the field out still is not", async () => {
    const s = mcp();
    const result = await s.call("session_end", { session: SESSION, memories: [] });
    expect(result.isError).toBeUndefined();
    const out = payload(result);
    expect(out["reason"]).toBe("nothing-new");
    expect(out["deposited"]).toBe(0);
    expect(out["handoff"]).toBeUndefined();
    // NEITHER — no memories field and no handoff — is still refused.
    const missing = await s.call("session_end", { session: SESSION });
    expect(missing.isError).toBe(true);
    expect(payload(missing)["reason"]).toBe("memories-required");
  });

  test("a REFUSED handoff with an empty list: the empty list is still the answer, and the refusal rides beside it", async () => {
    // The store's own directory is the one scope a handoff may not have, so
    // this is a handoff that was SENT and did not land. Since B1's review (M2)
    // `memories: []` is "nothing new" whatever happened to the handoff: the
    // reason names the answer, not a field the caller did send, and `isError`
    // says something sent did not land.
    const s = mcp({ scope: dir });
    const result = await s.call("session_end", { session: SESSION, memories: [], handoff: BODY });
    expect(result.isError).toBe(true);
    const out = payload(result);
    expect(out["reason"]).toBe("nothing-new");
    expect((out["handoff"] as Record<string, unknown>)["reason"]).toBe("no-scope");
    // Leaving `memories` OUT with a refused handoff has answered nothing.
    const missing = payload(await s.call("session_end", { session: SESSION, handoff: BODY }));
    expect(missing["reason"]).toBe("memories-required");
  });

  test("a server the host named no directory for writes none — a pointer for everywhere is for nowhere", async () => {
    // There is no "general" or anonymous scope in this tree. The nearest thing
    // is `resolveScope`'s last resort — the STORE's own directory — and a
    // handoff filed there would be handed to every session in every project.
    // Reached here by passing it as the scope, which is the route that reads as
    // deliberate and is the one worth guarding.
    const s = mcp({ scope: dir });
    const out = payload(
      await s.call("session_end", {
        session: SESSION,
        memories: [{ content: "Something learned with no directory to belong to." }],
        handoff: BODY,
      }),
    );
    expect((out["handoff"] as Record<string, unknown>)["reason"]).toBe("no-scope");
    expect(s.counterpart.store.list({ type: "schema", kind: HANDOFF_KIND })).toHaveLength(0);
    // …and the refusal is DURABLE, which is what MAJOR-2a was about: this door
    // used to short-circuit with a ring-only event and no row at all.
    expect(eventNames(s.counterpart.store)).toContain(HANDOFF_REFUSED_EVENT);
  });

  test("a PRESENT but blank field retires this directory's pointer, over the wire", async () => {
    const s = mcp();
    await s.call("session_end", {
      session: SESSION,
      memories: [{ content: "The empty-input case is the one still failing in the rewrite." }],
      handoff: BODY,
    });
    expect(s.counterpart.readHandoff(HERE)?.body).toBe(BODY);
    const out = payload(
      await s.call("session_end", {
        session: SESSION,
        memories: [{ content: "The empty-input case is handled and the rewrite is done." }],
        handoff: "   ",
      }),
    );
    const handoff = out["handoff"] as Record<string, unknown>;
    expect(handoff["written"]).toBe(true);
    expect(handoff["reason"]).toBe("cleared");
    expect(s.counterpart.readHandoff(HERE)).toBeNull();
    expect(eventNames(s.counterpart.store)).toContain(HANDOFF_CLEARED_EVENT);
  });

  test("a field that is not text is a NAMED, durable refusal — never a silence", async () => {
    const s = mcp();
    const out = payload(
      await s.call("session_end", {
        session: SESSION,
        memories: [{ content: "Something learned while the handoff field carried a number." }],
        handoff: 42,
      }),
    );
    expect((out["handoff"] as Record<string, unknown>)["reason"]).toBe("not-text");
    expect(eventNames(s.counterpart.store)).toContain(HANDOFF_REFUSED_EVENT);
    expect(s.counterpart.readHandoff(HERE)).toBeNull();
  });

  test("an observer stands down over the wire, handoff and all", async () => {
    const owner = mcp();
    await owner.call("session_end", {
      session: SESSION,
      memories: [{ content: "A first memory so the store exists and holds something." }],
    });
    const instrument = mcp({ observer: true });
    const out = payload(
      await instrument.call("session_end", {
        session: SESSION,
        memories: [{ content: "An instrument's dump, which lands nowhere." }],
        handoff: BODY,
      }),
    );
    expect(out["stoodDown"]).toBe(true);
    expect(owner.counterpart.readHandoff(HERE)).toBeNull();
  });

  test("the handoff written through the ask is expandable by its id, and credits nothing", async () => {
    const s = mcp();
    await s.call("session_end", {
      session: SESSION,
      memories: [{ content: "The parser rewrite needs the empty-input case before it can land." }],
      handoff: BODY,
    });
    const id = s.counterpart.readHandoff(HERE)?.id as string;
    const out = payload(await s.call("recall", { handle: id }));
    expect(out["reason"]).toBe("expanded");
    expect(JSON.stringify(out["memories"])).toContain(BODY);
    // Expanded, and still not a memory: the read is allowed, the CREDIT is not.
    const summary = s.counterpart.creditReferences(SESSION, {
      assistantTurns: [`Picked up from ${id}.`],
      expansions: [id],
    });
    expect(summary.credited).toBe(0);
    expect(s.counterpart.store.row(id)?.uses).toBe(0);
  });
});

// ── what the adversarial review of 2026-09-20 found ─────────────────────────

describe("the review's findings, each with the thing that was wrong", () => {
  test("MAJOR-2a: a handoff with no directory to be about leaves a DURABLE row", () => {
    // The rule used to live at the MCP door, which emitted a ring-only event
    // and wrote nothing, so guarantee 3 was false on the only live entrance.
    const s = store();
    const h = handoffs(s);
    for (const scope of ["", "   ", s.dir, `${s.dir}/`]) {
      const before = s.eventLog({ limit: 500 }).length;
      const out = h.write({ body: BODY, scope });
      expect(out.written).toBe(false);
      expect(out.reason).toBe("no-scope");
      const rows = s.eventLog({ limit: 500 });
      expect(rows.length).toBe(before + 1);
      expect(rows[rows.length - 1]?.name).toBe(HANDOFF_REFUSED_EVENT);
    }
    expect(findHandoffRow(s, HERE)).toBeNull();
  });

  test("MAJOR-2b: a PRESENT but blank field retires the pointer, and says so", () => {
    const s = store();
    const h = handoffs(s);
    h.write({ body: BODY, scope: HERE, session: "s1" });
    expect(h.read(HERE)?.body).toBe(BODY);
    const out = h.clear(HERE, { session: "s1" });
    expect(out.written).toBe(true);
    expect(out.reason).toBe("cleared");
    // Gone from every read, gone from the reserve, and the words are still
    // there on the archived row for an owner who asks for it by id.
    expect(h.read(HERE)).toBeNull();
    expect(h.readAny(HERE)).toBeNull();
    expect(h.anyLive()).toBe(false);
    expect(s.row(out.id as string)?.archived).toBe(1);
    expect(s.readProse(out.id as string).body).toBe(BODY);
    expect(eventNames(s)).toContain(HANDOFF_CLEARED_EVENT);
    // And the next handoff here mints a fresh row rather than reviving one.
    const again = h.write({ body: BODY_TWO, scope: HERE, session: "s1" });
    expect(again.reason).toBe("created");
    expect(again.id).not.toBe(out.id as string);
  });

  test("MAJOR-2b: clearing a directory that has no pointer is a named, durable fact", () => {
    const s = store();
    const out = handoffs(s).clear(HERE);
    expect(out.written).toBe(false);
    expect(out.reason).toBe("nothing-to-clear");
    expect(eventNames(s)).toContain(HANDOFF_REFUSED_EVENT);
  });

  test("MINOR-1: no room for the pointer leaves a durable row, deduped by day", () => {
    const c = counterpart({ budgetBytes: 9_000 });
    c.writeHandoff(BODY, { scope: HERE });
    c.rebrief({ budgetBytes: 9_000, at: "2026-09-20" });
    for (let i = 0; i < 3; i++) c.wake(300, { date: "2026-09-20" }, { scope: HERE });
    const rows = c.store
      .eventLog({ limit: 500 })
      .filter((r) => r.name === HANDOFF_REFUSED_EVENT)
      .map((r) => JSON.parse(r.payload ?? "{}") as Record<string, unknown>)
      .filter((p) => p["reason"] === "no-room");
    expect(rows).toHaveLength(1);
    expect(rows[0]?.["budget"]).toBe(300);
  });

  test("MINOR-2: `handoff.shown` is one row per directory per lived day", () => {
    const c = counterpart({ budgetBytes: 9_000 });
    c.writeHandoff(BODY, { scope: HERE });
    c.rebrief({ budgetBytes: 9_000, at: "2026-09-20" });
    for (let i = 0; i < 12; i++) {
      c.wake(9_000, { date: "2026-09-20" }, { scope: HERE, session: `s${i}` });
    }
    const shown = c.store.eventLog({ limit: 500 }).filter((r) => r.name === HANDOFF_SHOWN_EVENT);
    expect(shown).toHaveLength(1);
  });

  test("MINOR-4: a control character or a bidi override never reaches the wake", () => {
    const c = counterpart({ budgetBytes: 9_000 });
    c.writeHandoff(
      "Placeholder\u0000 with \u001b[31m an escape ‮ and an override, work half done.",
      { scope: HERE },
    );
    c.rebrief({ budgetBytes: 9_000, at: "2026-09-20" });
    const text = c.wake(9_000, { date: "2026-09-20" }, { scope: HERE }).text;
    expect(text).toContain("Where this folder stands");
    expect(text).not.toContain("\u0000");
    expect(text).not.toContain("\u001b");
    expect(text).not.toContain("‮");
    // And the line-injection block the scar asks for is untouched.
    expect(text.split("\n").filter((l) => l.startsWith("Where this folder stands"))).toHaveLength(1);
  });

  test("MINOR-6: a TITLED handoff still points at its substance", () => {
    expect(excerpt("# Handoff for the parser work\n\nThe empty-input case still fails.")).toBe(
      "The empty-input case still fails.",
    );
    expect(excerpt("Handoff\n=======\n\nThe empty-input case still fails.")).toBe("Handoff");
    expect(excerpt("### A heading\n## Another\n\nSubstance here.")).toBe("Substance here.");
    // A page that is nothing BUT headings still says something rather than nothing.
    expect(excerpt("# Only a heading")).toBe("# Only a heading");
  });

  test("MINOR-7: a body the gate empties is refused, never stored unredacted", () => {
    const s = store();
    // A gate that accepts and hands back nothing — the trapdoor the old
    // `|| draft` fallback pointed at.
    const emptying = new Handoffs({
      store: s,
      gate: () => ({ ok: true, text: "" }),
    });
    const out = emptying.write({ body: BODY, scope: HERE });
    expect(out.written).toBe(false);
    expect(out.reason).toBe("empty-after-gate");
    expect(findHandoffRow(s, HERE)).toBeNull();
    expect(eventNames(s)).toContain(HANDOFF_REFUSED_EVENT);
  });

  test("a refusal the STORE raises is named and durable too — not a throw out of the seam", () => {
    // F5's floor refuses inputs of its own (a whitespace- or NUL-only body, a
    // lone surrogate). An uncaught throw here would hand the caller an error
    // and the owner no row, which is MAJOR-2's shape on a different input.
    const s = store();
    const refusing = new Handoffs({
      store: new Proxy(s, {
        get(target, prop, recv) {
          if (prop === "put") {
            return () => {
              throw Object.assign(new Error("STORE_REFUSED"), { code: "MEMORY_BODY_EMPTY" });
            };
          }
          return Reflect.get(target, prop, recv) as unknown;
        },
      }) as Store,
      gate: episodeGate(),
    });
    const out = refusing.write({ body: BODY, scope: HERE });
    expect(out.written).toBe(false);
    expect(out.reason).toBe("store-refused");
    const row = s.eventLog({ limit: 100 }).find((r) => r.name === HANDOFF_REFUSED_EVENT);
    expect(row).toBeDefined();
    const payload = JSON.parse(row?.payload ?? "{}") as Record<string, unknown>;
    expect(payload["reason"]).toBe("store-refused");
    expect(payload["code"]).toBe("MEMORY_BODY_EMPTY");
    expect(findHandoffRow(s, HERE)).toBeNull();
  });

  test("a body the floor itself refuses never reaches the store unnamed", () => {
    // The live shapes F5 named. Today the battery turns all of these away
    // first, which is why the row says `gate-refused` — but either way it is a
    // NAMED refusal with a durable row, never a throw and never silence.
    const s = store();
    const h = handoffs(s);
    for (const body of ["\u0000\u0000", "\u0000 x \u0000", "\ud800\ud800", "​​"]) {
      const before = s.eventLog({ limit: 500 }).length;
      const out = h.write({ body, scope: HERE });
      expect(out.written).toBe(false);
      expect(["gate-refused", "empty", "empty-after-gate", "store-refused"]).toContain(out.reason);
      expect(s.eventLog({ limit: 500 }).length).toBe(before + 1);
    }
    expect(findHandoffRow(s, HERE)).toBeNull();
  });

  test("MINOR-8: two rows for one directory — newest wins, and the loser stops holding the reserve", () => {
    const s = store();
    const h = handoffs(s);
    const meta = (day: number): Record<string, unknown> => ({
      role: HANDOFF_ROLE,
      scope: HERE,
      writtenOn: s.today(),
      writtenDay: day,
      session: null,
    });
    // Minted directly, which is what a cross-process race would leave behind.
    const older = s.put({
      type: "schema",
      kind: HANDOFF_KIND,
      title: handoffTitle(HERE),
      body: BODY,
      meta: meta(1),
    });
    const newer = s.put({
      type: "schema",
      kind: HANDOFF_KIND,
      title: handoffTitle(HERE),
      body: BODY_TWO,
      meta: meta(4),
    });
    expect(findHandoffRow(s, HERE)).toBe(newer);
    expect(h.read(HERE, 4)?.body).toBe(BODY_TWO);
    // The reserve counts DIRECTORIES, not rows.
    expect(h.liveBlockBytes(4)).toHaveLength(1);
    // And the next write retires the loser.
    h.write({ body: "Placeholder: a third handoff for this directory.", scope: HERE, day: 5 });
    expect(s.row(older)?.archived).toBe(1);
    expect(handoffRows(s)).toHaveLength(1);
  });

  test("MINOR-9: neither the handoff NOR the self page is queued for embedding", () => {
    const c = counterpart();
    const hid = c.writeHandoff(BODY, { scope: HERE }).id as string;
    const mid = c.store.put({ type: "memory", kind: "fact", body: "An ordinary memory." });
    const pid = c.revisePage("## Core\n\nPlaceholder.\n\n## Lately\n\nPlaceholder.", {
      reason: "probe",
      by: "owner",
    }).id as string;
    const missing = c.store.missingVectors();
    expect(missing).not.toContain(hid);
    // The self page joined the handoff on 2026-09-20 as a WORKING DEFAULT — the
    // coordinating session's ask, not an owner ruling, and revisable. It is the
    // same case by the same test: delivered at the wake, skipped by `activate`,
    // so a vector buys retrieval nothing and costs the store its most
    // identity-bearing prose on a wire.
    expect(missing).not.toContain(pid);
    expect(missing).toContain(mid);
    // The backlog doctor watches gets no floor from either.
    expect(c.store.unembeddedCount()).toBe(missing.length);
  });

  test("with an embedder wired, no call ever carries the page's or the handoff's body", () => {
    // THE FILTER HAS TO BE AT THE WRITE SEAM, and a filter only on the backfill
    // is not one. The live adapter wires a SYNC embedder
    // (`claude-code/index.ts`), so `indexOne` embeds at every `put` and
    // `revise` — measured with this stub before it was fixed: three calls, and
    // two of them carried prose that can never reach a turn.
    const seen: string[] = [];
    const c = counterpart({
      embed: (text: string) => {
        seen.push(text);
        return [1, 2, 3];
      },
    });
    const hid = c.writeHandoff("HANDOFF-MARKER: half done here.", { scope: HERE }).id as string;
    const pid = c.revisePage("## Core\n\nPAGE-MARKER placeholder.", {
      reason: "probe",
      by: "owner",
    }).id as string;
    c.store.put({ type: "memory", kind: "fact", body: "MEMORY-MARKER ordinary." });

    expect(seen.some((t) => t.includes("HANDOFF-MARKER"))).toBe(false);
    expect(seen.some((t) => t.includes("PAGE-MARKER"))).toBe(false);
    expect(seen.some((t) => t.includes("MEMORY-MARKER"))).toBe(true);
    expect(vectorIds(c.store)).not.toContain(hid);
    expect(vectorIds(c.store)).not.toContain(pid);

    // …and the third door, which takes an id from a caller rather than from the
    // queue, answers honestly rather than embedding behind the rule's back.
    expect(c.store.embedOne(pid)).toEqual({ found: true, vector: false });
    expect(c.store.embedOne(hid)).toEqual({ found: true, vector: false });
    expect(vectorIds(c.store)).not.toContain(pid);

    // The LEXICAL index still holds them: the owner must be able to find a row
    // by searching for it, and none of those surfaces is a recall path.
    expect(c.store.search("HANDOFF-MARKER", 10).map((r) => r.id)).toContain(hid);
    expect(c.store.search("PAGE-MARKER", 10).map((r) => r.id)).toContain(pid);
  });

  test("the JOURNAL keeps its vector — it is a real recall candidate, and was checked", () => {
    // Checked by the same test and deliberately left alone: `activate` does not
    // skip an episode, `expandHandle` returns one with `journal: true`, and the
    // backfill puts episodes in the FIRST group on purpose. A vector buys it
    // something, so it keeps one. Beliefs likewise.
    const c = counterpart();
    const eid = c.appendEpisode("s1", "Placeholder: a first-person chapter about the day.")
      .episodeId as string;
    const bid = c.store.put({
      type: "schema",
      kind: "person",
      body: "Placeholder believes the parser is the bottleneck.",
      meta: { role: "belief" },
    });
    const missing = c.store.missingVectors();
    expect(missing).toContain(eid);
    expect(missing).toContain(bid);
  });

  test("NIT 1 and 2: the life is fourteen lived days, and the last one never says zero", () => {
    const s = store();
    const h = handoffs(s);
    h.write({ body: BODY, scope: HERE, day: 0 });
    const shown = (day: number): string | null => ladderOf(s, h, HERE, day)[0]?.block ?? null;
    expect(shown(0) ?? "").toContain(`${HANDOFF_LIFE_DAYS} more days`);
    expect(shown(HANDOFF_LIFE_DAYS - 2) ?? "").toContain("2 more days");
    expect(shown(HANDOFF_LIFE_DAYS - 1) ?? "").toContain("one more day");
    expect(shown(HANDOFF_LIFE_DAYS)).toBeNull();
    // Fourteen days of showing, counting the day it was written — which is what
    // every word around the constant says.
    let days = 0;
    for (let d = 0; d < 40; d++) if (shown(d) !== null) days += 1;
    expect(days).toBe(HANDOFF_LIFE_DAYS);
    expect(shown(0) ?? "").not.toContain("0 more days");
  });

  test("NIT 3: the refusal row's bytes and the returned bytes agree", () => {
    const s = store();
    const out = handoffs(s).write({ body: "   \n\n  ", scope: HERE });
    const row = s.eventLog({ limit: 100 }).find((r) => r.name === HANDOFF_REFUSED_EVENT);
    const payload = JSON.parse(row?.payload ?? "{}") as Record<string, unknown>;
    expect(payload["bytes"]).toBe(out.bytes);
  });

  test("NIT 5: a handoff row resolves through its OWN door on the dashboard", () => {
    expect(REF_KIND["handoff.written"]).toBe("handoff");
    expect(REF_KIND["handoff.shown"]).toBe("handoff");
    expect(REF_KIND["handoff.written"]).not.toBe("memory");
  });

  test("the dashboard says a handoff's days as whole days (post-0.3.5: 'showing for 14.00 days of use')", () => {
    const tell = (name: "handoff.written" | "handoff.shown", p: Record<string, unknown>): string =>
      NARRATORS[name]({ store: null as never, row: {} as never, p }).text;
    const written = tell("handoff.written", { bytes: 812, created: false, lifeDays: 14 });
    expect(written).toContain("showing for 14 days of use.");
    expect(tell("handoff.written", { bytes: 812, created: true, lifeDays: 1 })).toContain("showing for 1 day of use.");
    expect(tell("handoff.shown", { bytes: 300, ageDays: 3 })).toContain(", written 3 days of use ago");
    expect(tell("handoff.shown", { bytes: 300, ageDays: 1 })).toContain(", written 1 day of use ago");
    for (const line of [written, tell("handoff.shown", { bytes: 300, ageDays: 3 })]) expect(line).not.toMatch(/\d\.\d{2} day/);
  });
});

// ── MAJOR-3, answered on the v6 floor ───────────────────────────────────────

/**
 * A HANDOFF ROW WHOSE WORDS ARE GONE, in the two shapes F5 tells apart.
 *
 * Before the floor landed, both stood every session down out of `Schemas.load`
 * — s1c's MAJOR-1 with a new row class, and E1 is what multiplies the rows it
 * can happen to, since there is one per directory and it is written
 * automatically. On v6 they are two different worlds, and this is the pair of
 * tests that says which.
 */
describe("a handoff row whose words are gone", () => {
  /** Reach into box 2 the way a half-written repair or a disk event would. */
  function blank(s: Store, id: string, tombstone: boolean): void {
    const db = (s as unknown as { ops: { run: (sql: string, ...a: unknown[]) => void } }).ops;
    if (tombstone) db.run("UPDATE memories SET body = '', content_hash = '' WHERE id = ?", id);
    else db.run("UPDATE memories SET body = '' WHERE id = ?", id);
  }

  test("TOMBSTONED (body and hash both blank): the session starts, and the pointer is simply absent", () => {
    const first = counterpart();
    const id = first.writeHandoff(BODY, { scope: HERE }).id as string;
    blank(first.store, id, true);
    first.store.close();
    open.length = 0;

    // F5 taught `Schemas.load` to skip a tombstone by name, so this no longer
    // stands the session down — the row is gone from the index and from every
    // reader here, and the wake goes out as if the directory had no handoff.
    const c = counterpart();
    expect(c.readHandoff(HERE)).toBeNull();
    expect(c.handoffs.anyLive()).toBe(false);
    c.rebrief({ budgetBytes: 9_000, at: "2026-09-20" });
    const woke = c.wake(9_000, { date: "2026-09-20" }, { scope: HERE });
    expect(woke.ok).toBe(true);
    expect(woke.text).not.toContain("Where this folder stands");
  });

  test("FAULTED (blank body, real hash): the session stands down — and `remove` is the exit", async () => {
    const first = counterpart();
    const id = first.writeHandoff(BODY, { scope: HERE }).id as string;
    blank(first.store, id, false);
    first.store.close();
    open.length = 0;

    // This IS the named fault F5 introduced, and it is loud on purpose: an
    // empty body with a hash that still names it is a state no write path in
    // this build produces.
    expect(() => counterpart()).toThrow();

    // `verify` names the row — the id is the only handle there is on this
    // floor — and exits non-zero rather than printing a green census over it.
    const before = consoleLines();
    expect(await runCli(["verify"], before.io)).not.toBe(0);
    expect(before.err.join("\n")).toContain(id);
    expect(before.err.join("\n")).toContain("Rows whose words are missing");

    // And the exit the message names works for a handoff row like any other:
    // removing it tombstones it, and sessions start again.
    const c = consoleLines([id]);
    const code = await runCli(["remove", id, "--confirm", "--reason", "faulted row"], c.io);
    expect(`${String(code)} ${c.err.join(" | ")}`).toBe("0 ");
    const after = counterpart();
    expect(after.readHandoff(HERE)).toBeNull();
    after.rebrief({ budgetBytes: 9_000, at: "2026-09-20" });
    expect(after.wake(9_000, { date: "2026-09-20" }, { scope: HERE }).ok).toBe(true);
  });
});

// ── the two ends meet ───────────────────────────────────────────────────────

/**
 * THE ONE TEST WHERE THE WRITER AND THE READER ARE DIFFERENT PROCESSES' CODE.
 *
 * Everywhere above, both ends are handed the same literal string, so the scope
 * match is asserted against itself. The live path is not that: the MCP server
 * canonicalises the directory the host named at launch (`hostScope` ->
 * `canonicalScope`) and writes it into `meta.scope`; the SessionStart hook gets
 * its own from the session registry or `startDirectory`, canonicalised by the
 * same function, and `findHandoffRow` compares the two as exact strings. On
 * this platform `/var` is a symlink to `/private/var`, so a temp directory is
 * exactly the shape that would catch the two ends disagreeing.
 */
describe("the session that writes it and the session that reads it", () => {
  test("written through the ask in a directory, handed back at the next wake there", async () => {
    // A real directory, named the way a host names one — unresolved.
    const here = mkdtempSync(join(tmpdir(), "counterparts-scope-"));
    try {
      const s = openServer({ dir, session: "sess_a", scope: here });
      open.push(s.counterpart);
      await s.call("session_end", {
        session: "sess_a",
        memories: [{ content: "The empty-input case is the one still failing in the rewrite." }],
        handoff: BODY,
      });
      await s.counterpart.sessionEnd({ date: "2026-09-20", budgetBytes: 9_000 });
      s.counterpart.close();
      open.length = 0;

      // A DIFFERENT adapter, in a different process's shape, given the scope the
      // hook entry point would have resolved.
      const a = openAdapter(
        { dataDir: dir, injectionBudgetBytes: 9_000 },
        { command: "/bin/true", args: ["runner"] },
      );
      open.push(a.counterpart);
      const out = a.sessionStart({
        sessionId: "sess_b",
        scope: canonicalScope(here),
        at: "2026-09-20",
      });
      expect(out.ok).toBe(true);
      expect(out.injection).toMatch(WRITTEN_LINE);
      expect(out.injection).toContain(BODY);
      // The sentinel the hook records as the delivery expectation is the
      // DELIVERED one — the pointer included.
      expect(out.sentinel).toContain(`bytes=${out.bytes}`);
      expect(out.injection.trimEnd().endsWith(out.sentinel as string)).toBe(true);
      // And the durable row says a session was handed it, not merely that one
      // existed (scar §2.3).
      const row = a.counterpart.store
        .eventLog({ limit: 200 })
        .find((r) => r.name === HANDOFF_SHOWN_EVENT);
      expect(row).toBeDefined();
      expect((JSON.parse(row?.payload ?? "{}") as Record<string, unknown>)["session"]).toBe(
        "sess_b",
      );
    } finally {
      rmSync(here, { recursive: true, force: true });
    }
  });

  test("a session waking in a NEIGHBOURING directory is handed nothing", async () => {
    const here = mkdtempSync(join(tmpdir(), "counterparts-scope-"));
    const there = mkdtempSync(join(tmpdir(), "counterparts-scope-"));
    try {
      const s = openServer({ dir, session: "sess_a", scope: here });
      open.push(s.counterpart);
      await s.call("session_end", {
        session: "sess_a",
        memories: [{ content: "The empty-input case is the one still failing in the rewrite." }],
        handoff: BODY,
      });
      await s.counterpart.sessionEnd({ date: "2026-09-20", budgetBytes: 9_000 });
      s.counterpart.close();
      open.length = 0;

      const a = openAdapter(
        { dataDir: dir, injectionBudgetBytes: 9_000 },
        { command: "/bin/true", args: ["runner"] },
      );
      open.push(a.counterpart);
      const out = a.sessionStart({
        sessionId: "sess_b",
        scope: canonicalScope(there),
        at: "2026-09-20",
      });
      expect(out.injection).not.toContain("Where this folder stands");
      expect(eventNames(a.counterpart.store)).not.toContain(HANDOFF_SHOWN_EVENT);
    } finally {
      rmSync(here, { recursive: true, force: true });
      rmSync(there, { recursive: true, force: true });
    }
  });
});

// ── several sessions, one directory (2026-09-30) ────────────────────────────

/**
 * ONE LIVE HANDOFF PER DIRECTORY PER SESSION. Several sessions often work in
 * one repo at once, and until 2026-09-30 the last to end overwrote the others'
 * pointer (that day, "Two builds are in flight" was replaced by a session that
 * knew nothing of either). Each session now keeps its own row; the wake shows
 * every live one, newest first, each saying who left it.
 */
describe("several sessions leave handoffs in one directory", () => {
  const BODY_THREE = "Placeholder: the lexer tests are green; the fixtures still need a second pass.";
  const BODY_FOUR = "Placeholder: the docs build is waiting on the new table of contents.";

  /** A `Handoffs` on a clock the test moves, so "newest" is not a same-millisecond tie. */
  function clocked(s: Store): { h: Handoffs; tick: () => void } {
    let t = Date.parse("2026-09-30T12:00:00Z");
    const h = new Handoffs({ store: s, gate: episodeGate(), now: () => t });
    return { h, tick: () => (t += 60_000) };
  }

  function bytesOf(s: string): number {
    return new TextEncoder().encode(s).length;
  }

  test("a second session in the same directory mints its OWN row, and neither overwrites the other", () => {
    const s = store();
    const { h, tick } = clocked(s);
    const a = h.write({ body: BODY, scope: HERE, session: "sess_aaaaaaaa_1" });
    tick();
    const b = h.write({ body: BODY_TWO, scope: HERE, session: "sess_bbbbbbbb_2" });
    expect(a.reason).toBe("created");
    expect(b.reason).toBe("created");
    expect(b.id).not.toBe(a.id as string);
    expect(handoffRows(s)).toHaveLength(2);
    // The newest is what a one-answer read gets; both are what the wake gets.
    expect(h.read(HERE)?.body).toBe(BODY_TWO);
    expect(h.readAll(HERE).map((x) => x.body)).toEqual([BODY_TWO, BODY]);
    // A session writing again revises ITS OWN row, and moves it to the front.
    tick();
    const again = h.write({ body: BODY_THREE, scope: HERE, session: "sess_aaaaaaaa_1" });
    expect(again.reason).toBe("revised");
    expect(again.id).toBe(a.id as string);
    expect(h.readAll(HERE).map((x) => x.body)).toEqual([BODY_THREE, BODY_TWO]);
    expect(handoffRows(s)).toHaveLength(2);
    // Each row names its session.
    expect(findHandoffRow(s, HERE, "sess_bbbbbbbb_2")).toBe(b.id as string);
    expect(readHandoff(s, HERE, "sess_aaaaaaaa_1")?.body).toBe(BODY_THREE);
  });

  test("the row says who wrote it: the session, the model when the host said, and the time", () => {
    const s = store();
    const { h } = clocked(s);
    const out = h.write({ body: BODY, scope: HERE, session: "sess_a", model: "claude-opus-5-5" });
    const doc = s.readProse(out.id as string);
    expect(doc.meta["session"]).toBe("sess_a");
    expect(doc.meta["model"]).toBe("claude-opus-5-5");
    expect(doc.meta["writtenAt"]).toBe(Date.parse("2026-09-30T12:00:00Z"));
    // A value that is not a plain model id is no mark: it would be printed.
    const bad = h.write({ body: BODY_TWO, scope: THERE, session: "sess_a", model: "<synthetic> \n x" });
    expect(s.readProse(bad.id as string).meta["model"]).toBeUndefined();
  });

  test("a model id reads the way a person says it, and an unfamiliar one is printed as it came", () => {
    expect(modelWords("claude-opus-5-5")).toBe("Opus 5.5");
    expect(modelWords("claude-opus-5-5[1m]")).toBe("Opus 5.5");
    expect(modelWords("claude-sonnet-4-5-20250929")).toBe("Sonnet 4.5");
    expect(modelWords("gpt-oss")).toBe("gpt-oss");
  });

  test("the wake shows every live one, newest first, each saying who left it", () => {
    const c = counterpart({ budgetBytes: 9_000 });
    c.writeHandoff(BODY, { scope: HERE, session: "sess_aaaaaaaa_1", model: "claude-opus-5-5", day: 0 });
    c.store.advanceClock("2026-09-21");
    c.writeHandoff(BODY_TWO, { scope: HERE, session: "sess_bbbbbbbb_2" });
    c.rebrief({ budgetBytes: 9_000, at: "2026-09-21" });
    const text = c.wake(9_000, { date: "2026-09-21" }, { scope: HERE, session: "sess_cccccccc_3" }).text;
    const lines = text.split("\n");
    const head = lines.findIndex((l) => l.startsWith("Where this folder stands"));
    expect(head).toBeGreaterThan(0);
    const newest = lines[head] as string;
    expect(newest).toStartWith("Where this folder stands: a handoff from session sess_bbb");
    expect(newest).toContain(BODY_TWO);
    expect(newest).toContain(c.readHandoffs(HERE)[0]?.id as string);
    expect(lines[head + 1]).toBe(STANDS_OTHERS);
    const older = lines[head + 2] as string;
    expect(older.startsWith("- session sess_aaa")).toBe(true);
    expect(older).toContain(BODY);
    expect(older).toContain(c.readHandoffs(HERE)[1]?.id as string);
    expect(lines[head + 3]).toContain("Expand one by its id with recall");
    // Still furniture: the sentinel's counts are true.
    expect(readSentinel(text).intact).toBe(true);
    // Each handoff shown gets its own row, and their bytes sum to the cost.
    const shown = c.store.eventLog({ name: HANDOFF_SHOWN_EVENT, limit: 10 });
    expect(shown).toHaveLength(2);
    const payloads = shown.map((r) => JSON.parse(r.payload ?? "{}") as Record<string, unknown>);
    expect(payloads.every((p) => p["among"] === 2)).toBe(true);
    const plain = c.wake(9_000, { date: "2026-09-21" }, { scope: THERE }).bytes;
    const delivered = c.wake(9_000, { date: "2026-09-21" }, { scope: HERE, session: "sess_cccccccc_3" }).bytes;
    expect(payloads.reduce((n, p) => n + (p["bytes"] as number), 0)).toBe(delivered - plain);
  });

  test("the waking session's own handoff reads 'this session'", () => {
    const c = counterpart({ budgetBytes: 9_000 });
    c.writeHandoff(BODY, { scope: HERE, session: "sess_mine" });
    c.rebrief({ budgetBytes: 9_000, at: "2026-09-20" });
    const text = c.wake(9_000, { date: "2026-09-20" }, { scope: HERE, session: "sess_mine" }).text;
    expect(text).toMatch(/Where this folder stands: a handoff from this session, written [^\n]* \(sch_[0-9a-f]+\): /);
  });

  test("every live one has a line, newest first, whatever how many; none is named by bare id (no cap since WK1, 2026-10-30)", () => {
    const s = store();
    const { h, tick } = clocked(s);
    const ids: string[] = [];
    for (const [i, body] of [BODY, BODY_TWO, BODY_THREE, BODY_FOUR, BODY].entries()) {
      ids.push(h.write({ body, scope: HERE, session: `sess_${i}` }).id as string);
      tick();
    }
    const rung = ladderOf(s, h, HERE)[0] as StandsRung;
    expect(rung.shown.map((x) => x.id)).toEqual([...ids].reverse().slice(0, 3));
    const lines = rung.block.split("\n");
    // Newest first: the last written leads, the next two a line each, the rest counted.
    expect(lines[0]).toContain(ids[4] as string);
    const others = lines.filter((l) => l.startsWith("- session "));
    expect(others).toHaveLength(2);
    expect(others[0]).toContain(ids[3] as string);
    expect(others[1]).toContain(ids[2] as string);
    expect(rung.block).toContain('+2 older handoffs: recall "handoffs here" lists them.');
    expect(rung.block).not.toContain(ids[1] as string);
    expect(rung.block).not.toContain("older here");
  });

  test("a blank field retires only the caller's OWN handoff; the others stand", () => {
    const s = store();
    const { h, tick } = clocked(s);
    const mine = h.write({ body: BODY, scope: HERE, session: "sess_mine" });
    tick();
    const theirs = h.write({ body: BODY_TWO, scope: HERE, session: "sess_theirs" });
    const out = h.clear(HERE, { session: "sess_mine" });
    expect(out.reason).toBe("cleared");
    expect(out.id).toBe(mine.id as string);
    expect(s.row(mine.id as string)?.archived).toBe(1);
    expect(s.row(theirs.id as string)?.archived).toBe(0);
    expect(h.readAll(HERE).map((x) => x.body)).toEqual([BODY_TWO]);
    // A session that left none here has nothing to clear, whoever else did.
    expect(h.clear(HERE, { session: "sess_other" }).reason).toBe("nothing-to-clear");
    expect(s.row(theirs.id as string)?.archived).toBe(0);
  });

  test("retiring by id takes any live handoff in THIS directory, and nothing else", () => {
    const s = store();
    const { h, tick } = clocked(s);
    const theirs = h.write({ body: BODY, scope: HERE, session: "sess_theirs" });
    tick();
    const elsewhere = h.write({ body: BODY_TWO, scope: THERE, session: "sess_theirs" });
    // Another directory's id is not this directory's to retire.
    const refused = h.retire(elsewhere.id as string, { scope: HERE, session: "sess_mine" });
    expect(refused.written).toBe(false);
    expect(refused.reason).toBe("not-here");
    expect(s.row(elsewhere.id as string)?.archived).toBe(0);
    expect(h.retire("mem_000000000000", { scope: HERE, session: "sess_mine" }).reason).toBe("not-here");
    // This directory's, whoever wrote it, is.
    const out = h.retire(theirs.id as string, { scope: HERE, session: "sess_mine" });
    expect(out.written).toBe(true);
    expect(out.reason).toBe("cleared");
    expect(s.row(theirs.id as string)?.archived).toBe(1);
    expect(h.read(HERE)).toBeNull();
    const row = s.eventLog({ name: HANDOFF_CLEARED_EVENT, limit: 5 })[0];
    const payload = JSON.parse(row?.payload ?? "{}") as Record<string, unknown>;
    expect(payload["byId"]).toBe(true);
    expect(payload["author"]).toBe("sess_theirs");
    expect(payload["session"]).toBe("sess_mine");
    // An archived one cannot be retired twice.
    expect(h.retire(theirs.id as string, { scope: HERE, session: "sess_mine" }).reason).toBe("not-here");
  });

  test("a blank session is no session: it keys, clears and retires as null (review of #295, MINOR-2)", () => {
    const s = store();
    const { h, tick } = clocked(s);
    const blank = h.write({ body: BODY, scope: HERE, session: "" });
    expect(s.readProse(blank.id as string).meta["session"]).toBeNull();
    tick();
    // The same key as a null session: it revises, not mints.
    expect(h.write({ body: BODY_TWO, scope: HERE, session: null }).id).toBe(blank.id as string);
    tick();
    expect(h.write({ body: BODY_THREE, scope: HERE, session: "   " }).id).toBe(blank.id as string);
    expect(h.clear(HERE, { session: "" }).id).toBe(blank.id as string);
    expect(h.read(HERE)).toBeNull();
    const again = h.write({ body: BODY, scope: HERE });
    const retired = h.retire(again.id as string, { scope: HERE, session: "" });
    expect(retired.reason).toBe("cleared");
    const payload = JSON.parse(s.eventLog({ name: HANDOFF_CLEARED_EVENT, limit: 1, order: "desc" })[0]?.payload ?? "{}") as Record<string, unknown>;
    expect(payload["session"]).toBeNull();
  });

  test("a write names the OTHER sessions' handoffs standing here, so a finished one can be retired in the same call", () => {
    const s = store();
    const { h, tick } = clocked(s);
    const theirs = h.write({ body: BODY, scope: HERE, session: "sess_theirs" });
    tick();
    h.write({ body: BODY_TWO, scope: THERE, session: "sess_elsewhere" });
    tick();
    const mine = h.write({ body: BODY_THREE, scope: HERE, session: "sess_mine" });
    expect(mine.others?.map((o) => o.id)).toEqual([theirs.id as string]);
    expect(mine.others?.[0]?.session).toBe("sess_theirs");
    expect(mine.others?.[0]?.excerpt).toBe(excerpt(BODY));
    // Its own row is never among them, on a revise either.
    tick();
    expect(h.write({ body: BODY_FOUR, scope: HERE, session: "sess_mine" }).others?.map((o) => o.id)).toEqual([
      theirs.id as string,
    ]);
    // Alone here, there are none to name.
    expect(h.write({ body: BODY, scope: THERE, session: "sess_elsewhere" }).others).toEqual([]);
  });

  test("the doors say how a finished one is retired", () => {
    const s = store();
    const { h, tick } = clocked(s);
    h.write({ body: BODY, scope: HERE, session: "sess_1" });
    expect(ladderOf(s, h, HERE)[0]?.block).toContain("retire it once done with session_end's retireHandoff: [id]");
    tick();
    h.write({ body: BODY_TWO, scope: HERE, session: "sess_2" });
    expect(ladderOf(s, h, HERE)[0]?.block).toContain("retire a finished one with session_end's retireHandoff: [id]");
  });

  test("retiring by id takes the race's duplicates of that row's key with it (review of #295, NIT-1)", () => {
    const s = store();
    const h = handoffs(s);
    const meta = (day: number): Record<string, unknown> => ({
      role: HANDOFF_ROLE, scope: HERE, writtenOn: s.today(), writtenDay: day, session: "sess_raced",
    });
    const older = s.put({ type: "schema", kind: HANDOFF_KIND, title: handoffTitle(HERE), body: BODY, meta: meta(1) });
    const newer = s.put({ type: "schema", kind: HANDOFF_KIND, title: handoffTitle(HERE), body: BODY_TWO, meta: meta(2) });
    expect(h.retire(newer, { scope: HERE, session: "sess_other", day: 2 }).reason).toBe("cleared");
    expect(s.row(newer)?.archived).toBe(1);
    expect(s.row(older)?.archived).toBe(1);
    expect(h.read(HERE, 2)).toBeNull();
  });

  test("no room at all reports the SMALLEST rung's bytes (review of #295, NIT-3)", () => {
    const c = counterpart({ budgetBytes: 9_000 });
    c.writeHandoff(BODY, { scope: HERE, session: "sess_1" });
    c.writeHandoff(BODY_TWO, { scope: HERE, session: "sess_2" });
    c.rebrief({ budgetBytes: 9_000, at: "2026-09-20" });
    // At 9,000 the wake is assembled; at any other ceiling it is the
    // published bundle, whose preface says so (`PUBLISHED_WORDS`, 2026-10-16).
    const plain = c.wake(9_000, { date: "2026-09-20" }, { scope: THERE }).bytes + Buffer.byteLength(PUBLISHED_WORDS);
    c.wake(plain + 8, { date: "2026-09-20" }, { scope: HERE });
    const row = c.store.eventLog({ name: HANDOFF_REFUSED_EVENT, limit: 1 })[0];
    const reported = (JSON.parse(row?.payload ?? "{}") as Record<string, unknown>)["bytes"] as number;
    // The delivery's own smallest rung carrying a handoff: the newest, a line.
    const rungs = ladderOf(c.store, c.handoffs, HERE).filter((r) => r.shown.length > 0).map((r) => bytesOf(r.block));
    const smallest = Math.min(...rungs);
    // The spliced bundle with the smallest rung: the plain one, the block and
    // its separating lines, and a byte count that may gain a digit.
    expect(reported).toBeGreaterThan(plain + smallest);
    expect(reported).toBeLessThan(plain + smallest + 16);
  });

  test("a row from before 2026-09-30 keeps working: labelled by the session it names, no model, no backfill", () => {
    const s = store();
    const legacy = s.put({
      type: "schema",
      kind: HANDOFF_KIND,
      title: handoffTitle(HERE),
      body: BODY,
      meta: { role: HANDOFF_ROLE, scope: HERE, writtenOn: s.today(), writtenDay: s.livedDay(), session: "sess_old_writer" },
    });
    const nameless = s.put({
      type: "schema",
      kind: HANDOFF_KIND,
      title: handoffTitle(HERE),
      body: BODY_THREE,
      meta: { role: HANDOFF_ROLE, scope: HERE, writtenOn: s.today(), writtenDay: s.livedDay(), session: null },
    });
    const h = handoffs(s);
    // Alone, the old row reads as it did, with its author added.
    // (The two rows tie on time, so either may lead the ladder: each is asked alone.)
    expect(standsLadder({ handoffs: [{ handoff: h.readAll(HERE).find((x) => x.session === null) as Handoff, at: null, since: null }], day: s.livedDay() })[0]?.block).toContain(
      `a handoff from an earlier session, on ${s.today()} (`,
    );
    expect(ladderOf(s, h, HERE)[0]?.shown).toHaveLength(2);
    expect(standsLadder({ handoffs: [{ handoff: h.readAny(HERE, "sess_old_writer") as Handoff, at: null, since: null }], day: s.livedDay() })[0]?.block).toContain(
      `a handoff from session sess_old, on ${s.today()} (`,
    );
    // The new session writes its own row beside it, rather than over it.
    const fresh = h.write({ body: BODY_TWO, scope: HERE, session: "sess_new", model: "claude-opus-5-5" });
    expect(fresh.reason).toBe("created");
    expect(s.row(legacy)?.archived).toBe(0);
    const block = ladderOf(s, h, HERE)[0]?.block as string;
    expect(block).toStartWith("Where this folder stands: a handoff from session sess_new on Opus 5.5");
    expect(block).toContain(`- session sess_old, ${s.today().slice(5)}: `);
    expect(block).toContain(`- an earlier session, ${s.today().slice(5)}: `);
    expect(block).toContain(nameless);
    // And the writer the old row names revises it, as it always did.
    expect(h.write({ body: BODY_FOUR, scope: HERE, session: "sess_old_writer" }).id).toBe(legacy);
  });

  test("the reserve covers every rung, and several handoffs cost the lanes no more than the share rule allows", () => {
    const c = counterpart();
    for (let i = 0; i < 60; i++) {
      c.store.put({
        type: "memory",
        kind: "self",
        body: `Placeholder identity element ${i}, written long enough to compete for the budget.`,
        band: "identity",
        learnedOn: c.store.today(),
        salience: { relevance: 0.9, emotional: 0.6, predictive: 0.6 },
        physics: { promotedIdentity: true },
      });
    }
    c.writeHandoff(BODY, { scope: HERE, session: "sess_1" });
    const one = c.rebrief({ budgetBytes: 9_000, at: "2026-09-20" });
    const oneWake = c.wake(9_000, { date: "2026-09-20" }, { scope: THERE });
    c.writeHandoff(BODY_TWO, { scope: HERE, session: "sess_2", model: "claude-opus-5-5" });
    c.writeHandoff(BODY_THREE, { scope: HERE, session: "sess_3", model: "claude-opus-5-5" });
    // Three live here: the widest, an older one given up, and the other (no lead lines to give, no chapter).
    expect(c.handoffs.liveBlockBytes()).toHaveLength(3);
    const three = c.rebrief({ budgetBytes: 9_000, at: "2026-09-20" });
    // Never more than an eighth of the ceiling, however many there are.
    expect(9_000 - PREFACE_RESERVE_BYTES - (three.composeBudget as number)).toBeLessThanOrEqual(9_000 / 8);
    expect(three.composeBudget as number).toBeLessThan(one.composeBudget as number);
    // At the ceiling the owner's hosts report, the lane caps bind before the
    // byte ceiling: a session elsewhere keeps every element it had.
    const threeWake = c.wake(9_000, { date: "2026-09-20" }, { scope: THERE });
    expect(readSentinel(threeWake.text).statedElements).toBe(readSentinel(oneWake.text).statedElements);
    // And the directory that holds them is handed all three, inside the ceiling.
    const here = c.wake(9_000, { date: "2026-09-20" }, { scope: HERE });
    expect(here.text.match(/\(sch_[0-9a-f]+\)/g)).toHaveLength(3);
    expect(here.text).toContain(STANDS_OTHERS);
    expect(here.bytes).toBeLessThanOrEqual(9_000);
  });

  test("a ceiling with room for fewer shows fewer, rather than none", () => {
    // The one-boundary lag, when a second author appears: the published
    // composition reserved for ONE pointer. The delivery walks the ladder down
    // to the rung that fits instead of dropping the pointer whole.
    const c = counterpart({ budgetBytes: 9_000 });
    c.writeHandoff(BODY, { scope: HERE, session: "sess_1" });
    c.writeHandoff(BODY_TWO, { scope: HERE, session: "sess_2" });
    c.rebrief({ budgetBytes: 9_000, at: "2026-09-20" });
    // At 9,000 the wake is assembled; at any other ceiling it is the
    // published bundle, whose preface says so (`PUBLISHED_WORDS`, 2026-10-16).
    const plain = c.wake(9_000, { date: "2026-09-20" }, { scope: THERE }).bytes + Buffer.byteLength(PUBLISHED_WORDS);
    const ladder = ladderOf(c.store, c.handoffs, HERE);
    expect(ladder.map((r) => r.shown.length)).toEqual([2, 1]);
    const [full, alone] = ladder.map((r) => bytesOf(r.block));
    // Room for the newest alone and not for the several-handoff block.
    const ceiling = plain + (alone as number) + 16;
    expect(ceiling).toBeLessThan(plain + (full as number));
    const woke = c.wake(ceiling, { date: "2026-09-20" }, { scope: HERE });
    expect(woke.bytes).toBeLessThanOrEqual(ceiling);
    expect(woke.text).toContain(BODY_TWO);
    expect(woke.text).not.toContain(STANDS_OTHERS);
    expect(woke.text).toContain('+1 older handoff: recall "handoffs here" lists it.');
    expect(c.store.eventLog({ name: HANDOFF_REFUSED_EVENT, limit: 5 })).toHaveLength(0);
    expect(c.store.eventLog({ name: HANDOFF_SHOWN_EVENT, limit: 5 })).toHaveLength(1);
    // Below even that, the pointer is dropped whole and the drop is a row.
    const tight = c.wake(plain + 8, { date: "2026-09-20" }, { scope: HERE });
    expect(tight.text).not.toContain("Where this folder stands");
    expect(c.store.eventLog({ name: HANDOFF_REFUSED_EVENT, limit: 5 })).toHaveLength(1);
  });

  test("however many and however wide, the block is bounded by the room, and the reserve by its ceiling (WK1, 2026-10-30)", () => {
    const widest = (i: number): Handoff => ({
      id: `sch_${String(i).padStart(12, "f")}`,
      scope: HERE,
      // Lines past the lead's cap: five of them is the widest lead.
      body: Array.from({ length: 8 }, () => "Ω".repeat(125)).join("\n"),
      bytes: HANDOFF_MAX_BYTES,
      writtenOn: "2026-09-20",
      writtenDay: 999_999,
      session: "ffffffff-ffff-ffff-ffff-ffffffffffff",
      // The widest id `isModelId` admits, which `modelWords` prints as it came.
      model: "a".repeat(64),
      version: 9,
    });
    const hs = Array.from({ length: 40 }, (_, i) => ({ handoff: widest(i), at: null, since: i === 0 ? WIDEST_POINTER_SINCE : null }));
    const ladder = standsLadder({ handoffs: hs, day: 999_999 });
    // Wider than the reserve's ceiling at its widest, and the ladder steps down under it.
    expect(bytesOf(ladder[0]?.block as string)).toBeGreaterThan(HANDOFF_RESERVE_MAX_BYTES);
    expect(bytesOf(ladder.at(-1)?.block as string)).toBeLessThan(HANDOFF_RESERVE_MAX_BYTES);
    // The reserve takes the widest rung the share rule allows, and never past its ceiling.
    expect(reserveBytes(ladder.map((r) => bytesOf(r.block)), 1_000_000)).toBe(HANDOFF_RESERVE_MAX_BYTES);
    expect(reserveBytes(ladder.map((r) => bytesOf(r.block)), 9_000)).toBeLessThanOrEqual(9_000 / 8);
  });

  test("over the wire: two sessions, two handoffs; a blank field and retireHandoff each take only what they name", async () => {
    const first = openServer({ dir, session: "sess_first", scope: HERE });
    open.push(first.counterpart);
    await first.call("session_end", { session: "sess_first", memories: [], handoff: BODY });
    first.counterpart.close();
    open.length = 0;

    const second = openServer({ dir, session: "sess_second", scope: HERE });
    open.push(second.counterpart);
    await second.call("session_end", { session: "sess_second", memories: [], handoff: BODY_TWO });
    const both = second.counterpart.readHandoffs(HERE);
    expect(both.map((x) => x.body).sort()).toEqual([BODY, BODY_TWO].sort());
    const firstId = both.find((x) => x.session === "sess_first")?.id as string;

    // A blank field from the second session retires the second's own, only.
    const cleared = (
      await second.call("session_end", { session: "sess_second", memories: [], handoff: "" })
    ).structuredContent as Record<string, unknown>;
    expect((cleared["handoff"] as Record<string, unknown>)["reason"]).toBe("cleared");
    expect(second.counterpart.readHandoffs(HERE).map((x) => x.body)).toEqual([BODY]);

    // retireHandoff takes the first session's by its id — and refuses one
    // that is not a live handoff here, by name.
    const retired = await second.call("session_end", {
      session: "sess_second",
      memories: [],
      retireHandoff: [firstId, "sch_000000000000"],
    });
    const body = retired.structuredContent as Record<string, unknown>;
    const outcomes = body["retired"] as Record<string, unknown>[];
    expect(outcomes.map((o) => o["reason"])).toEqual(["cleared", "not-here"]);
    // `not-here` is the retire's `nothing-to-clear`, not a failure to fix
    // (review of #295, MINOR-1).
    expect(retired.isError ?? false).toBe(false);
    expect(second.counterpart.readHandoffs(HERE)).toHaveLength(0);

    // And the schema advertises it, as a field.
    const props = (toolSpec("session_end")?.inputSchema as Record<string, unknown>)["properties"] as Record<
      string,
      Record<string, unknown>
    >;
    expect(props["retireHandoff"]?.["type"]).toBe("array");
  });

  test("over the wire: a new handoff plus retireHandoff of its own id keeps the new one; another's id in the same call still retires (2026-12-01)", async () => {
    // The bug: a write revises the session's own row in place, so its id is
    // the same, and the retire that followed cleared the note just written.
    const other = openServer({ dir, session: "sess_other", scope: HERE });
    open.push(other.counterpart);
    await other.call("session_end", { session: "sess_other", memories: [], handoff: BODY });
    other.counterpart.close();
    open.length = 0;

    const own = openServer({ dir, session: "sess_own", scope: HERE });
    open.push(own.counterpart);
    await own.call("session_end", { session: "sess_own", memories: [], handoff: "Placeholder: the old note from this session." });
    const before = own.counterpart.readHandoffs(HERE);
    const ownId = before.find((x) => x.session === "sess_own")?.id as string;
    const otherId = before.find((x) => x.session === "sess_other")?.id as string;
    expect(ownId).toBeString();
    expect(otherId).toBeString();

    // "The old note is done, here is the new one", plus another session's
    // finished handoff, in one call.
    const result = await own.call("session_end", {
      session: "sess_own",
      memories: [],
      handoff: BODY_TWO,
      retireHandoff: [ownId, otherId],
    });
    expect(result.isError ?? false).toBe(false);
    const body = result.structuredContent as Record<string, unknown>;
    const written = body["handoff"] as Record<string, unknown>;
    expect(written["written"]).toBe(true);
    expect(written["reason"]).toBe("revised");
    expect(written["id"]).toBe(ownId);
    const outcomes = body["retired"] as Record<string, unknown>[];
    expect(outcomes.map((o) => [o["id"], o["reason"], o["written"]])).toEqual([
      [ownId, "kept", false],
      [otherId, "cleared", true],
    ]);
    expect(String(outcomes[0]?.["detail"])).toContain("nothing retired");

    // The folder still has the new note: on the row, at the recall door, and in the wake.
    expect(own.counterpart.readHandoffs(HERE).map((x) => [x.id, x.body])).toEqual([[ownId, BODY_TWO]]);
    const door = (await own.call("recall", { handle: "handoffs" })).structuredContent as Record<string, unknown>;
    expect(JSON.stringify(door)).toContain(ownId);
    expect(JSON.stringify(door)).not.toContain(otherId);
    own.counterpart.rebrief({ budgetBytes: 9_000, at: WRITTEN_ON });
    expect(own.counterpart.wake(9_000, { date: WRITTEN_ON }, { scope: HERE }).text).toContain(BODY_TWO);

    // A retire of its own id with no handoff in the call is unchanged: it clears.
    const alone = (await own.call("session_end", { session: "sess_own", memories: [], retireHandoff: [ownId] }))
      .structuredContent as Record<string, unknown>;
    expect((alone["retired"] as Record<string, unknown>[]).map((o) => o["reason"])).toEqual(["cleared"]);
    expect(own.counterpart.readHandoffs(HERE)).toHaveLength(0);
  });

  test("the writing session's model rides from host state onto the row", async () => {
    // No record for the session in the registry: the row records no model
    // rather than a guess.
    const bare = openServer({ dir, session: "sess_bare", scope: HERE });
    open.push(bare.counterpart);
    await bare.call("session_end", { session: "sess_bare", memories: [], handoff: BODY });
    expect(bare.counterpart.readHandoff(HERE)?.model ?? null).toBeNull();
    bare.counterpart.close();
    open.length = 0;
    // The hooks recorded which model answered: the row carries it.
    recordSession(dir, { sessionId: "sess_model", scope: HERE, phase: "start", model: "claude-opus-5-5" });
    const s = openServer({ dir, session: "sess_model", scope: HERE });
    open.push(s.counterpart);
    await s.call("session_end", { session: "sess_model", memories: [], handoff: BODY_TWO });
    const mine = s.counterpart.readHandoffs(HERE).find((x) => x.session === "sess_model");
    expect(mine?.model).toBe("claude-opus-5-5");
  });
});

// ═══════════════════════════════════════════════════════════════════════════
describe("what was planned here since the handoff (2026-10-09)", () => {
  const h = (i: number, body = BODY): Handoff => ({
    id: `sch_00000000000${String(i)}`,
    scope: HERE,
    body,
    bytes: body.length,
    writtenOn: "2026-09-20",
    writtenDay: 10,
    session: `${String(i).repeat(8)}-0000`,
    version: 0,
  });
  const plan = (i: number, word = "planned"): PlanSince => ({ id: `mem_00000000000${String(i)}`, title: `Placeholder plan ${String(i)}`, word });
  const bytesOf = (s: string): number => new TextEncoder().encode(s).length;

  test("the line names up to three by title, word and id, newest first, and counts the rest", () => {
    expect(sinceLine({ items: [], more: 0 }, false)).toBeNull();
    expect(sinceLine({ items: [plan(1)], more: 0 }, false)).toBe("Since this handoff: Placeholder plan 1 (planned, mem_000000000001).");
    expect(sinceLine({ items: [plan(4), plan(3, "asked"), plan(2, "open"), plan(1)], more: 2 }, true)).toBe(
      "Since the newest handoff here: Placeholder plan 4 (planned, mem_000000000004); Placeholder plan 3 (asked, mem_000000000003); Placeholder plan 2 (open, mem_000000000002); and 3 more.",
    );
    // Every line flattened: a title cannot put a line into the bundle.
    expect(sinceLine({ items: [{ ...plan(1), title: "Two\nlines" }], more: 0 }, false)).not.toContain("\n");
  });

  test("a plan is planned, proposed or asked, or a memory still open; nothing else", () => {
    expect(PLAN_STATUSES).toEqual(["planned", "proposed", "asked"]);
    for (const s of PLAN_STATUSES) expect(planWord(s, false)).toBe(s);
    expect(planWord("done", false)).toBeNull();
    expect(planWord(null, false)).toBeNull();
    expect(planWord(null, true)).toBe("open");
    expect(planWord("done", true)).toBe("open");
    expect(planWord("asked", true)).toBe("asked");
  });

  test("the line stays through the older handoffs' give-way, then goes, before the newest's own lead does", () => {
    const hs = [h(2), h(1, BODY_TWO)].map((handoff, i) => ({ handoff, at: 10 - i, since: null }));
    const plain = standsLadder({ handoffs: hs, day: 10 });
    const ladder = standsLadder({ handoffs: hs, day: 10, plans: { items: [plan(1)], more: 0 } });
    // Both handoffs with the line; the newest with the line; the newest alone.
    expect(ladder.map((r) => [r.shown.length, r.plans.length])).toEqual([
      [2, 1],
      [1, 1],
      [1, 0],
    ]);
    expect(ladder.at(-1)?.block).toBe(plain.at(-1)?.block as string);
    // The line says which it counts from: the newest, when there are several here.
    expect(ladder[0]?.block.split("\n").at(-1)).toStartWith("Since the newest handoff here:");
    expect(ladder[1]?.block.split("\n").at(-1)).toStartWith("Since the newest handoff here:");
    // With nothing planned, the ladder has no such line.
    expect(standsLadder({ handoffs: hs, day: 10, plans: { items: [], more: 0 } })).toEqual(plain);
    for (const rung of plain) expect(rung.plans).toEqual([]);
  });

  test("what the line adds to a block, with its newline: at its widest, and in the typical case", () => {
    // Three at the title cap, the widest word, a real id's width, and as many
    // more as one read can find.
    const title = excerpt("x".repeat(200), SINCE_TITLE_BYTES);
    expect(bytesOf(title)).toBe(SINCE_TITLE_BYTES);
    const plans = {
      items: Array.from({ length: SINCE_SHOWN }, (_, i) => ({ id: `mem_${String(i).padStart(12, "f")}`, title, word: "proposed" })),
      more: SINCE_READ - SINCE_SHOWN,
    };
    expect(bytesOf(sinceLine(plans, true) as string) + 1).toBe(317);
    const typical = sinceLine({ items: [{ id: "mem_0123456789ab", title: "Publishing waits until Monday", word: "planned" }], more: 0 }, false);
    expect(bytesOf(typical as string) + 1).toBe(79);
  });

  test("who and what is named: any session's plans here after the handoff, its writer's past the same answer, and nothing else", () => {
    let now = Date.UTC(2026, 9, 9, 12, 0);
    const s = store({ now: () => now });
    const MIN = 60_000;
    const put = (body: string, o: { session: string; scope?: string; status?: "planned" | "proposed" | "asked" | "done"; source?: string; meta?: Record<string, unknown>; at: number }): string => {
      now = o.at;
      return s.put({
        type: "memory",
        kind: "fact",
        body,
        title: body.split(".")[0] as string,
        source: (o.source ?? "authored") as never,
        origin: { session: o.session, scope: o.scope ?? HERE },
        ...(o.status === undefined ? {} : { status: o.status }),
        ...(o.meta === undefined ? {} : { meta: o.meta }),
      });
    };
    const t0 = now;
    handoffs(s).write({ body: BODY, scope: HERE, session: "sess_a" });
    const sameAnswer = put("Same answer plan. Written with the handoff.", { session: "sess_a", status: "planned", at: t0 + 2 * MIN });
    const later = put("Later plan. The writer changed its mind.", { session: "sess_a", status: "planned", at: t0 + 30 * MIN });
    const other = put("Other session question. Is it signed?", { session: "sess_b", status: "asked", at: t0 + 31 * MIN });
    const open = put("Open thread. Still pending.", { session: "sess_b", meta: { unresolved: true }, at: t0 + 32 * MIN });
    const done = put("Done thing. It shipped.", { session: "sess_b", status: "done", at: t0 + 33 * MIN });
    const elsewhere = put("Elsewhere plan. Another project.", { session: "sess_b", status: "planned", scope: THERE, at: t0 + 34 * MIN });
    const dreamed = put("Dreamed plan. A reading of older ones.", { session: "sess_b", status: "planned", source: "dreamed", at: t0 + 35 * MIN });
    // The retired confidential mark (2026-10-21) is an inert meta key: named like any other.
    const secret = put("Secret plan. Not for every session.", { session: "sess_b", status: "proposed", meta: { confidential: true }, at: t0 + 36 * MIN });
    const before = put("Before plan. Older than the handoff.", { session: "sess_b", status: "planned", at: t0 - MIN });
    const h0 = handoffs(s).readAll(HERE)[0] as Handoff;
    const named = (ho: Handoffs): string[] => ho.plansSince(HERE, h0).items.map((p) => p.id);
    // Newest first, three named, the fourth counted.
    const plain = handoffs(s).plansSince(HERE, h0);
    expect(plain.items.map((p) => p.id)).toEqual([secret, open, other]);
    expect(plain.items.map((p) => p.word)).toEqual(["proposed", "open", "asked"]);
    expect(plain.items[1]?.title).toBe("Open thread …");
    expect(plain.more).toBe(1);
    for (const id of [sameAnswer, done, elsewhere, dreamed, before]) expect(named(handoffs(s))).not.toContain(id);
    // What a later memory settled over is not named.
    expect(named(new Handoffs({ store: s, gate: episodeGate(), settled: () => new Set([open]) }))).toEqual([secret, other, later]);
    // Nor what the published wake already lists under "Still open:" (review of #332),
    // and a listing that cannot be read leaves out nothing.
    expect(named(new Handoffs({ store: s, gate: episodeGate(), listed: () => new Set([open]) }))).toEqual([secret, other, later]);
    const unreadable = (): ReadonlySet<string> => {
      throw new Error("no meta");
    };
    expect(named(new Handoffs({ store: s, gate: episodeGate(), listed: unreadable }))).toEqual([secret, open, other]);
  });

  test("a store with nothing planned names nothing, and one that cannot answer names nothing rather than failing", () => {
    const s = store();
    const ho = handoffs(s);
    ho.write({ body: BODY, scope: HERE, session: "sess_a" });
    const h0 = ho.readAll(HERE)[0] as Handoff;
    expect(ho.plansSince(HERE, h0)).toEqual({ items: [], more: 0 });
    const refusing = new Proxy(s, {
      get(target, prop, receiver) {
        if (prop === "planCandidates") {
          return () => {
            throw new Error("no such column: status");
          };
        }
        return Reflect.get(target, prop, receiver) as unknown;
      },
    });
    expect(new Handoffs({ store: refusing, gate: episodeGate() }).plansSince(HERE, h0)).toEqual({ items: [], more: 0 });
  });
});
