/**
 * "MRS. TAMSLEY" IS ONE NAME (2026-12-22, `schemas/names.ts`, `encode/words.ts`).
 *
 * The full stop in "Mrs." read as a sentence's end, so the night made a card
 * called "Mrs", linked to everything about every Mrs, and none for any of them.
 *
 * The real path: memories through `remember`, the night's births phase through
 * a boundary, then a question and a turn by the name. Hermetic: a temp dir made
 * and removed here; every person invented.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { factsRecall } from "../src/adapters/mcp/facts.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { Counterpart } from "../src/core/counterpart.js";
import { foldTitleStop, isBareTitle, nameRegex, occursAsName, occursAsWholeWord, saysOnlyTitled, saysTitledName } from "../src/core/encode/words.js";
import { TUNABLES, collision, handleKey } from "../src/core/schemas/index.js";
import { tallyNames } from "../src/core/schemas/names.js";

const SESSION = "aaaaaaaa-1111-2222-3333-444444444444";
const BAR = { minMemories: 3, minDays: 2, lowerCaseShare: TUNABLES.BIRTH_TALLY.LOWER_CASE_SHARE };

let root: string;
let clock: number;
const open: Counterpart[] = [];

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "counterparts-titled-")));
  clock = Date.parse("2026-12-01T12:00:00Z");
});
afterEach(() => {
  for (const c of open.splice(0)) c.close();
  rmSync(root, { recursive: true, force: true });
});

function brain(): Counterpart {
  const c = Counterpart.open({ dir: join(root, "store"), now: () => clock, budgetBytes: 9_000 });
  open.push(c);
  return c;
}
const today = (): string => new Date(clock).toISOString().slice(0, 10);
function nextDay(c: Counterpart): void {
  clock += 86_400_000;
  c.store.advanceClock(today());
}
async function remember(c: Counterpart, text: string, over: { tags?: string[]; session?: string } = {}): Promise<string> {
  const { session = SESSION, ...rest } = over;
  const s = new McpServer({ counterpart: c, session, scope: "/proj/garden", registryDir: root });
  const r = await s.call("remember", { text, ...rest });
  expect(r.isError).not.toBe(true);
  return r.structuredContent["id"] as string;
}
async function night(c: Counterpart): Promise<void> {
  await c.sessionEnd({ date: today() });
}
/** A card as a store from before the fix holds it: born "Mrs", linked to every memory that says one. */
function oldCard(c: Counterpart, name: string, memories: readonly string[], aliases: readonly string[] = []): string {
  const id = c.store.put({ type: "schema", kind: "entity", title: name, body: name, meta: { role: "entity", name, aliases: [...aliases] } });
  c.store.linkSubjects(memories.map((m) => ({ memoryId: m, subjectId: id })), "birth");
  return id;
}
const live = (c: Counterpart): string[] => c.schemas.entities().filter((e) => !e.archived && e.name !== "").map((e) => e.name).sort();
const cardOf = (c: Counterpart, name: string): string => c.schemas.entities().find((e) => e.name === name && !e.archived)?.id ?? "";

/** Three memories over two days for each of two people with titles. */
async function village(c: Counterpart): Promise<{ tamsley: string[]; patel: string[] }> {
  const tamsley = [await remember(c, "Took the spare seedlings round to Mrs. Tamsley before lunch.")];
  const patel = [await remember(c, "The knee is healing well, says Dr. Patel after the scan.")];
  tamsley.push(await remember(c, "The blue teapot on the shelf is Mrs. Tamsley's, on loan till spring."));
  nextDay(c);
  patel.push(await remember(c, "Booked the follow-up with Dr. Patel for the new year."));
  tamsley.push(await remember(c, "Mrs. Tamsley is hard of hearing on the left side, so sit to her right."));
  patel.push(await remember(c, "Asked Dr. Patel about cycling again; not before February."));
  return { tamsley, patel };
}

describe("the real path: remember, a night, a question by name", () => {
  test("each gets one card by the whole name, linked to its memories; no card is called by a title", async () => {
    const c = brain();
    const { tamsley, patel } = await village(c);
    await night(c);
    expect(live(c)).toEqual(["Dr. Patel", "Mrs. Tamsley"]);
    expect(c.store.memoriesNaming(cardOf(c, "Mrs. Tamsley"))).toEqual([...tamsley].sort());
    expect(c.store.memoriesNaming(cardOf(c, "Dr. Patel"))).toEqual([...patel].sort());

    // What is written after is linked at its write, with or without the full stop.
    nextDay(c);
    const later = await remember(c, "Left a jar of plum jam for Mrs Tamsley on the step.");
    expect(c.store.memoriesNaming(cardOf(c, "Mrs. Tamsley"))).toContain(later);

    const r = factsRecall({ counterpart: c, sessionId: SESSION, vector: null, semantic: "embedder-off" }, "Mrs. Tamsley");
    for (const id of [...tamsley, later]) expect(r.memories.map((m) => m.id)).toContain(id);
    const turn = c.recallForTurn({ sessionId: "sess-other", text: "Is the blue teapot Mrs. Tamsley's?" });
    const shown = [...turn.decision.surfaced, ...turn.decision.footnotes];
    expect(shown.some((id) => [...tamsley, later].includes(id))).toBe(true);
    expect(shown).not.toContain(cardOf(c, "Mrs. Tamsley"));
  });

  test("a store that already has a \"Mrs\" card: it stops taking links, the night retires it, and each person gets a card", async () => {
    const before = brain();
    const { tamsley, patel } = await village(before);
    const mrs = oldCard(before, "Mrs", tamsley);
    const dr = oldCard(before, "Dr", patel);
    before.close();
    open.splice(0);

    const c = brain();
    // Before any night: a new memory is not linked to it, nor is it credited.
    const other = await remember(c, "Posted the parcel for Mrs. Okafor on the way home.");
    expect(c.store.memoriesNaming(mrs)).not.toContain(other);
    // A dry run (an observer's) says what it would do and does nothing.
    expect(c.schemas.retireTitleCards(1, { dryRun: true }).retired.slice().sort()).toEqual([mrs, dr].sort());
    expect(c.store.row(mrs)?.archived).toBe(0);

    await night(c);
    expect(c.store.row(mrs)).toMatchObject({ archived: 1, archived_reason: TUNABLES.TITLE_REASON });
    expect(c.store.row(dr)).toMatchObject({ archived: 1, archived_reason: TUNABLES.TITLE_REASON });
    expect(live(c)).toEqual(["Dr. Patel", "Mrs. Tamsley"]);
    expect(c.store.memoriesNaming(cardOf(c, "Mrs. Tamsley"))).toEqual([...tamsley].sort());
    // The memories are untouched, and the old links are still there to read.
    for (const id of tamsley) expect(c.store.row(id)?.archived).toBe(0);
    expect(c.store.memoriesNaming(mrs)).toEqual([...tamsley].sort());

    // It stays retired: another mention, another night, a fresh process.
    nextDay(c);
    await remember(c, "Mrs. Okafor rang to say thank you, and Mrs. Tamsley waved.");
    await night(c);
    c.close();
    open.splice(0);
    const next = brain();
    nextDay(next);
    await remember(next, "Lent Mrs. Tamsley the ladder.");
    await night(next);
    expect(live(next)).toEqual(["Dr. Patel", "Mrs. Tamsley"]);
    expect(next.store.row(mrs)?.archived).toBe(1);
  });

  test("the tag an old card left (\"mrs\") doesn't become a topic once the card is retired", async () => {
    const c = brain();
    const ids: string[] = [];
    const lines = ["the ladder", "a pie dish", "two deck chairs", "the hedge shears", "a spare key", "the long hose"];
    for (const [i, thing] of lines.entries()) {
      ids.push(await remember(c, `Mrs. Okafor has ${thing} of ours.`, { tags: ["mrs", "lent"], session: i % 2 === 0 ? SESSION : "bbbbbbbb-1111-2222-3333-444444444444" }));
      if (i % 2 === 1) nextDay(c);
    }
    const mrs = oldCard(c, "Mrs", ids);
    c.close();
    open.splice(0);
    const d = brain();
    await night(d);
    expect(d.store.row(mrs)?.archived_reason).toBe(TUNABLES.TITLE_REASON);
    // The other tag on the same memories does: it is the title that is refused.
    expect([...d.store.topicCards().keys()]).toEqual(["lent"]);
    expect(d.schemas.birthsFromTags(9).refused["a-name-already"]).toBe(1);
  });

  test("a sentence that really ends in \"Dr.\", through a night: no doctor called Corvin", async () => {
    const c = brain();
    await remember(c, "She lives on Alder Dr. Corvin drove her home after the concert.");
    await remember(c, "The green van is parked on Alder Dr. Corvin has both sets of keys.");
    nextDay(c);
    await remember(c, "Met the painters on Alder Dr. Corvin brought soup for everyone.");
    await night(c);
    expect(live(c)).toEqual([]);
  });

  test("a protected one is left live, counted, and takes no links from the people it is not", async () => {
    const c = brain();
    const { tamsley } = await village(c);
    const kept = oldCard(c, "Mrs", tamsley);
    c.store.updatePhysics(kept, { protected: true });
    c.close();
    open.splice(0);
    const d = brain();
    expect(d.schemas.retireTitleCards(1).kept).toEqual({ protected: 1 });
    await night(d);
    expect(d.store.row(kept)).toMatchObject({ archived: 0, protected: 1 });
    expect(live(d)).toEqual(["Dr. Patel", "Mrs", "Mrs. Tamsley"]);
    expect(d.store.memoriesNaming(kept)).not.toContain(await remember(d, "Said hello to Mrs. Okafor."));
  });

  test("someone called just \"Prof\": born by the night, kept by the next ones, and still taking links", async () => {
    const c = brain();
    const prof = [await remember(c, "Lunch with Prof on the terrace, and a long talk about tides."), await remember(c, "The old barometer is Prof's, on loan.")];
    nextDay(c);
    prof.push(await remember(c, "Ask Prof about the boat before Friday."));
    await night(c);
    expect(live(c)).toEqual(["Prof"]);
    expect(c.store.memoriesNaming(cardOf(c, "Prof"))).toEqual([...prof].sort());
    // A Prof. Lang turns up, said as often: a card of their own, and neither takes the other's.
    const lang: string[] = [];
    for (const line of ["Prof. Lang marked the essays.", "Rang Prof. Lang about the grant.", "Paid back Prof. Lang for the train."]) {
      nextDay(c);
      lang.push(await remember(c, line));
    }
    await night(c);
    expect(live(c)).toEqual(["Prof", "Prof. Lang"]);
    nextDay(c);
    const later = await remember(c, "Prof has the spare key now.");
    await night(c);
    expect(c.store.memoriesNaming(cardOf(c, "Prof"))).toEqual([...prof, later].sort());
    expect(c.store.memoriesNaming(cardOf(c, "Prof. Lang"))).toEqual([...lang].sort());
  });

  test("both forms in one memory, over ten nights: the nickname's card is never retired and born again", async () => {
    const c = brain();
    for (let i = 0; i < 4; i += 1) {
      if (i === 2) nextDay(c);
      await remember(c, `Walked the dog with Prof, lap ${String(i)} of the lake.`);
      await remember(c, `I ate with Prof, and Prof. Lang paid for lunch number ${String(i)}.`);
    }
    const ids = new Set<string>();
    for (let n = 1; n <= 10; n += 1) {
      await night(c);
      ids.add(cardOf(c, "Prof"));
      nextDay(c);
      await remember(c, n % 2 === 1 ? `I sat with Prof, and Prof. Lang read page ${String(n)}.` : `Played chess with Prof, game ${String(n)}.`);
    }
    expect([...ids]).toEqual([cardOf(c, "Prof")]);
    expect(cardOf(c, "Prof")).not.toBe("");
    expect(c.schemas.entities().filter((e) => e.archived)).toEqual([]);
    // Prof. Lang is said as often, and has a card too.
    expect(live(c)).toEqual(["Prof", "Prof. Lang"]);
  });

  test("the tag \"ms\" on memories about the illness becomes a topic", async () => {
    const c = brain();
    const lines = ["The MS clinic moved to the third floor.", "Read a long piece on MS and sleep.", "Heat makes ms symptoms worse.", "The new MS tablets go with food.", "Ms. Okafor runs the MS group on Mondays.", "Swimming helps with MS fatigue."];
    for (const [i, line] of lines.entries()) {
      await remember(c, line, { tags: ["ms", "health"], session: i % 2 === 0 ? SESSION : "bbbbbbbb-1111-2222-3333-444444444444" });
      if (i % 2 === 1) nextDay(c);
    }
    await night(c);
    expect([...c.store.topicCards().keys()].sort()).toEqual(["health", "ms"]);
  });

  test("\"Old Mr Vale\" keeps his card until \"Mr Vale\" is said as often as a birth asks", async () => {
    const c = brain();
    const old = [await remember(c, "Old Mr Vale mends clocks."), await remember(c, "Tea with Old Mr Vale by the fire."), await remember(c, "Mr Vale, the son, called about the van.")];
    const card = oldCard(c, "Old Mr Vale", old.slice(0, 2));
    c.close();
    open.splice(0);
    const d = brain();
    expect(d.schemas.retireTitleCards(1)).toMatchObject({ retired: [], kept: { nickname: 1 } });
    // Three memories on one day are still not enough; a second day is.
    await remember(d, "Mr Vale fixed the gate.");
    await remember(d, "Paid Mr Vale for the gate.");
    expect(d.schemas.retireTitleCards(1).retired).toEqual([]);
    nextDay(d);
    await remember(d, "Mr Vale sent a receipt.");
    expect(d.schemas.retireTitleCards(2).retired).toEqual([card]);
  });

  test("the store is read once, however many cards have a word before a title", async () => {
    const c = brain();
    for (const who of ["Vale", "Tamsley", "Patel"]) oldCard(c, `Old Mr ${who}`, [await remember(c, `Old Mr ${who} came by for the ladder today.`)]);
    c.close();
    open.splice(0);
    const d = brain();
    const read = d.store.liveMemoryTexts.bind(d.store);
    let reads = 0;
    d.store.liveMemoryTexts = () => ((reads += 1), read());
    expect(d.schemas.retireTitleCards(1).kept).toEqual({ nickname: 3 });
    expect(reads).toBe(1);
  });

  test("a mixed old card goes by what most of its memories say", async () => {
    for (const [mine, theirs, left] of [[3, 2, 0], [2, 3, 1]] as const) {
      const c = Counterpart.open({ dir: join(root, `mixed-${String(mine)}`), now: () => clock, budgetBytes: 9_000 });
      open.push(c);
      const ids: string[] = [];
      for (let i = 0; i < mine; i++) ids.push(await remember(c, `Walked the dog with Prof, lap ${String(i)} of the lake.`));
      for (let i = 0; i < theirs; i++) ids.push(await remember(c, `Prof. Lang posted chapter ${String(i)} of the notes.`));
      const card = oldCard(c, "Prof", ids);
      c.close();
      open.pop();
      const d = Counterpart.open({ dir: join(root, `mixed-${String(mine)}`), now: () => clock, budgetBytes: 9_000 });
      open.push(d);
      const out = d.schemas.retireTitleCards(1);
      expect([out.retired.length, out.kept]).toEqual([left, left === 1 ? {} : { nickname: 1 }]);
      expect(d.store.row(card)?.archived).toBe(left);
    }
  });

  test("two twin cards of a titled name become one, and its look-back finds both spellings", async () => {
    const c = brain();
    const said = [await remember(c, "Tea with Mrs. Tamsley on the porch."), await remember(c, "Mrs Tamsley sent the ladder back.")];
    oldCard(c, "Mrs. Tamsley", []);
    oldCard(c, "Mrs. Tamsley", []);
    c.close();
    open.splice(0);
    const d = brain();
    d.schemas.mergeTwinCards(1);
    expect(live(d)).toEqual(["Mrs. Tamsley"]);
    expect(d.store.memoriesNaming(cardOf(d, "Mrs. Tamsley"))).toEqual([...said].sort());
  });

  test("a word before the title, at the start and in the middle of a sentence, over three nights: only the person has a card", async () => {
    // The name each line is about; a street-like "Old Dr." mid-sentence is read as neither.
    const lines = [
      "Poor Mrs. Tamsley lost her umbrella at the station.",
      "Everyone said Poor Mrs. Tamsley had waited an hour in the rain.",
      "Dear Mr. Vale wrote back about the bees.",
      "The card began Dear Mr. Vale and ended with a drawing of a hive.",
      "Old Dr. Patel retired from the clinic in spring.",
      "They gave Old Dr. Patel a clock with a loud tick.",
      "Prof. Dr. Lang opened the lecture with a joke.",
      "A letter for Prof. Dr. Lang came to us by mistake.",
    ];
    const c = brain();
    const said = new Map<string, string[]>();
    for (let n = 1; n <= 3; n += 1) {
      for (const [i, line] of lines.entries()) {
        const id = await remember(c, `${line} Round ${String(n)}, item ${String(n * 10 + i)}.`);
        const who = ["Mrs. Tamsley", "Mr. Vale", "Dr. Patel", "Prof. Dr. Lang"][Math.floor(i / 2)] as string;
        said.set(who, [...(said.get(who) ?? []), id]);
      }
      await night(c);
      // Two days are asked for, so the first night makes none.
      expect(live(c)).toEqual(n === 1 ? [] : ["Dr. Patel", "Mr. Vale", "Mrs. Tamsley", "Prof. Dr. Lang"]);
      nextDay(c);
    }
    for (const [who, ids] of said) expect(c.store.memoriesNaming(cardOf(c, who))).toEqual([...ids].sort());
  });

  test("old cards that stop at a title, or put a word before it, are retired; one everyone uses as a name is kept", async () => {
    const c = brain();
    const mrs = [await remember(c, "Poor Mrs. Tamsley lost her umbrella."), await remember(c, "We felt for poor Mrs. Tamsley again.")];
    const vale = [await remember(c, "Dear Mr Vale wrote about bees."), await remember(c, "A parcel for Mr Vale came."), await remember(c, "Mr Vale keeps bees behind the mill.")];
    nextDay(c);
    vale.push(await remember(c, "Rang Mr Vale about the parcel."));
    const prof = [await remember(c, "Lunch with Old Prof by the canal."), await remember(c, "Old Prof has the oars.")];
    const cafe = [await remember(c, "Breakfast at Alder Dr Cafe was cold."), await remember(c, "The Alder Dr Cafe sign fell down.")];
    const stray = [oldCard(c, "Poor Mrs", mrs), oldCard(c, "Dear Mr Vale", vale.slice(0, 1))];
    const kept = [oldCard(c, "Old Prof", prof), oldCard(c, "Alder Dr Cafe", cafe)];
    c.close();
    open.splice(0);
    const d = brain();
    for (let n = 1; n <= 3; n += 1) {
      await night(d);
      for (const id of stray) expect(d.store.row(id)).toMatchObject({ archived: 1, archived_reason: TUNABLES.TITLE_REASON });
      for (const id of kept) expect(d.store.row(id)?.archived).toBe(0);
      nextDay(d);
      await remember(d, `Mr Vale came for tea, day ${String(n)}.`);
    }
    expect(live(d)).toEqual(["Alder Dr Cafe", "Mr Vale", "Old Prof"]);
  });

  test("another card's alias \"Prof\" links that person's memories, not Prof. Lang's", async () => {
    const c = brain();
    const card = c.store.put({ type: "schema", kind: "entity", title: "Ines", body: "Ines", meta: { role: "entity", name: "Ines", aliases: ["Prof"] } });
    c.close();
    open.splice(0);
    const d = brain();
    const hers = await remember(d, "Prof brought the maps back.");
    const his = await remember(d, "Prof. Lang brought the slides.");
    expect(d.store.memoriesNaming(card)).toContain(hers);
    expect(d.store.memoriesNaming(card)).not.toContain(his);
  });

  test("one with another name is left live, counted, and still takes no links from the people it is not", async () => {
    const c = brain();
    const { tamsley } = await village(c);
    const named = oldCard(c, "Mrs", tamsley, ["the lady next door"]);
    c.close();
    open.splice(0);
    const d = brain();
    expect(d.schemas.retireTitleCards(1).kept).toEqual({ "has-aliases": 1 });
    await night(d);
    expect(d.store.row(named)?.archived).toBe(0);
    expect(live(d)).toContain("Mrs. Tamsley");
    const byAlias = await remember(d, "Said hello to the lady next door.");
    const byTitle = await remember(d, "Said hello to Mrs. Okafor.");
    expect(d.store.memoriesNaming(named)).toContain(byAlias);
    expect(d.store.memoriesNaming(named)).not.toContain(byTitle);
  });
});

describe("where the full stop does end the sentence", () => {
  const tally = (bodies: readonly string[]): string[] =>
    tallyNames(bodies.map((body, i) => ({ id: `m${String(i)}`, title: null, body, day: 1 + (i % 2), kind: "fact" })), BAR).names.map((n) => n.name).sort();

  test("a street that ends in Dr., and a doctor said as \"the Dr.\"", () => {
    expect(tally([
      "She lives on Alder Dr. Corvin drove her home.",
      "The van is parked on Alder Dr. Corvin has the keys.",
      "Met them both at Alder Dr. Corvin brought soup.",
    ])).toEqual([]);
    expect(tally([
      "I rang the Dr. Corvin came at noon.",
      "We waited for the Dr. Corvin read a book.",
      "She likes her Dr. Corvin agrees.",
    ])).toEqual([]);
  });

  test("a sentence's opener after \"Dr.\" is not a surname", () => {
    expect(tally(["Went to the eye Dr. She said to rest.", "Back at the eye Dr. She was kind.", "Rang the eye Dr. Then lunch.", "Paid the eye Dr. She waved."])).toEqual([]);
  });

  test("stacked titles, initials, and a wide or non-breaking space are part of the name", () => {
    expect(tally(["Met Prof. Dr. Lang.", "Rang Prof. Dr. Lang.", "Thanked Prof. Dr. Lang.", "Met Prof. Dr. Weber.", "Rang Prof. Dr. Weber.", "Thanked Prof. Dr. Weber."])).toEqual(["Prof. Dr. Lang", "Prof. Dr. Weber"]);
    expect(tally(["Met Dr. J. Patel.", "Rang Dr. J. Patel.", "Thanked Dr. J. Patel."])).toEqual(["Dr. J. Patel"]);
    expect(tally(["Met Dr.  Patel.", "Rang Dr.\u00a0Patel.", "Thanked Dr. Patel."])).toEqual(["Dr. Patel"]);
  });

  test("a title alone is a name only as a nickname: not when most of what says it puts a name after it", () => {
    const nick = ["Lunch with Prof.", "Ask Prof again.", "Rang Prof at noon."];
    expect(tally(nick)).toEqual(["Prof"]);
    expect(tally([...nick, "Met Prof. Lang.", "Rang Prof. Weber."])).toEqual(["Prof"]);
    expect(tally([...nick, "Met Prof. Lang.", "Rang Prof. Weber.", "Paid Prof. Moss.", "Wrote to Prof. Vale."])).toEqual([]);
  });

  test("a title said as a noun is not a name; two people with one surname are two", () => {
    expect(tally(["Yes, Mrs. No, Mrs. it is not.", "Ask the Mrs about it.", "So said Mrs. and that was that."])).toEqual([]);
    const both = ["Saw Mr. and Mrs. Tamsley at the fair.", "Paid Mr. Tamsley for the wood.", "Wrote to Mrs. Tamsley.", "Rang Mr. Tamsley, then Mrs. Tamsley.", "Lunch with Mr. Tamsley."];
    expect(tally(both)).toEqual(["Mr. Tamsley", "Mrs. Tamsley"]);
  });

  test("with and without the full stop is one name, counted once, whichever came first", () => {
    expect(tally(["Rang Mrs Tamsley.", "Wrote to Mrs. Tamsley.", "Tea with Mrs Tamsley."])).toEqual(["Mrs Tamsley"]);
    expect(tally(["Rang Mrs. Tamsley.", "Wrote to Mrs Tamsley.", "Tea with Mrs Tamsley."])).toEqual(["Mrs. Tamsley"]);
  });

  test("the one matching rule", () => {
    expect(handleKey("Mrs. Tamsley")).toBe(handleKey("Mrs Tamsley"));
    expect(collision("Mrs", "Mrs. Tamsley")).toBe("none");
    expect(collision("Mrs. Tamsley", "Mr. Tamsley")).toBe("none");
    expect(collision("Mrs Tamsley", "Mrs. Tamsley")).toBe("exact");
    expect(occursAsName("the pie was Mrs Tamsley's", "Mrs. Tamsley")).toBe(true);
    expect(occursAsWholeWord("Mrs. Tamsleys came", "Mrs. Tamsley")).toBe(false);
    expect(occursAsName("Mr. Tamsley came", "Mrs. Tamsley")).toBe(false);
    expect([foldTitleStop("Dr. Patel"), foldTitleStop("Alder Dr. Patel")]).toEqual(["Dr Patel", "Alder Dr. Patel"]);
    expect(["Mrs", "Dr.", "MS", "DR", "Drew", "Prof. Dr.", "Prof. Lang"].map((n) => isBareTitle(n))).toEqual([true, true, false, false, false, true, false]);
    expect(["mrs", "prof", "drew"].map((n) => isBareTitle(n, true))).toEqual([true, true, false]);
    // By its own spelling: "MS" is a word like any other, and so is a typed "prof".
    expect([occursAsName("MS Word crashed", "MS"), occursAsWholeWord("she has MS.", "MS"), nameRegex("prof", "gu").test("ask prof about it")]).toEqual([true, true, true]);
    // An opener is one only after a full stop.
    expect([occursAsName("saw Dr. She left", "Dr"), occursAsName("saw Dr She again", "Dr")]).toEqual([true, false]);
    // Wide and non-breaking spaces after a title, stacked titles, initials.
    for (const text of ["saw Dr.  Patel", "saw Dr.\u00a0Patel", "saw Dr\u00a0Patel's", "saw Dr Patel"]) expect(occursAsName(text, "Dr. Patel")).toBe(true);
    expect(handleKey("Prof. Dr. Lang")).toBe(handleKey("Prof Dr  Lang"));
    // A title alone is not in a name that starts with it; it is where none follows.
    const alone = ["Prof came", "ask prof.", "Prof's car", "Prof. She left", "rang the Prof. Corvin came", "Prof. and Ana came"];
    const inName = ["Prof. Lang came", "Prof Lang", "Prof. Dr. Lang", "Prof. J. Lang", "Prof. O'Dell", "Prof. and Dr. Lang came"];
    expect(alone.filter((t) => !occursAsName(t, "Prof"))).toEqual([]);
    expect(inName.filter((t) => occursAsName(t, "Prof"))).toEqual([]);
    expect(inName.filter((t) => !saysTitledName(t, "Prof"))).toEqual([]);
    expect(alone.filter((t) => saysTitledName(t, "Prof"))).toEqual([]);
    // Said both ways, it is no evidence that the title isn't a name.
    expect(inName.filter((t) => !saysOnlyTitled(t, "Prof"))).toEqual([]);
    expect(["Prof. Lang met Prof", "Prof's friend Prof. Lang"].filter((t) => saysOnlyTitled(t, "Prof"))).toEqual([]);
    expect(["poor Mrs. Tamsley came", "poor Mrs. Tamsley, poor Mrs"].map((t) => saysOnlyTitled(t, "Poor Mrs"))).toEqual([true, false]);
  });
});
