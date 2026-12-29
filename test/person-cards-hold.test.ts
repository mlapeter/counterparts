/**
 * NEWS NO NIGHT HAS READ HOLDS THE CARD (PEOPLE-2, decision 24;
 * `core/person-hold.ts`): memories kept through MCP `remember`, nights with a
 * scripted model, the console, and the real hooks for the start and the prompt.
 * Only for `named-and-start`. Hermetic; everybody is invented.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import { run as cliRun } from "../src/adapters/cli/index.js";
import { runOnce } from "../src/adapters/claude-code/bin/runner.js";
import { runNight } from "../src/adapters/claude-code/night-run.js";
import type { NightAnswer } from "../src/adapters/claude-code/night-run.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { Counterpart } from "../src/core/counterpart.js";
import type { Seat } from "../src/core/counterpart.js";
import { CARDS_READ_KEY, OWNER_CARD_ID, setCardsWriting, wordsRead } from "../src/core/person-card.js";
import { CARDS_NAMED_HEADER, CARDS_SHOW_KEY, CARDS_START_HEADER, MAY_NOT_BE_CURRENT, TOLD_LATELY, TOLD_SINCE, notCurrent } from "../src/core/person-cards-show.js";
import { holdForErased } from "../src/core/dream/index.js";
import { cardsStart, holdRecord } from "../src/core/person-hold.js";
import { CardWorld } from "./person-cards-fixture.js";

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

async function remember(text: string, more: Record<string, unknown> = {}): Promise<string> {
  const s = new McpServer({ counterpart: w.c, session: "s-chat", scope: w.here, registryDir: w.store, env: {} });
  const r = await s.call("remember", { session: "s-chat", text, saidBy: "owner", ...more });
  expect(r.isError).not.toBe(true);
  return r.structuredContent["id"] as string;
}
interface Night {
  read: string;
  prompt: string;
  tool: string;
  refused: string[];
}
/** A whole night; `answer` is the cards child's, given what it was shown. */
async function night(answer: (read: string) => Record<string, unknown>): Promise<Night> {
  n += 1;
  const out: Night = { read: "", prompt: "", tool: "", refused: [] };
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
          const done = await s.call("dream", { session: ask.session, phase: "cards", ...answer(out.read) });
          out.refused = (done.structuredContent["refused"] as string[] | undefined) ?? [];
        } finally {
          c.close();
        }
      }
      return { refused: null, started: true, code: 0, timedOut: false, error: null, ms: 1 };
    },
  };
  await runNight({ open, config: { dataDir: w.store, injectionBudgetBytes: 9_000 }, run: `nrn_hold${String(n)}`, session: `s-night-${String(n)}`, scope: w.here, kind: { kind: "night" }, seat });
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
  test("in words no list knows: out of every start, off other cards, and named only with all of it beside the card; a night's reading brings them back", async () => {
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
    // The card as it is, then that it may no longer be so, then what was told, whole and dated.
    const lines = named.trim().split("\n");
    expect(lines.slice(0, 2)).toEqual([CARDS_NAMED_HEADER, expect.stringMatching(/^- Kitto: (?=.*Plays loud brass at dusk)(?=.*Lived aboard a barge)/u)]);
    expect(lines.slice(-2)).toEqual([TOLD_SINCE, expect.stringMatching(/^ {2}Told \d{4}-\d\d-\d\d /u)]);
    expect(lines.at(-1)).toContain(`[${told}]: The chair where Kitto sat is empty now, and the tuba went to the school.`);
    expect(named).not.toContain(LINE);
    // Nor what somebody else's card says of him.
    const other = say("Has Odalind rung?");
    expect(other).toContain("Makes loaves");
    expect(other).not.toContain("Kitto");
    // Once a chat, not each time.
    const s = session();
    expect([w.say(s, "Has Kitto eaten?").includes(TOLD_SINCE), w.say(s, "And did Kitto sleep?").includes(TOLD_SINCE)]).toEqual([true, false]);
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
    const late = await remember("The boy next door brought his tuba back.");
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

  test("WHAT CAN'T BE SAID: the card, and one word under it that some may not be current, the same whatever the reason; if it may be a loss, the line alone", async () => {
    const small: Record<string, (kitto: string) => Promise<unknown>> = {
      "too much": async () => {
        for (const x of ["heron", "ladder", "kettle", "violin", "gate"]) await remember(`Kitto and the ${x}, told at length: ${`the ${x} and more of the ${x}s. `.repeat(24)}`);
      },
      "a closed folder": async () => (w.memory("Kitto left the bakery for good.", { scope: w.there, saidBy: "owner" }), w.scopes({ [w.here]: "on", [w.there]: "off" })),
      "too long": async (kitto) => w.c.store.linkSubjects([{ memoryId: w.memory(`Kitto and the regatta. ${"The boats went round the island again. ".repeat(140)}`, { saidBy: "owner" }), subjectId: kitto }], "write"),
    };
    const why: Record<string, (kitto: string) => Promise<unknown>> = {
      "maybe a loss": () => remember("Between us, and don't tell anyone: Kitto's heart stopped on the ferry."),
      "maybe a loss, beside small news": async () => [await remember("Between us, and don't tell anyone: Kitto's heart stopped on the ferry."), await remember("Kitto mended the ferry bell.")],
      "a night called it a loss": async (kitto) => {
        const told = await remember("Between us, and don't tell anyone: the chair where Kitto sat is empty.");
        await night(only(kitto, { changes: [{ id: told, says: "lost" }] }));
      },
      "maybe a loss, told in a closed folder": async () => (w.memory("Kitto slipped away in the night.", { scope: w.there, saidBy: "owner" }), w.scopes({ [w.here]: "on", [w.there]: "off" })),
      "strongly felt, in words of no list": () => remember("Don't tell anyone yet: we had to let Kitto go last night.", { feelings: [{ emotion: "sad", strength: 0.9 }] }),
      "strongly felt, by somebody else's word": () => remember("Apparently Kitto was too tired to go on.", { feelings: [{ emotion: "sad", strength: 0.9 }] }),
      "too much, and one of them maybe a loss": async () => {
        await remember(`Kitto slipped away in the night. ${"The house by the lock is still. ".repeat(24)}`);
        for (const x of ["heron", "ladder", "kettle", "violin", "gate"]) await remember(`Kitto and the ${x}, told at length: ${`the ${x} and more of the ${x}s. `.repeat(24)}`);
      },
    };
    const some = await each(small);
    for (const [k, v] of Object.entries(some)) {
      expect([k, v.start.includes("Kitto"), v.named.startsWith(`${CARDS_NAMED_HEADER}\n- Kitto: Plays loud brass at dusk. Lived aboard a barge.\n`), v.named.endsWith(`\n${MAY_NOT_BE_CURRENT}`)]).toEqual([k, false, true, true]);
      expect(v.named).not.toMatch(/bakery|regatta/u);
    }
    const got = await each(why);
    expect(Object.fromEntries(Object.entries(got).map(([k, v]) => [k, v.named]))).toEqual(Object.fromEntries(Object.keys(why).map((k) => [k, `${CARDS_NAMED_HEADER}\n- ${LINE}`])));
    for (const v of Object.values(got)) expect(v.start).not.toContain("Kitto");
  }, 480_000);

  test("A CONFIDENCE LEAVES OUT ITSELF AND WHAT WOULD GIVE IT AWAY: named, the rest of the card shows, with a word that it may not be current; the start waits for a night", async () => {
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
    const bare = "- Kitto: Plays loud brass at dusk. Lived aboard a barge.";
    // Openly told, and it hints at a confidence: never the card as if nothing had been said.
    for (const k of ["alone", "words of no list", "news that hints at it"]) expect([k, got[k]?.named]).toEqual([k, `${CARDS_NAMED_HEADER}\n${bare}\n${MAY_NOT_BE_CURRENT}`]);
    for (const k of ["and openly, that he slipped away", "openly, then a request about today", "news it was asked of after"]) expect([k, got[k]?.named]).toEqual([k, `${CARDS_NAMED_HEADER}\n- ${LINE}`]);
    for (const [k, v] of Object.entries(got)) if (k !== "a night said it changes something") expect([k, v.start.includes("Kitto")]).toEqual([k, false]);
    expect(got["beside small news"]?.named).toContain("Kitto mended the ferry bell.");
    expect(got["of a fact on the card"]?.named).toBe(`${CARDS_NAMED_HEADER}\n- Kitto: Lived aboard a barge.\n${MAY_NOT_BE_CURRENT}`);
    expect(got["the fact itself, asked after"]).toEqual({ named: expect.not.stringMatching(/loud brass|barge/u), start: expect.not.stringMatching(/loud brass|barge/u) });
    expect(got["a night said it changes something"]?.named).toBe(`${CARDS_NAMED_HEADER}\n- Kitto: Plays loud brass at dusk.`);
    expect(got["a night said it changes something"]?.start).toContain("Kitto: Plays loud brass");
    for (const [k, v] of Object.entries(got)) expect([k, /exam|failed|circus|sold|giving up|let Kitto go|slipped|operation|confidence|don't tell/u.test(v.named + v.start)]).toEqual([k, false]);
  }, 240_000);

  test("corrected the same day: only what stands is news, and it is shown; a night that reads it is enough", async () => {
    const { kitto } = await family();
    const old = await remember("Kitto swapped the tuba for a violin.");
    const now = await remember("Kitto swapped the tuba for a cello, not a violin.", { updates: old });
    const named = say("Has Kitto eaten?");
    expect(named).toContain("Plays loud brass");
    expect(named).toContain(`[${now}]: Kitto swapped the tuba for a cello, not a violin.`);
    expect([named.includes(old), named.includes(LINE)]).toEqual([false, false]);
    const asked = await night(only(kitto));
    expect(asked.read).not.toContain("DOES IT CHANGE THIS CARD?");
    expect(start()).toContain("Kitto:");
  }, 120_000);

  test("corrected the same day, and the correction deleted: a word that it may not be current, and neither telling", async () => {
    await family();
    const old = await remember("Kitto swapped the tuba for a violin.");
    const now = await remember("Kitto swapped the tuba for a cello, not a violin.", { updates: old });
    const s = new McpServer({ counterpart: w.c, session: "s-chat", scope: w.here, registryDir: w.store, env: {} });
    w.c.store.appendRemovalRecord({ memoryId: now, stage: "held", actor: "owner", reason: "asked" });
    void s;
    expect(say("Has Kitto eaten?")).toBe(`${CARDS_NAMED_HEADER}\n- Kitto: Plays loud brass at dusk. Lived aboard a barge.\n${MAY_NOT_BE_CURRENT}`);
    expect(start()).not.toContain("Kitto");
  }, 120_000);

  test("after a parting the news under the card is as plain as the card: nothing of living together", async () => {
    const { kitto } = await family();
    const over = await remember("Kitto and I have broken up.");
    await night(only(kitto, { ended: "over", endedFrom: [over] }));
    const plain = await remember("Kitto sold the tuba to a school in Harwick.");
    expect(say("Has Kitto eaten?")).toContain(plain);
    await remember("I still love Kitto and dream of us kissing on the barge.");
    const named = say("Has Kitto eaten?");
    expect(named).toContain("sold the tuba");
    expect(named.split("\n").at(-1)).toBe(MAY_NOT_BE_CURRENT);
    expect(named).not.toContain("kissing");
  }, 120_000);

  test("told after the start showed the card: named, the news is said, and no fact twice", async () => {
    await family();
    const s = session();
    expect(w.start(s, { budget: 9_000 })).toContain("Plays loud brass");
    const told = await remember("Kitto swapped the tuba for a violin.");
    const out = w.say(s, "Has Kitto eaten?");
    const named = out.slice(out.indexOf(CARDS_NAMED_HEADER));
    expect(named).toContain(TOLD_SINCE);
    expect(named).toContain(told);
    expect(named).not.toContain("Plays loud brass");
    expect(named).not.toContain(LINE);
  }, 120_000);

  test("too much of it to show: the newest that fits, and a word that there is more", async () => {
    await family();
    for (let i = 0; i < 6; i++) await remember(`Kitto and the ${["heron", "ladder", "kettle", "gate", "violin", "ferry"][i] as string}, told at length: ${`${["reeds", "rungs", "steam", "hinges", "strings", "ropes"][i] as string} and more of them. `.repeat(20)}`);
    const named = say("Has Kitto eaten?");
    expect(named).toContain("Kitto and the ferry, told at length");
    expect(named).not.toContain("Kitto and the heron, told at length");
    expect(named.split("\n").at(-1)).toBe(MAY_NOT_BE_CURRENT);
  }, 120_000);

  test("told in a folder that is closed here: none of it, and a word that the card may not be current", async () => {
    await family();
    w.memory("Kitto left the bakery for good.", { scope: w.there, saidBy: "owner" });
    w.scopes({ [w.here]: "on", [w.there]: "off" });
    const named = say("Has Kitto eaten?");
    expect(named).toContain(MAY_NOT_BE_CURRENT);
    expect(named).not.toMatch(/bakery/u);
  }, 120_000);

  test("WHOSE WORDS: said when it wasn't the owner, a guess too; talk, or somebody else's word on an illness or on what he is like is left out, with a word that there is more", async () => {
    w.whose = true;
    const { kitto } = await family();
    const read = w.c.store.getMeta(`person.hold.${kitto}`) as string;
    const cases: readonly (readonly [string, string, string | null])[] = [
      ["Kitto is ill today, so no tuba.", "owner", ""],
      ["Kitto told me he has asthma and needs a new inhaler.", "owner", ""],
      ["Odalind told me Kitto won the rowing cup.", "owner", ""],
      ["I suggested the cello to Kitto, and we chose one together.", "self", " (I said)"],
      ["Kitto seems depressed lately.", "inferred", null],
      ["Kitto would probably enjoy a trip to the lighthouse.", "inferred", " (inferred)"],
      ["Kitto looks depressed to me these days.", "self", null],
      ["Odalind told me Kitto has cancer.", "owner", null],
      ["Odalind tells me Kitto has cancer.", "owner", null],
      ["Odalind mentions Kitto is depressed again.", "owner", null],
      ["Kitto tells me he has asthma.", "owner", ""],
      ["My sister said Kitto has epilepsy.", "owner", null],
      ["I was told Kitto is in rehab.", "owner", null],
      ["Apparently Kitto is moving to the coast.", "owner", null],
      ["Odalind says Kitto is a selfish liar.", "owner", null],
      ["Kitto told me he has epilepsy and hates people knowing.", "owner", null],
    ];
    const got: Record<string, string | null> = {};
    for (const [text, saidBy] of cases) {
      const id = await remember(text, { saidBy });
      const named = say("Has Kitto eaten?").trim();
      const line = named.split("\n").at(-1) as string;
      got[text] = !named.includes(TOLD_SINCE) && !named.includes(id) && named.includes("Plays loud brass") && line === MAY_NOT_BE_CURRENT ? null : (new RegExp(`^  Told [\\d-]+(.*) \\[${id}\\]: `, "u").exec(line)?.[1] ?? `?? ${named}`);
      // Answered for, so the next stands alone.
      const r = JSON.parse(w.c.store.getMeta(`person.hold.${kitto}`) ?? read) as { says: Record<string, unknown> };
      w.c.store.setMeta(`person.hold.${kitto}`, JSON.stringify({ ...r, says: { ...r.says, [id]: { hash: w.c.store.row(id)?.content_hash, says: "nothing", at: Date.now() } } }));
    }
    expect(got).toEqual(Object.fromEntries(cases.map(([t, , want]) => [t, want])));
  }, 240_000);

  test("AN ORDINARY PERSON, five facts and nothing wrong: the facts, the day after a night and after each ordinary mention", async () => {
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
      expect([t, shows(), say("Has Marta eaten?").includes(`[${id}]: ${t}`)]).toEqual([t, 3, true]);
    }
    await night(everyone());
    expect(shows()).toBe(3);
    expect(say("Has Marta eaten?")).not.toContain(TOLD_SINCE);
    expect(start()).toContain("Marta:");
  }, 240_000);

  test("nobody noted who said it: so it says, and an illness is left out", async () => {
    const { kitto } = await family();
    const id = w.memory("Kitto swapped the tuba for a violin.");
    w.c.store.linkSubjects([{ memoryId: id, subjectId: kitto }], "write");
    expect(say("Has Kitto eaten?")).toMatch(new RegExp(`Told [\\d-]+ \\(speaker unknown\\) \\[${id}\\]: Kitto swapped`, "u"));
    w.c.store.linkSubjects([{ memoryId: w.memory("Kitto has cancer."), subjectId: kitto }], "write");
    const named = say("Has Kitto eaten?");
    expect([named.includes("Kitto swapped"), named.includes("cancer"), named.endsWith(MAY_NOT_BE_CURRENT)]).toEqual([true, false, true]);
  }, 120_000);

  test("AFTER AN UPDATE CHANGED THE CONFIDENCE RULES: the line until the job after a reply has read everything again, once, and as of the last night", async () => {
    await family();
    const secret = await remember("Between us, and don't tell anyone: Odalind failed the harbour exam.");
    await night(everyone());
    const was = wordsRead(w.c.store);
    expect(was?.said.has(secret)).toBe(true);
    await remember("Kitto swapped the tuba for a violin.");
    expect(say("Has Kitto eaten?")).toContain("for a violin");
    w.c.store.setMeta(CARDS_READ_KEY, JSON.stringify({ rules: 1, at: was?.at, said: [] }));
    expect(say("Has Kitto eaten?").trim()).toBe(`${CARDS_NAMED_HEADER}\n- ${LINE}`);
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
    expect(say("Has Kitto eaten?")).toContain("for a violin");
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

describe("what a night can't write from", () => {
  const SECRET = "Don't tell anyone, but Kitto gave the tuba to the ferryman.";
  /** One whose words may tell of a loss: it holds until a night has answered. */
  const GRAVE = "Don't tell anyone, but Kitto's heart stopped on the ferry.";

  for (const [says, there, shows] of [["nothing", true, true], ["something", true, true], [null, false, true], ["lost", false, false], ["unclear", false, false]] as const) {
    test(`told in confidence, and the night says ${says ?? "nothing at all of it"}: ${there ? "at the start" : "off the start"}, and named ${shows ? "the card" : "the line"}`, async () => {
      const { kitto } = await family();
      const told = await remember(SECRET);
      const at = (): [boolean, string] => [start().includes("Kitto:"), say("Has Kitto eaten?")];
      expect(at()).toEqual([false, expect.stringContaining("barge")]);
      expect(await cli()).toContain(told);
      const asked = await night(only(kitto, says === null ? {} : { changes: [{ id: told, says }] }));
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

  test("maybe a loss, in confidence: held until a night says it is none; an older night's \"something\" could have meant one", async () => {
    const { kitto } = await family();
    const told = await remember(GRAVE);
    expect([start().includes("Kitto"), say("Has Kitto eaten?").includes(LINE)]).toEqual([false, true]);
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
    const said = await cli("unhide", "Kitto", "--not-a-loss");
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
  test("whoever has a place at the start before anyone else, the owner beside the five; the sixth stays held", async () => {
    const { kitto } = await family();
    const ids: Record<string, string> = {};
    for (const name of ["Birgit", "Corwin", "Anselm", "Rufus", "Halvard", "Ysolde"]) {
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
    expect(shown.filter((x) => x !== OWNER_CARD_ID).length).toBe(5);
    const left = Object.entries(ids).filter(([, id]) => !shown.includes(id)).map(([name]) => name);
    expect(left.length).toBe(2);
    for (const name of left) {
      expect(start()).not.toContain(name);
      expect(say(`Has ${name} been by?`)).toContain(TOLD_SINCE);
    }
  }, 120_000);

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
    expect(say("Has Kitto eaten?")).toContain(TOLD_SINCE);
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
      // Named, never the card alone: with this beside it, or only the line.
      if (card) expect(say("Has Kitto eaten?")).toMatch(/Kitto slipped off quietly at dawn|may not be current/u);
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
    expect(say("Has Kitto eaten?")).toContain("The chair where Kitto sat is empty now.");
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

  test("a loss told softly in confidence before the switch, strongly felt: off the start until a night has been asked of it", async () => {
    const kitto = w.person("Kitto");
    const told = await remember("Don't tell anyone yet: we had to let Kitto go last night.", { feelings: [{ emotion: "sad", strength: 0.9 }] });
    const src = await remember("Kitto practises the tuba each evening.");
    await remember("Kitto grew up on a barge by the lock.");
    const far: string[] = [];
    for (let i = 0; i < 12; i++) far.push(w.memory(`Kitto and the ${["heron", "ladder", "kettle", "gate"][i % 4] as string}, number ${i}: ${["reeds", "rungs", "steam", "hinges"][i % 4] as string} by the lock.`, { saidBy: "owner" }));
    w.c.store.linkSubjects(far.map((memoryId) => ({ memoryId, subjectId: kitto })), "write");
    w.sql("update memories set created_at = created_at - 8640000000, updated_at = updated_at - 8640000000 where type = 'memory'");
    await cli("named-and-start");
    await night(only(kitto, { facts: [{ text: "Plays loud brass at dusk.", from: [src] }] }));
    expect(start()).not.toContain("Kitto");
    const asked = await night(only(kitto, { changes: [{ id: told, says: "lost" }] }));
    expect(asked.read).toContain(`- ${told} |`);
    expect(asked.refused).toEqual([]);
    expect(start()).not.toContain("Kitto");
    expect(say("Has Kitto eaten?")).toContain(LINE);
  }, 120_000);

  test("told after the first night with the start on: said beside the card, not kept until older memories are read", async () => {
    const kitto = w.person("Kitto");
    const src = await remember("Kitto practises the tuba each evening.");
    await remember("Kitto grew up on a barge by the lock.");
    await cli("named-and-start");
    await night(only(kitto, { facts: [{ text: "Plays loud brass at dusk.", from: [src] }] }));
    await remember("Kitto slipped away in the night.");
    const named = say("Has Kitto eaten?");
    expect(named).toContain(`${TOLD_SINCE}\n`);
    expect(named).toContain("Kitto slipped away in the night.");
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
  expect(say("Has Kitto eaten?")).toContain(LINE);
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
  expect(say("Has Kitto eaten?")).toContain(LINE);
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

/** Said in other words, as the start leaves out what the wake says. Two facts from one memory, the first from another too; and the first memory corrected about the second. */
async function corrected(more: { news?: string; second?: boolean } = {}): Promise<{ kitto: string; both: string; other: string; news: string }> {
  const kitto = w.person("Kitto");
  const both = await remember("Kitto works nights at the lighthouse and keeps his canoe in the hallway.");
  const other = await remember("Kitto works nights at the lighthouse, so he sleeps until noon.");
  w.c.store.setMeta(CARDS_SHOW_KEY, "named-and-start");
  await night(only(kitto, { facts: [{ text: "Has the late shift up on the rocks.", from: more.second === false ? [both] : [both, other] }, { text: "Stores a boat indoors.", from: [both] }] }));
  expect(start()).toContain("Has the late shift up on the rocks");
  return { kitto, both, other, news: await remember(more.news ?? "Kitto moved the canoe to the boathouse.", { updates: both }) };
}

describe("a memory behind every fact is corrected", () => {
  test("named the same day: what was told is said, and nothing of what it corrects; that night the true fact is read again and comes back", async () => {
    const { kitto, both, other, news } = await corrected();
    const named = say("Has Kitto eaten?");
    expect(named).toBe(`${CARDS_NAMED_HEADER}\n- Kitto:\n${TOLD_LATELY}\n  Told ${w.c.store.row(news)?.learned_on ?? ""} [${news}]: Kitto moved the canoe to the boathouse.`);
    expect(start()).not.toContain("Kitto");
    const asked = await night(only(kitto, { facts: [{ text: "Has the late shift up on the rocks.", from: [other] }, { text: "Stores a boat by the water.", from: [news] }] }));
    expect(asked.refused).toEqual([]);
    expect(asked.read).toContain(`${other} |`);
    expect(asked.read).toContain(`${news} |`);
    expect(asked.read).not.toContain(`${both} |`);
    for (const said of [start(), say("Has Kitto eaten?")]) {
      expect(said).toContain("Has the late shift up on the rocks");
      expect(said).toContain("Stores a boat by the water");
      expect(said).not.toMatch(/hallway|indoors/u);
    }
    // Once: it isn't read over again every night.
    await remember("Kitto rang about the reeds.");
    expect((await night(only(kitto))).read).not.toMatch(new RegExp(`^- ${other} `, "mu"));
  }, 120_000);

  test("a night that gives no answer: still said when named, and read again the next night", async () => {
    const { kitto, other, news } = await corrected();
    await night(() => ({ people: [] }));
    expect(say("Has Kitto eaten?")).toContain(`[${news}]: Kitto moved the canoe to the boathouse.`);
    expect(start()).not.toContain("Kitto");
    const asked = await night(only(kitto, { facts: [{ text: "Has the late shift up on the rocks.", from: [other] }] }));
    expect(asked.read).toContain(`${other} |`);
    expect(start()).toContain("Has the late shift up on the rocks");
  }, 120_000);

  test("one fact falls and one stands: the true part is read again", async () => {
    const kitto = w.person("Kitto");
    const hall = await remember("Kitto keeps his canoe in the hallway and mends nets for the ferry.");
    const nets = await remember("Kitto mends nets for the ferry every spring.");
    const reeds = await remember("Kitto plays the oboe on the quay.");
    w.c.store.setMeta(CARDS_SHOW_KEY, "named-and-start");
    await night(only(kitto, { facts: [{ text: "Repairs fishing gear for sailors.", from: [hall, nets] }, { text: "Is a woodwind player.", from: [reeds] }] }));
    await remember("Kitto moved the canoe to the boathouse.", { updates: hall });
    expect(say("Has Kitto eaten?")).toMatch(/Is a woodwind player[^]*Told since[^]*boathouse/u);
    expect((await night(only(kitto, { facts: [{ text: "Repairs fishing gear for sailors.", from: [nets] }] }))).read).toContain(`${nets} |`);
    expect(start()).toMatch(/Repairs fishing gear/u);
  }, 120_000);

  for (const [what, news, shows] of [
    ["a confidence", "Between us, and don't tell anyone: Kitto sold the canoe to pay a debt.", "line"],
    ["a death", "Kitto died this morning, at the lighthouse.", ""],
    ["a softly told death, in confidence", "Between us, and don't tell anyone: Kitto's heart stopped on the ferry.", "line"],
    ["a request", "Please don't bring Kitto up again.", ""],
    ["naming nobody", "The canoe went to the boathouse.", "line"],
    ["talk of an illness", "Odalind says Kitto has epilepsy and can't use the canoe.", "line"],
  ] as const) {
    test(`corrected by ${what}: ${shows === "" ? "nothing" : "the neutral line"}, and never its words`, async () => {
      await corrected({ news });
      const named = say("Has Kitto eaten?");
      expect(named).toBe(shows === "" ? "" : `${CARDS_NAMED_HEADER}\n- ${LINE}`);
      expect(start()).not.toContain("Kitto");
    }, 120_000);
  }

  test("news that hints at a confidence is left out here too", async () => {
    const { kitto } = await corrected();
    await remember("Between us, and don't tell anyone: Kitto moved the canoe because he is leaving the lighthouse.");
    expect(say("Has Kitto eaten?")).not.toMatch(/canoe|boathouse|leaving/u);
    expect(kitto).toBeDefined();
  }, 120_000);

  test("`named`: nothing is said the same day, as ever, and a night reads the rest again", async () => {
    const { kitto, other } = await corrected();
    await cli("named");
    expect(say("Has Kitto eaten?")).toBe("");
    expect((await night(only(kitto, { facts: [{ text: "Has the late shift up on the rocks.", from: [other] }] }))).read).toContain(`${other} |`);
    expect(say("Has Kitto eaten?")).toContain("Has the late shift up on the rocks");
  }, 120_000);
});
