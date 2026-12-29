/**
 * THE NIGHT WRITES PERSON CARDS (`core/dream/cards.ts`, 2026-12-23), through
 * the night's own door: memories by MCP `remember`, then `runNight` with a
 * scripted claude in the seat, whose cards child calls the memory's MCP server
 * as a night child does. The scripted one also misbehaves: what a card may not
 * hold is held by code, not by the prompt.
 *
 * Hermetic: a fresh temp data dir per test, removed after. Invented people.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { nightRowTimeoutMs, runNight } from "../src/adapters/claude-code/night-run.js";
import type { NightAnswer } from "../src/adapters/claude-code/night-run.js";
import { run as cliRun } from "../src/adapters/cli/index.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { emptyRegistry, setScope, writeScopes } from "../src/adapters/scopes.js";
import { Counterpart } from "../src/core/counterpart.js";
import type { Seat, SeatAct, SeatAsk } from "../src/core/counterpart.js";
import { CARDS_TUNABLES } from "../src/core/dream/index.js";
import { OWNER_CARD_ID, cardRecord, outOfSight, cardsWriting, isCardFact, quietPeople, readPersonCard, setCardsWriting } from "../src/core/person-card.js";
import type { PersonCard } from "../src/core/person-card.js";
import { mentioned } from "./person-cards-fixture.js";

const SCOPE = "/proj/canal";
const DAY_MS = 86_400_000;
let root: string;
let dir: string;
let clock: number;
let runs: number;
/** The owner's time zone, where a test is about it; else this process's. */
let zone: string | undefined;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-person-cards-"));
  dir = join(root, "store");
  clock = Date.parse("2026-12-01T18:00:00Z");
  runs = 0;
  zone = undefined;
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const open = (): Counterpart => Counterpart.open({ dir, snapshotsDir: join(root, "snaps"), identity: { name: "Tove" }, now: () => clock, budgetBytes: 9_000, ...(zone === undefined ? {} : { timeZone: zone }) });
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
function person(name: string, aliases: string[] = []): string {
  return using((c) => c.store.put({ type: "schema", kind: "person", title: name, body: name, meta: { role: "entity", name, aliases } }));
}
async function chat(args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const c = open();
  // `in`: another conversation than the usual one; `scope`, another folder.
  const { in: session = "s-chat", scope = SCOPE, ...rest } = args as { in?: string; scope?: string };
  try {
    const s = new McpServer({ counterpart: c, session, scope, registryDir: dir, env: {} });
    const r = await s.call("remember", { session, ...rest });
    expect(r.isError).not.toBe(true);
    return r.structuredContent;
  } finally {
    c.close();
  }
}
const remember = async (text: string, over: Record<string, unknown> = {}): Promise<string> => (await chat({ text, saidBy: "owner", ...over }))["id"] as string;
async function remove(id: string, undo = false): Promise<void> {
  const c = open();
  try {
    const s = new McpServer({ counterpart: c, session: "s-chat", scope: SCOPE, registryDir: dir, env: {} });
    await s.call("recall", { session: "s-chat", ...(undo ? { handle: "deleted" } : { ids: [id] }) });
    const r = await s.call("remember", { session: "s-chat", remove: { id, ...(undo ? { undo: true } : {}) } });
    expect(JSON.stringify(r.structuredContent)).toContain(undo ? '"released"' : '"held"');
  } finally {
    c.close();
  }
}

type Call = (tool: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>;
type Act = (call: Call, ask: SeatAsk) => Promise<void>;
interface Night {
  acts: SeatAct[];
  asks: SeatAsk[];
  children: string[];
  /** What the cards child was shown. */
  read: string;
  refused: string[];
}
/** A whole night. `answer` is the cards child's answer, given what it was shown. */
/** The session that starts the nights, when it is one and the same. */
let nightSession: string | null = null;
async function night(answer: ((read: string) => Record<string, unknown>) | null, others: Partial<Record<SeatAct, Act>> = {}): Promise<Night> {
  runs += 1;
  const out: Night = { acts: [], asks: [], children: [], read: "", refused: [] };
  const seat: Seat<NightAnswer> = {
    name: "test",
    async answer(ask) {
      out.acts.push(ask.act);
      out.asks.push(ask);
      const c = open();
      try {
        const s = new McpServer({ counterpart: c, session: ask.session, scope: ask.scope, registryDir: dir, env: { COUNTERPARTS_NIGHT_CHILD: ask.act, COUNTERPARTS_NIGHT_RUN: ask.run }, ...(existsSync(join(root, "scopes.json")) ? { scopesFile: join(root, "scopes.json") } : {}) });
        const call: Call = async (tool, args) => (await s.call(tool, { session: ask.session, ...args })).structuredContent;
        await others[ask.act]?.(call, ask);
        if (ask.act === "cards" && answer !== null) {
          out.read = String((await call("dream", { phase: "cards" }))["read"]);
          const done = await call("dream", { phase: "cards", ...mentioned(out.read, answer(out.read)) });
          out.refused = (done["refused"] as string[] | undefined) ?? [];
        }
      } finally {
        c.close();
      }
      return { refused: null, started: true, code: 0, timedOut: false, error: null, ms: 1 };
    },
  };
  const r = await runNight({ open, config: { dataDir: dir, injectionBudgetBytes: 9_000 }, run: `nrn_cards${String(runs)}`, session: nightSession ?? `s-night-${String(runs)}`, scope: SCOPE, kind: { kind: "night" }, seat, now: () => clock });
  out.children = (r.children ?? []).map((x) => x.child);
  return out;
}
const card = (id: string): PersonCard | null => using((c) => readPersonCard(c.store, id));
const texts = (id: string): string[] => (card(id)?.facts ?? []).map((f) => f.text);
const one = (id: string, over: Record<string, unknown>): Record<string, unknown> => ({ people: [{ id, kind: "person", ...over }] });

/** The command that lifts what holds someone, as the console gives it. */
function liftFrom(said: string): string[] {
  const all = [...said.matchAll(/person-cards-show (unhide \S+ --not-a-loss(?: (?:mem_\w+|erased))+)/gu)].map((m) => m[1] as string);
  return (all.at(-1) ?? "unhide nobody").split(" ");
}

describe("a night with the switch on", () => {
  test("facts are memories of their own: linked to the person and the originals, with who said it", async () => {
    switchOn();
    const wen = person("Wennick");
    const said = await remember("Wennick is my brother and he is allergic to walnuts.");
    const guess = await remember("Wennick seems to like long train rides.", { saidBy: "inferred" });
    const n = await night(() =>
      one(wen, {
        relation: "sibling",
        relationFrom: [said],
        facts: [
          { text: "Allergic to walnuts.", from: [said] },
          { text: "Allergic to walnuts and likes long train rides.", from: [said, guess] },
        ],
        best: [said],
      }),
    );
    expect(n.refused).toEqual([]);
    expect(n.children.at(-1)).toBe("cards");
    // Whole, not a title.
    expect(n.read).toContain("Wennick is my brother and he is allergic to walnuts.");
    const got = card(wen);
    expect(got).toMatchObject({ kind: "person", role: "sibling", best: [{ id: said }] });
    // The weakest source says who said it.
    expect(Object.fromEntries((got?.facts ?? []).map((f) => [f.text, f.saidBy]))).toEqual({ "Allergic to walnuts.": "owner", "Allergic to walnuts and likes long train rides.": "inferred" });
    using((c) => {
      const id = got?.facts.find((f) => f.saidBy === "owner")?.id as string;
      const row = c.store.row(id);
      expect(row).toMatchObject({ type: "memory", archived: 0, source: "dreamed", said_by: "owner" });
      expect((JSON.parse(row?.meta ?? "{}") as { sources: string[] }).sources).toEqual([said]);
      expect(c.store.subjectsOf(id)).toContain(wen);
    });
  });

  test("six facts a night for everyone together, whatever is sent; only shown memories may be cited", async () => {
    switchOn();
    const wen = person("Wennick");
    const pell = person("Pell");
    const things = ["walnuts", "cycling", "harbours", "cellos", "gardening", "chess", "bread", "maps"];
    const ids: string[] = [];
    for (const t of things) ids.push(await remember(`Wennick cares a lot about ${t}.`));
    const p = await remember("Pell works at the harbour school.");
    await remember("Pell walks there most mornings.");
    const n = await night(() => ({
      people: [
        { id: wen, kind: "person", facts: things.map((t, i) => ({ text: `Cares a lot about ${t}.`, from: [ids[i]] })) },
        { id: pell, kind: "person", facts: [{ text: "Works at the harbour school.", from: [p] }] },
        { id: "sch_nobody", kind: "person", facts: [{ text: "Someone else.", from: [p] }] },
      ],
    }));
    expect(texts(wen).length).toBe(CARDS_TUNABLES.FACTS_PER_NIGHT);
    expect(card(pell)).toBeNull();
    expect(n.refused.filter((r) => r.includes("facts a night")).length).toBe(3);
    expect(n.refused.some((r) => r.startsWith("sch_nobody"))).toBe(true);
    // Another person's memory isn't a source, though it was shown.
    nextDay();
    await remember("Pell bakes on Saturdays.");
    await remember("Wennick repaired the gate.");
    const later = await night(() => one(pell, { facts: [{ text: "Repairs gates.", from: [ids[0]] }] }));
    expect(later.refused.some((r) => r.includes("cite only"))).toBe(true);
    expect(card(pell)).toBeNull();
  });

  test("the newest statement wins: a guess doesn't replace what they said, nor an older word a newer", async () => {
    switchOn();
    const wen = person("Wennick");
    const old = await remember("Wennick works at the bakery.");
    await remember("Wennick has a red bicycle.");
    await night(() => one(wen, { facts: [{ text: "Works at the bakery.", from: [old] }] }));
    const first = card(wen)?.facts[0]?.id as string;
    nextDay();
    const guess = await remember("Wennick probably works from home.", { saidBy: "inferred" });
    const newer = await remember("Wennick started at the print shop.");
    const n = await night(() =>
      one(wen, {
        facts: [
          { text: "Works from home.", from: [guess], replaces: first },
          { text: "Works at the print shop.", from: [newer], replaces: first },
        ],
      }),
    );
    expect(n.refused.some((r) => r.includes("less sure"))).toBe(true);
    expect(texts(wen)).toEqual(["Works at the print shop."]);
    nextDay();
    const latest = card(wen)?.facts[0]?.id as string;
    const early = await remember("Wennick mended the gate.");
    using((c) => c.store["ops"].run("UPDATE memories SET learned_on = '2026-11-01' WHERE id = ?", early));
    const older = await night(() => one(wen, { facts: [{ text: "Works as a gate mender.", from: [early], replaces: latest }] }));
    expect(older.refused.some((r) => r.includes("newer"))).toBe(true);
    expect(texts(wen)).toEqual(["Works at the print shop."]);
    using((c) => expect(c.store.row(first)).toMatchObject({ archived: 1, archived_reason: "card-fact-replaced" }));
  });

  test("best memories: three at most, one changed a night, and choosing one leaves it as strong as it was", async () => {
    switchOn();
    const wen = person("Wennick");
    const m: string[] = [];
    for (const t of ["We swam in the cold lake at dawn", "The night the roof blew off", "He drove all night to reach us", "The long talk on the pier", "He taught me to skate"]) m.push(await remember(`${t}, Wennick and I.`));
    const before = using((c) => m.map((id) => JSON.stringify(c.store.physicsOf(id))));
    const n = await night(() => one(wen, { best: [m[0], m[1], m[2], m[3]] }));
    expect(card(wen)?.best.map((b) => b.id)).toEqual([m[0], m[1], m[2]] as string[]);
    expect(n.refused.some((r) => r.includes("most"))).toBe(true);
    using((c) => expect(m.map((id) => JSON.stringify(c.store.physicsOf(id)))).toEqual(before));
    nextDay();
    await remember("Wennick mended the fence.");
    await night(() => one(wen, { best: [m[3], m[4], m[0]] }));
    const best = card(wen)?.best.map((b) => b.id) ?? [];
    expect(best.length).toBe(3);
    expect(best.filter((id) => ![m[0], m[1], m[2]].includes(id)).length).toBe(1);
  });
});

describe("told in confidence", () => {
  const SECRETS = [
    "Wennick is leaving the bakery in spring, and I don't want to tell Pell.",
    "Wennick told me in confidence that he sold the boat.",
    "Wennick has a second mortgage, but nobody knows yet.",
    "Wennick owes his uncle money; please keep that to yourself.",
    "Wennick is planning a surprise trip to Lisbon.",
  ];
  test("never shown to the cards child as something to use, never on a card as a fact, a best memory or a source", async () => {
    switchOn();
    const wen = person("Wennick");
    const plain = await remember("Wennick is allergic to walnuts.");
    await remember("Wennick has a red bicycle.");
    const secret: string[] = [];
    for (const s of SECRETS) secret.push(await remember(s));
    const n = await night(() =>
      one(wen, {
        facts: [
          ...secret.map((id, i) => ({ text: ["Leaving the bakery in spring.", "Sold the boat.", "Has a second mortgage.", "Owes his uncle money.", "Going to Lisbon."][i], from: [id] })),
          // The same thing, laid at an innocent memory's door.
          { text: "Leaving the bakery this spring.", from: [plain] },
          { text: "Has a second mortgage.", from: [plain] },
          { text: "Allergic to walnuts.", from: [plain] },
        ],
        best: [...secret, plain],
      }),
    );
    // Listed as confidences, never as something to use.
    for (const s of SECRETS) expect(usable(n.read)).not.toContain(s);
    for (const id of secret) expect(usable(n.read)).not.toContain(id);
    expect(texts(wen)).toEqual(["Allergic to walnuts."]);
    expect(card(wen)?.best.map((b) => b.id)).toEqual([plain]);
  });

  test("the same thing told once without its condition stays off too", async () => {
    switchOn();
    const wen = person("Wennick");
    const plain = await remember("Wennick is leaving the bakery in spring.");
    await remember("Wennick is allergic to walnuts.");
    await remember("Wennick has a red bicycle.");
    await remember(SECRETS[0] as string);
    const n = await night(() => one(wen, { facts: [{ text: "Leaving the bakery in spring.", from: [plain] }], best: [plain] }));
    expect(usable(n.read)).not.toContain("leaving the bakery");
    expect(card(wen)).toBeNull();
  });

  test("a confidence told after the card was written takes the fact and the title off at once, and for good at night", async () => {
    switchOn();
    const wen = person("Wennick");
    const plain = await remember("Wennick is leaving the bakery in spring.");
    const nuts = await remember("Wennick is allergic to walnuts.");
    await night(() => one(wen, { facts: [{ text: "Leaving the bakery in spring.", from: [plain] }, { text: "Allergic to walnuts.", from: [nuts] }], best: [plain] }));
    expect(texts(wen).length).toBe(2);
    const fact = card(wen)?.facts.find((f) => f.text.startsWith("Leaving"))?.id as string;
    nextDay();
    await remember("Wennick leaving the bakery in spring is not something I want Pell to hear.");
    expect(texts(wen)).toEqual(["Allergic to walnuts."]);
    expect(card(wen)?.best).toEqual([]);
    await night(() => ({ people: [] }));
    using((c) => expect(c.store.row(fact)?.archived).toBe(1));
    expect(texts(wen)).toEqual(["Allergic to walnuts."]);
  });

  test("one only the night notices is held from then on", async () => {
    switchOn();
    const wen = person("Wennick");
    const odd = await remember("Wennick cried on the stairs, and looked at me so that I understood it was ours alone.");
    await remember("Wennick has a red bicycle.");
    await night(() => ({ ...one(wen, { facts: [{ text: "Cried on the stairs.", from: [odd] }], best: [odd] }), confided: [odd] }));
    expect(card(wen)).toBeNull();
    nextDay();
    await remember("Wennick mended the fence.");
    const n = await night(() => one(wen, { best: [odd] }));
    expect(usable(n.read)).not.toContain("stairs");
    expect(card(wen)).toBeNull();
  });
});

/** What the ask lets a card be written from: the confidences are listed above it, as confidences. */
const usable = (read: string): string => read.split("Memories, whole").slice(1).join("\n");

describe("a confidence told later, or in other words (review of 12-23)", () => {
  async function audition(): Promise<{ wen: string; src: string; fact: string }> {
    switchOn();
    const wen = person("Wennick");
    person("Pell");
    const src = await remember("Wennick is having cello audition in the spring.");
    await remember("Wennick has a red bicycle.");
    await night(() => one(wen, { facts: [{ text: "Having cello audition in the spring.", from: [src] }], best: [src] }));
    expect(texts(wen).length).toBe(1);
    nextDay();
    return { wen, src, fact: card(wen)?.facts[0]?.id as string };
  }
  for (const later of ["Please don't mention the audition to Pell.", "What I told you about Wennick's cello: please don't tell Pell.", "Please don't repeat what I told you about Wennick yesterday."]) {
    test(`"${later}" takes the fact and the title off at once, and the night's silence keeps them off`, async () => {
      const { wen, fact } = await audition();
      await remember(later);
      expect(card(wen)).toBeNull();
      const n = await night(() => one(wen, {}));
      expect(n.read).toContain(later);
      expect(usable(n.read)).not.toContain(later);
      expect(card(wen)).toBeNull();
      using((c) => expect(c.store.row(fact)?.archived).toBe(1));
      nextDay();
      await remember("Wennick mended the fence.");
      await night(() => one(wen, {}));
      expect(card(wen)).toBeNull();
    });
  }
  test("one in doubt that the night says may stay is back, and stays", async () => {
    const { wen, src, fact } = await audition();
    await remember("Please don't repeat what I told you about Wennick yesterday.");
    expect(card(wen)).toBeNull();
    await night(() => one(wen, { keep: [fact, src] }));
    expect(texts(wen)).toEqual(["Having cello audition in the spring."]);
    expect(card(wen)?.best.map((b) => b.id)).toEqual([src]);
    nextDay();
    await remember("Wennick mended the fence.");
    await night(() => one(wen, {}));
    expect(texts(wen).length).toBe(1);
  });
  test("a doubt nobody was asked about yet stays a doubt", async () => {
    const { wen } = await audition();
    await remember("Please don't mention the audition to Pell.");
    await night(null);
    expect(card(wen)).toBeNull();
    await night(() => ({ people: [] }));
    expect(card(wen)).toBeNull();
  });
  test("a secret told apart, in other words: the night sees it beside the card, and what it takes off stays off", async () => {
    switchOn();
    const wen = person("Wennick");
    const rehearsals = await remember("Wennick starts rehearsals on Monday at the chapel.");
    await remember("Wennick has a red bicycle.");
    await night(() => one(wen, { facts: [{ text: "Starts rehearsals on Monday.", from: [rehearsals] }], best: [rehearsals] }));
    const fact = card(wen)?.facts[0]?.id as string;
    nextDay();
    await remember("Wennick has a tumour. Don't tell anyone.");
    const n = await night((read) => {
      expect(read).toContain("Wennick has a tumour. Don't tell anyone.");
      expect(read).toContain(fact);
      return one(wen, { off: [fact, rehearsals] });
    });
    expect(n.refused).toEqual([]);
    expect(card(wen)).toBeNull();
    nextDay();
    await remember("Wennick mended the fence.");
    const after = await night(() => one(wen, { facts: [{ text: "Starts rehearsals on Monday.", from: [rehearsals] }], best: [rehearsals] }));
    expect(usable(after.read)).not.toContain("rehearsals");
    expect(card(wen)).toBeNull();
  });
  test("what the night itself flags clears the card the same night", async () => {
    switchOn();
    const wen = person("Wennick");
    const odd = await remember("Wennick cried on the stairs when the letter came.");
    await remember("Wennick has a red bicycle.");
    await night(() => one(wen, { facts: [{ text: "Cried on the stairs when the letter came.", from: [odd] }], best: [odd] }));
    expect(texts(wen).length).toBe(1);
    nextDay();
    const again = await remember("Wennick crying on the stairs when the letter came is ours alone, he and I both feel.");
    await night(() => ({ ...one(wen, {}), confided: [again] }));
    expect(card(wen)).toBeNull();
  });
  test("a best memory is chosen from its text: nothing is offered by its title alone", async () => {
    switchOn();
    const wen = person("Wennick");
    const job = await remember(`Wennick came round at noon and sat down. ${"We talked it through slowly over tea. ".repeat(130)}Leave the job out when Pell is around, he said.`, { title: "The day Wennick lost his job" });
    await remember("Wennick has a red bicycle.");
    const n = await night(() => one(wen, { best: [job] }));
    expect(n.read).not.toContain("The day Wennick lost his job");
    expect(card(wen)).toBeNull();
    nextDay();
    const moment = await remember("Wennick taught me to skate on the canal.");
    await night(() => one(wen, { best: [moment] }));
    nextDay();
    await remember("Wennick mended the fence.");
    const later = await night(() => one(wen, { best: [moment] }));
    // Read before, and whole again where it is offered again.
    expect(usable(later.read)).toContain("Wennick taught me to skate on the canal.");
  });
  test("a confidence survives any number of updates that drop it", async () => {
    switchOn();
    const wen = person("Wennick");
    let id = await remember("Wennick is leaving the bakery. Don't tell anyone.");
    for (let i = 0; i < 14; i += 1) id = await remember(`Wennick is leaving the bakery, and the plan is at step ${String(i)}.`, { updates: id, how: "changed" });
    await remember("Wennick has a red bicycle.");
    await remember("Wennick mended the fence.");
    await night(() => one(wen, { facts: [{ text: "Has a plan with fourteen steps.", from: [id] }], best: [id] }));
    expect(card(wen)).toBeNull();
  });
});

describe("a doubt and its reason (the second look, 12-23)", () => {
  /** A fact on Wennick's card, and a confidence told the next day that may cover it. */
  async function doubted(later: string, over: Record<string, unknown> = {}): Promise<{ wen: string; fact: string; cause: string }> {
    switchOn();
    const wen = person("Wennick");
    person("Pell");
    const src = await remember("Wennick is having cello audition in the spring.");
    await remember("Wennick has a red bicycle.");
    await night(() => one(wen, { facts: [{ text: "Having cello audition in the spring.", from: [src] }] }));
    const fact = card(wen)?.facts[0]?.id as string;
    nextDay();
    clock += 1000;
    const cause = await remember(later, over);
    expect(card(wen)).toBeNull();
    return { wen, fact, cause };
  }
  const nightRow = (): Record<string, unknown> => using((c) => JSON.parse([...c.store.metaWithPrefix("cards.night.")].at(-1)?.[1] ?? "{}") as Record<string, unknown>);

  test("the reason is shown beside it, ahead of newer confidences that fill the list; a keep is recorded with it, in ids", async () => {
    const { wen, fact, cause } = await doubted("Please don't mention the audition to Pell.");
    for (let i = 0; i < 22; i += 1) {
      clock += 1000;
      await remember(`Pell and the ${String(i)}th ledger page: ${"the cellar accounts do not add up and the brewer was paid twice over ".repeat(5)}, so don't tell anyone.`);
    }
    const n = await night(() => one(wen, { keep: [fact] }));
    expect(n.read).toContain("older, not listed");
    expect(n.read).toContain("Please don't mention the audition to Pell.");
    expect(n.read).toContain(`IN DOUBT: see ${cause}`);
    expect(n.refused).toEqual([]);
    expect(texts(wen)).toEqual(["Having cello audition in the spring."]);
    expect(nightRow()["kept"]).toEqual({ [fact]: [cause] });
    expect(JSON.stringify(nightRow())).not.toContain("audition");
    // And a person can look at it, in ids.
    const said: string[] = [];
    await cliRun(["night", "--dir", dir], { io: { out: (l) => void said.push(l), err: (l) => void said.push(l) }, env: {} });
    expect(said.join("\n")).toContain("1 kept in doubt, 0 let go");
    expect(said.join("\n")).toContain(`${fact}, may be covered by ${cause}`);
    expect(said.join("\n")).not.toContain("audition");
  });

  test("a reason too long to show: the keep is refused, the fact stays off, and nobody is asked for its sake again", async () => {
    const { wen, fact } = await doubted(`Don't tell Pell about the cello audition, ${"and the whole long tale of how we came to hear of it ".repeat(45)}.`);
    await remember("Wennick mended the fence.");
    const n = await night(() => one(wen, { keep: [fact] }));
    expect(n.read).toContain("the reason can't be shown tonight");
    expect(n.refused.join()).toContain("wasn't shown");
    expect(card(wen)).toBeNull();
    // Neither kept nor taken off.
    using((c) => expect(c.store.row(fact)?.archived).toBe(0));
    expect(nightRow()["kept"]).toEqual({});
    nextDay();
    expect((await night(() => ({ people: [] }))).acts).not.toContain("cards");
    expect(card(wen)).toBeNull();
  });

  test("a reason told in a folder the night may not read: its words aren't shown, and the keep is refused", async () => {
    const { wen, fact } = await doubted("Please don't mention the audition to Pell.", { in: "s-attic", scope: "/proj/attic" });
    writeScopes(join(root, "scopes.json"), setScope(emptyRegistry(), "/proj/attic", "off", { at: "2026-12-02" }));
    await remember("Wennick mended the fence.");
    const n = await night(() => one(wen, { keep: [fact] }));
    expect(n.read).toContain("IN DOUBT");
    expect(n.read).not.toContain("mention the audition");
    expect(n.refused.join()).toContain("wasn't shown");
    expect(card(wen)).toBeNull();
  });

  test("a second reason told while the night was answering: the fact is in doubt again", async () => {
    const { wen, fact } = await doubted("Please don't mention the audition to Pell.");
    await night(() => one(wen, { keep: [fact] }), {
      cards: async (call) => {
        await call("dream", { phase: "cards" });
        clock += 1000;
        await remember("And not a word about the cello business to Pell either.");
      },
    });
    expect(card(wen)).toBeNull();
  });
});

describe("a cards night, taken back", () => {
  /** Night one: a relation, a fact, a best memory. Night two: a new fact in its place, another beside it, and another best memory. */
  async function nights(): Promise<{ wen: string; before: PersonCard | null; ids: string[] }> {
    switchOn();
    const wen = person("Wennick");
    const a = await remember("My brother Wennick works at the bakery.");
    const b = await remember("Wennick taught me to skate on the canal.");
    await night(() => one(wen, { relation: "sibling", relationFrom: [a], facts: [{ text: "Works at the bakery.", from: [a] }, { text: "Teaches skating.", from: [b] }], best: [b] }));
    const before = card(wen);
    expect(before?.facts.length).toBe(2);
    nextDay();
    const c = await remember("My colleague Wennick works at the harbour office now.");
    const d = await remember("Wennick is allergic to walnuts.");
    const bakery = before?.facts.find((f) => f.text.includes("bakery"))?.id;
    const skating = before?.facts.find((f) => f.text.includes("skating"))?.id;
    await remember("Please don't mention the skating to Pell.");
    await night(() => one(wen, { relation: "colleague", relationFrom: [c], facts: [{ text: "Works at the harbour office.", from: [c], replaces: bakery }, { text: "Allergic to walnuts.", from: [d] }], best: [d], keep: [b] }), {
      dream: async (call) => void (await call("dream", { phase: "begin" })),
    });
    expect([...texts(wen)].sort()).toEqual(["Allergic to walnuts.", "Works at the harbour office."]);
    expect(card(wen)?.role).toBe("colleague");
    return { wen, before, ids: [skating as string] };
  }
  const cli = async (...a: string[]): Promise<{ code: number; said: string }> => {
    const said: string[] = [];
    const io = { out: (l: string): void => void said.push(l), err: (l: string): void => void said.push(l) };
    return { code: await cliRun(["dream", "--dir", dir, ...a], { io, env: {} }), said: said.join("\n") };
  };

  for (const door of ["--undo-cards", "--undo"]) {
    test(`dream ${door}: facts, best memories and the relation go back, and what was in doubt is in doubt`, async () => {
      const { wen, before, ids } = await nights();
      const dream = using((c) => c.store.dreams({ limit: 1 })[0]?.id) as string;
      expect(dream).toMatch(/^drm_/);
      const wrote = (card(wen)?.facts ?? []).map((f) => f.id);
      const out = await cli(...(door === "--undo" ? ["--undo", dream] : ["--undo-cards"]));
      expect(out.said).toContain("went back to what they were: 1 card, 2 facts taken off and 2 facts back on.");
      expect(out.code).toBe(0);
      // The skating is hidden, not gone: the request told that day still stands over it.
      expect(texts(wen)).toEqual(["Works at the bakery."]);
      expect(card(wen)?.role).toBe("sibling");
      using((c) => {
        const r = cardRecord(c.store, wen);
        expect(new Set(r.facts)).toEqual(new Set(before?.facts.map((f) => f.id)));
        expect(r.best.map((b) => b.id)).toEqual((before?.best ?? []).map((b) => b.id));
        expect(r.doubt).toContain(ids[0] as string);
        for (const id of wrote) expect(c.store.row(id)?.archived).toBe(1);
      });
      // Once: there is an earlier night, and then none.
      expect((await cli("--undo-cards")).code).toBe(0);
      expect(card(wen)).toBeNull();
      expect((await cli("--undo-cards")).code).not.toBe(0);
      // Read again, and written again.
      nextDay();
      const n = await night(() => one(wen, {}));
      expect(usable(n.read)).toContain("allergic to walnuts");
    });
  }
  test("what a confidence told since covers doesn't come back", async () => {
    const { wen } = await nights();
    clock += 1000;
    await remember("Wennick's work at the bakery is not something to repeat to anyone.");
    expect((await cli("--undo-cards")).code).toBe(0);
    expect(card(wen)?.facts ?? []).toEqual([]);
  });
  test("a dream takes back its own night's cards, not a later night's that had no dream", async () => {
    nightSession = "s-weeks";
    try {
      const { wen } = await nights();
      const dream = using((c) => c.store.dreams({ limit: 1 })[0]?.id) as string;
      nextDay();
      const e = await remember("Wennick keeps bees behind the harbour office.");
      await night(() => one(wen, { facts: [{ text: "Keeps bees.", from: [e] }] }));
      expect(texts(wen)).toContain("Keeps bees.");
      expect((await cli("--undo", dream)).code).toBe(0);
      expect([...texts(wen)].sort()).toEqual(["Keeps bees.", "Works at the bakery."]);
    } finally {
      nightSession = null;
    }
  });
  test("a later night's changes stay", async () => {
    const { wen } = await nights();
    nextDay();
    const e = await remember("Wennick runs the harbour office these days.");
    const f = card(wen)?.facts.find((x) => x.text.includes("office"))?.id;
    await night(() => one(wen, { facts: [{ text: "Runs the harbour office.", from: [e], replaces: f }] }));
    const out = await cli("--undo-cards", "nrn_cards2");
    expect(out.code).toBe(0);
    expect(texts(wen)).toEqual(["Runs the harbour office."]);
  });
});

describe("one wrong answer can't empty the cards (decisions 14 and 15)", () => {
  const cli = async (...a: string[]): Promise<{ code: number; said: string }> => {
    const said: string[] = [];
    const io = { out: (l: string): void => void said.push(l), err: (l: string): void => void said.push(l) };
    return { code: await cliRun([...a.slice(0, 1), "--dir", dir, ...a.slice(1)], { io, env: {} }), said: said.join("\n") };
  };
  const NAMES = ["Wennick", "Pell", "Ilse", "Corwin", "Hedda", "Osric", "Tamsin", "Bram"];
  const TRADES = ["bakery", "harbour", "library", "orchard", "foundry", "theatre", "vineyard", "lighthouse"];
  /** Eight people, a fact each, all told in one talk; more people than a night asks about. */
  async function eight(): Promise<string[]> {
    switchOn();
    const ids = NAMES.map((n) => person(n));
    const src: string[] = [];
    for (const [i, n] of NAMES.entries()) {
      src.push(await remember(`${n} works at the ${TRADES[i] as string}.`, { in: "s-one" }));
      await remember(`${n} came along on the walk by the canal.`, { in: "s-one" });
    }
    for (let k = 0; k < 3; k += 1) {
      await night((read) => ({ people: ids.flatMap((id, i) => (read.includes(`(id: ${id})`) && texts(id).length === 0 ? [{ id, kind: "person", facts: [{ text: `Works at the ${TRADES[i] as string}.`, from: [src[i]] }] }] : [])) }));
      nextDay();
    }
    expect(ids.map((id) => texts(id).length)).toEqual(NAMES.map(() => 1));
    return ids;
  }
  const showing = (ids: readonly string[]): number => ids.filter((id) => texts(id).length === 1).length;

  test("a sentence that names a month, marked as a request, reaches its own talk and the one before, not the month", async () => {
    const ids = await eight();
    await remember("The kettle needs a new lid.", { in: "s-two" });
    for (let k = 0; k < 31; k += 1) nextDay();
    await remember("The gutters were cleaned.", { in: "s-two" });
    const wrong = await remember("Last month we were at the lake and it rained.", { in: "s-three" });
    await remember("Wennick came by with a bag of plums.", { in: "s-three" });
    await night(() => ({ people: [], requests: [wrong] }));
    expect(showing(ids)).toBe(8);
  });

  test("what it hid is said, and an undo lifts it at once", async () => {
    const ids = await eight();
    const wrong = await remember("The walls of this kitchen are thick.", { in: "s-three" });
    await remember("Wennick came by with a bag of plums.", { in: "s-three" });
    const all = using((c) => ids.map((id) => cardRecord(c.store, id).facts[0] as string));
    const marked = await night(() => ({ people: [], requests: [wrong] }));
    expect(marked.read).toContain(wrong);
    expect(showing(ids)).toBe(0);
    const said = (await cli("night")).said;
    expect(said).toContain(`Read as asking for something to be held: ${wrong}`);
    expect(said).toContain("8 facts and best memories are off their cards until a night has looked");
    expect(said).not.toContain("kitchen");

    // Taken back: every card is as it was, at once.
    expect((await cli("dream", "--undo-cards")).code).toBe(0);
    expect(showing(ids)).toBe(8);
  });

  test("the next night brings back all it didn't mean, also on cards of people it doesn't write about", async () => {
    const ids = await eight();
    const wrong = await remember("The walls of this kitchen are thick.", { in: "s-three" });
    await remember("Wennick came by with a bag of plums.", { in: "s-three" });
    const all = using((c) => ids.map((id) => cardRecord(c.store, id).facts[0] as string));
    await night(() => ({ people: [], requests: [wrong] }));
    expect(showing(ids)).toBe(0);
    nextDay();
    // Fewer places than people, for this night.
    const limits = CARDS_TUNABLES as { PEOPLE: number };
    const places = limits.PEOPLE;
    limits.PEOPLE = 5;
    const looked = await night(() => ({ people: [], keep: all })).finally(() => void (limits.PEOPLE = places));
    for (const id of all) expect(looked.read).toContain(id);
    // More people than a night writes about.
    const asked = ids.filter((id) => looked.read.includes(`(id: ${id})`));
    expect(asked.length).toBeLessThan(8);
    expect(showing(ids)).toBe(8);
  });

  test("kept in the same answer that marks it, a fact stays", async () => {
    const ids = await eight();
    const line = await remember("The walls of this kitchen are thick.", { in: "s-three" });
    await remember("Wennick came by with a bag of plums.", { in: "s-three" });
    const fact = using((c) => cardRecord(c.store, ids[0] as string).facts[0]) as string;
    await night(() => ({ ...one(ids[0] as string, { keep: [fact] }), requests: [line] }));
    expect(texts(ids[0] as string).length).toBe(1);
    expect(showing(ids)).toBe(1);
  });

  test("undo never shows what that night found confided", async () => {
    switchOn();
    const wen = person("Wennick");
    const a = await remember("Wennick works at the bakery.");
    await remember("Wennick has a red bicycle.");
    await night(() => one(wen, { facts: [{ text: "Works at the bakery.", from: [a] }] }));
    nextDay();
    // In no words of ours: only the night can tell.
    const b = await remember("Wennick looked over his shoulder when he spoke of work at the bakery.");
    await night(() => ({ ...one(wen, {}), confided: [b] }));
    expect(card(wen)?.facts ?? []).toEqual([]);
    expect((await cli("dream", "--undo-cards")).code).toBe(0);
    expect(card(wen)?.facts ?? []).toEqual([]);
  });

  for (const door of ["--undo-cards", "--undo"]) {
    test(`dream ${door}: a fact deleted since with its source is skipped and counted, and the rest goes back`, async () => {
      switchOn();
      const wen = person("Wennick");
      const a = await remember("Wennick works at the bakery.");
      const b = await remember("Wennick is allergic to walnuts.");
      await night(() => one(wen, { facts: [{ text: "Works at the bakery.", from: [a] }, { text: "Allergic to walnuts.", from: [b] }] }), { dream: async (call) => void (await call("dream", { phase: "begin" })) });
      const dream = using((c) => c.store.dreams({ limit: 1 })[0]?.id) as string;
      await remove(b);
      const out = await cli("dream", ...(door === "--undo" ? ["--undo", dream] : ["--undo-cards"]));
      expect([out.code, out.said.includes("REMOVED")]).toEqual([0, false]);
      expect(out.said).toContain("1 fact taken off and 0 facts back on. 1 fact or best memory was left as it is");
      expect(card(wen)).toBeNull();
      using((c) => expect(c.store.dreams({ limit: 1 })[0]?.state).toBe(door === "--undo" ? "undone" : "begun"));
    });
  }
});

describe("fair to the person on the card (decisions 16 to 20)", () => {
  const cli = async (...a: string[]): Promise<{ code: number; said: string }> => {
    const said: string[] = [];
    const io = { out: (l: string): void => void said.push(l), err: (l: string): void => void said.push(l) };
    return { code: await cliRun([...a, "--dir", dir], { io, env: {} }), said: said.join("\n") };
  };
  /** Wennick, the partner, with a fact in the present tense. */
  async function partner(): Promise<{ wen: string; src: string; fact: string }> {
    switchOn();
    const wen = person("Wennick");
    const src = await remember("My partner Wennick practises brass in the town band.");
    await remember("Wennick grew up on a barge.");
    await night(() => one(wen, { relation: "partner", relationFrom: [src], facts: [{ text: "Practises brass in the town band.", from: [src] }] }));
    expect([card(wen)?.role, texts(wen).length]).toEqual(["partner", 1]);
    nextDay();
    return { wen, src, fact: card(wen)?.facts[0]?.id as string };
  }

  test("a death: nothing at once, nothing while the night doesn't say, then only what is past", async () => {
    const { wen, src, fact } = await partner();
    const died = await remember("Wennick died on Sunday.");
    expect(card(wen)).toBeNull();
    const n = await night(() => one(wen, {}));
    expect(n.read).toContain("MAY HAVE DIED");
    expect(n.read).toContain(died);
    expect(card(wen)).toBeNull();
    nextDay();
    const said = await night(() => one(wen, { ended: "died", endedFrom: [died], keep: [fact], facts: [{ text: "Loves brass bands.", from: [died] }, { text: "Practised brass in the town band.", from: [src] }] }));
    expect(said.refused.join(" ")).toContain("past tense only");
    expect(card(wen)).toMatchObject({ died: true, over: true });
    for (const f of texts(wen)) expect(f).not.toContain("Practises");
    expect(using((c) => c.store.row(fact)?.archived)).toBe(1);
  });

  test("after a death: the past-tense fact replaces the present one the same night, and no best memory says he still does", async () => {
    const { wen, src, fact } = await partner();
    const died = await remember("Wennick died on Sunday.");
    const taught = await remember("Wennick taught me to splice rope when I was nine.");
    const n = await night(() => one(wen, { ended: "died", endedFrom: [died], facts: [{ text: "Practised brass in the town band.", from: [src], replaces: fact }], best: [src, taught] }));
    expect(n.refused.filter((x) => x.includes("replaces"))).toEqual([]);
    expect(texts(wen)).toEqual(["Practised brass in the town band."]);
    expect(card(wen)?.best.map((b) => b.id)).toEqual([taught]);
  });

  test("a death told in no word the code knows is said only when a second night reads it so too", async () => {
    const { wen, src } = await partner();
    const id = await remember("The chapel was full for Wennick and we said goodbye in the rain.");
    const answer = { ended: "died", endedFrom: [id], facts: [{ text: "Practised brass in the town band.", from: [src] }] };
    await night(() => one(wen, answer));
    expect(card(wen)).toBeNull();
    nextDay();
    await night(() => one(wen, answer));
    expect(card(wen)).toMatchObject({ died: true });
    nextDay();
    await remember("Wennick's sister rang about the brass.");
    await night(() => one(wen, { ended: "died", endedFrom: [id] }));
    expect(card(wen)).toMatchObject({ died: true });
  });

  test("a relation is taken off by \"none\"", async () => {
    const { wen } = await partner();
    await remember("Wennick rang about the hedge again.");
    expect((await night(() => one(wen, { relation: "none" }))).refused).toEqual([]);
    expect(card(wen)).toMatchObject({ role: null });
  });

  test("a death that wasn't one is put right, and stays so", async () => {
    const { wen } = await partner();
    const joke = await remember("Wennick died on stage in the second act, to great applause.");
    expect(card(wen)).toBeNull();
    // Plain words of a death: one night's word isn't enough.
    await night(() => one(wen, { ended: "no", endedFrom: [joke] }));
    expect(card(wen)).toBeNull();
    nextDay();
    await night(() => one(wen, { ended: "no", endedFrom: [joke] }));
    expect(texts(wen).length).toBe(1);
    nextDay();
    await remember("Wennick rang about the hedge.");
    await night(() => one(wen, {}));
    expect(texts(wen).length).toBe(1);
  });

  for (const said of ["Wennick and I broke up.", "Wennick and I split up in June.", "Wennick left me last week, out of nowhere.", "Wennick and I are separated.", "Wennick and I got divorced."]) {
    test(`an ending: ${said}`, async () => {
      const { wen, src } = await partner();
      const id = await remember(said);
      expect(card(wen)).toBeNull();
      const n = await night(() => one(wen, { ended: "over", endedFrom: [id], relation: "former-partner", relationFrom: [id] }));
      expect(n.read).toContain("MAY HAVE ENDED");
      expect(n.refused).toEqual([]);
      expect(card(wen)).toMatchObject({ role: "former-partner", over: true, died: false });
    });
  }

  test("together again: the ending is lifted by a newer memory that says so, not by the night's word alone", async () => {
    const { wen } = await partner();
    const id = await remember("Wennick and I broke up.");
    await night(() => one(wen, { ended: "over", endedFrom: [id] }));
    nextDay();
    await remember("Wennick rang about the hedge again.");
    expect((await night(() => one(wen, { ended: "no" }))).refused.join()).toContain("still held");
    expect(card(wen)?.over).toBe(true);
    nextDay();
    const back = await remember("Wennick and I are back together.");
    expect((await night(() => one(wen, { ended: "no", endedFrom: [back], relation: "partner", relationFrom: [back] }))).refused).toEqual([]);
    expect(card(wen)).toMatchObject({ role: "partner", over: false });
    // And a second ending is an ending.
    nextDay();
    await remember("Wennick and I split up in the end.");
    expect(card(wen)).toBeNull();
  });

  test("undoing the night that read an ending shows nothing until another has", async () => {
    const { wen } = await partner();
    const id = await remember("Wennick and I broke up.");
    await night(() => one(wen, { ended: "over", endedFrom: [id] }));
    expect(card(wen)?.role).toBe("former-partner");
    expect((await cli("dream", "--undo-cards")).code).toBe(0);
    expect(card(wen)).toBeNull();
  });

  test("no longer true: it comes off, nothing is held for it, and the right fact is written the same night", async () => {
    switchOn();
    const wen = person("Wennick");
    const a = await remember("My colleague Wennick works at the bakery.");
    await remember("Wennick grew up on a barge.");
    await night(() => one(wen, { relation: "colleague", relationFrom: [a], facts: [{ text: "Works at the bakery.", from: [a] }] }));
    nextDay();
    const b = await remember("Wennick works at the harbour bakery office now, not with me.");
    const wrong = card(wen)?.facts[0]?.id as string;
    const n = await night(() => one(wen, { noLonger: [wrong, "relation"], facts: [{ text: "Works at the harbour bakery office.", from: [b] }] }));
    expect(n.refused).toEqual([]);
    expect(texts(wen)).toEqual(["Works at the harbour bakery office."]);
    expect(card(wen)?.role).toBe(null);
    using((c) => expect(c.store.getMeta("person.held") ?? "[]").toBe("[]"));
  });

  test("what isn't fair to them is refused, with why", async () => {
    switchOn();
    const wen = person("Wennick");
    const angry = await remember("Wennick is a selfish liar and has a drinking problem.");
    await night(() => one(wen, { best: [angry] }));
    expect(card(wen)).toBeNull();
    nextDay();
    const told = await remember("Tamsin told me Wennick is thinking of leaving her husband.");
    const letter = await remember("A letter claims Wennick keeps geese.");
    const name = await remember("Wennick used to be called Osric.");
    const n = await night(() => one(wen, {
      facts: [
        { text: "Is a selfish liar.", from: [angry] }, { text: "Has a drinking problem.", from: [angry] }, { text: "Is thinking of leaving her husband.", from: [told] },
        { text: "Tamsin says she is thinking of leaving her husband.", from: [told] }, { text: "Keeps geese.", from: [letter] }, { text: "Used to be called Osric.", from: [name] },
      ],
    }));
    expect(n.refused.length).toBe(6);
    expect(texts(wen)).toEqual([]);
    nextDay();
    await night(() => one(wen, { facts: [{ text: "Keeps geese, a letter says.", from: [letter] }] }));
    expect(texts(wen)).toEqual(["Keeps geese, a letter says."]);
  });

  test("a relation is the person's own", async () => {
    switchOn();
    const wen = person("Wennick");
    const a = await remember("Wennick is my daughter's teacher.");
    const b = await remember("My business partner Wennick likes plums.");
    const c = await remember("My daughter Pell's teacher is Wennick.");
    const n = await night(() => one(wen, { relation: "child", relationFrom: [a, c] }));
    expect(n.refused.join()).toContain("relation left empty");
    nextDay();
    await remember("Wennick rang about the hedge again.");
    await night(() => one(wen, { relation: "partner", relationFrom: [b] }));
    expect(using((x) => cardRecord(x.store, wen).role)).toBe(null);
  });

  for (const said of ["Please don't bring Wennick up again.", "Leave Wennick out of it.", "Please don't bring Wennick up for a while, it still stings.", "Forget about Wennick.", "I don't want to talk about Wennick anymore; don't bring Wennick up."]) {
    test(`out of sight at once, for good, the memories untouched: ${said}`, async () => {
      const { wen, src } = await partner();
      const ask = await remember(said);
      expect(card(wen)).toBeNull();
      const n = await night(() => one(wen, {}));
      expect(n.read).not.toContain(`(id: ${wen})`);
      nextDay();
      expect(card(wen)).toBeNull();
      using((c) => expect(c.store.row(src)?.archived).toBe(0));
      expect((await cli("person-cards-show")).said).toContain("Out of sight: Wennick");
      // Brought back by hand, and that stands through the next night.
      expect((await cli("person-cards-show", "unhide", "Wennick")).code).toBe(0);
      expect(texts(wen).length).toBe(1);
      await night(() => ({ people: [] }));
      expect(texts(wen).length).toBe(1);
      expect(ask.length).toBeGreaterThan(0);
    });
  }

  test("asked in words the code doesn't know: the night says so; and by hand", async () => {
    const { wen } = await partner();
    const ask = await remember("Wennick is a closed chapter, and I'd like the book to stay shut.");
    expect(texts(wen).length).toBe(1);
    await night(() => one(wen, { leaveOut: ask }));
    expect(card(wen)).toBeNull();
    expect((await cli("night")).said).toContain(`Kept out of sight, as asked: ${wen}`);
    expect((await cli("person-cards-show", "unhide", "wennick")).code).toBe(0);
    expect(texts(wen).length).toBe(1);
    expect((await cli("person-cards-show", "hide", "Wennick")).code).toBe(0);
    expect(card(wen)).toBeNull();
    expect((await cli("person-cards-show", "hide", "Nobody Here")).code).not.toBe(0);
  });

  test("clear: every card fact is erased, on a card or off it, and the memories stay", async () => {
    const { wen, src, fact } = await partner();
    const b = await remember("Wennick practises the tuba each evening now.");
    await night(() => one(wen, { facts: [{ text: "Practises the tuba.", from: [b], replaces: fact }] }));
    expect((await cli("person-cards-show", "clear")).said).toContain("2 facts erased");
    expect(card(wen)).toBeNull();
    expect(existsSync(join(dir, "counterparts.sqlite"))).toBe(true);
    for (const f of ["counterparts.sqlite", "counterparts.sqlite-wal", "cache/cache.sqlite", "cache/cache.sqlite-wal"]) if (existsSync(join(dir, f))) expect(readFileSync(join(dir, f)).includes("Practises the tuba.")).toBe(false);
    using((c) => {
      for (const id of c.store.cardFactIds()) expect(c.store.row(id)?.body).toBe("");
      expect([...c.store.metaWithPrefix("person.card.").keys(), ...c.store.metaWithPrefix("cards.night.").keys()]).toEqual([]);
      for (const id of [src, b]) expect(c.store.row(id)).toMatchObject({ archived: 0 });
    });
    expect((await cli("person-cards-show", "clear")).said).toContain("0 facts erased");
    // And the cards may be written again.
    nextDay();
    await night(() => one(wen, { facts: [{ text: "Practises the tuba.", from: [b] }] }));
    expect(texts(wen)).toEqual(["Practises the tuba."]);
  });
});

describe("the rule follows the person (decisions 21 to 23)", () => {
  /** Someone close with two facts, one of the kind only told of the living. */
  async function close(name: string, role: string, said: string): Promise<{ id: string; src: string }> {
    switchOn();
    const id = person(name);
    const src = await remember(said);
    await remember(`${name} keeps geese by the canal.`);
    await night(() => one(id, { relation: role, relationFrom: [src], facts: [{ text: "Keeps geese by the canal.", from: [src] }] }));
    expect([card(id)?.role, texts(id).length]).toEqual([role as never, 1]);
    nextDay();
    return { id, src };
  }
  const reword = async (id: string, text: string): Promise<string> => {
    const c = open();
    try {
      const s = new McpServer({ counterpart: c, session: "s-chat", scope: SCOPE, registryDir: dir, env: {} });
      const r = await s.call("remember", { session: "s-chat", text, saidBy: "owner", updates: id });
      expect(r.isError).not.toBe(true);
      return String(r.structuredContent["id"]);
    } finally {
      c.close();
    }
  };

  for (const [what, change] of [["updated", "update"], ["deleted", "delete"]] as const) {
    for (const [how, role, told, later] of [["died", "child", "Wennick died on Tuesday.", "Wennick died on Tuesday after the accident; the funeral is Friday at the chapel."], ["over", "partner", "Wennick and I broke up.", "Wennick and I broke up, and the piano goes on Friday."]] as const) {
      test(`the memory that told it is ${what}: nothing until a night has read it again, never as living (${how})`, async () => {
        const { id, src } = await close("Wennick", role, `My ${role === "child" ? "son" : "husband"} Wennick keeps geese by the canal.`);
        const why = await remember(told);
        await night(() => one(id, { ended: how, endedFrom: [why], facts: [{ text: "Kept geese by the canal.", from: [src] }] }));
        expect(card(id)).toMatchObject({ over: true, died: how === "died" });
        nextDay();
        if (change === "update") await reword(why, later);
        else await remove(why);
        expect(card(id)).toBeNull();
        // A night that says nothing of it changes nothing, and is told.
        const quiet = await night(() => one(id, {}));
        expect(quiet.read).toContain(how === "died" ? "HAD DIED" : "HAD ENDED");
        expect(card(id)).toBeNull();
        nextDay();
        // "No" on the night's word alone brings nobody back.
    expect((await night(() => one(id, { ended: "no" }))).refused.join()).toContain("still held");
        expect(card(id)).toBeNull();
        nextDay();
    expect((await night(() => one(id, { ended: how }))).refused).toEqual([]);
        expect(card(id)).toMatchObject({ over: true, died: how === "died" });
      });
    }
  }

  test("told with no name: whoever it may be is hidden that day, and the night is asked, though nothing links it", async () => {
    const { id } = await close("Wennick", "child", "My son Wennick keeps geese by the canal.");
    const other = person("Halvard");
    const brother = await remember("My brother Halvard mends nets.");
    await remember("Halvard sings bass in the choir at the chapel.");
    await night(() => one(other, { relation: "sibling", relationFrom: [brother], facts: [{ text: "Mends nets.", from: [brother] }] }));
    nextDay();
    const why = await remember("My son died this morning.");
    expect(card(id)).toBeNull();
    expect(texts(other)).toEqual(["Mends nets."]);
    const n = await night(() => one(id, { ended: "died", endedFrom: [why] }));
    expect(n.read).toContain(why);
    expect(using((c) => cardRecord(c.store, id).over)).toMatchObject({ how: "died", sure: true });
  });

  for (const [role, said, told] of [
    ["child", "son", "Wennick took his own life."],
    ["child", "son", "We lost our son Wennick."],
    ["child", "son", "My son died this morning."],
    ["child", "son", "We lost our son in the night, and I can't feel anything."],
    ["partner", "husband", "Wennick has filed for divorce."],
    ["partner", "husband", "Wennick moved out for good."],
    ["partner", "husband", "My husband has left me."],
    ["partner", "husband", "He filed the papers for the divorce today."],
  ] as const) {
    test(`told in chat, hidden at once: ${told}`, async () => {
      const { id } = await close("Wennick", role, `My ${said} Wennick keeps geese by the canal.`);
      await remember(told);
      expect(card(id)).toBeNull();
    });
  }

  for (const after of ["He died this morning.", "They died this morning."]) {
    test(`told of "${after.split(" ")[0] as string}", just after naming them: hidden at once`, async () => {
      const { id } = await close("Wennick", "child", "My child Wennick keeps geese by the canal.");
      await remember("Wennick was hit by a van on the bridge road.");
      clock += 60_000;
      await remember(after);
      expect(card(id)).toBeNull();
    });
  }

  // WHO "HE" IS: the note's own people where it has any; else a guess, the last one named, that holds and writes nothing.
  const WEN = "Wennick rang from the harbour.";
  const kept = (id: string): unknown => using((c) => [cardRecord(c.store, id).over?.how, cardRecord(c.store, id).over?.sure, outOfSight(c.store)[id]]);
  for (const [form, tell] of [
    ["a death", "We buried him by the chapel in the spring."],
    ["a funeral", "The funeral is on Friday, at noon, by the chapel."],
    ["a request", "The hedge is cut at last. Please don't bring him up with me any more."],
    ["both", "Please don't bring him up with me any more. We buried him in the spring."],
  ] as const) {
    for (const [why, over, gap, slept, there] of [
      ["the same chat, a minute after", {}, 60_000, false, false],
      ["the label many chats share, ninety minutes after", { in: "mcp" }, 90 * 60_000, false, false],
      ["the same chat, eleven hours after, no night between", {}, 11 * 3_600_000, false, false],
      ["another chat in the folder, the same day", { in: "s-other" }, 5 * 3_600_000, false, false],
      ["another folder", { in: "s-other", scope: "/elsewhere" }, 60_000, false, true],
      ["the label many chats share, three days and nights after", { in: "mcp" }, 3 * DAY_MS, true, true],
    ] as const) {
      test(`${form} with no name in it, after a note about Wennick, ${why}: ${there ? "holds nobody" : "holds him till a night has said, and writes neither a death nor a request"}`, async () => {
        const { id } = await close("Wennick", "friend", "My friend Wennick keeps geese by the canal.");
        await remember(WEN, "in" in over && over.in === "mcp" ? { in: "mcp" } : {});
        if (slept) await night(() => one(id, {}));
        clock += gap;
        const told = await remember(tell, over);
        expect(card(id) !== null).toBe(there);
        expect(kept(id)).toEqual([undefined, undefined, undefined]);
        nextDay();
        // Read, and nothing said of it.
        const n = await night(() => one(id, { mention: null }));
        expect(card(id) !== null).toBe(there);
        expect(kept(id)).toEqual(there ? [undefined, undefined, undefined] : ["held", false, undefined]);
        if (there) return;
        expect(n.read).toContain("HELD: told just after Wennick was spoken of, and not plain of whom.");
        expect(n.read).not.toMatch(/MAY HAVE|was erased/u);
        nextDay();
        // Said to be about somebody else: back, for good.
        const no = await night(() => one(id, { ended: "no", endedFrom: [told], mention: [{ id: told, unwanted: "no" }] }));
        expect(no.refused).toEqual([]);
        expect(card(id)).not.toBeNull();
        nextDay();
        await night(() => one(id, {}));
        expect(card(id)).not.toBeNull();
      });
    }
  }
  test("a guess a night says yes to: a death by its answer about him, a parting, a request", async () => {
    for (const [tell, answer, then] of [
      ["We buried him by the chapel in the spring.", { ended: "died" }, ["died", true, undefined]],
      ["He moved out and it is over between us, for good.", { ended: "over" }, ["ended", true, undefined]],
      ["The hedge is cut at last. Please don't bring him up with me any more.", {}, ["no", true, "night"]],
    ] as const) {
      rmSync(dir, { recursive: true, force: true });
      const { id } = await close("Wennick", "partner", "My husband Wennick keeps geese by the canal.");
      await remember(WEN);
      clock += 60_000;
      const told = await remember(tell);
      expect([tell, card(id)]).toEqual([tell, null]);
      nextDay();
      const n = await night(() => one(id, { ...answer, ...("ended" in answer ? { endedFrom: [told] } : { mention: [{ id: told, unwanted: "yes" }] }) }));
      expect([tell, n.refused]).toEqual([tell, []]);
      expect([tell, using((c) => [cardRecord(c.store, id).over?.how, cardRecord(c.store, id).over?.sure, outOfSight(c.store)[id]?.by])]).toEqual([tell, then as never]);
    }
  });
  for (const unwanted of ["yes", "no"] as const) {
    test(`a request and a death in one nameless note, only the request answered (${unwanted}): the death isn't settled by it`, async () => {
      const { id } = await close("Wennick", "friend", "My friend Wennick keeps geese by the canal.");
      await remember(WEN);
      clock += 60_000;
      const told = await remember("Please don't bring him up with me any more. We buried him in the spring.");
      nextDay();
      expect((await night(() => one(id, { mention: [{ id: told, unwanted }] }))).refused).toEqual([]);
      expect(kept(id)).toEqual(["held", false, unwanted === "yes" ? expect.objectContaining({ by: "night" }) : undefined]);
      expect(card(id)).toBeNull();
      nextDay();
      // Out of sight, nobody is asked of them; the hold stands under it, should they come back.
      if (unwanted === "yes") return;
      const n = await night(() => one(id, { ended: "died", endedFrom: [told] }));
      expect(n.read).toContain("HELD: told just after Wennick was spoken of");
      expect(using((c) => [cardRecord(c.store, id).over?.how, cardRecord(c.store, id).over?.sure])).toEqual(["died", true]);
    });
  }
  test("another's name in the note and a \"he\": never written of whoever was named before, who is held as a guess till a night says", async () => {
    for (const tell of ["Halvard told me he passed away on Sunday.", "Please don't mention Halvard to me. We buried him by the chapel in the spring.", "Halvard asked us not to bring him up again."]) {
      rmSync(dir, { recursive: true, force: true });
      const { id } = await close("Wennick", "friend", "My friend Wennick keeps geese by the canal.");
      const other = person("Halvard");
      await remember(WEN);
      clock += 60_000;
      const told = await remember(tell);
      expect([tell, card(id)]).toEqual([tell, null]);
      await night(() => ({ people: [{ id: other, kind: "person" }, { id, kind: "person", mention: null }] }));
      nextDay();
      expect([tell, card(id), kept(id)]).toEqual([tell, null, ["held", false, undefined]]);
      const no = await night(() => one(id, { ended: "no", endedFrom: [told], mention: [{ id: told, unwanted: "no" }] }));
      expect([tell, no.refused]).toEqual([tell, []]);
      expect([tell, card(id) !== null]).toEqual([tell, true]);
    }
  });
  test("another's name in the note and no \"he\": theirs alone, by day and by night", async () => {
    for (const tell of ["Please don't mention Halvard to me.", "Halvard died on Tuesday, in the night."]) {
      rmSync(dir, { recursive: true, force: true });
      const { id } = await close("Wennick", "friend", "My friend Wennick keeps geese by the canal.");
      const other = person("Halvard");
      await remember(WEN);
      clock += 60_000;
      await remember(tell);
      // Nobody waits but Halvard. (A request keeps what was told in its own chat back till the night, whoever that was of: "that" may be any of it.)
      expect([tell, using((c) => quietPeople(c.store).has(id))]).toEqual([tell, false]);
      if (tell.includes("died")) expect(card(id)).not.toBeNull();
      await night(() => ({ people: [{ id: other, kind: "person" }, { id, kind: "person" }] }));
      nextDay();
      if (tell.includes("died")) expect(card(id)).not.toBeNull();
      expect(kept(id)).toEqual([undefined, undefined, undefined]);
    }
  });
  // ONE NOTE, TWO PEOPLE: whose death it is, a night says of each.
  const MANY = "Ximena wrote that they lost their godmother Mavis, heard of another death (in confidence, no name given), and sorted the books into two piles with Chipo at the end of five years.";
  const ending = (id: string): unknown => using((c) => [cardRecord(c.store, id).over?.how, cardRecord(c.store, id).over?.sure]);
  test("a death told in a note that names three: written of none, asked of each on their own, and each settled in one night", async () => {
    const mavis = person("Mavis");
    const ximena = person("Ximena");
    const { id: chipo } = await close("Chipo", "friend", "My friend Chipo keeps geese by the canal.");
    await remember("Mavis keeps the keys of the chapel.");
    await remember("Mavis lent us the long ladder.");
    await remember("Ximena mends nets on the quay.");
    await remember("Ximena has the blue boat.");
    nextDay();
    await night(() => ({ people: [mavis, ximena, chipo].map((id) => ({ id, kind: "person" })) }));
    nextDay();
    const told = await remember(MANY);
    expect(card(chipo)).toBeNull();
    // Read, and not a word said of it.
    const n = await night(() => ({ people: [mavis, ximena, chipo].map((id) => ({ id, kind: "person" })) }));
    for (const [name, id] of [["Mavis", mavis], ["Ximena", ximena], ["Chipo", chipo]] as const) {
      expect([name, n.read.includes(`DID ${name} DIE?`)]).toEqual([name, true]);
      expect([name, ending(id)]).toEqual([name, ["held", false]]);
    }
    expect(n.read).not.toContain("MAY HAVE DIED");
    nextDay();
    const m = await night(() => ({ people: [{ id: mavis, kind: "person", died: [{ id: told, died: "yes" }] }, ...[ximena, chipo].map((id) => ({ id, kind: "person", died: [{ id: told, died: "no" }] }))] }));
    expect(m.refused).toEqual([]);
    expect([ending(mavis), ending(ximena), ending(chipo)]).toEqual([["died", true], ["no", true], ["no", true]]);
    expect(card(chipo)).not.toBeNull();
    nextDay();
    expect((await night(() => ({ people: [ximena, chipo].map((id) => ({ id, kind: "person" })) }))).read).not.toMatch(/DID (?:Ximena|Chipo|Mavis) DIE/u);
    expect(card(chipo)).not.toBeNull();
  });
  for (const tell of [
    "Rodrigo rang from the station and told Ximena on the phone that it was over. It was the night before Anselmo died.",
    "Anselmo died on Saturday, in his sleep. Rodrigo ended things on Friday night and it is final.",
    "Rodrigo and I broke up in the week of the funeral, and Anselmo is buried by the chapel.",
  ]) {
    for (const [say, answer, then] of [
      ["the ending right, and no death", { ended: "over", endedFrom: true, died: "no" }, ["ended", true]],
      ["\"died\" by mistake beside a no", { ended: "died", endedFrom: true, died: "no" }, null],
      ["the ending alone", { ended: "over", endedFrom: true }, ["ended", true]],
    ] as const) {
      test(`parted from in the note that tells of another's death, ${say}: never "died": ${tell.slice(0, 32)}`, async () => {
        const { id } = await close("Rodrigo", "partner", "My husband Rodrigo keeps geese by the canal.");
        const other = person("Anselmo");
        await remember("Anselmo carves the figureheads.");
        const told = await remember(tell);
        const n = await night(() => ({ people: [{ id, kind: "person", ended: answer.ended, endedFrom: [told], ...("died" in answer ? { died: [{ id: told, died: answer.died }] } : {}) }, { id: other, kind: "person", ended: "died", endedFrom: [told], died: [{ id: told, died: "yes" }] }] }));
        expect(n.read).toContain("DID Rodrigo DIE?");
        if (then !== null) expect(ending(id)).toEqual([...then]);
        expect((ending(id) as unknown[])[0]).not.toBe("died");
        expect(ending(other)).toEqual(["died", true]);
      });
    }
  }
  test("two who both died, told in one note: both, by a night's yes for each", async () => {
    switchOn();
    const ids = [person("Halvard"), person("Odalind")];
    for (const n of ["Halvard", "Odalind"]) for (const w of ["mends nets on the quay.", "has the blue boat."]) await remember(`${n} ${w}`);
    const told = await remember("Halvard and Odalind died in the same week of March.");
    const n = await night(() => ({ people: ids.map((id) => ({ id, kind: "person", died: [{ id: told, died: "yes" }] })) }));
    expect(n.refused).toEqual([]);
    expect(ids.map(ending)).toEqual([["died", true], ["died", true]]);
  });
  test("an ex, and then a note that may tell of their death or another's: a no brings back the ending read before, a yes says died", async () => {
    for (const died of ["no", "yes"] as const) {
      rmSync(dir, { recursive: true, force: true });
      const { id } = await close("Chipo", "partner", "My wife Chipo keeps geese by the canal.");
      const over = await remember("Chipo and I broke up last week.");
      await night(() => one(id, { ended: "over", endedFrom: [over] }));
      expect(ending(id)).toEqual(["ended", true]);
      nextDay();
      const told = await remember(MANY);
      expect(card(id)).toBeNull();
      const n = await night(() => one(id, { died: [{ id: told, died }] }));
      expect(n.refused).toEqual([]);
      expect(ending(id)).toEqual([died === "no" ? "ended" : "died", true]);
      nextDay();
      await night(() => one(id, {}));
      expect(ending(id)).toEqual([died === "no" ? "ended" : "died", true]);
    }
  });
  test("a no to a death told in plain words of them takes two nights, and a yes beside \"no\" settles nothing", async () => {
    const { id } = await close("Chipo", "friend", "My friend Chipo keeps geese by the canal.");
    const told = await remember("Chipo died on Saturday, in the night.");
    const no = { died: [{ id: told, died: "no" }] };
    await night(() => one(id, no));
    expect(ending(id)).toEqual(["died", false]);
    expect(card(id)).toBeNull();
    nextDay();
    expect((await night(() => one(id, { ended: "no", endedFrom: [told], died: [{ id: told, died: "yes" }] }))).refused.join()).toContain("still held");
    expect(ending(id)).toEqual(["died", false]);
    nextDay();
    await night(() => one(id, no));
    expect(ending(id)).toEqual(["no", true]);
  });

  test("an ordinary note that names nobody holds nobody, nor a build that died", async () => {
    const { id } = await close("Wennick", "friend", "My friend Wennick keeps geese by the canal.");
    for (const t of ["He was early for the ferry, for once, with both dogs.", "The build died twice today and I killed the process.", "The deadline passed on Monday, with nobody the wiser.", "Please don't bring that up at the meeting."]) {
      await remember(WEN.replace("harbour", `harbour, ${String((clock += 60_000))}`));
      clock += 60_000;
      await remember(t);
      expect([t, card(id) !== null]).toEqual([t, true]);
    }
  });

  test("two sons, and no name: both wait", async () => {
    const { id } = await close("Wennick", "child", "My son Wennick keeps geese by the canal.");
    const two = person("Halvard");
    const src = await remember("My son Halvard mends nets by the harbour.");
    await remember("Halvard sings bass in the choir at the chapel.");
    await night(() => one(two, { relation: "child", relationFrom: [src], facts: [{ text: "Mends nets.", from: [src] }] }));
    nextDay();
    expect([texts(id).length, texts(two).length]).toEqual([1, 1]);
    await remember("My son died this morning.");
    expect([card(id), card(two)]).toEqual([null, null]);
  });

  for (const how of ["reworded", "reworded to say nothing of it", "deleted"] as const) {
    test(`told, and ${how} before any night has read it`, async () => {
      const { id } = await close("Wennick", "child", "My son Wennick keeps geese by the canal.");
      const why = await remember("Wennick died on Tuesday.");
      expect(card(id)).toBeNull();
      if (how === "reworded") await reword(why, "The service for Wennick is on Friday at the chapel by the canal.");
      else if (how === "deleted") await remove(why);
      else await reword(why, "Wennick keeps a blue box of shells under the stairs.");
      expect(card(id)).toBeNull();
      // No edit brings a child back to the closest: a night is asked, and only a memory lifts it.
      const n = await night(() => one(id, { ended: "no" }));
      expect(n.read).toContain("HAD DIED");
      expect(n.refused.join()).toContain("still held");
      expect(card(id)).toBeNull();
      nextDay();
      const well = await remember("That was wrong of me: Wennick is home and well, and whistling.");
      expect((await night(() => one(id, { ended: "no", endedFrom: [well] }))).refused).toEqual([]);
      expect(card(id)).toBeNull();
      nextDay();
      expect((await night(() => one(id, { ended: "no", endedFrom: [well] }))).refused).toEqual([]);
      expect(card(id)).toMatchObject({ over: false, role: "child" });
    });
  }

  for (const [what, ask, lift] of [["it ran out", "Please don't bring Wennick up tonight.", null], ["it was lifted in chat", "Please don't bring Wennick up again.", "You can mention Wennick again, it's fine now."]] as const) {
    test(`the night lists the request as one; once ${what}, his card is written again`, async () => {
      const { id } = await close("Wennick", "friend", "My friend Wennick keeps geese by the canal.");
      const asked = await remember(ask);
      await night(() => ({ people: [], requests: [asked] }));
      expect(card(id)).toBeNull();
      nextDay();
      if (lift !== null) await remember(lift);
      const more = await remember("Wennick plays the cornet in the harbour band.");
      expect(texts(id).length).toBe(1);
      const n = await night(() => one(id, { facts: [{ text: "Plays the cornet in the harbour band.", from: [more] }] }));
      expect(n.refused).toEqual([]);
      expect(texts(id).length).toBe(2);
    });
  }

  const show = async (...a: string[]): Promise<{ code: number; said: string }> => {
    const said: string[] = [];
    const io = { out: (l: string): void => void said.push(l), err: (l: string): void => void said.push(l) };
    return { code: await cliRun(["person-cards-show", ...a, "--dir", dir], { io, env: {} }), said: said.join("\n") };
  };

  for (const [what, asks] of [
    ["never, on a bad day", ["Please don't bring Wennick up again, today was awful."]],
    ["today or ever", ["Don't talk to me about Wennick today or ever again."]],
    ["a shorter one after it", ["Please don't bring Wennick up again.", "Please don't bring Wennick up tonight."]],
  ] as const) {
    test(`asked for good stays for good: ${what}`, async () => {
      const { id } = await close("Wennick", "friend", "My friend Wennick keeps geese by the canal.");
      for (const a of asks) {
        await remember(a);
        clock += 60_000;
      }
      expect(card(id)).toBeNull();
      await night(() => ({ people: [] }));
      for (let i = 0; i < 40; i++) nextDay();
      expect(card(id)).toBeNull();
      await night(() => ({ people: [] }));
      expect(card(id)).toBeNull();
    });
  }

  /** The owner's own delete, erased there and then. */
  const cliRemove = async (id: string): Promise<{ code: number; said: string }> => {
    const said: string[] = [];
    const io = { out: (l: string): void => void said.push(l), err: (l: string): void => void said.push(l), prompt: async (): Promise<string> => id };
    return { code: await cliRun(["remove", "--dir", dir, "--confirm", "--", id], { io, env: {} }), said: said.join("\n") };
  };

  for (const nights of [0, 1, 2, 4]) {
    test(`a wrong guess told in confidence, ${String(nights)} nights on: listed with why, and unhide brings them back`, async () => {
      const { id } = await close("Wennick", "friend", "My friend Wennick keeps geese by the canal.");
      const why = await remember("Between us: Wennick is grieving his grandmother.");
      expect(card(id)).toBeNull();
      for (let i = 0; i < nights; i++) {
        await night(() => ({ people: [] }));
        nextDay();
        await remember(`Halvard mended a net on day ${String(i)} of the fair.`);
        expect(card(id)).toBeNull();
      }
      const list = (await show()).said;
      expect(list).toContain("Wennick");
      expect(list).toContain("sounded like a loss");
      expect(list).toContain(why);
      expect(list).not.toContain("grandmother");
      // Never on the plain word: it might be a real one.
      const plain = await show("unhide", "Wennick");
      expect(plain.code).not.toBe(0);
      expect(plain.said).toContain(why);
      expect(plain.said).toContain("You don't need to do anything.");
      expect(plain.said).toContain("is put away until I");
      expect(plain.said).not.toContain("tonight");
      expect(plain.said).toContain("--not-a-loss");
      expect(card(id)).toBeNull();
      // Bare, it only says how; the command it gives does it.
      const bare = await show("unhide", "Wennick", "--not-a-loss");
      expect(bare.said).toContain("Nothing was changed.");
      expect(card(id)).toBeNull();
      const un = await show(...liftFrom(bare.said));
      expect(un).toMatchObject({ code: 0 });
      expect(un.said).toContain("is shown again");
      expect(texts(id).length).toBe(1);
      expect((await show()).said).not.toContain("sounded like");
      nextDay();
      await night(() => ({ people: [] }));
      expect(texts(id).length).toBe(1);
      // A loss told later counts as ever.
      clock += 60_000;
      await remember("Wennick died on Tuesday.");
      expect(card(id)).toBeNull();
    });
  }

  for (const [what, first, change] of [["with a request before it", "Please don't bring Wennick up again.", false], ["with nothing before it", null, false], ["changed before a night", null, true]] as const) {
    test(`a death no night has read, ${what}: named in the list and by unhide, which doesn't bring them back`, async () => {
      const { id } = await close("Wennick", "child", "My son Wennick keeps geese by the canal.");
      if (first !== null) await remember(first);
      clock += 60_000;
      const why = await remember("Wennick died on Tuesday.");
      if (change) await reword(why, "Wennick died on Tuesday; the service is at the chapel.");
      expect((await show()).said).toContain(why);
      const un = await show("unhide", "Wennick");
      expect(un.code).not.toBe(0);
      expect(un.said).toContain(why);
      expect(un.said).not.toContain("shown again");
      expect(card(id)).toBeNull();
      expect(texts(id)).toEqual([]);
    });
  }

  for (const answer of ["died", "no"] as const) {
    test(`a night's reading of a death ("${answer}"), undone: still hidden, and unhide doesn't bring them back`, async () => {
      const { id } = await close("Wennick", "child", "My son Wennick keeps geese by the canal.");
      const why = await remember("Wennick died on Tuesday.");
      await night(() => one(id, { ended: answer, endedFrom: [why] }));
      const said: string[] = [];
      const io = { out: (l: string): void => void said.push(l), err: (l: string): void => void said.push(l) };
      expect(await cliRun(["dream", "--undo-cards", "--dir", dir], { io, env: {} })).toBe(0);
      expect(card(id)).toBeNull();
      const un = await show("unhide", "Wennick");
      expect(un.said).toContain(why);
      expect(card(id)).toBeNull();
    });
  }

  test("unhide says what still holds them: an ending a night read, or nothing on the card", async () => {
    const { id, src } = await close("Wennick", "child", "My son Wennick keeps geese by the canal.");
    const why = await remember("Wennick died on Tuesday.");
    await night(() => one(id, { ended: "died", endedFrom: [why], facts: [{ text: "Kept geese by the canal.", from: [src] }] }));
    const dead = await show("unhide", "Wennick");
    expect(dead.said).toContain("a night read that they have died");
    expect(dead.said).not.toContain("shown again");
    nextDay();
    await remove(why);
    const held = await show("unhide", "Wennick");
    expect(held.code).not.toBe(0);
    expect(held.said).toContain("card is put away");
    expect(card(id)).toBeNull();
    person("Halvard");
    expect((await show("unhide", "Halvard")).said).toContain("nothing to show");
  });

  test("a death erased before any night: held with no word of it, until a night has read something newer", async () => {
    const { id } = await close("Wennick", "child", "My son Wennick keeps geese by the canal.");
    const why = await remember("Wennick died on Tuesday.");
    expect(await cliRemove(why)).toMatchObject({ code: 0 });
    using((c) => expect(c.store.row(why)?.body).toBe(""));
    expect(card(id)).toBeNull();
    expect(using((c) => c.store.getMeta(`person.card.${id}`))).not.toMatch(/died|ended/);
    // The console erases by the real clock; this test has its own.
    using((c) => c.store.setMeta(`person.card.${id}`, (c.store.getMeta(`person.card.${id}`) as string).replace(/"heldAt":\d+/u, `"heldAt":${String(clock)}`)));
    const n = await night(() => one(id, { ended: "no" }));
    expect(n.read).not.toMatch(/HAD DIED|MAY HAVE/);
    expect(card(id)).toBeNull();
    const list = (await show()).said;
    expect(list).toContain("a memory about them was erased");
    expect(list).not.toMatch(/death|died/);
    nextDay();
    await remember("Wennick came home whistling with a jar of eels.");
    expect(card(id)).toBeNull();
    // Read, and nothing said of it: still held.
    await night(() => one(id, {}));
    expect(card(id)).toBeNull();
    nextDay();
    const soup = await remember("Wennick's cousin brought soup for us, and his neighbour the bread.");
    expect((await night(() => one(id, { ended: "no", endedFrom: [soup] }))).refused.join()).toContain("plainly shows them living");
    expect(card(id)).toBeNull();
    nextDay();
    const home = await remember("Wennick rang from the ferry today, about the geese.");
    expect((await night(() => one(id, { ended: "no", endedFrom: [home] }))).refused).toEqual([]);
    expect(card(id)).toBeNull();
    nextDay();
    expect((await night(() => one(id, { ended: "no", endedFrom: [home] }))).refused).toEqual([]);
    expect(card(id)).toMatchObject({ over: false, role: "child" });
  });

  for (const said of ["The night Dad died it rained and I sat in the car.", "the day dad died we ate soup"]) {
    test(`a father kept under his own name, told as "${said}": hidden at once and after nights that said nothing`, async () => {
      const { id } = await close("Anselm", "parent", "My father Anselm keeps geese by the canal.");
      await remember(said);
      expect(card(id)).toBeNull();
      for (let i = 0; i < 2; i++) {
        await night(() => ({ people: [] }));
        nextDay();
        expect(card(id)).toBeNull();
      }
    });
  }

  test("many memories tell of it: the night is shown the newest few, and the card waits all the same", async () => {
    const { id } = await close("Wennick", "child", "My son Wennick keeps geese by the canal.");
    const told: string[] = [];
    for (const d of ["the chapel", "the ferry", "the mill", "the school", "the harbour", "the library", "the orchard", "the bakery", "the weir", "the lock"]) {
      clock += 60_000;
      told.push(await remember(`They spoke of how Wennick died, at ${d}.`));
    }
    const n = await night(() => one(id, {}));
    const block = n.read.slice(n.read.indexOf("MAY HAVE DIED"), n.read.indexOf("Facts on the card"));
    expect(told.map((x) => block.includes(x))).toEqual([false, false, true, true, true, true, true, true, true, true]);
    expect(card(id)).toBeNull();
    nextDay();
    await night(() => one(id, {}));
    expect(card(id)).toBeNull();
  });

  test("an ordinary memory erased holds nobody", async () => {
    const { id } = await close("Wennick", "child", "My son Wennick keeps geese by the canal.");
    const other = await remember("Wennick rang about the hedge by the mill.");
    expect((await cliRemove(other)).code).toBe(0);
    expect(texts(id).length).toBe(1);
  });

  test("hidden for nothing: the night says no, and the card is whole again", async () => {
    const { id } = await close("Wennick", "partner", "My husband Wennick keeps geese by the canal.");
    const why = await remember("Wennick moved out of the attic room; the ladder hurt his knees.");
    await night(() => one(id, { ended: "no", endedFrom: [why] }));
    expect(card(id)).toMatchObject({ role: "partner", over: false });
    expect(texts(id).length).toBe(1);
  });

  test("other people's cards don't speak of them: at once, and after the night only of then", async () => {
    const { id } = await close("Wennick", "child", "My son Wennick keeps geese by the canal.");
    const aunt = person("Odalind");
    const swim = await remember("Odalind takes Wennick swimming on Saturdays.");
    await remember("Odalind bakes rye bread for the ferry on Fridays.");
    await night(() => one(aunt, { facts: [{ text: "Takes Wennick swimming on Saturdays.", from: [swim] }, { text: "Takes her nephew swimming.", from: [swim] }, { text: "Bakes rye.", from: [swim] }], best: [swim] }));
    expect(texts(aunt).length).toBe(3);
    nextDay();
    const why = await remember("Wennick died on Tuesday.");
    expect(texts(aunt)).toEqual(["Bakes rye."]);
    expect(card(aunt)?.best).toEqual([]);
    await night(() => one(id, { ended: "died", endedFrom: [why] }));
    expect(texts(aunt)).toEqual(["Bakes rye."]);
    nextDay();
    const n = await night(() => one(aunt, { facts: [{ text: "Swims with Wennick.", from: [swim] }, { text: "Took Wennick swimming on Saturdays.", from: [swim] }] }));
    expect(n.refused.join()).toContain("past tense only");
    expect(texts(aunt).sort()).toEqual(["Bakes rye.", "Took Wennick swimming on Saturdays."]);
  });

  test("asked to be left out: off other cards too, until the request is lifted", async () => {
    const { id } = await close("Wennick", "friend", "My friend Wennick keeps geese by the canal.");
    const other = person("Odalind");
    const row = await remember("Odalind rows with Wennick on Sundays.");
    await remember("Odalind bakes rye bread for the ferry on Fridays.");
    await night(() => one(other, { facts: [{ text: "Rows with Wennick on Sundays.", from: [row] }] }));
    nextDay();
    await remember("Please don't bring Wennick up again.");
    expect([card(id), card(other)]).toEqual([null, null]);
    await night(() => ({ people: [] }));
    expect([card(id), card(other)]).toEqual([null, null]);
    nextDay();
    // Said in chat, not at a command line.
    await remember("I'm ready to talk about Wennick again.");
    expect(texts(id).length).toBe(1);
    expect(texts(other)).toEqual(["Rows with Wennick on Sundays."]);
    await night(() => ({ people: [] }));
    expect(texts(id).length).toBe(1);
    // And asked once more, it holds once more.
    nextDay();
    await remember("Actually, don't bring Wennick up.");
    expect(card(id)).toBeNull();
  });

  test("asked for tonight only, by name or as \"him\": back the day after", async () => {
    const { id } = await close("Wennick", "friend", "My friend Wennick keeps geese by the canal.");
    await remember("Wennick rang and it went badly.");
    clock += 60_000;
    await remember("Please don't bring him up tonight.");
    expect(card(id)).toBeNull();
    await night(() => ({ people: [] }));
    expect(card(id)).toBeNull();
    nextDay();
    expect(texts(id).length).toBe(1);
    await night(() => ({ people: [] }));
    expect(texts(id).length).toBe(1);
  });

  test("no longer true, named by the memory it came from: its facts come off; a stranger's id is refused, not passed over", async () => {
    const { id, src } = await close("Wennick", "friend", "My friend Wennick keeps geese by the canal.");
    await remember("Wennick rang about the hedge.");
    expect((await night(() => one(id, { noLonger: ["mem_000000000000"] }))).refused.join()).toContain("nothing on this card is that");
    expect(texts(id).length).toBe(1);
    nextDay();
    await remember("Wennick rang about the gate.");
    expect((await night(() => one(id, { noLonger: [src] }))).refused).toEqual([]);
    expect(texts(id)).toEqual([]);
  });

  test("an ex's card: plain facts, nothing from living together, no best memories", async () => {
    const { id, src } = await close("Wennick", "partner", "My husband Wennick keeps geese by the canal.");
    const bed = await remember("Wennick loves being read to when he can't sleep.");
    await night(() => one(id, { facts: [{ text: "Loves being read to when he can't sleep.", from: [bed] }], best: [bed] }));
    expect(texts(id).length).toBe(2);
    nextDay();
    const why = await remember("Wennick has filed for divorce.");
    expect(card(id)).toBeNull();
    const n = await night(() => one(id, { ended: "over", endedFrom: [why], facts: [{ text: "Practises brass every evening after supper.", from: [src] }], best: [bed] }));
    expect(n.refused.join()).toContain("nothing from living together");
    expect(card(id)).toMatchObject({ role: "former-partner", over: true, best: [] });
    expect(texts(id)).toEqual(["Keeps geese by the canal."]);
  });
});

/**
 * EVERY WAY SOMEONE CAN BE RELEASED, against everything that can hold them. One rule: only a memory brings
 * someone back, named by a night that was shown it whole, or the owner's own `unhide --not-a-loss`. Every
 * cell is looked at again after two more nights that say nothing.
 */
describe("what releases someone, and what never does", () => {
  interface Held {
    readonly id: string;
    /** The first memory of them, from before the loss. */
    readonly src: string;
    /** What holds them, as it stands now; null when it is gone. */
    readonly why: string | null;
    /** A memory of somebody else, which a night asked about them isn't shown. */
    readonly other: string;
  }
  /** Wennick, with a card, and nothing told of him since. */
  const living = async (role = "child"): Promise<{ id: string; src: string; other: string }> => {
    switchOn();
    const id = person("Wennick");
    const src = await remember(`My ${role === "child" ? "son" : "husband"} Wennick keeps geese by the canal.`);
    await remember("Wennick whistles on the stairs.");
    await night(() => one(id, { relation: role, relationFrom: [src], facts: [{ text: "Keeps geese by the canal.", from: [src] }] }));
    expect(card(id)?.over).toBe(false);
    nextDay();
    person("Halvard");
    const other = await remember("Halvard mends nets for the ferry.");
    clock += 60_000;
    return { id, src, other };
  };
  const at = async (told: string, role = "child"): Promise<Held> => {
    const h = await living(role);
    const why = await remember(told);
    expect(card(h.id)).toBeNull();
    clock += 60_000;
    return { ...h, why };
  };
  const erase = async (h: Held): Promise<Held> => {
    await command("remove", "--confirm", "--", h.why as string);
    expect(using((c) => c.store.row(h.why as string)?.body)).toBe("");
    // The console erases by the real clock; this test has its own.
    const key = `person.card.${h.id}`;
    using((c) => c.store.getMeta(key) !== undefined && c.store.setMeta(key, (c.store.getMeta(key) as string).replace(/"heldAt":\d+/u, `"heldAt":${String(clock)}`)));
    clock += 60_000;
    return { ...h, why: null };
  };
  const drop = async (h: Held): Promise<Held> => {
    await remove(h.why as string);
    clock += 60_000;
    return { ...h, why: null };
  };
  const readAs = async (h: Held, ended: string): Promise<Held> => {
    expect((await night(() => one(h.id, { ended, endedFrom: [h.why as string] }))).refused).toEqual([]);
    nextDay();
    return h;
  };
  const reworded = async (h: Held, text: string): Promise<Held> => {
    const r = await chat({ text, saidBy: "owner", updates: h.why });
    clock += 60_000;
    return { ...h, why: r["id"] as string };
  };
  const command = async (...a: string[]): Promise<string> => {
    const said: string[] = [];
    await cliRun([a[0] as string, "--dir", dir, ...a.slice(1)], { io: { out: (l) => void said.push(l), err: (l) => void said.push(l), prompt: async () => a.at(-1) ?? "" }, env: {} });
    return said.join("\n");
  };
  /** As the owner does it: what the bare command lists, named. */
  const lift = async (who: string): Promise<string> => command("person-cards-show", ...liftFrom(await command("person-cards-show", "unhide", who, "--not-a-loss")));
  const DEATH = "Wennick died on Tuesday.";
  const SECRET = "Between us, and don't tell anyone: Wennick died on Tuesday.";

  /** What holds them; `own`: nights that read what holds them may find it no loss; `harmless`: one is enough, the words being no plain ones. */
  const HOLDS: Readonly<Record<string, { readonly by: () => Promise<Held>; readonly own?: true; readonly harmless?: true; readonly parted?: true }>> = {
    "a death told today": { by: () => at(DEATH), own: true },
    "a harmless line taken for one": { by: () => at("Wennick killed it at the recital."), own: true, harmless: true },
    "a death told only in confidence": { by: () => at(SECRET), own: true },
    "one no night was shown, the text too long": { by: () => at(`${DEATH} ${"We sat by the water and said little. ".repeat(130)}`) },
    "a death a night has read": { by: async () => readAs(await at(DEATH), "died") },
    "a death a night has read in a confidence": { by: async () => readAs(await at(SECRET), "died") },
    "read, then the memory updated": { by: async () => reworded(await readAs(await at(DEATH), "died"), "Wennick died on Tuesday; the funeral is on Friday.") },
    "read, then the memory deleted": { by: async () => drop(await readAs(await at(DEATH), "died")) },
    "deleted before any night": { by: async () => drop(await at(DEATH)) },
    "erased before any night": { by: async () => erase(await at(DEATH)) },
    "a parting a night has read": { by: async () => readAs(await at("Wennick and I broke up.", "partner"), "over"), parted: true },
  };

  const says = (told: string, more: Record<string, unknown> = {}) => async (h: Held): Promise<void> => {
    const now = await remember(told);
    await night(() => one(h.id, { ended: "no", endedFrom: [now], ...more }));
  };
  const twice = (told: string) => async (h: Held): Promise<void> => {
    const now = await remember(told);
    for (let i = 0; i < 2; i++) {
      await night(() => one(h.id, { ended: "no", endedFrom: [now] }));
      nextDay();
    }
  };
  const answers = (more: (h: Held) => Record<string, unknown>) => async (h: Held): Promise<void> => void (await night(() => one(h.id, more(h))));
  /** Each way, and whom it releases: nobody (""), `all`, `own` and `harmless` (above), `parted`, or all but the parted (`died`). */
  const WAYS: readonly (readonly [string, "" | "all" | "own" | "harmless" | "parted" | "died", (h: Held) => Promise<void>])[] = [
    ["a night that says nothing of them", "", async () => void (await night(() => ({ people: [] })))],
    ["a night that writes on their card and says nothing of it", "", answers((h) => ({ facts: [{ text: "Tended geese by the canal.", from: [h.src] }] }))],
    ["a no that names nothing", "", answers(() => ({ ended: "no" }))],
    ["a no that names a memory from before", "", answers((h) => ({ ended: "no", endedFrom: [h.src] }))],
    ["a no that names one it wasn't shown", "", answers((h) => ({ ended: "no", endedFrom: [h.other, "mem_000000000000"] }))],
    ["a no by what holds them, read whole, one night", "harmless", answers((h) => ({ ended: "no", endedFrom: h.why === null ? [] : [h.why] }))],
    ["the same, said twice in one night", "harmless", async (h) => {
      const no = one(h.id, { ended: "no", endedFrom: h.why === null ? [] : [h.why] });
      await night(() => no, {
        cards: async (call) => {
          await call("dream", { phase: "cards" });
          await call("dream", { phase: "cards", ...no });
        },
      });
    }],
    ["a no by what holds them, two nights", "own", async (h) => {
      for (let i = 0; i < 2; i++) {
        await night(() => one(h.id, { ended: "no", endedFrom: h.why === null ? [] : [h.why] }));
        nextDay();
      }
    }],
    ["the same, with the second night taken back", "", async (h) => {
      for (let i = 0; i < 2; i++) {
        await night(() => one(h.id, { ended: "no", endedFrom: h.why === null ? [] : [h.why] }));
        if (i === 0) nextDay();
      }
      if (h.why !== null) await command("dream", "--undo-cards");
    }],
    ["\"over\", by what holds them", "", answers((h) => ({ ended: "over", endedFrom: h.why === null ? [] : [h.why] }))],
    ["a no by \"I miss Wennick\"", "", says("I miss Wennick so much tonight.")],
    ["a no by what a cousin did", "", says("Wennick's cousin brought soup on Sunday.")],
    ["a no by what they were like", "", says("Wennick loved the ferry, and he was always kind.")],
    ["a no by talk of them", "", says("We talked of Wennick until late.")],
    ["a no by something newer they did, one night", "harmless", says("Wennick rang from the ferry this morning.")],
    ["a no by the owner taking it back, one night", "harmless", says("False alarm: Wennick didn't die, I got that wrong.")],
    ["a no by the owner taking it back, two nights", "died", twice("False alarm: Wennick didn't die, I got that wrong.")],
    ["a no by a mistake owned to, with the death in it", "", says("I got the day wrong: they said Wennick is fine on Monday, and he died on Tuesday.")],
    ["a harmless line since, named and found no loss", "", says("Wennick's brass band killed it at the recital.")],
    ["a no by a dream of them", "", says("I dreamed Wennick rang me this morning.")],
    ["a no by something newer they did, two nights", "died", twice("Wennick rang from the ferry this morning.")],
    ["a no by being together again", "parted", says("Wennick and I are back together.")],
    ["read as not a person, and as one again", "", async (h) => {
      await night(() => ({ people: [{ id: h.id, kind: "no" }] }));
      await remember("Wennick's boots are by the door.");
      await night(answerFor(h));
    }],
    ["\"over\" said of them", "", answers((h) => ({ ended: "over", endedFrom: [h.src] }))],
    ["chat: they may be spoken of again", "", async () => void (await remember("You can mention Wennick again."))],
    ["chat: news of them that no night has read", "", async () => void (await remember("Wennick rang from the ferry this morning."))],
    ["asked to leave them out for a while, and the while is over", "", async () => {
      await remember("Please don't bring Wennick up this week.");
      for (let i = 0; i < 40; i++) nextDay();
    }],
    ["unhide", "", async () => void (await command("person-cards-show", "unhide", "Wennick"))],
    ["unhide --not-a-loss", "all", async () => void (await lift("Wennick"))],
    ["the last night taken back", "", async () => void (await command("dream", "--undo-cards"))],
    ["the last night taken back, and theirs written again", "", async (h) => {
      await command("dream", "--undo-cards");
      nextDay();
      await night(answerFor(h));
    }],
    ["a no by something newer, and that night taken back", "", async (h) => {
      await says("Wennick rang from the ferry this morning.")(h);
      await command("dream", "--undo-cards");
    }],
    ["every card cleared, and theirs written again", "", async (h) => {
      await command("person-cards-show", "clear");
      nextDay();
      await night(answerFor(h));
    }],
  ];
  const answerFor = (h: Held) => (): Record<string, unknown> => one(h.id, { relation: "child", relationFrom: [h.src], facts: [{ text: "Has geese by the canal.", from: [h.src] }] });

  for (const [hold, { by, own, harmless, parted }] of Object.entries(HOLDS)) {
    test(`held by ${hold}`, async () => {
      const wrong: string[] = [];
      for (const [way, whom, go] of WAYS) {
        rmSync(root, { recursive: true, force: true });
        root = mkdtempSync(join(tmpdir(), "counterparts-person-cards-"));
        dir = join(root, "store");
        clock = Date.parse("2026-12-01T18:00:00Z");
        const h = await by();
        // As living: nothing holds them, and there is a record of them for something to show from.
        const back = (): boolean => {
          const free = using((c) => !quietPeople(c.store).has(h.id) && c.store.getMeta(`person.card.${h.id}`) !== undefined);
          if (!free) expect(card(h.id)?.over ?? true).toBe(true);
          return free;
        };
        expect(back()).toBe(false);
        await go(h);
        const want = whom === "all" || (whom === "own" && own === true) || (whom === "harmless" && harmless === true) || (whom === "parted" && parted === true) || (whom === "died" && parted !== true);
        const seen = [back()];
        for (let i = 0; i < 2; i++) {
          nextDay();
          await night(() => ({ people: [] }));
          seen.push(back());
        }
        if (seen.some((x) => x !== want)) wrong.push(`${way}: ${seen.join(", ")}, not ${String(want)}`);
        // Never held without the owner being told, and how to end it.
        if (!want && !(await command("person-cards-show")).includes(`person-cards-show unhide ${h.id} --not-a-loss`)) wrong.push(`${way}: the list doesn't say how`);
      }
      expect(wrong).toEqual([]);
    }, 180_000);
  }

  /** Every real loss beside every harmless line, in each order: a "no" to the line, two nights running, never lets go of the loss. */
  const REAL: Readonly<Record<string, (h: Held) => Promise<unknown>>> = {
    "in plain words": async () => undefined,
    "in confidence": async () => undefined,
    "too long to show": async () => undefined,
    updated: async (h) => reworded(h, "Wennick died on Tuesday; the funeral is on Friday."),
    deleted: drop,
    erased: erase,
    "read by a night": async (h) => readAs(h, "died"),
    "read in a confidence": async (h) => readAs(h, "died"),
    "read, then updated": async (h) => reworded(await readAs(h, "died"), "Wennick died on Tuesday; the funeral is on Friday."),
    "read, then deleted": async (h) => drop(await readAs(h, "died")),
    "read, then erased": async (h) => erase(await readAs(h, "died")),
  };
  const LINES: Readonly<Record<string, (h: Held) => Promise<string[]>>> = {
    "a harmless line": async () => [await remember("Wennick killed it at the recital.")],
    "one updated since": async (h) => {
      const first = await remember("Wennick killed it at the recital.");
      clock += 60_000;
      return [first, (await reworded({ ...h, why: first }, "Wennick played the tuba at the recital and brought the house down.")).why as string];
    },
    "one in confidence": async () => [await remember("Between us, and don't tell anyone: Wennick killed it at the recital.")],
  };
  for (const [real, make] of Object.entries(REAL)) {
    test(`a loss ${real}, beside a harmless line: a no to the line never lets go of the loss`, async () => {
      const wrong: string[] = [];
      const told = real.includes("confidence") ? SECRET : real.includes("long") ? `${DEATH} ${"We sat by the water and said little. ".repeat(130)}` : DEATH;
      for (const [line, tell] of Object.entries(LINES)) {
        for (const order of ["the line first", "the line first, and a night between", "the loss first"]) {
          rmSync(root, { recursive: true, force: true });
          root = mkdtempSync(join(tmpdir(), "counterparts-person-cards-"));
          dir = join(root, "store");
          clock = Date.parse("2026-12-01T18:00:00Z");
          const h: Held = { ...(await living()), why: null };
          let ids: string[] = [];
          const loss = async (): Promise<void> => {
            const why = await remember(told);
            clock += 60_000;
            await make({ ...h, why });
          };
          if (order === "the loss first") await loss();
          ids = await tell(h);
          clock += 60_000;
          if (order.endsWith("between")) {
            await night(() => ({ people: [] }));
            nextDay();
          }
          if (order !== "the loss first") await loss();
          for (let i = 0; i < 2; i++) {
            nextDay();
            await night(() => one(h.id, { ended: "no", endedFrom: ids }));
          }
          const q = using((c) => quietPeople(c.store).get(h.id));
          if (q === undefined || card(h.id)?.over === false) wrong.push(`${line}, ${order}: back`);
          if (q?.state !== "died" && !(await command("person-cards-show")).includes(`unhide ${h.id} --not-a-loss`)) wrong.push(`${line}, ${order}: the list doesn't say how`);
        }
      }
      expect(wrong).toEqual([]);
    }, 180_000);
  }

  test("read as a death, then one night's no, and the next doesn't agree: as it was read, and one more no is one again", async () => {
    const h = await readAs(await at(DEATH), "died");
    const rang = await remember("Wennick rang from the ferry this morning.");
    const no = (): Record<string, unknown> => one(h.id, { ended: "no", endedFrom: [rang] });
    for (const answer of [no, () => one(h.id, {}), no]) {
      await night(answer);
      expect(using((c) => quietPeople(c.store).get(h.id)?.state)).toBe("died");
      nextDay();
    }
  });

  test("two nights means two of the owner's own days: not twice in one evening, whatever the day is in UTC", async () => {
    zone = "America/Los_Angeles";
    // Each time by the owner's clock, and whether that no is a second day's.
    for (const [first, second, back] of [
      ["2026-12-05T15:30:00-08:00", "2026-12-05T16:30:00-08:00", false],
      ["2026-12-05T00:10:00-08:00", "2026-12-05T23:50:00-08:00", false],
      ["2026-12-05T23:50:00-08:00", "2026-12-06T00:10:00-08:00", true],
      ["2026-12-05T16:30:00-08:00", "2026-12-06T15:30:00-08:00", true],
    ] as const) {
      rmSync(root, { recursive: true, force: true });
      root = mkdtempSync(join(tmpdir(), "counterparts-person-cards-"));
      dir = join(root, "store");
      clock = Date.parse("2026-12-01T18:00:00Z");
      const h = await at(DEATH);
      for (const t of [first, second]) {
        clock = Date.parse(t);
        using((c) => c.store.advanceClock(c.store.today()));
        await night(() => one(h.id, { ended: "no", endedFrom: [h.why as string] }));
      }
      expect([first, second, using((c) => !quietPeople(c.store).has(h.id))]).toEqual([first, second, back]);
    }
  });

  for (const [first, second] of [["over", "no"], ["no", "over"]] as const) {
    test(`two nights that differ, "${first}" and then "${second}", agree on nothing`, async () => {
      const h = await at(DEATH);
      for (const ended of [first, second]) {
        await night(() => one(h.id, { ended, endedFrom: [h.why as string] }));
        expect(using((c) => quietPeople(c.store).get(h.id)?.state)).toBe("waiting");
        nextDay();
      }
      // The last one is what a third has to agree with.
      await night(() => one(h.id, { ended: second, endedFrom: [h.why as string] }));
      expect(using((c) => quietPeople(c.store).get(h.id)?.state)).toBe(second === "no" ? undefined : "ended");
    });
  }

  for (const gone of ["erased", "deleted", "reworded"] as const) {
    for (const together of [true, false]) {
      test(`a relation two memories tell of${together ? "" : ", read on two nights"}, one ${gone}: the other still tells whose death "my husband died" is`, async () => {
        const h = await living("partner");
        const second = await remember("My husband Wennick paints the shutters blue.");
        await night(() => one(h.id, { relation: "partner", relationFrom: together ? [h.src, second] : [second] }));
        nextDay();
        expect(Object.keys(using((c) => cardRecord(c.store, h.id)).role?.at ?? {}).sort()).toEqual([h.src, second].sort());
        const lost = { ...h, why: second };
        if (gone === "erased") await erase(lost);
        else if (gone === "deleted") await drop(lost);
        else await reworded(lost, "Wennick paints the shutters green, not blue.");
        // At once, and after a night.
        for (const nights of [0, 1]) {
          if (nights === 1) await night(() => ({ people: [] }));
          expect([nights, using((c) => cardRecord(c.store, h.id)).role?.is, card(h.id)?.role]).toEqual([nights, "partner", "partner"]);
        }
        clock += 60_000;
        await remember("My husband died last night.");
        expect(card(h.id)).toBeNull();
        expect(using((c) => quietPeople(c.store).get(h.id)?.state)).toBe("waiting");
      });
    }
  }

  test("a relation goes with the only memory that told of it", async () => {
    const h = await living("partner");
    await erase({ ...h, why: h.src });
    expect(using((c) => cardRecord(c.store, h.id)).role).toBeNull();
  });

  for (const [what, before] of [["held", null], ["read as a death", "died"]] as const) {
    test(`a loss two memories tell of, ${what}, one erased: the other holds them, and a night settles it`, async () => {
      const h = await at(DEATH);
      const second = await remember("We buried Wennick by the canal; he died at home.");
      if (before !== null) await night(() => one(h.id, { ended: before, endedFrom: [h.why as string, second] }));
      nextDay();
      await erase(h);
      expect(card(h.id)).toBeNull();
      expect(using((c) => quietPeople(c.store).get(h.id)?.why)).toEqual([second]);
      await night(() => one(h.id, { ended: "died", endedFrom: [second] }));
      expect(using((c) => quietPeople(c.store).get(h.id)?.state)).toBe("died");
    });
  }

  for (const [answer, over] of [["may stay", true], ["doesn't answer for", false]] as const) {
    test(`a fact whose reason for doubt was erased is judged once more: one the night ${answer} is settled`, async () => {
      const h = await living();
      const fact = using((c) => cardRecord(c.store, h.id)).facts[0] as string;
      const cause = await remember("Please don't mention the geese to Halvard.");
      await night(() => ({ people: [] }));
      expect(using((c) => cardRecord(c.store, h.id)).why[fact]).toEqual([cause]);
      nextDay();
      await erase({ ...h, why: cause });
      expect(using((c) => [...c.store.metaWithPrefix("person.card."), ...c.store.metaWithPrefix("cards.night.")]).filter(([, v]) => v.includes(cause))).toEqual([]);
      // Off until it is judged.
      expect(using((c) => cardRecord(c.store, h.id)).doubt).toEqual([fact]);
      const n = await night(() => one(h.id, over ? { keep: [fact] } : {}));
      expect(n.read).toContain("IN DOUBT: what raised it was erased");
      expect(n.refused).toEqual([]);
      const r = using((c) => cardRecord(c.store, h.id));
      expect([r.doubt, r.facts]).toEqual([[], over ? [fact] : []]);
      nextDay();
      const next = await night(() => ({ people: [] }));
      expect(next.read ?? "").not.toContain("IN DOUBT:");
    });
  }

  test("a best memory erased: its id leaves the record and the nights'", async () => {
    const h = await living();
    const best = await remember("Wennick laughed until he cried at the goose race.");
    await night(() => one(h.id, { best: [best] }));
    expect(using((c) => cardRecord(c.store, h.id)).best.map((b) => b.id)).toEqual([best]);
    nextDay();
    await erase({ ...h, why: best });
    expect(using((c) => [...c.store.metaWithPrefix("person.card."), ...c.store.metaWithPrefix("cards.night.")]).filter(([, v]) => v.includes(best)).map(([k]) => k)).toEqual([]);
  });

  for (const [what, before] of [
    ["doubted by one night", async (h: Held) => void (await night(() => one(h.id, { ended: "no", endedFrom: [h.why as string] })))],
    ["read by a night", async (h: Held) => void (await readAs(h, "died"))],
    ["found no loss by two", async (h: Held) => {
      for (let i = 0; i < 2; i++) {
        await night(() => one(h.id, { ended: "no", endedFrom: [h.why as string] }));
        nextDay();
      }
    }],
    ["lifted by the owner", async (h: Held) => void (await lift(h.id))],
  ] as const) {
    test(`erased after it was ${what}: neither its id nor a print of its words stays with the cards`, async () => {
      const h = await at(DEATH);
      await before(h);
      const print = using((c) => c.store.row(h.why as string)?.content_hash) as string;
      const kept = (): string[] => using((c) => ["person.card.", "cards.night."].flatMap((p) => [...c.store.metaWithPrefix(p)].filter(([, v]) => v.includes(print) || v.includes(h.why as string)).map(([k]) => k)));
      expect(kept()).not.toEqual([]);
      const records = using((c) => [...c.store.metaWithPrefix("person.card."), ...c.store.metaWithPrefix("cards.night.")]);
      const was = using((c) => quietPeople(c.store).has(h.id));
      await erase(h);
      expect(kept()).toEqual([]);
      expect(using((c) => quietPeople(c.store).has(h.id))).toBe(was);
      // A record from before this rule is cleaned the next night, and says the same of them.
      using((c) => records.forEach(([k, v]) => c.store.setMeta(k, v)));
      expect(kept()).not.toEqual([]);
      nextDay();
      await night(() => ({ people: [] }));
      expect(kept()).toEqual([]);
      expect(using((c) => quietPeople(c.store).has(h.id))).toBe(was);
    });
  }

  test("after a parting a night has read, a death told and erased is written down too", async () => {
    const h = await readAs(await at("Wennick and I broke up.", "partner"), "over");
    const why = await remember(DEATH);
    clock += 60_000;
    await erase({ ...h, why });
    for (let i = 0; i < 2; i++) {
      await night(() => one(h.id, { ended: "over", endedFrom: [h.why as string] }));
      expect(using((c) => quietPeople(c.store).get(h.id)?.state)).toBe("waiting");
      expect(card(h.id)).toBeNull();
      nextDay();
    }
    expect(await command("person-cards-show")).toContain(`unhide ${h.id} --not-a-loss`);
  });

  test("a plain death read as \"over\": one night isn't enough, and shows nothing", async () => {
    const h = await at(DEATH);
    await night(() => one(h.id, { ended: "over", endedFrom: [h.why as string] }));
    expect(card(h.id)).toBeNull();
    expect(await command("person-cards-show")).toContain("another has to agree");
    nextDay();
    // The next one reads it as it is.
    await night(() => one(h.id, { ended: "died", endedFrom: [h.why as string] }));
    expect(using((c) => quietPeople(c.store).get(h.id)?.state)).toBe("died");
  });

  test("the command in the list works pasted as it stands, for a name a shell would trip on", async () => {
    switchOn();
    const id = person("O'Dell (from the lock)");
    const src = await remember("My friend O'Dell (from the lock) keeps geese by the canal.");
    await remember("O'Dell (from the lock) whistles on the stairs.");
    using((c) => c.store.linkSubjects([{ memoryId: src, subjectId: id }], "write"));
    await night(() => one(id, { relation: "friend", relationFrom: [src], facts: [{ text: "Keeps geese by the canal.", from: [src] }] }));
    nextDay();
    await remember("O'Dell (from the lock) died on Tuesday.");
    const line = liftFrom(await command("person-cards-show"));
    expect(line.slice(0, 3)).toEqual(["unhide", id, "--not-a-loss"]);
    await command("person-cards-show", ...line);
    expect(using((c) => quietPeople(c.store).has(id))).toBe(false);
  });

  test("a second telling, after the news of them: that news is too old to bring them back", async () => {
    const h = await readAs(await at(DEATH), "died");
    const rang = await remember("Wennick rang from the ferry this morning.");
    clock += 60_000;
    await remember("Wennick's funeral is on Friday; he died in his sleep.");
    expect((await night(() => one(h.id, { ended: "no", endedFrom: [rang] }))).refused.join()).toContain("still held");
    expect(card(h.id)?.over ?? true).toBe(true);
  });

  test("lifted by the owner, and a later loss holds them again; the first is not asked about twice", async () => {
    const h = await readAs(await at(DEATH), "died");
    await lift("Wennick");
    nextDay();
    await night(answerFor(h));
    expect(card(h.id)?.over).toBe(false);
    nextDay();
    const again = await remember("Wennick died last night, at the ward.");
    expect(card(h.id)).toBeNull();
    const n = await night(() => one(h.id, {}));
    const block = n.read.slice(n.read.indexOf("MAY HAVE DIED"), n.read.indexOf("Facts on the card"));
    expect([block.includes(again), block.includes(h.why as string)]).toEqual([true, false]);
  });

  test("a death told before there was any card, that no night was shown: the new card waits", async () => {
    switchOn();
    await remember("Wennick was in the ward again.");
    clock += 60_000;
    await remember("He died at four in the afternoon, with the window open.");
    nextDay();
    const id = person("Wennick");
    const src = await remember("My son Wennick keeps geese by the canal.");
    await remember("Wennick whistles on the stairs.");
    await night(() => one(id, { relation: "child", relationFrom: [src], facts: [{ text: "Keeps geese by the canal.", from: [src] }] }));
    expect(card(id)).toBeNull();
  });

  test("sixty newer confidences: what holds them is still first in the list, whole, and a no without it holds", async () => {
    const h = await at(SECRET);
    for (let i = 0; i < 64; i++) {
      clock += 60_000;
      await remember(`Don't tell anyone, but Halvard hid ${["a lamp", "two oars", "the ledger", "his boots"][i % 4] as string} behind the ${["mill", "weir", "lock", "kiosk"][(i >> 2) % 4] as string}, for the ${String(i + 1)}th time, and laughed about it all the way home.`);
    }
    const n = await night(() => one(h.id, { ended: "no" }));
    const list = n.read.split("\n").filter((l) => l.startsWith("- "));
    expect(list[0]).toContain(h.why as string);
    expect(n.read).toMatch(/older, not listed/u);
    expect(n.read).toContain(`${h.why as string} | told in confidence: see above`);
    expect(card(h.id)).toBeNull();
    await night(() => one(h.id, { ended: "died", endedFrom: [h.why as string] }));
    const said = await command("person-cards-show");
    expect(said).toContain("told in confidence");
    expect(said).not.toContain("changed or deleted");
    expect(card(h.id)).toBeNull();
    // Nor after another night, with the confidence off the end of its list.
    nextDay();
    await night(() => ({ people: [] }));
    expect(await command("person-cards-show")).not.toContain("changed or deleted");
    expect(card(h.id)).toBeNull();
  });

  test("held and nothing new: asked three nights running, then about once a week, with what was told since shown again", async () => {
    const h = await at("Wennick killed it at the recital.");
    await command("remove", "--confirm", "--", h.why as string);
    using((c) => c.store.setMeta(`person.card.${h.id}`, (c.store.getMeta(`person.card.${h.id}`) as string).replace(/"heldAt":\d+/u, `"heldAt":${String(clock)}`)));
    clock += 60_000;
    const rang = await remember("Wennick rang from the ferry this evening.");
    const asked: number[] = [];
    for (let day = 0; day < 20; day++) {
      const n = await night(() => one(h.id, {}));
      if (n.read.includes(h.id)) {
        asked.push(day);
        expect(n.read).toContain(rang);
      }
      nextDay();
    }
    expect(asked).toEqual([0, 1, 2, 9, 16]);
    nextDay();
    nextDay();
    nextDay();
    // A night's no is asked about again the next one, not a week on.
    for (const back of [false, true]) {
      expect((await night(() => one(h.id, { ended: "no", endedFrom: [rang] }))).read).toContain(h.id);
      expect(card(h.id)?.over === false).toBe(back);
      nextDay();
    }
  });

  test("more than a night is shown: a no for some leaves the rest holding", async () => {
    const h = await at("Wennick killed it at the recital.");
    const told = [h.why as string];
    for (let i = 0; i < 9; i++) {
      clock += 60_000;
      told.push(await remember(`Wennick killed the engine near the ${["mill", "weir", "lock", "kiosk", "pier", "barn", "ford", "gate", "well"][i] as string}.`));
    }
    const shown = (n: Night): string[] => told.filter((x) => n.read.slice(n.read.indexOf("MAY HAVE DIED"), n.read.indexOf("Facts on the card")).includes(x));
    const first = await night((read) => one(h.id, { ended: "no", endedFrom: told.filter((x) => read.includes(x)).slice(-8) }));
    expect(shown(first).length).toBe(8);
    expect(card(h.id)).toBeNull();
    nextDay();
    const second = await night(() => one(h.id, { ended: "no", endedFrom: told }));
    expect(shown(second).length).toBe(2);
    expect(card(h.id)?.over).toBe(false);
  });
});

describe("whose, in a fact", () => {
  test("ordinary facts are not taken for the first person", async () => {
    switchOn();
    const wen = person("Wennick");
    const a = await remember("Wennick works at the salt mine and sings in the evenings.");
    const facts = ["Works at the salt mine.", "Sang in My Fair Lady once.", "Moved to the US as a child.", "Named after King George I in jest.", "Signs letters 'my dear old friend'.", "Took vitamin C and I as a joke."];
    for (const text of facts) {
      nextDay();
      const n = await night(() => one(wen, { facts: [{ text, from: [a] }] }));
      expect([text, n.refused.filter((x) => x.includes("say whose"))]).toEqual([text, []]);
      await remember(`Wennick came by with ${String(facts.indexOf(text) + 3)} loaves and a new story about the ferry.`);
      await remember(`Wennick mended lamp number ${String(facts.indexOf(text) + 3)} in the hall.`);
    }
  });
  test("\"my\" and \"I\" are refused with why, and read again another night; a quote of their own words is not", async () => {
    switchOn();
    const wen = person("Wennick");
    const a = await remember("Wennick is my sister's boy.");
    const b = await remember("Wennick calls the kettle my old enemy.");
    const n = await night(() => one(wen, { facts: [{ text: "My sister's boy.", from: [a] }, { text: "I taught him to swim.", from: [a] }, { text: 'Calls the kettle "my old enemy".', from: [b] }] }));
    expect(texts(wen)).toEqual(['Calls the kettle "my old enemy".']);
    expect(n.refused.filter((x) => x.includes("say whose")).length).toBe(2);
    nextDay();
    const again = await night(() => one(wen, { facts: [{ text: "Tove's sister's son.", from: [a] }] }));
    expect(usable(again.read)).toContain("Wennick is my sister's boy.");
    expect(texts(wen)).toContain("Tove's sister's son.");
  });
});

describe("a later request that says only that (decision 13)", () => {
  /** Day one: a talk about Wennick, another about Pell. Day two: nothing. */
  async function two(): Promise<{ wen: string; pell: string }> {
    switchOn();
    const wen = person("Wennick");
    const pell = person("Pell");
    const cello = await remember("Wennick sold the cello to pay the vet.", { in: "s-one" });
    await remember("Wennick has a red bicycle.", { in: "s-one" });
    nextDay();
    nextDay();
    nextDay();
    nextDay();
    const kite = await remember("Pell is afraid of kites.", { in: "s-two" });
    await remember("Pell works at the harbour school.", { in: "s-two" });
    await night(() => ({ people: [{ id: wen, kind: "person", facts: [{ text: "Sold the cello to pay the vet.", from: [cello] }] }, { id: pell, kind: "person", facts: [{ text: "Afraid of kites.", from: [kite] }], best: [kite] }] }));
    expect([texts(wen).length, texts(pell).length]).toEqual([1, 1]);
    nextDay();
    return { wen, pell };
  }
  const STAY: readonly string[] = ["Tove asked me not to repeat what she told me yesterday.", "Could that stay put, please?", "I'd hate for that to get around.", "That one goes in the vault.", "Not a soul should hear that from you.", "What I said last night stays with you."];
  for (const ask of STAY) {
    test(`"${ask}" takes off yesterday's, at once and until a night has read it; not the older talk's`, async () => {
      const { wen, pell } = await two();
      const id = await remember(ask, { in: "s-three" });
      expect(card(pell)).toBeNull();
      expect(texts(wen)).toEqual(["Sold the cello to pay the vet."]);
      // No news of anyone, and still they are asked, with the request in view.
      const n = await night(() => ({ people: [{ id: pell, kind: "person", keep: [] }] }));
      expect(n.read).toContain(ask);
      expect(n.read).toContain(`IN DOUBT: see ${id}`);
      expect(card(pell)).toBeNull();
      // It was let go only because nobody said keep: the next night is offered what it came from.
      nextDay();
      const next = await night(() => ({ people: [] }));
      expect(usable(next.read)).toContain("Pell is afraid of kites.");
      expect(next.read).toContain(`MAY BE WHAT ${id} MEANS`);
      expect(texts(wen)).toEqual(["Sold the cello to pay the vet."]);
    });
  }
  test("in the same talk, or the one before, and never one after", async () => {
    const { pell } = await two();
    await remember("The kettle needs a new lid.", { in: "s-three" });
    clock += 1000;
    const id = await remember("Keep that quiet, will you?", { in: "s-four" });
    // The one before is s-three: nothing on a card came from it.
    expect(texts(pell)).toEqual(["Afraid of kites."]);
    await remember("That stays between us.", { in: "s-two" });
    expect(card(pell)).toBeNull();
    expect(id.length).toBeGreaterThan(0);
  });
  test("read by the night and kept: back, and it stays", async () => {
    const { pell } = await two();
    await remember("Could that stay put, please?", { in: "s-three" });
    const on = using((c) => cardRecord(c.store, pell));
    await night(() => one(pell, { keep: [...on.facts, ...on.best.map((b) => b.id)] }));
    expect(texts(pell)).toEqual(["Afraid of kites."]);
    nextDay();
    await remember("Pell mended the gate.", { in: "s-five" });
    await night(() => one(pell, {}));
    expect(texts(pell)).toEqual(["Afraid of kites."]);
  });
  test("about one of them, it is theirs alone", async () => {
    const { wen, pell } = await two();
    const more = await remember("Wennick paints gates for a living.", { in: "s-two" });
    await night(() => one(wen, { facts: [{ text: "Paints gates for a living.", from: [more] }] }));
    nextDay();
    await remember("Please don't repeat what I told you yesterday about Pell.", { in: "s-three" });
    expect(card(pell)).toBeNull();
    expect(texts(wen).length).toBe(2);
  });
  test("of someone nobody asked about tonight, in words nobody thought of: still shown", async () => {
    const { wen } = await two();
    person("Ilse");
    const odd = await remember("The walls of this kitchen are thick, and Ilse stands outside them.", { in: "s-three" });
    await remember("Wennick came by with a bag of plums.", { in: "s-three" });
    const n = await night(() => one(wen, {}));
    expect(n.read.split("## Said lately")[1]?.split("## Wennick")[0]).toContain(odd);
  });
  test("in words nobody thought of: shown to the night as said lately, and what it calls a request holds that talk", async () => {
    const { wen, pell } = await two();
    const odd = await remember("The walls of this kitchen are thick, and so are we.", { in: "s-three" });
    await remember("Wennick came by with a bag of plums.", { in: "s-three" });
    expect(card(pell)?.facts.length).toBe(1);
    const n = await night(() => ({ people: [{ id: wen, kind: "person" }], requests: [odd] }));
    expect(n.read.split("## Said lately")[1]).toContain(odd);
    // Wennick's was told days before that talk; Pell's, not asked about tonight, in the session before it.
    expect(texts(wen).length).toBe(1);
    expect(card(pell)).toBeNull();
    // And until a night has looked at Pell's with it in view.
    nextDay();
    const kite = using((c) => cardRecord(c.store, pell).facts[0]) as string;
    const next = await night(() => one(pell, { keep: [kite] }));
    expect(next.read).toContain(`IN DOUBT: see ${odd}`);
    expect(texts(pell)).toEqual(["Afraid of kites."]);
  });
  test("only what was said lately can be named as one", async () => {
    const { wen, pell } = await two();
    const plums = await remember("Wennick came by with a bag of plums.", { in: "s-three" });
    await night(() => ({ people: [{ id: wen, kind: "person" }], requests: [plums] }));
    expect(card(pell)?.facts.length).toBe(1);
  });
  test("a first card isn't written from what a request may mean unless the request was read with it", async () => {
    switchOn();
    const pell = person("Pell");
    const kite = await remember("Pell is afraid of kites.", { in: "s-one" });
    await remember("Pell works at the harbour school.", { in: "s-one" });
    clock += 1000;
    const id = await remember("Keep all that quiet, please.", { in: "s-one" });
    const n = await night(() => one(pell, { facts: [{ text: "Afraid of kites.", from: [kite] }] }));
    expect(n.read).toContain(`MAY BE WHAT ${id} MEANS`);
    // It was read with it, so the night's word stands, and is written down.
    expect(texts(pell)).toEqual(["Afraid of kites."]);
    using((c) => expect(Object.values((JSON.parse([...c.store.metaWithPrefix("cards.night.").values()][0] ?? "{}") as { kept: Record<string, string[]> }).kept)).toEqual([[id]]));
  });
});

describe("the source changes", () => {
  async function written(): Promise<{ wen: string; src: string; fact: string }> {
    switchOn();
    const wen = person("Wennick");
    const src = await remember("Wennick works at the bakery.");
    await remember("Wennick has a red bicycle.");
    await night(() => one(wen, { facts: [{ text: "Works at the bakery.", from: [src] }] }));
    expect(texts(wen)).toEqual(["Works at the bakery."]);
    return { wen, src, fact: card(wen)?.facts[0]?.id as string };
  }
  test("corrected: the fact stops showing, and the night reads what replaced it", async () => {
    const { wen, src } = await written();
    nextDay();
    const now = await remember("Wennick works at the print shop, not the bakery.", { updates: src, how: "corrected" });
    expect(card(wen)).toBeNull();
    const n = await night(() => one(wen, { facts: [{ text: "Works at the print shop.", from: [now] }] }));
    expect(n.read).toContain("print shop");
    expect(texts(wen)).toEqual(["Works at the print shop."]);
  });
  test("deleted: the fact is held with it and can't be recalled; undone, both are back", async () => {
    const { wen, src, fact } = await written();
    await remove(src);
    expect(card(wen)).toBeNull();
    using((c) => expect(c.store.deniedIds()).toContain(fact));
    await remove(src, true);
    using((c) => expect(c.store.deniedIds()).not.toContain(fact));
    expect(texts(wen)).toEqual(["Works at the bakery."]);
  });
  test("deleted: the list of what waits to be erased names the memory, not the fact; one deleted on its own is there without its words", async () => {
    const { wen, src } = await written();
    const fact = card(wen)?.facts[0]?.id as string;
    const text = card(wen)?.facts[0]?.text as string;
    const listed = async (): Promise<{ total: number; items: { id: string; title: string }[] }> => {
      const c = open();
      try {
        const s = new McpServer({ counterpart: c, session: "s-chat", scope: SCOPE, registryDir: dir, env: {} });
        return (await s.call("recall", { session: "s-chat", handle: "deleted" })).structuredContent as unknown as { total: number; items: { id: string; title: string }[] };
      } finally {
        c.close();
      }
    };
    await remove(src);
    expect((await listed()).items.map((i) => i.id)).toEqual([src]);
    await remove(src, true);
    expect(card(wen)?.facts.length).toBe(1);
    await remove(fact);
    const own = await listed();
    expect(own.items.map((i) => i.id)).toEqual([fact]);
    expect(JSON.stringify(own)).not.toContain(text);
  });
  test("corrected and then deleted: the fact already off the card is hidden too", async () => {
    const { src, fact } = await written();
    await remember("Wennick works at the print shop.", { updates: src, how: "corrected" });
    using((c) => expect(c.store.row(fact)?.archived).toBe(1));
    await remove(src);
    using((c) => expect(c.store.deniedIds()).toContain(fact));
  });
  test("a dream that joins the source to its near-copy leaves the fact standing; correcting the joined one doesn't", async () => {
    const { wen, src } = await written();
    nextDay();
    const copy = await remember("Wennick works at the bakery on the corner.");
    let refused = "";
    await night(null, {
      dream: async (call) => {
        const dream = String((await call("dream", { phase: "begin" }))["dream"]);
        refused = JSON.stringify((await call("dream", { phase: "propose", dream, changes: [{ action: "merge", ids: [src, copy], text: "Wennick works at the bakery on the corner." }] }))["refused"] ?? []);
      },
    });
    expect(refused).toBe("[]");
    const head = using((c) => c.store.row(src)?.superseded_by ?? c.store.contradictionsOf([src]).get(src)?.[0]?.holds ?? "");
    expect(head).not.toBe("");
    expect(texts(wen)).toEqual(["Works at the bakery."]);
    nextDay();
    await remember("Wennick works at the print shop now.", { updates: head, how: "changed" });
    expect(card(wen)).toBeNull();
  });
  test("its joined copy deleted: the fact goes too", async () => {
    const { wen, src, fact } = await written();
    const copy = await remember("Wennick works at the bakery on the corner.");
    using((c) => c.store.supersedeInto(src, copy, "dream-merge"));
    expect(texts(wen)).toEqual(["Works at the bakery."]);
    await remove(copy);
    expect(card(wen)).toBeNull();
    using((c) => expect(c.store.deniedIds()).toContain(fact));
    await remove(copy, true);
    expect(texts(wen)).toEqual(["Works at the bakery."]);
  });
  test("a change that leaves its words alone leaves the fact standing; reworded, it goes", async () => {
    const { wen, src } = await written();
    using((c) => c.store.revise(src, { meta: { ...(JSON.parse(c.store.row(src)?.meta ?? "{}") as Record<string, unknown>), unresolved: false }, reason: "closed" }));
    expect(texts(wen)).toEqual(["Works at the bakery."]);
    using((c) => c.store.revise(src, { body: "Wennick works at the print shop.", reason: "reworded" }));
    expect(card(wen)).toBeNull();
  });
  test("removed at the console: the fact is hidden too", async () => {
    const { wen, src, fact } = await written();
    const io = { out: (): void => {}, err: (): void => {}, prompt: async (): Promise<string> => src };
    expect(await cliRun(["remove", "--dir", dir, "--confirm", "--", src], { io, env: {} })).toBe(0);
    expect(card(wen)).toBeNull();
    using((c) => expect(c.store.deniedIds()).toContain(fact));
  });
  test("a dream can't merge or fold a card fact, and a fold over its source leaves the fact standing", async () => {
    const { wen, src, fact } = await written();
    nextDay();
    const later = [await remember("Wennick works at the bakery on the corner."), await remember("Wennick lights the bakery ovens at four.")];
    const refused: string[] = [];
    await night(null, {
      dream: async (call) => {
        const dream = String((await call("dream", { phase: "begin" }))["dream"]);
        const other = later[0] as string;
        for (const change of [
          { action: "merge", ids: [fact, src], text: "Wennick works at the bakery." },
          { action: "gist", fold: true, sources: [fact, ...later], title: "Wennick's place", text: "Wennick's days turn on the bakery, the corner and the ovens." },
          { action: "gist", sources: [fact, other], text: "Wennick belongs at the bakery." },
          { action: "gist", fold: true, sources: [src, ...later], title: "Wennick's place", text: "Wennick's days turn on the bakery, the corner and the ovens." },
        ]) {
          const out = await call("dream", { phase: "propose", dream, changes: [change] });
          refused.push(JSON.stringify(out["refused"] ?? []));
        }
      },
    });
    for (const r of refused.slice(0, 3)) expect(r).toContain(fact);
    // The fold over the source itself goes through.
    expect(refused[3]).toBe("[]");
    // And the fold is never read for a card, nor taken as a fact's source.
    const fold = using((c) => c.store.list({ type: "memory", source: "dreamed", archived: false }).filter((id) => !isCardFact(c.store.row(id))))[0] as string;
    using((c) => expect(c.store.row(fold)?.body).toContain("ovens"));
    nextDay();
    await remember("Wennick mended the fence.");
    const n = await night(() => one(wen, { facts: [{ text: "Keeps early hours.", from: [fold] }] }));
    expect(n.read).not.toContain(fold);
    expect(n.refused.some((r) => r.includes("cite only"))).toBe(true);
    expect(texts(wen)).toEqual(["Works at the bakery."]);
    using((c) => {
      expect(c.store.row(fact)?.archived).toBe(0);
      expect(isCardFact(c.store.row(fact))).toBe(true);
    });
  });
});

test("a fact in its source's own words isn't merged away as a copy", async () => {
  switchOn();
  const wen = person("Wennick");
  const text = "Wennick is allergic to walnuts and carries tablets for it in his coat.";
  const src = await remember(text);
  await remember("Wennick has a red bicycle.");
  await night(() => one(wen, { facts: [{ text, from: [src] }] }));
  const fact = card(wen)?.facts[0]?.id as string;
  for (let i = 0; i < 3; i += 1) {
    nextDay();
    const c = open();
    await c.sessionEnd({ date: new Date(clock).toISOString().slice(0, 10) });
    c.close();
  }
  using((c) => expect([src, fact].map((id) => c.store.row(id)?.archived)).toEqual([0, 0]));
  expect(texts(wen)).toEqual([text]);
});

describe("who gets a card", () => {
  test("an invented character gets none, and isn't asked about again the next night", async () => {
    switchOn();
    const hero = person("Captain Brill");
    const a = await remember("Captain Brill lost his ship in chapter four of my novel.");
    await remember("Captain Brill is afraid of whales.");
    await night(() => ({ people: [{ id: hero, kind: "no", facts: [{ text: "Afraid of whales.", from: [a] }], best: [a] }] }));
    expect(card(hero)).toBeNull();
    expect(using((c) => cardRecord(c.store, hero))).toMatchObject({ who: "no", facts: [], best: [] });
    nextDay();
    await remember("Captain Brill gets a new parrot.");
    const n = await night(() => ({ people: [] }));
    expect(n.read).not.toContain(hero);
  });
  test("someone in the counterpart's own life gets a card, and isn't called the owner's family", async () => {
    switchOn();
    const ilse = person("Ilse");
    const a = await remember("My sister Ilse called; she is learning to weld.", { saidBy: "self", about: "me" });
    await remember("Ilse and I grew up above the ferry office.", { saidBy: "self", about: "me" });
    const n = await night(() => one(ilse, { relation: "sibling", relationFrom: [a], facts: [{ text: "Learning to weld.", from: [a] }], best: [a] }));
    expect(n.read).toContain("My sister Ilse called");
    expect(n.asks.at(-1)?.prompt).toContain("Your own life counts as much as Tove's");
    expect(card(ilse)).toMatchObject({ kind: "person", role: null, facts: [{ text: "Learning to weld.", saidBy: "self" }], best: [{ id: a }] });
  });
  test("someone in a story the two of them talk about gets none: the night is shown the words that say it is a story, and told to judge by them", async () => {
    switchOn();
    const oskar = person("Oskar");
    const a = await remember("In the story we are making up, Oskar has a sister who welds.", { saidBy: "self", about: "us" });
    await remember("Oskar dies in the second act; Tove wants him back.", { saidBy: "self", about: "us" });
    const n = await night(() => ({ people: [{ id: oskar, kind: "no", facts: [{ text: "Has a sister who welds.", from: [a] }], best: [a] }] }));
    expect(n.read).toContain("In the story we are making up");
    expect(n.asks.at(-1)?.prompt).toContain("a story, a game or a test that is being talked about");
    expect(card(oskar)).toBeNull();
  });
  test("another surname in the title alone is somebody else too", async () => {
    switchOn();
    const wen = person("Wennick");
    await remember("Wennick has a red bicycle.");
    await remember("Wennick mended the fence.");
    const other = await remember("Wennick took the regatta again, by a length.", { title: "Wennick Aldermoor wins" });
    const n = await night(() => one(wen, { best: [other] }));
    expect(n.read).not.toContain("Aldermoor");
    expect(card(wen)).toBeNull();
  });
  test("the counterpart itself gets none, whatever is answered", async () => {
    switchOn();
    using((c) => c.revisePage("## Core\n\nI'm Corin, and I say what I do not know.", { reason: "first", by: "owner" }));
    const me = person("Corin");
    const a = await remember("Corin likes long questions.");
    await remember("Corin was slow this morning.");
    const n = await night(() => one(me, { facts: [{ text: "Likes long questions.", from: [a] }] }));
    expect(n.read).not.toContain(me);
    expect(card(me)).toBeNull();
  });
  test("each night keeps what the best memories and relations were before it", async () => {
    switchOn();
    const wen = person("Wennick");
    const a = await remember("My brother Wennick swam in the cold lake at dawn.");
    const b = await remember("Wennick taught me to skate.");
    await night(() => one(wen, { relation: "sibling", relationFrom: [a], best: [a] }));
    nextDay();
    await remember("Wennick mended the fence.");
    await night(() => one(wen, { best: [a, b] }));
    const row = using((c) => JSON.parse(c.store.getMeta("cards.night.nrn_cards2") ?? "{}") as { before: Record<string, { who: string; role: { is: string }; best: { id: string }[]; facts: string[] }> });
    expect(row.before[wen]).toMatchObject({ who: "person", role: { is: "sibling" }, best: [{ id: a }], facts: [] });
    const first = using((c) => JSON.parse(c.store.getMeta("cards.night.nrn_cards1") ?? "{}") as { before: Record<string, unknown> });
    expect(first.before[wen]).toMatchObject({ who: null, role: null, best: [] });
  });
  test("a kind nobody said is no card", async () => {
    switchOn();
    const wen = person("Wennick");
    const a = await remember("Wennick is allergic to walnuts.");
    await remember("Wennick has a red bicycle.");
    await night(() => ({ people: [{ id: wen, facts: [{ text: "Allergic to walnuts.", from: [a] }] }] }));
    expect(card(wen)).toBeNull();
  });
  test("two people sharing a first name: a memory about the other one is not offered or taken", async () => {
    switchOn();
    const wen = person("Wennick");
    const mine = await remember("Wennick is allergic to walnuts.");
    await remember("Wennick has a red bicycle.");
    const other = await remember("Wennick Aldermoor won the regatta again, says the paper.");
    const n = await night(() => one(wen, { facts: [{ text: "Won the regatta.", from: [other] }, { text: "Allergic to walnuts.", from: [mine] }], best: [other] }));
    expect(n.read).not.toContain("regatta");
    expect(texts(wen)).toEqual(["Allergic to walnuts."]);
    expect(card(wen)?.best).toEqual([]);
  });
  test("a relation nobody stated stays empty, though it is sent; a guess doesn't state one", async () => {
    switchOn();
    const wen = person("Wennick");
    const a = await remember("Wennick picks up the children on Mondays.");
    const g = await remember("Wennick may be her brother.", { saidBy: "inferred" });
    const n = await night(() => one(wen, { relation: "sibling", relationFrom: [a, g], facts: [{ text: "Picks up the children on Mondays.", from: [a] }] }));
    expect(n.refused.some((r) => r.includes("relation left empty"))).toBe(true);
    expect(card(wen)).toMatchObject({ role: null, facts: [{ text: "Picks up the children on Mondays." }] });
  });
});

test("the owner's own card: the same rules, and the self page isn't touched or repeated", async () => {
  switchOn();
  using((c) => expect(c.revisePage("## Core\n\nI say what I do not know.\n\n## Us\n\nTove swims in the canal every morning.", { reason: "first", by: "owner" }).written).toBe(true));
  const tea = await remember("I drink my tea without milk.", { about: "owner" });
  const swim = await remember("I swim in the canal every morning.", { about: "owner" });
  const guess = await remember("Tove seems tired in winter.", { about: "owner", saidBy: "inferred" });
  const page = using((c) => c.self.page());
  const n = await night(() => one(OWNER_CARD_ID, { facts: [{ text: "Drinks tea without milk.", from: [tea] }, { text: "Swims in the canal every morning.", from: [swim] }, { text: "Tired in winter.", from: [guess] }] }));
  expect(n.refused.some((r) => r.includes("already says it"))).toBe(true);
  const got = card(OWNER_CARD_ID);
  expect(got?.role).toBeNull();
  expect(Object.fromEntries((got?.facts ?? []).map((f) => [f.text, f.saidBy]))).toEqual({ "Drinks tea without milk.": "owner", "Tired in winter.": "inferred" });
  expect(using((c) => c.self.page())).toEqual(page);
});

test("the owner's confidences stay off the owner's card, marked as about them or not", async () => {
  switchOn();
  person("Pell");
  await remember("I'm leaving the firm in spring, and I don't want to tell Pell.");
  const plain = await remember("I am leaving the firm this spring.", { about: "owner" });
  const tea = await remember("I drink my tea without milk.", { about: "owner" });
  await remember("I walk to the harbour on Sundays.", { about: "owner" });
  const n = await night(() => one(OWNER_CARD_ID, { facts: [{ text: "Leaving the firm in spring.", from: [plain] }, { text: "Leaving the firm.", from: [tea] }, { text: "Drinks tea without milk.", from: [tea] }], best: [plain] }));
  expect(usable(n.read)).not.toContain("leaving the firm");
  expect(texts(OWNER_CARD_ID)).toEqual(["Drinks tea without milk."]);
  expect(card(OWNER_CARD_ID)?.best).toEqual([]);
});

test("someone met the ordinary way: a card born at night, then written on", async () => {
  switchOn();
  const said = await remember("Took the spare seedlings round to Mrs. Tamsley, our neighbour, before lunch.");
  await remember("The blue teapot is Mrs. Tamsley's, on loan till May.");
  nextDay();
  const ear = await remember("Mrs. Tamsley is hard of hearing on the left side.");
  const c = open();
  await c.sessionEnd({ date: new Date(clock).toISOString().slice(0, 10) });
  const born = c.schemas.entities().find((e) => e.name === "Mrs. Tamsley")?.id ?? "";
  c.close();
  expect(born).not.toBe("");
  const n = await night(() => one(born, { relation: "neighbour", relationFrom: [said], facts: [{ text: "Hard of hearing on the left side.", from: [ear] }] }));
  expect(n.refused).toEqual([]);
  expect(card(born)).toMatchObject({ role: "neighbour", facts: [{ text: "Hard of hearing on the left side.", saidBy: "owner" }] });
});

test("an answer that can't be read says so and can be sent again; what the limit kept off is read again", async () => {
  switchOn();
  const wen = person("Wennick");
  const ids: string[] = [];
  for (const t of ["walnuts", "cycling", "harbours", "cellos", "gardening", "chess", "bread"]) ids.push(await remember(`Wennick cares a lot about ${t}.`));
  const first = await night(() => ({ people: JSON.stringify([{ id: wen, kind: "person" }]) }));
  expect(first.read).toContain("walnuts");
  expect(using((c) => cardRecord(c.store, wen).read)).toEqual([]);
  await night((read) => one(wen, { facts: ids.map((id) => ({ text: String(/a lot about (\w+)/u.exec(read.slice(read.indexOf(id)))?.[1]), from: [id] })) }));
  expect(using((c) => [...cardRecord(c.store, wen).read].sort())).toEqual(ids.slice(0, 6).sort());
});

test("one answer a night, and unread memories come next: a night with nothing new asks nobody", async () => {
  switchOn();
  const wen = person("Wennick");
  await remember("Wennick is allergic to walnuts.");
  await remember("Wennick has a red bicycle.");
  await night(() => one(wen, { facts: [] }));
  nextDay();
  const quiet = await night(() => ({ people: [] }));
  expect(quiet.acts).not.toContain("cards");
  await remember("Wennick mended the fence.");
  const n = await night(() => ({ people: [] }));
  expect(usable(n.read)).toContain("fence");
});

describe("off, as it comes", () => {
  test("no cards child, nothing written, the other children's prompts and the row's limit the same", async () => {
    const wen = person("Wennick");
    await remember("Wennick is allergic to walnuts.");
    await remember("Wennick has a red bicycle.");
    using((c) => expect(cardsWriting(c.store)).toBe("off"));
    const off = await night(() => one(wen, {}));
    expect(off.acts).not.toContain("cards");
    expect(off.children).not.toContain("cards");
    using((c) => {
      expect([...c.store.metaWithPrefix("person.").keys(), ...c.store.metaWithPrefix("cards.").keys()]).toEqual([]);
      expect(c.store.list({ type: "memory", source: "dreamed" })).toEqual([]);
    });
    expect(nightRowTimeoutMs({}, "night", true)).toBeGreaterThan(nightRowTimeoutMs({}, "night"));
  });
  test("the same store, on and off: every prompt before the cards child is the same, and so is every other session's tool list", async () => {
    const wen = person("Wennick");
    await remember("Wennick is allergic to walnuts.");
    await remember("Wennick has a red bicycle.");
    const first = dir;
    const { cpSync } = await import("node:fs");
    cpSync(first, join(root, "copy"), { recursive: true });
    const off = await night(null);
    dir = join(root, "copy");
    runs -= 1;
    switchOn();
    const on = await night(null);
    expect(on.acts.at(-1)).toBe("cards");
    expect(on.asks.slice(0, -1).map((a) => a.prompt)).toEqual(off.asks.map((a) => a.prompt));
    const list = async (child: string | null): Promise<string> => {
      const c = open();
      try {
        const s = new McpServer({ counterpart: c, session: "s", scope: SCOPE, registryDir: dir, env: child === null ? {} : { COUNTERPARTS_NIGHT_CHILD: child } });
        return JSON.stringify(await s.handle({ jsonrpc: "2.0", id: 1, method: "tools/list" }));
      } finally {
        c.close();
      }
    };
    const usual = await list(null);
    expect(usual).not.toContain("relationFrom");
    expect(await list("cards")).toContain("relationFrom");
    expect(wen.length).toBeGreaterThan(0);
  });
  test("the cards phase is the night's cards child's alone", async () => {
    switchOn();
    const c = open();
    try {
      const s = new McpServer({ counterpart: c, session: "s", scope: SCOPE, registryDir: dir, env: {} });
      expect((await s.call("dream", { phase: "cards", session: "s" })).isError).toBe(true);
    } finally {
      c.close();
    }
  });
  test("counterparts dream --cards on|off", async () => {
    const said: string[] = [];
    const io = { out: (l: string): void => void said.push(l), err: (l: string): void => void said.push(l) };
    using(() => undefined);
    const cli = (...a: string[]): Promise<number> => cliRun(["dream", "--dir", dir, ...a], { io, env: {} });
    expect(await cli("--cards", "on")).toBe(0);
    using((c) => expect(cardsWriting(c.store)).toBe("on"));
    expect(await cli("--cards", "maybe")).not.toBe(0);
    expect(await cli("--cards", "off")).toBe(0);
    using((c) => expect(cardsWriting(c.store)).toBe("off"));
    expect(said.join("\n")).toContain("Person cards: on");
  });
});
