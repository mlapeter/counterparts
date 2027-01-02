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
import { eraseCardFacts, sweepHeldRemovals } from "../src/adapters/cli/removal.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { Counterpart } from "../src/core/counterpart.js";
import type { Seat, SeatAct, SeatAsk } from "../src/core/counterpart.js";
import { CARDS_TUNABLES, cardsNightLines } from "../src/core/dream/index.js";
import { openDb } from "../src/core/store/db.js";
import { OWNER_CARD_ID, cardFactOf, cardRecord, cardsWriting, isCardFact, readPersonCard, setCardsWriting, topLine } from "../src/core/person-card.js";
import type { PersonCard } from "../src/core/person-card.js";
import { localDate } from "../src/core/time.js";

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
const ASKED = CARDS_TUNABLES.PEOPLE;
/** A night that asks about twelve, as one did on 2026-12-28: a room with that many in it is a crowded one. */
const askTwelve = (): void => void (CARDS_TUNABLES.PEOPLE = 12);
afterEach(() => {
  CARDS_TUNABLES.PEOPLE = ASKED;
  rmSync(root, { recursive: true, force: true });
});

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
          const done = await call("dream", { phase: "cards", ...answer(out.read) });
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
/** The console, as the owner types it. */
const console_ = async (...a: string[]): Promise<{ code: number; said: string }> => {
  const said: string[] = [];
  const io = { out: (l: string): void => void said.push(l), err: (l: string): void => void said.push(l) };
    return { code: await cliRun([a[0] as string, "--dir", dir, ...a.slice(1)], { io: { ...io, prompt: async () => a.at(-1) ?? "" }, env: {} }), said: said.join("\n") };
};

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

  test("three facts a night for one person, so others get theirs; only shown memories may be cited", async () => {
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
        { id: pell, kind: "person", facts: [{ text: "Works at the harbour school.", from: [p, "mem_nothing"] }] },
        { id: "sch_nobody", kind: "person", facts: [{ text: "Someone else.", from: [p] }] },
      ],
    }));
    expect(texts(wen).length).toBe(CARDS_TUNABLES.FACTS_EACH);
    // One wrong id beside a good one is only left off.
    expect(card(pell)?.facts.map((f) => f.text)).toEqual(["Works at the harbour school."]);
    expect(using((c) => cardFactOf(c.store.row(cardRecord(c.store, pell).facts[0] as string))?.sources)).toEqual([p]);
    expect(n.refused.filter((r) => r.includes("facts a night")).length).toBe(5);
    expect(n.refused.some((r) => r.startsWith("sch_nobody"))).toBe(true);
    expect(using((c) => cardsNightLines(c.store))).toContain("  Refused: 5 × 3 facts a night is the most for one person; 1 × not a person this ask showed");
    // Another person's memory isn't a source, though it was shown.
    nextDay();
    await remember("Pell bakes on Saturdays.");
    await remember("Wennick repaired the gate.");
    const later = await night(() => one(pell, { facts: [{ text: "Repairs gates.", from: [ids[0]] }] }));
    expect(later.refused.some((r) => r.includes("cite only"))).toBe(true);
    expect(card(pell)?.facts.length).toBe(1);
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

describe("what is said at the top of a card", () => {
  /** Wennick, the brother, with two facts and a best memory; the next day. */
  async function brother(): Promise<{ wen: string; bees: string }> {
    switchOn();
    const wen = person("Wennick");
    const a = await remember("My brother Wennick keeps bees behind the harbour.");
    const b = await remember("Wennick taught me to skate on the canal.");
    await night(() => one(wen, { relation: "sibling", relationFrom: [a], facts: [{ text: "Keeps bees behind the harbour.", from: [a] }, { text: "Teaches skating.", from: [b] }], best: [b] }));
    expect(texts(wen).length).toBe(2);
    nextDay();
    return { wen, bees: a };
  }
  const top = (id: string): string | null => topLine(card(id)?.signs ?? { out: "hidden", ending: null, confided: false }, "Tove");

  test("a death told: the card stays, with a line; the night is asked, says so, and the line is plain", async () => {
    const { wen } = await brother();
    const why = await remember("Wennick died last night.");
    expect(top(wen)).toBe(`May have died (${localDate(clock).slice(5)}): check before speaking of them as living.`);
    expect(texts(wen).length).toBe(2);
    expect(card(wen)?.notes.map((n) => n.id)).toEqual([why]);
    const n = await night(() => one(wen, {}));
    expect(n.read).toContain("MAY HAVE DIED: is it so?");
    expect(n.read).toContain(`- ${why} | ${localDate(clock)} | Wennick died last night.`);
    // Not answered: the line stays, and the note was read.
    expect(top(wen)).toStartWith("May have died");
    expect(card(wen)?.notes).toEqual([]);
    nextDay();
    const again = await remember("Wennick's funeral was small, and it rained.");
    expect((await night(() => one(wen, { ended: "died", endedFrom: [again] }))).refused).toEqual([]);
    expect(top(wen)).toBe("Has died.");
    expect(texts(wen).length).toBe(2);
    // Hidden by hand and back: it is still said.
    await console_("person-cards-show", "hide", "Wennick");
    expect((await console_("person-cards-show", "unhide", "Wennick")).said).toContain("At its top: Has died.");
    expect(top(wen)).toBe("Has died.");
  });

  test("somebody else's loss in a memory that names them is no line; the owner's own words are", async () => {
    switchOn();
    const wen = person("Wennick");
    const pell = person("Pell");
    const a = await remember("My son Wennick keeps bees behind the harbour.");
    await remember("Wennick has a red bicycle.");
    const b = await remember("Pell keeps the lighthouse on the point.");
    await remember("Pell rows out there on Sundays.");
    await night(() => ({ people: [{ id: wen, kind: "person", relation: "child", relationFrom: [a], facts: [{ text: "Keeps bees behind the harbour.", from: [a] }] }, { id: pell, kind: "person", facts: [{ text: "Keeps the lighthouse on the point.", from: [b] }] }] }));
    expect([card(wen)?.role, texts(pell).length]).toEqual(["child", 1]);
    nextDay();
    for (const t of ["Wennick, Pell and I read an old farm diary, where their children died of fever.", "The diary Wennick and Pell found says: my children died that winter, both on one night.", "Pell asked what happens to our talks if Tove has died."]) await remember(t, { saidBy: "self" });
    await remember("Wennick read us how the farmer buried his own son.");
    expect([top(wen), top(pell)]).toEqual([null, null]);
    await remember("My son died in the night.");
    expect([top(wen)?.startsWith("May have died"), top(pell)]).toEqual([true, null]);
  });

  test("a wrong guess: the night says no, or unhide does, and the line is gone for good", async () => {
    const { wen } = await brother();
    await remember("Wennick died on stage again, the critics loved it.");
    expect(top(wen)).toStartWith("May have died");
    await night(() => one(wen, { ended: "no" }));
    expect(top(wen)).toBe(null);
    nextDay();
    await remember("Then Wennick died again in the second act, beautifully.");
    expect(top(wen)).toStartWith("May have died");
    expect((await console_("person-cards-show")).said).toContain("May have died");
    expect((await console_("person-cards-show", "unhide", "Wennick")).code).toBe(0);
    expect(top(wen)).toBe(null);
    await night(() => ({ people: [] }));
    expect(top(wen)).toBe(null);
  });

  test("a mark an older build left for a loose word says nothing, and an AI's sessions die without a line", async () => {
    const { wen } = await brother();
    const passed = await remember("The boiler inspection passed, and Wennick was pleased.");
    const mark = (over: object, id: string): void => using((c) => c.store.setMeta(`person.card.${id}`, JSON.stringify({ ...cardRecord(c.store, id), over })));
    mark({ how: "died", sure: false, at: { [passed]: using((c) => c.store.row(passed)?.content_hash) } }, wen);
    expect(top(wen)).toBe(null);
    mark({ how: "held", sure: false, at: {}, gone: true }, wen);
    expect([top(wen), texts(wen).length]).toEqual([null, 2]);
    const quill = person("Quill");
    const a = await remember("Quill sorts buttons by colour for fun.");
    await remember("Quill keeps a list of odd street names.");
    await night(() => one(quill, { kind: "ai", facts: [{ text: "Sorts buttons by colour for fun.", from: [a] }] }));
    nextDay();
    await remember("Quill died halfway through the migration, so I started it again.");
    expect(top(quill)).toBe(null);
  });

  test("parted: a line, then a plain one, and a partner is a former one", async () => {
    switchOn();
    const wen = person("Wennick");
    const a = await remember("My partner Wennick keeps bees behind the harbour.");
    await remember("Wennick has a red bicycle.");
    await night(() => one(wen, { relation: "partner", relationFrom: [a], facts: [{ text: "Keeps bees behind the harbour.", from: [a] }] }));
    nextDay();
    await remember("Wennick and I broke up.");
    expect(top(wen)).toBe(`You may have parted ways (${localDate(clock).slice(5)}).`);
    await night(() => one(wen, { ended: "over" }));
    expect([top(wen), card(wen)?.role]).toEqual(["You have parted ways.", "former-partner"]);
  });

  test("asked not to bring them up: a line, till the owner speaks of them again; by hand, no card at all", async () => {
    const { wen } = await brother();
    await remember("Please don't bring Wennick up again.");
    expect(top(wen)).toBe("Tove asked not to bring them up.");
    await night(() => ({ people: [] }));
    expect(top(wen)).toBe("Tove asked not to bring them up.");
    clock += 60_000;
    await remember("You can mention Wennick again.");
    expect(top(wen)).toBe(null);
    // An ask is no confidence, however it is put.
    for (const t of ["Please don't bring Wennick up with me again.", "I don't want you to mention Wennick again."]) {
      clock += 60_000;
      await remember(t);
      expect([t, top(wen)]).toEqual([t, "Tove asked not to bring them up."]);
      clock += 60_000;
      await remember(`You can mention Wennick again, after ${String(t.length)} days of quiet.`);
      expect(top(wen)).toBe(null);
    }
    // In words the code doesn't know, the night says it.
    clock += 60_000;
    const odd = await remember("Wennick's name is a closed door in this house.");
    await night(() => one(wen, { leaveOut: odd }));
    expect(top(wen)).toBe("Tove asked not to bring them up.");
    expect((await console_("person-cards-show", "hide", "Wennick")).code).toBe(0);
    expect(card(wen)).toBeNull();
    expect((await console_("person-cards-show")).said).toContain("hidden.");
    expect((await console_("person-cards-show", "unhide", "Wennick")).code).toBe(0);
    expect([texts(wen).length, top(wen)]).toEqual([2, null]);
  });

  test("a night's record has what 0.4.13 reads of it, or going back there stops its cards", async () => {
    const { wen } = await brother();
    const kept = using((c) => [...c.store.metaWithPrefix("cards.night.").values()].map((v) => JSON.parse(v) as Record<string, Record<string, unknown>>));
    expect(kept.length).toBe(1);
    expect(kept[0]).toMatchObject({ kept: {}, dropped: {}, before: { [wen]: { doubt: [], why: {} } }, after: { [wen]: { doubt: [], why: {} } } });
  });

  test("a night's own reading of such an ask is lifted when that night is undone", async () => {
    const { wen } = await brother();
    const odd = await remember("Wennick's name is a closed door in this house.");
    await night(() => one(wen, { leaveOut: odd }));
    expect(top(wen)).toBe("Tove asked not to bring them up.");
    expect((await console_("dream", "--undo-cards")).code).toBe(0);
    expect(top(wen)).toBe(null);
    // One the owner said in plain words is no night's to lift.
    clock += 60_000;
    await remember("Please don't bring Wennick up again.");
    await night(() => one(wen, {}));
    expect((await console_("dream", "--undo-cards")).code).toBe(0);
    expect(top(wen)).toBe("Tove asked not to bring them up.");
  });

  test("what a fact came from is deleted in chat: the next night goes on, and the fact with it when it is the one deleted", async () => {
    const { wen, bees } = await brother();
    await remove(using((c) => cardRecord(c.store, wen).facts[1] as string));
    const more = await remember("Wennick has taken up the tuba this winter.");
    const n = await night(() => one(wen, { facts: [{ text: "Plays the tuba.", from: [more] }] }));
    expect(n.children.at(-1)).toBe("cards");
    expect([...texts(wen)].sort()).toEqual(["Keeps bees behind the harbour.", "Plays the tuba."]);
    nextDay();
    await remove(bees);
    await remember("Wennick lost a glove at the fair.");
    await night(() => one(wen, {}));
    expect(texts(wen)).toEqual(["Plays the tuba."]);
  });

  test("the family word that is one card's alone, in the owner's words", async () => {
    switchOn();
    const mum = person("Hedda");
    const wen = person("Wennick");
    const pell = person("Pell");
    const m = await remember("My mum Hedda keeps geese by the canal.");
    const w = await remember("My son Wennick is learning the tuba.");
    const p = await remember("My son Pell paints boats in the shed.");
    for (const n of ["Hedda", "Wennick", "Pell"]) await remember(`${n} has a bicycle with ${n.length} bells.`);
    await night(() => ({ people: [[mum, "parent", m], [wen, "child", w], [pell, "child", p]].map(([id, relation, from]) => ({ id, kind: "person", relation, relationFrom: [from], best: [from] })) }));
    expect([card(mum)?.role, card(wen)?.role, card(pell)?.role]).toEqual(["parent", "child", "child"]);
    nextDay();
    // Mum's card isn't Dad's, and there are two sons.
    await remember("My dad died in 2015, in the spring.");
    await remember("My son died last night, and I can't say more.");
    expect([mum, wen, pell].map(top)).toEqual([null, null, null]);
    await remember("My mum died this morning, before the geese were up.");
    expect([mum, wen, pell].map((x) => top(x)?.slice(0, 13))).toEqual(["May have died", undefined, undefined]);
  });

  test("told in confidence: no fact is written from it, a note of it shows, and the line says so", async () => {
    const { wen, bees } = await brother();
    const secret = await remember("Wennick is leaving the bakery in spring, and I don't want to tell Pell.");
    expect(top(wen)).toBe("Some of this was told in confidence.");
    expect(card(wen)?.notes.map((n) => n.id)).toEqual([secret]);
    const sold = await remember("Wennick sold the boat, and only the two of us are to hear of it.");
    const n = await night(() => ({ ...one(wen, { facts: [{ text: "Leaving the bakery in spring.", from: [secret] }, { text: "Sold his boat.", from: [sold] }], best: [secret] }), confided: [sold, bees] }));
    expect(n.read).not.toContain("leaving the bakery");
    expect(n.refused.length).toBe(3);
    expect(texts(wen).length).toBe(2);
    // A fact written before what it came from was called a confidence stays, under the line.
    expect(top(wen)).toBe("Some of this was told in confidence.");
  });

  test("up to three of the newest notes, till a night has read them", async () => {
    const { wen } = await brother();
    const ids: string[] = [];
    for (const t of ["Wennick rang about the hedge.", "Wennick bought a tuba.", "Wennick is in Bergen this week.", "Wennick lost his gloves."]) {
      ids.push(await remember(t));
      clock += 1000;
    }
    expect(card(wen)?.notes.map((n) => n.id)).toEqual(ids.slice(1).reverse());
    await night(() => one(wen, {}));
    expect(card(wen)?.notes).toEqual([]);
  });

  test("erased: neither its id nor a print of its words stays with the cards, nor what older builds kept to hold them", async () => {
    const { wen } = await brother();
    const why = await remember("Wennick died last night.");
    await night(() => one(wen, { ended: "died" }));
    using((c) => c.store.setMeta(`person.hold.${wen}`, JSON.stringify({ read: { [why]: "x" } })));
    const print = using((c) => c.store.row(why)?.content_hash) as string;
    const kept = (): string[] => using((c) => ["person.card.", "person.hold.", "cards."].flatMap((p) => [...c.store.metaWithPrefix(p)].filter(([, v]) => v.includes(print) || v.includes(why)).map(([k]) => k)));
    expect(kept().length).toBeGreaterThan(2);
    await console_("remove", "--confirm", "--", why);
    expect(using((c) => c.store.row(why)?.body)).toBe("");
    expect(kept()).toEqual([]);
    // What a night read stays said, less surely.
    expect(top(wen)).toBe("May have died: check before speaking of them as living.");
  });
});

describe("a cards night, taken back", () => {
  /** Night one: a relation, a fact, a best memory. Night two: a new fact in its place, another beside it, and another best memory. */
  async function nights(): Promise<{ wen: string; before: PersonCard | null }> {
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
    await night(() => one(wen, { relation: "colleague", relationFrom: [c], facts: [{ text: "Works at the harbour office.", from: [c], replaces: bakery }, { text: "Allergic to walnuts.", from: [d] }], best: [d] }), {
      dream: async (call) => void (await call("dream", { phase: "begin" })),
    });
    expect([...texts(wen)].sort()).toEqual(["Allergic to walnuts.", "Teaches skating.", "Works at the harbour office."]);
    expect(card(wen)?.role).toBe("colleague");
    return { wen, before };
  }
  const cli = async (...a: string[]): Promise<{ code: number; said: string }> => {
    const said: string[] = [];
    const io = { out: (l: string): void => void said.push(l), err: (l: string): void => void said.push(l) };
    return { code: await cliRun(["dream", "--dir", dir, ...a], { io, env: {} }), said: said.join("\n") };
  };
  for (const door of ["--undo-cards", "--undo"]) {
    test(`dream ${door}: facts, best memories and the relation go back`, async () => {
      const { wen, before } = await nights();
      const dream = using((c) => c.store.dreams({ limit: 1 })[0]?.id) as string;
      const out = await cli(...(door === "--undo" ? ["--undo", dream] : ["--undo-cards"]));
      expect(out.said).toContain("went back to what they were: 1 card, 2 facts taken off and 1 fact back on.");
      expect(out.code).toBe(0);
      expect([...texts(wen)].sort()).toEqual(["Teaches skating.", "Works at the bakery."]);
      expect(card(wen)).toMatchObject({ role: "sibling", best: before?.best as object });
      // Once: there is an earlier night, and then none.
      expect((await cli("--undo-cards")).code).toBe(0);
      expect(card(wen)).toBeNull();
      expect((await cli("--undo-cards")).code).not.toBe(0);
      // Read again, and written again.
      nextDay();
      expect((await night(() => one(wen, {}))).read).toContain("allergic to walnuts");
    });
  }
  test("a later night's changes stay", async () => {
    const { wen } = await nights();
    nextDay();
    const e = await remember("Wennick runs the harbour office these days.");
    const f = card(wen)?.facts.find((x) => x.text.includes("office"))?.id;
    await night(() => one(wen, { facts: [{ text: "Runs the harbour office.", from: [e], replaces: f }] }));
    const out = await cli("--undo-cards", "nrn_cards2");
    expect(out.code).toBe(0);
    expect(texts(wen)).toContain("Runs the harbour office.");
  });
});


describe("on and off a card", () => {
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
  test("clear: every card fact is erased, on a card or off it, and the memories stay", async () => {
    switchOn();
    const wen = person("Wennick");
    const src = await remember("Wennick practises brass in the town band.");
    await remember("Wennick grew up on a barge.");
    await night(() => one(wen, { facts: [{ text: "Practises brass in the town band.", from: [src] }] }));
    const fact = card(wen)?.facts[0]?.id as string;
    nextDay();
    const b = await remember("Wennick practises the tuba each evening now.");
    await night(() => one(wen, { facts: [{ text: "Practises the tuba.", from: [b], replaces: fact }] }));
    expect((await console_("person-cards-show", "clear")).said).toContain("2 facts erased");
    expect(card(wen)).toBeNull();
    expect(existsSync(join(dir, "counterparts.sqlite"))).toBe(true);
    for (const f of ["counterparts.sqlite", "counterparts.sqlite-wal", "cache/cache.sqlite", "cache/cache.sqlite-wal"]) if (existsSync(join(dir, f))) expect(readFileSync(join(dir, f)).includes("Practises the tuba.")).toBe(false);
    using((c) => {
      for (const id of c.store.cardFactIds()) expect(c.store.row(id)?.body).toBe("");
      expect([...c.store.metaWithPrefix("person.card.").keys(), ...c.store.metaWithPrefix("cards.night.").keys()]).toEqual([]);
      for (const id of [src, b]) expect(c.store.row(id)).toMatchObject({ archived: 0 });
    });
    expect((await console_("person-cards-show", "clear")).said).toContain("0 facts erased");
    // And the cards may be written again.
    nextDay();
    await night(() => one(wen, { facts: [{ text: "Practises the tuba.", from: [b] }] }));
    expect(texts(wen)).toEqual(["Practises the tuba."]);
  });
  test("clear says complete for a fact only once its words are out of the index and the files: not beside a reader, not cut short", async () => {
    switchOn();
    const wen = person("Wennick");
    const src = await remember("Wennick practises brass in the town band.");
    await remember("Wennick grew up on a barge.");
    await night(() => one(wen, { facts: [{ text: "Practises brass in the town band.", from: [src] }] }));
    const fact = card(wen)?.facts[0]?.id as string;
    expect(typeof fact).toBe("string");
    const holding = (): string[] => ["counterparts.sqlite", "counterparts.sqlite-wal", "cache/cache.sqlite", "cache/cache.sqlite-wal"].filter((f) => existsSync(join(dir, f)) && readFileSync(join(dir, f)).includes("Practises brass in"));
    const last = (): string | undefined => using((c) => c.store.removalRecord(fact).at(-1)?.stage);
    // A backup reads both files.
    const readers = ["counterparts.sqlite", "cache/cache.sqlite"].map((f) => {
      const r = openDb(join(dir, f));
      r.exec("BEGIN");
      r.get("SELECT COUNT(*) AS n FROM sqlite_master");
      return r;
    });
    const { said } = await console_("person-cards-show", "clear");
    expect([holding().length > 0, last()]).toEqual([true, "chased"]);
    expect(said).toContain("1 fact erased");
    expect(said).toContain("Not cleaned yet");
    for (const r of readers) r.close();
    clock += 2 * 3_600_000;
    using((c) => sweepHeldRemovals(c.store, { now: clock }));
    expect([last(), holding()]).toEqual(["complete", []]);
  });

  test("clear stopped at any step: what it didn't come to, the next sweep does, and no complete before that", async () => {
    switchOn();
    const wen = person("Wennick");
    let steps: string[] = ["first"];
    for (let at = 0; at < steps.length; at += 1) {
      nextDay();
      const src = await remember(`Wennick mended lamp number ${String(at + 40)} in the hall.`);
      await remember(`Wennick came by with ${String(at + 3)} loaves and a story about the ferry.`);
      await night(() => one(wen, { facts: [{ text: `Mended lamp number ${String(at + 40)} in the hall.`, from: [src] }] }));
      const fact = card(wen)?.facts[0]?.id as string;
      expect([at, typeof fact]).toEqual([at, "string"]);
      const seen: string[] = [];
      using((c) => {
        try {
          eraseCardFacts(c.store, { onStep: (name) => {
            seen.push(name);
            if (at > 0 && name === steps[at]) throw new Error("killed");
          } });
        } catch (err) {
          expect((err as Error).message).toBe("killed");
        }
        if (at > 0) expect([steps[at], c.store.removalRecord(fact).at(-1)?.stage]).toEqual([steps[at], "chased"]);
        expect([...c.store.metaWithPrefix("person.card.").keys(), ...c.store.metaWithPrefix("cards.night.").keys()]).toEqual([]);
      });
      if (at === 0) steps = ["first", ...seen.filter((n) => n !== "done")];
      clock += 2 * 3_600_000;
      using((c) => {
        sweepHeldRemovals(c.store, { now: clock });
        expect([steps[at], c.store.removalRecord(fact).at(-1)?.stage, c.store.row(fact)?.body]).toEqual([steps[at], "complete", ""]);
      });
    }
    expect(steps.length).toBeGreaterThan(8);
  }, 60_000);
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
    expect(again.read).toContain("Wennick is my sister's boy.");
    expect(texts(wen)).toContain("Tove's sister's son.");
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
    expect(texts(wen)).toEqual([]);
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
    expect(texts(wen)).toEqual([]);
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
  test("who they are comes first on the card, whatever is written after", async () => {
    switchOn();
    const quill = person("Quill");
    const a = await remember("Quill is an AI friend who draws maps of invented towns.");
    const b = await remember("Quill loves crossword clues more than anything.");
    const n = await night(() => one(quill, { kind: "ai", facts: [{ text: "An AI friend who draws maps of invented towns.", from: [a], who: true }] }));
    expect(n.read).toContain("No fact on the card says who they are yet.");
    nextDay();
    await remember("Quill has begun a map of a town of bridges.");
    const m = await night(() => one(quill, { kind: "ai", facts: [{ text: "Loves crossword clues.", from: [b] }] }));
    expect(m.read).not.toContain("No fact on the card says who they are yet.");
    expect(card(quill)?.facts.map((f) => f.text)).toEqual(["An AI friend who draws maps of invented towns.", "Loves crossword clues."]);
  });

  test("what says who they are to the owner is shown first, however old; a memory shown beside another's name may be chosen", async () => {
    switchOn();
    const wen = person("Wennick");
    const pell = person("Pell");
    const says = await remember("My wife Wennick swam across the harbour in June.");
    const long = "with the wind behind the ferry and the gulls making a racket over the fish crates ".repeat(12);
    for (let i = 0; i < 40; i++) await remember(`Wennick told a story, number ${String(i)}, ${long}`);
    const both = await remember("Pell taught Wennick to juggle on the pier, and both fell in.");
    await remember("Pell keeps the lighthouse on the point.");
    // Shown without a star, and theirs all the same.
    const work = await remember("Pell rebuilt the harbour crane over one long winter.", { about: "work" });
    const n = await night(() => ({ people: [{ id: wen, kind: "person", relation: "partner", relationFrom: [says], facts: [{ text: "Tove's wife, who swims across the harbour.", from: [says], who: true }], best: [both] }, { id: pell, kind: "person", best: [both, work, says] }] }));
    expect(n.read).toContain(`- ${work} |`);
    const asked = JSON.stringify(n.asks.at(-1));
    for (const words of ["If they're family or a partner, say that first.", "Say what sets them apart from others in the same group.", "An AI that someone really talks or writes with counts as much as a person does", "a character made up for a test or a story"]) expect(asked).toContain(words);
    const hers = n.read.slice(n.read.indexOf(`(id: ${wen})`)).split("\n## ")[0] as string;
    expect(hers.split("number ").length).toBeLessThan(40);
    expect(hers.slice(hers.indexOf("Memories, whole")).split("\n")[1]).toContain(says);
    expect(card(wen)).toMatchObject({ role: "partner", facts: [{ text: "Tove's wife, who swims across the harbour." }] });
    expect(card(wen)?.best.map((b) => b.id)).toEqual([both]);
    expect(card(pell)?.best.map((b) => b.id)).toEqual([both, work]);
    expect(n.refused).toEqual([`${pell}: best ${says}: not a memory offered for this person`]);
  });

  test("people never asked about come before those asked again", async () => {
    switchOn();
    const names = ["Wennick", "Pell", "Birgit", "Corwin", "Anselm", "Tamsin", "Oda", "Rurik", "Signe", "Tomas", "Hedda", "Joost", "Mirre", "Sunniva"];
    const all = names.map((n) => [n, person(n)] as const);
    const tell = async (n: string, what: string): Promise<void> => void (await remember(`${n} ${what} by the old harbour.`));
    for (const n of names) for (const what of ["keeps geese", "rows every Sunday"]) await tell(n, what);
    const asked = (read: string): string[] => all.filter(([, id]) => read.includes(`(id: ${id})`)).map(([n]) => n);
    const first = asked((await night(() => ({ people: [] }))).read);
    nextDay();
    // The same few, with more news than anybody.
    for (const n of first) for (const what of ["bought a boat", "sang all evening", "planted beans"]) await tell(n, what);
    const second = asked((await night(() => ({ people: [] }))).read);
    const fresh = second.filter((n) => !first.includes(n)).length;
    expect(fresh).toBe(Math.min(names.length - first.length, Math.ceil((CARDS_TUNABLES.PEOPLE * 2) / 3)));
  });

  test("asked about again in turn: whoever most is told of doesn't take a place every night, and everyone shown counts as asked", async () => {
    switchOn();
    const P = CARDS_TUNABLES.PEOPLE;
    // Twice a night's people, so each night asks about one whole half.
    const names = ["Wennick", "Pell", "Birgit", "Corwin", "Anselm", "Tamsin", "Oda", "Rurik", "Signe", "Tomas", "Hedda", "Joost", "Mirre", "Sunniva", "Ylva", "Brannoch", "Dagny", "Eskil", "Fenna", "Gorm", "Halvard", "Ingrid", "Kelda", "Lorcan"].slice(0, 2 * P);
    expect(names.length).toBe(2 * P);
    const all = names.map((n) => [n, person(n)] as const);
    const tell = async (n: string, what: string): Promise<void> => void (await remember(`${n} ${what}.`));
    for (const n of names) for (const what of ["keeps geese by the old harbour", "rows every Sunday past the point"]) await tell(n, what);
    const asked = (read: string): string[] => all.filter(([, id]) => read.includes(`(id: ${id})`)).map(([n]) => n);
    const everyone = (read: string): Record<string, unknown> => ({ people: all.filter(([, id]) => read.includes(`(id: ${id})`)).map(([, id]) => ({ id, kind: "person" })) });
    // Two nights, and everyone has been asked about once.
    const one_ = asked((await night(everyone)).read);
    nextDay();
    const two = asked((await night(everyone)).read);
    expect([...one_, ...two].sort()).toEqual([...names].sort());
    // Four of them, two from each night, with far more news than anybody, every day.
    const loud = [...one_.slice(0, 2), ...two.slice(0, 2)];
    const did = ["mended a net", "sang in the square", "sold a goat", "painted the shed", "caught a pike", "lost a glove"];
    const where = ["at the spring fair", "before the storm", "on the feast day", "after the thaw", "on market morning", "in the first snow"];
    const times = new Map(names.map((n) => [n, 0]));
    for (const [k, when] of where.entries()) {
      nextDay();
      for (const n of names) for (const what of loud.includes(n) ? did : did.slice(0, 1)) await tell(n, `${what} ${when}`);
      // Answered for nobody on some nights: shown is asked, said of or not.
      const n = await night(k % 2 === 0 ? () => ({ people: [] }) : everyone);
      const tonight = asked(n.read);
      expect(tonight.length).toBe(P);
      for (const name of tonight) times.set(name, (times.get(name) ?? 0) + 1);
      using((c) => {
        for (const [name, id] of all) expect(cardRecord(c.store, id).askedAt === clock).toBe(tonight.includes(name));
      });
    }
    const counts = [...times.values()];
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
    for (const n of loud) expect(times.get(n)).toBe(where.length / 2);
  }, 30_000);

  test("asked about at the same moment: a card with fewer facts than a night may write comes before a fuller one, whoever has more news", async () => {
    switchOn();
    const P = CARDS_TUNABLES.PEOPLE;
    const names = ["Wennick", "Pell", "Birgit", "Corwin", "Anselm", "Tamsin", "Oda", "Rurik", "Signe", "Tomas", "Hedda", "Joost"].slice(0, P);
    const all = names.map((n) => [n, person(n)] as const);
    const full = all.slice(0, 2);
    const likes = ["keeps geese by the old harbour", "rows every Sunday past the point", "bakes rye bread for the whole street"];
    const from = new Map<string, string[]>();
    for (const [n, id] of all) for (const what of likes) from.set(id, [...(from.get(id) ?? []), await remember(`${n} ${what}.`)]);
    const first = await night(() => ({
      people: all.map(([, id]) => ({ id, kind: "person", facts: full.some(([, f]) => f === id) ? likes.map((what, i) => ({ text: `Usually ${what}.`, from: [(from.get(id) as string[])[i]] })) : [] })),
    }));
    expect(first.refused).toEqual([]);
    for (const [, id] of full) expect(texts(id).length).toBe(CARDS_TUNABLES.FACTS_EACH);
    nextDay();
    // Most news for the two whose cards are fuller; and enough new people that a third of the night is left for the rest.
    for (const [n] of all) for (const what of full.some(([f]) => f === n) ? ["mended a net", "sang in the square", "sold a goat", "painted the shed"] : ["mended a net"]) await remember(`${n} ${what} on market morning.`);
    for (const n of ["Mirre", "Sunniva", "Ylva", "Brannoch", "Dagny", "Eskil", "Fenna", "Gorm", "Halvard", "Ingrid", "Kelda", "Lorcan"]) {
      person(n);
      for (const what of likes.slice(0, 2)) await remember(`${n} ${what}.`);
    }
    const second = (await night(() => ({ people: [] }))).read;
    const again = all.filter(([, id]) => second.includes(`(id: ${id})`)).map(([n]) => n);
    expect(again.length).toBe(Math.floor(P / 3));
    for (const [n] of full) expect(again).not.toContain(n);
  });

  test("a best memory kept by name stays, though tonight's ask had no room to show it whole", async () => {
    switchOn();
    askTwelve();
    const long = "with the wind behind the ferry and the gulls making a racket over the fish crates ".repeat(12);
    const wen = person("Wennick");
    const swim = await remember(`Wennick and I swam out to the skerry at dawn, ${long}${long}`);
    await remember("Wennick keeps the lighthouse on the point.");
    await night(() => one(wen, { best: [swim] }));
    expect(card(wen)?.best.map((b) => b.id)).toEqual([swim]);
    nextDay();
    // A full night: everyone's share is small, and most of hers goes to what is new.
    const names = ["Wennick", "Pell", "Birgit", "Corwin", "Anselm", "Tamsin", "Oda", "Rurik", "Signe", "Tomas", "Hedda", "Joost"].slice(0, CARDS_TUNABLES.PEOPLE);
    for (const n of names) {
      if (n !== "Wennick") person(n);
      for (let i = 0; i < 3; i++) await remember(`${n} told a story, number ${String(i)}, ${long}`);
    }
    const n = await night(() => one(wen, { best: [swim] }));
    const hers = n.read.slice(n.read.indexOf(`(id: ${wen})`)).split("\n## ")[0] as string;
    // On the card and named there, and not among the memories shown whole.
    expect(hers.slice(0, hers.indexOf("Memories, whole")).includes(swim)).toBe(true);
    expect(hers.slice(hers.indexOf("Memories, whole")).includes(swim)).toBe(false);
    expect(n.refused).toEqual([]);
    expect(card(wen)?.best.map((b) => b.id)).toEqual([swim]);
  });

  test("a kept best memory the night couldn't show whole is not the one that makes way for a new choice", async () => {
    switchOn();
    askTwelve();
    const long = "with the wind behind the ferry and the gulls making a racket over the fish crates ".repeat(12);
    const wen = person("Wennick");
    const swim = await remember(`Wennick and I swam out to the skerry at dawn, ${long}${long}`);
    const roof = await remember("The night the roof blew off, Wennick and I held the door shut.");
    const pier = await remember("The long talk on the pier, Wennick and I, until the lamps went out.");
    // Last on the card: the place a new choice takes when nothing says to keep it.
    await night(() => one(wen, { best: [roof, pier, swim] }));
    expect(card(wen)?.best.map((b) => b.id)).toEqual([roof, pier, swim]);
    nextDay();
    const names = ["Wennick", "Pell", "Birgit", "Corwin", "Anselm", "Tamsin", "Oda", "Rurik", "Signe", "Tomas", "Hedda", "Joost"].slice(0, CARDS_TUNABLES.PEOPLE);
    for (const n of names) {
      if (n !== "Wennick") person(n);
      for (let i = 0; i < 3; i++) await remember(`${n} told a story, number ${String(i)}, ${long}`);
    }
    const skate = await remember("Wennick taught me to skate on the mill pond, and laughed the whole time.");
    const n = await night(() => one(wen, { best: [swim, skate] }));
    const hers = n.read.slice(n.read.indexOf(`(id: ${wen})`)).split("\n## ")[0] as string;
    expect(hers.slice(hers.indexOf("Memories, whole")).includes(swim)).toBe(false);
    expect(hers.slice(hers.indexOf("Memories, whole")).includes(skate)).toBe(true);
    expect(n.refused).toEqual([]);
    expect(card(wen)?.best.map((b) => b.id)).toEqual([swim, skate, roof]);
  });

  test("someone with nothing clearly theirs to read takes no place from those asked about again", async () => {
    switchOn();
    const P = CARDS_TUNABLES.PEOPLE;
    const names = ["Wennick", "Pell", "Birgit", "Corwin", "Anselm", "Tamsin", "Oda", "Rurik", "Signe", "Tomas", "Hedda", "Joost"].slice(0, P);
    const all = names.map((n) => [n, person(n)] as const);
    for (const n of names) for (const what of ["keeps geese by the old harbour", "rows every Sunday past the point"]) await remember(`${n} ${what}.`);
    const one_ = await night((read) => ({ people: all.filter(([, id]) => read.includes(`(id: ${id})`)).map(([, id]) => ({ id, kind: "person" })) }));
    expect(all.every(([, id]) => one_.read.includes(`(id: ${id})`))).toBe(true);
    nextDay();
    // Half of them: only news of a namesake with a surname, and more of it than anyone has.
    const stuck = all.slice(0, P / 2);
    const rest = all.slice(P / 2);
    for (const [n] of stuck) for (const what of ["won the regatta again", "sold the ferry to a cousin", "was fined for the bonfire"]) await remember(`${n} Aldermoor ${what}, says the paper.`);
    for (const [n] of rest) await remember(`${n} mended a net on market morning.`);
    // And more people never asked about than a night has places for.
    for (const n of ["Mirre", "Sunniva", "Ylva", "Brannoch", "Dagny", "Eskil", "Fenna", "Gorm", "Halvard", "Ingrid", "Kelda", "Lorcan"]) {
      person(n);
      for (const what of ["keeps geese by the old harbour", "rows every Sunday past the point"]) await remember(`${n} ${what}.`);
    }
    const two = (await night(() => ({ people: [] }))).read;
    expect(stuck.filter(([, id]) => two.includes(`(id: ${id})`)).length).toBe(0);
    expect(rest.filter(([, id]) => two.includes(`(id: ${id})`)).length).toBe(Math.floor(P / 3));
  });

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
    // Nor after a dozen more.
    for (const t of ["parrots", "sails", "ropes", "maps", "gulls", "storms", "lamps", "anchors", "charts", "barrels", "flags", "bells"]) await remember(`Captain Brill has trouble with ${t} in the new chapter.`);
    expect((await night(() => ({ people: [] }))).read).not.toContain(hero);
    // A "no" may have been wrong: at twenty since it, one of these days, again. The parrot and the twelve make thirteen.
    for (const t of ["compasses", "pumps", "biscuits", "rudders", "cannons", "hammocks"]) await remember(`Captain Brill has trouble with ${t} in the new chapter.`);
    expect((await night(() => ({ people: [] }))).read).not.toContain(hero);
    await remember("Captain Brill has trouble with whistles in the new chapter.");
    expect((await night(() => ({ people: [] }))).read).toContain(hero);
  });

  test("a \"no\" that an older build left, with no date of asking, is asked about again too", async () => {
    switchOn();
    const quill = person("Quill");
    await remember("Quill draws maps of invented towns.");
    await remember("Quill sent a map of a town of bridges.");
    await night(() => ({ people: [{ id: quill, kind: "no" }] }));
    using((c) => {
      const { askedAt: _askedAt, ...old } = cardRecord(c.store, quill);
      c.store.setMeta(`person.card.${quill}`, JSON.stringify(old));
    });
    nextDay();
    const towns = ["Aldmoor", "Brineth", "Corvane", "Dunlow", "Estrel", "Farrowby", "Gildmere", "Hollin", "Istrane", "Jarrow", "Kelm", "Lorrick", "Marrow", "Nettle", "Orrin", "Pellam", "Quarrel", "Rushmere", "Saltby"];
    for (const t of towns) await remember(`Quill drew the harbour of ${t} on a long evening.`);
    expect((await night(() => ({ people: [] }))).read).not.toContain(quill);
    await remember("Quill drew the harbour of Tarnwick on a long evening.");
    const n = await night(() => one(quill, { kind: "ai", facts: [] }));
    expect(n.read).toContain(quill);
    expect(using((c) => cardRecord(c.store, quill).who)).toBe("ai");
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

test("the owner's own card: the same rules, what the page says too, and the page isn't touched", async () => {
  switchOn();
  using((c) => expect(c.revisePage("## Core\n\nI say what I do not know.\n\n## Us\n\nTove swims in the canal every morning.", { reason: "first", by: "owner" }).written).toBe(true));
  const tea = await remember("I drink my tea without milk.", { about: "owner" });
  const swim = await remember("I swim in the canal every morning.", { about: "owner" });
  const guess = await remember("Tove seems tired in winter.", { about: "owner", saidBy: "inferred" });
  const page = using((c) => c.self.page());
  const n = await night(() => one(OWNER_CARD_ID, { facts: [{ text: "Drinks tea without milk.", from: [tea] }, { text: "Swims in the canal every morning.", from: [swim] }, { text: "Tired in winter.", from: [guess] }] }));
  expect(n.refused).toEqual([]);
  // The night's reader is told who it is.
  expect(n.read).toContain("I say what I do not know.");
  const got = card(OWNER_CARD_ID);
  expect(got?.role).toBeNull();
  expect(Object.fromEntries((got?.facts ?? []).map((f) => [f.text, f.saidBy]))).toEqual({ "Drinks tea without milk.": "owner", "Swims in the canal every morning.": "owner", "Tired in winter.": "inferred" });
  expect(using((c) => c.self.page())).toEqual(page);
  // Just read, they rest a night.
  nextDay();
  await remember("I bought a tuba at the harbour market.", { about: "owner" });
  const pell = person("Pell");
  await remember("Pell keeps bees behind the harbour wall.");
  await remember("Pell walks out to the lighthouse on Sundays.");
  const next = await night(() => ({ people: [] }));
  expect([next.read.includes(`id: ${pell}`), next.read.includes("tuba")]).toEqual([true, false]);
  nextDay();
  expect((await night(() => ({ people: [] }))).read).toContain("tuba");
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
  expect(using((c) => [...cardRecord(c.store, wen).read].sort())).toEqual(ids.slice(0, 3).sort());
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
  expect(n.read).toContain("fence");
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
