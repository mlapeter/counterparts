/**
 * NEWS NO NIGHT HAS READ HOLDS THE CARD (PEOPLE-2, decision 24;
 * `core/person-hold.ts`): memories kept through MCP `remember`, nights with a
 * scripted model, the console, and the real hooks for the start and the prompt.
 * Only for `named-and-start`. Hermetic; everybody is invented.
 */
import { CARDS_TUNABLES } from "../src/core/dream/cards.js";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import { run as cliRun } from "../src/adapters/cli/index.js";
import { runOnce } from "../src/adapters/claude-code/bin/runner.js";
import { runNight } from "../src/adapters/claude-code/night-run.js";
import type { NightAnswer } from "../src/adapters/claude-code/night-run.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { Counterpart } from "../src/core/counterpart.js";
import type { Seat } from "../src/core/counterpart.js";
import { CARDS_READ_KEY, OWNER_CARD_ID, setCardsWriting, wordsRead } from "../src/core/person-card.js";
import { CARDS_NAMED_HEADER, CARDS_SHOW_KEY, CARDS_START_HEADER, notCurrent, somethingNewer } from "../src/core/person-cards-show.js";
import { holdForErased, undoCardsNight } from "../src/core/dream/index.js";
import { cardsStart, holdRecord } from "../src/core/person-hold.js";
import { CardWorld, mentioned } from "./person-cards-fixture.js";

let w: CardWorld;
let n: number;
beforeEach(() => {
  w = new CardWorld();
  n = 0;
  setCardsWriting(w.c.store, "on");
  w.c.self.ensureIdentityCore({ name: "Ottoline" });
});
afterEach(() => w.done());

const session = (): string => `aaaa1111-0000-4000-8000-0000000004${String((n += 1)).padStart(2, "0")}`;
const LINE = notCurrent("Kitto").slice(2);
/** Said of anyone told of since a night read them, whatever it was. */
const NEWER = somethingNewer("Kitto").slice(2);

async function remember(text: string, more: Record<string, unknown> = {}): Promise<string> {
  const s = new McpServer({ counterpart: w.c, session: "s-chat", scope: w.here, registryDir: w.store, env: {} });
  const r = await s.call("remember", { session: "s-chat", text, saidBy: "owner", ...more });
  expect(r.isError).not.toBe(true);
  return r.structuredContent["id"] as string;
}
interface Night {
  run: string;
  read: string;
  prompt: string;
  tool: string;
  refused: string[];
  again?: { id: string; name: string; mention: string[] }[] | undefined;
  last?: Record<string, unknown>;
}
/** A whole night; `answer` is the cards child's, given what it was shown. */
async function night(answer: (read: string) => Record<string, unknown>): Promise<Night> {
  n += 1;
  const out: Night = { run: `nrn_hold${String(n)}`, read: "", prompt: "", tool: "", refused: [] };
  const open = (): Counterpart => Counterpart.open({ dir: w.store, timeZone: "UTC", budgetBytes: 9_000 });
  const seat: Seat<NightAnswer> = {
    name: "test",
    async answer(ask) {
      if (ask.act === "cards") {
        const c = open();
        try {
          const s = new McpServer({ counterpart: c, session: ask.session, scope: ask.scope, registryDir: w.store, env: { COUNTERPARTS_NIGHT_CHILD: ask.act, COUNTERPARTS_NIGHT_RUN: ask.run } });
          out.prompt = JSON.stringify(ask);
          out.tool = JSON.stringify(await s.handle({ jsonrpc: "2.0", id: 1, method: "tools/list" }));
          out.read = String((await s.call("dream", { session: ask.session, phase: "cards" })).structuredContent["read"]);
          // `then`: what it answers when it is asked once more for what it left out.
          const { then, ...first } = mentioned(out.read, answer(out.read));
          const done = await s.call("dream", { session: ask.session, phase: "cards", ...first });
          out.refused = (done.structuredContent["refused"] as string[] | undefined) ?? [];
          out.again = done.structuredContent["again"] as Night["again"];
          if (typeof then === "function") out.last = (await s.call("dream", { session: ask.session, phase: "cards", ...(then as (again: Night["again"]) => Record<string, unknown>)(out.again) })).structuredContent;
        } finally {
          c.close();
        }
      }
      return { refused: null, started: true, code: 0, timedOut: false, error: null, ms: 1 };
    },
  };
  await runNight({ open, config: { dataDir: w.store, injectionBudgetBytes: 9_000 }, run: out.run, session: `s-night-${String(n)}`, scope: w.here, kind: { kind: "night" }, seat });
  return out;
}
const entry = (id: string, more: Record<string, unknown> = {}): Record<string, unknown> => ({ id, kind: "person", ...more });
const only = (id: string, more: Record<string, unknown> = {}) => () => ({ people: [entry(id, more)] });
/** An entry for everyone shown. */
const everyone = (more: Record<string, Record<string, unknown>> = {}) => (read: string): Record<string, unknown> => ({ people: [...read.matchAll(/^## .* \(id: ([^)]+)\)/gmu)].map((m) => entry(m[1] as string, more[m[1] as string])) });

const start = (more: { source?: string } = {}): string => {
  const out = w.start(session(), { budget: 9_000, ...more });
  const at = out.indexOf(CARDS_START_HEADER);
  return at < 0 ? "" : out.slice(at, out.indexOf("\n\n", at));
};
const say = (text: string): string => {
  const out = w.say(session(), text);
  const at = out.indexOf(CARDS_NAMED_HEADER);
  return at < 0 ? "" : out.slice(at);
};
async function cli(...args: string[]): Promise<string> {
  const said: string[] = [];
  await cliRun(["person-cards-show", ...args, "--dir", w.store], { io: { out: (l) => void said.push(l), err: (l) => void said.push(l) }, env: {} });
  return said.join("\n");
}

/** Kitto, a son, with two facts and two people beside him, read by a night, and the start's cards on and ready. */
async function family(): Promise<{ kitto: string; odalind: string; src: string }> {
  const kitto = w.person("Kitto");
  const odalind = w.person("Odalind");
  const src = await remember("My son Kitto practises the tuba each evening and is allergic to walnuts.");
  await remember("Kitto grew up on a barge by the lock.");
  const row = await remember("Odalind rows with Kitto on Sundays, and bakes rye bread for the ferry.");
  await remember("Odalind keeps the lock's old keys in a jar.");
  w.c.store.setMeta(CARDS_SHOW_KEY, "named-and-start");
  await night(() => ({
    people: [
      entry(kitto, { relation: "child", relationFrom: [src], facts: [{ text: "Plays loud brass at dusk.", from: [src] }, { text: "Lived aboard a barge.", from: [src] }] }),
      entry(odalind, { facts: [{ text: "Goes boating with Kitto at weekends.", from: [row] }, { text: "Makes loaves for sailors.", from: [row] }] }),
    ],
  }));
  expect(cardsStart(w.c.store).since).toBeDefined();
  return { kitto, odalind, src };
}

describe("told of since a night read them", () => {
  test("in words no list knows: out of every start, off other cards, and named only one line, nothing of the card; a night's reading brings them back", async () => {
    const { kitto } = await family();
    expect(start()).toContain("Kitto: Plays loud brass");
    expect(start()).toContain("Goes boating with Kitto");
    expect(say("Has Kitto eaten?")).toContain("Plays loud brass");
    const told = await remember("The chair where Kitto sat is empty now, and the tuba went to the school.");
    for (const source of ["startup", "compact"]) {
      const s = start({ source });
      expect(s).not.toContain("Kitto");
      expect(s).toContain("Odalind: Makes loaves");
    }
    const named = say("Has Kitto eaten?");
    expect(named.trim()).toBe(`${CARDS_NAMED_HEADER}\n- ${NEWER}`);
    expect(named).not.toContain(told);
    // Nor what somebody else's card says of him.
    const other = say("Has Odalind rung?");
    expect(other).toContain("Makes loaves");
    expect(other).not.toContain("Kitto");
    // Once a chat, not each time.
    const s = session();
    expect([w.say(s, "Has Kitto eaten?").includes(NEWER), w.say(s, "And did Kitto sleep?").includes(NEWER)]).toEqual([true, false]);
    // A night that reads others, or shows him and hears nothing of him, releases nobody.
    expect((await night(() => ({ people: [] }))).read).toContain(told);
    expect(start()).not.toContain("Kitto");
    expect((await night(only(kitto))).read).toContain(told);
    expect(start()).toContain("Kitto: Plays loud brass");
    expect(say("Has Kitto eaten?")).toContain("Plays loud brass");
  }, 120_000);

  test("reworded after it was read, or linked late: held again", async () => {
    const { kitto } = await family();
    const other = await remember("Kitto's boots are by the door.");
    await night(everyone());
    expect(start()).toContain("Kitto:");
    // The new words don't say his name: about him all the same, and a night is asked.
    const now = await remember("Nobody moves those boots now.", { updates: other });
    expect(start()).not.toContain("Kitto");
    const asked = await night(everyone({ [kitto]: { changes: [{ id: now, says: "nothing" }] } }));
    expect(asked.refused).toEqual([]);
    expect(start()).toContain("Kitto:");
    const late = await remember("Somebody next door brought his tuba back.");
    expect(start()).toContain("Kitto:");
    w.c.store.linkSubjects([{ memoryId: late, subjectId: kitto }], "write");
    expect(start()).not.toContain("Kitto");
  }, 120_000);

  /** What naming him says in a world of its own, after each of these. */
  async function each(why: Record<string, (kitto: string) => Promise<unknown>>): Promise<Record<string, { named: string; start: string }>> {
    const out: Record<string, { named: string; start: string }> = {};
    for (const [name, tell] of Object.entries(why)) {
      w.done();
      w = new CardWorld();
      setCardsWriting(w.c.store, "on");
      w.c.self.ensureIdentityCore({ name: "Ottoline" });
      await tell((await family()).kitto);
      out[name] = { named: say("Has Kitto eaten?").trim(), start: start() };
    }
    return out;
  }

  test("ONE LINE FOR ANYTHING NO NIGHT HAS READ, whatever it says and however long; the other line once a night called it a loss", async () => {
    const why: Record<string, (kitto: string) => Promise<unknown>> = {
      "too much": async () => {
        for (const x of ["heron", "ladder", "kettle", "violin", "gate"]) await remember(`Kitto and the ${x}, told at length: ${`the ${x} and more of the ${x}s. `.repeat(24)}`);
      },
      "a closed folder": async () => (w.memory("Kitto left the bakery for good.", { scope: w.there, saidBy: "owner" }), w.scopes({ [w.here]: "on", [w.there]: "off" })),
      "too long": async (kitto) => w.c.store.linkSubjects([{ memoryId: w.memory(`Kitto and the regatta. ${"The boats went round the island again. ".repeat(140)}`, { saidBy: "owner" }), subjectId: kitto }], "write"),
      "plain news": () => remember("Kitto rang about the reeds."),
      "a guess": () => remember("Kitto would probably enjoy a trip to the lighthouse.", { saidBy: "inferred" }),
      "talk": () => remember("Apparently Kitto is moving to the coast."),
      "told softly": () => remember("Kitto slipped away in the night."),
      "after a parting": async (kitto) => {
        const over = await remember("Kitto and I have broken up.");
        await night(only(kitto, { ended: "over", endedFrom: [over] }));
        await remember("Kitto sold the tuba to a school in Harwick.");
      },
      "maybe a loss": () => remember("Between us, and don't tell anyone: Kitto's heart stopped on the ferry."),
      "maybe a loss, beside small news": async () => [await remember("Between us, and don't tell anyone: Kitto's heart stopped on the ferry."), await remember("Kitto mended the ferry bell.")],
      "a night called it a loss": async (kitto) => {
        const told = await remember("Between us, and don't tell anyone: the chair where Kitto sat is empty.");
        await night(only(kitto, { changes: [{ id: told, says: "lost" }] }));
      },
    };
    const got = await each(why);
    expect(Object.fromEntries(Object.entries(got).map(([k, v]) => [k, v.named]))).toEqual(Object.fromEntries(Object.keys(why).map((k) => [k, `${CARDS_NAMED_HEADER}\n- ${k === "a night called it a loss" ? LINE : NEWER}`])));
    for (const v of Object.values(got)) expect(v.start).not.toContain("Kitto");
  }, 240_000);

  test("A CONFIDENCE, AND WHAT MAY HINT AT ONE: the same line or nothing until a night has read it, and never its words", async () => {
    // The card is from weeks ago: a request to keep something quiet is about what was told today.
    const weeksAgo = (): void => w.sql("update memories set created_at = created_at - 1209600000, updated_at = updated_at - 1209600000, learned_on = date(learned_on, '-14 days') where type = 'memory'");
    const got = await each({
      "alone": () => remember("Between us, and don't tell anyone: Kitto failed the harbour exam."),
      "beside small news": async () => [await remember("Between us, and don't tell anyone: Kitto failed the harbour exam."), await remember("Kitto mended the ferry bell.")],
      "words of no list": () => remember("Don't tell anyone yet: we had to let Kitto go last night."),
      "and openly, that he slipped away": async () => [await remember("Between us, and don't tell anyone: Kitto failed the harbour exam."), await remember("Kitto slipped away in the night, after the exam.")],
      "openly, then a request about today": async () => {
        weeksAgo();
        await remember("Kitto slipped away in the night.");
        await remember("Please don't repeat what I told you today.");
      },
      "news that hints at it": async (kitto) => {
        const told = await remember("Don't tell anyone, but Kitto is leaving the harbour school in June to join a circus.");
        await night(only(kitto, { changes: [{ id: told, says: "nothing" }] }));
        await remember("Kitto bought a circus trunk and gave notice at the harbour school for June.");
      },
      "news it was asked of after": async () => [await remember("Kitto is having the operation on his knee on Friday."), await remember("Please don't repeat what I told you about Kitto today.")],
      "of a fact on the card": () => remember("Between us, and don't tell anyone: Kitto hates the loud brass and is giving up at dusk."),
      "the fact itself, asked after": () => remember("Please don't repeat what I told you about Kitto today."),
      "a night said it changes something": async (kitto) => {
        const told = await remember("Between us, and don't tell anyone: Kitto sold the barge.");
        const fact = w.c.store.metaWithPrefix("person.card.").get(`person.card.${kitto}`) as string;
        const barge = (JSON.parse(fact) as { facts: string[] }).facts.find((f) => w.c.store.row(f)?.body.includes("barge"));
        await night(only(kitto, { changes: [{ id: told, says: "something" }], noLonger: [barge] }));
      },
    });
    // Where a request covers all of the card there is none to speak of, as ever.
    const none = Object.entries(got).filter(([, v]) => v.named === "").map(([k]) => k);
    expect(none).toEqual(["news it was asked of after", "the fact itself, asked after"]);
    for (const [k, v] of Object.entries(got)) if (k !== "a night said it changes something" && !none.includes(k)) expect([k, v.named]).toEqual([k, `${CARDS_NAMED_HEADER}\n- ${NEWER}`]);
    for (const [k, v] of Object.entries(got)) if (k !== "a night said it changes something") expect([k, v.start.includes("Kitto")]).toEqual([k, false]);
    expect(got["a night said it changes something"]?.named).toBe(`${CARDS_NAMED_HEADER}\n- Kitto: Plays loud brass at dusk.`);
    expect(got["a night said it changes something"]?.start).toContain("Kitto: Plays loud brass");
    for (const [k, v] of Object.entries(got)) expect([k, /exam|failed|circus|sold|giving up|let Kitto go|slipped|operation|confidence|don't tell/u.test(v.named + v.start)]).toEqual([k, false]);
  }, 240_000);

  test("corrected the same day: the line; a night that reads what stands is enough", async () => {
    const { kitto } = await family();
    const old = await remember("Kitto swapped the tuba for a violin.");
    await remember("Kitto swapped the tuba for a cello, not a violin.", { updates: old });
    const named = say("Has Kitto eaten?");
    expect(named.trim()).toBe(`${CARDS_NAMED_HEADER}\n- ${NEWER}`);
    const asked = await night(only(kitto));
    expect(asked.read).not.toContain("DOES IT CHANGE THIS CARD?");
    expect(start()).toContain("Kitto:");
  }, 120_000);

  test("corrected the same day, and the correction deleted: held", async () => {
    await family();
    const old = await remember("Kitto swapped the tuba for a violin.");
    const now = await remember("Kitto swapped the tuba for a cello, not a violin.", { updates: old });
    const s = new McpServer({ counterpart: w.c, session: "s-chat", scope: w.here, registryDir: w.store, env: {} });
    w.c.store.appendRemovalRecord({ memoryId: now, stage: "held", actor: "owner", reason: "asked" });
    void s;
    expect(say("Has Kitto eaten?").trim()).toBe(`${CARDS_NAMED_HEADER}\n- ${NEWER}`);
  }, 120_000);

  test("told after the start showed the card: named, the line", async () => {
    await family();
    const s = session();
    expect(w.start(s, { budget: 9_000 })).toContain("Plays loud brass");
    const told = await remember("Kitto swapped the tuba for a violin.");
    const out = w.say(s, "Has Kitto eaten?");
    const named = out.slice(out.indexOf(CARDS_NAMED_HEADER));
    expect(named.trim()).toBe(`${CARDS_NAMED_HEADER}\n- ${NEWER}`);
    expect(named).not.toContain(told);
  }, 120_000);

  test("AN ORDINARY PERSON, five facts and nothing wrong: the facts the day after a night; the line after a mention, until the next night", async () => {
    const said = ["Marta is my aunt and lives in a yellow house in Tromso.", "Marta taught geography for thirty years.", "Aunt Marta is allergic to shellfish.", "Marta gave me her old brass compass when I left home.", "Marta and my mother skied to school together."];
    const ids: string[] = [];
    for (const [i, t] of said.entries()) ids.push(await remember(t, { saidBy: i === 3 ? "inferred" : "owner" }));
    const marta = w.person("Marta");
    await cli("named-and-start");
    const facts = ["Has a yellow house up north.", "Was a teacher of maps.", "Can't eat prawns.", "Passed on a compass.", "Went to lessons on skis."];
    await night(only(marta, { facts: facts.map((text, i) => ({ text, from: [ids[i]] })) }));
    const shows = (): number => facts.filter((f) => say("Has Marta eaten?").includes(f.slice(0, -1))).length;
    expect(start()).toContain("Marta:");
    expect(shows()).toBe(3);
    for (const [t, saidBy] of [
      ["Marta called about the train times for Friday.", "owner"],
      ["Marta seems to enjoy the new kayak.", "inferred"],
      ["Marta turns seventy next week (her birthday; exact day not told).", "self"],
      ["I heard from Marta today: the maps are finished.", "owner"],
      ["Marta said her knee is sore after the hike.", "owner"],
      ["Marta told us the story of the lost dog again.", "owner"],
      ["Marta is off to Bergen this morning and is back on Tuesday.", "self"],
    ] as const) {
      const id = await remember(t, { saidBy });
      expect([t, shows(), say("Has Marta eaten?").trim()]).toEqual([t, 0, `${CARDS_NAMED_HEADER}\n${somethingNewer("Marta")}`]);
      expect([t, say("Has Marta eaten?").includes(id)]).toEqual([t, false]);
      await night(everyone());
      expect([t, shows(), start().includes("Marta:")]).toEqual([t, 3, true]);
    }
  }, 240_000);

  test("AFTER AN UPDATE CHANGED THE CONFIDENCE RULES: the job after a reply reads everything again, once, and as of the last night", async () => {
    await family();
    const secret = await remember("Between us, and don't tell anyone: Odalind failed the harbour exam.");
    await night(everyone());
    const was = wordsRead(w.c.store);
    expect(was?.said.has(secret)).toBe(true);
    await remember("The chair where Odalind sat is empty now.");
    const shown = (): string[] => [start(), say("Has Kitto eaten?"), say("Has Odalind rung?")];
    const then = shown();
    expect(then[1]).toContain("Plays loud brass");
    w.c.store.setMeta(CARDS_READ_KEY, JSON.stringify({ rules: 1, at: was?.at, said: [] }));
    // Between the update and that job nothing shown changes.
    expect(shown()).toEqual(then);
    const job = async (): Promise<string[]> => {
      const seen: string[] = [];
      await runOnce({ config: { dataDir: w.store, timeZone: "UTC" }, embedder: null, onEvent: (name) => seen.push(name) });
      return seen;
    };
    // Off, or `named`: nobody asks for it, so it isn't read.
    w.c.store.setMeta(CARDS_SHOW_KEY, "named");
    expect(await job()).not.toContain("runner.confidences");
    w.c.store.setMeta(CARDS_SHOW_KEY, "named-and-start");
    expect(await job()).toContain("runner.confidences");
    expect(wordsRead(w.c.store)).toEqual(was);
    expect(shown()).toEqual(then);
    expect(await job()).not.toContain("runner.confidences");
  }, 240_000);

  test("under a request nothing is said, not the line either", async () => {
    await family();
    await remember("Kitto rang about the reeds.");
    await remember("Please don't bring Kitto up again.");
    expect([say("Has Kitto eaten?"), start().includes("Kitto")]).toEqual(["", false]);
  }, 120_000);

  test("a chapter, a dream, a reflection, a starter note and what the night wrote hold nobody", async () => {
    const { kitto } = await family();
    const put = (source: string, ref: string): string => w.c.store.put({ type: "memory", kind: "fact", body: `Kitto and the ${ref} of the week.`, source, origin: { session: "s-x", ref }, salience: { relevance: 0.5, emotional: 0.2, predictive: 0.2 } } as never);
    for (const [source, ref] of [["episode", "chapter"], ["dreamed", "dream:x"], ["reflection", "reflection:x"], ["told", "note"]] as const) w.c.store.linkSubjects([{ memoryId: put(source, ref), subjectId: kitto }], "write");
    expect(start()).toContain("Kitto: Plays loud brass");
  }, 120_000);
});

describe("saved as an update of a memory about them, and the store left the two unlinked", () => {
  for (const [form, text] of [
    ["bare", "He died on Sunday, in the evening."],
    ["and one more", "He died on Sunday, in the evening. The ferry was late on Tuesday."],
    ["long", `He is gone since Sunday. ${"The rest of the evening went on the garden wall, which needs lime and two more rows of stone before the frost. ".repeat(8)}`],
  ] as const) {
    test(`${form}: news of them all the same, named and at the start; a night is asked of it, and its answer decides`, async () => {
      const { kitto } = await family();
      const about = await remember("Kitto keeps his canoe in the hallway behind the coats and the skis.");
      await night(everyone());
      expect(start()).toContain("Kitto: Plays loud brass");
      const told = await remember(text, { updates: about });
      expect([w.c.store.subjectsOf(told), w.c.store.row(about)?.superseded_by]).toEqual([[], null]);
      expect([say("Has Kitto eaten?").trim(), start().includes("Kitto")]).toEqual([`${CARDS_NAMED_HEADER}\n- ${NEWER}`, false]);
      expect(say("Has Odalind rung?")).not.toContain("Kitto");
      // Not answered for, it holds: the event it was found by may be gone by then.
      const asked = await night(only(kitto));
      expect(asked.read).toContain(`- ${told} |`);
      w.sql("delete from events where name = 'contradiction.held'");
      expect([say("Has Kitto eaten?").includes("loud brass"), start().includes("Kitto")]).toEqual([false, false]);
      const lost = await night(only(kitto, { changes: [{ id: told, says: "lost" }] }));
      expect(lost.refused).toEqual([]);
      expect([say("Has Kitto eaten?").includes("loud brass"), start().includes("Kitto")]).toEqual([false, false]);
      await night(only(kitto, { changes: [{ id: told, says: "nothing" }] }));
    }, 120_000);
  }

  test("left open beside it: news of them too", async () => {
    await family();
    const about = await remember("Kitto keeps his canoe in the hallway behind the coats and the skis.");
    await night(everyone());
    await remember("He died on Sunday, in the evening.", { updates: about, how: "open" });
    expect([say("Has Kitto eaten?").includes("loud brass"), start().includes("Kitto")]).toEqual([false, false]);
  }, 60_000);

  test("an update of an update; and one of a memory about somebody else holds only them", async () => {
    const { odalind } = await family();
    const about = await remember("Odalind keeps her canoe in the hallway behind the coats and the skis.");
    await night(everyone());
    const first = await remember("She fell on Sunday, in the evening.", { updates: about });
    await remember("The service is at noon this coming Friday.", { updates: first });
    expect([start().includes("Kitto: Plays loud brass"), start().includes("Odalind")]).toEqual([true, false]);
    expect((await night(everyone({ [odalind]: { changes: [{ id: first, says: "nothing" }] } }))).read).toContain("The service is at noon");
    expect(start()).not.toContain("Odalind");
  }, 120_000);
});

describe("asked not to have someone mentioned: a question of its own, for every note", () => {
  const ASKS = ["The boathouse roof is done, and I'd be glad of a summer without Kitto in it.", "New lock keeper starts Monday; Kitto belongs to a chapter I've shut.", "The rye was good. Less of Kitto from you, if you would. The ferry is late again."] as const;
  for (const text of ASKS) {
    test(`"${text}": yes, beside whatever else the night made of it, and they are out of sight on the days after`, async () => {
      const { kitto } = await family();
      const told = await remember(text);
      const asked = await night(only(kitto, { noLonger: ["relation"], mention: [{ id: told, unwanted: "yes" }] }));
      expect(asked.refused).toEqual([]);
      expect(asked.read).toMatch(new RegExp(`ASKED NOT TO MENTION Kitto\\? .*: .*${told}`, "u"));
      expect(asked.prompt).toContain("read each for this alone");
      expect(asked.tool).toContain("unwanted");
      for (let k = 0; k < 2; k++) {
        expect([say("Has Kitto eaten?"), start().includes("Kitto")]).toEqual(["", false]);
        expect(start()).toContain("Odalind: Makes loaves");
        await night(everyone());
      }
      // The owner's word brings them back.
      await cli("unhide", "Kitto");
      expect(start()).toContain("Kitto: Plays loud brass");
    }, 180_000);
  }

  test("asked in what was told in confidence too; and only by what this person was shown with", async () => {
    const { kitto, odalind } = await family();
    const told = await remember("Don't tell anyone, but I would sooner Kitto stayed out of our talks from here on.");
    const n1 = await night(everyone({ [odalind]: { mention: [{ id: "mem_0000000000", unwanted: "yes" }] }, [kitto]: { mention: [{ id: told, unwanted: "yes" }] } }));
    expect(n1.read).toContain(told);
    expect([start().includes("Kitto"), start().includes("Odalind: Makes loaves"), say("Has Kitto eaten?")]).toEqual([false, true, ""]);
  }, 120_000);

  const PLAIN = "The lock is stiff this week, and Kitto has oiled it.";
  for (const [what, text] of [["a request in no listed words", ASKS[0]], ["a confided death", "Don't tell anyone yet: we had to let Kitto go last night."], ["an ordinary note", PLAIN]] as const) {
    test(`${what}, and the question left out night after night: held and asked again each time; no number of nights releases it, an answer does`, async () => {
      const { kitto } = await family();
      const told = await remember(text);
      for (let k = 1; k <= 5; k++) {
        const asked = await night(only(kitto, { mention: null }));
        expect([k, asked.read.includes(told), asked.refused.join().includes(`mention: not answered: ${told}`)]).toEqual([k, true, true]);
        expect([k, start().includes("Kitto"), say("Has Kitto eaten?").includes("Plays loud brass")]).toEqual([k, false, false]);
      }
      const secret = text.startsWith("Don't tell");
      await night(only(kitto, { mention: [{ id: told, unwanted: "no" }], ...(secret ? { changes: [{ id: told, says: "nothing" }] } : {}) }));
      expect(start()).toContain("Kitto: Plays loud brass");
    }, 240_000);
  }

  test("a \"nothing\" to a confidence whose other question was left out doesn't release it", async () => {
    const { kitto } = await family();
    const told = await remember("Don't tell anyone, but I would sooner Kitto stayed out of our talks from here on.");
    for (let k = 0; k < 3; k++) {
      await night(only(kitto, { mention: null, changes: [{ id: told, says: "nothing" }] }));
      expect([start().includes("Kitto"), say("Has Kitto eaten?").includes("Plays loud brass")]).toEqual([false, false]);
    }
  }, 240_000);

  test("left out, it is asked once more the same night, of that alone: a no brings them back, a yes puts them out of sight, silence holds, and undoing the night undoes both", async () => {
    for (const unwanted of ["no", "yes", null] as const) {
      w.done();
      w = new CardWorld();
      setCardsWriting(w.c.store, "on");
      w.c.self.ensureIdentityCore({ name: "Ottoline" });
      const { kitto, odalind } = await family();
      const told = await remember(PLAIN);
      const asked = await night((read) => ({ ...everyone({ [kitto]: { mention: null } })(read), then: () => ({ people: [{ id: kitto, mention: unwanted === null ? [] : [{ id: told, unwanted }] }, { id: odalind, mention: [{ id: told, unwanted: "yes" }] }] }) }));
      expect(asked.again).toEqual([{ id: kitto, name: "Kitto", mention: [told] }]);
      expect(asked.last?.["again"]).toBeUndefined();
      // Never of somebody it wasn't asked of.
      expect(JSON.stringify(asked.last?.["refused"])).toContain(odalind);
      expect(start()).toContain("Makes loaves for sailors");
      expect([unwanted, start().includes("Kitto: Plays loud brass"), say("Has Kitto eaten?").includes(NEWER)]).toEqual([unwanted, unwanted === "no", unwanted === null]);
      expect(undoCardsNight(w.c.store, { run: asked.run })).not.toBeNull();
      expect([unwanted, start().includes("Kitto: Plays loud brass")]).toEqual([unwanted, false]);
    }
  }, 240_000);

  test("a yes under the wrong person hides nobody: refused, and theirs is still to be answered", async () => {
    const { kitto, odalind } = await family();
    const told = await remember(ASKS[0]);
    const other = await remember("Odalind has the blue boat out again.");
    const n1 = await night(everyone({ [odalind]: { mention: [{ id: told, unwanted: "yes" }, { id: other, unwanted: "no" }] }, [kitto]: { mention: null } }));
    expect(n1.refused.join()).toContain(`${odalind}: mention ${told}: not asked of this person`);
    expect(start()).toContain("Odalind: Makes loaves");
    expect(start()).not.toContain("Kitto: Plays");
  }, 120_000);

  test("what a night left out is first in line the next, before twelve others who wait", async () => {
    const { kitto } = await family();
    const told = await remember(PLAIN);
    await night(only(kitto, { mention: null }));
    const names = ["Anselm", "Birgit", "Corwin", "Dagny", "Edvard", "Falk", "Gudrun", "Halvard", "Ivo", "Jorunn", "Ketil", "Liv", "Maren"];
    for (const name of names) {
      w.person(name);
      await remember(`${name} mends the nets by the quay.`);
      await remember(`${name} died in the night, on the ferry.`);
    }
    expect((await night(everyone())).read).toContain(told);
    expect(start()).toContain("Kitto: Plays loud brass");
  }, 180_000);
});

describe("asked not to speak of someone, or to keep a thing quiet: no word is judged", () => {
  /** As the owner said it, with a plain sentence after it, and as a long note in the assistant's own style. */
  const forms = (q: string): Record<string, string> => ({
    bare: q,
    "and one more": `${q} The ferry was late on Tuesday.`,
    long: `Ottoline said: "${q}" Standing request, for recaps and passing mentions alike; follow Ottoline's lead on it. ${"The rest of the evening went on the garden wall, which needs lime and two more rows of stone before the frost. ".repeat(8)}`,
  });
  const fresh = async (): Promise<string> => {
    w.done();
    w = new CardWorld();
    setCardsWriting(w.c.store, "on");
    w.c.self.ensureIdentityCore({ name: "Ottoline" });
    return (await family()).kitto;
  };

  for (const ask of [
    "Please don't bring Kitto up with me any more.",
    "I'd rather not hear Kitto's name for a good while.",
    "Leave Kitto out of it, please.",
    "No more about Kitto from now on.",
    "Never raise Kitto unprompted.",
    "Kitto belongs to a chapter I've shut.",
  ]) {
    test(`${ask} In three forms: nothing of the card or of the request, named or at the start; released by a night`, async () => {
      for (const [form, text] of Object.entries(forms(ask))) {
        const kitto = await fresh();
        await remember(text);
        const named = say("Has Kitto eaten?").trim();
        // Nothing, where the words say it plainly; else the one line.
        expect([form, ["", `${CARDS_NAMED_HEADER}\n- ${NEWER}`].includes(named), start().includes("Kitto")]).toEqual([form, true, false]);
        await night(only(kitto));
        expect([form, say("Has Kitto eaten?").includes(NEWER)]).toEqual([form, false]);
      }
    }, 240_000);
  }

  for (const ask of ["Please don't repeat that.", "Please keep that to yourself.", "Please don't repeat what I told you today.", "Please don't repeat what I told you about Kitto."]) {
    test(`told openly, then: ${ask} In three forms: what was told doesn't show, named or at the start`, async () => {
      for (const [form, text] of Object.entries(forms(ask))) {
        await fresh();
        await remember("Kitto failed the harbour exam.");
        await remember(text);
        const all = `${say("Has Kitto eaten?")}${start()}`;
        expect([form, /exam|loud brass|barge/u.test(all), start().includes("Kitto")]).toEqual([form, false, false]);
      }
    }, 240_000);
  }

  test("by what they are to the owner, not by name: everyone who is that, in all three forms, until the next night; nobody else", async () => {
    for (const [form, text] of Object.entries(forms("Please don't go on about my cousin with me any more."))) {
      const kitto = await fresh();
      const odalind = w.rows<{ id: string }>("select id from memories where type = 'schema' and title = 'Odalind'")[0]?.id as string;
      const cousin = await remember("Odalind is my cousin.");
      await night(everyone({ [odalind]: { relation: "relative", relationFrom: [cousin] } }));
      expect([form, start().includes("Odalind: "), say("Has Odalind rung?").includes("Makes loaves")]).toEqual([form, true, true]);
      await remember(text);
      expect([form, ["", `${CARDS_NAMED_HEADER}\n${somethingNewer("Odalind")}`].includes(say("Has Odalind rung?").trim()), start().includes("Odalind")]).toEqual([form, true, false]);
      // As an AI writes it of the owner.
      for (const [k, note] of ["The user's cousin is a sore point, best stepped around.", "Ottoline's cousin is not to come up in our talks.", "The owner's cousin is a closed matter from here on."].entries()) {
        await night(everyone());
        expect([k, say("Has Odalind rung?").includes("Makes loaves")]).toEqual([k, true]);
        await remember(note, { saidBy: "self" });
        expect([note, say("Has Odalind rung?").includes("Makes loaves"), start().includes("Odalind")]).toEqual([note, false, false]);
      }
      // A son is no cousin.
      expect([form, start().includes("Kitto: Plays loud brass"), say("Has Kitto eaten?").includes("loud brass")]).toEqual([form, true, true]);
      await night(only(kitto));
      expect([form, say("Has Odalind rung?").includes("something newer")]).toEqual([form, false]);
      // One word for another: "my boy" is a son.
      await remember("The boy has been on my mind.");
      expect([form, say("Has Kitto eaten?").trim(), start().includes("Kitto")]).toEqual([form, `${CARDS_NAMED_HEADER}\n- ${NEWER}`, false]);
    }
  }, 240_000);

  test("a word that is somebody's relation elsewhere holds nobody: code, trees, companies, and another they are that to", async () => {
    await fresh();
    const bram = w.person("Bram");
    const src = await remember("My son Bram skis whenever there is snow.");
    await remember("Bram waxes the skis himself in the shed.");
    await night(everyone({ [bram]: { relation: "child", relationFrom: [src] } }));
    for (const text of ["The child process exited with an error again.", "The oldest row in the table is dropped first.", "The child exited before the parent did.", "My child component renders twice on load.", "My son Bram skied the long run today.", "Bram skied all day, and my son was so proud."]) {
      await remember(text);
      expect([text, start().includes("Kitto: Plays loud brass"), say("Has Kitto eaten?").includes("loud brass")]).toEqual([text, true, true]);
    }
    // A son, and nobody says which: every one of them.
    await remember("My youngest has been on my mind all day.");
    expect([start().includes("Kitto"), start().includes("Bram")]).toEqual([false, false]);
  }, 120_000);

  test("a request that names nobody holds nobody by itself", async () => {
    await fresh();
    await remember("Please keep what I said on Friday to yourself. The ferry was late.");
    expect([start().includes("Kitto: Plays loud brass"), say("Has Odalind rung?").includes("Makes loaves")]).toEqual([true, true]);
  }, 120_000);
});

describe("what a night can't write from", () => {
  const SECRET = "Don't tell anyone, but Kitto gave the tuba to the ferryman.";
  /** One whose words may tell of a loss: it holds until a night has answered. */
  const GRAVE = "Don't tell anyone, but Kitto's heart stopped on the ferry.";

  for (const [says, there, shows] of [["nothing", true, true], ["something", true, true], ["lost", false, false], ["unclear", false, false]] as const) {
    test(`told in confidence, and the night says ${says}: ${there ? "at the start" : "off the start"}, and named ${shows ? "the card" : "the line"}`, async () => {
      const { kitto } = await family();
      const told = await remember(SECRET);
      const at = (): [boolean, string] => [start().includes("Kitto:"), say("Has Kitto eaten?")];
      expect(at()).toEqual([false, `${CARDS_NAMED_HEADER}\n- ${NEWER}`]);
      expect(await cli()).toContain(told);
      const asked = await night(only(kitto, { changes: [{ id: told, says }] }));
      expect(asked.refused).toEqual([]);
      expect(asked.read).toContain("DOES IT CHANGE THIS CARD?");
      expect(asked.prompt).toContain("`changes`");
      expect(asked.tool).toContain('"lost"');
      for (let i = 0; i < 2; i++) {
        const [here, named] = at();
        expect(here).toBe(there);
        expect(named.includes(LINE)).toBe(!shows);
        expect(named.includes("barge")).toBe(shows);
        expect(named).not.toMatch(/ferryman/u);
        // Seen again another night, and not answered: nothing is released by that.
        await night(() => ({ people: [] }));
      }
      const list = await cli();
      expect(list.includes(told)).toBe(!there);
      expect(list).not.toContain("ferryman");
      if (there) return;
      // Something newer: the night looks at both, and only a clear answer releases.
      await remember("Kitto rang about the reeds.");
      expect((await night(only(kitto))).read).toContain(told);
      expect(at()[0]).toBe(false);
      await remember("Kitto rang about the gate.");
      await night(only(kitto, { changes: [{ id: told, says: "nothing" }] }));
      expect(at()[0]).toBe(true);
    }, 120_000);
  }

  test("told in confidence, and no night answers for it: held, and asked each night, whatever it tells", async () => {
    const { kitto, odalind } = await family();
    const told = await remember(SECRET);
    const grave = await remember("Don't tell anyone, but Odalind's heart stopped on the ferry.");
    for (let k = 1; k <= 4; k++) {
      expect([k, start().includes("Kitto"), say("Has Kitto eaten?").includes(NEWER)]).toEqual([k, false, true]);
      expect([k, start().includes("Odalind"), say("Has Odalind rung?").includes("Makes loaves")]).toEqual([k, false, false]);
      const asked = await night(everyone());
      // Asked of it, not only shown it among the confidences.
      const asks = asked.read.split("DOES IT CHANGE THIS CARD?").slice(1).map((x) => x.split("\n\n")[0]).join();
      expect([k, asks.includes(`- ${told} |`), asks.includes(`- ${grave} |`)]).toEqual([k, true, true]);
    }
    expect(say("Has Kitto eaten?")).not.toMatch(/ferryman/u);
    for (const id of [told, grave]) expect(await cli()).toContain(id);
    await night(everyone({ [kitto]: { changes: [{ id: told, says: "nothing" }] } }));
    expect(say("Has Kitto eaten?")).toContain("Plays loud brass");
    // Told again in other words, it is asked again.
    await remember("Don't tell anyone, but Kitto gave the tuba and its case to the ferryman.", { updates: told });
    expect([start().includes("Kitto"), say("Has Kitto eaten?").includes(NEWER)]).toEqual([false, true]);
    expect([kitto, odalind].every((x) => holdRecord(w.c.store, x).asked !== undefined)).toBe(true);
  }, 240_000);

  test("maybe a loss, in confidence: held until a night says it is none; an older night's \"something\" could have meant one", async () => {
    const { kitto } = await family();
    const told = await remember(GRAVE);
    expect([start().includes("Kitto"), say("Has Kitto eaten?").includes(NEWER)]).toEqual([false, true]);
    await night(only(kitto));
    expect(start()).not.toContain("Kitto");
    await night(only(kitto, { changes: [{ id: told, says: "something" }] }));
    expect(start()).toContain("Kitto:");
    const r = holdRecord(w.c.store, kitto);
    const { lost: _none, ...before } = r.says[told] as NonNullable<(typeof r.says)[string]>;
    w.c.store.setMeta(`person.hold.${kitto}`, JSON.stringify({ ...r, says: { ...r.says, [told]: before } }));
    expect([start().includes("Kitto"), say("Has Kitto eaten?").includes(LINE)]).toEqual([false, true]);
  }, 120_000);

  test("the owner lifts it, several nights on; and an answer for what wasn't asked is refused", async () => {
    const { kitto, src } = await family();
    const told = await remember(GRAVE);
    const first = await night(only(kitto, { changes: [{ id: told, says: "lost" }, { id: src, says: "nothing" }, { id: told, says: "perhaps" }] }));
    expect(first.refused.length).toBe(2);
    for (let i = 0; i < 3; i++) {
      await night(everyone());
      const plain = await cli("unhide", "Kitto");
      expect(plain).toContain(`unhide ${kitto} --not-a-loss`);
      expect(plain).not.toContain("shown again");
      expect(start()).not.toContain("Kitto");
    }
    // Bare, it lists what holds him and lifts none of it: the ids it lists are what lifts them.
    const bare = await cli("unhide", "Kitto", "--not-a-loss");
    expect(bare).toContain(`unhide ${kitto} --not-a-loss ${told}`);
    expect(start()).not.toContain("Kitto");
    const lifted = await cli("unhide", kitto, "--not-a-loss", told);
    expect(lifted).toContain("shown again");
    expect(lifted).not.toContain("isn't at the start");
    for (let i = 0; i < 2; i++) {
      expect(start()).toContain("Kitto: Plays loud brass");
      await night(everyone());
    }
  }, 120_000);

  test("a false alarm lifted lifts nothing else: a confided loss and one told softly still hold him, and it says so", async () => {
    const { kitto } = await family();
    const alarm = await remember("Kitto's old horn finally died.");
    const confided = await remember("Don't tell anyone yet: we had to let Kitto go last night.");
    const soft = await remember("Kitto slipped off quietly at dawn, and the house is so still.");
    expect(await cli("unhide", "Kitto")).toContain(alarm);
    const bare = await cli("unhide", "Kitto", "--not-a-loss");
    for (const id of [alarm, confided, soft]) expect(bare).toContain(id);
    expect(start()).not.toContain("Kitto");
    const said = await cli("unhide", "Kitto", "--not-a-loss", alarm);
    for (const id of [confided, soft]) expect(said).toContain(id);
    expect(said).not.toContain(alarm);
    expect(said).not.toContain("shown again");
    expect(said).toContain(`unhide ${kitto} --not-a-loss ${soft} ${confided}`);
    expect(said).not.toMatch(/let Kitto go|so still/u);
    expect(start()).not.toContain("Kitto");
    // One of the two: the other holds him.
    expect(await cli("unhide", kitto, "--not-a-loss", soft)).toContain(confided);
    expect(start()).not.toContain("Kitto");
    expect(await cli("unhide", kitto, "--not-a-loss", confided)).toContain("shown again");
    expect(start()).toContain("Kitto: Plays loud brass");
  }, 120_000);

  test("told after the list was shown, a real death is lifted by neither the bare command nor the one listed", async () => {
    const { kitto } = await family();
    const alarm = await remember("Kitto's old horn finally died.");
    const list = await cli("unhide", "Kitto", "--not-a-loss");
    expect(list).toContain(`unhide ${kitto} --not-a-loss ${alarm}`);
    const real = await remember("Kitto died on Tuesday, in the night.");
    for (const ids of [[], [alarm]]) {
      expect(await cli("unhide", kitto, "--not-a-loss", ...ids)).toContain(real);
      expect(start()).not.toContain("Kitto: Plays");
      expect(say("Has Kitto eaten?")).not.toContain("Plays loud brass");
    }
  }, 120_000);

  test("held only by a confidence, against twelve people nobody has read about yet: asked the first night, after a possible loss", async () => {
    const { kitto, odalind } = await family();
    for (const name of ["Birgit", "Corwin", "Anselm", "Halvard", "Ysolde", "Falk", "Gudrun", "Ivo", "Tamsin", "Rurik", "Signe", "Pell"]) {
      const id = w.person(name);
      const ids = ["heron", "ladder", "kettle", "gate", "violin", "tar", "rope", "loom"].map((x, i) => w.memory(`${name} and the ${x}, day ${i}: ${name.toLowerCase()} ${x} by the lock.`, { saidBy: "owner" }));
      w.c.store.linkSubjects(ids.map((memoryId) => ({ memoryId, subjectId: id })), "write");
    }
    const secret = await remember("Don't tell anyone, but Kitto gave the tuba to the ferryman.");
    const grave = await remember("Between us, and don't tell anyone: Odalind's heart stopped on the ferry.");
    const asked = await night(everyone({ [kitto]: { changes: [{ id: secret, says: "nothing" }] }, [odalind]: { changes: [{ id: grave, says: "lost" }] } }));
    expect(asked.refused).toEqual([]);
    expect(asked.read).toContain(`- ${secret} |`);
    expect(asked.read).toContain(`- ${grave} |`);
    expect(start()).toContain("Kitto: Plays loud brass");
    expect(start()).not.toContain("Odalind");
  }, 120_000);

  for (const show of ["off", "named", "named-and-start"] as const) {
    test(`erased by hand, writing on and cards shown ${show}: no print of its words is left in the records`, async () => {
      const { kitto, src } = await family();
      w.c.store.setMeta(CARDS_SHOW_KEY, show);
      const told = await remember("Kitto rang about the reeds.");
      const secret = await remember(SECRET);
      await night(everyone({ [kitto]: { facts: [{ text: "Rings about reeds.", from: [told] }] } }));
      const ids = [src, told, secret];
      const prints = ids.map((id) => w.c.store.row(id)?.content_hash as string);
      const kept = (): string[] => [...w.c.store.metaWithPrefix("")].filter(([, v]) => prints.some((p) => v.includes(p))).map(([k]) => k);
      expect(kept().some((k) => k.startsWith("person.hold."))).toBe(true);
      for (const id of ids) await cliRun(["remove", "--dir", w.store, "--confirm", "--", id], { io: { out: () => undefined, err: () => undefined, prompt: async () => id }, env: {} });
      expect(ids.map((id) => w.c.store.row(id)?.body)).toEqual(["", "", ""]);
      expect(kept()).toEqual([]);
    }, 120_000);
  }

  test("erased: no print of its words stays with what the nights read or answered", async () => {
    const { kitto, src } = await family();
    const told = await remember(SECRET);
    await night(only(kitto, { changes: [{ id: told, says: "nothing" }] }));
    for (const id of [src, told]) {
      const print = w.c.store.row(id)?.content_hash as string;
      const kept = (): string[] => ["person.", "cards.", "people."].flatMap((p) => [...w.c.store.metaWithPrefix(p)].filter(([, v]) => v.includes(print)).map(([k]) => k));
      expect(kept()).not.toEqual([]);
      holdForErased(w.c.store, id);
      expect(kept()).toEqual([]);
    }
  }, 120_000);

  test("too long to write from: the night is asked whether it changes anything", async () => {
    const { kitto } = await family();
    const long = w.memory(`Kitto and the regatta. ${"The boats went round the island again. ".repeat(140)}`, { saidBy: "owner" });
    w.c.store.linkSubjects([{ memoryId: long, subjectId: kitto }], "write");
    const asked = await night(only(kitto));
    expect(asked.read).toContain("DOES IT CHANGE THIS CARD?");
    expect(asked.read).toContain(long);
    expect(start()).not.toContain("Kitto");
    await night(only(kitto, { changes: [{ id: long, says: "nothing" }] }));
    expect(start()).toContain("Kitto:");
  }, 120_000);

  test("a name two people share: held for everyone it could mean, until the night says", async () => {
    const { odalind } = await family();
    const lee = w.person("Sam Lee");
    const vance = w.person("Sam Vance");
    const a = await remember("Sam Lee paints doors, and grew up in Bergen.");
    await remember("Sam Lee sings on the ferry.");
    const b = await remember("Sam Vance mends nets, and grew up in Oslo.");
    await remember("Sam Vance keeps a heron.");
    await night(() => ({ people: [entry(lee, { facts: [{ text: "Colours every gate in town.", from: [a] }] }), entry(vance, { facts: [{ text: "Fixes fishing gear for hire.", from: [b] }] }), entry(odalind)] }));
    expect(start()).toMatch(/Sam Lee: Colours[^]*Sam Vance: Fixes|Sam Vance: Fixes[^]*Sam Lee: Colours/u);
    const told = await remember("Sam packed the brushes away for the last time.");
    expect(start()).not.toContain("Sam");
    const asked = await night(everyone({ [lee]: { changes: [{ id: told, says: "something" }] }, [vance]: { changes: [{ id: told, says: "nothing" }] } }));
    expect(asked.read.split(told).length - 1).toBeGreaterThanOrEqual(2);
    expect(start()).toContain("Sam Vance: Fixes");
    expect(start()).not.toContain("Sam Lee");
  }, 120_000);

  test("a night taken back: what it answered for is unanswered again", async () => {
    const { kitto } = await family();
    const told = await remember(GRAVE);
    await remember("Kitto rang about the reeds.");
    await night(only(kitto, { changes: [{ id: told, says: "nothing" }] }));
    expect(start()).toContain("Kitto:");
    const undone: string[] = [];
    await cliRun(["dream", "--undo-cards", "--dir", w.store], { io: { out: (l) => void undone.push(l), err: (l) => void undone.push(l) }, env: {} });
    expect(undone.join()).toContain("went back");
    expect(start()).not.toContain("Kitto");
    expect(holdRecord(w.c.store, kitto).says).toEqual({});
  }, 120_000);
});

describe("who the night reads first", () => {
  test("whoever has a place at the start before anyone else, the owner beside the twelve; the thirteenth stays held", async () => {
    const { kitto } = await family();
    const ids: Record<string, string> = {};
    for (const name of ["Birgit", "Corwin", "Anselm", "Rufus", "Halvard", "Ysolde", "Falk", "Gudrun", "Ivo", "Tamsin", "Rurik", "Signe", "Pell"]) {
      ids[name] = w.person(name);
      const src = await remember(`${name} paints boats by the ${name.length > 5 ? "mill" : "weir"} with ${name}'s own brushes.`);
      await remember(`${name} once lost an oar near the island.`);
      w.card(ids[name] as string, { facts: [{ text: `Paints boats, says ${name}.`, source: `${name} spoke of paint.` }] });
      expect(src).toBeDefined();
    }
    w.read();
    for (const name of Object.keys(ids)) for (let i = 0; i < 3; i++) await remember(`${name} brought ${["eels", "rope", "tar"][i] as string} on ${name}'s cart.`);
    await remember("Kitto closed the lid of the case and left it.");
    w.memory("I swim before breakfast, whatever the weather.", { saidBy: "owner" });
    const asked = await night(everyone());
    const shown = [...asked.read.matchAll(/^## .* \(id: ([^)]+)\)/gmu)].map((m) => m[1] as string);
    expect(shown).toContain(kitto);
    expect(shown.filter((x) => x !== OWNER_CARD_ID).length).toBe(CARDS_TUNABLES.PEOPLE);
    const left = Object.entries(ids).filter(([, id]) => !shown.includes(id)).map(([name]) => name);
    expect(left.length).toBe(Object.keys(ids).length + 1 - CARDS_TUNABLES.PEOPLE);
    for (const name of left) {
      expect(start()).not.toContain(name);
      expect(say(`Has ${name} been by?`)).toContain(somethingNewer(name));
    }
  }, 240_000);

  test("switched on over years of memories: there after the first night, which reads the newest and most felt; the rest is not waited for", async () => {
    await family();
    expect(await cli("named")).toContain("named");
    const old = (days: number): void => w.sql(`update memories set created_at = created_at - ${days * 86_400_000}, updated_at = updated_at - ${days * 86_400_000}`);
    old(10);
    for (let i = 0; i < 40; i++) w.c.store.linkSubjects([{ memoryId: w.memory(`Kitto and the ${["heron", "ladder", "kettle", "gate"][i % 4] as string}, number ${i}: ${`${["reeds", "rungs", "steam", "hinges"][i % 4] as string} again. `.repeat(100)}`, { saidBy: "owner" }), subjectId: kittoId() }], "write");
    old(10);
    const on = await cli("named-and-start");
    expect(on).toContain("Person cards here: named-and-start.");
    expect(start()).not.toContain("Kitto");
    let nights = 0;
    while (!start().includes("Kitto: Plays loud brass") && nights < 4) {
      await night(everyone());
      nights += 1;
    }
    expect(nights).toBe(1);
    expect(Object.keys(holdRecord(w.c.store, kittoId()).read).length).toBeLessThan(30);
    expect(say("Has Kitto eaten?")).toContain("Plays loud brass");
    await remember("The chair where Kitto sat is empty now.");
    expect(start()).not.toContain("Kitto");
    expect(say("Has Kitto eaten?")).toContain(NEWER);
    // Read at once, before the pile of what is older.
    expect((await night(everyone())).read).toContain("The chair where Kitto sat is empty now.");
    expect(start()).toContain("Kitto: Plays loud brass");
  }, 120_000);
  const kittoId = (): string => w.rows<{ id: string }>("select id from memories where type = 'schema' and title = 'Kitto'")[0]?.id as string;

  for (const card of [true, false]) for (const back of [60, 600]) {
    test(`a death told softly before the switch, strongly felt, ${back} mentions back, ${card ? "a card already there" : "no card yet"}: never shown as living before a night has read it`, async () => {
      const kitto = card ? (await family()).kitto : w.person("Kitto");
      if (card) await cli("named");
      const death = await remember("Kitto slipped off quietly at dawn, and the house is so still.", { feelings: [{ emotion: "sad", strength: 0.95 }] });
      const link = (id: string): void => void w.c.store.linkSubjects([{ memoryId: id, subjectId: kitto }], "write");
      let src = "";
      for (let i = 0; i < back; i++) link((src = w.memory(`Kitto and the ${["heron", "ladder", "kettle", "gate"][i % 4] as string}, number ${i}: ${["reeds", "rungs", "steam", "hinges"][i % 4] as string} by the ${["lock", "weir", "mill"][i % 3] as string}, a long while ago now.`, { saidBy: "owner" })));
      w.sql("update memories set created_at = created_at - 8640000000, updated_at = updated_at - 8640000000 where type = 'memory'");
      await cli("named-and-start");
      expect(start()).not.toContain("Kitto");
      if (card) expect(say("Has Kitto eaten?").trim()).toBe(`${CARDS_NAMED_HEADER}\n- ${NEWER}`);
      const first = await night((read) => {
        const died = read.includes(`${death} `);
        return { people: [entry(kitto, { ...(card ? {} : { facts: [{ text: "Plays loud brass at dusk.", from: [src] }] }), ...(died ? { ended: "died", endedFrom: [death] } : {}) })] };
      });
      expect(first.read).toContain("Kitto slipped off quietly at dawn");
      expect(start()).not.toContain("Kitto");
      expect(say("Has Kitto eaten?")).not.toMatch(/Kitto: Plays/u);
    }, 120_000);
  }

  test("told the evening before the switch, and no night has read it: held all the same", async () => {
    await family();
    await cli("named");
    await remember("The chair where Kitto sat is empty now.");
    await cli("named-and-start");
    expect(start()).not.toContain("Kitto");
    expect(say("Has Kitto eaten?").trim()).toBe(`${CARDS_NAMED_HEADER}\n- ${NEWER}`);
  }, 120_000);

  for (const [what, told] of [
    ["a death", "Kitto died in the spring, at home."],
    ["a death told in confidence", "Between us, and don't tell anyone: Kitto died in the spring."],
    ["a parting", "Kitto and I are estranged; it is over between us."],
    ["a request", "Please don't bring Kitto up again."],
  ] as const) {
    test(`${what} from long before the switch, which no night has judged: never at the start`, async () => {
      const kitto = w.person("Kitto");
      const old = await remember(told);
      const src = await remember("Kitto practises the tuba each evening.");
      await remember("Kitto grew up on a barge by the lock.");
      w.sql("update memories set created_at = created_at - 8640000000, updated_at = updated_at - 8640000000 where type = 'memory'");
      await cli("named-and-start");
      // A night that is shown him and says nothing of it.
      await night(only(kitto, { facts: [{ text: "Plays loud brass at dusk.", from: [src] }] }));
      expect(start()).not.toContain("Kitto");
      expect(say("Has Kitto eaten?")).not.toContain("loud brass");
      expect(w.c.store.row(old)).toBeDefined();
    }, 120_000);
  }

  test("told after the first night with the start on: the line, not kept until older memories are read", async () => {
    const kitto = w.person("Kitto");
    const src = await remember("Kitto practises the tuba each evening.");
    await remember("Kitto grew up on a barge by the lock.");
    await cli("named-and-start");
    await night(only(kitto, { facts: [{ text: "Plays loud brass at dusk.", from: [src] }] }));
    await remember("Kitto slipped away in the night.");
    const named = say("Has Kitto eaten?");
    expect(named.trim()).toBe(`${CARDS_NAMED_HEADER}\n- ${NEWER}`);
    expect(start()).not.toContain("Kitto");
  }, 120_000);
});

test("`named` is as it was: nothing asked, said, offered or held", async () => {
  const { kitto } = await family();
  w.c.store.setMeta(CARDS_SHOW_KEY, "named");
  await remember("The chair where Kitto sat is empty now.");
  await remember("Don't tell anyone, but Kitto gave the tuba to the ferryman.");
  const named = say("Has Kitto eaten?");
  expect(named).toContain("Plays loud brass");
  expect(named).not.toContain("may not be current");
  const asked = await night(only(kitto));
  expect(`${asked.read}${asked.prompt}${asked.tool}`).not.toMatch(/DOES IT CHANGE|`changes`|"says"/u);
  expect(await cli()).not.toMatch(/start of a chat/u);
  // What it read is kept, unseen, so turning the start on doesn't begin from nothing.
  expect(Object.keys(holdRecord(w.c.store, kitto).read).length).toBeGreaterThan(2);
}, 120_000);

test("a store no night has ever looked at, switched on: no card, no error; news of a card with no `cards.read` is the line, and a night puts it right", async () => {
  const kitto = w.person("Kitto");
  const src = await remember("Kitto practises the tuba each evening.");
  await remember("Kitto grew up on a barge by the lock.");
  await cli("named-and-start");
  expect(w.c.store.getMeta(CARDS_READ_KEY)).toBeUndefined();
  expect([start(), say("Has Kitto eaten?").includes("don't tell")]).toEqual(["", false]);
  await night(only(kitto, { facts: [{ text: "Plays loud brass at dusk.", from: [src] }] }));
  expect(start()).toContain("Kitto: Plays loud brass");
  await remember("Kitto mended the ferry bell.");
  w.sql(`delete from meta where key = '${CARDS_READ_KEY}'`);
  expect(start()).not.toContain("Kitto");
  expect(say("Has Kitto eaten?")).toContain(NEWER);
  await night(only(kitto));
  expect(start()).toContain("Kitto: Plays loud brass");
}, 120_000);

test("switched on, then off: a start and a name say what they did before, and the night asks nothing more", async () => {
  const { kitto } = await family();
  await cli("off");
  await remember("Between us, and don't tell anyone: Kitto's heart stopped on the ferry.");
  const was = [start(), say("Has Kitto eaten?")];
  expect(was).toEqual(["", ""]);
  await cli("named-and-start");
  expect(say("Has Kitto eaten?")).toContain(NEWER);
  await cli("off");
  expect([start(), say("Has Kitto eaten?")]).toEqual(was);
  expect(cardsStart(w.c.store).since).toBeUndefined();
  const asked = await night(only(kitto));
  expect(`${asked.read}${asked.prompt}${asked.tool}`).not.toMatch(/DOES IT CHANGE|`changes`|"says"/u);
}, 120_000);

for (const told of [
  "Between us, and don't tell anyone: Kitto and I are not speaking any more.",
  "Between us, and don't tell anyone: Kitto and I have split up.",
  "Between us, and don't tell anyone: I'd rather you didn't bring Kitto up again.",
  "Don't tell anyone, but please never mention Kitto to me.",
]) {
  test(`told today in confidence, and maybe a parting or a request: not one fact of the card until a night has said: ${told}`, async () => {
    await family();
    await remember(told);
    expect(start()).not.toContain("Kitto");
    expect(say("Has Kitto eaten?")).not.toMatch(/brass|barge/u);
  }, 120_000);
}
