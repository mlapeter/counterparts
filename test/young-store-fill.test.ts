/**
 * "Might be relevant" on a store with no self page, filled from below the warm
 * floor (2026-12-23, `self/identity.ts#youngFill`, `HINTS_YOUNG_FILL`):
 *
 *   - a local store's first days, through SessionStart and the turn-end;
 *   - byte for byte as with the switch off when there is a page, or eight above
 *     the floor;
 *   - what is never filled in;
 *   - one too long for its line: marked, or left out when it limits who may be told;
 *   - the order, and that a filled line never costs one that stood without it.
 *
 * Hermetic: a fresh temp store per test, removed after; every word is invented.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ClaudeCodeAdapter } from "../src/adapters/claude-code/hooks.js";
import type { HookInput } from "../src/adapters/claude-code/hooks.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import type { ScopeVerdict } from "../src/adapters/scopes.js";
import { Counterpart } from "../src/core/counterpart.js";
import { TUNABLES as PHYSICS, strength } from "../src/core/physics/index.js";
import { holdForRemoval } from "../src/core/removal-hold.js";
import { SELF_TUNABLES, Self } from "../src/core/self/index.js";
import type { BoundaryRequest } from "../src/core/self/index.js";
import type { PutInput } from "../src/core/store/index.js";
import { WAKE_SHAPE_KEY } from "../src/core/self/tunables.js";

const DAY = 86_400_000;
const START = Date.parse("2026-12-01T09:00:00Z");
const BUDGET = 9_000;
const GARDEN = "/garden";
const FACTS = [
  "They run a small bakery with two ovens.",
  "Their daughter Priya is learning the cello.",
  "Their dog Biscuit hates thunder.",
  "They are planning a trip to Lisbon in May.",
  "They repaint the shop sign each spring.",
];

let root: string;
let clock: number;
let c: Counterpart;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-young-"));
  clock = START;
  c = Counterpart.open({ dir: join(root, "store"), snapshotsDir: join(root, "snaps"), budgetBytes: BUDGET, now: () => clock, timeZone: "UTC" });
});
afterEach(() => {
  c.close();
  rmSync(root, { recursive: true, force: true });
});

const today = (): string => new Date(clock).toISOString().slice(0, 10);
const session = (n: number): string => `d0d0d0d0-0000-4000-8000-${String(n).padStart(12, "0")}`;
const lane = (wake: string): string => wake.split("\n\n").find((p) => p.startsWith("Might be relevant:")) ?? "";
const count = (wake: string, words: readonly string[]): number => words.filter((w) => lane(wake).includes(w)).length;

function start(n: number, scope = GARDEN, budget = BUDGET): string {
  const adapter = new ClaudeCodeAdapter({
    counterpart: c,
    config: { dataDir: join(root, "store"), injectionBudgetBytes: budget },
    configPath: join(root, "claude-code.json"),
    now: () => clock,
    scope: { mode: "on", matched: scope, entry: null } as ScopeVerdict,
    command: "/bin/true",
    args: ["runner"],
    spawner: () => ({ pid: 4242 }),
  });
  return adapter.sessionStart({ sessionId: session(n), scope, at: today() } as HookInput).injection;
}
const turnEnd = async (n: number): Promise<void> => {
  await c.sessionEnd({ session: session(n), at: today() });
};
async function remember(n: number, text: string, more: Record<string, unknown> = {}, scope = GARDEN): Promise<string> {
  const s = new McpServer({ counterpart: c, session: session(n), scope, registryDir: join(root, "registry"), now: () => clock });
  const out = (await s.call("remember", { text, about: "owner", ...more })).structuredContent;
  expect(out["stored"]).toBe(true);
  return String(out["id"]);
}

/** A plain fact at a claimed salience, born on lived day 0. */
function put(body: string, claimed: number, more: Partial<PutInput> = {}): string {
  return c.store.put({ type: "memory", kind: "fact", body, about: "owner", salience: { novelty: null, relevance: 0, emotional: 0, predictive: 0, claimed }, physics: { birthDay: 0, lastUsedDay: 0 }, ...more });
}
/** One composition, with the switch on or off; pure. */
const build = (on: boolean, req: Partial<BoundaryRequest> = {}) =>
  new Self({ store: c.store, tunables: { HINTS_YOUNG_FILL: on } }).build({ budgetBytes: BUDGET, day: 3, at: today(), ...req });

describe("a local store's first days, with no self page", () => {
  test("each day's session start and publish list what was kept, a day off in between", async () => {
    start(0);
    for (const f of FACTS) await remember(0, f);
    await turnEnd(0);
    for (const d of [1, 2, 4, 5, 6]) {
      clock = START + d * DAY;
      expect([d, count(start(d), FACTS)]).toEqual([d, 5]);
      await turnEnd(d);
      expect([d, count(c.store.getMeta("self.briefing") ?? "", FACTS)]).toEqual([d, 5]);
    }
  });
});

describe("byte for byte as before", () => {
  test("a store with a page: every composition and every session start", async () => {
    start(0);
    for (const f of FACTS) await remember(0, f);
    expect(c.self.revisePage("## Who I am\n\nI am new here, and careful with small things.", { by: "session", reason: "first" }).reason).toBe("created");
    expect(c.self.page()).not.toBeNull();
    for (const d of [0, 1, 2, 3]) {
      clock = START + d * DAY;
      const wake = start(d);
      expect(lane(wake)).toBe("");
      await turnEnd(d);
      expect(build(true, { day: c.store.livedDay() })).toEqual(build(false, { day: c.store.livedDay() }));
      expect(c.store.getMeta("self.briefing.shown")).not.toContain('"fill"');
    }
  });

  test("eight or more above the floor, with weaker ones below it", () => {
    for (let i = 0; i < 9; i++) put(`A strong thing, number ${String(i)}, about the harbour.`, 0.7);
    for (const f of FACTS) put(f, 0.4);
    const on = build(true);
    expect(on.kept.hints.length).toBe(SELF_TUNABLES.HINTS_MAX);
    expect(on).toEqual(build(false));
  });

  test("a composition that filters is never filled: it has no reader a folder's setting could be asked for", () => {
    for (const f of FACTS) put(f, 0.4);
    expect(build(true, { omit: () => false })).toEqual(build(false, { omit: () => false }));
  });
});

describe("which are filled in", () => {
  test("after those above the floor: strongest first, the newest on a tie, up to eight", () => {
    const strong = put("The strong one.", 0.7);
    const ids: string[] = [];
    for (let i = 0; i < 9; i++) {
      clock += 1_000;
      ids.push(put(`Tied fact ${String(i)}.`, 0.38));
    }
    const better = put("A little stronger than the ties.", 0.4);
    expect(build(true).kept.hints).toEqual([strong, better, ...ids.slice(3).reverse()]);
  });

  test("never archived, deleted and still held, replaced, a skill, or below reach", async () => {
    const plain = put("The kettle is violet.", 0.4);
    const archived = put("The gate squeaks at dusk.", 0.4);
    c.store.archive(archived, "test");
    const held = put("The spare key is under the blue pot.", 0.4);
    expect(holdForRemoval(c.store, held).ok).toBe(true);
    const corrected = put("The dog is called Bristle.", 0.4);
    const changed = put("The bus leaves at nine.", 0.4);
    await remember(0, "The dog is called Biscuit.", { updates: corrected, how: "corrected" });
    await remember(0, "The bus leaves at ten.", { updates: changed, how: "changed" });
    const skill = put("Knead the dough twice.", 0.3, { kind: "skill" });
    const faded = put("A passing cloud.", 0.2);
    expect(strength(c.store.physicsOf(faded), 3)).toBeLessThan(PHYSICS.REACH);
    const hints = build(true).kept.hints;
    expect(hints).toContain(plain);
    for (const id of [archived, held, corrected, changed, skill, faded]) expect(hints).not.toContain(id);
  });
});

describe("a memory too long for its line", () => {
  const LONG = `Rosa is leaving the choir in spring. ${"There was a good deal more about the hall and the songs. ".repeat(6)}`;
  const ASK = "Please don't mention this to Mark.";

  test("one that limits who may be told is left out, above the floor and below it, and the next takes its place", () => {
    for (const claimed of [0.7, 0.4]) {
      const ids: string[] = [];
      for (let i = 0; i < 8; i++) ids.push(put(`Plain fact ${String(i)} at ${String(claimed)}.`, claimed - 0.01));
      const held = put(`${LONG}${ASK}`, claimed);
      const titled = put(LONG, claimed, { title: "Rosa's news, and don't tell Mark" });
      const hints = build(true).kept.hints;
      expect(hints.length).toBe(8);
      for (const id of ids) expect(hints).toContain(id);
      for (const id of [held, titled]) expect(hints).not.toContain(id);
      for (const id of [...ids, held, titled]) c.store.archive(id, "test");
    }
  });

  test("a short one is shown whole, unless only its title says who may be told", () => {
    const whole = put(`Rosa is leaving the choir.\n\n${ASK}`, 0.4);
    const title = put("Rosa is leaving the choir in the spring.", 0.4, { title: "Don't tell Mark" });
    const out = build(true);
    expect(out.kept.hints).toEqual([whole]);
    expect(out.text).toContain(`Rosa is leaving the choir. ${ASK}`);
    expect(out.kept.hints).not.toContain(title);
  });

  test("a session start says the same, by either of its shapes, and leaves out what a bundle made before this rule chose", async () => {
    const cut = put(LONG, 0.4, { title: "The choir" });
    put(`Rosa sings alto.\n\n${ASK}`, 0.4);
    const held = put(`${LONG}${ASK}`, 0.4, { title: "Rosa's news" });
    c.rebrief({ budgetBytes: BUDGET, at: today() });
    const shown = JSON.parse(c.store.getMeta("self.briefing.shown") as string) as { hints: string[] };
    expect(shown.hints).not.toContain(held);
    c.store.setMeta("self.briefing.shown", JSON.stringify({ ...shown, hints: [held, ...shown.hints] }));
    for (const shape of ["on", "off"]) {
      c.store.setMeta(WAKE_SHAPE_KEY, shape);
      const wake = start(9);
      expect(lane(wake)).toContain(`The choir … [${cut}]`);
      expect(lane(wake)).toContain(`Rosa sings alto. ${ASK}`);
      expect([shape, wake.includes("Rosa's news")]).toEqual([shape, false]);
    }
  });
});

describe("a memory the hints leave out isn't said bare by another line instead", () => {
  const MORE = "There was a good deal more about the hall and the songs. ".repeat(6);
  const ASK = "Please don't mention this to Mark.";
  const withIt = (wake: string): number => {
    const lines = wake.split("\n").filter((l) => l.includes("Rosa"));
    for (const l of lines) expect(l).toContain(ASK);
    return lines.length;
  };

  test("the last session's line quotes the next one, or none, with a page and without", async () => {
    c.store.setMeta(WAKE_SHAPE_KEY, "off");
    const stands = (wake: string): string => wake.split("\n").find((l) => l.startsWith("Where this folder stands:")) ?? "";
    start(0);
    await remember(0, `Rosa is leaving the choir. ${MORE}${ASK}`);
    clock += 1_000;
    for (const page of [false, true]) {
      if (page) expect(c.self.revisePage("## Who I am\n\nI am new here.", { by: "session", reason: "first" }).reason).toBe("created");
      await turnEnd(0);
      const wake = start(page ? 2 : 1);
      expect([page, withIt(wake)]).toEqual([page, 0]);
      expect(stands(wake)).toMatch(/, no chapter\.$/);
    }
    const boat = await remember(0, `Anselm took the boat out. ${MORE}`);
    clock += 1_000;
    await remember(0, `Rosa sings alto.\n\n${ASK}`);
    clock += 1_000;
    await turnEnd(0);
    const wake = start(3);
    withIt(wake);
    expect(stands(wake)).toContain(`no chapter — "Anselm took the boat out. …" (${boat})`);
  });

  test("\"Since yesterday, here\" says what the hints left out only with its request", async () => {
    c.store.setMeta(WAKE_SHAPE_KEY, "on");
    start(0);
    const more = { about: "world", status: "done", salience: 0.8 };
    await remember(0, `Rosa left the choir. ${MORE}${ASK}`, { ...more, title: "Rosa left the choir" });
    clock += 1_000;
    await remember(0, `The hall was painted. ${MORE}`, { ...more, title: "The hall is painted" });
    await turnEnd(0);
    clock += 60_000;
    const wake = start(1);
    expect(wake).toContain("The hall is painted");
    // It stood here bare until 2026-12-23, then was left out; now its request comes with it (`said-line.ts`).
    expect(withIt(wake)).toBe(1);
  });
});

describe("only in room nothing else wants", () => {
  test("at every budget, each line of the wake without them still stands, and nothing more is trimmed", () => {
    const words = "with a good many plain words after it so that the line is long ".repeat(3);
    for (let i = 0; i < 4; i++) put(`I am steady about thing ${String(i)}, ${words}.`, 0.9, { kind: "self", band: "identity", physics: { birthDay: 0, lastUsedDay: 0, promotedIdentity: true } });
    for (let i = 0; i < 3; i++) put(`Whether to paint door ${String(i)}, ${words}.`, 0.6, { meta: { unresolved: true } });
    for (let i = 0; i < 3; i++) put(`A strong thing ${String(i)}, ${words}.`, 0.7);
    for (let i = 0; i < 6; i++) put(`A weak thing ${String(i)}, ${words}.`, 0.4);
    expect(build(false).kept.identity.length).toBe(4);
    let filled = 0;
    let partly = 0;
    for (let budgetBytes = 300; budgetBytes <= 7_000; budgetBytes += 50) {
      const off = build(false, { budgetBytes });
      const on = build(true, { budgetBytes });
      const lines = new Set(on.text.split("\n"));
      for (const l of off.text.split("\n")) if (l !== off.header && l !== off.sentinel) expect([budgetBytes, l, lines.has(l)]).toEqual([budgetBytes, l, true]);
      expect(on.trimmed).toEqual(off.trimmed);
      expect(on.overBudget).toBe(off.overBudget);
      if (!on.overBudget) expect(on.bytes).toBeLessThanOrEqual(budgetBytes);
      const n = on.kept.hints.length - off.kept.hints.length;
      if (n > 0) filled += 1;
      if (n > 0 && n < 5) partly += 1;
    }
    expect(filled).toBeGreaterThan(0);
    expect(partly).toBeGreaterThan(0);
  });

  test("what a delivery adds after the composition stands too: the handoffs, the work lines, what is due", async () => {
    const words = "with a good many plain words after it so that the line is long and says rather more than it has to";
    start(0);
    for (let i = 0; i < 8; i++) await remember(0, `Plain thing ${String(i)} ${words}, ${words}.`);
    for (let i = 0; i < 5; i++) await remember(0, `Hinge ${String(i)} was planed ${words}.`, { about: "work", salience: 0.8, title: `Hinge ${String(i)} ${words}` });
    for (let i = 0; i < 3; i++) await remember(0, `Whether to paint door ${String(i)} ${words}.`, { unresolved: true });
    await remember(0, `The fair opens ${words}.`, { eventDate: "2026-12-04", remind: true });
    for (let n = 1; n < 4; n++) {
      clock += 60_000;
      start(n);
      const s = new McpServer({ counterpart: c, session: session(n), scope: GARDEN, registryDir: join(root, "registry"), now: () => clock });
      await s.call("session_end", { chapter: `# Day\n\nWe planed board ${String(n)} ${words}.`, title: `Board ${String(n)}`, handoff: Array.from({ length: 6 }, (_, i) => `Step ${String(n)}${String(i)} is to plane it ${words}.`).join("\n") });
    }
    await turnEnd(0);
    for (const d of [1, 2]) {
      clock = START + d * DAY;
      start(10 + d);
      await turnEnd(10 + d);
    }
    clock = START + 3 * DAY;
    start(20);
    const dir = join(root, "store");
    let n = 30;
    const seen = new Set<string>();
    let filled = 0;
    for (const shape of ["on", "off"]) {
      c.store.setMeta(WAKE_SHAPE_KEY, shape);
      for (let budget = 1_500; budget <= 9_000; budget += 500) {
        const wake = (fill: boolean): string[] => {
          c.close();
          c = Counterpart.open({ dir, snapshotsDir: join(root, "snaps"), budgetBytes: budget, now: () => clock, timeZone: "UTC" });
          (c.self.tunables as { HINTS_YOUNG_FILL: boolean }).HINTS_YOUNG_FILL = fill;
          c.rebrief({ budgetBytes: budget, at: today() });
          // The head, the counts and the sessions open now differ between any two starts.
          return start(n++, GARDEN, budget).split("\n").filter((l) => !l.startsWith("<!--") && !l.startsWith("Open here now") && !l.startsWith("Here, also open"));
        };
        const off = wake(false);
        const on = wake(true);
        for (const l of off) expect([shape, budget, l, on.includes(l)]).toEqual([shape, budget, l, true]);
        if (on.length > off.length) filled += 1;
        for (const mark of ["Hinge", "Step 3", "The fair"]) if (off.some((l) => l.includes(mark))) seen.add(`${shape} ${mark}`);
      }
    }
    expect(filled).toBeGreaterThan(10);
    for (const s of ["on Step 3", "on The fair", "off Step 3", "off Hinge", "off The fair"]) expect([...seen]).toContain(s);
  }, 60_000);
});
