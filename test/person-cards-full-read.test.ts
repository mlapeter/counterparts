/**
 * A PERSON READ IN FULL (`core/dream/cards.ts#askCardFull`, 2026-12-29), through
 * the night's own door and the console's: memories by MCP `remember`, then
 * `runNight` with a scripted claude in the seat, whose `card` children call the
 * memory's MCP server as a night child does (skim, open, write the whole card),
 * and `counterparts dream --card` with the same scripted seat.
 *
 * Hermetic: a fresh temp data dir per test, removed after. Invented people.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { planNightChild, runNight } from "../src/adapters/claude-code/night-run.js";
import type { NightAnswer } from "../src/adapters/claude-code/night-run.js";
import { run as cliRun } from "../src/adapters/cli/index.js";
import { Dashboard } from "../src/adapters/dashboard/index.js";
import { LOCAL_HOST, viewReply } from "../src/adapters/dashboard/web/respond.js";
import type { PeopleView } from "../src/adapters/dashboard/web/views.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { Counterpart } from "../src/core/counterpart.js";
import type { Seat, SeatAsk } from "../src/core/counterpart.js";
import { PEOPLE_FIELD } from "../src/core/counterpart-types.js";
import { CARDS_NIGHT_PREFIX, CARDS_TUNABLES } from "../src/core/dream/index.js";
import { wireChars } from "../src/core/fit/index.js";
import { OWNER_CARD_ID, cardRecord, isCardFact, readPersonCard, setCardsWriting } from "../src/core/person-card.js";
import type { CardRecord } from "../src/core/person-card.js";
import { CARDS_SHOW_KEY, namedCards } from "../src/core/person-cards-show.js";
import { startCards, startSeats } from "../src/core/person-cards-start.js";

const SCOPE = "/proj/canal";
const DAY_MS = 86_400_000;
let root: string;
let dir: string;
let clock: number;
let runs: number;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-card-full-"));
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

type Call = (args: Record<string, unknown>) => Promise<Record<string, unknown>>;
/** One full read, as the scripted writer met it. */
interface Read {
  readonly id: string;
  skim: string;
  skimParts: number;
  skimChars: number;
  write: string;
  writeParts: number;
  writeChars: number;
  done: Record<string, unknown>;
  /** The first answer's reply, when a second was sent. */
  first?: Record<string, unknown>;
}
/** What a scripted writer does with one person: which lines it opens, and the card it writes. Null: it stops after the skim, as a child that died. */
type Writer = (id: string) => { open: (skim: string) => (number | string)[]; card: (read: string, skim: string) => Record<string, unknown>; /** A second answer in the same read, after the first. */ again?: (read: string) => Record<string, unknown> } | null;
interface Night {
  /** The people read in full, in the order their children were asked. */
  full: Read[];
  /** What the ordinary ask showed, and what its answer was refused. */
  read: string;
  refused: string[];
  children: string[];
}
/** Every part of a stage, joined. */
async function whole(call: Call, first: Record<string, unknown>, id: string): Promise<{ text: string; parts: number; chars: number }> {
  const texts = [String(first["read"])];
  for (let p = 2; p <= Number(first["parts"] ?? 1); p += 1) texts.push(String((await call({ card: id, part: p }))["read"]));
  return { text: texts.join("\n"), parts: texts.length, chars: texts.reduce((n, t) => n + wireChars(t), 0) };
}
function seatOf(out: Night, writer: Writer, cards: ((read: string) => Record<string, unknown>) | null): Seat<NightAnswer> {
  return {
    name: "test",
    async answer(ask: SeatAsk) {
      const c = open();
      try {
        const s = new McpServer({ counterpart: c, session: ask.session, scope: ask.scope, registryDir: dir, env: { COUNTERPARTS_NIGHT_CHILD: ask.act, COUNTERPARTS_NIGHT_RUN: ask.run } });
        const call: Call = async (args) => (await s.call("dream", { session: ask.session, phase: "cards", ...args })).structuredContent;
        if (ask.act === "card") {
          const id = /card: "([^"]+)"/u.exec(ask.prompt)?.[1] as string;
          const r: Read = { id, skim: "", skimParts: 0, skimChars: 0, write: "", writeParts: 0, writeChars: 0, done: {} };
          out.full.push(r);
          const script = writer(id);
          const skim = await whole(call, await call({ card: id }), id);
          Object.assign(r, { skim: skim.text, skimParts: skim.parts, skimChars: skim.chars });
          if (script === null) throw new Error("the child died after the skim");
          const write = await whole(call, await call({ card: id, open: script.open(skim.text) }), id);
          Object.assign(r, { write: write.text, writeParts: write.parts, writeChars: write.chars });
          r.done = await call({ card: id, ...script.card(write.text, skim.text) });
          if (script.again !== undefined) {
            r.first = r.done;
            r.done = await call({ card: id, ...script.again(write.text) });
          }
        }
        if (ask.act === "cards" && cards !== null) {
          out.read = String((await call({}))["read"]);
          out.refused = ((await call(cards(out.read)))["refused"] as string[] | undefined) ?? [];
        }
      } finally {
        c.close();
      }
      return { refused: null, started: true, code: 0, timedOut: false, error: null, ms: 1 };
    },
  };
}
async function night(writer: Writer, cards: ((read: string) => Record<string, unknown>) | null = () => ({ people: [] })): Promise<Night> {
  runs += 1;
  const out: Night = { full: [], read: "", refused: [], children: [] };
  const r = await runNight({ open, config: { dataDir: dir, injectionBudgetBytes: 9_000 }, run: `nrn_full${String(runs)}`, session: `s-night-${String(runs)}`, scope: SCOPE, kind: { kind: "night" }, seat: seatOf(out, writer, cards), now: () => clock });
  out.children = (r.children ?? []).map((x) => x.child);
  return out;
}
/** The number of the skim line that says this. */
const lineOf = (skim: string, says: string): number => Number((skim.split("\n").find((l) => /^\d+ \| /u.test(l) && l.includes(says)) ?? "0").split(" | ")[0]);
/** The id of the opened memory that says this. */
const opened = (read: string, says: string): string => ((read.slice(read.indexOf("The memories you chose")).split("\n").find((l) => /^[*-] \S+ \| /u.test(l) && l.includes(says)) ?? "").slice(2).split(" | ")[0] as string);
const card = (id: string): string[] => using((c) => (readPersonCard(c.store, id)?.facts ?? []).map((f) => f.text));
const record = (id: string): CardRecord => using((c) => cardRecord(c.store, id));
const console_ = async (args: string[], seat?: Seat<NightAnswer>): Promise<{ code: number; said: string }> => {
  const said: string[] = [];
  const io = { out: (l: string): void => void said.push(l), err: (l: string): void => void said.push(l), prompt: async (): Promise<string> => "" };
  return { code: await cliRun([args[0] as string, "--dir", dir, ...args.slice(1)], { io, env: {}, ...(seat === undefined ? {} : { cardSeat: { seat, open } }) }), said: said.join("\n") };
};

const GOODS = ["rye flour", "lamp oil", "tarred rope", "herring barrels", "sailcloth", "candle wax", "brass hinges", "oak planks", "salt sacks", "copper nails", "wool bales", "tea chests", "clay pipes", "iron hoops"];
/** What matters about Wennick, each said in passing in a memory titled for something else. */
const MATTERS = [
  { title: "Ferry timetable", lead: "The winter ferry timetable came out today.", says: "Wennick is Tove's sister and godmother to little Pell, and takes him on the early boat.", fact: "Tove's sister, and godmother to Pell." },
  { title: "Market day", lead: "Sold out of rye by ten.", says: "Wennick is allergic to walnuts, so nothing from the nut stall goes in her basket.", fact: "Allergic to walnuts." },
  { title: "Choir practice", lead: "Practice ran late again.", says: "Wennick plays the cello in the town orchestra on Thursdays.", fact: "Plays the cello in the town orchestra on Thursdays." },
  { title: "Roof repairs", lead: "The roofers came at last.", says: "Wennick grew up on the island of Hesten and still calls it home.", fact: "Grew up on the island of Hesten, and still calls it home." },
] as const;
/** Sixty memories that name Wennick: work notes, and the four that matter among them. */
async function sixty(): Promise<void> {
  for (let i = 0; i < 60; i += 1) {
    const m = MATTERS[[7, 22, 38, 51].indexOf(i)];
    if (m !== undefined) await remember(`${m.lead} ${m.says}`, { title: m.title, ...(m.title === "Market day" ? {} : { salience: 0.9 }) });
    else await remember(`Counted the ${GOODS[i % GOODS.length] as string} into bay ${String(i + 3)} of the harbour store, ${String(40 + i * 3)} in all. Wennick signed ledger page ${String(100 + i)} for it.`, { title: `Harbour store, bay ${String(i + 3)}`, about: "work" });
  }
}
/** The scripted writer for Wennick: opens the four that matter, and writes them in this order. */
const wennick = (order: readonly number[] = [0, 1, 2, 3]): ReturnType<Writer> => ({
  open: (skim) => MATTERS.map((m) => lineOf(skim, m.says.slice(0, 40))),
  card: (read) => ({ people: [{ id: /\(id: ([^)]+)\)/u.exec(read)?.[1], kind: "person", facts: order.map((k) => ({ text: (MATTERS[k] as (typeof MATTERS)[number]).fact, from: [opened(read, (MATTERS[k] as (typeof MATTERS)[number]).says.slice(0, 40))], ...(k === 0 ? { who: true } : {}) })), best: [opened(read, "island of Hesten")] }] }),
});

describe("a person with sixty memories", () => {
  test("every memory is skimmed by the sentence that names her, the chosen ones are read whole, and the card is written and shown in the writer's order", async () => {
    using((c) => setCardsWriting(c.store, "on"));
    const wen = person("Wennick");
    await sixty();
    const n = await night((id) => (id === wen ? wennick() : null));
    const r = n.full.find((x) => x.id === wen) as Read;
    // THE SKIM: all sixty, oldest first, a line each, and the line carries what the title does not.
    const lines = r.skim.split("\n").filter((l) => /^\d+ \| /u.test(l));
    expect(lines.length).toBe(60);
    expect(lines.map((l) => Number(l.split(" | ")[0]))).toEqual(Array.from({ length: 60 }, (_, i) => i + 1));
    const ferry = lines.find((l) => l.includes("| Ferry timetable |")) as string;
    expect(ferry).toContain("Tove's sister and godmother");
    expect(ferry).not.toContain("winter ferry timetable came out");
    expect(ferry).toContain("Tove said");
    // THE WRITE: the four chosen, whole.
    expect(r.write.split("\n").filter((l) => /^[*-] \S+ \| /u.test(l)).length).toBe(4);
    expect(r.write).toContain("The winter ferry timetable came out today.");
    expect(r.write).not.toContain("Counted the");
    // Both asks fit one tool result here, and say so in their own measure.
    expect([r.skimParts, r.writeParts]).toEqual([1, 1]);
    expect(r.skimChars).toBeLessThan(12_000);
    expect(r.writeChars).toBeLessThan(2_500);
    expect(r.done["refused"]).toBeUndefined();
    // THE CARD, in the order written: not the order of weight (the allergy came from the lightest memory).
    const order = MATTERS.map((m) => m.fact) as [string, ...string[]];
    expect(card(wen)).toEqual(order);
    const shown = using((c) => readPersonCard(c.store, wen));
    expect(shown?.facts[0]?.who).toBe(true);
    expect((shown?.facts[1]?.weight ?? 0) < (shown?.facts[2]?.weight ?? 0)).toBe(true);
    expect(shown?.best.length).toBe(1);
    const rec = record(wen);
    expect(rec.readOf).toBe(60);
    expect(rec.ordered).toEqual(rec.facts);
    expect(rec.read.length).toBe(60);
    // The start of a session, a turn that names her, and the dashboard's page say it in that order.
    using((c) => {
      c.store.setMeta(CARDS_SHOW_KEY, "named-and-start");
      const seats = startSeats(c, "", { scope: SCOPE });
      const start = startCards({ people: seats.people.filter((p) => p.id === wen) }, 9_000)?.block ?? "";
      const named = namedCards(c, { text: "Wennick is coming over later.", session: "aaaa1111-0000-4000-8000-000000000001", room: 9_000, turn: 1, scope: SCOPE });
      for (const block of [start, named]) {
        const at = order.map((f) => block.indexOf(f.replace(/\.$/u, ""))).filter((i) => i >= 0);
        expect(at.length).toBeGreaterThanOrEqual(3);
        expect(at).toEqual([...at].sort((a, b) => a - b));
        expect(block.indexOf(order[0].replace(/\.$/u, ""))).toBeGreaterThanOrEqual(0);
      }
    });
    const d = Dashboard.open({ dir });
    try {
      const view = JSON.parse(viewReply(new URL("http://x.invalid/api/people"), d.source, LOCAL_HOST)?.body as string) as PeopleView;
      expect(view.people.find((p) => p.id === wen)?.facts.map((f) => f.text)).toEqual(order);
    } finally {
      d.close();
    }
  });

  test("what a session writes on the card since goes first after who she is; what a later night adds goes after; and the night's undo puts the card back exactly", async () => {
    using((c) => setCardsWriting(c.store, "on"));
    const wen = person("Wennick");
    await sixty();
    await night((id) => (id === wen ? wennick() : null));
    const order = MATTERS.map((m) => m.fact) as [string, ...string[]];
    const before = record(wen);
    nextDay();
    // In a session, the counterpart writes one on the card itself.
    const said = (await door("remember", { text: "Wennick is training for the spring regatta.", saidBy: "self", kind: "person", [PEOPLE_FIELD]: ["Wennick"] }))["id"] as string;
    expect(card(wen)).toEqual([order[0], "Wennick is training for the spring regatta.", ...order.slice(1)]);
    // One new memory is not enough to read her in full again: the ordinary ask has it, and its fact goes last.
    const kiln = await remember("Wennick has taken up pottery, and fires her own kiln behind the boathouse.");
    const n = await night(() => null, (read) => (read.includes(`(id: ${wen})`) ? { people: [{ id: wen, kind: "person", facts: [{ text: "Fires her own kiln behind the boathouse.", from: [kiln] }] }] } : { people: [] }));
    expect(n.full.map((x) => x.id)).not.toContain(wen);
    expect(n.read).toContain(`(id: ${wen})`);
    expect(card(wen)).toEqual([order[0], "Wennick is training for the spring regatta.", ...order.slice(1), "Fires her own kiln behind the boathouse."]);
    expect(record(wen).readAt).toBe(before.readAt as number);
    // That night taken back, then the first: the card is what it was, then nothing.
    expect((await console_(["dream", "--undo-cards", `nrn_full${String(runs)}`])).code).toBe(0);
    expect(card(wen)).toEqual([order[0], "Wennick is training for the spring regatta.", ...order.slice(1)]);
    const facts = before.facts;
    expect((await console_(["dream", "--undo-cards", "nrn_full1"])).code).toBe(0);
    const back = record(wen);
    expect(back.readAt).toBeUndefined();
    expect(back.ordered).toBeUndefined();
    expect(back.readOf).toBeUndefined();
    expect(back.read).toEqual([said]);
    expect(back.best).toEqual([]);
    // Only what the session wrote is still in the record (no night has judged her now, so nothing is shown); the night's own facts are archived.
    expect(back.facts).toEqual([said]);
    using((c) => expect(facts.every((id) => c.store.row(id)?.archived === 1 && isCardFact(c.store.row(id)))).toBe(true));
  });
});

/** Someone with `n` plain memories, each naming them. */
async function known(name: string, n: number, what = "came by the quay"): Promise<string> {
  const id = person(name);
  for (let i = 0; i < n; i += 1) await remember(`${name} ${what} with ${GOODS[i % GOODS.length] as string} for stall ${String(i + 1)}.`);
  return id;
}
/** A writer that opens the first three lines and writes one fact from the first. */
const plain = (text: string, more: Record<string, unknown>[] = []): ReturnType<Writer> => ({
  open: () => [1, 2, 3],
  card: (read) => ({ people: [{ id: /\(id: ([^)]+)\)/u.exec(read)?.[1], kind: "person", facts: [{ text, from: [(read.split("\n").find((l) => /^[*-] \S+ \| /u.test(l)) ?? "").slice(2).split(" | ")[0]] }, ...more] }] }),
});

describe("who is read in full, and when", () => {
  test("a few a night: whoever never was, the closest first, then whoever most is told of; nobody with only a few memories", async () => {
    using((c) => setCardsWriting(c.store, "on"));
    const F = CARDS_TUNABLES.FULL_PEOPLE;
    expect(F).toBe(3);
    const [a, b, c_] = [await known("Anselm", 14), await known("Birgit", 12), await known("Corwin", 11)];
    const edda = await known("Edda", 9);
    const dag = await known("Dag", CARDS_TUNABLES.FULL_MIN - 1);
    const few = await known("Fenna", CARDS_TUNABLES.FULL_MIN - 1);
    const wife = await remember("Dag is my husband, and has been for eleven years now.");
    const friend = await remember("Edda is my friend from the rowing club.");
    // Nobody's relation is known yet: by how much is told of each. The ordinary ask has the others, and learns who two of them are.
    const one = await night(
      (id) => plain(`Comes by the quay, ${id === a ? "first" : id === b ? "second" : "third"}.`),
      () => ({ people: [{ id: dag, kind: "person", relation: "partner", relationFrom: [wife] }, { id: edda, kind: "person", relation: "friend", relationFrom: [friend] }] }),
    );
    expect(one.full.map((x) => x.id)).toEqual([a, b, c_]);
    expect(one.children.filter((x) => x === "card").length).toBe(F);
    expect(one.children.at(-1)).toBe("cards");
    expect(record(dag).role?.is).toBe("partner");
    nextDay();
    // Someone new, told of more than either: the husband is still read first, then the friend, then her.
    const gro = await known("Gro", 12);
    const two = await night((id) => plain(`Is ${id === dag ? "married to Tove" : "seen at the quay most weeks"}.`));
    expect(two.full.map((x) => x.id)).toEqual([dag, edda, gro]);
    nextDay();
    // Everyone with enough told is read; Fenna, with a few, never is, and nothing new has been told of the rest.
    const three = await night(() => plain("Keeps to the quay."));
    expect(three.full).toEqual([]);
    expect(record(few).readAt).toBeUndefined();
  });

  test("read again in full only once enough has been told since, and then the card is rewritten: kept, replaced and left out", async () => {
    using((c) => setCardsWriting(c.store, "on"));
    const pell = await known("Pell", 8);
    const first = await night(() => plain("Brings rye flour to the quay.", []));
    expect(first.full.map((x) => x.id)).toEqual([pell]);
    const [flour] = record(pell).facts as [string];
    nextDay();
    await remember("Pell has moved to a houseboat on the east canal.");
    expect((await night(() => plain("x"))).full).toEqual([]);
    nextDay();
    // A quarter of what was read: two since.
    const tuba = await remember("Pell plays the tuba in the harbour band, every Friday.");
    const again = await night((id) => ({
      open: (skim) => [lineOf(skim, "houseboat"), lineOf(skim, "tuba")],
      card: (read) => ({ people: [{ id, kind: "person", facts: [{ text: "Plays the tuba in the harbour band.", from: [tuba], who: false }, { text: "Lives on a houseboat on the east canal.", from: [opened(read, "houseboat")] }, { keep: "mem_nothing" }] }] }),
    }));
    expect(again.full.map((x) => x.id)).toEqual([pell]);
    // The card as it stood was shown with the memories. The fact not kept is in Tove's own words: it stays, after the writer's.
    expect((again.full[0] as Read).write).toContain(`- ${flour} | `);
    expect((again.full[0] as Read).done).toMatchObject({ off: 0, stayed: 1 });
    expect((again.full[0] as Read).done["refused"]).toEqual([`${pell}: keep mem_nothing: not a fact on this card`]);
    expect(card(pell)).toEqual(["Plays the tuba in the harbour band.", "Lives on a houseboat on the east canal.", "Brings rye flour to the quay."]);
    using((c) => expect(c.store.row(flour)?.archived).toBe(0));
    // Taken back: the first read's card, exactly.
    const now = record(pell);
    expect((await console_(["dream", "--undo-cards"])).code).toBe(0);
    const back = record(pell);
    expect(back.facts).toEqual([flour]);
    expect(back.ordered).toEqual([flour]);
    expect(back.readOf).toBe(8);
    expect(back.readAt).toBeLessThan(now.readAt as number);
    expect(card(pell)).toEqual(["Brings rye flour to the quay."]);
    using((c) => expect(now.facts.filter((id) => id !== flour).every((id) => c.store.row(id)?.archived === 1)).toBe(true));
  });

  test("left out of a full read, what Tove said stays on the card unless it is named as no longer true; what the counterpart said or worked out comes off", async () => {
    using((c) => setCardsWriting(c.store, "on"));
    const pell = await known("Pell", 6);
    const loom = await remember("Pell weaves on a floor loom her grandmother left her.");
    const boat = await remember("Pell lives on a houseboat on the east canal.");
    const mine = await remember("Pell seemed glad of the company at the quay, and stayed to talk about the tides.", { saidBy: "self" });
    const first = await night((id) => ({
      open: (skim) => [lineOf(skim, "floor loom"), lineOf(skim, "houseboat"), lineOf(skim, "glad of the company")],
      card: () => ({ people: [{ id, kind: "person", facts: [{ text: "Weaves on a floor loom her grandmother left her.", from: [loom] }, { text: "Lives on a houseboat on the east canal.", from: [boat] }, { text: "Likes to stay and talk about the tides.", from: [mine] }] }] }),
    }));
    expect(first.full.map((x) => x.id)).toEqual([pell]);
    const before = record(pell);
    const [weaves, lives, talks] = before.facts as [string, string, string];
    using((c) => expect([weaves, lives, talks].map((id) => c.store.row(id)?.said_by)).toEqual(["owner", "owner", "self"]));
    nextDay();
    const flat_ = await remember("Pell has sold the houseboat and moved into a flat above the chandlery.");
    await remember("Pell came to the quay for candle wax and a word about the regatta.");
    await remember("Pell came to the quay again for lamp oil before the dark evenings.");
    // The writer keeps nothing: one new fact, and the houseboat named as no longer true.
    const again = await night((id) => ({
      open: (skim) => [lineOf(skim, "chandlery")],
      card: () => ({ people: [{ id, kind: "person", noLonger: [lives], facts: [{ text: "Lives in a flat above the chandlery.", from: [flat_] }] }] }),
    }));
    expect((again.full[0] as Read).done).toMatchObject({ facts: 1, off: 2, stayed: 1 });
    // What she said and nobody called untrue is still there, after the writer's order.
    expect(card(pell)).toEqual(["Lives in a flat above the chandlery.", "Weaves on a floor loom her grandmother left her."]);
    expect(record(pell).ordered?.at(-1)).toBe(weaves);
    using((c) => expect([weaves, lives, talks].map((id) => c.store.row(id)?.archived)).toEqual([0, 1, 1]));
    expect((await console_(["dream", "--undo-cards"])).code).toBe(0);
    expect(card(pell)).toEqual(["Weaves on a floor loom her grandmother left her.", "Lives on a houseboat on the east canal.", "Likes to stay and talk about the tides."]);
    expect(record(pell).ordered).toEqual(before.ordered as string[]);
  });

  test("a read that dies leaves the card and the night as they were, and she is read another night, after the others", async () => {
    using((c) => setCardsWriting(c.store, "on"));
    const pell = await known("Pell", 12);
    const oda = await known("Oda", 9);
    const one = await night((id) => (id === pell ? null : plain("Brings lamp oil to the quay.")));
    expect(one.full.map((x) => x.id)).toEqual([pell, oda]);
    expect(one.children.slice(0, 2)).toEqual(["dream", "reflection"]);
    expect(one.children.filter((x) => x === "card").length).toBe(2);
    expect(record(pell)).toMatchObject({ facts: [], who: null });
    expect(record(pell).readAt).toBeUndefined();
    expect(card(oda)).toEqual(["Brings lamp oil to the quay."]);
    using((c) => expect(JSON.parse(c.store.getMeta(`${CARDS_NIGHT_PREFIX}nrn_full1`) ?? "{}")).toMatchObject({ full: [oda] }));
    nextDay();
    const rurik = await known("Rurik", 8);
    const two = await night(() => plain("Is at the quay most mornings."));
    expect(two.full.map((x) => x.id)).toEqual([rurik, pell]);
    expect(card(pell)).toEqual(["Is at the quay most mornings."]);
  });

  test("an answer that keeps and takes nothing leaves the card's facts where they were", async () => {
    using((c) => setCardsWriting(c.store, "on"));
    const pell = await known("Pell", 8);
    await night(() => plain("Brings rye flour to the quay."));
    nextDay();
    for (const t of ["a kettle", "a ladder"]) await remember(`Pell lent me ${t} for the week.`);
    const n = await night((id) => ({ open: () => [9, 10], card: () => ({ people: [{ id, kind: "person", facts: [{ text: "My neighbour lends things.", from: ["nothing"] }] }] }) }));
    expect(((n.full[0] as Read).done["refused"] as string[]).at(-1)).toContain("no fact taken or kept");
    expect(card(pell)).toEqual(["Brings rye flour to the quay."]);
    expect(record(pell).readOf).toBe(8);
  });

  test("what was told in confidence is not in the skim; a hidden or removed person, and anyone with the switch off, is never read", async () => {
    using((c) => setCardsWriting(c.store, "on"));
    const pell = await known("Pell", 9);
    await remember("Pell told me in confidence that the bakery is closing; don't tell anyone.");
    const hid = await known("Signe", 9);
    const gone = await known("Tomas", 9);
    expect((await console_(["person-cards-show", "hide", "Signe"])).code).toBe(0);
    using((c) => c.store.archive(gone, "retired"));
    const n = await night(() => plain("Comes by with rye flour."));
    expect(n.full.map((x) => x.id)).toEqual([pell]);
    expect((n.full[0] as Read).skim).not.toContain("bakery is closing");
    expect((n.full[0] as Read).skim).toContain(": 9.");
    using((c) => {
      // Asked for by id all the same: nothing is read.
      for (const id of [hid, gone]) expect(c.dreams.askCardFull("r", id).stage).toBe("none");
      setCardsWriting(c.store, "off");
      expect(c.dreams.askCardFull("r", pell)).toMatchObject({ on: false, stage: "none" });
    });
    nextDay();
    for (let i = 0; i < 4; i += 1) await remember(`Pell rowed out past the point on day ${String(i)}.`);
    expect((await night(() => plain("x"))).children).not.toContain("card");
  });

  test("a card no night has read in full still reads by weight", async () => {
    using((c) => setCardsWriting(c.store, "on"));
    const wen = person("Wennick");
    const light = await remember("Wennick mends clocks.", { salience: 0.2 });
    const heavy = await remember("Wennick keeps bees at the allotment.", { salience: 0.95 });
    const n = await night(() => null, () => ({ people: [{ id: wen, kind: "person", facts: [{ text: "Mends clocks.", from: [light] }, { text: "Keeps bees at the allotment.", from: [heavy] }] }] }));
    expect(n.full).toEqual([]);
    expect(record(wen).readAt).toBeUndefined();
    expect(card(wen)).toEqual(["Keeps bees at the allotment.", "Mends clocks."]);
  });
});

describe("one run, one record", () => {
  test("an answer refused whole and sent again in the same read: taken back, the card is what it was before the first", async () => {
    using((c) => setCardsWriting(c.store, "on"));
    const pell = await known("Pell", 8);
    await remember("Pell is my friend from the rowing club, since we were at school.");
    const out: Night = { full: [], read: "", refused: [], children: [] };
    const first = seatOf(out, (id) => ({
      open: (skim) => [lineOf(skim, "rye flour"), lineOf(skim, "rowing club")],
      card: (read) => ({ people: [{ id, kind: "person", relation: "friend", relationFrom: [opened(read, "rowing club")], facts: [{ text: "Brings rye flour to the quay.", from: [opened(read, "rye flour")] }], best: [opened(read, "rye flour")] }] }),
    }), null);
    expect((await console_(["dream", "--card", "Pell"], first)).code).toBe(0);
    const before = record(pell);
    expect(before).toMatchObject({ role: { is: "friend" }, readOf: 9 });
    expect(before.best.length).toBe(1);
    nextDay();
    await remember("Pell lends a hand with the nets every autumn.");
    const [flour] = before.facts as [string];
    const second = seatOf(out, (id) => ({
      open: (skim) => [2, lineOf(skim, "nets")],
      // Nothing of the first answer's facts can be taken, but it changes the relation and the best memory.
      card: (read) => ({ people: [{ id, kind: "person", relation: "none", facts: [{ text: "My friend lends a hand.", from: [opened(read, "nets")] }], best: [opened(read, "nets")] }] }),
      again: (read) => ({ people: [{ id, kind: "person", facts: [{ text: "Lends a hand with the nets every autumn.", from: [opened(read, "nets")] }, { keep: flour }] }] }),
    }), null);
    const said = await console_(["dream", "--card", "Pell"], second);
    expect((out.full.at(-1) as Read).first?.["refused"]).toHaveLength(2);
    expect(said.said).toContain("1 on, 0 off, 1 kept.");
    expect(card(pell)).toEqual(["Lends a hand with the nets every autumn.", "Brings rye flour to the quay."]);
    expect(record(pell).role).toBeNull();
    expect((await console_(["dream", "--undo-cards"])).code).toBe(0);
    // All but when the cards were last swept, which is no night's doing (the sweep before this read moved it).
    expect({ ...record(pell), checkedAt: 0 }).toEqual({ ...before, checkedAt: 0 });
  });

  test("a fact written in a session is listed with the card in both asks, is not written a second time, and a full read keeps and places it or leaves it out, never archiving it", async () => {
    using((c) => setCardsWriting(c.store, "on"));
    const wen = person("Wennick");
    const hives = await remember("Wennick keeps bees at the allotment by the canal, six hives of them now.");
    const tuba = await remember("Wennick plays the tuba in the harbour band, every Friday.");
    const said = (await door("remember", { text: "Wennick keeps bees at the allotment by the canal.", saidBy: "self", kind: "person", [PEOPLE_FIELD]: ["Wennick"] }))["id"] as string;
    // The ordinary ask lists it by id with the card's facts, and the same words from tonight's sources are not a second fact.
    const n = await night(() => null, () => ({ people: [{ id: wen, kind: "person", facts: [{ text: "Wennick keeps bees at the allotment by the canal.", from: [hives] }] }] }));
    expect(n.read).toContain(`- ${said} | `);
    expect(n.read.slice(n.read.indexOf("Facts on the card"), n.read.indexOf("Memories, whole"))).toContain("Wennick keeps bees at the allotment by the canal.");
    expect(n.refused).toEqual([`${wen}: a fact from ${hives}: already on the card`]);
    expect(record(wen).facts).toEqual([said]);
    // A full read is shown it the same way, keeps it by id and gives it a place.
    const out: Night = { full: [], read: "", refused: [], children: [] };
    const keeps = seatOf(out, (id) => ({ open: () => [1, 2], card: () => ({ people: [{ id, kind: "person", facts: [{ text: "Plays the tuba in the harbour band.", from: [tuba] }, { keep: said }, { text: "wennick keeps bees at the allotment by the canal.", from: [hives] }] }] }) }), null);
    expect((await console_(["dream", "--card", "Wennick"], keeps)).said).toContain("1 on, 0 off, 1 kept.");
    expect((out.full[0] as Read).write).toContain(`- ${said} | `);
    expect(card(wen)).toEqual(["Plays the tuba in the harbour band.", "Wennick keeps bees at the allotment by the canal."]);
    expect(record(wen).said).toEqual([said]);
    // Left out, it comes off the card and stays the memory it was.
    const drops = seatOf(out, (id) => ({ open: () => [2], card: () => ({ people: [{ id, kind: "person", facts: [{ keep: record(wen).facts.find((x) => x !== said) }] }] }) }), null);
    expect((await console_(["dream", "--card", "Wennick"], drops)).said).toContain("0 on, 1 off, 1 kept.");
    expect(card(wen)).toEqual(["Plays the tuba in the harbour band."]);
    using((c) => expect(c.store.row(said)).toMatchObject({ archived: 0, body: "Wennick keeps bees at the allotment by the canal.", source: c.store.row(hives)?.source === undefined ? null : c.store.row(said)?.source }));
    using((c) => expect(isCardFact(c.store.row(said))).toBe(false));
  });

  test("the child of a full read is planned as the cards' child is: the dream tool alone, told which act it serves and which run", () => {
    const plan = planNightChild({ config: { dataDir: join(root, "plan"), injectionBudgetBytes: 9_000 }, run: "card_1", prompt: "p", scope: "/x", session: "card-card_1", child: "card", tools: ["mcp__counterparts__dream"], deny: ["mcp__counterparts__reflect", "mcp__counterparts__self_page"] });
    const cards = planNightChild({ config: { dataDir: join(root, "plan"), injectionBudgetBytes: 9_000 }, run: "card_1", prompt: "p", scope: "/x", session: "card-card_1", child: "cards", tools: ["mcp__counterparts__dream"], deny: ["mcp__counterparts__reflect", "mcp__counterparts__self_page"] });
    expect(plan.ok).toBe(cards.ok);
    const env = (child: string): string => `\\"COUNTERPARTS_SESSION\\":\\"card-card_1\\",\\"COUNTERPARTS_SCOPE\\":\\"/x\\",\\"COUNTERPARTS_NIGHT_CHILD\\":\\"${child}\\",\\"COUNTERPARTS_NIGHT_RUN\\":\\"card_1\\"`;
    expect(JSON.stringify(plan.args)).toContain(env("card"));
    expect(JSON.stringify(plan.args).replace(env("card"), env("cards"))).toBe(JSON.stringify(cards.args));
    expect(plan.args).toContain("--strict-mcp-config");
  });
});

describe("counterparts dream --card", () => {
  test("reads one person now, says what went on and came off, and is taken back as a night's cards are", async () => {
    using((c) => setCardsWriting(c.store, "on"));
    const wen = person("Wennick");
    await sixty();
    const out: Night = { full: [], read: "", refused: [], children: [] };
    const seat = seatOf(out, (id) => (id === wen ? wennick([0, 2]) : null), null);
    const first = await console_(["dream", "--card", "wennick"], seat);
    expect(first.code).toBe(0);
    expect(first.said).toContain("Wennick's card, read in full: 2 on, 0 off, 0 kept.");
    expect(first.said).toContain(`  + ${MATTERS[0].fact}`);
    expect(first.said).toContain(`  1. ${MATTERS[0].fact}`);
    expect(card(wen)).toEqual([MATTERS[0].fact, MATTERS[2].fact]);
    const run = /--undo-cards (card_[0-9a-f]+)/u.exec(first.said)?.[1] as string;
    // Again, though nothing new was told: asked for, it is read. One kept by saying it again, one left out, one new and refused.
    const seat2 = seatOf(out, () => ({
      open: (skim) => [lineOf(skim, "sister and godmother"), lineOf(skim, "walnuts")],
      card: (read) => ({ people: [{ id: wen, kind: "person", facts: [{ text: "Allergic to walnuts.", from: [opened(read, "walnuts")] }, { text: MATTERS[0].fact, from: [opened(read, "sister and godmother")], who: true }, { text: "My favourite person on the quay.", from: [opened(read, "walnuts")] }] }] }),
    }), null);
    const second = await console_(["dream", "--card", wen], seat2);
    // The cello, in Tove's own words and left out, stays; the console says so.
    expect(second.said).toContain("1 on, 0 off, 2 kept (1 of them in your own words, which the read left out and which stay).");
    expect(second.said).toMatch(/Refused \(1\): 1 × say whose/u);
    // Who she is still comes first, wherever the writer put it.
    expect(card(wen)).toEqual([MATTERS[0].fact, "Allergic to walnuts.", MATTERS[2].fact]);
    expect((await console_(["dream", "--undo-cards"])).code).toBe(0);
    expect(card(wen)).toEqual([MATTERS[0].fact, MATTERS[2].fact]);
    expect((await console_(["dream", "--undo-cards", run])).code).toBe(0);
    expect(card(wen)).toEqual([]);
    expect(record(wen).readAt).toBeUndefined();
  });

  test("a child that dies writes nothing and says so; a name nobody has, two flags, an observer and the switch off are refused before any child starts", async () => {
    const wen = person("Wennick");
    await sixty();
    const out: Night = { full: [], read: "", refused: [], children: [] };
    const dead = seatOf(out, () => null, null);
    const off = await console_(["dream", "--card", "Wennick"], dead);
    expect(off.code).toBe(2);
    expect(off.said).toContain("dream --cards on");
    using((c) => setCardsWriting(c.store, "on"));
    expect((await console_(["dream", "--card", "Nobody"], dead)).code).toBe(2);
    expect((await console_(["dream", "--card", "Wennick", "--list"], dead)).code).toBe(1);
    expect((await console_(["dream", "--card", "Wennick", "--observer"], dead)).code).toBe(2);
    expect(out.full).toEqual([]);
    const died = await console_(["dream", "--card", "Wennick"], dead);
    expect(died.code).toBe(3);
    expect(died.said).toContain("Nothing was written");
    expect(record(wen)).toMatchObject({ facts: [], who: null });
    // The owner, by that word.
    for (let i = 0; i < 3; i += 1) await remember(`I row out past the point most mornings, weather ${String(i)}.`, { about: "owner" });
    const mine = seatOf(out, () => ({ open: () => [1], card: (read) => ({ people: [{ id: OWNER_CARD_ID, facts: [{ text: "Rows out past the point most mornings.", from: [(read.split("\n").find((l) => /^[*-] \S+ \| /u.test(l)) ?? "").slice(2).split(" | ")[0]] }] }] }) }), null);
    expect((await console_(["dream", "--card", "owner"], mine)).said).toContain("+ Rows out past the point most mornings.");
    // The help says both flags.
    const help = (await console_(["dream", "--help"])).said;
    expect(help).toContain('--card "<name>"');
    expect(help).toContain("--cards on|off");
  });
});
