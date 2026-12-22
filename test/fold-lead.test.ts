/**
 * A SUMMARY'S LINE LEADS WITH THE FOLDED MEMORY THAT MATCHED (2026-12-22,
 * `recall/fold-lead.ts`), and never with a title the turn would not have shown
 * by itself, nor one that is out of date.
 *
 * Through the doors: the parts by `remember`, the fold by the dream tool as a
 * night's child calls it, the turn by the UserPromptSubmit hook. No model is
 * called. Hermetic: a temp dir made and removed here; every person invented.
 */
import { afterEach, beforeEach, describe, expect, setSystemTime, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { toHookInput } from "../src/adapters/claude-code/bin/hook.js";
import { ownerRemoval } from "../src/adapters/cli/removal.js";
import { openAdapter } from "../src/adapters/claude-code/index.js";
import type { AdapterConfig } from "../src/adapters/config.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { scopesPath, setScope, writeScopes } from "../src/adapters/scopes.js";
import type { ScopeMode } from "../src/adapters/scopes.js";
import { TUNABLES as RECALL } from "../src/core/recall/index.js";
import { foldLeads } from "../src/core/recall/fold-lead.js";
import { LT3P_ARM } from "../src/core/recall/index.js";
import { hashArm } from "../src/core/recall/arms.js";
import { byteLength, render } from "../src/core/recall/render.js";
import type { Resolved } from "../src/core/recall/render.js";
import { settle } from "../src/core/reconsolidation.js";
import { findable } from "./store-fixture.js";

const ZONE = "UTC";
const WRITER = "a7a7a7a7-0000-4000-8000-000000000002";
const NIGHT = "b8b8b8b8-0000-4000-8000-0000000000aa";

let root: string;
let config: string;
let HERE: string;
let SHUT: string;
const closers: { close(): void }[] = [];

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(existsSync("/tmp") ? "/tmp" : tmpdir(), "cp-fold-lead-")));
  config = join(root, "config.json");
  writeFileSync(config, "{}\n");
  HERE = join(root, "garden");
  SHUT = join(root, "bakery");
  for (const d of [HERE, SHUT]) mkdirSync(d, { recursive: true });
  setSystemTime(new Date("2026-10-30T15:00:00.000Z"));
});

afterEach(() => {
  (RECALL as { FOLD_LEAD: boolean }).FOLD_LEAD = true;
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
    { command: "/bin/true", args: ["runner"], spawner: () => ({ pid: 1 }), embedder: null, configPath: config },
  );
  closers.push(a.counterpart);
  return a;
}

function setting(modes: Record<string, ScopeMode>): void {
  let reg = null;
  for (const [dir, mode] of Object.entries(modes)) reg = setScope(reg, dir, mode, { at: "2026-10-30" });
  if (reg !== null) writeScopes(scopesPath(config), reg);
}

function writer(a: Adapter, scope: string): McpServer {
  return new McpServer({ counterpart: a.counterpart, session: WRITER, scope, registryDir: root });
}

async function remember(a: Adapter, scope: string, args: Record<string, unknown>): Promise<string> {
  const r = await writer(a, scope).call("remember", args);
  expect(r.isError).not.toBe(true);
  return r.structuredContent["id"] as string;
}

/** The dream tool, as the nightly run's child calls it, in `HERE`. */
function dreamer(a: Adapter): McpServer {
  return new McpServer({
    counterpart: a.counterpart,
    session: NIGHT,
    scope: HERE,
    registryDir: root,
    scopesFile: scopesPath(config),
    env: { COUNTERPARTS_NIGHT_CHILD: "dream", COUNTERPARTS_NIGHT_RUN: "1" },
  });
}

async function begin(a: Adapter): Promise<{ s: McpServer; dream: string }> {
  const s = dreamer(a);
  const began = await s.call("dream", { phase: "begin", session: NIGHT });
  return { s, dream: String(began.structuredContent["dream"]) };
}

interface Proposed {
  id: string;
  note?: string;
}

/** One change through the door; it must land. */
async function propose(a: Adapter, s: McpServer, dream: string, change: Record<string, unknown>): Promise<Proposed> {
  const out = (await s.call("dream", { phase: "propose", session: NIGHT, dream, changes: [change] })).structuredContent;
  expect(out["refused"] ?? []).toEqual([]);
  const made = a.counterpart.store.dreamChanges(dream).at(-1);
  const note = (out["notes"] as { note: string }[] | undefined)?.[0]?.note;
  return { id: String(made?.ref), ...(note === undefined ? {} : { note }) };
}

function prompt(a: Adapter, session: string, text: string, scope: string = HERE) {
  const input = toHookInput(
    { session_id: session, hook_event_name: "UserPromptSubmit", cwd: scope, prompt: text },
    { scope, timeZone: ZONE, env: { CLAUDE_CODE_ENTRYPOINT: "cli", CLAUDE_CODE_SESSION_ATTENDED: "1" }, dataDir: join(root, "store") },
  );
  return a.userPromptSubmit(input);
}

interface Row {
  footnotes: { id: string; part?: string }[];
  surfaced: { id: string; part?: string }[];
}
function decisionRow(a: Adapter, session: string): Row {
  const row = a.counterpart.store.eventLog({ name: "recall.decision", ref: session, order: "desc", limit: 1 })[0];
  return JSON.parse(row?.payload ?? "{}") as Row;
}
function leadOf(a: Adapter, session: string, fold: string): string | undefined {
  const d = decisionRow(a, session);
  return [...d.surfaced, ...d.footnotes].find((f) => f.id === fold)?.part;
}
function lineWith(text: string, id: string): string {
  return text.split("\n").find((l) => l.includes(id)) ?? "";
}

const WALNUTS = "Tamsin: no walnuts, they make her throat itch";
const WEEK = "What holds after 5-11 October";
const ASK = "Could we put walnuts in the cake for Tamsin?";

/** Two memories saved, then a night that folds them into the week. */
async function week(a: Adapter, scope = HERE, salience: number | null = 0.7): Promise<{ walnuts: string; shed: string; fold: string }> {
  const store = findable(a.counterpart.store);
  for (let i = 0; i < 200; i++) store.put({ type: "memory", kind: "fact", body: `Unrelated record ${String(i)} about item${String(i)} and widget${String(i)}.` });
  const felt = salience === null ? {} : { salience };
  const walnuts = await remember(a, scope, { title: WALNUTS, text: "Tamsin can't have walnuts in anything: her throat itches for an hour.", ...felt });
  const shed = await remember(a, scope, { title: "The shed roof is patched", text: "The shed roof was patched with tar paper and kept the rain out.", ...felt });
  const { s, dream } = await begin(a);
  const fold = await propose(a, s, dream, { action: "gist", fold: true, sources: [walnuts, shed], title: WEEK, text: "The shed roof holds, and Tamsin keeps clear of walnuts." });
  return { walnuts, shed, fold: fold.id };
}

describe("a folded memory that matched leads its summary's line", () => {
  test("its own title and id, then the summary; the row says which; a second turn repeats nothing", async () => {
    const a = adapter();
    const w = await week(a);
    const t = prompt(a, "sess-lead", ASK);
    expect([...t.surfaced, ...t.footnotes]).toContain(w.fold);
    const line = lineWith(t.injection, w.walnuts);
    expect(line).toStartWith(`- ${WALNUTS} [${w.walnuts}], in: `);
    expect(line).not.toContain("folds in");
    expect(line).not.toContain(w.shed);
    expect(leadOf(a, "sess-lead", w.fold)).toBe(w.walnuts);
    // The part has no line or showing of its own.
    expect([...t.surfaced, ...t.footnotes]).not.toContain(w.walnuts);
    expect(prompt(a, "sess-lead", ASK).injection).not.toContain(WALNUTS);
    // Ids only in what is stored.
    for (const e of a.counterpart.store.eventLog({ name: "recall.decision" })) expect(e.payload ?? "").not.toContain("Tamsin");
  });

  test("as a footnote it reads: part [id], in: summary [id]", async () => {
    const a = adapter();
    const w = await week(a);
    const t = prompt(a, "sess-foot", ASK);
    expect(t.footnotes).toContain(w.fold);
    expect(lineWith(t.injection, w.fold)).toBe(`- ${WALNUTS} [${w.walnuts}], in: ${WEEK} [${w.fold}]`);
  });

  test("the line leads with the part the words reached, not the other", async () => {
    const a = adapter();
    const w = await week(a);
    const t = prompt(a, "sess-shed", "Is the tar paper on the shed roof still good?");
    expect(leadOf(a, "sess-shed", w.fold)).toBe(w.shed);
    expect(t.injection).not.toContain(WALNUTS);
  });

  test("the cost: the title, its id and `, in: `, less the bare ids; the switch off is the line as it was", async () => {
    const a = adapter();
    const w = await week(a);
    const on = prompt(a, "sess-on", ASK).injection;
    (RECALL as { FOLD_LEAD: boolean }).FOLD_LEAD = false;
    const off = prompt(adapter(), "sess-off", ASK).injection;
    expect(lineWith(off, w.fold)).toStartWith(`- ${WEEK} [${w.fold}] (folds in [`);
    expect(off).not.toContain(WALNUTS);
    expect(byteLength(on) - byteLength(off)).toBeLessThanOrEqual(RECALL.FOLD_LEAD_TITLE_BYTES + 10);
  });

  test("a loud line and a preference in full read the same way; a long title is clipped on its own", () => {
    const lead = { id: "mem_00000000000a", title: "n".repeat(400), titleBytes: 60, after: "", plain: null };
    const r = render(
      { turn: 1, affectFlag: false, surfaced: ["mem_00000000000b"], footnotes: [], preferences: ["mem_00000000000c"], budgetBytes: 4_000, gistBytes: 240, titleBytes: 150, pressureRatio: 0.9 },
      () => ({ title: "the week", gist: "the week's words", lead }),
    );
    const front = `- ${"n".repeat(57)}... [mem_00000000000a], in: the week's words`;
    expect(r.text.split("\n").filter((l) => l.startsWith(front))).toHaveLength(2);
  });

  test("unsettled itself (it may be out of date): the line is as before", async () => {
    const a = adapter();
    const w = await week(a);
    const doubt = await remember(a, HERE, { title: "Tamsin ate walnut bread", text: "Tamsin ate walnut bread on Sunday and was fine.", salience: 0.7 });
    a.counterpart.store.flagContradiction({ id: "ctr_doubt", x: w.walnuts, y: doubt, source: "test", day: a.counterpart.store.livedDay() });
    expect(prompt(a, "sess-doubt", ASK).injection).not.toContain(WALNUTS);
  });

  test("a rating given by the id in front is that line's", async () => {
    const a = adapter();
    const w = await week(a);
    prompt(a, "sess-rate", ASK);
    const r = a.counterpart.rateShown("sess-rate", [{ id: w.walnuts, score: 3 }]);
    expect(r.refused).toEqual([]);
    expect(r.rated.map((x) => x.id)).toEqual([w.fold]);
    // Rated by its own id as well: that one stands, and the part was not shown.
    const both = a.counterpart.rateShown("sess-rate", [{ id: w.walnuts, score: 0 }, { id: w.fold, score: 2 }]);
    expect(both.rated.map((x) => [x.id, x.score])).toEqual([[w.fold, 2]]);
    expect(both.refused.map((x) => x.reason)).toEqual(["not-shown"]);
  });
});

test("a memory drawn on, named by the id in front, credits that line", async () => {
  const a = adapter();
  const w = await week(a);
  prompt(a, "sess-drew", ASK);
  const r = a.counterpart.creditDrewOn("sess-drew", [w.walnuts]);
  expect(r.refused.filter((x) => x.reason === "not-shown")).toEqual([]);
  expect([...r.credited, ...r.refused.map((x) => x.id)]).toEqual([w.fold]);
  // Never shown at all: refused, as ever.
  expect(a.counterpart.creditDrewOn("sess-drew", [w.shed]).refused).toEqual([{ id: w.shed, reason: "not-shown" }]);
});

describe("an id read the same way by `rated` and `drewOn`", () => {
  const ME = "c9c9c9c9-0000-4000-8000-000000000003";
  /** Shown today, saved on an earlier day: a memory born today takes no credit. */
  async function shownLater(a: Adapter): Promise<{ walnuts: string; shed: string; fold: string; s: McpServer; uses: (id: string) => number }> {
    const w = await week(a);
    setSystemTime(new Date("2026-10-31T15:00:00.000Z"));
    a.counterpart.store.advanceClock("2026-10-31");
    expect(lineWith(prompt(a, ME, ASK).injection, w.fold)).toContain(`[${w.walnuts}], in: `);
    const s = new McpServer({ counterpart: a.counterpart, session: ME, scope: HERE, registryDir: root });
    return { ...w, s, uses: (id) => a.counterpart.store.row(id)?.uses ?? -1 };
  }

  test("opened, then drawn on: one use on the memory opened, none on the summary", async () => {
    const a = adapter();
    const w = await shownLater(a);
    const before = [w.uses(w.walnuts), w.uses(w.fold)];
    expect((await w.s.call("recall", { ids: [w.walnuts] })).isError).not.toBe(true);
    const out = (await w.s.call("session_end", { session: ME, memories: [], drewOn: [w.walnuts] })).structuredContent;
    expect(out["drewOn"]).toMatchObject({ credited: [] });
    // The boundary's credit pass, which is what an open counts through.
    a.counterpart.creditReferences(ME, { assistantTurns: [], expansions: [w.walnuts] });
    expect([w.uses(w.walnuts), w.uses(w.fold)]).toEqual([(before[0] as number) + 1, before[1] as number]);
    // Said again after a restart, which forgets what the tools handed over: still itself.
    expect(a.counterpart.creditDrewOn(ME, [w.walnuts]).credited).toEqual([]);
    expect(w.uses(w.fold)).toBe(before[1] as number);
  });

  test("opened, then rated: the memory opened, in its own lane", async () => {
    const a = adapter();
    const w = await shownLater(a);
    await w.s.call("recall", { ids: [w.walnuts] });
    const out = (await w.s.call("session_end", { session: ME, memories: [], rated: [{ id: w.walnuts, score: 3 }] })).structuredContent;
    expect(out["rated"]).toMatchObject({ rated: 1 });
    const row = JSON.parse(a.counterpart.store.eventLog({ name: "recall.rated", ref: ME, order: "desc", limit: 1 })[0]?.payload ?? "{}") as { ratings: unknown[] };
    expect(row.ratings).toMatchObject([{ id: w.walnuts, lane: "opened", score: 3 }]);
    // The read in CHECK-AFTER joins it to its line through the decision row's `part`.
    expect(leadOf(a, ME, w.fold)).toBe(w.walnuts);
  });

  test("not opened: both read it as the line's, and the summary has the one use", async () => {
    const a = adapter();
    const w = await shownLater(a);
    const before = [w.uses(w.walnuts), w.uses(w.fold)];
    const out = (await w.s.call("session_end", { session: ME, memories: [], drewOn: [w.walnuts], rated: [{ id: w.walnuts, score: 3 }] })).structuredContent;
    expect(out["drewOn"]).toEqual({ credited: [w.fold] });
    expect(out["rated"]).toMatchObject({ rated: 1 });
    expect([w.uses(w.walnuts), w.uses(w.fold)]).toEqual([before[0] as number, (before[1] as number) + 1]);
  });
});

describe("the bytes", () => {
  test("the leads go before anything else is cut, weakest first, and then the render is what it was without them", () => {
    const ids = ["mem_00000000000a", "mem_00000000000b", "mem_00000000000c"];
    const plain = (id: string): Resolved => ({ title: `week ${id} ${"n".repeat(60)}`, gist: "", standing: { prefix: "", suffix: " (folds in [x])" } });
    const led = (id: string): Resolved => ({
      title: plain(id).title,
      gist: "",
      lead: { id: `p${id}`, title: "t".repeat(90), titleBytes: 100, after: "", plain: { prefix: "", suffix: " (folds in [x])" } },
    });
    const at = (budgetBytes: number, f: (id: string) => Resolved) =>
      render({ turn: 1, affectFlag: false, surfaced: [], footnotes: ids, beliefs: [{ id: "bel", text: "a belief" }], budgetBytes, gistBytes: 240, titleBytes: 150, pressureRatio: 0.9 }, f);
    const all = at(9_000, led);
    expect(all.led).toEqual(ids);
    const one = at(all.bytes - 1, led);
    expect(one.trimmed).toEqual([{ lane: "lead", id: ids[2] as string }]);
    expect([one.led, one.footnotes, one.beliefs]).toEqual([ids.slice(0, 2), ids, ["bel"]]);
    // From there down: the same words, whatever the budget.
    for (let b = at(9_000, plain).bytes; b > 150; b -= 40) expect(at(b, led).text).toBe(at(b, plain).text);
  });

  test("through the hook at the default 2,048 and tighter: long summaries keep every footnote, and the row names only the parts shown", async () => {
    const a = adapter();
    const store = findable(a.counterpart.store);
    for (let i = 0; i < 200; i++) store.put({ type: "memory", kind: "fact", body: `Unrelated record ${String(i)} about item${String(i)} and widget${String(i)}.` });
    const pad = (words: string): string => `${words} ${words.split(" ").reverse().join(" ")} ${words}`.slice(0, 145);
    const weeks: [string, string][] = [
      ["carrot loaf, walnuts scraped off", "allotment gate hinge, seed potatoes chitting beside a window"],
      ["Priya's granola: walnuts swapped for pumpkin seeds before breakfast", "bicycle chain, puncture kit, brake blocks for the hill road"],
      ["bakery label lists walnuts under rye", "piano tuner, damp hammers, sheet music in the hall cupboard"],
      ["pesto night used walnuts, binned", "ferry timetable, island cottage deposit, lifejackets"],
      ["crumble topping, oats and walnuts", "passport photos, renewal form, posted from town"],
      ["grandmother's stuffing recipe calls for walnuts, chestnuts do as well", "gutter leaves, chimney sweep, loft insulation offcuts"],
    ];
    const folds: string[] = [];
    for (const [i, [ate, rest]] of weeks.entries()) {
      // A night makes at most five folds.
      if (i === 5) {
        const last = await begin(a);
        const ended = await last.s.call("dream", { phase: "journal", session: NIGHT, dream: last.dream, title: "A quiet one", text: "Seeds, trains and a very long list of cakes went by, and nothing was asked of me." }); expect(ended.isError === true ? ended : null).toBeNull();
        setSystemTime(new Date("2026-10-31T15:00:00.000Z"));
        a.counterpart.store.advanceClock("2026-10-31");
      }
      const parts = [
        await remember(a, HERE, { title: pad(`Tamsin, cake, walnuts: ${ate}`), text: `Tamsin and walnuts in cake: ${ate}.`, salience: 0.7 }),
        await remember(a, HERE, { title: `Jobs: ${rest}`, text: `Done or waiting: ${rest}.`, salience: 0.7 }),
      ];
      const { s, dream } = await begin(a);
      folds.push((await propose(a, s, dream, { action: "gist", fold: true, sources: parts, title: pad(rest), text: `What is left: ${rest}.` })).id);
    }
    for (const budget of [2_048, 1_500]) {
      const sized = { injectionBudgetBytes: budget };
      const on = prompt(adapter(sized), `sess-on-${String(budget)}`, ASK);
      const row = decisionRow(a, `sess-on-${String(budget)}`);
      (RECALL as { FOLD_LEAD: boolean }).FOLD_LEAD = false;
      const off = prompt(adapter(sized), `sess-off-${String(budget)}`, ASK);
      (RECALL as { FOLD_LEAD: boolean }).FOLD_LEAD = true;
      // The "Now:" line rides outside the recall block.
      expect(byteLength(on.injection.slice(on.injection.indexOf("<!-- counterparts:recall t=")))).toBeLessThanOrEqual(budget);
      expect([...on.surfaced, ...on.footnotes]).toEqual([...off.surfaced, ...off.footnotes]);
      const lines = [...row.surfaced, ...row.footnotes].filter((f) => folds.includes(f.id));
      expect(lines.length).toBeGreaterThanOrEqual(5);
      const led = lines.filter((f) => f.part !== undefined);
      // They all fit the default; tighter, some give way, and each that stayed is on its line.
      if (budget === 2_048) expect(led).toHaveLength(lines.length);
      else expect(led.length).toBeLessThan(lines.length);
      expect(on.injection.split(", in: ")).toHaveLength(led.length + 1);
      for (const f of led) expect(on.injection).toContain(`[${f.part as string}], in: `);
    }
  });
});

describe("LT3-P's pick, through the hook: its line is as it was, in both arms", () => {
  for (const arm of ["new", "old"] as const) {
    test(arm, async () => {
      const a = adapter({ sessionArms: true });
      const store = findable(a.counterpart.store);
      for (let i = 0; i < 200; i++) store.put({ type: "memory", kind: "fact", body: `Unrelated record ${String(i)} about item${String(i)} and widget${String(i)}.` });
      const said = { saidBy: "owner", about: "us", salience: 0.7 };
      const walnuts = await remember(a, HERE, { title: WALNUTS, text: "Tamsin can't have walnuts in anything: her throat itches for an hour.", ...said });
      const shed = await remember(a, HERE, { title: "The shed roof is patched", text: "The shed roof was patched with tar paper and kept the rain out.", ...said });
      const { s, dream } = await begin(a);
      const fold = (await propose(a, s, dream, { action: "gist", fold: true, saidBy: "owner", sources: [walnuts, shed], title: WEEK, text: "The shed roof holds, and Tamsin keeps clear of walnuts." })).id;
      setSystemTime(new Date("2026-12-16T15:00:00.000Z"));
      let me = "";
      for (let i = 0; me === ""; i++) if (hashArm(LT3P_ARM, `sess-${String(i)}`) === arm) me = `sess-${String(i)}`;
      const t = prompt(a, me, ASK);
      const row = decisionRow(a, me) as Row & { lt3p?: { picks: string[]; full: string[] } };
      expect(row.lt3p?.picks).toEqual([fold]);
      expect(row.lt3p?.full).toEqual(arm === "new" ? [fold] : []);
      expect(t.injection).not.toContain(WALNUTS);
      expect(leadOf(a, me, fold)).toBeUndefined();
      expect(lineWith(t.injection, fold)).toContain("(folds in [");
      // The id its line carries is the one a session can rate.
      expect(a.counterpart.rateShown(me, [{ id: fold, score: 3 }]).rated.map((x) => x.id)).toEqual([fold]);
      const on = t.injection;
      (RECALL as { FOLD_LEAD: boolean }).FOLD_LEAD = false;
      const other = adapter({ sessionArms: true });
      let me2 = "";
      for (let i = 0; me2 === ""; i++) if (hashArm(LT3P_ARM, `again-${String(i)}`) === arm) me2 = `again-${String(i)}`;
      expect(prompt(other, me2, ASK).injection).toBe(on);
    });
  }
});

describe("never out of date", () => {
  for (const how of ["changed", "corrected"] as const) {
    test(`folded, then ${how} by a newer memory: the old title never shows, the newer one does`, async () => {
      const a = adapter();
      const w = await week(a);
      const newer = await remember(a, HERE, { title: "Tamsin can eat walnuts after all", text: "Tamsin was tested: walnuts are fine for her, it was the almonds.", salience: 0.7 });
      expect(settle(a.counterpart.store, { holds: newer, over: w.walnuts, how, actor: "session", why: "tested" }).ok).toBe(true);
      const t = prompt(a, "sess-fix", ASK);
      expect([...t.surfaced, ...t.footnotes]).toContain(newer);
      expect(t.injection).not.toContain(WALNUTS);
      expect(leadOf(a, "sess-fix", w.fold)).toBeUndefined();
    });
  }

  test("revised through remember: the old title never shows without the newer", async () => {
    const a = adapter();
    const w = await week(a);
    const newer = await remember(a, HERE, { title: "Tamsin can eat walnuts after all", text: "Tamsin was tested: walnuts are fine for her, it was the almonds.", salience: 0.7, updates: w.walnuts });
    const t = prompt(a, "sess-rev", ASK);
    expect([...t.surfaced, ...t.footnotes]).toContain(newer);
    expect(t.injection).not.toContain(WALNUTS);
  });

  test("changed first, then folded that night: the old title never leads", async () => {
    const a = adapter();
    const store = findable(a.counterpart.store);
    for (let i = 0; i < 200; i++) store.put({ type: "memory", kind: "fact", body: `Unrelated record ${String(i)} about item${String(i)} and widget${String(i)}.` });
    const salience = 0.7;
    const old = await remember(a, HERE, { title: WALNUTS, text: "Tamsin can't have walnuts in anything: her throat itches for an hour.", salience });
    const shed = await remember(a, HERE, { title: "The shed roof is patched", text: "The shed roof was patched with tar paper and kept the rain out.", salience });
    const newer = await remember(a, HERE, { title: "Tamsin can eat walnuts after all", text: "Tamsin was tested: walnuts are fine for her, it was the almonds.", salience: 0.7 });
    settle(a.counterpart.store, { holds: newer, over: old, how: "changed", actor: "session", why: "tested" });
    const { s, dream } = await begin(a);
    const fold = await propose(a, s, dream, { action: "gist", fold: true, sources: [old, shed], title: WEEK, text: "The shed roof holds, and walnuts came up for Tamsin." });
    const t = prompt(a, "sess-first", ASK);
    expect([...t.surfaced, ...t.footnotes]).toContain(newer);
    expect(t.injection).not.toContain(WALNUTS);
    expect(leadOf(a, "sess-first", fold.id)).toBeUndefined();
  });

  test("the summary itself changed: the newer summary shows without the part's title", async () => {
    const a = adapter();
    const w = await week(a);
    const next = await remember(a, HERE, { title: "Tamsin and walnuts, settled", text: "Tamsin and walnuts: a new plan for the cake replaces that week." });
    settle(a.counterpart.store, { holds: next, over: w.fold, how: "changed", actor: "session", why: "replaced" });
    expect(prompt(a, "sess-next", ASK).injection).not.toContain(WALNUTS);
  });
});

describe("never what the turn would not show by itself", () => {
  test("deleted: held for removal, then put back, then erased", async () => {
    const a = adapter();
    const w = await week(a);
    const s = writer(a, HERE);
    await s.call("recall", { ids: [w.walnuts] });
    const held = await s.call("remember", { remove: { id: w.walnuts } });
    expect(JSON.stringify(held.structuredContent)).toContain("held");
    expect(a.counterpart.store.deniedIds()).toContain(w.walnuts);
    const t = prompt(a, "sess-held", ASK);
    expect(t.injection).not.toContain(WALNUTS);
    expect((await s.call("remember", { remove: { id: w.walnuts, undo: true } })).isError).not.toBe(true);
    expect(prompt(a, "sess-undone", ASK).injection).toContain(WALNUTS);
    ownerRemoval(a.counterpart.store, { targetId: w.walnuts, actor: "owner", reason: "asked", requestedAt: 0 });
    expect(a.counterpart.store.row(w.walnuts)?.body ?? "").toBe("");
    expect(prompt(a, "sess-gone", ASK).injection).not.toContain(WALNUTS);
  });

  test("a folder that is off: its memory's title is not carried in by the summary", async () => {
    const a = adapter();
    setting({ [HERE]: "on", [SHUT]: "on" });
    const w = await week(a, SHUT);
    expect(leadOf(a, (prompt(a, "sess-open", ASK), "sess-open"), w.fold)).toBe(w.walnuts);
    setting({ [HERE]: "on", [SHUT]: "off" });
    const t = prompt(a, "sess-shut", ASK);
    expect(t.injection).not.toContain(WALNUTS);
    expect(leadOf(a, "sess-shut", w.fold)).toBeUndefined();
  });

  test("a summary of two folders with one off: only the open folder's memory can lead", async () => {
    const a = adapter();
    setting({ [HERE]: "on", [SHUT]: "on" });
    const store = findable(a.counterpart.store);
    for (let i = 0; i < 200; i++) store.put({ type: "memory", kind: "fact", body: `Unrelated record ${String(i)} about item${String(i)} and widget${String(i)}.` });
    const walnuts = await remember(a, HERE, { title: WALNUTS, text: "Tamsin can't have walnuts in anything: her throat itches for an hour.", salience: 0.7 });
    const shed = await remember(a, SHUT, { title: "The shed roof is patched", text: "The shed roof was patched with tar paper and kept the rain out.", salience: 0.7 });
    const { s, dream } = await begin(a);
    const fold = (await propose(a, s, dream, { action: "gist", fold: true, sources: [walnuts, shed], title: WEEK, text: "The shed roof holds, and Tamsin keeps clear of walnuts." })).id;
    const both = "Do walnuts make Tamsin's throat itch for an hour, and is the shed roof patched?";
    prompt(a, "sess-both", both);
    expect(leadOf(a, "sess-both", fold)).toBe(shed);
    setting({ [HERE]: "on", [SHUT]: "off" });
    const t = prompt(a, "sess-one-off", both);
    expect(leadOf(a, "sess-one-off", fold)).toBe(walnuts);
    expect(t.injection).not.toContain("The shed roof is patched");
    expect(prompt(a, "sess-one-off-2", "Is the tar paper on the shed roof still good?").injection).not.toContain("The shed roof is patched");
  });

  test("held back by LT3-D: not named, though the gate only records the hold for a quiet one", async () => {
    const a = adapter();
    const w = await week(a);
    const input = {
      store: a.counterpart.store,
      day: a.counterpart.store.livedDay(),
      shown: [w.fold],
      candidates: [{ id: w.walnuts, head: w.fold, activation: 2 }] as never,
      verdicts: [{ id: w.walnuts, verdict: "inhibited" }] as never,
    };
    expect(foldLeads(input).get(w.fold)?.id).toBe(w.walnuts);
    expect(foldLeads({ ...input, held: new Set([w.walnuts]) }).size).toBe(0);
  });

  test("a part the fold halved below reach: hidden alone, so the line is as before", async () => {
    const a = adapter();
    const w = await week(a, HERE, null);
    const t = prompt(a, "sess-faint", ASK);
    expect([...t.surfaced, ...t.footnotes]).toContain(w.fold);
    expect(t.injection).not.toContain(WALNUTS);
    expect(t.injection).toContain("folds in [");
  });

  test("written or already shown in this session: its title does not come back", async () => {
    const a = adapter();
    const w = await week(a);
    prompt(a, WRITER, ASK);
    expect(leadOf(a, WRITER, w.fold)).toBeUndefined();
  });
});
