/**
 * `src/core/counterpart.ts` — the composition root, exercised as one brain.
 *
 * The seam suite proves each pair of modules meets correctly. This suite proves
 * the whole thing runs: a fresh data dir wakes with nothing, lives a session,
 * writes what it learned, retrieves it on the next turn, credits the use, sleeps,
 * and wakes carrying it. That arc is the product; every test below is a slice of
 * it or a property of the wiring that carries it.
 *
 * Hermetic by construction (CLAUDE.md): a fresh temp data dir per test, removed
 * in `afterEach`, and `store/paths.ts` structurally refuses `~/.bansai`.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  Counterpart,
  SELF_BRIEFING_EVENT,
  SLEEP_CYCLE_EVENT,
  SWEEP_GATE_EVENT,
  surfaceSetFields,
} from "../src/core/counterpart.js";
// The what-fired view, read against a REAL store here: the acceptance test for
// review MAJOR 1 has to see whatever the sleep phases actually emit, not a
// fixture somebody remembered to keep in step.
import { firedReport } from "../src/adapters/fired.js";
import {
  PENDING_MAX_BYTES,
  TUNABLES as ASSOCIATE,
  associationDir,
  PENDING_STALE_CLAIM_MS,
  claimsDir,
  pendingPath,
} from "../src/core/associate/index.js";
import { TUNABLES as CLAUDE_CODE_TUNABLES } from "../src/adapters/config.js";
import { SWEEP_REASONS, TUNABLES as REMEMBER_TUNABLES } from "../src/core/remember/index.js";
import type { InterpretFn, SweepChunk } from "../src/core/remember/index.js";
import { BOOTSTRAP, LANE_ORDER, PREFACE_RESERVE_BYTES } from "../src/core/self/index.js";
import { BRIEFING_KEPT_LOG_CAP } from "../src/core/self/briefing.js";
import { CycleKilled, PHASES } from "../src/core/sleep/index.js";
import { Store, holdsNoData } from "../src/core/store/index.js";

const ENV = "COUNTERPARTS_DATA_DIR";

/** The HOST's reported injection ceiling. It lives in the test because it lives
 *  in the host: nothing in `src/` may invent one (scar §2.18). */
const BUDGET_BYTES = 9000;
const SMALL_BUDGET_BYTES = 400;

let dir: string;
let priorEnv: string | undefined;
const open: Counterpart[] = [];

beforeEach(() => {
  priorEnv = process.env[ENV];
  offsetMs = 0;
  dir = mkdtempSync(join(tmpdir(), "counterparts-root-"));
  process.env[ENV] = dir;
});

afterEach(() => {
  for (const c of open.splice(0)) {
    try {
      c.close();
    } catch {
      /* already closed */
    }
  }
  if (priorEnv === undefined) delete process.env[ENV];
  else process.env[ENV] = priorEnv;
  rmSync(dir, { recursive: true, force: true });
});

/**
 * THE TEST CLOCK, an OFFSET on the real one. The crash fallback's eligibility is
 * a fact about time — a session is crashed when it has gone silent past
 * `CRASH_STALE_MS` with no `session-end` boundary — so a test that wants a sweep
 * makes its session GO QUIET. Setting the window to zero instead would delete the
 * gate the fixture exists to exercise.
 */
let offsetMs = 0;

/** The session stopped and nobody ever came back: this host's only crash signal. */
function goQuiet(): void {
  offsetMs += REMEMBER_TUNABLES.CRASH_STALE_MS + 60_000;
}

function brain(opts: Parameters<typeof Counterpart.open>[0] = {}): Counterpart {
  const c = Counterpart.open({ dir, now: () => Date.now() + offsetMs, ...opts });
  open.push(c);
  return c;
}

/**
 * Ordinary background. Recall is rarity-weighted (§9 G4): in a store of one, every
 * token is in 100% of documents and therefore cues nothing. A store with a life in
 * it is the honest fixture for any retrieval assertion.
 */
const FILLER = [
  "The garage door opener needs a new battery soon.",
  "Rebasing keeps the history readable for reviewers.",
  "The library closes early on Sundays now.",
  "The kitchen tap drips when the pressure is high.",
  "The bus route changed and adds ten minutes.",
  "Planted three tomato seedlings in the planter.",
  "Fixed the wobbling chair leg with a shim.",
  "Started keeping receipts in one envelope.",
  "The printer jams on heavy paper stock.",
  "Set up a standing desk in the spare bedroom.",
  "Wrote a short letter to an old teacher.",
  "Bought hiking boots that finally fit properly.",
  "The neighbour's cat sits on the fence every evening.",
  "The sourdough starter needs feeding twice a week.",
  "Replaced the smoke alarm batteries in the hall.",
  "Booked the dentist for a routine cleaning.",
];

function seed(c: Counterpart): void {
  for (const body of FILLER) {
    c.store.put({
      type: "memory",
      kind: "fact",
      body,
      salience: { novelty: null, relevance: 0.6, emotional: 0.5, predictive: 0.5 },
      physics: { birthDay: 0, lastUsedDay: 0 },
    });
  }
}

/** Enough conversational substance that a claim clears `MIN_CLAIM_BYTES`. */
const TURNS = [
  { role: "user" as const, text: "We settled the storage split today: canonical prose on disk, one small operational database, and a cache nobody backs up." },
  { role: "assistant" as const, text: "Recorded. The cache being rebuildable is what makes the backup set small enough to be honest about." },
  { role: "user" as const, text: "Right, and the reason it matters is that a backup you cannot verify is a backup you do not have." },
];

// ═══════════════════════════════════════════════════════════════════════════
// The wiring's own property: this file states no rule
// ═══════════════════════════════════════════════════════════════════════════
describe("the composition root is WIRING — it defines no threshold of its own", () => {
  test("no numeric literal other than 0 or 1 appears in counterpart.ts", () => {
    // counterpart.ts and the counterpart-*.ts parts its bodies moved into
    // (2026-10-11): the root is the class and its parts together.
    const core = fileURLToPath(new URL("../src/core/", import.meta.url));
    const files = readdirSync(core).filter((f) => f === "counterpart.ts" || /^counterpart-.+\.ts$/.test(f)).sort();
    expect(files.length).toBeGreaterThan(1);
    // Each file cleaned on its own: a quote left open in one (a regex, a comment) must not hide the next one's code.
    const code = files.map((f) => readFileSync(join(core, f), "utf8")).map((src) => src
      .replace(/\/\*[\s\S]*?\*\//g, " ")
      .replace(/\/\/.*$/gm, " ")
      // Template literals: keep the `${…}` EXPRESSIONS (they are code, and a
      // threshold could hide in one) and drop only the literal text around them.
      .replace(/`(?:\\.|[^`\\])*`/g, (lit) =>
        [...lit.matchAll(/\$\{([^{}]*)\}/g)].map((m) => m[1]).join(";"),
      )
      .replace(/"(?:\\.|[^"\\])*"/g, '""')
      .replace(/'(?:\\.|[^'\\])*'/g, '""')).join("\n");
    const numbers = [...code.matchAll(/\b\d+(?:\.\d+)?\b/g)].map((m) => m[0]);
    // A budget, a floor, a chunk size or a candidate limit written HERE would be
    // a number with no home, no CAL marking and no test (scar §2.8/§2.18).
    expect(numbers.filter((n) => n !== "0" && n !== "1")).toEqual([]);
  });

  test("every number the root uses arrives as an argument or an import", () => {
    // The two that actually govern behaviour, checked from the outside: the
    // host's ceiling is reported in, and there is no fallback when it is not.
    const c = brain();
    expect(c.budgetBytes()).toBe(null);
    c.wake();
    expect(c.events("counterpart.budget.unreported").length).toBe(1);
    c.wake(BUDGET_BYTES);
    expect(c.budgetBytes()).toBe(BUDGET_BYTES);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// The full pipeline: one lived session, end to end
// ═══════════════════════════════════════════════════════════════════════════
describe("the full pipeline — wake, live, write, retrieve, credit, sleep, wake", () => {
  test("a fresh store wakes with the honest bootstrap line, not an error", () => {
    const c = brain({ identity: { name: "Mike", aliases: ["mike"] } });
    const woke = c.wake(BUDGET_BYTES);
    expect(woke.ok).toBe(false);
    expect(woke.reason).toBe("absent");
    expect(woke.text).toBe(BOOTSTRAP);
    expect(woke.budgetBytes).toBe(BUDGET_BYTES);
  });

  test("an EMPTY store publishes a floor briefing at its first boundary, and the next wake reads it back", async () => {
    const c = brain();
    c.wake(BUDGET_BYTES);
    const report = await c.sessionEnd({ date: "2026-01-02" });
    expect(report.cycle.observer).toBe(false);
    expect(report.budgetBytes).toBe(BUDGET_BYTES);

    const woke = c.wake(BUDGET_BYTES);
    // Furniture and a sentinel, zero statements — a floor briefing is still a
    // briefing, and it verifies against its own stated byte count.
    expect(woke.ok).toBe(true);
    expect(woke.reason).toBe("delivered");
    expect(woke.sentinel).not.toBe(null);
  });

  test("the whole arc: spans → authored dump → mint → recall → credit → sleep → the next wake carries it", async () => {
    const c = brain({ identity: { name: "Mike", aliases: ["mike"] } });
    seed(c);
    expect(c.wake(BUDGET_BYTES).ok).toBe(false);

    // ── the turn boundary: an appender, microseconds, no model call ──────────
    const captured = c.captureSpans({ session: "s1", scope: "proj", turns: TURNS });
    expect(captured.captured).toBe(true);
    expect(captured.spans.length).toBeGreaterThan(0);
    expect(captured.cursorAfter).toBe(TURNS.length);

    // ── the experiencer writes its own memory, with a feeling it may claim ──
    const deposit = await c.submitSessionEnd(
      {
        content:
          "The storage split keeps canonical prose in markdown, operational state in one small database, and a rebuildable cache nobody backs up.",
        kind: "fact",
        title: "storage split",
        claimed: 0.8,
        salience: { relevance: 0.8, emotional: 0.6, predictive: 0.7 },
        feeling: { feeling: "relief", quote: "", subject: "self" },
      },
      { session: "s1", scope: "proj" },
    );
    expect(deposit.deposited).toBe(true);
    expect(deposit.reason).toBe("minted");
    const memoryId = deposit.memoryId as string;
    expect(memoryId.length).toBeGreaterThan(0);
    // The ENGINE claimed coverage, so the sweep will not re-encode these spans.
    expect(deposit.covers.length).toBeGreaterThan(0);
    // The emotion exemption reached the battery: a self-authored feeling with no
    // quote survives, where an ordinary one would come back `quote-missing`.
    expect(c.store.readProse(memoryId).meta["feeling"]).toBe("relief");
    // The author's floor was clamped AT the minting seam, and the lift is on record.
    expect(deposit.mint?.lifted).toBe(true);
    expect(c.events("salience.lifted").length).toBe(1);

    // ── the next turn: recall composes all three borrowed channels ───────────
    const turn = c.recallForTurn(
      { sessionId: "s2", text: "remind me how the storage split works" },
      { at: "2026-01-02" },
    );
    const reached = [...turn.decision.surfaced, ...turn.decision.footnotes];
    expect(reached).toContain(memoryId);

    // ── the reply used it: the credit reaches physics through the store seam ─
    // Nothing credits on its birth day (§5.5) — the day has to turn first, which
    // is what the active-day clock is for.
    c.store.advanceClock("2026-01-02");
    const before = c.store.physicsOf(memoryId).uses;
    const credit = c.resolveUse("s2", memoryId, "referenced");
    expect(credit.credited).toBe(true);
    expect(c.store.physicsOf(memoryId).uses).toBeGreaterThan(before);

    // ── every session-ending path is a boundary ─────────────────────────────
    const record = c.boundary({ session: "s1", scope: "proj", kind: "stop" });
    expect(record.askRaised).toBe(true);

    // ── sleep: the cycle's LAST content write is the briefing ────────────────
    const report = await c.sessionEnd({ date: "2026-01-03", at: "2026-01-03" });
    const briefing = report.cycle.phases.find((p) => p.phase === "briefing");
    expect(briefing?.status).toBe("ran");

    // ── and the next wake carries what the session learned ───────────────────
    // In the directory it was learned in: an unmarked fact written in "proj"
    // is that directory's work, delivered there (lane 8, 2026-10-01).
    const woke = c.wake(BUDGET_BYTES, { date: "2026-01-03" }, { scope: "proj" });
    expect(woke.ok).toBe(true);
    expect(woke.text).toContain("storage split");
  });

  test("a session-end dump that declares `updates:` reaches canonical prose as a RESOLVED id", async () => {
    const c = brain();
    c.wake(BUDGET_BYTES);
    c.captureSpans({ session: "s1", scope: "proj", turns: TURNS });

    const first = await c.submitSessionEnd(
      {
        content: "Backups cover canonical prose and the operational database, and deliberately skip the cache.",
        kind: "fact",
      },
      { session: "s1", scope: "proj" },
    );
    const originalId = first.memoryId as string;

    const second = await c.submitSessionEnd(
      {
        content:
          "Backups cover canonical prose, the operational database and the span buffer; the cache is still skipped because it rebuilds.",
        kind: "fact",
        updates: originalId,
      },
      { session: "s1", scope: "proj" },
    );
    expect(second.deposited).toBe(true);
    // The RESOLVED id, never the declared string — and only when it resolved.
    expect(second.mint?.updates).toBe(originalId);
    expect(c.store.readProse(second.memoryId as string).meta["updates"]).toBe(originalId);
  });

  test("a dangling `updates:` declaration writes no key — a bad address is not a merge exclusion", async () => {
    const c = brain();
    c.captureSpans({ session: "s1", scope: "proj", turns: TURNS });
    const out = await c.submitSessionEnd(
      {
        content: "The span buffer holds lived experience until judgment can happen later, without the host waiting.",
        kind: "fact",
        updates: "mem_deadbeefdead",
      },
      { session: "s1", scope: "proj" },
    );
    expect(out.deposited).toBe(true);
    expect(out.mint?.updates).toBe(null);
    expect(c.store.readProse(out.memoryId as string).meta["updates"]).toBeUndefined();
  });

  test("`updates:` naming a REMOVED memory stores the new one unlinked, with the update reported as not landing", async () => {
    const c = brain();
    const gone = (
      await c.submitJot({ content: "The garden shed key hangs on the second hook by the door.", kind: "fact" }, { session: "s1", scope: "proj" })
    ).memoryId as string;
    c.store.appendRemovalRecord({ memoryId: gone, stage: "requested", actor: "owner", reason: "test" });
    c.store.appendRemovalRecord({ memoryId: gone, stage: "dark", actor: "owner", reason: "test" });
    const out = await c.submitJot(
      { content: "The garden shed key moved to the drawer under the hall table.", kind: "fact", updates: gone },
      { session: "s1", scope: "proj" },
    );
    expect(out.deposited).toBe(true);
    expect(out.mint?.updates).toBe(null);
    expect(out.mint?.claim ?? null).toBe(null);
    expect(out.proposal?.updates?.resolved ?? null).toBe(null);
    const row = c.store.readProse(out.memoryId as string);
    expect(row.meta["updates"]).toBeUndefined();
    expect(row.body).toContain("drawer under the hall table");
  });

  test("a jot is a deposit too, and the battery still refuses a credential in it", async () => {
    const c = brain();
    const ok = await c.submitJot(
      { content: "Bun lives at a non-default path here, so every script names it explicitly.", kind: "fact" },
      { session: "s1", scope: "proj" },
    );
    expect(ok.deposited).toBe(true);

    const refused = await c.submitJot(
      { content: "The deploy key AKIAIOSFODNN7EXAMPLE is the one to rotate.", kind: "fact", title: "AKIAIOSFODNN7EXAMPLE" },
      { session: "s1", scope: "proj" },
    );
    // A credential in a HANDLE refuses the whole operation (the ops rule).
    expect(refused.deposited).toBe(false);
    expect(refused.reason).toBe("gate-rejected");
  });

  test("the briefing follows the HOST's ceiling, and refuses outright when none was reported", async () => {
    const c = brain();
    seed(c);
    c.wake(BUDGET_BYTES);
    c.captureSpans({ session: "s1", scope: "proj", turns: TURNS });
    await c.submitSessionEnd(
      {
        content: "The storage split keeps canonical prose in markdown files, which any editor can read.",
        kind: "fact",
        salience: { relevance: 0.9, emotional: 0.7, predictive: 0.8 },
      },
      { session: "s1", scope: "proj" },
    );
    await c.sessionEnd({ date: "2026-01-02" });
    const roomy = c.wake(BUDGET_BYTES).bytes;
    // The lanes have real content in them, so a smaller ceiling has to trim.
    expect(roomy).toBeGreaterThan(SMALL_BUDGET_BYTES);

    await c.sessionEnd({ date: "2026-01-03", budgetBytes: SMALL_BUDGET_BYTES });
    const cramped = c.wake(SMALL_BUDGET_BYTES).bytes;
    expect(roomy).toBeGreaterThan(0);
    expect(cramped).toBeLessThan(roomy);

    // A brain that was never told a ceiling refuses to render one, loudly.
    const blind = brain({ dir });
    const report = await blind.sessionEnd({ date: "2026-01-04" });
    expect(blind.events("briefing.no-budget").length).toBeGreaterThan(0);
    expect(report.budgetBytes).toBe(null);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// The seams, reached through the root rather than assembled by the caller
// ═══════════════════════════════════════════════════════════════════════════
describe("the root binds the seams a caller would otherwise have to remember", () => {
  test("episodes route through the REAL battery — self's refusing default is unreachable here", () => {
    const c = brain();
    c.episodeAsk("s1", { turns: 12, bytes: 9_000 });
    c.appendEpisode("s1", "We shipped the composition root and it held together all day.");
    const out = c.ingestEpisode({ sessionId: "s1" });
    expect(out.ingested).toBe(true);
    expect(out.gate).toBe(null);
  });

  test("THE BOUNDARY INGESTS THE JOURNAL — the scheduled reconciler §5 G12 asks for", async () => {
    // Measured 2026-09-04: `ingestEpisode` had no caller outside its own tests,
    // so an episode was a file that never became a memory. "Every derived
    // surface owes a scheduled reconciler — a script the owner runs
    // occasionally is not one", and every identity surface owes an answer to
    // *which door reaches this?* This is the door: the boundary.
    const c = brain();
    c.episodeAsk("s1", { turns: 12, bytes: 9_000 });
    const written = c.appendEpisode("s1", "The day I found the door that was never built.");
    expect(written.appended).toBe(true);

    const report = await c.sessionEnd({ date: "2026-01-02" });
    expect(report.episodes.considered).toBe(1);
    expect(report.episodes.ingested).toBe(1);
    const minted = c.store
      .list({ type: "memory", archived: false })
      .map((id) => c.store.readProse(id))
      .filter((d) => d.meta["episodeId"] === written.episodeId);
    expect(minted.length).toBe(1);
    // Ordinary self-kind memory, not an "episode" kind (§13 G6).
    expect(c.store.physicsOf(c.store.list({ type: "memory", archived: false })[0] ?? "").kind).toBe("self");

    // The SECOND boundary ingests nothing new, and does not scan for it either:
    // the skip is a state read plus a hash.
    const again = await c.sessionEnd({ date: "2026-01-03" });
    expect(again.episodes.ingested).toBe(0);
    expect(again.episodes.skipped).toBe(1);

    // A chapter appended AFTER the first boundary gets its OWN summary at the
    // next one (2026-10-15): the first chapter's stays as it was — nothing
    // regrows, nothing is archived.
    c.episodeAsk("s1", { turns: 40, bytes: 40_000 });
    c.appendEpisode("s1", "And the evening, which is the half that mattered.");
    const grown = await c.sessionEnd({ date: "2026-01-04" });
    expect(grown.episodes.regrown).toBe(0);
    expect(grown.episodes.ingested).toBe(1);
    const live = c.store
      .list({ type: "memory", archived: false })
      .map((id) => c.store.readProse(id))
      .filter((d) => d.meta["episodeId"] === written.episodeId);
    expect(live.length).toBe(2);
    expect(live.map((d) => d.meta["chapter"]).sort()).toEqual([1, 2]);
    expect(live.find((d) => d.meta["chapter"] === 2)?.body).toContain("the half that mattered");
    expect(live.find((d) => d.meta["chapter"] === 1)?.body.includes("the half that mattered")).toBe(false);
  });

  test("a credential in an episode body is REDACTED, and the redacted text is what lands", () => {
    const c = brain();
    c.episodeAsk("s1", { turns: 12, bytes: 9_000 });
    c.appendEpisode("s1", "I rotated the deploy key AKIAIOSFODNN7EXAMPLE and the relief was real.");
    const out = c.ingestEpisode({ sessionId: "s1" });
    expect(out.ingested).toBe(true);
    const body = c.store.readProse(out.memoryId as string).body;
    expect(body.includes("AKIAIOSFODNN7EXAMPLE")).toBe(false);
    expect(body.includes("relief")).toBe(true);
  });

  test("a supersede retargets the edge graph, so a successor is not born cold (SEAMS E)", () => {
    const c = brain();
    const entityId = c.schemas.mention({
      name: "Ada",
      kind: "person",
      source: "Ada prefers async review",
      chunkRef: "c1",
      day: 0,
    }).id as string;
    const beliefId = c.schemas.addBelief({
      // Lane C: a born belief starts weak; the strength this test needs is a migrated one's.
      birthRoute: "migrated",
      channel: "migrated",
      entityId,
      statement: "Ada prefers async review",
      day: 0,
      dimensions: { relevance: 0.6, emotional: 0.6, predictive: 0.6 },
    }).id as string;
    const neighbour = c.store.put({
      type: "memory",
      kind: "fact",
      body: "The review rota is posted on Mondays in the team channel.",
      physics: { birthDay: 0, lastUsedDay: 0 },
    });
    for (let i = 0; i < 4; i += 1) {
      c.associate.coactivate([
        { id: beliefId, tier: "referenced" },
        { id: neighbour, tier: "referenced" },
      ]);
      c.associate.flush();
    }

    let successorId: string | null = null;
    for (const day of [1, 2, 3]) {
      const challengerId = c.store.put({
        type: "memory",
        kind: "person",
        body: "Ada asked for a live walkthrough instead",
        salience: { novelty: null, relevance: 0.45, emotional: 0.45, predictive: 0.45 },
        physics: { birthDay: day, lastUsedDay: day },
      });
      successorId = c.schemas.challengeBelief({ updates: beliefId, challengerId, day }).successorId;
      if (successorId !== null) break;
    }
    expect(successorId).not.toBe(null);
    expect(c.associate.linked(successorId as string, neighbour)).toBe(true);
  });

  test("an ambiguous handle trains nothing, all the way through resolveUse (SEAMS C)", () => {
    const c = brain();
    for (const body of [
      "The garage door opener needs a new battery soon.",
      "Rebasing keeps the history readable for reviewers.",
      "The library closes early on Sundays now.",
      "The kitchen tap drips when the pressure is high.",
      "The bus route changed and adds ten minutes.",
      "Planted three tomato seedlings in the planter.",
    ]) {
      c.store.put({ type: "memory", kind: "fact", body });
    }
    // What the turn reaches through the handle alone. The cards themselves are
    // no longer recall candidates (2026-10-11, Group 3 part D), so a memory
    // saying the handle is.
    c.store.put({ type: "memory", kind: "fact", body: "Robin climbs; Robin belays Robin.", salience: { claimed: 0.8 } });
    // Two births that each claimed one handle, as the births race left them on
    // a store before 2026-10-21 (a birth now asks again under the write lock,
    // so the second is written directly); the next open reads both.
    c.schemas.mention({
      name: "Robin Fielding",
      kind: "person",
      source: "Robin Fielding runs the Tuesday climbing session",
      chunkRef: "c1",
      day: 0,
      aliases: ["Robin"],
    });
    c.store.put({
      type: "schema",
      kind: "person",
      title: "Robin Chen",
      body: "Robin Chen handles the quarterly invoices",
      meta: { role: "entity", name: "Robin Chen", aliases: ["Robin"] },
    });

    const fresh = brain();
    const out = fresh.recallForTurn({ sessionId: "s1", text: "robin robin robin" });
    const reached = [...out.decision.surfaced, ...out.decision.footnotes];
    expect(out.decision.ambiguousCueCount).toBe(1);
    fresh.store.advanceClock("2026-08-26");
    const credit = fresh.resolveUse("s1", reached[0] ?? "", "referenced");
    expect(credit.credited).toBe(false);
    expect(credit.reason).toBe("ambiguous-handle-trains-nothing");
  });

  test("resolveUses credits each use and buffers the co-activation the boundary flushes", async () => {
    const c = brain();
    const a = c.store.put({
      type: "memory",
      kind: "fact",
      body: "The operational database is canonical, transactional, and small on purpose.",
      salience: { novelty: null, relevance: 0.7, emotional: 0.4, predictive: 0.6 },
      physics: { birthDay: 0, lastUsedDay: 0 },
    });
    const b = c.store.put({
      type: "memory",
      kind: "fact",
      body: "The cache is never backed up because losing it costs a re-index and nothing else.",
      salience: { novelty: null, relevance: 0.7, emotional: 0.4, predictive: 0.6 },
      physics: { birthDay: 0, lastUsedDay: 0 },
    });
    c.store.advanceClock("2026-08-26");
    c.recallForTurn({ sessionId: "s1", text: "the operational database and the cache" });

    const results = c.resolveUses("s1", [
      { memoryId: a, tier: "referenced" },
      { memoryId: b, tier: "referenced" },
    ]);
    expect(results.every((r) => r.credited)).toBe(true);
    expect(c.associate.pendingDeltas().length).toBeGreaterThan(0);

    await c.sessionEnd({ date: "2026-08-27", budgetBytes: BUDGET_BYTES });
    expect(c.associate.pendingDeltas()).toEqual([]);
    expect(c.associate.linked(a, b)).toBe(true);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// Co-activation crosses the process line ON DISK — the split that made learned
// association a no-op for the whole parallel run, and the lock it must not take
// ═══════════════════════════════════════════════════════════════════════════
describe("co-activation crosses the process line on disk", () => {
  /** N memories a credit pass can address by id. Bodies are unique across the
   *  whole suite — an identical body is an identical content hash, and two
   *  fixtures that quietly become one id make a pair that cannot be linked. */
  let minted = 0;
  function memories(c: Counterpart, n: number): string[] {
    const ids: string[] = [];
    for (let i = 0; i < n; i += 1) {
      minted += 1;
      ids.push(
        c.store.put({
          type: "memory",
          kind: "fact",
          body: `Association fixture number ${minted}: a fact with enough body to be an ordinary memory and nothing more.`,
          salience: { novelty: null, relevance: 0.7, emotional: 0.4, predictive: 0.6 },
          physics: { birthDay: 0, lastUsedDay: 0 },
        }),
      );
    }
    return ids;
  }

  /** The one row an apply leaves, or `undefined` if it left none. */
  function flushRow(c: Counterpart): Record<string, unknown> | undefined {
    const rows = c.store.eventLog({ name: "associate.flush" });
    const last = rows[rows.length - 1];
    return last === undefined ? undefined : (JSON.parse(last.payload ?? "{}") as Record<string, unknown>);
  }

  /** The pending file's lines, parsed. The hook's whole durable output. */
  function pending(): Record<string, unknown>[] {
    if (!existsSync(pendingPath(dir))) return [];
    return readFileSync(pendingPath(dir), "utf8")
      .split("\n")
      .filter((l) => l.trim().length > 0)
      .map((l) => JSON.parse(l) as Record<string, unknown>);
  }

  function claimFiles(): string[] {
    return existsSync(claimsDir(dir)) ? readdirSync(claimsDir(dir)) : [];
  }

  /** The credit pass's association half, called as `creditReferences` calls it.
   *  Reached directly where a test has to TIME it, or hold a lock across it. */
  function creditPass(c: Counterpart, ids: readonly string[], day: number): void {
    (
      c as unknown as {
        publishCoactivation: (m: readonly { id: string; tier: string }[], day: number) => void;
      }
    ).publishCoactivation(
      ids.map((id) => ({ id, tier: "referenced" })),
      day,
    );
  }

  /** A second connection holding the write lock, as the detached worker does. */
  function holdWriteLock(): { release: () => void } {
    const other = new Database(join(dir, "counterparts.sqlite"));
    other.exec("PRAGMA busy_timeout = 0");
    other.exec("BEGIN IMMEDIATE");
    other.exec("CREATE TABLE IF NOT EXISTS lock_probe (x INTEGER)");
    other.exec("INSERT INTO lock_probe VALUES (1)");
    return {
      release: () => {
        other.exec("ROLLBACK");
        other.close();
      },
    };
  }

  test("THE SHAPE OF THE BUG: a pass credits, its process dies, the WORKER writes the edges", async () => {
    const first = brain();
    const [a, b] = memories(first, 2) as [string, string];
    first.store.advanceClock("2026-08-26");
    const today = first.store.livedDay();

    const summary = first.creditReferences("s1", { assistantTurns: [], expansions: [a, b] });
    expect(summary.credited).toBe(2);
    // Nothing is in the graph yet, and nothing is in the log: the hook wrote a
    // FILE, and took no database lock to do it.
    expect(first.store.edgesFrom(a)).toEqual([]);
    expect(first.store.eventLog({ name: "associate.flush" })).toEqual([]);
    expect(pending().length).toBe(1);
    // The hook exits. Everything in the delta buffer dies with it; the file does not.
    first.close();

    const worker = brain();
    const report = await worker.sessionEnd({ date: "2026-08-26", budgetBytes: BUDGET_BYTES });

    expect(report.carried?.reason).toBe("flushed");
    expect(worker.associate.linked(a, b)).toBe(true);
    expect(worker.store.edgesFrom(a).find((e) => e.dst === b)?.last_day).toBe(today);
    expect(worker.store.edgesFrom(b).find((e) => e.dst === a)?.last_day).toBe(today);
    // The claim is gone, and so is the pending file it was made from.
    expect(claimFiles()).toEqual([]);
    expect(pending()).toEqual([]);
  });

  test("the apply leaves ONE row: counts, reasons, and the memories it wired, bounded", () => {
    const c = brain();
    const [a, b, d] = memories(c, 3) as [string, string, string];
    c.store.advanceClock("2026-08-26");

    c.creditReferences("s1", { assistantTurns: [], expansions: [a, b, d] });
    const applied = c.applyPendingAssociations();

    expect(applied.reason).toBe("flushed");
    const row = flushRow(c);
    expect(row?.["reason"]).toBe("flushed");
    expect(row?.["claims"]).toBe(1);
    expect(row?.["passes"]).toBe(1);
    expect(row?.["pairs"]).toBe(3); // three memories, three pairs
    expect(row?.["rows"]).toBe(6); // symmetry is written, not read backwards
    expect(row?.["dropped"]).toBe(0);
    expect(row?.["pendingDropped"]).toBe(0);
    expect(row?.["corrupt"]).toBe(0);
    expect(row?.["stuck"]).toBe(0);
    expect(row?.["day"]).toBe(c.store.livedDay());
    expect(Number(row?.["oldestMs"])).toBeGreaterThanOrEqual(0);
    // Ids, never text (2026-10-11, for the sidebar mod): the memories it wired,
    // once each, at most ROW_IDS_MAX, with their count. The edge rows are still
    // the record of what links to what; the row only names who took part.
    expect([...(row?.["ids"] as string[])].sort()).toEqual([a, b, d].sort());
    expect(row?.["idCount"]).toBe(3);
    // No session was named, so none is written.
    expect(row !== undefined && "session" in row).toBe(false);
  });

  test("links do NOT inherit the once-a-day credit rule: a memory used again later links to a new one", () => {
    const c = brain();
    const [a, b, d] = memories(c, 3) as [string, string, string];
    c.store.advanceClock("2026-08-26");

    // Turn 1: a and b, both credited.
    const first = c.creditReferences("s1", { assistantTurns: [], expansions: [a, b] });
    expect(first.credited).toBe(2);
    // Turn 5, the same lived day: a again (its strength credit is refused — once
    // a day) beside d, which is new.
    const later = c.creditReferences("s1", { assistantTurns: [], expansions: [a, d] });
    expect(later.credited).toBe(1);
    expect(later.refused["already-credited-at-or-above"]).toBe(1);
    expect(later.linkedDespite).toBe(1);
    expect(first.linkedDespite).toBe(0);

    c.applyPendingAssociations();
    expect(c.associate.linked(a, b)).toBe(true);
    // The pair a–d was thought together, and the edge says so.
    expect(c.associate.linked(a, d)).toBe(true);
    // At most once per turn: the a–d pair carries one co-activation, not two.
    expect(c.associate.weightAt(a, d)).toBeCloseTo(c.associate.tunables.HEBB_RATE, 10);
  });

  test("a single-memory pass buffers nothing, writes no file, and leaves no row", () => {
    const c = brain();
    const [a] = memories(c, 1) as [string];
    c.store.advanceClock("2026-08-26");

    const summary = c.creditReferences("s1", { assistantTurns: [], expansions: [a] });

    expect(summary.credited).toBe(1);
    expect(c.store.edgesFrom(a)).toEqual([]);
    expect(pending()).toEqual([]);
    // `too-few-members` is said in process — the pass has nothing to carry, so
    // there is nothing for the worker to write a row about. The in-process
    // event still distinguishes "one memory" from "several, all frozen".
    const said = c.events("counterpart.associate.pending").slice(-1)[0];
    expect(said?.data?.["members"]).toBe(1);
    expect(said?.data?.["eligible"]).toBe(1);
    expect(said?.data?.["pairs"]).toBe(0);
    expect(c.applyPendingAssociations().reason).toBe("nothing-pending");
    expect(c.store.eventLog({ name: "associate.flush" })).toEqual([]);
  });

  test("THE HOOK TAKES NO LOCK: the association step under a HELD write lock", () => {
    const c = brain();
    const [a, b] = memories(c, 2) as [string, string];
    c.store.advanceClock("2026-08-26");
    const day = c.store.livedDay();

    // The detached worker of the previous boundary, holding the write lock —
    // I38's exact scenario. Under #125 this step paid the database's 5 s busy
    // timeout twice (the flush, then the row) and lost the deltas at the end
    // of it.
    const lock = holdWriteLock();
    const started = performance.now();
    creditPass(c, [a, b], day);
    const elapsed = performance.now() - started;
    lock.release();

    // Generous by two orders of magnitude against the 10.6 s the review
    // measured: what is being asserted is that no lock is waited on at all.
    expect(elapsed).toBeLessThan(50);
    // And the deltas are DURABLE, which is the half #125 could not promise: the
    // pass that lost the lock recorded its loss nowhere.
    const lines = pending();
    expect(lines.length).toBe(1);
    expect((lines[0]?.["p"] as unknown[]).length).toBe(1);
    expect(JSON.stringify(lines[0])).toContain(a);
  });

  test("an apply that meets a held lock KEEPS THE CLAIM, and the next run applies it and says how old it was", () => {
    const c = brain();
    const [a, b] = memories(c, 2) as [string, string];
    c.store.advanceClock("2026-08-26");
    c.creditReferences("s1", { assistantTurns: [], expansions: [a, b] });
    expect(pending().length).toBe(1);

    const lock = holdWriteLock();
    const failed = c.applyPendingAssociations();
    lock.release();

    expect(failed.reason).toBe("failed");
    expect(c.store.edgesFrom(a)).toEqual([]);
    // NOTHING IS LOST. The claim is still on disk, with the pass in it.
    expect(claimFiles().length).toBe(1);

    // The next worker run, past the staleness window: it takes the orphan over,
    // applies it, and the row says how long the work waited.
    const later = c.applyPendingAssociations({ now: c.store.now() + 11 * 60_000 });
    expect(later.reason).toBe("flushed");
    expect(later.claims).toBe(1);
    expect(c.associate.linked(a, b)).toBe(true);
    expect(claimFiles()).toEqual([]);
    expect(Number(flushRow(c)?.["oldestMs"])).toBeGreaterThan(10 * 60_000);
  }, 60_000);

  test("a claim held by a LIVE run cannot be stolen inside the window, however old its deltas are", () => {
    // Second adversarial review, 2026-09-17: `renameSync` keeps the pending
    // file's mtime, so a claim taken during a quiet stretch looked hours old
    // the moment it was made, and a second worker took it from a live one and
    // applied the same deltas twice. The claim is now touched when taken.
    const c = brain();
    const [a, b] = memories(c, 2) as [string, string];
    c.store.advanceClock("2026-08-26");
    c.creditReferences("s1", { assistantTurns: [], expansions: [a, b] });
    // The deltas were appended an hour ago (a quiet stretch before the boundary).
    const old = new Date(c.store.now() - 60 * 60_000);
    utimesSync(pendingPath(dir), old, old);

    // Run 1 claims but cannot apply (the lock is held) — it is still "live".
    const lock = holdWriteLock();
    expect(c.applyPendingAssociations().reason).toBe("failed");
    lock.release();
    expect(claimFiles().length).toBe(1);

    // Run 2, one minute later: the claim is one minute old, not an hour, so it
    // is NOT taken over.
    const soon = c.applyPendingAssociations({ now: c.store.now() + 60_000 });
    expect(soon.claims).toBe(0);
    expect(c.associate.linked(a, b)).toBe(false);
    expect(claimFiles().length).toBe(1);

    // Past the window it is carried in exactly once.
    const later = c.applyPendingAssociations({ now: c.store.now() + 11 * 60_000 });
    expect(later.claims).toBe(1);
    expect(c.associate.linked(a, b)).toBe(true);
    expect(claimFiles()).toEqual([]);
    // The window outlives the worker's watchdog, so a live worker's claim is
    // never stealable and a killed worker's claim is picked up afterwards.
    expect(PENDING_STALE_CLAIM_MS).toBeGreaterThan(CLAUDE_CODE_TUNABLES.WATCHDOG_MS);
  }, 60_000);

  test("two hook PROCESSES appending at once lose nothing", async () => {
    // Two instances in one process would prove nothing: the property is about
    // `O_APPEND` and two kernels-eye writers, so these are real children.
    const child = join(dir, "append-child.ts");
    const module = fileURLToPath(new URL("../src/core/associate/pending.ts", import.meta.url));
    writeFileSync(
      child,
      [
        `import { appendPendingDeltas } from ${JSON.stringify(module)};`,
        `const [store, tag] = process.argv.slice(2) as [string, string];`,
        `for (let i = 0; i < 150; i += 1) {`,
        `  appendPendingDeltas(store, [{ a: tag + "-" + String(i), b: "partner", delta: 0.01 }], { day: 7, at: Date.now() });`,
        `}`,
      ].join("\n"),
      "utf8",
    );
    const tags = ["alpha", "beta", "gamma", "delta"];
    const kids = tags.map((tag) =>
      // The runtime running this test, by path — not whatever `bun` a PATH
      // resolves to on somebody else's machine.
      Bun.spawn([process.execPath, child, dir, tag], { stdout: "pipe", stderr: "pipe" }),
    );
    const codes = await Promise.all(kids.map((k) => k.exited));
    expect(codes).toEqual([0, 0, 0, 0]);

    const lines = pending();
    expect(lines.length).toBe(tags.length * 150);
    // Every line is whole — an interleaved write would show up as a line that
    // will not parse, and `pending()` parses all of them.
    for (const tag of tags) {
      expect(lines.filter((l) => JSON.stringify(l).includes(`"${tag}-`)).length).toBe(150);
    }
  }, 60_000);

  test("a claim a dead run left behind is carried in once it goes stale", () => {
    const c = brain();
    const [a, b] = memories(c, 2) as [string, string];
    c.store.advanceClock("2026-08-26");
    // A run that claimed and died: the file sits in `claims/` with nobody
    // coming back for it.
    mkdirSync(claimsDir(dir), { recursive: true });
    const orphan = join(claimsDir(dir), "apc_deadrun.jsonl");
    const at = c.store.now() - 60 * 60_000;
    writeFileSync(
      orphan,
      `${JSON.stringify({ at, day: c.store.livedDay(), p: [[a, b, 0.05]] })}\n`,
      "utf8",
    );
    const stale = new Date(at);
    utimesSync(orphan, stale, stale);

    const applied = c.applyPendingAssociations();

    expect(applied.reason).toBe("flushed");
    expect(applied.claims).toBe(1);
    expect(c.associate.linked(a, b)).toBe(true);
    expect(claimFiles()).toEqual([]);
    expect(Number(flushRow(c)?.["oldestMs"])).toBeGreaterThan(30 * 60_000);
  });

  test("an observer writes no file, claims nothing, and leaves no row", () => {
    const writer = brain();
    const [a, b] = memories(writer, 2) as [string, string];
    writer.store.advanceClock("2026-08-26");
    const day = writer.store.livedDay();
    writer.close();

    const watcher = brain({ observer: true });
    const summary = watcher.creditReferences("s1", { assistantTurns: [], expansions: [a, b] });
    // The stand-down is upstream of the graph: `resolveUse` credits nothing
    // under an observer, so there is no credited set to carry in the first
    // place. Reached directly too, because the file is the new thing to refuse.
    expect(summary.credited).toBe(0);
    creditPass(watcher, [a, b], day);
    expect(watcher.applyPendingAssociations().reason).toBe("observer");

    expect(existsSync(associationDir(dir))).toBe(false);
    expect(watcher.associate.pendingDeltas()).toEqual([]);
    expect(watcher.store.edgesFrom(a)).toEqual([]);
    expect(watcher.store.eventLog({ name: "associate.flush" })).toEqual([]);
  });

  test("the pending file is CAPPED, and what the cap dropped is counted in the next row", () => {
    const c = brain();
    const [a, b] = memories(c, 2) as [string, string];
    c.store.advanceClock("2026-08-26");
    // A worker that never ran: the file is already at its ceiling. The lines
    // are well-formed and carry no pairs, so what is being measured is the cap
    // and not the parse.
    mkdirSync(associationDir(dir), { recursive: true });
    const filler = `${JSON.stringify({ at: 1, day: 1, p: [] })}\n`;
    writeFileSync(
      pendingPath(dir),
      filler.repeat(Math.ceil(PENDING_MAX_BYTES / filler.length)),
      "utf8",
    );

    c.creditReferences("s1", { assistantTurns: [], expansions: [a, b] });

    // The newest pass is dropped rather than the oldest rewritten — a rewrite
    // races every hook appending to the file — and the drop is a LINE, so it
    // outlives the process that made it.
    const said = c.events("counterpart.associate.pending").slice(-1)[0];
    expect(said?.data?.["written"]).toBe(0);
    expect(said?.data?.["dropped"]).toBe(1);
    expect(c.store.edgesFrom(a)).toEqual([]);

    const applied = c.applyPendingAssociations();
    expect(applied.pendingDropped).toBe(1);
    expect(flushRow(c)?.["pendingDropped"]).toBe(1);
    expect(flushRow(c)?.["reason"]).toBe("nothing-buffered");
  });

  test("the store OPENS with a pending file and a claim present (§5 G11)", () => {
    const c = brain();
    const [a, b] = memories(c, 2) as [string, string];
    c.store.advanceClock("2026-08-26");
    c.creditReferences("s1", { assistantTurns: [], expansions: [a, b] });
    mkdirSync(claimsDir(dir), { recursive: true });
    writeFileSync(join(claimsDir(dir), "apc_leftover.jsonl"), "", "utf8");
    c.close();

    // The layout is classified through `sessions/`, which is why the file lives
    // inside it: `assertLayout()` runs in the store's CONSTRUCTOR, so a
    // top-level name would stop every store opened by code that predates it —
    // and after a deploy, the MCP servers of running sessions are that code.
    const next = brain();
    expect(() => next.store.assertLayout()).not.toThrow();
    expect(next.store.backupSet()).not.toContain("association");
    expect(existsSync(pendingPath(dir))).toBe(true);
  });

  test("a single-process caller still buffers and flushes directly", () => {
    const c = brain();
    const [a, b] = memories(c, 2) as [string, string];
    c.store.advanceClock("2026-08-26");
    const day = c.store.livedDay();

    // The demo seeder and the replay driver: `coactivate` then `flush`, in one
    // process, with no file in between.
    c.associate.coactivate([
      { id: a, tier: "referenced" },
      { id: b, tier: "referenced" },
    ]);
    const report = c.associate.flush(day);

    expect(report.reason).toBe("flushed");
    expect(report.rows).toBe(2);
    expect(c.associate.linked(a, b)).toBe(true);
    expect(existsSync(pendingPath(dir))).toBe(false);
  });

  test("an apply whose publish fails costs the links, not the credit — and keeps them on disk", () => {
    const c = brain();
    const [a, b] = memories(c, 2) as [string, string];
    c.store.advanceClock("2026-08-26");
    const summary = c.creditReferences("s1", { assistantTurns: [], expansions: [a, b] });

    // The hook's half already landed: the credit is physics', and the deltas
    // are on disk.
    expect(summary.reason).toBe("credited");
    expect(c.store.physicsOf(a).uses).toBe(1);

    const store = c.store as unknown as { linkMany: (rows: readonly unknown[]) => void };
    store.linkMany = () => {
      throw new Error("box 2 is unavailable");
    };
    const applied = c.applyPendingAssociations();

    expect(applied.reason).toBe("failed");
    expect(flushRow(c)?.["error"]).toBe("Error");
    expect(Number(flushRow(c)?.["dropped"])).toBeGreaterThan(0);
    // Not restored to the in-process buffer — bounded loss is the chosen
    // direction there (contract G4) — but the CLAIM is still on disk, which is
    // what makes the loss a retry rather than a loss.
    expect(c.associate.pendingDeltas()).toEqual([]);
    expect(claimFiles().length).toBe(1);
  });

  test("what the pass costs a Stop, and the eviction path the worker pays for", () => {
    const c = brain();
    const ids = memories(c, 10);
    c.store.advanceClock("2026-08-26");

    const started = performance.now();
    const summary = c.creditReferences("s1", { assistantTurns: [], expansions: ids });
    const elapsed = performance.now() - started;

    expect(summary.credited).toBe(10);
    // 10 choose 2, written as lines and nothing else.
    expect(pending().reduce((n, l) => n + (l["p"] as unknown[]).length, 0)).toBe(45);
    // A budget, not a benchmark: this runs inside a Stop hook, which shares
    // 1.5 s with every other hook on that event. Loose enough not to flake on
    // a loaded machine, tight enough to catch an order-of-magnitude change.
    expect(elapsed).toBeLessThan(750);
    expect(c.applyPendingAssociations().rows).toBe(90);

    // THE EVICTION PATH, on the same store: a node already past its live-edge
    // cap takes one more partner, so the plan has to evict as well as write.
    // A NEW DAY, because physics credits a memory once per lived day and a hub
    // that cannot be credited again cannot be co-activated again either.
    c.store.advanceClock("2026-08-27");
    const hub = ids[0] as string;
    const spokes = memories(c, ASSOCIATE.MAX_EDGES_PER_NODE);
    c.store.linkMany(
      spokes.map((dst) => ({ src: hub, dst, weight: 0.5, day: c.store.livedDay() })),
    );
    const newcomer = (memories(c, 1) as [string])[0];
    const evictStarted = performance.now();
    c.creditReferences("s2", { assistantTurns: [], expansions: [hub, newcomer] });
    const evictElapsed = performance.now() - evictStarted;
    c.applyPendingAssociations();

    expect((flushRow(c)?.["evicted"] as number) > 0).toBe(true);
    expect(evictElapsed).toBeLessThan(750);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// The per-turn surfacing decision, PERSISTED — §17.3's richest comparison
// surface, taken out of the in-process ring (replay INTERFACE-GAPS §7)
// ═══════════════════════════════════════════════════════════════════════════
describe("the surfacing decision is DURABLE — one row per turn, content-by-reference", () => {
  /** Planted in the memory body. A log containing it is a log carrying content. */
  const BODY_MARKER = "ZQDECISIONBODYMARKER";
  /** Planted in the turn text. A cue token is a word the user typed (§5 G14). */
  const CUE_MARKER = "zqdecisioncuemarker";

  const CUE_TURN = "the rotary compost tumbler jammed again";

  /** A store with a life in it, plus one memory the turn below actually reaches. */
  function surfaceable(c: Counterpart): string {
    seed(c);
    return c.store.put({
      type: "memory",
      kind: "skill",
      title: "Compost tumbler",
      body: `The rotary compost tumbler jammed after the winter freeze. ${BODY_MARKER}`,
      salience: { novelty: null, relevance: 0.8, emotional: 0.5, predictive: 0.6 },
      physics: { birthDay: 0, lastUsedDay: 0 },
    });
  }

  function rows(
    c: Counterpart,
  ): { day: number; ref: string | null; payload: Record<string, unknown> }[] {
    return c.store
      .eventLog({ name: "recall.decision", limit: 100 })
      .map((row) => ({
        day: row.day,
        ref: row.ref,
        payload: JSON.parse(row.payload ?? "{}") as Record<string, unknown>,
      }));
  }

  test("two turns leave two rows, and each row's key set IS the exported surface set", () => {
    const c = brain();
    surfaceable(c);
    c.recallForTurn({ sessionId: "s1", text: CUE_TURN }, { at: "2026-01-02" });
    // A QUIET turn is a decision too: recording only the loud ones would grade
    // surfacing by the turns that surfaced.
    c.recallForTurn(
      { sessionId: "s1", text: "what time does the tram to the airport leave" },
      { at: "2026-01-02" },
    );

    const log = rows(c);
    expect(log.length).toBe(2);
    for (const row of log) {
      // The field NAMES are the schema `tools/parallel` hashes (§5 G12): a record
      // that grew or lost a field is a different surface set and must say so.
      // Plus `build`, the store's stamp on every payload (2026-10-22): provenance, not the surface set.
      // Less `arms`/`armsWould`: written only on a store that opted into session arms (`recall/arms.ts`).
      expect(Object.keys(row.payload)).toEqual([...surfaceSetFields().filter((f) => f !== "arms" && f !== "armsWould" && f !== "lt3d" && f !== "lt3p"), "build"]);
      expect(row.ref).toBe("s1");
      expect(row.payload["session"]).toBe("s1");
      expect(row.payload["date"]).toBe("2026-01-02");
      expect(row.payload["observer"]).toBe(false);
      expect(row.payload["aborted"]).toBe(false);
      expect(typeof row.payload["reason"]).toBe("string");
    }
    expect(log[0]?.payload["turn"]).toBe(1);
    expect(log[1]?.payload["turn"]).toBe(2);
  });

  test("the ids and the salience numbers in the row are the decision's own", () => {
    const c = brain();
    const id = surfaceable(c);
    const out = c.recallForTurn({ sessionId: "s1", text: CUE_TURN });
    const reached = [...out.decision.surfaced, ...out.decision.footnotes];
    expect(reached).toContain(id);

    const payload = rows(c)[0]?.payload ?? {};
    const surfaced = payload["surfaced"] as { id: string; sal: number | null }[];
    const footnotes = payload["footnotes"] as { id: string; sal: number | null }[];
    expect(surfaced.map((r) => r.id)).toEqual(out.decision.surfaced);
    expect(footnotes.map((r) => r.id)).toEqual(out.decision.footnotes);
    expect(payload["surfacedCount"]).toBe(out.decision.surfaced.length);
    expect(payload["footnoteCount"]).toBe(out.decision.footnotes.length);
    expect(payload["bytes"]).toBe(out.decision.bytes);
    expect(payload["budgetBytes"]).toBe(out.decision.budgetBytes);
    expect(payload["reason"]).toBe(out.decision.reason);
    expect(payload["affectFlag"]).toBe(out.decision.affectFlag);
    expect(payload["affectReason"]).toBe(out.decision.affectReason);
    // Whether a sentinel was RENDERED — never the sentinel's own text.
    expect(payload["sentinelRendered"]).toBe(out.decision.sentinel !== null);
    expect(payload["elapsedMs"]).toBe(out.decision.elapsedMs);
    // The salience is the gate's own number, copied, not re-derived here.
    const row = [...surfaced, ...footnotes].find((r) => r.id === id);
    expect(row?.sal).toBe(out.decision.verdicts.find((v) => v.id === id)?.sal ?? null);
  });

  test("NO memory body and NO cue text reaches the durable log, anywhere", () => {
    const c = brain();
    surfaceable(c);
    const out = c.recallForTurn({ sessionId: "s1", text: `${CUE_MARKER} ${CUE_TURN}` });
    // Not vacuous: something was actually reached, and a row was actually written.
    expect([...out.decision.surfaced, ...out.decision.footnotes].length).toBeGreaterThan(0);
    expect(rows(c).length).toBe(1);

    const whole = JSON.stringify(c.store.eventLog({ limit: 1000 }));
    expect(whole).not.toContain(BODY_MARKER);
    expect(whole).not.toContain(CUE_MARKER);
  });

  test("under observer NO row is written, and the stand-down is counted", () => {
    const writable = brain();
    surfaceable(writable);
    // One ordinary turn first, so "the count did not move" is a count that had
    // somewhere to move FROM.
    writable.recallForTurn({ sessionId: "s1", text: CUE_TURN });
    writable.close();

    const probe = brain({ observer: true });
    const before = probe.store.eventLog({ name: "recall.decision", limit: 100 }).length;
    expect(before).toBe(1);
    const out = probe.recallForTurn({ sessionId: "s2", text: CUE_TURN });
    // An instrument still SEES — it just leaves no trace at the store seam.
    expect(out.decision.observer).toBe(true);
    expect(probe.store.eventLog({ name: "recall.decision", limit: 100 }).length).toBe(before);

    const evt = probe.events("counterpart.recall.decision").at(-1);
    expect(evt?.data?.["durable"]).toBe(false);
    expect(evt?.data?.["standdown"]).toBe("observer");
  });

  test("a late turn is shown and written, with how late it ran (recall §5 G2, LT1)", () => {
    // A clock that jumps a whole minute between reads: the build runs far past the line.
    let t = 0;
    const c = brain({ now: () => (t += 60_000) });
    const id = surfaceable(c);
    const out = c.recallForTurn({ sessionId: "s1", text: CUE_TURN });
    expect(out.decision.aborted).toBe(false);
    expect(out.decision.lateMs).toBeGreaterThan(0);
    expect([...out.decision.surfaced, ...out.decision.footnotes]).toContain(id);
    expect(out.injection).not.toBe("");
    const log = rows(c);
    expect(log.length).toBe(1);
    expect(log[0]?.payload["lateMs"]).toBe(out.decision.lateMs);
    expect(log[0]?.payload["elapsedMs"]).toBe(out.decision.elapsedMs);
    expect(log[0]?.payload["aborted"]).toBe(false);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// The crash fallback, through the root: chunk-level gating and the ENGINE-SET
// channel that keeps a sweep from calling itself authorship
// ═══════════════════════════════════════════════════════════════════════════
describe("the crash fallback — an injected InterpretFn, gated a chunk at a time", () => {
  function interpreter(proposals: readonly unknown[], stopReason = "end_turn"): InterpretFn {
    return async (_chunk: SweepChunk) => ({ proposals, stopReason });
  }

  test("a sweep mints what the interpreter proposed, and consumes the spans it read", async () => {
    const c = brain();
    c.captureSpans({ session: "s1", scope: "proj", turns: TURNS });
    c.boundary({ session: "s1", scope: "proj", kind: "pre-compaction" });
    goQuiet();

    const reports = await c.sweepFallback({
      interpret: interpreter([
        {
          content: "The cache is rebuildable from canonical files, which is why it never enters the backup set.",
          kind: "fact",
        },
      ]),
    });
    const swept = reports.find((r) => r.ran);
    expect(swept?.reason).toBe("SWEPT");
    expect(swept?.proposals).toBe(1);
    expect(swept?.consumed).toBe(true);
    expect(c.events("counterpart.sweep.minted").length).toBe(1);
    expect(c.store.list({ type: "memory" }).length).toBe(1);
  });

  test("a FULLY GATED chunk moves no durable state at all (SEAMS item 1, scar §7b)", async () => {
    const c = brain();
    c.captureSpans({ session: "s1", scope: "proj", turns: TURNS });
    c.boundary({ session: "s1", scope: "proj", kind: "stop" });
    goQuiet();

    await c.sweepFallback({
      // Every proposal is a stub: the content floor refuses all of them.
      interpret: interpreter([{ content: "placeholder", kind: "fact" }, { content: "TBD", kind: "fact" }]),
    });
    const chunk = c.events("counterpart.sweep.chunk")[0];
    expect(chunk?.data?.fullyGated).toBe(true);
    expect(c.events("counterpart.sweep.minted")).toEqual([]);
    expect(c.store.list({ type: "memory" })).toEqual([]);
  });

  test("a TRUNCATED response is a failure, not data — and its spans come back (scar E2/E1)", async () => {
    const c = brain();
    c.captureSpans({ session: "s1", scope: "proj", turns: TURNS });
    c.boundary({ session: "s1", scope: "proj", kind: "stop" });
    goQuiet();

    const reports = await c.sweepFallback({
      interpret: interpreter([{ content: "A perfectly good memory that arrived inside a truncated response.", kind: "fact" }], "max_tokens"),
    });
    const swept = reports.find((r) => r.chunks.length > 0);
    expect(swept?.chunks[0]?.reason).toBe("TRUNCATED");
    expect(c.store.list({ type: "memory" })).toEqual([]);
    // Restored, not lost: the same spans are claimable at the next boundary.
    expect(c.spans.spans("proj").length).toBeGreaterThan(0);
  });

  test("the CHANNEL is engine-set: a self-claim arriving from a sweep is counted and NOT trained (SEAMS N)", async () => {
    const c = brain();
    seed(c);
    const element = c.store.put({
      type: "memory",
      kind: "self",
      body: "I hold the seam discipline steadily.",
      salience: { novelty: null, relevance: 0.8, emotional: 0.6, predictive: 0.6 },
      physics: { birthDay: 0, lastUsedDay: 0 },
    });
    c.store.advanceClock("2026-08-26");
    c.store.advanceClock("2026-08-27");
    const before = c.store.physicsOf(element).uses;

    c.captureSpans({ session: "s1", scope: "proj", turns: TURNS });
    c.boundary({ session: "s1", scope: "proj", kind: "stop" });
    goQuiet();
    await c.sweepFallback({
      interpret: interpreter([
        {
          // The confabulated address — v1's own incident shape: a plausible id
          // that resolves to nothing. The ENGINE then matches the RESTATEMENT by
          // content, and saying the same thing again IS a confirmation.
          content: "I hold the seam discipline steadily in this work.",
          kind: "self",
          updates: "mem_deadbeefdead",
        },
      ]),
    });

    // Withheld movement, kept measurement — the doctrine's own scenario.
    expect(c.store.physicsOf(element).uses).toBe(before);
    const repeats = c.self.events().filter((e) => e.name === "self.claim.repeat");
    expect(repeats.length).toBe(1);
    expect(repeats[0]?.ref).toBe(element);
    expect(repeats[0]?.data?.frozen).toBe(true);
    expect(repeats[0]?.data?.source).toBe("fallback");
    expect(c.store.getMeta("self.claims.self.frozen")).toBe("1");
  });

  test("the SAME restatement through the authored front door DOES train", async () => {
    const c = brain();
    seed(c);
    const element = c.store.put({
      type: "memory",
      kind: "self",
      body: "I hold the seam discipline steadily.",
      salience: { novelty: null, relevance: 0.8, emotional: 0.6, predictive: 0.6 },
      physics: { birthDay: 0, lastUsedDay: 0 },
    });
    c.store.advanceClock("2026-08-26");
    c.store.advanceClock("2026-08-27");
    const before = c.store.physicsOf(element).uses;

    const out = await c.submitSessionEnd(
      { content: "I hold the seam discipline steadily in this work.", kind: "self", updates: "mem_deadbeefdead" },
      { session: "s1", scope: "proj" },
    );
    expect(out.mint?.claim?.reason).toBe("live-lived-salience");
    expect(c.store.physicsOf(element).uses).toBeGreaterThan(before);
  });

  test("sessionEnd runs the sweep BEFORE the cycle, so what it recovers is inside the boundary", async () => {
    const c = brain();
    c.wake(BUDGET_BYTES);
    c.captureSpans({ session: "s1", scope: "proj", turns: TURNS });
    c.boundary({ session: "s1", scope: "proj", kind: "stop" });
    goQuiet();

    const report = await c.sessionEnd({
      date: "2026-01-02",
      sweep: {
        interpret: interpreter([
          {
            content: "Canonical prose stays readable in any editor, which is the portability promise in one line.",
            kind: "fact",
            salience: { relevance: 0.9, emotional: 0.7, predictive: 0.8 },
          },
        ]),
      },
    });
    expect(report.sweeps.some((s) => s.ran)).toBe(true);
    // The cycle saw it: the memory exists and the briefing rendered after it.
    expect(c.store.list({ type: "memory" }).length).toBe(1);
    // Delivered in the directory it was recovered from (lane 8: it is that directory's work).
    expect(c.wake(BUDGET_BYTES, { date: "2026-01-02" }, { scope: "proj" }).text).toContain("any editor");
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// THE CRASH GATE — the sweep is a fallback, never the primary mechanism
// (owner ruling 2026-09-04). A session is crashed when it holds uncovered spans,
// has recorded NO `session-end` boundary, and has had no boundary activity for
// CRASH_STALE_MS. Nothing else is ever read by a model.
// ═══════════════════════════════════════════════════════════════════════════
describe("the crash gate — only a crashed session's transcript is ever read", () => {
  /** Counts model calls, because the whole point of the gate is not making them. */
  function counting(calls: { n: number }): InterpretFn {
    return async (_chunk: SweepChunk) => {
      calls.n += 1;
      return {
        proposals: [
          {
            content: "The cache is rebuildable from canonical files, which is why it never enters the backup set.",
            kind: "fact",
          },
        ],
        stopReason: "end_turn",
      };
    };
  }

  function gateRows(c: Counterpart): Record<string, unknown>[] {
    return c.store
      .eventLog({ name: SWEEP_GATE_EVENT, limit: 100 })
      .map((row) => JSON.parse(row.payload ?? "{}") as Record<string, unknown>);
  }

  test("STOP with uncovered spans sweeps NOTHING — the author still has the pen", async () => {
    const c = brain();
    c.captureSpans({ session: "s1", scope: "proj", turns: TURNS });
    c.boundary({ session: "s1", scope: "proj", kind: "stop" });

    const calls = { n: 0 };
    const reports = await c.sweepFallback({ interpret: counting(calls) });
    expect(reports.map((r) => ({ ran: r.ran, reason: r.reason }))).toEqual([
      { ran: false, reason: "NO_CRASHED_SESSION" },
    ]);
    expect(calls.n).toBe(0);
    expect(c.store.list({ type: "memory" })).toEqual([]);
    // The spans are still there: withheld from the sweep, never dropped.
    expect(c.spans.spans("proj").length).toBeGreaterThan(0);
  });

  test("SESSION-END captures, and sweeps nothing — now or ever (the named cost)", async () => {
    const c = brain();
    c.captureSpans({ session: "s1", scope: "proj", turns: TURNS });
    const captured = c.spans.spans("proj").length;
    c.boundary({ session: "s1", scope: "proj", kind: "session-end" });
    expect(captured).toBeGreaterThan(0);

    const calls = { n: 0 };
    expect((await c.sweepFallback({ interpret: counting(calls) }))[0]?.reason).toBe("NO_CRASHED_SESSION");
    // And still not after the session goes quiet: a session that reached the
    // host's own end-of-session path GOT the pen. What it chose not to write is
    // forgotten by design (constitution 3), not recovered by a paraphrase.
    goQuiet();
    expect((await c.sweepFallback({ interpret: counting(calls) }))[0]?.reason).toBe("NO_CRASHED_SESSION");
    expect(calls.n).toBe(0);
    expect(c.spans.spans("proj").length).toBe(captured);
  });

  test("PRE-COMPACTION captures and sweeps nothing — the backstop is the capture, not the call", async () => {
    const c = brain();
    c.captureSpans({ session: "s1", scope: "proj", turns: TURNS });
    c.boundary({ session: "s1", scope: "proj", kind: "pre-compaction" });
    const calls = { n: 0 };
    expect((await c.sweepFallback({ interpret: counting(calls) }))[0]?.reason).toBe("NO_CRASHED_SESSION");
    expect(calls.n).toBe(0);

    // A compaction is NOT a session end, though: if the session never comes back,
    // the silence makes it crashed and the spans are recovered.
    goQuiet();
    const after = await c.sweepFallback({ interpret: counting(calls) });
    expect({ ran: after[0]?.ran, reason: after[0]?.reason }).toEqual({ ran: true, reason: "SWEPT" });
    expect(calls.n).toBe(1);
  });

  test("a session quiet past the window with no session-end is swept ONCE, and then covered", async () => {
    const c = brain();
    c.captureSpans({ session: "s1", scope: "proj", turns: TURNS });
    c.boundary({ session: "s1", scope: "proj", kind: "stop" });
    goQuiet();

    const calls = { n: 0 };
    const first = await c.sweepFallback({ interpret: counting(calls) });
    expect({ ran: first[0]?.ran, reason: first[0]?.reason, proposals: first[0]?.proposals }).toEqual({
      ran: true,
      reason: "SWEPT",
      proposals: 1,
    });
    expect(c.store.list({ type: "memory" }).length).toBe(1);

    // ONCE. The spans were consumed, so the next worker run — same crashed
    // session, same boundary record — spends nothing.
    const second = await c.sweepFallback({ interpret: counting(calls) });
    expect(second.map((r) => r.reason)).toEqual(["NOTHING_TO_SWEEP"]);
    expect(calls.n).toBe(1);
    expect(c.store.list({ type: "memory" }).length).toBe(1);
  });

  test("a session that ended NORMALLY is never swept, even with uncovered trailing spans", async () => {
    const c = brain();
    c.captureSpans({ session: "s1", scope: "proj", turns: TURNS });
    c.boundary({ session: "s1", scope: "proj", kind: "session-end" });
    // The trailing stretch: turns after the session-end boundary, uncovered.
    c.captureSpans({
      session: "s1",
      scope: "proj",
      turns: [
        ...TURNS,
        { role: "user", text: "One more thought after the ritual: the backup set is the honest part." },
      ],
    });
    const trailing = c.spans.coverageReport("proj");
    expect(trailing.uncovered).toBeGreaterThan(0);

    goQuiet();
    const calls = { n: 0 };
    const reports = await c.sweepFallback({ interpret: counting(calls) });
    expect(reports.map((r) => r.reason)).toEqual(["NO_CRASHED_SESSION"]);
    expect(calls.n).toBe(0);
    // The KNOWN COST, asserted rather than assumed: those turns are never
    // encoded by anyone. They are still readable in the buffer.
    expect(c.spans.coverageReport("proj").uncovered).toBe(trailing.uncovered);
  });

  test("the SKIP is a durable, countable record — silence that says it is silence", async () => {
    const c = brain();
    c.captureSpans({ session: "s1", scope: "proj", turns: TURNS });
    c.boundary({ session: "s1", scope: "proj", kind: "stop" });

    const calls = { n: 0 };
    await c.sweepFallback({ interpret: counting(calls) });
    const quiet = gateRows(c);
    expect(quiet.length).toBe(1);
    expect({ scopes: quiet[0]?.["scopes"], ran: quiet[0]?.["ran"], skipped: quiet[0]?.["skippedNotCrashed"] }).toEqual({
      scopes: 1,
      ran: 0,
      skipped: 1,
    });
    expect(quiet[0]?.["crashStaleMs"]).toBe(REMEMBER_TUNABLES.CRASH_STALE_MS);
    // The ring carries the same reading, per scope, with its own reason.
    expect(c.events("remember.sweep.skipped")[0]?.data?.reason).toBe("NO_CRASHED_SESSION");

    // And a run that DID sweep is a different row — "silent" and "worked" are
    // never the same record (constitution 16, scar §2.4).
    goQuiet();
    await c.sweepFallback({ interpret: counting(calls) });
    const rows = gateRows(c);
    expect(rows.length).toBe(2);
    expect({ ran: rows[1]?.["ran"], skipped: rows[1]?.["skippedNotCrashed"], minted: rows[1]?.["minted"] }).toEqual({
      ran: 1,
      skipped: 0,
      minted: 1,
    });
  });

  test("the row is TOTAL BY REASON: every SweepReason counted, zeros included (G48)", async () => {
    const c = brain();
    c.captureSpans({ session: "s1", scope: "proj", turns: TURNS });
    c.boundary({ session: "s1", scope: "proj", kind: "stop" });
    const calls = { n: 0 };
    await c.sweepFallback({ interpret: counting(calls) });

    const row = gateRows(c)[0] as Record<string, unknown>;
    const refusals = row["refusals"] as Record<string, number>;
    // EVERY reason is a key, even at zero: "did not happen" and "this reader
    // cannot tell" are different facts (scar section 2.4).
    expect(Object.keys(refusals).sort()).toEqual([...SWEEP_REASONS].sort());
    // TOTAL over the reports — the map accounts for the whole run, refusals and
    // sweeps alike, so `scopes` can be re-derived from it.
    expect(Object.values(refusals).reduce((a, b) => a + b, 0)).toBe(row["scopes"] as number);
    expect(refusals["NO_CRASHED_SESSION"]).toBe(1);
    expect(refusals["SWEPT"]).toBe(0);
    // The quiet day the live run kept mistaking for a busy one: the old
    // `otherRefusals` counter said nothing, and `noisyRefusals` says zero.
    expect(row["noisyRefusals"]).toBe(0);
    // KEPT for the readers and the rows already written (never removed).
    expect(row["otherRefusals"]).toBe(0);

    // A scope that DID sweep lands under `SWEPT`, not among the refusals.
    goQuiet();
    await c.sweepFallback({ interpret: counting(calls) });
    const swept = gateRows(c)[1] as Record<string, unknown>;
    expect((swept["refusals"] as Record<string, number>)["SWEPT"]).toBe(1);
    expect(swept["noisyRefusals"]).toBe(0);
  });

  test("a BELOW_MIN_CLAIM refusal is a CHRONIC CANDIDATE, counted apart from the alarm", async () => {
    const c = brain();
    c.captureSpans({ session: "s1", scope: "proj", turns: TURNS });
    c.boundary({ session: "s1", scope: "proj", kind: "stop" });
    goQuiet();
    const calls = { n: 0 };
    // A minimum no buffer of this size can reach: the claim is refused before a
    // model is ever asked, which is the chronic case G48 wants visible.
    await c.sweepFallback({ interpret: counting(calls), minBytes: 10_000_000 });
    expect(calls.n).toBe(0);

    const row = gateRows(c)[0] as Record<string, unknown>;
    const refusals = row["refusals"] as Record<string, number>;
    expect(refusals["BELOW_MIN_CLAIM"]).toBe(1);
    // NOT the alarm. The leftover is restored to the buffer and the session is
    // never forgotten, so this scope answers BELOW_MIN_CLAIM on every run from
    // now on — and a reader that ambered on the first one would amber forever.
    expect(row["noisyRefusals"]).toBe(0);
    expect(row["chronicCandidates"]).toBe(1);
    // The number the comment used to call a bad day counts this one the same as
    // a retired crashed session — which is why it is no longer the reading.
    expect(row["otherRefusals"]).toBe(1);

    // AND IT REPEATS, which is the whole argument: the same scope, the same
    // refusal, with nothing new having crashed.
    await c.sweepFallback({ interpret: counting(calls), minBytes: 10_000_000 });
    const again = gateRows(c)[1] as Record<string, unknown>;
    expect((again["refusals"] as Record<string, number>)["BELOW_MIN_CLAIM"]).toBe(1);
    expect(again["noisyRefusals"]).toBe(0);
    expect(again["chronicCandidates"]).toBe(1);
  });

  test("an OBSERVER writes no gate row at all", async () => {
    // A store that already exists, and a crashed session inside it, so "no row"
    // is a stand-down rather than an empty store with nothing to record.
    const writable = brain();
    writable.captureSpans({ session: "s1", scope: "proj", turns: TURNS });
    writable.boundary({ session: "s1", scope: "proj", kind: "stop" });
    goQuiet();
    writable.close();

    const probe = brain({ observer: true });
    const calls = { n: 0 };
    const reports = await probe.sweepFallback({ interpret: counting(calls) });
    expect(reports.every((r) => !r.ran)).toBe(true);
    expect(gateRows(probe)).toEqual([]);
    expect(calls.n).toBe(0);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// Observer stance, end to end: the instrument leaves the store as it found it
// ═══════════════════════════════════════════════════════════════════════════
describe("observer stance — a full lifecycle leaves canonical state byte-identical", () => {
  /** Every canonical byte under the data dir, hashed per relative path. Box 3
   *  (`cache/`) is excluded BY NAME: it is declared rebuildable, never backed up,
   *  and observer-mode's open question 2 is about exactly its residue. The `-shm`
   *  is excluded for a second reason: under WAL every connection writes read-marks
   *  into it, a read-only one included. The `-wal` is NOT excluded — a commit lives
   *  there until a checkpoint, so it is where an observer's write would show. */
  function canonicalSnapshot(root: string): Record<string, string> {
    const out: Record<string, string> = {};
    const walk = (abs: string, rel: string): void => {
      for (const entry of readdirSync(abs, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
        if (rel === "" && (entry.name === "cache" || entry.name === "tmp")) continue;
        const nextAbs = join(abs, entry.name);
        if (holdsNoData(nextAbs)) continue;
        const nextRel = rel === "" ? entry.name : `${rel}/${entry.name}`;
        if (entry.isDirectory()) walk(nextAbs, nextRel);
        else out[nextRel] = createHash("sha256").update(readFileSync(nextAbs)).digest("hex");
      }
    };
    walk(root, "");
    return out;
  }

  /** Populate a store the ordinary way, then close it. */
  async function populated(): Promise<void> {
    const c = Counterpart.open({ dir, identity: { name: "Mike", aliases: ["mike"] } });
    c.wake(BUDGET_BYTES);
    c.captureSpans({ session: "s1", scope: "proj", turns: TURNS });
    await c.submitSessionEnd(
      {
        content: "The storage split keeps canonical prose in markdown, so the owner can read their own memory in any editor.",
        kind: "fact",
        salience: { relevance: 0.8, emotional: 0.6, predictive: 0.7 },
      },
      { session: "s1", scope: "proj" },
    );
    c.boundary({ session: "s1", scope: "proj", kind: "stop" });
    await c.sessionEnd({ date: "2026-01-02", at: "2026-01-02" });
    c.close();
  }

  test("a probe runs the WHOLE lifecycle and changes not one canonical byte (scar E7)", async () => {
    await populated();
    const before = canonicalSnapshot(dir);

    const probe = Counterpart.open({ dir, observer: true });
    // The wake is DELIVERED to an observer: observation is a read (§1 G8).
    const woke = probe.wake(BUDGET_BYTES);
    expect(woke.ok).toBe(true);
    // Everything else stands down — and every stand-down is on the record.
    expect(probe.captureSpans({ session: "s2", scope: "proj", turns: TURNS }).reason).toBe("OBSERVER");
    expect(probe.captureJot({ session: "s2", scope: "proj", text: "a jot from an instrument" }).reason).toBe("OBSERVER");
    expect((await probe.submitSessionEnd({ content: "An instrument's memory, which must never land.", kind: "fact" }, { session: "s2", scope: "proj" })).reason).toBe("observer");
    probe.boundary({ session: "s2", scope: "proj", kind: "stop" });
    probe.episodeAsk("s2", { turns: 12, bytes: 9_000 });
    probe.appendEpisode("s2", "An instrument's reflection, which must never land either.");
    expect(probe.ingestEpisode({ sessionId: "s2" }).reason).toBe("observer");
    // Reading still works: an observer still sees, it just leaves no trace.
    const turn = probe.recallForTurn({ sessionId: "s2", text: "how does the storage split work" });
    expect(turn.decision.observer).toBe(true);
    expect(probe.resolveUse("s2", probe.store.list({ type: "memory" })[0] ?? "", "referenced").reason).toBe("observer");
    const report = await probe.sessionEnd({ date: "2026-01-03", at: "2026-01-03" });
    expect(report.cycle.observer).toBe(true);
    probe.close();

    expect(canonicalSnapshot(dir)).toEqual(before);
  });

  test("the boundary appends no span and the cycle materializes nothing", async () => {
    await populated();
    const probe = Counterpart.open({ dir, observer: true });
    const spansBefore = probe.spans.spans("proj").length;
    probe.boundary({ session: "s2", scope: "proj", kind: "pre-compaction" });
    expect(probe.spans.spans("proj").length).toBe(spansBefore);
    expect(probe.spans.events("remember.observer.standdown").length).toBeGreaterThan(0);

    const rankingBefore = probe.store.rankingAll().size;
    await probe.sessionEnd({ date: "2026-01-03", budgetBytes: BUDGET_BYTES });
    // The instrument writes no cache either: whatever the last real cycle
    // materialized is exactly what is still there.
    expect(probe.store.rankingAll().size).toBe(rankingBefore);
    probe.close();
  });

  /**
   * FOUND LIVE, writing this file: `dataDir()` asserts the guard for the
   * environment-resolved path, but an EXPLICIT `dir` reached `Store.open`
   * unchecked — so this very test created a directory under `~/.bansai` before
   * the root asserted it. Scar §2.13 in its own miniature: the guard existed,
   * and the entrance nobody guarded is the one a caller uses.
   */
  test("an explicit data dir aimed at v1's live store is refused BEFORE anything is created", () => {
    const aimed = join(homedir(), ".bansai", "counterparts-guard-probe");
    expect(() => Counterpart.open({ dir: aimed })).toThrow();
    expect(() => Counterpart.open({ dir: join(homedir(), ".claude-engram") })).toThrow();
    expect(() => Counterpart.open({ dir: join(homedir(), ".bansai", "..", ".bansai", "x") })).toThrow();
    // The refusal is BEFORE creation: nothing was made on the way to throwing.
    expect(existsSync(aimed)).toBe(false);
  });

  /**
   * LAUNCH-STATUS I21, in the exact shape of the incident: a caller passed the
   * WRONG OPTION NAME, so `dir` was undefined, the default answered, and on the
   * owner's machine the default is his live memory. `.counterparts` cannot join
   * `FORBIDDEN_ROOT_NAMES` (the store must open its own default), so the guard
   * is `COUNTERPARTS_REQUIRE_EXPLICIT_DIR=1` — armed for this whole suite by
   * `test/preload.ts` — and it refuses the FALLBACK by name, never a named dir.
   */
  test("with the explicit-dir guard armed, a caller who named no dir — or misnamed the option — is refused before anything opens (I21)", () => {
    const codeOf = (f: () => unknown): string | undefined => {
      try {
        f();
        return undefined;
      } catch (e) {
        return (e as { code?: string }).code;
      }
    };
    delete process.env[ENV];
    try {
      // The incident: `dataDir` is not an option `Counterpart.open` takes.
      const misnamed = { dataDir: dir } as unknown as Parameters<typeof Counterpart.open>[0];
      expect(codeOf(() => Counterpart.open(misnamed))).toBe("IMPLICIT_DEFAULT_DIR_REFUSED");
      expect(codeOf(() => Counterpart.open({}))).toBe("IMPLICIT_DEFAULT_DIR_REFUSED");
      expect(codeOf(() => Counterpart.open({ observer: true }))).toBe("IMPLICIT_DEFAULT_DIR_REFUSED");
      // Refused on path arithmetic alone: the default's parent was never made.
      expect(existsSync(join(homedir(), ".counterparts"))).toBe(false);
      // A NAMED dir opens with the guard armed and the variable unset: the guard
      // is about the fallback, not about callers who said which store they meant.
      const named = Counterpart.open({ dir });
      open.push(named);
      expect(named.store.dir).toBe(dir);
    } finally {
      process.env[ENV] = dir;
    }
    // And `COUNTERPARTS_DATA_DIR` names it too.
    const viaEnv = Counterpart.open({});
    open.push(viaEnv);
    expect(viaEnv.store.dir).toBe(dir);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// The rebuild contract, reached through the root (store §5, scar §2.12)
// ═══════════════════════════════════════════════════════════════════════════
describe("the DB is a cache — everything indexed is reconstructible from canonical files", () => {
  test("a rebuilt cache recalls the same memory the original did", async () => {
    const c = brain();
    seed(c);
    c.captureSpans({ session: "s1", scope: "proj", turns: TURNS });
    const deposit = await c.submitSessionEnd(
      {
        content: "The storage split keeps canonical prose in markdown files that any editor can open.",
        kind: "fact",
        salience: { relevance: 0.8, emotional: 0.6, predictive: 0.7 },
      },
      { session: "s1", scope: "proj" },
    );
    const memoryId = deposit.memoryId as string;
    // Asked from another session: the one that wrote it is not handed it back
    // (the echo skip, 2026-10-19, part C).
    const before = c.recallForTurn({ sessionId: "s2", text: "canonical prose in markdown files" });
    expect([...before.decision.surfaced, ...before.decision.footnotes]).toContain(memoryId);

    c.store.rebuildCache();
    const after = c.recallForTurn({ sessionId: "s3", text: "canonical prose in markdown files" });
    expect([...after.decision.surfaced, ...after.decision.footnotes]).toContain(memoryId);
  });

  test("the store the root opens is the store the seams tests open (no second layout)", () => {
    const c = brain();
    expect(() => c.store.assertLayout()).not.toThrow();
    // Classified, and since 2026-10-13 never copied: backups hold no conversation text.
    expect(c.store.backupSet()).not.toContain("spans");
    // And a second handle over the same dir sees the same canonical files.
    const other = Store.open({ dir });
    expect(other.list()).toEqual(c.store.list());
    other.close();
  });
});

describe("a write never births a card: the title door is gone (2026-10-11, Group 3 part D)", () => {
  test("a titled entity dump lands as a memory and births no card", async () => {
    const c = brain();
    const deposit = await c.submitSessionEnd(
      {
        content:
          "Met the team behind Huckleberry Syrup today; Huckleberry Syrup supplies the lodge kitchens.",
        kind: "entity",
        title: "Huckleberry Syrup",
      },
      { session: "s1", scope: "proj" },
    );
    expect(deposit.deposited).toBe(true);
    // Cards are born at the boundary from the names the memories keep saying
    // (test/card-births.test.ts), not from a title at the write.
    expect(c.schemas.events("schema.mention")).toHaveLength(0);
    expect(c.schemas.slices().filter((sl) => sl.name === "Huckleberry Syrup")).toHaveLength(0);
    c.close();
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// THE TWO U9 ROWS — the cycle and the wake render, durable
//
// `sleep/cycle.ts` emits `sleep.cycle.start`, `sleep.cycle.done` and
// `sleep.phase.failed` into an in-process ring that dies with the worker, and
// `self/` emits `self.briefing.trim` into another one. From the store nobody
// could answer "did the cycle run today, did every phase succeed, what did the
// wake trim" (IMPROVEMENTS U9). These are the rows that answer it, in the shape
// `sweep.gate` already has: one row per run, `reason` always present, ids-only
// payloads, an append that fails costing the ROW and never the caller.
// ═══════════════════════════════════════════════════════════════════════════
describe("the sleep cycle and the wake render each leave one durable row", () => {
  function rowsOf(c: Counterpart, name: string): Record<string, unknown>[] {
    return c.store
      .eventLog({ name, limit: 100 })
      .map((row) => JSON.parse(row.payload ?? "{}") as Record<string, unknown>);
  }

  interface PhaseLine {
    phase: string;
    status: string;
    reason: string;
    code?: string;
    reconciled?: number;
    budgetExhausted?: boolean;
    skippedForBudget?: number;
    skipped?: Record<string, number>;
  }
  const phasesOf = (payload: Record<string, unknown>): PhaseLine[] =>
    payload["phases"] as PhaseLine[];

  test("ONE sleep.cycle row per boundary, naming every phase in the cycle's order, none failed", async () => {
    const c = brain();
    seed(c);
    c.wake(BUDGET_BYTES);
    await c.sessionEnd({ date: "2026-01-02", budgetBytes: BUDGET_BYTES });

    const rows = rowsOf(c, SLEEP_CYCLE_EVENT);
    expect(rows.length).toBe(1);
    const row = rows[0] as Record<string, unknown>;
    expect(row["reason"]).toBe("ran");
    expect(row["date"]).toBe("2026-01-02");
    expect(typeof row["day"]).toBe("number");
    // EVERY phase, by name, in the order the cycle ran them — that is the whole
    // question the row exists to answer, and a count would not answer it.
    expect(phasesOf(row).map((p) => p.phase)).toEqual([...PHASES]);
    // `ok` is not a status this codebase has: the report's vocabulary is
    // ran / ran-nothing-found / did-not-run / failed, copied verbatim.
    expect(phasesOf(row).filter((p) => p.status === "failed")).toEqual([]);
    expect(row["failed"]).toBe(0);
    expect(row["code"]).toBe(null);
    for (const count of ["promoted", "pruned", "merged", "bandUp", "bandDown", "trimmed"]) {
      expect(typeof row[count]).toBe("number");
    }
    // WHETHER EACH PHASE RAN OUT OF ROAD (2026-09-18). The report has carried
    // this since the budgets existed and nothing durable copied it, so the store
    // could not say that a phase had stopped at its cap — which is how a
    // consolidate pass reaching a third of the store stayed invisible for two
    // weeks. On a phase that RAN, `false` is a measurement: it had room. The
    // count of rows not reached rides only the phases that left some, so a quiet
    // night's row stays small. The true case is `sleep.test.ts` on the phase
    // report and `doctor.test.ts` on the line that reads this payload back.
    const ranPhases = phasesOf(row).filter(
      (p) => p.status === "ran" || p.status === "ran-nothing-found",
    );
    expect(ranPhases.length).toBeGreaterThan(0);
    for (const p of ranPhases) {
      expect(p.budgetExhausted).toBe(false);
      expect(p.skippedForBudget).toBeUndefined();
    }

    // WHAT EACH PHASE TURNED AWAY, BY REASON (2026-09-20, E2). The phase
    // reports have carried `skipped` since the phases had budgets — consolidate
    // mirrors physics' whole `blockedBy` vocabulary into it — and this row
    // dropped it, so "why did this memory not promote" was unanswerable once
    // the worker exited. Consolidate is the one that always has something to
    // say on a seeded store: nothing here is old enough to cross.
    const consolidate = phasesOf(row).find((p) => p.phase === "consolidate");
    expect(consolidate?.skipped).toBeDefined();
    const reasons = Object.keys(consolidate?.skipped ?? {});
    expect(reasons.some((r) => r.startsWith("promotion:"))).toBe(true);
    // ONLY THE NONZERO ENTRIES: every phase pre-seeds its whole vocabulary with
    // zeroes so a category cannot go missing from the report, and eight zeroes
    // per phase per boundary is how a log gets too big to read.
    for (const n of Object.values(consolidate?.skipped ?? {})) expect(n).toBeGreaterThan(0);
    // A phase that turned nothing away carries no field at all — absent, not an
    // empty object a reader has to interpret.
    const clock = phasesOf(row).find((p) => p.phase === "clock");
    expect("skipped" in (clock ?? {})).toBe(false);
  });

  /**
   * A phase that never ran has no answer to the budget question, and `false` on
   * it would read as "it had room" — the conflation the field exists to avoid.
   * Absence is the honest record; doctor reads `=== true`, so it stays quiet
   * either way.
   */
  test("SEVEN CLEAN NIGHTS over forty memories report NOTHING blocked (E2, review MAJOR 1)", async () => {
    /**
     * THE REVIEWER'S OWN SCENARIO, as an acceptance test.
     *
     * A real `Counterpart`, forty ordinary memories, seven real `sessionEnd`
     * boundaries. Nothing is misconfigured, no worker died, no gate was
     * tripped. Against the first version of E2 this printed, in the first
     * section `counterparts fired` shows:
     *
     *   BLOCKED promotion  … most often base-below-identity-threshold ×80
     *   BLOCKED prune      … most often dwell-too-short ×240
     *
     * because physics' `blockedBy` vocabularies are mostly "not yet" rather
     * than "a gate said no", and they scale with store size × nights. The
     * synthetic fixtures in `fired.test.ts` pin the same rule; this one proves
     * it against whatever those phases actually emit, so a change to physics'
     * vocabulary that reintroduces the false alarm fails HERE even if nobody
     * remembers to update a fixture.
     */
    const c = brain();
    for (let i = 0; i < 40; i += 1) {
      c.store.put({
        type: "memory",
        kind: "fact",
        body: `An ordinary thing that was true on day ${String(i)}: the kettle in the north kitchen is slower than the one downstairs.`,
      });
    }
    const dates = ["13", "14", "15", "16", "17", "18", "19"].map((d) => `2026-09-${d}`);
    for (const date of dates) {
      c.wake(BUDGET_BYTES);
      await c.sessionEnd({ date, at: date, budgetBytes: BUDGET_BYTES });
    }

    // The rows really do carry the "not yet" reasons — if they did not, this
    // test would pass for the wrong reason.
    const skips = rowsOf(c, SLEEP_CYCLE_EVENT)
      .flatMap((row) => phasesOf(row))
      .flatMap((p) => Object.keys(p.skipped ?? {}));
    expect(skips.length).toBeGreaterThan(0);

    const report = firedReport(c.store, "2026-09-20");
    const blocked = report.rows.filter((r) => r.state === "blocked");
    expect(
      blocked.map((r) => `${r.id}: ${String(r.refusedInWindow)} × ${r.topRefusal ?? "?"}`),
    ).toEqual([]);
    expect(report.counts.blocked).toBe(0);
    expect(report.wentBlocked).toEqual([]);

    // And doctor does not go amber on account of it.
    for (const id of ["promotion", "prune", "dedup", "decay"]) {
      expect(report.rows.find((r) => r.id === id)?.refusedInWindow, id).toBe(0);
    }
  });

  test("a phase that did not run, and one that failed, carry NO budgetExhausted at all", async () => {
    const c = brain();
    seed(c);
    c.wake(BUDGET_BYTES);
    const boom = Object.assign(new Error("no"), { code: "VERSIONS_BOOM" });
    (c.store as unknown as { pruneSupersededVersions: () => never }).pruneSupersededVersions =
      () => {
        throw boom;
      };
    await c.sessionEnd({ date: "2026-01-02", budgetBytes: BUDGET_BYTES });
    // A second boundary on the same lived day: every cadenced phase is
    // `did-not-run` / `already-done-today`.
    await c.sessionEnd({ date: "2026-01-02", budgetBytes: BUDGET_BYTES });

    const rows = rowsOf(c, SLEEP_CYCLE_EVENT);
    const idle = rows.flatMap(phasesOf).filter((p) => p.status === "did-not-run");
    const failed = rows.flatMap(phasesOf).filter((p) => p.status === "failed");
    expect(idle.length).toBeGreaterThan(0);
    expect(failed.length).toBeGreaterThan(0);
    for (const p of [...idle, ...failed]) {
      expect("budgetExhausted" in p).toBe(false);
      expect(p.skippedForBudget).toBeUndefined();
    }
  });

  test("a phase that THROWS is named `failed` in the row with its code, and the cycle still completes", async () => {
    const c = brain();
    seed(c);
    c.wake(BUDGET_BYTES);
    // The `versions` phase calls exactly this, and nothing else does.
    const boom = Object.assign(new Error("no"), { code: "VERSIONS_BOOM" });
    (c.store as unknown as { pruneSupersededVersions: () => never }).pruneSupersededVersions =
      () => {
        throw boom;
      };

    const report = await c.sessionEnd({ date: "2026-01-02", budgetBytes: BUDGET_BYTES });
    // Degrade, don't abort: the boundary returned, and the phases after the
    // failed one still ran.
    expect(report.cycle.phases.length).toBe(PHASES.length);

    const row = rowsOf(c, SLEEP_CYCLE_EVENT)[0] as Record<string, unknown>;
    expect(row["reason"]).toBe("ran");
    expect(row["failed"]).toBe(1);
    const versions = phasesOf(row).find((p) => p.phase === "versions");
    expect(versions?.status).toBe("failed");
    // `reason` for a failure is the literal word "failed"; the WHY is the code.
    expect(versions?.reason).toBe("failed");
    expect(versions?.code).toBe("VERSIONS_BOOM");
    // The briefing ran after it, so the wake row is there too.
    expect(rowsOf(c, SELF_BRIEFING_EVENT).length).toBe(1);
  });

  test("a decay pass that ONLY reconciled the band column says `ran` and says how many (U8)", async () => {
    const c = brain();
    seed(c);
    c.wake(BUDGET_BYTES);
    // Night one brings the ranking cache and the band column to physics.
    await c.sessionEnd({ date: "2026-01-02", budgetBytes: BUDGET_BYTES });
    const night1 = rowsOf(c, SLEEP_CYCLE_EVENT).find((r) => r["date"] === "2026-01-02");
    const first = phasesOf(night1!).find((p) => p.phase === "decay");
    expect(typeof first?.reconciled).toBe("number");

    // Now the exact U8 shape: the CACHE stays right and the COLUMN is put
    // wrong, so `moved` is false for every row and the pass's only work is the
    // reconciliation. Before this fix it issued one UPDATE per row and then
    // filed itself as `ran-nothing-found` / `nothing-to-do`.
    const ids = c.store.list({ type: "memory", archived: false });
    expect(ids.length).toBeGreaterThan(0);
    const settled = new Map(ids.map((id) => [id, c.store.row(id)!.band]));
    for (const [id, was] of settled) {
      c.store.setBand(id, was === "semantic" ? "episodic" : "semantic", c.store.livedDay());
    }

    c.wake(BUDGET_BYTES);
    await c.sessionEnd({ date: "2026-01-03", budgetBytes: BUDGET_BYTES });
    const night2 = rowsOf(c, SLEEP_CYCLE_EVENT).find((r) => r["date"] === "2026-01-03");
    const decay = phasesOf(night2!).find((p) => p.phase === "decay");
    expect(decay?.status).toBe("ran");
    expect(decay?.reason).toBe("completed");
    // THE NUMBER, on the durable row — the count that reached nothing before.
    expect(decay?.reconciled).toBe(ids.length);
    // And the table agrees with the arithmetic again.
    for (const [id, was] of settled) expect(c.store.row(id)?.band).toBe(was);
  });

  test("a CLOCK that will not advance leaves the row with reason `clock-failed` and its code", async () => {
    const c = brain();
    seed(c);
    c.wake(BUDGET_BYTES);
    (c.store as unknown as { advanceClock: () => never }).advanceClock = () => {
      throw Object.assign(new Error("torn"), { code: "CLOCK_TORN" });
    };

    await c.sessionEnd({ date: "2026-01-02", budgetBytes: BUDGET_BYTES });
    const row = rowsOf(c, SLEEP_CYCLE_EVENT)[0] as Record<string, unknown>;
    expect(row["reason"]).toBe("clock-failed");
    expect(row["code"]).toBe("CLOCK_TORN");
    // The cycle continued on the day the store already believed in: the other
    // phases are still in the row, by name.
    expect(phasesOf(row).map((p) => p.phase)).toEqual([...PHASES]);
    expect(phasesOf(row).find((p) => p.phase === "clock")?.status).toBe("failed");
  });

  test("a cycle that THREW leaves a row saying so — and the throw still reaches the caller", async () => {
    const c = brain();
    seed(c);
    c.wake(BUDGET_BYTES);
    // `CycleKilled` is the watchdog's hard kill wearing an exception's clothes:
    // `sleep/` deliberately does not paper over it, and neither does this row.
    (c.store as unknown as { advanceClock: () => never }).advanceClock = () => {
      throw new CycleKilled({ phase: "clock", stage: "start" });
    };

    await expect(c.sessionEnd({ date: "2026-01-02", budgetBytes: BUDGET_BYTES })).rejects.toThrow(
      CycleKilled,
    );
    const row = rowsOf(c, SLEEP_CYCLE_EVENT)[0] as Record<string, unknown>;
    expect(row["reason"]).toBe("threw");
    expect(typeof row["code"]).toBe("string");
    // No report existed to read phases out of, and the row says that by being
    // empty rather than by naming phases nobody observed.
    expect(row["phases"]).toEqual([]);
    expect(row["date"]).toBe("2026-01-02");
    // The render never happened, so there is no wake row to write.
    expect(rowsOf(c, SELF_BRIEFING_EVENT).length).toBe(0);
  });

  test("a cycle that dies AFTER seven phases says so — the row never reads as a quiet clean night", async () => {
    const c = brain();
    seed(c);
    c.wake(BUDGET_BYTES);
    c.captureSpans({ session: "s1", scope: "proj", turns: TURNS });
    await c.submitSessionEnd(
      {
        content: "The storage split keeps canonical prose in markdown files, which any editor can read.",
        kind: "fact",
        salience: { relevance: 0.9, emotional: 0.7, predictive: 0.8 },
      },
      { session: "s1", scope: "proj" },
    );
    // The LAST phase's marker advance, which runs outside the phase body's own
    // degrade-don't-abort wrapper: seven phases have finished and the briefing
    // has trimmed by the time this throws.
    const realSetMeta = c.store.setMeta.bind(c.store);
    (c.store as unknown as { setMeta: typeof realSetMeta }).setMeta = (key, value) => {
      if (key === "sleep.marker.log") throw Object.assign(new Error("gone"), { code: "DISK_FULL" });
      realSetMeta(key, value);
    };

    await expect(
      c.sessionEnd({ date: "2026-01-02", budgetBytes: SMALL_BUDGET_BYTES }),
    ).rejects.toThrow();

    const row = rowsOf(c, SLEEP_CYCLE_EVENT)[0] as Record<string, unknown>;
    expect(row["reason"]).toBe("threw");
    expect(row["code"]).toBe("DISK_FULL");
    // The work it DID do, by name — the whole point. Not an empty list.
    expect(phasesOf(row).map((p) => p.phase)).toEqual(PHASES.slice(0, PHASES.length - 1));
    // And how many it had entered, so the phase that died is the difference.
    expect(row["started"]).toBe(PHASES.length);
    // NULL, not 0: this cycle never finished counting these, and a zero would
    // read a week later as "nothing was promoted, nothing was pruned".
    for (const count of ["promoted", "pruned", "merged", "bandUp", "bandDown"]) {
      expect(row[count]).toBe(null);
    }
    // What IS known stays known: the briefing ran, and its trim is real.
    expect(row["trimmed"]).toBe(c.events("self.briefing.trim").length);
    expect(row["trimmed"]).toBeGreaterThan(0);
    expect(rowsOf(c, SELF_BRIEFING_EVENT).length).toBe(1);
  });

  test("a CycleKilled names where the kill landed — the phase and the stage", async () => {
    const c = brain();
    seed(c);
    c.wake(BUDGET_BYTES);
    const realSetMeta = c.store.setMeta.bind(c.store);
    (c.store as unknown as { setMeta: typeof realSetMeta }).setMeta = (key, value) => {
      if (key === "sleep.marker.dedup") throw new CycleKilled({ phase: "dedup", stage: "marked" });
      realSetMeta(key, value);
    };

    await expect(c.sessionEnd({ date: "2026-01-02", budgetBytes: BUDGET_BYTES })).rejects.toThrow(
      CycleKilled,
    );
    const row = rowsOf(c, SLEEP_CYCLE_EVENT)[0] as Record<string, unknown>;
    expect(row["reason"]).toBe("threw");
    expect(row["failedPhase"]).toBe("dedup");
    expect(row["stage"]).toBe("marked");
  });

  test("an OBSERVER writes NEITHER row — an instrument leaves the world as it found it", async () => {
    const c = brain();
    seed(c);
    c.wake(BUDGET_BYTES);
    await c.sessionEnd({ date: "2026-01-02", budgetBytes: BUDGET_BYTES });
    c.close();

    const watcher = brain({ dir, observer: true });
    const before = {
      cycle: rowsOf(watcher, SLEEP_CYCLE_EVENT).length,
      briefing: rowsOf(watcher, SELF_BRIEFING_EVENT).length,
    };
    await watcher.sessionEnd({ date: "2026-01-03", budgetBytes: BUDGET_BYTES });
    expect(rowsOf(watcher, SLEEP_CYCLE_EVENT).length).toBe(before.cycle);
    expect(rowsOf(watcher, SELF_BRIEFING_EVENT).length).toBe(before.briefing);
  });

  test("the self.briefing row's lane counts and trimmed ids ARE the render's own — not a second count", async () => {
    const c = brain();
    seed(c);
    c.wake(BUDGET_BYTES);
    c.captureSpans({ session: "s1", scope: "proj", turns: TURNS });
    await c.submitSessionEnd(
      {
        content: "The storage split keeps canonical prose in markdown files, which any editor can read.",
        kind: "fact",
        salience: { relevance: 0.9, emotional: 0.7, predictive: 0.8 },
      },
      { session: "s1", scope: "proj" },
    );
    // A ceiling small enough that the trim order has to act.
    await c.sessionEnd({ date: "2026-01-02", budgetBytes: SMALL_BUDGET_BYTES });

    const rows = rowsOf(c, SELF_BRIEFING_EVENT);
    expect(rows.length).toBe(1);
    const row = rows[0] as Record<string, unknown>;
    expect(row["reason"]).toBe("rendered");
    expect(row["date"]).toBe("2026-01-02");
    expect(row["budget"]).toBe(SMALL_BUDGET_BYTES - PREFACE_RESERVE_BYTES);

    // The render's own summary, in this process's ring, is the reference: the
    // row must restate it rather than recount the lanes a second time.
    const rendered = c.events("self.briefing.rendered").pop();
    expect(rendered).toBeDefined();
    expect(row["bytes"]).toBe(rendered?.data?.["bytes"]);
    const counts = row["counts"] as Record<string, number>;
    expect(Object.keys(counts)).toEqual([...LANE_ORDER]);
    for (const lane of LANE_ORDER) {
      expect(counts[lane]).toBe(rendered?.data?.[lane] as number);
    }

    const trims = c.events("self.briefing.trim");
    expect(trims.length).toBeGreaterThan(0);
    expect(row["trimmedTotal"]).toBe(trims.length);
    expect(row["trimmed"]).toEqual(
      trims.map((e) => ({ id: e.ref ?? null, lane: e.data?.["lane"] ?? null })),
    );
    // F1: and what each lane kept, ids only, a capped list beside the count.
    const kept = (row["kept"] ?? {}) as Record<string, string[]>;
    for (const [lane, ids] of Object.entries(kept)) {
      expect(ids.length).toBe(Math.min(counts[lane] as number, BRIEFING_KEPT_LOG_CAP));
      for (const id of ids) expect(id).toMatch(/^[a-z]+_[0-9a-f]+$/);
    }
    // And the cycle row's `trimmed` count is the same reading.
    expect((rowsOf(c, SLEEP_CYCLE_EVENT)[0] as Record<string, unknown>)["trimmed"]).toBe(
      trims.length,
    );
  });

  test("REBRIEF publishes a new bundle, so it leaves its own row — reason `rebrief`", async () => {
    const c = brain();
    seed(c);
    c.wake(BUDGET_BYTES);
    c.captureSpans({ session: "s1", scope: "proj", turns: TURNS });
    await c.submitSessionEnd(
      {
        content: "The storage split keeps canonical prose in markdown files, which any editor can read.",
        kind: "fact",
        salience: { relevance: 0.9, emotional: 0.7, predictive: 0.8 },
      },
      { session: "s1", scope: "proj" },
    );
    await c.sessionEnd({ date: "2026-01-02", budgetBytes: BUDGET_BYTES });
    expect(rowsOf(c, SELF_BRIEFING_EVENT).length).toBe(1);

    // The owner pulls the lever at a tighter ceiling: this RENDERS, TRIMS and
    // PUBLISHES, so without a row the last one in the store would describe a
    // bundle nobody is reading any more.
    const report = c.rebrief({ budgetBytes: SMALL_BUDGET_BYTES });
    expect(report.published).toBe(true);

    const rows = rowsOf(c, SELF_BRIEFING_EVENT);
    expect(rows.length).toBe(2);
    const row = rows[1] as Record<string, unknown>;
    // Named apart from the boundary's row: one is the DAY's record, this is the
    // owner mid-day, and a reader counting wake renders must tell them apart.
    expect(row["reason"]).toBe("rebrief");
    expect(row["bytes"]).toBe(report.bytes);
    expect(row["budget"]).toBe(SMALL_BUDGET_BYTES - PREFACE_RESERVE_BYTES);
    expect((row["counts"] as Record<string, number>)["identity"]).toBe(
      report.counts["identity"] ?? 0,
    );
    expect(typeof row["trimmedTotal"]).toBe("number");
  });

  test("a rebrief that REFUSES for want of a ceiling renders nothing and leaves no row", () => {
    const blind = brain();
    seed(blind);
    expect(blind.rebrief().rendered).toBe(false);
    expect(rowsOf(blind, SELF_BRIEFING_EVENT).length).toBe(0);
  });

  test("a failed appendEvent costs the ROW, never the boundary", async () => {
    const c = brain();
    seed(c);
    c.wake(BUDGET_BYTES);
    const real = c.store.appendEvent.bind(c.store);
    (c.store as unknown as { appendEvent: typeof real }).appendEvent = (input) => {
      if (input.name === SLEEP_CYCLE_EVENT || input.name === SELF_BRIEFING_EVENT) {
        throw Object.assign(new Error("locked"), { code: "SQLITE_BUSY" });
      }
      return real(input);
    };

    // The boundary RETURNS — that is the guarantee.
    const report = await c.sessionEnd({ date: "2026-01-02", budgetBytes: BUDGET_BYTES });
    expect(report.cycle.phases.length).toBe(PHASES.length);
    expect(c.events("counterpart.sleep.cycle.failed")[0]?.data?.["code"]).toBe("SQLITE_BUSY");
    expect(c.events("counterpart.self.briefing.failed")[0]?.data?.["code"]).toBe("SQLITE_BUSY");
    // And the ring event says the row did not land, rather than implying it did.
    expect(c.events("counterpart.sleep.cycle")[0]?.data?.["durable"]).toBe(false);
    expect(c.events("counterpart.self.briefing")[0]?.data?.["durable"]).toBe(false);
  });
});
