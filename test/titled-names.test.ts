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
import { foldTitleStop, isBareTitle, occursAsName, occursAsWholeWord } from "../src/core/encode/words.js";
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
    expect(c.schemas.aliasMap().get("mrs")).toBeUndefined();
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
    expect(live(c)).toEqual(["Alder Dr"]);
  });

  test("one with another name, or protected, is left live, counted, and still takes no links by its title", async () => {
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
    ])).toEqual(["Alder Dr"]);
    expect(tally([
      "I rang the Dr. Corvin came at noon.",
      "We waited for the Dr. Corvin read a book.",
      "She likes her Dr. Corvin agrees.",
    ])).toEqual([]);
  });

  test("a title alone is never a name; two people with one surname are two", () => {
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
    expect(["Mrs", "Dr.", "MS", "DR", "Drew"].map(isBareTitle)).toEqual([true, true, false, false, false]);
  });
});
