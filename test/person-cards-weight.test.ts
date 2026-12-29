/**
 * A CARD'S FACTS ARE WEIGHED BY THE MEMORIES THEY COME FROM (2026-12-29,
 * `person-card.ts#factWeight`), and the counterpart may write a fact on a card
 * in a session (`card-own.ts`). Through the real doors: memories by MCP
 * `remember` and `session_end`, nights by `runNight` with a scripted claude in
 * the seat, whose cards child calls the memory's MCP server as a night child
 * does.
 *
 * Hermetic: a fresh temp data dir per test, removed after. Invented people.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { runNight } from "../src/adapters/claude-code/night-run.js";
import type { NightAnswer } from "../src/adapters/claude-code/night-run.js";
import { run as cliRun } from "../src/adapters/cli/index.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { Counterpart } from "../src/core/counterpart.js";
import type { Seat } from "../src/core/counterpart.js";
import { CARDS_TUNABLES } from "../src/core/dream/index.js";
import { cardRecord, factWeight, readPersonCard, setCardsWriting, strengthOf } from "../src/core/person-card.js";
import type { PersonCard } from "../src/core/person-card.js";

const SCOPE = "/proj/canal";
const DAY_MS = 86_400_000;
let root: string;
let dir: string;
let clock: number;
let runs: number;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-card-weight-"));
  dir = join(root, "store");
  clock = Date.parse("2026-12-01T18:00:00Z");
  runs = 0;
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const open = (): Counterpart => Counterpart.open({ dir, snapshotsDir: join(root, "snaps"), identity: { name: "Tove" }, now: () => clock, budgetBytes: 9_000 });
function using<T>(f: (c: Counterpart) => T): T {
  const c = open();
  try {
    return f(c);
  } finally {
    c.close();
  }
}
const nextDay = (): void => {
  clock += DAY_MS;
  using((c) => c.store.advanceClock(new Date(clock).toISOString().slice(0, 10)));
};
const switchOn = (): void => void using((c) => setCardsWriting(c.store, "on"));
/** A person's card row, as a birth leaves one; memories link to it at their write. */
const person = (name: string): string => using((c) => c.store.put({ type: "schema", kind: "person", title: name, body: name, meta: { role: "entity", name, aliases: [] } }));

async function door(tool: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const c = open();
  try {
    const s = new McpServer({ counterpart: c, session: "s-chat", scope: SCOPE, registryDir: dir, env: {} });
    const r = await s.call(tool, { session: "s-chat", ...args });
    if (r.isError === true) throw new Error(JSON.stringify(r.structuredContent));
    return r.structuredContent;
  } finally {
    c.close();
  }
}
const remember = async (text: string, over: Record<string, unknown> = {}): Promise<string> => (await door("remember", { text, saidBy: "owner", ...over }))["id"] as string;

interface Night {
  read: string;
  refused: string[];
}
/** A whole night; `answer` is the cards child's, given what it was shown. */
async function night(answer: (read: string) => Record<string, unknown>): Promise<Night> {
  runs += 1;
  const out: Night = { read: "", refused: [] };
  const seat: Seat<NightAnswer> = {
    name: "test",
    async answer(ask) {
      const c = open();
      try {
        const s = new McpServer({ counterpart: c, session: ask.session, scope: ask.scope, registryDir: dir, env: { COUNTERPARTS_NIGHT_CHILD: ask.act, COUNTERPARTS_NIGHT_RUN: ask.run } });
        if (ask.act === "cards") {
          out.read = String((await s.call("dream", { session: ask.session, phase: "cards" })).structuredContent["read"]);
          const done = (await s.call("dream", { session: ask.session, phase: "cards", ...answer(out.read) })).structuredContent;
          out.refused = (done["refused"] as string[] | undefined) ?? [];
        }
      } finally {
        c.close();
      }
      return { refused: null, started: true, code: 0, timedOut: false, error: null, ms: 1 };
    },
  };
  await runNight({ open, config: { dataDir: dir, injectionBudgetBytes: 9_000 }, run: `nrn_weight${String(runs)}`, session: `s-night-${String(runs)}`, scope: SCOPE, kind: { kind: "night" }, seat, now: () => clock });
  return out;
}
const card = (id: string): PersonCard | null => using((c) => readPersonCard(c.store, id));
const texts = (id: string): string[] => (card(id)?.facts ?? []).map((f) => f.text);
const one = (id: string, over: Record<string, unknown>): Record<string, unknown> => ({ people: [{ id, kind: "person", ...over }] });
const undoCards = async (): Promise<number> => cliRun(["dream", "--dir", dir, "--undo-cards"], { io: { out: () => undefined, err: () => undefined, prompt: async () => "" }, env: {} });
const powerOf = (id: string): number => using((c) => strengthOf(c.store, id, c.store.livedDay()));

/** Wennick's card, full: six facts, each from a memory of its own, told plainly. Returns the sources, in the order written. */
async function fullCard(wen: string, salience?: number): Promise<string[]> {
  const told = ["keeps bees", "mends clocks", "plays the tuba", "bakes rye bread", "sails a dinghy", "collects maps"];
  const ids: string[] = [];
  for (const [i, half] of [told.slice(0, 3), told.slice(3)].entries()) {
    const from: string[] = [];
    for (const t of half) from.push(await remember(`Wennick ${t}, and has done for many years now.`, salience === undefined ? {} : { salience }));
    const n = await night(() => one(wen, { facts: half.map((t, k) => ({ text: `Wennick ${t}.`, from: [from[k]], ...(i === 0 && k === 0 ? { who: true } : {}) })) }));
    expect(n.refused).toEqual([]);
    ids.push(...from);
    nextDay();
  }
  expect(texts(wen).length).toBe(CARDS_TUNABLES.FACTS_PER_PERSON);
  return ids;
}

describe("how much a fact weighs", () => {
  test("the strongest source, or the fact's own row when that is more; nothing to read weighs nothing", () => {
    expect(factWeight(0.2, [0.5, 0.9, 0.1])).toBe(0.9);
    expect(factWeight(0.95, [0.5])).toBe(0.95);
    expect(factWeight(0.3, [])).toBe(0.3);
    expect(factWeight(Number.NaN, [Number.NaN])).toBe(0);
  });

  test("a card says who they are first, then its heaviest fact, whatever the dates", async () => {
    switchOn();
    const wen = person("Wennick");
    const who = await remember("Wennick is my brother.");
    const strong = await remember("Wennick has been allergic to walnuts since he was small.", { salience: 0.95 });
    nextDay();
    const light = await remember("Wennick likes long train rides.");
    expect(powerOf(strong)).toBeGreaterThan(powerOf(light));
    const n = await night(() =>
      one(wen, {
        facts: [
          { text: "Likes long train rides.", from: [light] },
          { text: "Allergic to walnuts.", from: [strong] },
          { text: "Tove's brother.", from: [who], who: true },
        ],
      }),
    );
    expect(n.refused).toEqual([]);
    // The lighter fact is the newer: by date alone it would come before the allergy.
    expect(texts(wen)).toEqual(["Tove's brother.", "Allergic to walnuts.", "Likes long train rides."]);
    const facts = card(wen)?.facts ?? [];
    expect(facts[1]?.weight).toBeCloseTo(powerOf(strong), 6);
    expect(facts[1]?.weight ?? 0).toBeGreaterThan(facts[2]?.weight ?? 0);
  });
});

describe("a full card keeps what says most", () => {
  test("a heavier fact that names none takes the lightest one's place, and the night's undo puts it back", async () => {
    switchOn();
    const wen = person("Wennick");
    await fullCard(wen);
    const before = texts(wen);
    const lightest = (card(wen)?.facts ?? []).filter((f) => f.who !== true).at(-1)?.text as string;
    const strong = await remember("Wennick was told by the doctor never to eat walnuts again.", { salience: 0.95 });
    const n = await night((read) => {
      // The ask lists the card heaviest first and says what a full card keeps.
      expect(read).toContain("the weightiest first (it is full");
      expect(read.indexOf(before[0] as string)).toBeLessThan(read.indexOf(lightest));
      return one(wen, { facts: [{ text: "Must never eat walnuts.", from: [strong] }] });
    });
    expect(n.refused).toEqual([]);
    expect(texts(wen).length).toBe(CARDS_TUNABLES.FACTS_PER_PERSON);
    expect(texts(wen)).toContain("Must never eat walnuts.");
    expect(texts(wen)).not.toContain(lightest);
    // Who they are was not the one to go, light as it may be.
    expect(texts(wen)[0]).toBe(before[0] as string);
    expect(await undoCards()).toBe(0);
    expect([...texts(wen)].sort()).toEqual([...before].sort());
  });

  test("a lighter fact is refused as before, and so is a guess against what the owner said", async () => {
    switchOn();
    const wen = person("Wennick");
    await fullCard(wen, 0.9);
    const before = texts(wen);
    const weak = await remember("Wennick bought a new kettle for the workshop.");
    const guess = await remember("Wennick probably prefers the night ferry.", { saidBy: "inferred", salience: 0.99 });
    const n = await night(() =>
      one(wen, {
        facts: [
          { text: "Has a new kettle.", from: [weak] },
          { text: "Prefers the night ferry.", from: [guess] },
        ],
      }),
    );
    expect(n.refused.length).toBe(2);
    for (const r of n.refused) expect(r).toContain("the card is full (6): say which fact it replaces");
    expect([...texts(wen)].sort()).toEqual([...before].sort());
  });

  test("the six count what the same night already wrote", async () => {
    switchOn();
    const wen = person("Wennick");
    const told = ["keeps bees", "mends clocks", "plays the tuba", "bakes rye bread", "sails a dinghy"];
    for (const half of [told.slice(0, 3), told.slice(3)]) {
      const from: string[] = [];
      for (const t of half) from.push(await remember(`Wennick ${t}, and has done for many years now.`, { salience: 0.9 }));
      await night(() => one(wen, { facts: half.map((t, k) => ({ text: `Wennick ${t}.`, from: [from[k]] })) }));
      nextDay();
    }
    expect(texts(wen).length).toBe(5);
    const a = await remember("Wennick paints fences for half the street every spring.", { salience: 0.9 });
    const b = await remember("Wennick whistles while he walks to the ferry.");
    const c = await remember("Wennick naps on the bench after lunch.");
    const n = await night(() =>
      one(wen, {
        facts: [
          { text: "Paints fences.", from: [a] },
          { text: "Whistles.", from: [b] },
          { text: "Naps.", from: [c] },
        ],
      }),
    );
    // The first fills the card; the two after it meet a full one, and are too light to move anything.
    expect(n.refused.length).toBe(2);
    expect(texts(wen).length).toBe(CARDS_TUNABLES.FACTS_PER_PERSON);
    expect(using((s) => cardRecord(s.store, wen).facts.length)).toBe(CARDS_TUNABLES.FACTS_PER_PERSON);
  });
});
