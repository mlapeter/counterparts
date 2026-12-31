/**
 * A CARD'S FACTS ARE WEIGHED BY THE MEMORIES THEY COME FROM (2026-12-29,
 * `person-card.ts#factWeight`), and the counterpart may write a fact on a card
 * in a session (`dream/cards.ts#sayOnCard`). Through the real doors: memories by MCP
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
import { ownerRemoval } from "../src/adapters/cli/removal.js";
import { PEOPLE_FIELD } from "../src/core/counterpart-types.js";
import { cardRecord, factWeight, isCardFact, readPersonCard, setCardsWriting, strengthOf } from "../src/core/person-card.js";
import type { PersonCard } from "../src/core/person-card.js";

const SCOPE = "/proj/canal";
const DAY_MS = 86_400_000;
let root: string;
let dir: string;
let clock: number;
let runs: number;
/** The card's bound, set low where a test fills one: six facts take two nights, twenty-four take eight. */
const HOLDS = CARDS_TUNABLES.FACTS_PER_PERSON;
const holdSix = (): void => void (CARDS_TUNABLES.FACTS_PER_PERSON = 6);

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-card-weight-"));
  dir = join(root, "store");
  clock = Date.parse("2026-12-01T18:00:00Z");
  runs = 0;
});
const ASKED = CARDS_TUNABLES.PEOPLE;
afterEach(() => {
  CARDS_TUNABLES.PEOPLE = ASKED;
  CARDS_TUNABLES.FACTS_PER_PERSON = HOLDS;
  rmSync(root, { recursive: true, force: true });
});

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

async function door(tool: string, args: Record<string, unknown>, host?: "codex"): Promise<Record<string, unknown>> {
  const c = open();
  try {
    const s = new McpServer({ counterpart: c, session: "s-chat", scope: SCOPE, registryDir: dir, env: {}, ...(host === undefined ? {} : { host }) });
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
  holdSix();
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
  test("the mean of its sources, or the fact's own row when that is more; nothing to read weighs nothing", () => {
    expect(factWeight(0.2, [0.5, 0.9, 0.1])).toBeCloseTo(0.5, 9);
    // One loud memory beside a quiet one does not carry the fact.
    expect(factWeight(0.05, [0.116, 0.922])).toBeCloseTo(0.519, 9);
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

describe("a card holds more than it did", () => {
  test("the bound is loose, and every reader is given the whole card, heaviest first", async () => {
    expect(HOLDS).toBe(24);
    switchOn();
    const wen = person("Wennick");
    const told = ["keeps bees", "mends clocks", "plays the tuba", "bakes rye bread", "sails a dinghy", "collects maps", "paints fences", "grows leeks"];
    for (const [i, part] of [told.slice(0, 3), told.slice(3, 6), told.slice(6)].entries()) {
      const from: string[] = [];
      for (const t of part) from.push(await remember(`Wennick ${t}, and has done for many years now.`, t === "grows leeks" ? {} : { salience: 0.9 }));
      if (i === 2) from.push(await remember("Wennick is my brother, the younger of the two of us."));
      const n = await night(() => one(wen, { facts: [...part.map((t, k) => ({ text: `Wennick ${t}.`, from: [from[k]] })), ...(i === 2 ? [{ text: "Tove's younger brother.", from: [from[2]], who: true }] : [])] }));
      expect(n.refused).toEqual([]);
      nextDay();
    }
    const all = card(wen)?.facts ?? [];
    expect(all.length).toBe(9);
    expect(all[0]?.text).toBe("Tove's younger brother.");
    for (let i = 2; i < all.length; i += 1) expect(all[i - 1]?.weight ?? 0).toBeGreaterThanOrEqual(all[i]?.weight ?? 0);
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
    holdSix();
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

/** A fact for one person's card, as the counterpart writes one in a session. */
const say = async (text: string, who: string, over: Record<string, unknown> = {}): Promise<Record<string, unknown>> => door("remember", { text, saidBy: "self", kind: "person", [PEOPLE_FIELD]: [who], ...over });
const idOf = (r: Record<string, unknown>): string => r["id"] as string;
const row = (id: string): { archived: number; meta: string; source: string | null } => using((c) => c.store.row(id) as { archived: number; meta: string; source: string | null });
/** The live record holding a name. */
const named = (name: string): string | null =>
  using((c) => c.store.list({ type: "schema", archived: false }).find((id) => (JSON.parse(c.store.row(id)?.meta ?? "{}") as { name?: unknown }).name === name) ?? null);

describe("the counterpart writes a fact on a card in a session", () => {
  test("kind person with one name: on their card at once, and still an ordinary memory", async () => {
    switchOn();
    const said = await say("Wennick keeps bees at the allotment by the canal.", "Wennick");
    const wen = named("Wennick") as string;
    // Named for the first time, so their record is a person's, and the card begins here.
    expect(said["card"]).toEqual({ onCard: true, person: "Wennick", started: "their card begins with this" });
    expect(card(wen)).toMatchObject({ kind: "person", facts: [{ id: idOf(said), text: "Wennick keeps bees at the allotment by the canal.", saidBy: "self" }], notes: [] });
    // No mark on the row: the record lists it, and recall leaves out only what the night wrote.
    expect(row(idOf(said)).meta).not.toContain('"card"');
    expect(isCardFact(row(idOf(said)))).toBe(false);
    using((c) => {
      expect(c.store.cardFactIds().has(idOf(said))).toBe(false);
      expect(c.store.onCardIds().has(idOf(said))).toBe(true);
    });
    const found = await door("recall", { question: "who keeps bees at the allotment?" });
    expect(JSON.stringify(found)).toContain("keeps bees at the allotment");
    // A second fact joins it; the same words again are not a second fact.
    const second = await say("Wennick mends clocks for half the street.", "Wennick");
    expect(second["card"]).toEqual({ onCard: true, person: "Wennick" });
    // The record's own order came back from the round trip.
    expect(texts(wen).length).toBe(2);
  });

  test("the record lists it under its own key: a build that knows only the night's facts finds nothing of it to archive", async () => {
    switchOn();
    const said = idOf(await say("Wennick keeps bees at the allotment by the canal.", "Wennick"));
    const wen = named("Wennick") as string;
    const raw = using((c) => JSON.parse(c.store.getMeta(`person.card.${wen}`) ?? "{}") as { facts: string[]; said: string[] });
    expect(raw.facts).toEqual([]);
    expect(raw.said).toEqual([said]);
    expect(using((c) => cardRecord(c.store, wen).facts)).toEqual([said]);
  });

  test("said again in other words, both are facts until one is settled over the other: then the one that holds is the fact", async () => {
    switchOn();
    const first = idOf(await say("Wennick keeps bees at the allotment by the canal.", "Wennick"));
    const wen = named("Wennick") as string;
    nextDay();
    const again = idOf(await say("Wennick keeps eight hives of bees at the allotment beside the canal.", "Wennick"));
    expect(texts(wen).length).toBe(2);
    const settled = await door("remember", { settle: { holds: again, over: first, how: "changed", why: "the newer count" } });
    expect((settled["settle"] as { card?: unknown }).card).toEqual({ onCard: true, person: "Wennick", memory: again, replaced: first, note: "It took the place on the person's card of the fact it changed." });
    expect(texts(wen)).toEqual(["Wennick keeps eight hives of bees at the allotment beside the canal."]);
  });

  test("a save with no people, with several, or of another kind is what it always was", async () => {
    switchOn();
    const wen = person("Wennick");
    using((c) => c.store.setMeta(`person.card.${wen}`, JSON.stringify({ who: "person", facts: [], best: [], read: [], role: null, over: null, checkedAt: 0 })));
    const plain = await door("remember", { text: "Wennick keeps bees at the allotment by the canal.", saidBy: "self", kind: "person" });
    const two = await door("remember", { text: "Wennick and Orlaith mend clocks together on Sundays.", saidBy: "self", kind: "person", [PEOPLE_FIELD]: ["Wennick", "Orlaith"] });
    const other = await door("remember", { text: "Wennick sails a dinghy out past the breakwater.", saidBy: "self", [PEOPLE_FIELD]: ["Wennick"] });
    for (const r of [plain, two, other]) expect(r["card"]).toBeUndefined();
    expect(using((c) => cardRecord(c.store, wen).facts)).toEqual([]);
  });

  test("with the switch off, or in words no card fact may have, it is saved as a memory and says why", async () => {
    const off = await say("Wennick keeps bees at the allotment by the canal.", "Wennick");
    expect(off["card"]).toEqual({ onCard: false, person: "Wennick", note: "Saved as an ordinary memory, not on a card: person cards are switched off." });
    expect(row(idOf(off)).archived).toBe(0);
    switchOn();
    const mine = await say("Wennick is my brother and lives two streets away.", "Wennick");
    expect(JSON.stringify(mine["card"])).toContain("say whose: third person");
    const long = await say(`Wennick wrote a long letter. ${"It went on about the tides and the ferry timetable. ".repeat(6)}`, "Wennick");
    expect(JSON.stringify(long["card"])).toContain("one line of at most 220 characters");
    const plan = await say("Wennick is coming to supper next week.", "Wennick", { status: "planned" });
    expect(JSON.stringify(plan["card"])).toContain("a plan or a question is not a standing fact");
    for (const r of [mine, long, plan]) expect(row(idOf(r)).archived).toBe(0);
    expect(card(named("Wennick") as string)).toBeNull();
  });

  test("a record that is not a person's starts no card, and a night's no is kept", async () => {
    switchOn();
    const place = using((c) => c.store.put({ type: "schema", kind: "place", title: "Saltmarsh", body: "Saltmarsh", meta: { role: "entity", name: "Saltmarsh", aliases: [] } }));
    const at = await say("Saltmarsh floods every spring when the river is high.", "Saltmarsh");
    expect(at["card"]).toEqual({ onCard: false, person: "Saltmarsh", note: "Saved as an ordinary memory, not on a card: that name is a place, a project or another kind of thing here, not a person." });
    expect(using((c) => cardRecord(c.store, place).facts)).toEqual([]);
    const wen = person("Wennick");
    using((c) => c.store.setMeta(`person.card.${wen}`, JSON.stringify({ who: "no", facts: [], best: [], read: [], role: null, over: null, checkedAt: 0 })));
    const no = await say("Wennick keeps bees at the allotment by the canal.", "Wennick");
    expect(no["card"]).toEqual({ onCard: false, person: "Wennick", note: "Saved as an ordinary memory, not on a card: a night judged that they have no card." });
  });

  test("through session_end too", async () => {
    switchOn();
    const ended = await door("session_end", { memories: [{ content: "Wennick keeps bees at the allotment by the canal.", saidBy: "self", kind: "person", [PEOPLE_FIELD]: ["Wennick"] }] });
    expect(JSON.stringify(ended)).toContain('"onCard":true');
    expect(texts(named("Wennick") as string)).toEqual(["Wennick keeps bees at the allotment by the canal."]);
  });

  test("it counts toward the six: on a full card it takes the lightest fact's place, never the owner's words unless it is the owner's", async () => {
    switchOn();
    const wen = person("Wennick");
    await fullCard(wen);
    const lightest = (card(wen)?.facts ?? []).filter((f) => f.who !== true).at(-1) as { id: string; text: string };
    // The six are the owner's words: the counterpart's own, however heavy, moves none of them.
    const own = await say("Wennick has taken up the cello this winter.", "Wennick", { salience: 0.95 });
    expect(own["card"]).toEqual({ onCard: false, person: "Wennick", note: "Saved as an ordinary memory, not on a card: the card is full (6), and its lightest fact is surer than this." });
    expect(texts(wen)).toContain(lightest.text);
    // No heavier than the lightest: refused too.
    nextDay();
    nextDay();
    const heavy = await say("Wennick was told by the doctor never to eat walnuts again.", "Wennick", { saidBy: "owner", salience: 0.95 });
    expect(heavy["card"]).toEqual({ onCard: true, person: "Wennick", displaced: lightest.id, note: "The card was full: this took the place of its lightest fact." });
    expect(texts(wen).length).toBe(CARDS_TUNABLES.FACTS_PER_PERSON);
    expect(texts(wen)).not.toContain(lightest.text);
    expect(texts(wen)).toContain("Wennick was told by the doctor never to eat walnuts again.");
    // What the night wrote and lost its place is archived, as when a night replaces one.
    expect(row(lightest.id).archived).toBe(1);
  });

  test("a night that replaces one leaves the memory standing, and its undo puts it back on the card", async () => {
    switchOn();
    const mine = await say("Wennick has taken up the cello this winter.", "Wennick");
    const wen = named("Wennick") as string;
    nextDay();
    const src = await remember("Wennick gave up the cello and plays the tuba now, every evening.");
    await remember("Wennick rang about the ferry strike this morning.");
    const n = await night((read) => {
      // The night sees it as a fact on the card, and is not shown it again as something to write a fact from.
      expect(read).toContain(`- ${idOf(mine)} |`);
      expect(read.split("Memories, whole")[1] ?? "").not.toContain("taken up the cello");
      return one(wen, { facts: [{ text: "Plays the tuba every evening.", from: [src], replaces: idOf(mine) }] });
    });
    expect(n.refused).toEqual([]);
    expect(texts(wen)).toEqual(["Plays the tuba every evening."]);
    expect(row(idOf(mine)).archived).toBe(0);
    expect(await undoCards()).toBe(0);
    expect(texts(wen)).toEqual(["Wennick has taken up the cello this winter."]);
  });

  test("corrected in a session, the newer memory takes its place at once: a fact written in a session, and one the night wrote", async () => {
    switchOn();
    const first = await say("Wennick works at the harbour office.", "Wennick");
    const wen = named("Wennick") as string;
    const src = await remember("Wennick keeps bees at the allotment by the canal, six hives of them.");
    await remember("Wennick whistles while he walks to the ferry.");
    await night(() => one(wen, { facts: [{ text: "Keeps six hives of bees at the allotment.", from: [src] }] }));
    const bees = (card(wen)?.facts ?? []).find((f) => f.text.startsWith("Keeps six"))?.id as string;
    nextDay();
    const moved = await door("remember", { text: "Wennick works at the print shop now.", saidBy: "self", updates: idOf(first), how: "changed" });
    expect(moved["card"]).toEqual({ onCard: true, person: "Wennick", replaced: idOf(first), note: "This took the place of the fact it changed." });
    // The counterpart writing down a correction is no guess: it may take the place of what the owner said.
    const fewer = await door("remember", { text: "Wennick keeps four hives of bees at the allotment.", saidBy: "self", updates: bees, how: "corrected" });
    expect((fewer["card"] as { replaced?: string }).replaced).toBe(bees);
    expect([...texts(wen)].sort()).toEqual(["Wennick keeps four hives of bees at the allotment.", "Wennick works at the print shop now."]);
    // And the night's sweep leaves them where they are.
    nextDay();
    await remember("Wennick rang about the ferry strike this morning.");
    await remember("Wennick naps on the bench after lunch.");
    await night(() => one(wen, {}));
    expect([...texts(wen)].sort()).toEqual(["Wennick keeps four hives of bees at the allotment.", "Wennick works at the print shop now."]);
  });

  test("corrected while the switch was off, the night's sweep makes the swap", async () => {
    switchOn();
    const first = await say("Wennick works at the harbour office.", "Wennick");
    const wen = named("Wennick") as string;
    using((c) => setCardsWriting(c.store, "off"));
    const moved = await door("remember", { text: "Wennick works at the print shop now.", saidBy: "self", updates: idOf(first), how: "changed" });
    expect(moved["card"]).toEqual({ onCard: false, person: "Wennick", off: idOf(first), note: "The fact it changed came off the card, and this did not take its place: person cards are switched off." });
    expect(texts(wen)).toEqual([]);
    switchOn();
    nextDay();
    await remember("Wennick rang about the ferry strike this morning.");
    await night(() => one(wen, {}));
    expect(texts(wen)).toEqual(["Wennick works at the print shop now."]);
  });

  test("the night's duplicate check leaves a fact written in a session where it is", async () => {
    const text = "Wennick is allergic to walnuts and carries tablets for it in his coat.";
    const copy = (): string => using((c) => c.store.put({ type: "memory", kind: "person", body: text, source: "authored" }));
    const days = async (): Promise<void> => {
      for (let i = 0; i < 3; i += 1) {
        nextDay();
        const c = open();
        await c.sessionEnd({ date: new Date(clock).toISOString().slice(0, 10) });
        c.close();
      }
    };
    // Not on a card: two memories in the same words are joined.
    const a = idOf(await say(text, "Wennick"));
    const b = copy();
    await days();
    expect([a, b].map((id) => row(id).archived).sort()).toEqual([0, 1]);
  });

  test("the same two, with the first on a card: neither is joined to the other", async () => {
    switchOn();
    const text = "Wennick is allergic to walnuts and carries tablets for it in his coat.";
    const a = idOf(await say(text, "Wennick"));
    const b = using((c) => c.store.put({ type: "memory", kind: "person", body: text, source: "authored" }));
    for (let i = 0; i < 3; i += 1) {
      nextDay();
      const c = open();
      await c.sessionEnd({ date: new Date(clock).toISOString().slice(0, 10) });
      c.close();
    }
    expect(row(a).archived).toBe(0);
    expect(texts(named("Wennick") as string)).toEqual([text]);
    void b;
  });

  test("a correction goes on no card that a new fact could not: a removed person's, one a night said no to, a hidden one", async () => {
    switchOn();
    const hide = async (id: string): Promise<number> => cliRun(["person-cards-show", "--dir", dir, "hide", id], { io: { out: () => undefined, err: () => undefined, prompt: async () => "" }, env: {} });
    for (const [n, shut] of (["removed", "no", "hidden"] as const).entries()) {
      const name = `Quillon${"abc"[n] as string}`;
      const first = idOf(await say(`${name} works at the harbour office.`, name));
      const second = idOf(await say(`${name} mends clocks for half the street.`, name));
      const who = named(name) as string;
      if (shut === "removed") using((c) => ownerRemoval(c.store, { targetId: who, actor: "owner", reason: "gone", requestedAt: 0 }));
      if (shut === "no") using((c) => c.store.setMeta(`person.card.${who}`, JSON.stringify({ ...(JSON.parse(c.store.getMeta(`person.card.${who}`) ?? "{}") as object), who: "no" })));
      if (shut === "hidden") expect(await hide(who)).toBe(0);
      const before = using((c) => cardRecord(c.store, who).facts);
      // By a write that names what it changes, and by the settle door.
      const moved = await door("remember", { text: `${name} works at the print shop now.`, saidBy: "self", updates: first, how: "changed" });
      const why = { removed: "their record was removed", no: "a night judged that they have no card", hidden: "their card is hidden" }[shut];
      expect(moved["card"]).toMatchObject({ onCard: false, off: first, note: `The fact it changed came off the card, and this did not take its place: ${why}.` });
      const other = idOf(await door("remember", { text: `${name} mends clocks and watches for half the street.`, saidBy: "self" }));
      const settled = await door("remember", { settle: { holds: other, over: second, how: "changed", why: "said more fully" } });
      expect((settled["settle"] as { card?: unknown }).card).toMatchObject({ onCard: false, off: second, note: `The fact it changed came off the card, and nothing took its place: ${why}.` });
      // Nothing new was written on the record.
      expect(using((c) => cardRecord(c.store, who).facts)).toEqual(before);
      expect(card(who)).toBeNull();
    }
  });

  test("a guess never takes the place of what somebody said, the fact that says who they are included; one as sure does, and says who they are in its turn", async () => {
    switchOn();
    const wen = person("Wennick");
    const who = await remember("Wennick is my brother, the younger of the two of us.");
    await remember("Wennick whistles while he walks to the ferry.");
    await night(() => one(wen, { facts: [{ text: "Tove's younger brother.", from: [who], who: true }] }));
    const fact = card(wen)?.facts[0] as { id: string; who?: true };
    expect(fact.who).toBe(true);
    const guess = await door("remember", { text: "Wennick is Tove's younger brother, or perhaps her half-brother.", saidBy: "inferred", updates: fact.id, how: "changed" });
    expect(guess["card"]).toEqual({ onCard: false, person: "Wennick", off: fact.id, note: "The fact it changed came off the card, and this did not take its place: a guess doesn't take the place of what was said." });
    expect(texts(wen)).toEqual([]);
  });

  test("an heir of the fact that says who they are says it in its turn", async () => {
    switchOn();
    const wen = person("Wennick");
    const who = await remember("Wennick is my brother, the younger of the two of us.");
    await remember("Wennick whistles while he walks to the ferry.");
    await night(() => one(wen, { facts: [{ text: "Tove's younger brother.", from: [who], who: true }] }));
    const fact = card(wen)?.facts[0] as { id: string };
    const said = await door("remember", { text: "Wennick is Tove's elder brother, by two years.", saidBy: "owner", updates: fact.id, how: "corrected" });
    expect(said["card"]).toMatchObject({ onCard: true, person: "Wennick", replaced: fact.id });
    expect(card(wen)?.facts).toMatchObject([{ id: idOf(said), who: true, text: "Wennick is Tove's elder brother, by two years." }]);
  });

  test("a host that only reads writes no card fact", async () => {
    switchOn();
    const said = await door("remember", { text: "Wennick keeps bees at the allotment by the canal.", saidBy: "self", kind: "person", [PEOPLE_FIELD]: ["Wennick"] }, "codex");
    expect(JSON.stringify(said["card"])).toContain("written from a host that only reads");
    expect(using((c) => cardRecord(c.store, named("Wennick") as string).facts)).toEqual([]);
  });

  test("the owner's own name is nobody's card to write this way, and the reply says what it is", async () => {
    switchOn();
    const said = await say("Tove keeps bees at the allotment by the canal.", "Tove");
    expect((said["card"] as { onCard: boolean; note: string }).onCard).toBe(false);
    expect((said["card"] as { note: string }).note).not.toContain("they have no record");
  });

  for (const shut of ["removed", "no", "off"] as const) {
    test(`a record with no card keeps nothing from the night's duplicate check: ${shut}`, async () => {
      switchOn();
      const text = "Wennick is allergic to walnuts and carries tablets for it in his coat.";
      const a = idOf(await say(text, "Wennick"));
      const wen = named("Wennick") as string;
      const b = using((c) => c.store.put({ type: "memory", kind: "person", body: text, source: "authored" }));
      if (shut === "removed") using((c) => ownerRemoval(c.store, { targetId: wen, actor: "owner", reason: "gone", requestedAt: 0 }));
      if (shut === "off") using((c) => setCardsWriting(c.store, "off"));
      if (shut === "no") {
        await remember("Wennick is a character in the story about the lighthouse.");
        await remember("Wennick, in that story, rows out to the lighthouse every night.");
        await night(() => ({ people: [{ id: wen, kind: "no" }] }));
        // The night took what the session wrote off the record with its answer.
        expect(using((c) => cardRecord(c.store, wen))).toMatchObject({ who: "no", facts: [], said: [] });
      }
      expect(using((c) => c.store.onCardIds().has(a))).toBe(false);
      for (let i = 0; i < 3; i += 1) {
        nextDay();
        const c = open();
        await c.sessionEnd({ date: new Date(clock).toISOString().slice(0, 10) });
        c.close();
      }
      expect([a, b].map((id) => row(id).archived).sort()).toEqual([0, 1]);
    });
  }

  test("a removed person's record lets go of what a session wrote on it, at the next night", async () => {
    switchOn();
    const a = idOf(await say("Wennick keeps bees at the allotment by the canal.", "Wennick"));
    const wen = named("Wennick") as string;
    using((c) => ownerRemoval(c.store, { targetId: wen, actor: "owner", reason: "gone", requestedAt: 0 }));
    const orla = person("Orlaith");
    await remember("Orlaith keeps the lower sluice and has done for years.");
    await remember("Orlaith rang about the flood boards this morning.");
    await night(() => one(orla, {}));
    expect(using((c) => cardRecord(c.store, wen).facts)).toEqual([]);
    expect(row(a).archived).toBe(0);
  });

  test("a removed person named again gets a fresh card: nothing of the old one comes back", async () => {
    switchOn();
    const old = await say("Wennick keeps bees at the allotment by the canal.", "Wennick");
    const before = named("Wennick") as string;
    expect(texts(before).length).toBe(1);
    using((c) => ownerRemoval(c.store, { targetId: before, actor: "owner", reason: "gone", requestedAt: 0 }));
    expect(card(before)).toBeNull();
    const said = await say("Wennick mends clocks for half the street.", "Wennick");
    const fresh = named("Wennick") as string;
    expect(fresh).not.toBe(before);
    expect(said["card"]).toEqual({ onCard: true, person: "Wennick", started: "their card begins with this" });
    expect(texts(fresh)).toEqual(["Wennick mends clocks for half the street."]);
    expect(card(before)).toBeNull();
    expect(using((c) => cardRecord(c.store, fresh).facts)).toEqual([idOf(said)]);
    void old;
  });

  test("a fact the owner deleted comes off the card, and a confidence is never written on one", async () => {
    switchOn();
    const said = await say("Wennick keeps bees at the allotment by the canal.", "Wennick");
    const wen = named("Wennick") as string;
    const secret = await say("Wennick is selling the boat, but don't tell anyone yet.", "Wennick");
    expect(JSON.stringify(secret["card"])).toContain("told in confidence");
    expect(texts(wen)).toEqual(["Wennick keeps bees at the allotment by the canal."]);
    using((c) => ownerRemoval(c.store, { targetId: idOf(said), actor: "owner", reason: "gone", requestedAt: 0 }));
    expect(texts(wen)).toEqual([]);
  });
});

test("an ask with many full cards still fits one tool result: each lists its heaviest facts, and the memories are shown", async () => {
  switchOn();
  // Twelve people a night, as on 2026-12-28: that many full cards is what does not fit.
  CARDS_TUNABLES.PEOPLE = 12;
  const long = (n: number, k: number): string => `Person ${String(n)} fact ${String(k)}: ${"keeps a careful record of the tides at the lower sluice ".repeat(3)}`.slice(0, 200);
  const people: string[] = [];
  for (let n = 0; n < 13; n += 1) {
    const name = `Quillon${"abcdefghijklm"[n] as string}`;
    const id = person(name);
    people.push(id);
    const src = await remember(`${name} keeps a careful record of the tides at the lower sluice.`);
    // The first one's facts each from a memory of its own, told less and less strongly: heaviest first.
    const each: string[] = [];
    if (n === 0) for (let k = 0; k < CARDS_TUNABLES.FACTS_PER_PERSON; k += 1) each.push(await remember(`${name} told tide story number ${String(k)} at the lower sluice, a different one each time.`, { salience: Math.round((0.95 - k * 0.03) * 100) / 100 }));
    await remember(`${name} rang about the ferry strike this morning.`);
    using((c) => {
      const facts = Array.from({ length: CARDS_TUNABLES.FACTS_PER_PERSON }, (_, k) => {
        const from = each[k] ?? src;
        return c.store.put({ type: "memory", kind: "person", body: long(n, k), source: "dreamed", saidBy: "owner", meta: { dreamed: true, sources: [from], card: { person: id, run: "nrn_before", at: { [from]: c.store.row(from)?.content_hash as string } } } });
      });
      c.store.setMeta(`person.card.${id}`, JSON.stringify({ who: "person", facts, best: [], read: [], role: null, over: null, checkedAt: 0, askedAt: n }));
    });
  }
  let named = "";
  const news = using((c) => c.store.memoriesNaming(people[0] as string).find((id) => (c.store.row(id)?.body ?? "").includes("ferry strike")) as string);
  const n = await night((read) => {
    // Nothing tells the night to name the last fact it sees: that one is far from the lightest.
    expect(read).not.toContain("name the lightest");
    expect(read).toContain("name none of these in `replaces`");
    const lines = read.split("\n");
    const at = lines.findIndex((l, i) => l.startsWith("Facts on the card") && i > lines.findIndex((x) => x.startsWith("## Quillona")));
    let last = at;
    while (lines[last + 1]?.startsWith("- ") === true) last += 1;
    named = (lines[last] as string).slice(2).split(" | ")[0] as string;
    const whose = people.find((id) => using((c) => cardRecord(c.store, id).facts.includes(named))) as string;
    return { people: [{ id: whose, kind: "person", facts: [{ text: "Rings round when the ferries strike.", from: [using((c) => c.store.memoriesNaming(whose).find((id) => (c.store.row(id)?.body ?? "").includes("ferry strike")) as string)], replaces: named }] }] };
  });
  void news;
  // Named all the same, a listed fact is not taken off a card whose lighter facts went unlisted.
  expect(n.refused.length).toBe(1);
  expect(n.refused[0]).toContain("lighter facts were not listed");
  expect(row(named).archived).toBe(0);
  expect(n.read).toContain("lighter not listed");
  expect(Buffer.byteLength(JSON.stringify(n.read), "utf8")).toBeLessThanOrEqual(CARDS_TUNABLES.WIRE_CHARS + 2);
  // The memories were not what gave way.
  expect(n.read.split("rang about the ferry strike").length - 1).toBeGreaterThanOrEqual(10);
  // Nothing came off any card for not being listed.
  for (const id of people) expect(using((c) => cardRecord(c.store, id).facts.length)).toBe(CARDS_TUNABLES.FACTS_PER_PERSON);
});

test("a new fact that says who they are takes the place of the one that did, on a full card, and the undo leaves the list as it was", async () => {
  switchOn();
  const wen = person("Wennick");
  await fullCard(wen);
  const before = using((c) => cardRecord(c.store, wen).facts);
  const was = card(wen)?.facts[0] as { id: string; who?: true };
  expect(was.who).toBe(true);
  const src = await remember("Wennick is my brother, the younger of the two of us.");
  await remember("Wennick whistles while he walks to the ferry.");
  const n = await night(() => one(wen, { facts: [{ text: "Tove's younger brother.", from: [src], who: true }] }));
  expect(n.refused).toEqual([]);
  const now = card(wen)?.facts ?? [];
  expect(now.filter((f) => f.who === true).map((f) => f.text)).toEqual(["Tove's younger brother."]);
  expect(now.length).toBe(CARDS_TUNABLES.FACTS_PER_PERSON);
  expect(await undoCards()).toBe(0);
  expect(using((c) => cardRecord(c.store, wen).facts)).toEqual(before);
});

test("unnamed on a full card, a new fact is weighed as it will be: by the mean of its sources, not its loudest", async () => {
  switchOn();
  const wen = person("Wennick");
  await fullCard(wen, 0.7);
  const before = [...texts(wen)].sort();
  const loud = await remember("Wennick was at the launch of the new lifeboat, the best day the harbour has had.", { salience: 0.98 });
  const quiet = using((c) => c.store.put({ type: "memory", kind: "person", body: "Wennick once mentioned a kettle in passing.", source: "authored", saidBy: "owner", salience: { novelty: null, relevance: 0.02, emotional: 0, predictive: 0.02, claimed: 0.02 } }));
  using((c) => c.store.linkSubjects([{ memoryId: quiet, subjectId: wen }], "write"));
  const lightest = Math.min(...(card(wen)?.facts ?? []).filter((f) => f.who !== true).map((f) => f.weight ?? 0));
  const mean = factWeight(0, [powerOf(loud), powerOf(quiet)]);
  // The loud one alone would carry it past the lightest; the two together do not.
  expect(powerOf(loud)).toBeGreaterThan(lightest);
  expect(mean).toBeLessThan(lightest);
  const n = await night((read) => (read.includes(quiet) ? one(wen, { facts: [{ text: "Was at the lifeboat launch, and has a kettle.", from: [loud, quiet] }] }) : one(wen, {})));
  expect(n.read).toContain(quiet);
  expect(n.refused.length).toBe(1);
  expect([...texts(wen)].sort()).toEqual(before);
});

test("a card says who they are once: a new such fact takes the place of the one that did on a card with room, unless that one is surer", async () => {
  switchOn();
  const wen = person("Wennick");
  const who = await remember("Wennick is my brother, the younger of the two of us.");
  await remember("Wennick whistles while he walks to the ferry.");
  await night(() => one(wen, { facts: [{ text: "Tove's younger brother.", from: [who], who: true }] }));
  nextDay();
  const guess = await remember("Wennick may be more of a half-brother, going by the dates.", { saidBy: "inferred" });
  await remember("Wennick naps on the bench after lunch.");
  const first = await night(() => one(wen, { facts: [{ text: "Perhaps Tove's half-brother.", from: [guess], who: true }] }));
  expect(first.refused.length).toBe(1);
  expect(first.refused[0]).toContain("already says who they are");
  nextDay();
  const said = await remember("Wennick is my elder brother, by two years; I had it the wrong way round.");
  await remember("Wennick rang about the ferry strike this morning.");
  const second = await night(() => one(wen, { facts: [{ text: "Tove's elder brother, by two years.", from: [said], who: true }] }));
  expect(second.refused).toEqual([]);
  expect((card(wen)?.facts ?? []).filter((f) => f.who === true).map((f) => f.text)).toEqual(["Tove's elder brother, by two years."]);
  expect(texts(wen)).not.toContain("Tove's younger brother.");
});

test("a night that answers no is taken back: what a session wrote is on the card again, saying who they are as it did", async () => {
  switchOn();
  const wen = person("Wennick");
  const who = await remember("Wennick is my brother, the younger of the two of us.");
  await remember("Wennick whistles while he walks to the ferry.");
  await night(() => one(wen, { facts: [{ text: "Tove's younger brother.", from: [who], who: true }] }));
  const fact = card(wen)?.facts[0] as { id: string };
  const heir = idOf(await door("remember", { text: "Wennick is Tove's elder brother, by two years.", saidBy: "owner", updates: fact.id, how: "corrected" }));
  expect(card(wen)?.facts).toMatchObject([{ id: heir, who: true }]);
  nextDay();
  await remember("Wennick rang about the ferry strike this morning.");
  await remember("Wennick naps on the bench after lunch.");
  await night(() => ({ people: [{ id: wen, kind: "no" }] }));
  expect(card(wen)).toBeNull();
  expect(await undoCards()).toBe(0);
  expect(card(wen)?.facts).toMatchObject([{ id: heir, who: true }]);
});
