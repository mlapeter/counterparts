/**
 * AN OLD FACT KEEPS ITS LABEL AFTER ITS REPLACEMENT IS FORGOTTEN (2026-12-22,
 * `recall/standing.ts#labelHead`). "Earlier (now …)" used to vanish the night
 * sleep let the replacement go, and the old fact read as true today.
 *
 * Through the doors: saves by `remember`, forgetting by the sleep cycle, folds
 * by the dream tool, deletes by `remember`'s own and the owner's, turns by the
 * UserPromptSubmit hook, questions by `recall`. No model is called. Hermetic: a
 * temp dir made and removed here; every person invented.
 */
import { afterEach, beforeEach, describe, expect, setSystemTime, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { toHookInput } from "../src/adapters/claude-code/bin/hook.js";
import { openAdapter } from "../src/adapters/claude-code/index.js";
import { ownerRemoval } from "../src/adapters/cli/removal.js";
import type { AdapterConfig } from "../src/adapters/config.js";
import { sourceOf } from "../src/adapters/dashboard/source.js";
import { CORRECTION_ERASED } from "../src/adapters/dashboard/web/views/archive-words.js";
import { memoryListView } from "../src/adapters/dashboard/web/views/memories.js";
import { memoryDetail } from "../src/adapters/dashboard/web/views/memory.js";
import { newestWritten } from "../src/adapters/dashboard/web/views/today.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { scopesPath } from "../src/adapters/scopes.js";
import { Counterpart } from "../src/core/counterpart.js";
import { sinceLastNight } from "../src/core/counterpart-wake-news.js";
import { CORRECTED_ARCHIVE_REASON, FORGOTTEN_REASONS, HEAD_MAX_STEPS, SAME_SAID_SOURCES, earlierMarkOf, headOf, labelHead, standingOf } from "../src/core/recall/index.js";
import { CORRECTED_REASON, DREAM_MERGE_SOURCE, RETELL_SOURCE, settle, writeNeighbours } from "../src/core/reconsolidation.js";
import { TUNABLES as SCHEMAS } from "../src/core/schemas/index.js";
import { PRUNE_ARCHIVE_REASON, runCycle } from "../src/core/sleep/index.js";
import type { Store } from "../src/core/store/index.js";
import { addDays } from "../src/core/time.js";
import { FOLD_SOURCE } from "../src/core/types.js";
import { findable } from "./store-fixture.js";

const ZONE = "UTC";
const START = "2026-10-30";
const WRITER = "a7a7a7a7-0000-4000-8000-000000000003";
const NIGHT = "b8b8b8b8-0000-4000-8000-0000000000ab";

let root: string;
let HERE: string;
let today: string;
const closers: { close(): void }[] = [];

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(existsSync("/tmp") ? "/tmp" : tmpdir(), "cp-earlier-fade-")));
  writeFileSync(join(root, "config.json"), "{}\n");
  HERE = join(root, "garden");
  mkdirSync(HERE, { recursive: true });
  today = START;
  setSystemTime(new Date(`${today}T15:00:00.000Z`));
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
  rmSync(root, { recursive: true, force: true });
});

type Adapter = ReturnType<typeof openAdapter>;

function adapter(extra: Partial<AdapterConfig> = {}): Adapter {
  const a = openAdapter(
    { dataDir: join(root, "store"), injectionBudgetBytes: 9_000, timeZone: ZONE, ...extra },
    { command: "/bin/true", args: ["runner"], spawner: () => ({ pid: 1 }), embedder: null, configPath: join(root, "config.json") },
  );
  closers.push(a.counterpart);
  const store = findable(a.counterpart.store);
  for (let i = 0; i < 120; i++) store.put({ type: "memory", kind: "fact", body: `Unrelated record ${String(i)} about item${String(i)} and widget${String(i)}.` });
  return a;
}

function server(a: Adapter, session = WRITER, env?: Record<string, string>): McpServer {
  return new McpServer({ counterpart: a.counterpart, session, scope: HERE, registryDir: root, ...(env === undefined ? {} : { env, scopesFile: scopesPath(join(root, "config.json")) }) });
}

async function remember(a: Adapter, args: Record<string, unknown>): Promise<string> {
  const r = await server(a).call("remember", args);
  expect(r.isError).not.toBe(true);
  const id = r.structuredContent["id"] as string;
  // Worded apart so a turn reaches only the old one: the door then holds the settle and asks for it.
  if ((r.structuredContent["settled"] as { held?: boolean } | undefined)?.held === true) {
    const done = await server(a).call("remember", { settle: { holds: id, over: args["updates"], how: args["how"], why: "it moved" } });
    expect(done.isError).not.toBe(true);
  }
  return id;
}

/** Nights, one a day, by the sleep cycle, until every id has been let go. */
function forget(a: Adapter, ...ids: string[]): void {
  const store = a.counterpart.store;
  for (let i = 0; i < 120; i++) {
    if (ids.every((id) => store.row(id)?.archived === 1)) break;
    today = addDays(today, 1);
    setSystemTime(new Date(`${today}T15:00:00.000Z`));
    runCycle({ store: store as never, date: today });
  }
  for (const id of ids) expect(store.row(id)?.archived_reason).toBe(PRUNE_ARCHIVE_REASON);
}

function prompt(a: Adapter, session: string, text: string) {
  return a.userPromptSubmit(
    toHookInput(
      { session_id: session, hook_event_name: "UserPromptSubmit", cwd: HERE, prompt: text },
      { scope: HERE, timeZone: ZONE, env: { CLAUDE_CODE_ENTRYPOINT: "cli", CLAUDE_CODE_SESSION_ATTENDED: "1" }, dataDir: join(root, "store") },
    ),
  );
}

function wake(a: Adapter, session: string): string {
  return JSON.stringify(
    a.sessionStart(toHookInput({ session_id: session, hook_event_name: "SessionStart", cwd: HERE, source: "startup" }, { scope: HERE, timeZone: ZONE, env: { CLAUDE_CODE_ENTRYPOINT: "cli", CLAUDE_CODE_SESSION_ATTENDED: "1" }, dataDir: join(root, "store") })),
  );
}

async function facts(a: Adapter, question: string): Promise<string> {
  const r = await server(a, "c9c9c9c9-0000-4000-8000-000000000001").call("recall", { question, mode: "facts" });
  return String(r.structuredContent["answer"]);
}

const lineWith = (text: string, needle: string): string => text.split("\n").find((l) => l.includes(needle)) ?? "";

const OLD = "Quokkaberry jam is kept on the pantry's top shelf";
const ASK = "Where is the quokkaberry jam kept, on which pantry shelf?";
const MIDDLE = "The Tamsley jars went to the garage for a while";
const LATEST = "Mrs. Tamsley's preserves all live in the cellar now";

/** Felt enough to outlast the others. */
const old = (a: Adapter): Promise<string> =>
  remember(a, { title: OLD, text: "The quokkaberry jam is kept in the pantry, on the top shelf, behind the flour.", salience: 1, feelings: [{ whose: "owner", emotion: "joy", strength: 1, carried_by: "the jam" }] });
const routine = (a: Adapter, title: string, text: string, extra: Record<string, unknown> = {}): Promise<string> => remember(a, { title, text, salience: 0, ...extra });

/** Asked in chat: opened, then deleted, which holds it. */
async function hold(a: Adapter, id: string): Promise<void> {
  const s = server(a);
  await s.call("recall", { ids: [id] });
  await s.call("remember", { remove: { id } });
  expect(a.counterpart.store.holdState(id)).not.toBeNull();
}

/** The dream folds `sources` into one summary; its id. */
async function foldOf(a: Adapter, sources: readonly string[]): Promise<string> {
  const s = server(a, NIGHT, { COUNTERPARTS_NIGHT_CHILD: "dream", COUNTERPARTS_NIGHT_RUN: "1" });
  const dream = String((await s.call("dream", { phase: "begin", session: NIGHT })).structuredContent["dream"]);
  const change = { action: "gist", fold: true, sources, title: "What holds after 5-11 October", text: "The jam has its shelf and the shed roof holds." };
  const out = (await s.call("dream", { phase: "propose", session: NIGHT, dream, changes: [change] })).structuredContent;
  expect(out["refused"] ?? []).toEqual([]);
  return String(a.counterpart.store.dreamChanges(dream).at(-1)?.ref);
}

/** `x` shows, on the prompt hook and in facts, as an ordinary current memory. */
async function unlabelled(a: Adapter, session: string, x: string): Promise<void> {
  expect(standingOf(a.counterpart.store, x)?.prefix ?? "").toBe("");
  expect(earlierMarkOf(a.counterpart.store, x)).toBeNull();
  const t = prompt(a, session, ASK);
  expect([...t.surfaced, ...t.footnotes]).toContain(x);
  expect(lineWith(t.injection, OLD)).not.toMatch(/Earlier \((now|its)/);
  const f = await facts(a, ASK);
  expect(f).toContain("CURRENT");
  expect(f).not.toContain("earlier — ");
}

const faded = (id: string): string => `Earlier (its replacement [${id}] has faded): `;

describe("the replacement was forgotten", () => {
  test("a chain of three, the middle one forgotten: every answer names the newest, and nothing is hidden", async () => {
    const a = adapter();
    const x = await old(a);
    const p = await routine(a, MIDDLE, "Everything in jars was carried out to the garage.", { updates: x, how: "changed" });
    const n = await remember(a, { title: LATEST, text: "All preserves are down in the cellar.", salience: 1, updates: p, how: "changed" });
    expect(labelHead(a.counterpart.store, x)).toEqual({ id: n, faded: false, folded: false });
    forget(a, p);
    const store = a.counterpart.store;
    expect(headOf(store, x)).toBeNull();
    expect(labelHead(store, x)).toEqual({ id: n, faded: false, folded: false });
    const t = prompt(a, "sess-middle", ASK);
    expect([...t.surfaced, ...t.footnotes]).toContain(x);
    expect(t.injection).toContain(`Earlier (now [${n}]): `);
    const f = await facts(a, ASK);
    expect(f).toContain(OLD);
    expect(f).toContain(`earlier — now ${n}`);
    expect(f).not.toContain(p);
  });

  test("every newer one forgotten: labelled so, and the id in the label opens", async () => {
    const a = adapter();
    const x = await old(a);
    const p = await routine(a, MIDDLE, "Everything in jars was carried out to the garage.", { updates: x, how: "changed" });
    const n = await routine(a, LATEST, "All preserves are down in the cellar.", { updates: p, how: "changed" });
    forget(a, p, n);
    const t = prompt(a, "sess-all", ASK);
    expect([...t.surfaced, ...t.footnotes]).toContain(x);
    expect(lineWith(t.injection, OLD)).toContain(faded(n));
    expect(await facts(a, ASK)).toContain(`earlier — its replacement ${n} has faded`);
    const opened = await server(a).call("recall", { ids: [n] });
    expect(opened.isError).not.toBe(true);
    expect(JSON.stringify(opened.structuredContent)).toContain("down in the cellar");
    // A write close to the old words lists it marked, not bare.
    const w = await remember(a, { title: "Quokkaberry jam moved shelves", text: "The quokkaberry jam is kept in the pantry on the top shelf, behind the flour, again." });
    const near = writeNeighbours(a.counterpart.store, { id: w, limit: 10 }).find((m) => m.id === x);
    expect(near?.standing).toBe(`earlier (its replacement ${n} has faded)`);
  });
});

describe("the replacement was corrected", () => {
  test("changed, then the change corrected: named by what corrected it, never by the wrong one", async () => {
    const a = adapter();
    const x = await old(a);
    const p = await remember(a, { title: MIDDLE, text: "Everything in jars was carried out to the garage.", updates: x, how: "changed" });
    const n = await remember(a, { title: LATEST, text: "All preserves are down in the cellar.", salience: 1, updates: p, how: "corrected" });
    expect(a.counterpart.store.row(p)?.archived_reason).toBe(CORRECTED_REASON);
    const t = prompt(a, "sess-corrected", ASK);
    expect([...t.surfaced, ...t.footnotes]).toContain(x);
    expect(t.injection).toContain(`Earlier (now [${n}]): `);
    expect(lineWith(t.injection, OLD)).not.toContain(p);
    const f = await facts(a, ASK);
    expect(f).toContain(`earlier — now ${n}`);
  });

  test("and the correction forgotten: the forgotten correction is named, not the wrong one", async () => {
    const a = adapter();
    const x = await old(a);
    const p = await remember(a, { title: MIDDLE, text: "Everything in jars was carried out to the garage.", updates: x, how: "changed" });
    const n = await routine(a, LATEST, "All preserves are down in the cellar.", { updates: p, how: "corrected" });
    forget(a, n);
    expect(labelHead(a.counterpart.store, x)).toEqual({ id: n, faded: true, folded: false });
    expect(standingOf(a.counterpart.store, x)?.prefix).toBe(faded(n));
  });
});

describe("the person deleted the replacement", () => {
  test("the wake's title lists pass it over: since the last night, and another folder's", async () => {
    const a = adapter();
    const x = await remember(a, { title: OLD, text: "The quokkaberry jam is kept in the pantry, on the top shelf, behind the flour.", salience: 1, about: "owner" });
    const w = await remember(a, { title: "Pantry labels are printed on Mondays", text: "The label printer runs on Mondays.", salience: 1, about: "work" });
    const p = await remember(a, { title: MIDDLE, text: "Everything in jars was carried out to the garage.", updates: x, how: "changed", salience: 0 });
    const q = await remember(a, { title: "Labels moved to midweek", text: "The printer is booked on Wednesdays.", updates: w, how: "changed", salience: 0 });
    const cp = a.counterpart;
    const gate = { named: () => true, norm: (y: string) => y, reader: null };
    const news = () => sinceLastNight(cp, today, { scope: HERE, session: "sess-z" } as never).items.map((i) => i.id);
    const away = () => [...cp["elsewhereTitles"](gate, 0, Date.now() + 1).values()].flat().map((i) => i.id);
    expect(news()).toContain(x);
    await hold(a, p);
    await hold(a, q);
    expect([news().includes(x), away().includes(w)]).toEqual([false, false]);
    for (const id of [p, q]) ownerRemoval(cp.store, { targetId: id, actor: "owner", reason: "asked", requestedAt: 0 });
    expect([news().includes(x), away().includes(w)]).toEqual([false, false]);
  });

  /** Nothing any surface says about `x` names `gone`. */
  async function unnamed(a: Adapter, session: string, x: string, gone: string, title: string): Promise<void> {
    const t = prompt(a, session, ASK);
    expect([...t.surfaced, ...t.footnotes]).toContain(x);
    const said = [t.injection, await facts(a, ASK), standingOf(a.counterpart.store, x)?.note ?? "", earlierMarkOf(a.counterpart.store, x) ?? ""].join("\n");
    expect(said).not.toContain(gone);
    expect(said).not.toContain(title);
  }

  test("held in chat, then erased: earlier still, with no id and no title", async () => {
    const a = adapter();
    const x = await old(a);
    const p = await remember(a, { title: MIDDLE, text: "Everything in jars was carried out to the garage.", updates: x, how: "changed" });
    await hold(a, p);
    await unnamed(a, "sess-held", x, p, MIDDLE);
    expect(standingOf(a.counterpart.store, x)?.prefix).toBe("Earlier (its replacement was deleted): ");
    ownerRemoval(a.counterpart.store, { targetId: p, actor: "owner", reason: "asked", requestedAt: 0 });
    await unnamed(a, "sess-erased", x, p, MIDDLE);
    // Never plain and current (2026-12-23): in the recall of a turn, and in an answer.
    expect(prompt(a, "sess-erased-2", ASK).injection).toContain("Earlier (its replacement was erased): ");
    expect(await facts(a, ASK)).toContain("earlier — its replacement was erased");
  });

  for (const how of ["changed", "corrected"] as const) {
    test(`no place shows it plain once what ${how} it is erased: a turn, both questions, by id, the wake, the dashboard`, async () => {
      const a = adapter();
      const x = await remember(a, { title: OLD, text: "The quokkaberry jam is kept in the pantry, on the top shelf, behind the flour.", salience: 1, unresolved: true });
      a.counterpart.refreshWake({ at: today, trigger: "removal" });
      // Not vacuous: while it stands, the wake carries it.
      expect(wake(a, "sess-wake-0")).toContain(OLD);
      const p = await remember(a, { title: MIDDLE, text: "Everything in jars was carried out to the garage.", updates: x, how });
      await hold(a, p);
      a.counterpart.refreshWake({ at: today, trigger: "removal" });
      expect(wake(a, "sess-wake-h")).not.toContain(OLD);
      ownerRemoval(a.counterpart.store, { targetId: p, actor: "owner", reason: "asked", requestedAt: 0 });
      a.counterpart.refreshWake({ at: today, trigger: "removal" });
      expect(wake(a, "sess-wake-1")).not.toContain(OLD);

      const label = how === "changed" ? "earlier; its replacement was erased" : "corrected; the correction was erased";
      const told = [
        ["turn", prompt(a, "sess-turn", ASK).injection],
        ["facts", await facts(a, ASK)],
        ["meaning", String((await server(a, NIGHT).call("recall", { question: "How has the quokkaberry jam been?", mode: "meaning" })).structuredContent["answer"])],
      ];
      for (const [where, said] of told) for (const l of said!.split("\n").filter((y) => y.includes(OLD))) expect([where, l, /earlier|corrected|— its replacement was erased/i.test(where === "facts" ? said! : l)]).toEqual([where, l, true]);
      if (how === "changed") expect(told.map(([, said]) => said!.includes(OLD))).toEqual([true, true, true]);
      expect(JSON.stringify((await server(a, NIGHT).call("recall", { ids: [x] })).structuredContent)).toContain(`"standing":"${label}"`);

      const seen = Counterpart.open({ dir: join(root, "store"), observer: true });
      closers.push(seen);
      const src = sourceOf(seen);
      if (how === "changed") expect(memoryListView(src, { limit: 200 }).rows.find((r) => r.id === x)?.earlier).toBe("an earlier version — the newer one was erased");
      if (how === "corrected") expect(memoryListView(src, { state: "archived" }).rows.find((r) => r.id === x)?.archived).toBe(CORRECTION_ERASED);
      expect(memoryDetail(src, x)!.timeline.some((t) => t.rel === "became" && t.reason === "erased since")).toBe(true);
      expect(newestWritten(src, 50).map((r) => r.id)).not.toContain(x);
    });
  }

  test("forgotten first, then held, then erased: no id and no title", async () => {
    const a = adapter();
    const x = await old(a);
    const p = await routine(a, MIDDLE, "Everything in jars was carried out to the garage.", { updates: x, how: "changed" });
    forget(a, p);
    expect(standingOf(a.counterpart.store, x)?.prefix).toBe(faded(p));
    await hold(a, p);
    await unnamed(a, "sess-held", x, p, MIDDLE);
    ownerRemoval(a.counterpart.store, { targetId: p, actor: "owner", reason: "asked", requestedAt: 0 });
    await unnamed(a, "sess-erased", x, p, MIDDLE);
  });

  test("past a forgotten one, the newest deleted: the forgotten one is named", async () => {
    const a = adapter();
    const x = await old(a);
    const p = await routine(a, MIDDLE, "Everything in jars was carried out to the garage.", { updates: x, how: "changed" });
    const n = await remember(a, { title: LATEST, text: "All preserves are down in the cellar.", salience: 1, updates: p, how: "changed" });
    forget(a, p);
    ownerRemoval(a.counterpart.store, { targetId: n, actor: "owner", reason: "asked", requestedAt: 0 });
    await unnamed(a, "sess-n-gone", x, n, LATEST);
    expect(standingOf(a.counterpart.store, x)?.prefix).toBe(faded(p));
  });
});

describe("a fold", () => {
  async function folded(a: Adapter): Promise<{ x: string; other: string; fold: string }> {
    const x = await old(a);
    const other = await remember(a, { title: "The shed roof is patched", text: "The shed roof was patched with tar paper and kept the rain out.", salience: 0.7 });
    return { x, other, fold: await foldOf(a, [x, other]) };
  }

  test("the summary forgotten: its part still holds, so no label", async () => {
    const a = adapter();
    const { x, fold } = await folded(a);
    expect(standingOf(a.counterpart.store, x)?.prefix).toBe(`Folded into [${fold}]: `);
    // The night's own reason; a summary outlives its parts, so it isn't waited for here.
    a.counterpart.store.archive(fold, PRUNE_ARCHIVE_REASON);
    expect(labelHead(a.counterpart.store, x)).toBeNull();
    expect(standingOf(a.counterpart.store, x)).toBeNull();
  });

  test("the summary corrected about another part: this part keeps no label", async () => {
    const a = adapter();
    const { x, fold } = await folded(a);
    await remember(a, { title: "The shed roof still leaks at one corner", text: "The shed roof leaks by the gutter; the patch did not hold.", updates: fold, how: "corrected" });
    expect(a.counterpart.store.row(fold)?.archived_reason).toBe(CORRECTED_REASON);
    await unlabelled(a, "sess-fold-corrected", x);
  });

  test("the summary changed, then forgotten: this part keeps no label", async () => {
    const a = adapter();
    const { x, fold } = await folded(a);
    await remember(a, { title: "The shed got a tin roof", text: "The shed roof is tin now.", salience: 1, updates: fold, how: "changed" });
    a.counterpart.store.archive(fold, PRUNE_ARCHIVE_REASON);
    await unlabelled(a, "sess-fold-changed", x);
  });

  test("the summary changed by a memory since forgotten: the line leads with no part, and says the summary is earlier", async () => {
    const a = adapter();
    const { fold } = await folded(a);
    const before = prompt(a, "sess-lead", ASK).injection;
    expect(before).toContain(`, in: `);
    const next = await routine(a, "That week, settled", "A new plan replaces that week.", { updates: fold, how: "changed" });
    a.counterpart.store.archive(next, PRUNE_ARCHIVE_REASON);
    const line = lineWith(prompt(a, "sess-no-lead", ASK).injection, fold);
    expect(line).toContain(faded(next));
    expect(line).not.toContain(", in: ");
  });
});

describe("back to the first one", () => {
  test("changed twice, then changed back, the two between forgotten: current again, no label", async () => {
    const a = adapter();
    const x = await old(a);
    const p = await routine(a, MIDDLE, "Everything in jars was carried out to the garage.", { updates: x, how: "changed" });
    const n = await routine(a, LATEST, "All preserves are down in the cellar.", { updates: p, how: "changed" });
    const back = await server(a).call("remember", { settle: { holds: x, over: n, how: "changed", why: "the jars came back upstairs" } });
    expect(back.isError).not.toBe(true);
    forget(a, p, n);
    await unlabelled(a, "sess-back", x);
  });
});

describe("a step further on", () => {
  test("a pair flagged before the chain and settled last, back to the first: current, no label", async () => {
    const a = adapter();
    const store = a.counterpart.store;
    const later = (h: number): void => void setSystemTime(new Date(`${today}T${String(h)}:00:00.000Z`));
    const x = await old(a);
    const p = await routine(a, MIDDLE, "Everything in jars was carried out to the garage.", { updates: x, how: "changed" });
    later(16);
    const n = await remember(a, { title: LATEST, text: "All preserves are down in the cellar.", salience: 1 });
    store.flagContradiction({ id: "ctr_early", x, y: n, source: "dream", day: store.livedDay() });
    later(17);
    const s = server(a);
    expect((await s.call("remember", { settle: { holds: n, over: p, how: "changed", why: "down to the cellar" } })).isError).not.toBe(true);
    later(18);
    expect((await s.call("remember", { settle: { holds: x, over: n, how: "changed", why: "the jars came back upstairs" } })).isError).not.toBe(true);
    forget(a, p);
    expect(store.row(n)?.archived).toBe(0);
    await unlabelled(a, "sess-flagged", x);
  });

  test("changed twice, then changed back, only the first of the two forgotten: current, no label", async () => {
    const a = adapter();
    const x = await old(a);
    const p = await routine(a, MIDDLE, "Everything in jars was carried out to the garage.", { updates: x, how: "changed" });
    const n = await remember(a, { title: LATEST, text: "All preserves are down in the cellar.", salience: 1, updates: p, how: "changed" });
    setSystemTime(new Date(`${today}T16:00:00.000Z`));
    expect((await server(a).call("remember", { settle: { holds: x, over: n, how: "changed", why: "the jars came back upstairs" } })).isError).not.toBe(true);
    forget(a, p);
    expect(a.counterpart.store.row(n)?.archived).toBe(0);
    await unlabelled(a, "sess-back-live", x);
  });

  for (const what of ["corrected", "changed, then forgotten"] as const) {
    test(`replaced, the replacement folded with something else, the fold ${what}: the replacement is still the one named`, async () => {
      const a = adapter();
      const x = await old(a);
      const p = await remember(a, { title: MIDDLE, text: "Everything in jars was carried out to the garage.", salience: 0.7, updates: x, how: "changed" });
      const other = await remember(a, { title: "The gate hinge was oiled", text: "The garden gate hinge was oiled and stopped squeaking.", salience: 0.7 });
      const fold = await foldOf(a, [p, other]);
      const next = await remember(a, { title: "The gate got a new hinge", text: "The gate hinge was replaced with a brass one.", salience: 1, updates: fold, how: what === "corrected" ? "corrected" : "changed" });
      const store = a.counterpart.store;
      if (what !== "corrected") store.archive(fold, PRUNE_ARCHIVE_REASON);
      // While the replacement is live it stands in for the old one on a turn, so the label is read by itself.
      expect(standingOf(store, x)?.prefix).toBe(`Earlier (now [${p}]): `);
      expect(prompt(a, "sess-fold-later", ASK).injection).not.toContain(OLD);
      store.archive(p, PRUNE_ARCHIVE_REASON);
      const line = lineWith(prompt(a, "sess-fold-later-2", ASK).injection, OLD);
      expect(line).toContain(faded(p));
      expect(line).not.toContain(next);
    });
  }

  test("a part whose fold is held for deletion reads as folded, the fold unnamed", async () => {
    const a = adapter();
    const x = await old(a);
    const other = await remember(a, { title: "The gate hinge was oiled", text: "The garden gate hinge was oiled and stopped squeaking.", salience: 0.7 });
    const fold = await foldOf(a, [x, other]);
    await hold(a, fold);
    const f = await facts(a, ASK);
    expect(f).toContain("folded into a later version");
    expect(f).not.toContain(fold);
    expect(prompt(a, "sess-fold-held", ASK).injection).not.toContain(fold);
  });
});

describe("the newest is held for deletion", () => {
  /** The label on the old memory names `named`, and nothing said names `gone`. */
  async function names(a: Adapter, session: string, x: string, label: string, gone: string): Promise<void> {
    const t = prompt(a, session, ASK);
    expect(lineWith(t.injection, label)).not.toBe("");
    const said = [t.injection, await facts(a, ASK), standingOf(a.counterpart.store, x)?.note ?? "", earlierMarkOf(a.counterpart.store, x) ?? ""].join("\n");
    expect(standingOf(a.counterpart.store, x)?.prefix).toBe(label);
    expect(said).not.toContain(gone);
    expect(said).not.toContain(LATEST);
  }
  const second = { title: LATEST, text: "All preserves are down in the cellar.", salience: 1, how: "changed" };

  test("the one before it is live: that one is named", async () => {
    const a = adapter();
    const x = await old(a);
    const p = await remember(a, { title: MIDDLE, text: "Everything in jars was carried out to the garage.", salience: 1, updates: x, how: "changed" });
    const n = await remember(a, { ...second, updates: p });
    await hold(a, n);
    await names(a, "sess-held-end", x, `Earlier (now [${p}]): `, n);
  });

  test("the one before it is forgotten: named as faded", async () => {
    const a = adapter();
    const x = await old(a);
    const p = await routine(a, MIDDLE, "Everything in jars was carried out to the garage.", { updates: x, how: "changed" });
    const n = await remember(a, { ...second, updates: p });
    forget(a, p);
    await hold(a, n);
    await names(a, "sess-held-faded", x, faded(p), n);
  });

  test("two replaced the same one, the newer held: the other is named", async () => {
    const a = adapter();
    const x = await old(a);
    const p = await remember(a, { title: MIDDLE, text: "Everything in jars was carried out to the garage.", salience: 1, updates: x, how: "changed" });
    const n = await remember(a, { ...second, updates: x });
    await hold(a, n);
    await names(a, "sess-held-fork", x, `Earlier (now [${p}]): `, n);
  });

  test("the middle one held: the one after it is still named", async () => {
    const a = adapter();
    const x = await old(a);
    const p = await remember(a, { title: MIDDLE, text: "Everything in jars was carried out to the garage.", salience: 1, updates: x, how: "changed" });
    const n = await remember(a, { ...second, updates: p });
    await hold(a, p);
    expect(standingOf(a.counterpart.store, x)?.prefix).toBe(`Earlier (now [${n}]): `);
    // The newest one's own "(earlier: …)" pointer is another label's; this one names only what holds.
    expect(lineWith(prompt(a, "sess-held-middle", ASK).injection, LATEST)).toContain(n);
  });
});

describe("the walk", () => {
  function chain(store: Store, count: number): string[] {
    const ids = Array.from({ length: count }, (_, i) => store.put({ type: "memory", kind: "fact", body: `Link number ${String(i)} of a long chain.` }));
    for (let i = 1; i < count; i++) expect(settle(store, { holds: ids[i] as string, over: ids[i - 1] as string, how: "changed", actor: "owner" }).ok).toBe(true);
    return ids;
  }

  test("a loop that comes back with nothing live on the way: the memory is current, no label", () => {
    const store = adapter().counterpart.store;
    const [x, p, q] = chain(store, 3) as [string, string, string];
    settle(store, { holds: x, over: q, how: "changed", actor: "owner" });
    store.archive(p, PRUNE_ARCHIVE_REASON);
    store.archive(q, PRUNE_ARCHIVE_REASON);
    expect(labelHead(store, x)).toBeNull();
  });

  test("a chain longer than the limit stops there, with a bounded number of reads", () => {
    const store = adapter().counterpart.store;
    const ids = chain(store, HEAD_MAX_STEPS + 10);
    for (const id of ids.slice(1)) store.archive(id, PRUNE_ARCHIVE_REASON);
    let reads = 0;
    const counted = {
      row: (id: string) => ((reads += 1), store.row(id)),
      contradictionsOf: (list: readonly string[]) => ((reads += 1), store.contradictionsOf(list)),
    };
    expect(labelHead(counted, ids[0] as string)).toEqual({ id: ids[HEAD_MAX_STEPS] as string, faded: true, folded: false });
    expect(reads).toBeLessThanOrEqual(4 * HEAD_MAX_STEPS + 2);
  });

  test("gone for any other reason: no label, as before", () => {
    const store = adapter().counterpart.store;
    const [x, p] = chain(store, 2) as [string, string];
    store.archive(p, "dream-undone");
    expect(labelHead(store, x)).toBeNull();
  });

  test("the reasons and sources spelled in recall are the ones written", () => {
    expect([...FORGOTTEN_REASONS].sort()).toEqual([PRUNE_ARCHIVE_REASON, SCHEMAS.FADE_REASON].sort());
    expect(CORRECTED_ARCHIVE_REASON).toBe(CORRECTED_REASON);
    expect([...SAME_SAID_SOURCES].sort()).toEqual([FOLD_SOURCE, DREAM_MERGE_SOURCE, RETELL_SOURCE].sort());
  });
});
