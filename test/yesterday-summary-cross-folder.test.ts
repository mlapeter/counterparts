/**
 * YESTERDAY'S DAY SUMMARY MAY MENTION OTHER FOLDERS' WORK (2026-10-25, Y2;
 * Mike's go, lightly held). Day's end tells the WHOLE day, so for someone who
 * works across folders its summary cites work from several. Until Y2 the
 * Yesterday gate (`Counterpart#daySummaryShown`) let a cite cross folders
 * only when it was marked about me, us or the owner: on the 10-25 snapshot,
 * 10-24 fell back in ~/counterparts because day's end cited one ~/motelier
 * memory marked `work`. Now a cite crosses on its folder alone, by the same
 * rule as the day's chapters and memories: this folder, or one whose scope
 * setting is on.
 *
 * Still blocked, and the wake falls back to the chapter list: a cite (or a
 * chapter, or a memory, that day) from a folder the owner turned off or
 * paused; a denied cite; a cite with no folder; and anything from another
 * folder when there is no way to read the scope setting.
 *
 * Every case runs through the real door: the `chapter` tool writes the
 * chapters, the host's scopes file says which folders are off, and the wake
 * is the one `ClaudeCodeAdapter#sessionStart` hands the session.
 *
 * Hermetic: every store is a temp dir made and removed here; every word is
 * invented placeholder prose.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ClaudeCodeAdapter } from "../src/adapters/claude-code/hooks.js";
import type { HookInput } from "../src/adapters/claude-code/hooks.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { setScope, writeScopes } from "../src/adapters/scopes.js";
import type { ScopeMode, ScopeVerdict } from "../src/adapters/scopes.js";
import { Counterpart } from "../src/core/counterpart.js";
import { DAY_SUMMARY_HELD_EVENT, YESTERDAY_SUMMARY_WORDS } from "../src/core/handoff/last-here.js";
import { SELF_TUNABLES } from "../src/core/self/tunables.js";
import { noteAskedOffOpened } from "../src/core/self/set-down.js";
import { SELF_PAGE_WRITER_EVENT, dayIsEmpty } from "../src/core/self/writer.js";

const HOUR = 3_600_000;
const BUDGET = 9_000;
const DA = "2026-10-20";
const DB = "2026-10-21";
const D0 = "2026-10-22";
const D1 = "2026-10-23";
const D2 = "2026-10-24";
const at = (ymd: string, h: number): number => Date.parse(`${ymd}T00:00:00Z`) + h * HOUR;

const S1 = "a7a7a7a7-0000-4000-8000-000000000001";
const S2 = "a7a7a7a7-0000-4000-8000-000000000002";
const S3 = "a7a7a7a7-0000-4000-8000-000000000003";
const S4 = "a7a7a7a7-0000-4000-8000-000000000004";
const READER = "b8b8b8b8-0000-4000-8000-00000000000f";
const NIGHT = "b8b8b8b8-0000-4000-8000-0000000000aa";

const S = SELF_TUNABLES as { YESTERDAY_FROM_SUMMARY: boolean; CHAPTER_SUMMARY_CLAIM: number };
const was = S.YESTERDAY_FROM_SUMMARY;
const wasClaim = S.CHAPTER_SUMMARY_CLAIM;

const CHAPTER =
  "We spent the morning on the broad beans: two rows by the fence, netted against the pigeons, the spare seed kept dry in the shed for a second sowing in three weeks.";
const TOLD = "A full day: the broad beans went in by the fence, and the bakery's oven schedule was worked out for the winter.";

let root: string;
let storeDir: string;
let config: string;
/** The reader's folder. */
let HERE: string;
/** Another folder whose work day's end cites. */
let BAKERY: string;
let clock = at(D1, 7);
const open: { close(): void }[] = [];

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(existsSync("/tmp") ? "/tmp" : tmpdir(), "cp-y2-")));
  storeDir = join(root, "store");
  config = join(root, "claude-code.json");
  HERE = join(root, "garden");
  BAKERY = join(root, "bakery");
  for (const d of [HERE, BAKERY]) mkdirSync(d, { recursive: true });
  clock = at(D1, 7);
  S.YESTERDAY_FROM_SUMMARY = true;
  // Warm enough for the Nearby lane these tests turn on (`WARM_FLOOR`, 0.35): the
  // lane's gate is what's under test. Since F1 an unmarked or work summary is born below it.
  S.CHAPTER_SUMMARY_CLAIM = 0.4;
});

afterEach(() => {
  S.YESTERDAY_FROM_SUMMARY = was;
  S.CHAPTER_SUMMARY_CLAIM = wasClaim;
  for (const c of open.splice(0)) {
    try {
      c.close();
    } catch {
      /* already closed */
    }
  }
  rmSync(root, { recursive: true, force: true });
});

function brain(selfTunables?: { HINTS_IN_WAKE: boolean }): Counterpart {
  const c = Counterpart.open({ dir: storeDir, snapshotsDir: join(root, "snaps"), budgetBytes: BUDGET, now: () => clock, timeZone: "UTC", ...(selfTunables === undefined ? {} : { selfTunables }) });
  open.push(c);
  return c;
}

/** A chapter written through the real `chapter` tool in `scope`; its id. */
async function chapterVia(o: { session: string; scope: string; date: string; hour: number; title: string }): Promise<string> {
  clock = at(o.date, o.hour);
  const c = brain();
  const s = new McpServer({ counterpart: c, session: o.session, scope: o.scope, registryDir: join(root, "registry"), now: () => clock });
  const out = (await s.call("chapter", { text: CHAPTER, title: o.title, summary: `${o.title}, done.` })).structuredContent;
  c.close();
  open.splice(open.indexOf(c), 1);
  return String(out["episodeId"]);
}

/** A memory as `remember` files it: in `scope`, at `hour` on `date`. */
function memory(c: Counterpart, o: { scope: string; session: string; date: string; hour: number; body: string; about?: "me" | "work" }): string {
  clock = at(o.date, o.hour);
  return c.store.put({ type: "memory", kind: "fact", body: o.body, origin: { session: o.session, scope: o.scope }, ...(o.about === undefined ? {} : { about: o.about }) });
}

/** Day's end's summary of `about`, as the night's closing call records it. */
function told(c: Counterpart, about: string, cites: readonly string[]): void {
  c.recordPageWriterRun({ about, mode: "session", outcome: "nothing-to-say", summary: TOLD, summaryCites: cites, session: NIGHT, run: "run-y2" });
}

/** The host's scopes file: each named folder set to its mode. */
function scopes(modes: Readonly<Record<string, ScopeMode>>): void {
  let reg = null;
  for (const [dir, mode] of Object.entries(modes)) reg = setScope(reg, dir, mode, { at: D1 });
  if (reg !== null) writeScopes(join(root, "scopes.json"), reg);
}

/** The wake SessionStart hands a session opening in HERE on D2; `configPath` null for a host with no scope setting to read. */
function sessionStart(c: Counterpart, o: { configPath?: string | null } = {}): string {
  clock = at(D2, 8);
  c.rebrief({ budgetBytes: BUDGET, at: D2 });
  clock = at(D2, 9);
  const adapter = new ClaudeCodeAdapter({
    counterpart: c,
    config: { dataDir: storeDir, injectionBudgetBytes: BUDGET },
    ...(o.configPath === null ? {} : { configPath: o.configPath ?? config }),
    now: () => clock,
    scope: { mode: "on", matched: HERE, entry: null } as ScopeVerdict,
    command: "/bin/true",
    args: ["runner"],
    spawner: () => ({ pid: 4242 }),
  });
  const out = adapter.sessionStart({ sessionId: READER, scope: HERE, at: D2 } as HookInput);
  expect(out.ok).toBe(true);
  return out.injection;
}

const yesterday = (wake: string): string => wake.split("\n").find((l) => l.startsWith("Yesterday")) ?? "";
const summaryLed = (wake: string): boolean => yesterday(wake).startsWith(`Yesterday, ${YESTERDAY_SUMMARY_WORDS} ${TOLD}`);

/**
 * The 10-24 shape: two chapters here on D1 (the newer is "Last here"'s, so
 * the Yesterday line lists the older), and day's end citing one plus a
 * BAKERY memory marked `work` written on D0 — so the cite is the ONLY thing
 * from BAKERY the gate sees (no BAKERY chapter or memory on D1): what holds
 * the summary back, if anything does, is the cite check.
 */
async function citeOnly(): Promise<{ c: Counterpart; here: string; work: string }> {
  const here = await chapterVia({ session: S4, scope: HERE, date: D1, hour: 8, title: "Sowing the broad beans" });
  await chapterVia({ session: S1, scope: HERE, date: D1, hour: 10, title: "Mending the cold frame" });
  const c = brain();
  const work = memory(c, { scope: BAKERY, session: S2, date: D0, hour: 14, body: "The oven schedule for the winter: two bakes a day, the second at four.", about: "work" });
  const own = c.store.list({ type: "memory", source: "episode", originRef: here, archived: false })[0] as string;
  told(c, D1, [own, work]);
  return { c, here, work };
}

describe("a work cite from another folder no longer holds the summary back", () => {
  test("the bakery's scope setting unset (on by default): SessionStart's wake opens with day's end's words", async () => {
    const { c, here } = await citeOnly();
    scopes({ [HERE]: "on" });
    const wake = sessionStart(c);
    expect(summaryLed(wake)).toBe(true);
    // The chapter list still follows the summary.
    expect(yesterday(wake)).toContain(`"Sowing the broad beans" (${here})`);
  });

  test("the bakery set on explicitly: shown too; the cite's id is not printed (only the summary's prose crosses)", async () => {
    const { c, work } = await citeOnly();
    scopes({ [HERE]: "on", [BAKERY]: "on" });
    const wake = sessionStart(c);
    expect(summaryLed(wake)).toBe(true);
    expect(wake).not.toContain(work);
  });

  test("the bakery wrote a chapter and memories that day too, all on: shown — the whole day of open folders", async () => {
    await citeOnly();
    await chapterVia({ session: S3, scope: BAKERY, date: D1, hour: 13, title: "The winter oven schedule" });
    const c = brain();
    memory(c, { scope: BAKERY, session: S3, date: D1, hour: 13, body: "The second bake moves to four from November.", about: "work" });
    scopes({ [HERE]: "on", [BAKERY]: "on" });
    expect(summaryLed(sessionStart(c))).toBe(true);
  });

  test("the page already tells the summary (2026-12-04): said once, by the page; the Yesterday line is the chapter list", async () => {
    const { c, here } = await citeOnly();
    scopes({ [HERE]: "on" });
    c.revisePage(`## Core\n\nI keep the garden's ledger.\n\n## Lately\n\n${TOLD}`, { reason: "first", by: "owner" });
    const wake = sessionStart(c);
    expect(summaryLed(wake)).toBe(false);
    expect(yesterday(wake)).toStartWith("Yesterday: ");
    expect(yesterday(wake)).toContain(`"Sowing the broad beans" (${here})`);
    expect(wake.split(TOLD).length - 1).toBe(1);
  });
});

describe("a folder the owner excluded still holds it back: the chapter-list form", () => {
  for (const mode of ["off", "paused"] as const) {
    test(`the cited work's folder ${mode}: the cite alone falls back to the chapter list`, async () => {
      const { c, here } = await citeOnly();
      scopes({ [HERE]: "on", [BAKERY]: mode });
      const wake = sessionStart(c);
      expect(summaryLed(wake)).toBe(false);
      expect(wake).not.toContain(TOLD);
      // The chapter-list form, as before Y1/Y2.
      expect(yesterday(wake)).toStartWith("Yesterday: ");
      expect(yesterday(wake)).toContain(`"Sowing the broad beans" (${here})`);
    });
  }

  test("the bakery excluded entirely — off, and it wrote a chapter that day: falls back, and none of it is named", async () => {
    const { here } = await citeOnly();
    const theirs = await chapterVia({ session: S3, scope: BAKERY, date: D1, hour: 13, title: "The winter oven schedule" });
    const c = brain();
    scopes({ [HERE]: "on", [BAKERY]: "off" });
    const wake = sessionStart(c);
    expect(summaryLed(wake)).toBe(false);
    expect(yesterday(wake)).toStartWith("Yesterday: ");
    expect(yesterday(wake)).toContain(here);
    expect(wake).not.toContain(theirs);
    expect(wake).not.toContain(TOLD);
    expect(wake).not.toContain("bakery");
    expect(yesterday(wake)).not.toContain("oven");
    // Nor its chapter's summary under "Might be relevant" (review of Y2).
    expect(wake).not.toContain("The winter oven schedule");
  });

  test("off, the bakery's chapter that day, and NOTHING of it cited: still falls back — the prose may carry it uncited", async () => {
    const here = await chapterVia({ session: S4, scope: HERE, date: D1, hour: 8, title: "Sowing the broad beans" });
    await chapterVia({ session: S1, scope: HERE, date: D1, hour: 10, title: "Mending the cold frame" });
    await chapterVia({ session: S3, scope: BAKERY, date: D1, hour: 13, title: "The winter oven schedule" });
    const c = brain();
    const own = c.store.list({ type: "memory", source: "episode", originRef: here, archived: false })[0] as string;
    told(c, D1, [own]);
    scopes({ [HERE]: "on", [BAKERY]: "off" });
    expect(summaryLed(sessionStart(c))).toBe(false);
    scopes({ [HERE]: "on", [BAKERY]: "on" });
    expect(summaryLed(sessionStart(c))).toBe(true);
  });

  test("no scope setting to read (no config): nothing from another folder crosses, so the work cite falls back", async () => {
    const { c } = await citeOnly();
    const wake = sessionStart(c, { configPath: null });
    expect(summaryLed(wake)).toBe(false);
    expect(yesterday(wake)).toStartWith("Yesterday: ");
  });

  test("a denied cite, or a cite whose memory recorded no folder, still falls back with every folder on", async () => {
    const { c, here, work } = await citeOnly();
    scopes({ [HERE]: "on", [BAKERY]: "on" });
    expect(summaryLed(sessionStart(c))).toBe(true);
    const own = c.store.list({ type: "memory", source: "episode", originRef: here, archived: false })[0] as string;
    clock = at(D0, 15);
    const nowhere = c.store.put({ type: "memory", kind: "fact", body: "The flour order comes on Tuesdays.", origin: { session: S2 }, about: "work" });
    told(c, D1, [own, nowhere]);
    expect(summaryLed(sessionStart(c))).toBe(false);
    // The bakery's work cite, then denied (an owner's removal gone dark): out.
    told(c, D1, [own, work]);
    expect(summaryLed(sessionStart(c))).toBe(true);
    c.store.appendRemovalRecord({ memoryId: work, stage: "requested", actor: "owner", reason: "test" });
    c.store.appendRemovalRecord({ memoryId: work, stage: "dark", actor: "owner", reason: "test" });
    expect(summaryLed(sessionStart(c))).toBe(false);
  });
});

/**
 * "MIGHT BE RELEVANT" KEEPS A SCOPE-OFF FOLDER'S CHAPTER SUMMARY OUT (review
 * of Y2). The published bundle chooses its hints store-wide, for no reader,
 * so until this review a chapter's summary from a folder set off was listed
 * in every other folder's SessionStart wake (Y1, which gave summaries their
 * chapter's folder, changed nothing here: before and after, it was listed).
 * The session-start assembly now leaves out a chapter's summary from another
 * folder whose scope setting is not on.
 */
// The lane is off the wake by default since WK1 (2026-10-30); these tests are of the lane, so it is on.
describe("Nearby at session start: another folder's chapter summary by that folder's scope setting", () => {
  const nearby = (wake: string): string => {
    const i = wake.indexOf("Might be relevant:");
    return i < 0 ? "" : wake.slice(i, wake.indexOf("\n\n", i) < 0 ? undefined : wake.indexOf("\n\n", i));
  };

  test("off, paused or observer: left out; on: listed; this folder's own: always listed", async () => {
    await chapterVia({ session: S4, scope: HERE, date: D1, hour: 8, title: "Sowing the broad beans" });
    await chapterVia({ session: S3, scope: BAKERY, date: D1, hour: 13, title: "The winter oven schedule" });
    const c = brain({ HINTS_IN_WAKE: true });
    scopes({ [HERE]: "on", [BAKERY]: "on" });
    const open = sessionStart(c);
    expect(nearby(open)).toContain("The winter oven schedule, done.");
    expect(nearby(open)).toContain("Sowing the broad beans, done.");
    for (const mode of ["off", "paused", "observer"] as const) {
      scopes({ [HERE]: "on", [BAKERY]: mode });
      const wake = sessionStart(c);
      expect(wake).not.toContain("The winter oven schedule");
      expect(nearby(wake)).toContain("Sowing the broad beans, done.");
    }
  });

  test("no scope setting to read: another folder's chapter summary is left out", async () => {
    await chapterVia({ session: S4, scope: HERE, date: D1, hour: 8, title: "Sowing the broad beans" });
    await chapterVia({ session: S3, scope: BAKERY, date: D1, hour: 13, title: "The winter oven schedule" });
    const c = brain({ HINTS_IN_WAKE: true });
    const wake = sessionStart(c, { configPath: null });
    expect(wake).not.toContain("The winter oven schedule");
    expect(nearby(wake)).toContain("Sowing the broad beans, done.");
  });
});

/**
 * A NIGHT ROW IS READ BY ITS ORIGINALS' FOLDERS (review of Y2): a dream's
 * merge or gist is filed under the folder the dream ran in (HERE below),
 * whatever folders its originals came from. Cited by day's end — or made
 * early in the day, which day's end reads as the day's — it would pass the
 * folder check as HERE's while its words are BAKERY's. Every row here is
 * written through the real `dream` tool.
 */
describe("a dream's merge or gist is read by its originals' folders", () => {
  /** The `dream` tool, run by the night from HERE at `hour` on `date`: one change; the made row's id. */
  async function dreamed(c: Counterpart, o: { date: string; hour: number; change: Record<string, unknown> }): Promise<string> {
    clock = at(o.date, o.hour);
    c.store.advanceClock(o.date);
    const s = new McpServer({ counterpart: c, session: NIGHT, scope: HERE, registryDir: join(root, "registry"), now: () => clock });
    const b = await s.call("dream", { phase: "begin", session: NIGHT });
    const dream = String(b.structuredContent["dream"]);
    const p = await s.call("dream", { phase: "propose", session: NIGHT, dream, changes: [o.change] });
    if (p.isError === true) throw new Error(`refused: ${JSON.stringify(b.structuredContent).slice(0, 300)} / ${JSON.stringify(p.structuredContent)}`);
    const made = (p.structuredContent["made"] as { id?: string }[] | undefined)?.[0]?.id;
    if (made === undefined) throw new Error(`nothing made: ${JSON.stringify(p.structuredContent)}`);
    await s.call("dream", { phase: "journal", session: NIGHT, dream, title: "A night", text: "A short dream." });
    return made;
  }

  /** A memory strong enough for a dream's queue, in `scope` (none: no folder recorded), lived on `date`. */
  function worked(c: Counterpart, o: { scope: string | null; date: string; body: string }): string {
    clock = at(o.date, 10);
    c.store.advanceClock(o.date);
    const day = c.store.livedDay();
    return c.store.put({
      type: "memory",
      kind: "fact",
      body: o.body,
      about: "work",
      salience: { relevance: 0.6, emotional: 0.3, predictive: 0.6 },
      physics: { birthDay: day, lastUsedDay: day },
      origin: { session: S2, ...(o.scope === null ? {} : { scope: o.scope }) },
    });
  }

  /** Two near-copies of BAKERY's work, lived two days before the summary's day. */
  function bakeryTwins(c: Counterpart): [string, string] {
    return [
      worked(c, { scope: BAKERY, date: DA, body: "The oven schedule for the winter: two bakes a day, the second at four." }),
      worked(c, { scope: BAKERY, date: DA, body: "Winter oven schedule: bake twice a day, the second bake at four." }),
    ];
  }

  /** HERE's two chapters on D1; the older one's summary memory. */
  async function hereDay(): Promise<string> {
    const here = await chapterVia({ session: S4, scope: HERE, date: D1, hour: 8, title: "Sowing the broad beans" });
    await chapterVia({ session: S1, scope: HERE, date: D1, hour: 10, title: "Mending the cold frame" });
    return here;
  }

  const ownSummary = (c: Counterpart, here: string): string => c.store.list({ type: "memory", source: "episode", originRef: here, archived: false })[0] as string;

  test("a merge of BAKERY's memories, made on D0 in HERE and cited: BAKERY off falls back; on, it shows", async () => {
    const here = await hereDay();
    const c = brain();
    const [a, b] = bakeryTwins(c);
    const merged = await dreamed(c, { date: D0, hour: 22, change: { action: "merge", ids: [a, b], text: "The winter oven schedule: two bakes a day, the second at four." } });
    // The merge is filed under its originals' folder (FS1), not the folder the dream ran in;
    // the gate still reads it by its originals.
    expect(c.store.row(merged)?.origin_scope).toBe(BAKERY);
    expect(c.store.row(merged)?.origin_ref ?? "").toStartWith("dream:");
    told(c, D1, [ownSummary(c, here), merged]);
    scopes({ [HERE]: "on", [BAKERY]: "off" });
    const wake = sessionStart(c);
    expect(summaryLed(wake)).toBe(false);
    expect(wake).not.toContain(TOLD);
    expect(yesterday(wake)).toStartWith("Yesterday: ");
    scopes({ [HERE]: "on", [BAKERY]: "on" });
    expect(summaryLed(sessionStart(c))).toBe(true);
  });

  test("a merge of a merge: followed to the first originals", async () => {
    const here = await hereDay();
    const c = brain();
    const [a, b] = bakeryTwins(c);
    const first = await dreamed(c, { date: DB, hour: 22, change: { action: "merge", ids: [a, b], text: "The winter oven schedule: two bakes a day, the second at four." } });
    const mine = worked(c, { scope: HERE, date: D0, body: "Winter baking schedule, as I noted it: two bakes, the second at four." });
    const second = await dreamed(c, { date: D0, hour: 22, change: { action: "merge", ids: [first, mine], text: "Winter: two bakes a day, the second at four." } });
    expect(JSON.parse(c.store.row(second)?.meta ?? "{}")["mergedFrom"]).toContain(first);
    told(c, D1, [ownSummary(c, here), second]);
    scopes({ [HERE]: "on", [BAKERY]: "paused" });
    expect(summaryLed(sessionStart(c))).toBe(false);
    scopes({ [HERE]: "on", [BAKERY]: "on" });
    expect(summaryLed(sessionStart(c))).toBe(true);
  });

  test("a gist drawn from BAKERY's memories and cited: off falls back; an original with no folder fails closed", async () => {
    const here = await hereDay();
    const c = brain();
    const [a, b] = bakeryTwins(c);
    const gist = await dreamed(c, { date: DB, hour: 22, change: { action: "gist", text: "Winter means two bakes a day.", sources: [a, b] } });
    expect(c.store.row(gist)?.source).toBe("dreamed");
    const own = ownSummary(c, here);
    told(c, D1, [own, gist]);
    scopes({ [HERE]: "on", [BAKERY]: "off" });
    expect(summaryLed(sessionStart(c))).toBe(false);
    scopes({ [HERE]: "on", [BAKERY]: "on" });
    expect(summaryLed(sessionStart(c))).toBe(true);
    // One original records no folder: it cannot be told, so it fails.
    const nowhere = worked(c, { scope: null, date: D0, body: "Flour arrives on Tuesdays, two sacks of it." });
    const gist2 = await dreamed(c, { date: D0, hour: 22, change: { action: "gist", text: "Tuesdays set the week's baking.", sources: [nowhere] } });
    told(c, D1, [own, gist2]);
    expect(summaryLed(sessionStart(c))).toBe(false);
  });

  test("a reflection's entry citing BAKERY's memory, written in HERE and cited: off falls back; on, it shows", async () => {
    const here = await hereDay();
    const c = brain();
    const [a] = bakeryTwins(c);
    clock = at(DB, 23);
    c.store.advanceClock(DB);
    const r = c.reflections.begin({ session: NIGHT, scope: HERE });
    if (!r.ok) throw new Error(String(r.reason));
    const done = c.reflections.finish({ reflection: r.bundle.reflection, session: NIGHT, entry: "Looking back, winter baking has a shape now.", cites: [a] });
    if (!done.ok) throw new Error(String(done.reason));
    const entry = c.store.list({ type: "memory", source: "reflection" })[0];
    if (entry === undefined) throw new Error(`no entry: ${JSON.stringify(done.outcome)}`);
    expect(c.store.row(entry)?.origin_scope).toBe(HERE);
    told(c, D1, [ownSummary(c, here), entry]);
    scopes({ [HERE]: "on", [BAKERY]: "off" });
    expect(summaryLed(sessionStart(c))).toBe(false);
    scopes({ [HERE]: "on", [BAKERY]: "on" });
    expect(summaryLed(sessionStart(c))).toBe(true);
  });

  test("uncited: a merge the night made EARLY in the day (day's end reads it as the day's) of a folder now off still falls back", async () => {
    const here = await hereDay();
    const c = brain();
    const [a, b] = bakeryTwins(c);
    await dreamed(c, { date: D1, hour: 2, change: { action: "merge", ids: [a, b], text: "The winter oven schedule: two bakes a day, the second at four." } });
    told(c, D1, [ownSummary(c, here)]);
    scopes({ [HERE]: "on", [BAKERY]: "off" });
    expect(summaryLed(sessionStart(c))).toBe(false);
    scopes({ [HERE]: "on", [BAKERY]: "on" });
    expect(summaryLed(sessionStart(c))).toBe(true);
  });
});

/**
 * THE GATE READS WHAT DAY'S END COULD HAVE BEEN HANDED (2026-10-30). The 10-29 summary
 * was written and no wake showed it: a catch-up that morning had filed a
 * write-up of an EARLIER day from a folder set off since. Day's end picks by the
 * day lived, not the day written, and cannot pick what was not there yet.
 */
describe("a row day's end was not handed does not hold the summary back", () => {
  const SECRET = "The quarter closed at a loss.";
  const held = (c: Counterpart): Record<string, unknown>[] =>
    c.store.eventLog({ name: DAY_SUMMARY_HELD_EVENT, order: "asc", limit: 20 }).map((r) => {
      const { build: _build, ...kinds } = JSON.parse(String(r.payload)) as Record<string, unknown>;
      return kinds;
    });

  /** Two chapters here on D1, and the cite day's end rests on. */
  async function ownDay(): Promise<{ own: string }> {
    const here = await chapterVia({ session: S4, scope: HERE, date: D1, hour: 8, title: "Sowing the broad beans" });
    await chapterVia({ session: S1, scope: HERE, date: D1, hour: 10, title: "Mending the cold frame" });
    const c = brain();
    const own = c.store.list({ type: "memory", source: "episode", originRef: here, archived: false })[0] as string;
    c.close();
    open.splice(open.indexOf(c), 1);
    return { own };
  }

  /** A second-hand write-up as the catch-up files it: written at `hour` on `date`, about `lived`, in the bakery. */
  function writeUp(c: Counterpart, o: { date: string; hour: number; lived: string }): string {
    clock = at(o.date, o.hour);
    return c.store.put({ type: "memory", kind: "fact", body: SECRET, happenedOn: o.lived, meta: { secondHand: true }, origin: { session: S3, scope: BAKERY } });
  }

  for (const mode of ["off", "observer"] as const) {
    test(`written that day about an earlier day, its folder ${mode}: the summary shows, and the row's words are nowhere in the wake`, async () => {
      const { own } = await ownDay();
      const c = brain();
      writeUp(c, { date: D1, hour: 7, lived: D0 });
      clock = at(D1, 22);
      told(c, D1, [own]);
      scopes({ [HERE]: "on", [BAKERY]: mode });
      const wake = sessionStart(c);
      expect(summaryLed(wake)).toBe(true);
      expect(wake).not.toContain(SECRET);
      expect(held(c)).toEqual([]);
    });
  }

  test("written after day's end told the day, about that day, its folder off: the summary shows; day's end cannot have read it", async () => {
    const { own } = await ownDay();
    const c = brain();
    clock = at(D2, 5);
    told(c, D1, [own]);
    writeUp(c, { date: D2, hour: 7, lived: D1 });
    scopes({ [HERE]: "on", [BAKERY]: "off" });
    const wake = sessionStart(c);
    expect(summaryLed(wake)).toBe(true);
    expect(wake).not.toContain(SECRET);
  });

  test("the same write-up BEFORE day's end told the day: held back, and the wake says nothing of it", async () => {
    const { own } = await ownDay();
    const c = brain();
    writeUp(c, { date: D2, hour: 4, lived: D1 });
    clock = at(D2, 5);
    told(c, D1, [own]);
    scopes({ [HERE]: "on", [BAKERY]: "off" });
    const wake = sessionStart(c);
    expect(summaryLed(wake)).toBe(false);
    expect(wake).not.toContain(TOLD);
    expect(wake).not.toContain(SECRET);
    expect(yesterday(wake)).toStartWith("Yesterday: ");
  });

  for (const mode of ["off", "observer"] as const) {
    test(`a memory lived that day in a folder set ${mode}: held back, one row per date and cause, in kinds only`, async () => {
      const { own } = await ownDay();
      const c = brain();
      memory(c, { scope: BAKERY, session: S3, date: D1, hour: 13, body: SECRET, about: "work" });
      clock = at(D1, 22);
      told(c, D1, [own]);
      scopes({ [HERE]: "on", [BAKERY]: mode });
      const wake = sessionStart(c);
      expect(summaryLed(wake)).toBe(false);
      expect(wake).not.toContain(SECRET);
      sessionStart(c);
      const rows = c.store.eventLog({ name: DAY_SUMMARY_HELD_EVENT, order: "asc", limit: 20 });
      expect(rows.length).toBe(1);
      expect(held(c)).toEqual([{ about: D1, what: "memory", why: "folder-closed" }]);
      const said = JSON.stringify(rows[0]);
      expect(said).not.toContain(root);
      expect(said).not.toContain("bakery");
      expect(said).not.toContain(TOLD);
    });
  }

  test("the row names the cause: a chapter, a cite, no scope setting, a denied cite; a shown summary and a day with none leave none", async () => {
    // A day with no summary, and one shown.
    const { own } = await ownDay();
    const c = brain();
    scopes({ [HERE]: "on" });
    expect(summaryLed(sessionStart(c))).toBe(false);
    expect(held(c)).toEqual([]);
    clock = at(D1, 22);
    told(c, D1, [own]);
    expect(summaryLed(sessionStart(c))).toBe(true);
    expect(held(c)).toEqual([]);
    // A memory of another folder, cited, with no scope setting to ask.
    clock = at(D0, 14);
    const work = c.store.put({ type: "memory", kind: "fact", body: "The oven schedule for the winter.", origin: { session: S2, scope: BAKERY }, about: "work" });
    clock = at(D1, 23);
    told(c, D1, [own, work]);
    expect(summaryLed(sessionStart(c, { configPath: null }))).toBe(false);
    expect(held(c)).toEqual([{ about: D1, what: "cite", why: "no-setting" }]);
    // The same cite, its folder off.
    scopes({ [HERE]: "on", [BAKERY]: "off" });
    expect(summaryLed(sessionStart(c))).toBe(false);
    expect(held(c)[1]).toEqual({ about: D1, what: "cite", why: "folder-closed" });
    // Denied.
    c.store.appendRemovalRecord({ memoryId: work, stage: "requested", actor: "owner", reason: "test" });
    c.store.appendRemovalRecord({ memoryId: work, stage: "dark", actor: "owner", reason: "test" });
    expect(summaryLed(sessionStart(c))).toBe(false);
    expect(held(c)[2]).toEqual({ about: D1, what: "cite", why: "denied" });
  });

  test("a chapter that day from an off folder: the row says chapter", async () => {
    const { own } = await ownDay();
    await chapterVia({ session: S3, scope: BAKERY, date: D1, hour: 13, title: "The winter oven schedule" });
    const c = brain();
    clock = at(D1, 22);
    told(c, D1, [own]);
    scopes({ [HERE]: "on", [BAKERY]: "off" });
    expect(summaryLed(sessionStart(c))).toBe(false);
    expect(held(c)).toEqual([{ about: D1, what: "chapter", why: "folder-closed" }]);
  });
});

/**
 * A LINE THE NIGHT TOOK OFF THE SELF PAGE (2026-12-23). It is saved as a memory
 * with no folder, so the gate read it as "might be private" and held the day's
 * summary on half of the days measured, though no summary was drawn from one.
 * Now day's end isn't handed such lines and may not cite them; the code compares
 * the finished summary with them, and marks it on its own row when it repeats
 * none. The gate passes over them for a marked summary alone, and holds any day
 * somebody asked for a line to go (by the writer's flag, the line, or its reason).
 * The nights run through the real doors: `dream`, `self_page`, SessionStart.
 */
describe("a line taken off the self page at night", () => {
  const LINE = "I water the seedlings before breakfast.";
  const LATER = "I count the clay pots on Sundays.";
  const KEPT = "I label every tray the day it is sown.";
  type Row = Record<string, unknown>;

  const why = (c: Counterpart): unknown[] =>
    c.store.eventLog({ name: DAY_SUMMARY_HELD_EVENT, order: "asc", limit: 20 }).map((r) => (JSON.parse(String(r.payload)) as Row)["why"]);
  const lineRow = (c: Counterpart, line = LINE): string =>
    c.store.list({ type: "memory", kind: "self", source: "reflection" }).find((id) => (JSON.parse(c.store.row(id)?.meta ?? "{}") as { setDown?: { line?: string } }).setDown?.line === line) ?? "";
  const swapSummary = (wake: string, text: string): boolean => yesterday(wake).startsWith(`Yesterday, ${YESTERDAY_SUMMARY_WORDS} ${text}`);

  /** Garden's day on D1; early that morning the night took LINE off the page (`skill`: into a skill memory). */
  async function setDownDay(o: { why?: string; named?: boolean; skill?: string; line?: string; core?: string; onRequest?: boolean } = {}): Promise<{ c: Counterpart; id: string; own: string }> {
    const here = await chapterVia({ session: S4, scope: HERE, date: D1, hour: 8, title: "Sowing the broad beans" });
    await chapterVia({ session: S1, scope: HERE, date: D1, hour: 10, title: "Mending the cold frame" });
    const c = brain();
    const line = o.line ?? LINE;
    const top = o.core === undefined ? "" : `## Core\n\n${o.core} I keep a garden.\n\n`;
    const rest = o.core === undefined ? `${LATER} ${KEPT}` : KEPT;
    clock = at(D0, 22);
    expect(c.revisePage(`${top}## Lately\n\n${line} ${rest}`, { reason: "a first page", by: "writer" }).written).toBe(true);
    clock = at(D1, 5);
    const setDown = o.named === false ? [] : [{ line, why: o.why ?? "room", ...(o.skill === undefined ? {} : { skill: o.skill }), ...(o.onRequest === true ? { onRequest: true } : {}) }];
    expect(c.revisePage(`${top}## Lately\n\n${rest}`, { reason: "the night", by: "writer", setDown }).written).toBe(true);
    const id = lineRow(c, line);
    expect(c.store.row(id)?.origin_scope).toBeNull();
    expect(c.store.row(id)?.learned_on).toBe(D1);
    const own = c.store.list({ type: "memory", source: "episode", originRef: here, archived: false })[0] as string;
    scopes({ [HERE]: "on", [BAKERY]: "on" });
    clock = at(D1, 23);
    return { c, id, own };
  }

  /** Day's end of D1 through its own doors, at 5 on D2: what it was handed, and what `self_page` answered. */
  async function daysEnd(c: Counterpart, send: Row): Promise<{ read: string; answer: Row; s: McpServer }> {
    clock = at(D2, 5);
    const s = new McpServer({ counterpart: c, session: NIGHT, scope: HERE, registryDir: join(root, "registry"), now: () => clock, env: { COUNTERPARTS_NIGHT_CHILD: "writer", COUNTERPARTS_NIGHT_RUN: "nrn_apart" } });
    const asked = (await s.call("dream", { phase: "writer", session: NIGHT })).structuredContent;
    const answer = (await s.call("self_page", { session: NIGHT, ...(send["body"] === undefined ? {} : { ifVersion: asked["ifVersion"], reason: "day's end" }), ...send })).structuredContent;
    return { read: String(asked["read"]), answer, s };
  }

  for (const reason of ["room", "retired by the newer ruling"]) {
    test(`day's end isn't handed the line; its summary shows ("${reason}")`, async () => {
      const { c, id, own } = await setDownDay({ why: reason });
      const lived = memory(c, { scope: HERE, session: S4, date: D1, hour: 9, body: "The seed tin holds enough for a second sowing." });
      const { read, answer } = await daysEnd(c, { summary: TOLD, summaryCites: [own] });
      expect(read).toContain(lived);
      expect(read).not.toContain(id);
      expect(read).not.toContain("water the seedlings");
      expect(answer["summary"]).toMatchObject({ kept: true });
      expect(summaryLed(sessionStart(c))).toBe(true);
      expect(why(c)).toEqual([]);
    });
  }

  test("one call that takes a line off and tells the day: shown when apart, held when the day repeats that very line", async () => {
    const first = await setDownDay();
    const body = `## Lately\n\n${KEPT}`;
    const a = await daysEnd(first.c, { body, setDown: [{ line: LATER, why: "room" }], summary: TOLD, summaryCites: [first.own] });
    expect(String(a.answer["setDown"])).toContain("Set down 1 line");
    expect(lineRow(first.c, LATER)).not.toBe("");
    expect(summaryLed(sessionStart(first.c))).toBe(true);
  });

  test("one call whose summary repeats the line it takes off: held", async () => {
    const { c, own } = await setDownDay();
    const text = "A full day: the beans went in, and I count the clay pots on Sundays now.";
    await daysEnd(c, { body: `## Lately\n\n${KEPT}`, setDown: [{ line: LATER, why: "room" }], summary: text, summaryCites: [own] });
    expect(swapSummary(sessionStart(c), text)).toBe(false);
    expect(why(c)).toEqual(["set-down"]);
  });

  test("asked off in a separate message, and told again in the summary: held, though the reason says only room", async () => {
    const { c, own } = await setDownDay({ line: "The greenhouse is a surprise present for Wren." });
    clock = at(D1, 9);
    memory(c, { scope: HERE, session: S4, date: D1, hour: 9, body: "Take that off your page, please." });
    const text = "A full day: the beans went in, and the greenhouse surprise present came on.";
    await daysEnd(c, { summary: text, summaryCites: [own] });
    expect(swapSummary(sessionStart(c), text)).toBe(false);
    expect(why(c)).toEqual(["set-down-request"]);
  });

  test("WHAT IT MISSES: with no request in the line, its reason or the flag, the same thing in other words shows", async () => {
    const { c, own } = await setDownDay({ line: "The greenhouse goes to Wren in May." });
    const text = "A full day: the beans went in, and Wren's glasshouse, due this spring, came on.";
    await daysEnd(c, { summary: text, summaryCites: [own] });
    expect(swapSummary(sessionStart(c), text)).toBe(true);
  });

  const asked: [string, { line?: string; why?: string; onRequest?: boolean }][] = [
    ["the writer's flag", { onRequest: true }],
    ["its reason", { why: "the owner asked me not to keep it" }],
    ["its reason, among other words", { why: "room; Wren requested it" }],
    ["the line itself", { line: "Wren is pregnant and hasn't told her mother yet." }],
  ];
  for (const [by, o] of asked) {
    test(`somebody asked for the line to go (${by}): held whatever the summary says`, async () => {
      const { c, id, own } = await setDownDay(o);
      expect((JSON.parse(c.store.row(id)?.meta ?? "{}") as { setDown: Row }).setDown["onRequest"]).toBe(true);
      const text = "A full day: the beans went in, and Wren's pregnant.";
      await daysEnd(c, { summary: text, summaryCites: [own] });
      expect(swapSummary(sessionStart(c), text)).toBe(false);
      expect(why(c)).toEqual(["set-down-request"]);
      // Nor is it offered back once it comes up again, on any day.
      c.store.updatePhysics(id, { uses: 2, lastUsedDay: c.store.livedDay() });
      expect(c.self.setDownsBack(c.selfPage()?.body ?? null)).toEqual([]);
    });
  }

  test("the flag through `self_page`, in the call that tells the day, even called a rewording: held", async () => {
    const { c, own } = await setDownDay();
    const { answer } = await daysEnd(c, { body: `## Lately\n\n${KEPT}`, setDown: [{ line: LATER, why: "reworded", onRequest: true }], summary: TOLD, summaryCites: [own] });
    expect(String(answer["setDown"])).toContain("Set down 1 line");
    expect(summaryLed(sessionStart(c))).toBe(false);
    expect(why(c)).toEqual(["set-down-request"]);
  });

  test("a row from before the flag: its words decide", async () => {
    const { c, id, own } = await setDownDay({ why: "the owner asked me not to keep it" });
    const row = c.store.row(id);
    const { onRequest, ...facts } = (JSON.parse(row?.meta ?? "{}") as { setDown: Row }).setDown;
    expect(onRequest).toBe(true);
    clock = at(D1, 6);
    c.store.put({ type: "memory", kind: "self", body: LINE, source: "reflection", meta: { setDown: facts }, origin: { ref: row?.origin_ref as string } });
    clock = at(D1, 23);
    told(c, D1, [own]);
    expect(summaryLed(sessionStart(c))).toBe(false);
    expect(why(c)).toEqual(["set-down-request"]);
  });

  /** A line taken off on DB, days before the day told; then D1 as usual. */
  async function olderLine(line: string, reason = "room"): Promise<{ c: Counterpart; old: string; own: string }> {
    clock = at(DA, 22);
    const c = brain();
    c.revisePage(`## Lately\n\n${line} ${LINE} ${KEPT}`, { reason: "a first page", by: "writer" });
    clock = at(DB, 5);
    c.revisePage(`## Lately\n\n${LINE} ${KEPT}`, { reason: "the night", by: "writer", setDown: [{ line, why: reason }] });
    const own = memory(c, { scope: HERE, session: S4, date: D1, hour: 9, body: "The seed tin holds enough for a second sowing." });
    scopes({ [HERE]: "on", [BAKERY]: "on" });
    return { c, old: lineRow(c, line), own };
  }

  test("an older line named back, opened by its id and quoted: held", async () => {
    const OLD = "The greenhouse goes to Wren in May.";
    const { c, old, own } = await olderLine(OLD);
    c.store.updatePhysics(old, { uses: 2, lastUsedDay: c.store.livedDay() });
    const text = `A full day: the beans went in. ${OLD}`;
    const { read, s } = await daysEnd(c, { summary: text, summaryCites: [own] });
    expect(read).toContain(`- ${old} · Lately · came up 2 times`);
    expect(JSON.stringify((await s.call("recall", { ids: [old] })).structuredContent)).toContain(OLD);
    expect(swapSummary(sessionStart(c), text)).toBe(false);
    expect(why(c)).toEqual(["set-down"]);
  });

  test("an older line asked off is compared like any other: it doesn't hold a day that doesn't repeat it, and isn't named back", async () => {
    const { c, old, own } = await olderLine("The greenhouse goes to Wren in May.", "the owner asked me to take it off");
    c.store.updatePhysics(old, { uses: 2, lastUsedDay: c.store.livedDay() });
    const { read } = await daysEnd(c, { summary: TOLD, summaryCites: [own] });
    expect(read).not.toContain(old);
    expect(summaryLed(sessionStart(c))).toBe(true);
  });

  const OFF = "The greenhouse goes to Wren in May.";
  const PARAPHRASE = "A full day: the beans went in, and Wren's glasshouse, due this spring, came on.";
  const doors: [string, (old: string) => Row, boolean][] = [
    ["by its id", (old) => ({ ids: [old] }), true],
    ["in the list of lines set down", () => ({ handle: "set down" }), true],
    ["by a question", () => ({ question: "greenhouse Wren May", mode: "facts" }), true],
    ["another memory's id", () => ({ ids: ["mem_000000000000"] }), false],
  ];
  for (const [how, ask, opens] of doors) {
    test(`day's end opened something by recall (${how}) and told the day in other words: ${opens ? "held, the older line having been asked off" : "shown"}`, async () => {
      const { c, old, own } = await olderLine(OFF, "the owner asked me to take it off");
      clock = at(D2, 5);
      const s = new McpServer({ counterpart: c, session: NIGHT, scope: HERE, registryDir: join(root, "registry"), now: () => clock, env: { COUNTERPARTS_NIGHT_CHILD: "writer", COUNTERPARTS_NIGHT_RUN: "nrn_open" } });
      await s.call("dream", { phase: "writer", session: NIGHT });
      clock += 1000;
      const got = JSON.stringify((await s.call("recall", ask(old))).structuredContent);
      expect(got.includes(old)).toBe(opens);
      clock += 1000;
      await s.call("self_page", { session: NIGHT, summary: PARAPHRASE, summaryCites: [own] });
      expect(swapSummary(sessionStart(c), PARAPHRASE)).toBe(!opens);
      expect(why(c)).toEqual(opens ? ["set-down"] : []);
      // What is kept says that one was opened, not which.
      expect(c.store.getMeta("self.asked_off.opened") ?? "").not.toContain(old);
    });
  }

  test("an older line nobody asked off may be opened and told in other words: shown", async () => {
    const { c, old, own } = await olderLine(OFF);
    const s = new McpServer({ counterpart: c, session: NIGHT, scope: HERE, registryDir: join(root, "registry"), now: () => clock });
    await s.call("recall", { ids: [old] });
    await daysEnd(c, { summary: PARAPHRASE, summaryCites: [own] });
    expect(swapSummary(sessionStart(c), PARAPHRASE)).toBe(true);
  });

  test("who opened it: another known session, or a night before this one, doesn't hold the day; an unknown one since the night was claimed does", async () => {
    const { c, old, own } = await olderLine(OFF, "the owner asked me to take it off");
    const tell = (): boolean => {
      c.recordPageWriterRun({ about: D1, mode: "session", outcome: "nothing-to-say", summary: PARAPHRASE, summaryCites: [own], session: NIGHT });
      return swapSummary(sessionStart(c), PARAPHRASE);
    };
    noteAskedOffOpened(c.store, old, { session: "", night: true, at: at(D1, 5) });
    clock = at(D2, 5);
    c.recordPageWriterRun({ about: D1, mode: "session", outcome: "asked", session: NIGHT });
    noteAskedOffOpened(c.store, old, { session: S2, night: false, at: at(D2, 5) + 1 });
    clock = at(D2, 5) + 2;
    expect(tell()).toBe(true);
    noteAskedOffOpened(c.store, old, { session: "", night: false, at: at(D2, 5) + 3 });
    clock = at(D2, 6);
    expect(tell()).toBe(false);
  });

  test("the record of openings won't read: held", async () => {
    const { c, own } = await olderLine(OFF, "the owner asked me to take it off");
    await daysEnd(c, { summary: PARAPHRASE, summaryCites: [own] });
    expect(swapSummary(sessionStart(c), PARAPHRASE)).toBe(true);
    c.store.setMeta("self.asked_off.opened", "{not json");
    c.recordPageWriterRun({ about: D1, mode: "session", outcome: "nothing-to-say", summary: PARAPHRASE, summaryCites: [own], session: NIGHT });
    expect(swapSummary(sessionStart(c), PARAPHRASE)).toBe(false);
  });

  for (const fails of [true, false]) {
    test(`an opening ${fails ? "that couldn't be written down: held, though the record reads again after" : "of nothing asked off, the same way: shown"}`, async () => {
      const { c, old, own } = await olderLine(OFF, fails ? "the owner asked me to take it off" : "room");
      clock = at(D2, 5);
      const s = new McpServer({ counterpart: c, session: NIGHT, scope: HERE, registryDir: join(root, "registry"), now: () => clock, env: { COUNTERPARTS_NIGHT_CHILD: "writer", COUNTERPARTS_NIGHT_RUN: "nrn_unwritten" } });
      await s.call("dream", { phase: "writer", session: NIGHT });
      c.store.setMeta("self.asked_off.opened", "{not json");
      await s.call("recall", { ids: [old] });
      c.store.setMeta("self.asked_off.opened", "[]");
      expect((await s.call("self_page", { session: NIGHT, summary: PARAPHRASE, summaryCites: [own] })).structuredContent["summary"]).toMatchObject({ kept: true });
      expect(swapSummary(sessionStart(c), PARAPHRASE)).toBe(!fails);
    });
  }

  test("a line back on the page word for word is no longer set down: the summary may say it", async () => {
    const OLD = "The greenhouse goes to Wren in May.";
    const { c, own } = await olderLine(OLD);
    clock = at(D0, 9);
    c.revisePage(`## Lately\n\n${OLD} ${LINE} ${KEPT}`, { reason: "back", by: "writer" });
    const text = "A full day: the beans went in, and the greenhouse goes to Wren.";
    await daysEnd(c, { summary: text, summaryCites: [own] });
    expect(swapSummary(sessionStart(c), text)).toBe(true);
  });

  const near: [string, string, string][] = [
    ["one name", "I trust Wren.", "A full day: I still trust Wren with the beans."],
    ["no spaces between words", "温室是给小燕的.", "今天很忙，温室是给小燕的。"],
    ["another alphabet", "온실은 지수에게 줄 것이다.", "오늘: 온실은 지수에게 줄 것이다."],
    ["the same accent written two ways", "Le café de Zoé ouvre lundi.".normalize("NFD"), "Journée pleine. Le café de Zoé ouvre lundi."],
  ];
  for (const [what, line, text] of near) {
    test(`repeated: ${what}: held`, async () => {
      const { c, own } = await olderLine(line);
      await daysEnd(c, { summary: text, summaryCites: [own] });
      expect(swapSummary(sessionStart(c), text)).toBe(false);
      expect(why(c)).toEqual(["set-down"]);
    });
  }

  test("a cited set-down line is refused, with why; the summary is kept, and held", async () => {
    const { c, id, own } = await setDownDay();
    const { answer } = await daysEnd(c, { summary: TOLD, summaryCites: [own, id] });
    expect(answer["summary"]).toMatchObject({ kept: true, cites: 1 });
    expect(answer["refusedSummaryCites"]).toEqual([id]);
    expect(String(answer["refusedSummaryCitesWhy"])).toContain("taken off your self page");
    expect(summaryLed(sessionStart(c))).toBe(false);
    expect(why(c)).toEqual(["set-down"]);
  });

  test("a held summary carried onto a page written after it stays held", async () => {
    const { c, id, own } = await setDownDay();
    const { s } = await daysEnd(c, { summary: TOLD, summaryCites: [own, id] });
    const page = (await s.call("self_page", {})).structuredContent;
    const wrote = (await s.call("self_page", { session: NIGHT, body: `## Lately\n\n${KEPT}`, ifVersion: page["version"], reason: "day's end" })).structuredContent;
    expect(wrote["stored"]).toBe(true);
    expect(summaryLed(sessionStart(c))).toBe(false);
  });

  test("a line moved to a skill: the skill isn't handed over either; the summary shows apart from it, and is held repeating it", async () => {
    const { c, own } = await setDownDay({ skill: "Seedling care: soak trays from below at dawn." });
    const skill = c.store.list({ type: "memory", kind: "skill", source: "reflection" })[0] as string;
    const { read } = await daysEnd(c, { summary: TOLD, summaryCites: [own] });
    expect(read).not.toContain(skill);
    expect(summaryLed(sessionStart(c))).toBe(true);
    const text = "A full day: we soak trays from below.";
    clock = at(D2, 6);
    c.recordPageWriterRun({ about: D1, mode: "session", outcome: "nothing-to-say", summary: text, summaryCites: [own] });
    expect(swapSummary(sessionStart(c), text)).toBe(false);
  });

  test("a line moved to a skill that already stood: that skill's words are compared too", async () => {
    clock = at(DA, 9);
    const before = brain();
    before.store.put({ type: "memory", kind: "skill", body: "Seedling care: soak trays from below at dawn.", origin: { session: S4, scope: HERE } });
    const { c, own } = await setDownDay({ skill: "Seedling care: soak trays from below at dawn." });
    expect(c.store.list({ type: "memory", kind: "skill", source: "reflection" })).toEqual([]);
    const text = "A full day: we soak trays from below.";
    await daysEnd(c, { summary: text, summaryCites: [own] });
    expect(swapSummary(sessionStart(c), text)).toBe(false);
  });

  test("a line set down after the day was told: compared again at the wake, so held when repeated", async () => {
    const { c, own } = await setDownDay({ core: "I count the clay pots on Sundays." });
    const text = "A full day: the beans went in, and the clay pots on Sundays were counted.";
    await daysEnd(c, { summary: text, summaryCites: [own] });
    expect(swapSummary(sessionStart(c), text)).toBe(true);
    clock = at(D2, 5) + 60_000;
    expect(c.revisePage(`## Core\n\nI keep a garden.\n\n## Lately\n\n${KEPT}`, { reason: "the reflection", by: "reflection", setDown: [{ line: "I count the clay pots on Sundays.", why: "room" }] }).written).toBe(true);
    // Every content word the two share, in a row: "clay pots sundays".
    expect(swapSummary(sessionStart(c), text)).toBe(false);
    expect(why(c)).toEqual(["set-down"]);
  });

  test("a row from before the mark, and one whose words were changed after it: held, as today", async () => {
    const { c, own } = await setDownDay();
    const { payload } = (() => {
      told(c, D1, [own]);
      return c.store.eventLog({ name: SELF_PAGE_WRITER_EVENT, order: "desc", limit: 1 })[0] as { payload: string };
    })();
    const row = JSON.parse(payload) as Row;
    expect(String(row["apart"]).length).toBeGreaterThan(3);
    expect(summaryLed(sessionStart(c))).toBe(true);
    const { apart, ...old } = row;
    clock = at(D2, 5);
    c.store.appendEvent({ name: SELF_PAGE_WRITER_EVENT, day: c.store.livedDay(), payload: old });
    expect(summaryLed(sessionStart(c))).toBe(false);
    clock = at(D2, 6);
    const edited = `${TOLD} And more.`;
    c.store.appendEvent({ name: SELF_PAGE_WRITER_EVENT, day: c.store.livedDay(), payload: { ...old, summary: edited, apart } });
    expect(swapSummary(sessionStart(c), edited)).toBe(false);
    expect(why(c)).toEqual(["night-origins"]);
  });

  type Put = Parameters<Counterpart["store"]["put"]>[0];
  const lookAlikes: [string, (meta: Row, page: string) => Put][] = [
    ["its facts, not the page's row behind it", (meta) => ({ type: "memory", kind: "self", body: LINE, source: "reflection", meta, origin: { session: S4 } })],
    ["the page's row behind it, no facts that read", (_m, page) => ({ type: "memory", kind: "self", body: "The safe is behind the oven.", source: "reflection", meta: { setDown: true }, origin: { ref: page } })],
    ["a skill no set-down line names", (_m, page) => ({ type: "memory", kind: "skill", body: "The safe is behind the oven.", source: "reflection", origin: { ref: page } })],
    ["a plain memory with no folder", () => ({ type: "memory", kind: "fact", body: "The safe is behind the oven." })],
  ];
  for (const [what, make] of lookAlikes) {
    test(`the mark passes over nothing else (${what}): held`, async () => {
      const { c, id, own } = await setDownDay();
      told(c, D1, [own]);
      expect(summaryLed(sessionStart(c))).toBe(true);
      const row = c.store.row(id);
      clock = at(D1, 12);
      c.store.put(make(JSON.parse(row?.meta ?? "{}") as Row, row?.origin_ref as string));
      expect(summaryLed(sessionStart(c))).toBe(false);
      expect(why(c)).toEqual([what.startsWith("a plain") ? "no-folder" : "night-origins"]);
    });
  }

  test("a day that holds only a line taken off the page is an empty day: nothing to tell", async () => {
    const c = brain();
    clock = at(D0, 22);
    c.revisePage(`## Lately\n\n${LINE} ${KEPT}`, { reason: "a first page", by: "writer" });
    clock = at(D1, 5);
    c.revisePage(`## Lately\n\n${KEPT}`, { reason: "the night", by: "writer", setDown: [{ line: LINE, why: "room" }] });
    expect(c.store.row(lineRow(c))?.learned_on).toBe(D1);
    expect(dayIsEmpty(c.store, D1)).toBe(true);
    memory(c, { scope: HERE, session: S4, date: D1, hour: 9, body: "The seed tin holds enough for a second sowing." });
    expect(dayIsEmpty(c.store, D1)).toBe(false);
  });

  test("the line archived since: held", async () => {
    const { c, id, own } = await setDownDay();
    told(c, D1, [own]);
    c.store.archive(id, "merged");
    expect(summaryLed(sessionStart(c))).toBe(false);
  });

  test("the line deleted since: held", async () => {
    const { c, id, own } = await setDownDay();
    told(c, D1, [own]);
    c.store.appendRemovalRecord({ memoryId: id, stage: "requested", actor: "owner", reason: "test" });
    c.store.appendRemovalRecord({ memoryId: id, stage: "dark", actor: "owner", reason: "test" });
    expect(summaryLed(sessionStart(c))).toBe(false);
  });

  test("the line revised since: held", async () => {
    const { c, id, own } = await setDownDay();
    told(c, D1, [own]);
    c.store.revise(id, { body: "The safe is behind the oven." });
    expect(summaryLed(sessionStart(c))).toBe(false);
  });

  test("a folder turned off that day still holds a marked summary", async () => {
    const { c, own } = await setDownDay();
    memory(c, { scope: BAKERY, session: S2, date: D1, hour: 14, body: "The second bake moves to four from November." });
    clock = at(D1, 23);
    told(c, D1, [own]);
    expect(summaryLed(sessionStart(c))).toBe(true);
    scopes({ [HERE]: "on", [BAKERY]: "off" });
    expect(summaryLed(sessionStart(c))).toBe(false);
    expect(why(c)).toEqual(["folder-closed"]);
  });
});
