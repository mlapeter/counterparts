/**
 * WHAT THE WAKE'S LISTS SAY OF A MEMORY THEY DON'T PRINT WHOLE (2026-12-23, `core/said-line.ts`), list by list, on
 * both of the wake's shapes, through `remember`, `session_end` and SessionStart: a request about who may be told is
 * on the line, or the line is a neutral one with the id; anything else left out is "…" and the id; and no list loses
 * a line to a longer one. Hermetic: a fresh temp store per test, removed after; every word is invented.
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
import { laterQuote } from "../src/core/handoff/index.js";
import { newerThan, withNewer } from "../src/core/recall/standing.js";
import { FOLD_SOURCE, supersede } from "../src/core/reconsolidation.js";
import { CONDITION_LINE, HANDOFF_CONDITION_LINE, SAID_LINE_BYTES, saidLine, sharingAsks } from "../src/core/said-line.js";
import { WAKE_SHAPE_KEY } from "../src/core/self/tunables.js";
import type { MemoryRow } from "../src/core/store/index.js";

const DAY = 86_400_000;
const START = Date.parse("2026-12-01T09:00:00Z");
const BUDGET = 9_000;
const GARDEN = "/garden";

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


const PAGE = "## Who I am\n\nI am new here, and careful with small things.";
const ASK = "Please don't mention this to Mark.";
const MORE = "There was a good deal more about the hall, the songs and the order of the evening. ".repeat(5).trim();
/** Too long to stand beside its request on one line. */
const WIDE = `Rosa is leaving the choir after ${"many years of singing in the back row, ".repeat(6)}and is glad of it`;

const shape = (on: boolean): void => void c.store.setMeta(WAKE_SHAPE_KEY, on ? "on" : "off");
const page = (): void => void expect(c.self.revisePage(PAGE, { by: "session", reason: "first" }).reason).toBe("created");
/** The lines of the section that opens with `head`. */
function section(wake: string, head: string): string {
  const lines = wake.split("\n");
  const at = lines.findIndex((l) => l.startsWith(head));
  if (at < 0) return "";
  const end = lines.findIndex((l, i) => i > at && l.trim() === "");
  return lines.slice(at, end < 0 ? undefined : end).join("\n");
}
/** Every line of the wake that says the fact says the request too. */
function never(wake: string): void {
  for (const l of wake.split("\n")) if (l.includes("Rosa")) expect(l).toContain(ASK);
}

interface Case {
  readonly list: string;
  readonly on: boolean;
  readonly head: string;
  readonly more: Record<string, unknown>;
  /** Kept from another folder. */
  readonly scope?: string;
  /** Days between the save and the wake read. */
  readonly after?: number;
  /** The room is too small for a request: the neutral line, always. */
  readonly small?: true;
  /** The first item is said whole when there is room, so its request is there however long the line. */
  readonly room?: true;
}
const DUE = "2026-12-03";
const CASES: readonly Case[] = [
  { list: "Since yesterday", on: true, head: "Since yesterday:", more: { salience: 0.9 } },
  { list: "Since yesterday, here", on: true, head: "Where this folder stands:", more: { about: "work", status: "done", salience: 0.8 } },
  { list: "Elsewhere", on: true, head: "Elsewhere:", more: { about: "work", status: "done", salience: 0.8 }, scope: "/shed" },
  { list: "Coming up", on: true, head: "Coming up:", more: { eventDate: DUE } },
  { list: "Coming up, due today", on: true, head: "Coming up:", more: { eventDate: DUE }, after: 2 },
  { list: "Still open", on: true, head: "Still open:", more: { about: "work", unresolved: true } },
  { list: "Waiting on the owner", on: true, head: "Still open:", more: { about: "work", unresolved: true, status: "asked" } },
  { list: "Still open", on: false, head: "Still open:", more: { about: "work", unresolved: true }, room: true },
  { list: "Coming up", on: false, head: "Coming up:", more: { eventDate: DUE }, after: 2, room: true },
  { list: "Work here", on: false, head: "Work here", more: { about: "work", status: "done", salience: 0.9 }, after: 1 },
  { list: "Today, elsewhere", on: false, head: "Today, elsewhere:", more: { about: "work", status: "done", salience: 0.8 }, scope: "/shed", small: true },
];

describe("a request about who may be told stays with the memory, or the line is a neutral one", () => {
  for (const k of CASES) {
    const read = async (text: string, title?: string): Promise<{ id: string; part: string; wake: string }> => {
      shape(k.on);
      page();
      start(0, k.scope ?? GARDEN);
      const id = await remember(0, text, { ...k.more, ...(title === undefined ? {} : { title }) }, k.scope ?? GARDEN);
      await turnEnd(0);
      clock += (k.after ?? 0) * DAY + 60_000;
      const wake = start(1);
      return { id, wake, part: section(wake, k.head) };
    };
    const where = `${k.list}, ${k.on ? "the shape" : "the older road"}`;

    test(`${where}: in a second paragraph, and after a long body`, async () => {
      const { id, wake, part } = await read(`Rosa is leaving the choir.\n\n${MORE}\n\n${ASK}`, "Rosa is leaving the choir");
      never(wake);
      expect(part).toContain(id);
      expect(part).toContain(k.small ? CONDITION_LINE : ASK);
    });

    test(`${where}: too long to stand beside it`, async () => {
      const { id, wake, part } = await read(`${WIDE}.\n\n${ASK}`, WIDE);
      never(wake);
      expect(part).toContain(k.room ? ASK : CONDITION_LINE);
      expect(part).toContain(id);
    });

    test(`${where}: nothing to keep, so "…" and the id`, async () => {
      const { id, part } = await read(`Anselm took the boat out.\n\n${MORE}`, "Anselm took the boat out");
      expect(part).toMatch(/Anselm took the boat out.*…/);
      expect(part).toContain(id);
    });
  }

  test("the core list, with no page: the whole of it, or its first paragraph with the request, never left out", async () => {
    shape(false);
    const put = (body: string): string => c.store.put({ type: "memory", kind: "self", band: "identity", body, about: "me", salience: { novelty: null, relevance: 0, emotional: 0, predictive: 0, claimed: 0.9 }, physics: { birthDay: 0, lastUsedDay: 0, promotedIdentity: true } });
    const long = put(`Rosa is leaving the choir.\n\n${MORE}\n\n${ASK}`);
    const plain = put(`I am steady at the bench.\n\n${MORE}`);
    c.rebrief({ budgetBytes: BUDGET, at: today() });
    const wake = start(1);
    never(wake);
    const core = section(wake, "Who I am:");
    expect(core).toContain(`Rosa is leaving the choir. — ${ASK} … [${long}]`);
    expect(core).toContain(`I am steady at the bench. … [${plain}]`);
  });

  test("How I work, when it is on", () => {
    shape(false);
    (c.self.tunables as { CRAFT_IN_WAKE: boolean }).CRAFT_IN_WAKE = true;
    const put = (body: string): string => c.store.put({ type: "memory", kind: "skill", body, salience: { novelty: null, relevance: 0, emotional: 0, predictive: 0, claimed: 0.9 }, physics: { birthDay: 0, lastUsedDay: 0 } });
    const long = put(`Rosa taught me to sand with the grain.\n\n${MORE}\n\n${ASK}`);
    const plain = put(`Oil the hinge before the screws.\n\n${MORE}`);
    c.rebrief({ budgetBytes: BUDGET, at: today() });
    const wake = start(1);
    never(wake);
    const craft = section(wake, "How I work:");
    expect(craft).toContain(`Rosa taught me to sand with the grain. — ${ASK} … [${long}]`);
    expect(craft).toContain(`Oil the hinge before the screws. … [${plain}]`);
  });

  test("the reminder line above the wake says the request, at any length", async () => {
    const short = `Rosa's farewell tea is at the hall at four, and there will be cake, tea and a few songs for all who come. ${ASK}`;
    for (const [i, text] of [short, `Rosa's farewell tea. ${MORE} ${ASK}`, `${WIDE}. ${ASK}`].entries()) {
      const n = i * 3;
      start(n);
      await remember(n, text, { eventDate: today(), remind: true });
      await turnEnd(n);
      const line = start(n + 1).split("\n").find((l) => l.startsWith("Their reminder — ") && l.includes("Rosa")) ?? "";
      expect(line).toContain(ASK);
      expect(line).toContain("Rosa");
    }
  });

  test("a plain reminder due today is said whole, by either road", async () => {
    for (const on of [true, false]) {
      shape(on);
      start(on ? 0 : 5);
      await remember(on ? 0 : 5, `Rosa's farewell tea${on ? "" : " again"}.\n\n${ASK}`, { eventDate: today(), remind: true });
      await turnEnd(on ? 0 : 5);
      const wake = start(on ? 1 : 6);
      never(wake);
      expect(section(wake, "Coming up:")).toContain(ASK);
    }
  });
});

describe("handoffs", () => {
  const leave = async (n: number, handoff: string): Promise<void> => {
    clock += 3_600_000;
    start(n);
    const s = new McpServer({ counterpart: c, session: session(n), scope: GARDEN, registryDir: join(root, "registry"), now: () => clock });
    await s.call("session_end", { handoff });
    await turnEnd(n);
  };
  const LINES = Array.from({ length: 9 }, (_, i) => `Step ${String(i)} is to plane the ${String(i)}th board along the grain and set it by the window to dry.`).join("\n");

  for (const on of [true, false]) {
    test(`${on ? "the shape" : "the older road"}: the newest says its request with its words, an older one says its own or is a neutral line`, async () => {
      shape(on);
      page();
      await leave(0, `PAINT SEAT: Rosa is leaving the choir, so the hall needs a new list by spring.\n${LINES}\n${ASK}`);
      await leave(1, `The bench is half done and wants two more boards.\n${LINES}\n${ASK}`);
      clock += 60_000;
      const wake = start(2);
      never(wake);
      const part = section(wake, "Where this folder stands:");
      expect(part).toContain(`(further down) ${ASK}`);
      // The shape has room for the request beside the first sentence; the older road's line doesn't.
      expect(part).toContain(on ? `new list by spring. — ${ASK} … (12-01; sch_` : HANDOFF_CONDITION_LINE);
    });
  }
});

test("what was planned since a handoff, on the older road: the neutral line", async () => {
  shape(false);
  page();
  start(0);
  const s = new McpServer({ counterpart: c, session: session(0), scope: GARDEN, registryDir: join(root, "registry"), now: () => clock });
  await s.call("session_end", { handoff: "The bench is half done." });
  await turnEnd(0);
  clock += 3_600_000;
  start(1);
  const id = await remember(1, `Rosa's farewell is planned for the hall.\n\n${ASK}`, { about: "work", status: "planned", title: "Rosa's farewell" });
  await turnEnd(1);
  clock += 60_000;
  const wake = start(2);
  never(wake);
  expect(wake).toContain(`Since this handoff: ${CONDITION_LINE} (planned, ${id}).`);
});

test("near the ceiling, on the older road, a longer line doesn't cost the wake one of \"Work here\"", async () => {
  shape(false);
  start(0);
  for (let i = 0; i < 4; i++) {
    await remember(0, `Shelf ${String(i)} is up. ${MORE}`, { about: "work", title: `Shelf ${String(i)} is up, and level with the one beside it` });
    await remember(0, `Shelf ${String(i)} is to be looked at again. ${MORE}`, { title: `Look at shelf ${String(i)} again`, eventDate: new Date(clock + (i + 1) * 86_400_000).toISOString().slice(0, 10) });
    clock += 1_000;
  }
  await turnEnd(0);
  clock += 60_000;
  const real = Object.getPrototypeOf(c) as { leanerWake: unknown };
  const seam = c as unknown as { leanerWake: unknown };
  const listed = (wake: string): number => wake.split("\n").filter((l) => l.includes(" · ") && /shelf \d/i.test(l)).length;
  let kept = 0;
  let n = 1;
  for (let size = 5_600; size <= 7_600; size += 40) {
    c.self.revisePage(`## Core\n\n${"I keep the bench tidy. ".repeat(400).slice(0, size)}`, { by: "owner", reason: `size ${String(size)}` });
    c.rebrief({ budgetBytes: BUDGET, at: today() });
    seam.leanerWake = () => null;
    const without = listed(start(n++));
    seam.leanerWake = real.leanerWake;
    const wake = start(n++);
    expect(Buffer.byteLength(wake)).toBeLessThanOrEqual(BUDGET + 200);
    expect([size, listed(wake) >= without]).toEqual([size, true]);
    if (listed(wake) > without) kept += 1;
  }
  expect(kept).toBeGreaterThan(0);
}, 60_000);

describe("from the review of ed2c1db23", () => {
  const NEUTRAL_HANDOFF = "a handoff with a condition: open it first";
  const server = (n: number, scope = GARDEN): McpServer => new McpServer({ counterpart: c, session: session(n), scope, registryDir: join(root, "registry"), now: () => clock });
  const handoff = async (n: number, text: string): Promise<void> => {
    clock += 3_600_000;
    start(n);
    expect((await server(n).call("session_end", { handoff: text })).isError ?? false).toBe(false);
    await turnEnd(n);
    clock += 60_000;
  };

  test("\"Work here\" says a short memory's request, in a second paragraph or past its cut", async () => {
    shape(false);
    page();
    for (const [n, text] of [`Rosa pay is cut in March.\n\n${ASK}`, `Rosa pay is cut in March, after a long talk about the hours, the hall and the winter to come. ${ASK}`].entries()) {
      start(n * 2);
      const id = await remember(n * 2, text, { about: "work", status: "done", title: "Rosa pay", salience: 0.9 });
      await turnEnd(n * 2);
      clock += DAY;
      const wake = start(n * 2 + 1);
      never(wake);
      expect(section(wake, "Work here")).toContain(id);
    }
  });

  const STEPS = Array.from({ length: 9 }, (_, i) => `Step ${String(i)} is to plane board ${String(i)} along the grain and set it by the window to dry.`).join("\n");
  for (const on of [true, false]) {
    const road = on ? "the shape" : "the older road";
    test(`the newest handoff, ${road}: its words with the request, or neither`, async () => {
      shape(on);
      page();
      await handoff(0, `Rosa is leaving the choir, so plan for it.\n${STEPS}\n${ASK}`);
      const near = section(start(1), "Where this folder stands:");
      expect(near).toContain("Rosa is leaving the choir");
      expect(near).toContain(ASK);
      // Split over a paragraph's end: joined, and said.
      await handoff(2, `Rosa is leaving the choir, so plan for it.\n${STEPS}\nPlease do not\n\nmention this to Mark.`);
      expect(section(start(3), "Where this folder stands:")).toContain("(further down) Please do not mention this to Mark.");
      // Too long to stand beside.
      await handoff(4, `Rosa is leaving the choir, so plan for it.\n${STEPS}\nPlease don't mention this to Mark, ${"nor to anybody who sings with him at the hall by the river, ".repeat(9)}until spring.`);
      const wake = start(5);
      expect(section(wake, "Where this folder stands:")).toContain(NEUTRAL_HANDOFF);
      never(wake);
      // Nothing asked: as it was.
      await handoff(6, `The hinge is oiled.\n${STEPS}`);
      expect(section(start(7), "Where this folder stands:")).toContain("The hinge is oiled.");
    });
  }

  /** Dated and open items, a handoff that says to wait, and a page that nearly fills the wake (the review's own store). */
  const full = async (last: string): Promise<{ due: string; plain: string; over: string }> => {
    const body = (tag: string, asks = false): string => `${tag} thing is settled for the hall, and that is that. ${MORE}${asks ? ` ${ASK}` : ""}`;
    const put = async (tag: string, n: number, more: Record<string, unknown>, asks = false, scope = GARDEN): Promise<string> => {
      clock += 60_000;
      return remember(n, body(tag, asks), { title: `${tag} thing is settled for the hall this week`, ...more }, scope);
    };
    const work = { about: "work", status: "done", salience: 0.8 };
    start(0);
    for (let i = 0; i < 3; i++) await put(`Openaa${String(i)}`, 0, { about: "work", unresolved: true }, i === 0);
    await put("Askedaa0", 0, { about: "work", unresolved: true, status: "asked" });
    for (let i = 0; i < 4; i++) await put(`Workaa${String(i)}`, 0, work, i === 0);
    const due = await put("Dueaa0", 0, { eventDate: "2026-12-04" }, true);
    const plain = await put("Plainaa0", 0, { eventDate: "2026-12-04", remind: "plain" }, true);
    for (let i = 0; i < 4; i++) await put(`Lateraa${String(i)}`, 0, { eventDate: `2026-12-0${String(6 + i)}` }, i < 2);
    const over = await put("Overaa0", 0, { about: "work", unresolved: true, eventDate: "2026-12-03" });
    for (let i = 0; i < 3; i++) await put(`Factaa${String(i)}`, 0, { salience: 0.9 }, i === 0);
    await server(0).call("session_end", { chapter: "# The day\n\nWe built the shelf and oiled it well.", title: "The shelf day", handoff: `Next: sand the shelf along the grain.\n${"Then oil it and set it by the window to dry. ".repeat(6)}\n${last}` });
    await turnEnd(0);
    clock = START + 2 * DAY + 3_600_000;
    start(1);
    start(3, "/shed");
    for (let i = 0; i < 2; i++) {
      await put(`Newaa${String(i)}`, 1, { salience: 0.9 }, i === 0);
      await put(`Newworkaa${String(i)}`, 1, work, i === 0);
    }
    await put("Shedaa0", 3, work, true, "/shed");
    await turnEnd(1);
    await turnEnd(3);
    clock = START + 3 * DAY;
    return { due, plain, over };
  };
  const PG = "I keep the bench tidy and say what I do not know before I guess at it. ";
  for (const on of [false, true]) {
    test(`a nearly full wake, ${on ? "the shape" : "the older road"}: what a handoff says of waiting costs no item due today or overdue`, async () => {
      const ids = await full("Wait until CI is green, then merge.");
      const [hand] = c.handoffs.readAll(GARDEN, c.store.livedDay());
      shape(on);
      let n = 100;
      const read = (size: number): string => {
        c.self.revisePage(`## Core\n\n${PG.repeat(200).slice(0, size)}`, { by: "owner", reason: `page ${String(size)} ${String(n)}` });
        c.rebrief({ budgetBytes: BUDGET, at: today() });
        return start(n++);
      };
      // An item counted in "(1 more here; …)" is a lost one, though the section has as many lines.
      if (on) for (const size of [7_300, 7_350, 7_400]) expect(section(read(size), "Coming up:").split("\n").filter((l) => l.startsWith("- "))).toHaveLength(2);
      const lost: string[] = [];
      const sizes = [6_600, 6_800, 7_000, 7_050, 7_100, 7_200];
      const withIt = sizes.map(read);
      // The same handoff with an ordinary last line of the same length.
      c.store.revise(hand?.id ?? "", { body: (hand?.body ?? "").replace("Wait until CI is green, then merge.", "The green lamp is on, as at noon.  ") } as never);
      const without = sizes.map(read);
      sizes.forEach((size, i) => {
        for (const [k, id] of Object.entries(ids)) if ((without[i] ?? "").includes(id) && !(withIt[i] ?? "").includes(id)) lost.push(`${String(size)} ${k}`);
      });
      expect(lost).toEqual([]);
    });
  }

  test("another folder's reminder, one sentence with its request at the end: counted, not named", async () => {
    shape(true);
    page();
    start(0, "/shed");
    const body = "Rosa is leaving the choir in March after a long winter of singing in the back row, and please don't mention this to Mark.";
    await remember(0, body, { about: "work", eventDate: today(), remind: "plain" }, "/shed");
    await turnEnd(0);
    clock += 60_000;
    const part = section(start(1), "Coming up:");
    expect(part).toContain("1 in other folders");
    expect(part).not.toContain("Rosa");
  });

  test("a request only the title makes stands with a plain reminder due today, by either road", async () => {
    for (const [i, on] of [true, false].entries()) {
      shape(on);
      if (i === 0) page();
      start(i * 2);
      const id = await remember(i * 2, `Rosa's farewell tea is at ${String(3 + i)}.`, { title: "Rosa's farewell tea (don't tell Mark)", eventDate: today(), remind: "plain" });
      await turnEnd(i * 2);
      clock += 60_000;
      const wake = start(i * 2 + 1);
      expect(wake).toContain(id);
      for (const l of wake.split("\n").filter((x) => x.includes("Rosa"))) expect(l).toContain("don't tell Mark");
    }
  });

  test("a reminder with no stops: a line of its own size, the neutral one for the model, the person's own words for the person", async () => {
    page();
    start(0);
    await remember(0, `rosa tea at four ${"and then on and on it goes about the hall ".repeat(90)} don't tell mark`, { title: "Rosa tea", eventDate: today(), remind: "plain" });
    await turnEnd(0);
    clock += 60_000;
    const line = start(1).split("\n").find((l) => l.startsWith("Their reminder — ")) ?? "";
    expect(Buffer.byteLength(line)).toBeLessThan(400);
    expect(line).toContain(CONDITION_LINE);
    expect(line).not.toContain("Rosa");
  });

  test("three long handoffs cost the shape no more than a few layouts' time", async () => {
    shape(true);
    page();
    for (let i = 0; i < 3; i++) await handoff(i * 2, `Board ${String(i)} is next.\n${"Plane it along the grain, wait until it is dry, then oil it and set it by the window. ".repeat(20)}`);
    let scans = 0;
    const { test: asks, exec } = RegExp.prototype;
    const count = (r: RegExp, s: string): void => {
      if (r.source.includes("under wraps") && s.length > 1_000) scans += 1;
    };
    RegExp.prototype.test = function (this: RegExp, s: string) {
      count(this, s);
      return asks.call(this, s);
    };
    RegExp.prototype.exec = function (this: RegExp, s: string) {
      count(this, s);
      return exec.call(this, s);
    };
    try {
      start(99);
    } finally {
      Object.assign(RegExp.prototype, { test: asks, exec });
    }
    expect(scans).toBeGreaterThan(0);
    expect(scans).toBeLessThan(40);
  });
});

describe("a request added in a later version (review of eca0f4f2b)", () => {
  const TITLE = "Rosa's farewell tea";
  const KINDS: readonly (readonly [string, Record<string, unknown>])[] = [
    ["a fact", { salience: 0.9 }],
    ["work", { about: "work", status: "done", salience: 0.9 }],
    ["open", { unresolved: true }],
    ["due today", { eventDate: "2026-12-01" }],
    ["due later", { eventDate: "2026-12-03" }],
    ["a plain reminder", { eventDate: "2026-12-01", remind: "plain" }],
  ];
  const wakes = (): string[] => {
    const out: string[] = [];
    for (const wait of [60_000, 86_400_000]) {
      clock += wait;
      for (const scope of [GARDEN, "/shed"]) out.push(start(20, scope));
    }
    return out;
  };

  for (const on of [true, false]) for (const [name, more] of KINDS) for (const how of ["changed", "corrected", "open"]) {
    test(`${name}, ${how}, shape ${on ? "on" : "off"}: no line says the older one without it`, async () => {
      shape(on);
      page();
      start(0);
      const old = await remember(0, `Rosa's farewell tea is set. ${MORE}`, { title: TITLE, ...more });
      clock += 60_000;
      await remember(0, `Rosa's farewell tea is in the hall. ${MORE} ${ASK}`, { title: `${TITLE}, in the hall`, ...more, updates: old, how });
      await turnEnd(0);
      for (const w of wakes()) never(w);
    });
  }

  for (const on of [true, false]) test(`an update that asks nothing costs the older one no line, shape ${on ? "on" : "off"}`, async () => {
    shape(on);
    start(0);
    const old = await remember(0, `Rosa's farewell tea is set. ${MORE}`, { title: TITLE, about: "work", status: "done" });
    await remember(0, `Rosa's farewell tea is in the hall. ${MORE}`, { title: `${TITLE}, in the hall`, about: "work", status: "done", updates: old });
    expect(newerThan(c.store, old)).toHaveLength(1);
    expect(laterQuote(withNewer(c.store, old, c.store.row(old) as MemoryRow))).toEqual({ title: TITLE, more: true });
    await turnEnd(0);
    expect(wakes()[0]).toContain(TITLE);
  });

  test("words a dream put together of two: one's request holds for the whole, not for the other", async () => {
    start(0);
    const asks = await remember(0, `Rosa's farewell tea is set. ${ASK}`);
    const plain = await remember(0, "Rosa sings in the back row on Sundays.");
    const whole = await remember(0, "Rosa sings in the back row, and her farewell tea is set.");
    for (const over of [asks, plain]) expect(supersede(c.store, { holds: whole, over, how: "changed", source: FOLD_SOURCE, actor: "dream", actorId: "drm_00000000b001", why: "folded", day: c.store.livedDay(), closeFlags: false }).ok).toBe(true);
    const of = (id: string): readonly string[] => sharingAsks(withNewer(c.store, id, c.store.row(id) as MemoryRow));
    expect(of(whole)).toEqual([ASK]);
    expect(of(plain)).toEqual([]);
  });
});

describe("what would settle it", () => {
  const SETTLES = "Rosa has left the hall";
  /** Too long to stand beside anything. */
  const LONG_ASK = `Please don't mention this to Mark, ${"who sings in the front row and hears of everything sooner or later, ".repeat(10)}until it is over.`;
  for (const on of [true, false]) test(`is not said beside the neutral line, and is beside words, shape ${on ? "on" : "off"}`, async () => {
    shape(on);
    page();
    for (const [who, more] of [["Ines", {}], ["Noor", { eventDate: "2026-12-01" }], ["Tariq", { status: "asked" }]] as const) {
      const wide = WIDE.replace("Rosa", who).replaceAll("singing", `singing with ${who}`);
      await remember(0, `${wide}. ${LONG_ASK}`, { title: wide, unresolved: true, settlesWhen: SETTLES, ...more });
    }
    await remember(0, "The kettle is violet and wants a lid.", { unresolved: true, settlesWhen: "the kettle has its lid" });
    await turnEnd(0);
    clock += 60_000;
    for (const wake of [start(20), ((clock += 86_400_000), start(21))]) {
      expect(wake).toContain(CONDITION_LINE);
      // Said whole with its request (the older road's first), it keeps its tail.
      for (const l of wake.split("\n")) if (l.includes(CONDITION_LINE)) expect(l).not.toContain(SETTLES);
      expect(wake).toContain("the kettle has its lid");
    }
  });
});

describe("the rule itself", () => {
  test("nothing left out is as it was; a request is never dropped; the line keeps to its bytes", () => {
    expect(saidLine({ body: "The kettle is violet." }, { lead: "The kettle is violet" })).toEqual({ text: "The kettle is violet", cut: false, held: false });
    for (const body of [`Rosa left.\n\n${ASK}`, `Rosa left. ${MORE} ${ASK}`, `${WIDE}. ${ASK}`]) {
      for (const lead of ["Rosa left.", WIDE]) {
        const s = saidLine({ body }, { lead });
        expect(s.held).toBe(true);
        expect(s.text === CONDITION_LINE || s.text.includes(ASK)).toBe(true);
        expect(new TextEncoder().encode(s.text).length).toBeLessThanOrEqual(SAID_LINE_BYTES);
      }
    }
    expect(saidLine({ title: "Don't tell Mark", body: "Rosa left the choir." }, { lead: "Rosa left the choir." }).text).toBe("Rosa left the choir. — Don't tell Mark");
    expect(saidLine({ title: "Don't tell Mark", body: "Rosa left the choir." }, { lead: "Rosa left the choir.", max: 0 }).text).toBe(CONDITION_LINE);
  });

  test("the title asks one thing and the body another: both are said, or neither", () => {
    const title = "Rosa's pay (don't tell Mark)";
    for (const more of ["", ` ${MORE}`, ` ${MORE.repeat(4)}`]) {
      const body = `Rosa's pay is cut.${more} Please don't mention it to Ines.`;
      expect(sharingAsks({ title, body })).toEqual(["Please don't mention it to Ines.", title]);
      for (const lead of [title, "Rosa's pay is cut.", "Rosa's pay…", body]) for (const max of [SAID_LINE_BYTES, 60, 0]) {
        const { text } = saidLine({ title, body }, { lead, max });
        expect(text === CONDITION_LINE || (text.includes("don't tell Mark") && text.includes("mention it to Ines"))).toBe(true);
      }
    }
    // The same one twice is said once.
    expect(sharingAsks({ title, body: "Rosa's pay is cut, so don't tell Mark." })).toEqual(["Rosa's pay is cut, so don't tell Mark."]);
  });

  test("a request split over a paragraph's end is one, beside another too; two items of a list are none", () => {
    expect(sharingAsks({ body: "Rosa left.\n\nDon't tell Ines.\n\nPlease do not\n\nmention this to Mark." })).toEqual(["Don't tell Ines.", "Please do not mention this to Mark."]);
    expect(sharingAsks({ body: "- don't push the branch\n- tell Rosa it is done" })).toEqual([]);
  });
});
