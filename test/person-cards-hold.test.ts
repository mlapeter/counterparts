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
import { cardRecord, CARDS_READ_KEY, OWNER_CARD_ID, setCardsWriting, wordsRead } from "../src/core/person-card.js";
import { namedCards, CARDS_NAMED_HEADER, CARDS_SHOW_KEY, CARDS_START_HEADER, TOLD_SINCE, notCurrent } from "../src/core/person-cards-show.js";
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
  expect(cardsStart(w.c.store).ready).toBeDefined();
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

  test("THE LINE HAS ONE SHAPE, whatever the reason: a confidence, one beside small news, too much, a closed folder, too long, a shared name, what a night said", async () => {
    const shapes: Record<string, string> = {};
    const why: Record<string, (kitto: string) => Promise<unknown>> = {
      confidence: () => remember("Between us, and don't tell anyone: Kitto failed the harbour exam."),
      "a confidence and small news": async () => [await remember("Between us, and don't tell anyone: Kitto failed the harbour exam."), await remember("Kitto mended the ferry bell.")],
      "too much": async () => {
        for (const x of ["heron", "ladder", "kettle", "violin", "gate"]) await remember(`Kitto and the ${x}, told at length: ${`the ${x} and more of the ${x}s. `.repeat(24)}`);
      },
      "a closed folder": async () => (w.memory("Kitto left the bakery for good.", { scope: w.there, saidBy: "owner" }), w.scopes({ [w.here]: "on", [w.there]: "off" })),
      "too long": async (kitto) => w.c.store.linkSubjects([{ memoryId: w.memory(`Kitto and the regatta. ${"The boats went round the island again. ".repeat(140)}`, { saidBy: "owner" }), subjectId: kitto }], "write"),
      "a hint at a confidence": async (kitto) => {
        const told = await remember("Don't tell anyone, but Kitto is leaving the harbour school in June to join a circus.");
        await night(only(kitto, { changes: [{ id: told, says: "nothing" }] }));
        expect(say("Has Kitto eaten?")).toContain("Plays loud brass");
        await remember("Kitto bought a circus trunk and gave notice at the harbour school for June.");
      },
      "a night said something": async (kitto) => {
        const told = await remember("Between us, and don't tell anyone: Kitto failed the harbour exam.");
        await night(only(kitto, { changes: [{ id: told, says: "something" }] }));
      },
    };
    for (const [name, tell] of Object.entries(why)) {
      w.done();
      w = new CardWorld();
      setCardsWriting(w.c.store, "on");
      w.c.self.ensureIdentityCore({ name: "Ottoline" });
      await tell((await family()).kitto);
      shapes[name] = say("Has Kitto eaten?").trim();
    }
    expect(shapes).toEqual(Object.fromEntries(Object.keys(why).map((k) => [k, `${CARDS_NAMED_HEADER}\n- ${LINE}`])));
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

  test("corrected the same day, and the correction deleted: held", async () => {
    await family();
    const old = await remember("Kitto swapped the tuba for a violin.");
    const now = await remember("Kitto swapped the tuba for a cello, not a violin.", { updates: old });
    const s = new McpServer({ counterpart: w.c, session: "s-chat", scope: w.here, registryDir: w.store, env: {} });
    w.c.store.appendRemovalRecord({ memoryId: now, stage: "held", actor: "owner", reason: "asked" });
    void s;
    expect(say("Has Kitto eaten?").trim()).toBe(`${CARDS_NAMED_HEADER}\n- ${LINE}`);
  }, 120_000);

  test("after a parting the news under the card is as plain as the card: nothing of living together", async () => {
    const { kitto } = await family();
    const over = await remember("Kitto and I have broken up.");
    await night(only(kitto, { ended: "over", endedFrom: [over] }));
    const plain = await remember("Kitto sold the tuba to a school in Harwick.");
    expect(say("Has Kitto eaten?")).toContain(plain);
    await remember("I still love Kitto and dream of us kissing on the barge.");
    expect(say("Has Kitto eaten?").trim()).toBe(`${CARDS_NAMED_HEADER}\n- ${LINE}`);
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

  test("too much of it to show: the line alone", async () => {
    await family();
    for (let i = 0; i < 6; i++) await remember(`Kitto and the ${["heron", "ladder", "kettle", "gate", "violin", "ferry"][i] as string}, told at length: ${`${["reeds", "rungs", "steam", "hinges", "strings", "ropes"][i] as string} and more of them. `.repeat(20)}`);
    const named = say("Has Kitto eaten?");
    expect(named.trim().split("\n")).toEqual([CARDS_NAMED_HEADER, `- ${LINE}`]);
  }, 120_000);

  test("told in a folder that is closed here: the line alone", async () => {
    await family();
    w.memory("Kitto left the bakery for good.", { scope: w.there, saidBy: "owner" });
    w.scopes({ [w.here]: "on", [w.there]: "off" });
    const named = say("Has Kitto eaten?");
    expect(named).toContain(LINE);
    expect(named).not.toMatch(/bakery|barge|tuba/u);
  }, 120_000);

  test("WHOSE WORDS: said when it wasn't the owner; a guess, talk, or somebody else's word on an illness or on what he is like is the line", async () => {
    w.whose = true;
    const { kitto } = await family();
    const read = w.c.store.getMeta(`person.hold.${kitto}`) as string;
    const cases: readonly (readonly [string, string, string | null])[] = [
      ["Kitto is ill today, so no tuba.", "owner", ""],
      ["Kitto told me he has asthma and needs a new inhaler.", "owner", ""],
      ["Odalind told me Kitto won the rowing cup.", "owner", ""],
      ["I suggested the cello to Kitto, and we chose one together.", "self", " (I said)"],
      ["Kitto seems depressed lately.", "inferred", null],
      ["Kitto would probably enjoy a trip to the lighthouse.", "inferred", null],
      ["Kitto looks depressed to me these days.", "self", null],
      ["Odalind told me Kitto has cancer.", "owner", null],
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
      got[text] = named === `${CARDS_NAMED_HEADER}\n- ${LINE}` ? null : (new RegExp(`^  Told [\\d-]+(.*) \\[${id}\\]: `, "u").exec(line)?.[1] ?? `?? ${named}`);
      // Answered for, so the next stands alone.
      const r = JSON.parse(w.c.store.getMeta(`person.hold.${kitto}`) ?? read) as { says: Record<string, unknown> };
      w.c.store.setMeta(`person.hold.${kitto}`, JSON.stringify({ ...r, says: { ...r.says, [id]: { hash: w.c.store.row(id)?.content_hash, says: "nothing", at: Date.now() } } }));
    }
    expect(got).toEqual(Object.fromEntries(cases.map(([t, , want]) => [t, want])));
  }, 240_000);

  test("nobody noted who said it: so it says, and an illness is the line", async () => {
    const { kitto } = await family();
    const id = w.memory("Kitto swapped the tuba for a violin.");
    w.c.store.linkSubjects([{ memoryId: id, subjectId: kitto }], "write");
    expect(say("Has Kitto eaten?")).toMatch(new RegExp(`Told [\\d-]+ \\(speaker unknown\\) \\[${id}\\]: Kitto swapped`, "u"));
    w.c.store.linkSubjects([{ memoryId: w.memory("Kitto has cancer."), subjectId: kitto }], "write");
    expect(say("Has Kitto eaten?").trim()).toBe(`${CARDS_NAMED_HEADER}\n- ${LINE}`);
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

  for (const [says, back] of [["nothing", true], ["something", false], ["unclear", false], [null, false]] as const) {
    test(`told in confidence, and the night says ${says ?? "nothing at all of it"}`, async () => {
      const { kitto } = await family();
      const told = await remember(SECRET);
      const at = (): [boolean, string] => [start().includes("Kitto:"), say("Has Kitto eaten?")];
      expect(at()[0]).toBe(false);
      const before = at()[1];
      expect(before.trim()).toBe(`${CARDS_NAMED_HEADER}\n- ${LINE}`);
      expect(before).not.toMatch(/ferryman|gave|confidence|Plays/u);
      const asked = await night(only(kitto, says === null ? {} : { changes: [{ id: told, says }] }));
      expect(asked.refused).toEqual([]);
      expect(asked.read).toContain("DOES IT CHANGE THIS CARD?");
      expect(asked.prompt).toContain("`changes`");
      expect(asked.tool).toContain('"says"');
      for (let i = 0; i < 3; i++) {
        const [there, named] = at();
        expect(there).toBe(back);
        expect(named.includes(LINE)).toBe(!back);
        expect(named).not.toMatch(/ferryman/u);
        if (says === "something") expect(named.trim().split("\n")).toEqual([CARDS_NAMED_HEADER, `- ${LINE}`]);
        // Seen again another night, and not answered: nothing is released by that.
        await night(() => ({ people: [] }));
      }
      const list = await cli();
      expect(list.includes(told)).toBe(!back);
      expect(list).not.toContain("ferryman");
      if (back) return;
      // Something newer: the night looks at both, and only a clear answer releases.
      await remember("Kitto rang about the reeds.");
      const again = await night(only(kitto));
      expect(again.read).toContain(told);
      expect(at()[0]).toBe(false);
      await remember("Kitto rang about the gate.");
      await night(only(kitto, { changes: [{ id: told, says: "nothing" }] }));
      expect(at()[0]).toBe(true);
    }, 120_000);
  }

  test("the owner lifts it, several nights on; and an answer for what wasn't asked is refused", async () => {
    const { kitto, src } = await family();
    const told = await remember(SECRET);
    const first = await night(only(kitto, { changes: [{ id: told, says: "something" }, { id: src, says: "nothing" }, { id: told, says: "perhaps" }] }));
    expect(first.refused.length).toBe(2);
    for (let i = 0; i < 3; i++) {
      await night(everyone());
      const plain = await cli("unhide", "Kitto");
      expect(plain).toContain(`unhide ${kitto} --not-a-loss`);
      expect(plain).not.toContain("shown again");
      expect(start()).not.toContain("Kitto");
    }
    const lifted = await cli("unhide", "Kitto", "--not-a-loss");
    expect(lifted).toContain("shown again");
    expect(lifted).not.toContain("isn't at the start");
    for (let i = 0; i < 2; i++) {
      expect(start()).toContain("Kitto: Plays loud brass");
      await night(everyone());
    }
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
    const told = await remember(SECRET);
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

describe("what could hurt someone if it were forgotten", () => {
  const WORTH = "Still worth knowing, as you said on ";
  const LONG = async (): Promise<void> => {
    for (const x of ["heron", "ladder", "kettle", "violin", "gate"]) await remember(`Kitto and the ${x}, told at length: ${`the ${x} and more of the ${x}s. `.repeat(24)}`);
  };
  /** Kitto, and one fact of what `said` told, marked. */
  async function marked(said: string, text: string, more: Record<string, unknown> = {}, extra: Record<string, unknown> = {}): Promise<{ kitto: string; id: string; refused: string[] }> {
    const { kitto } = await family();
    const id = await remember(said, more);
    const r = await night(everyone({ [kitto]: { facts: [{ text, from: [id], safety: true, ...extra }] } }));
    return { kitto, id, refused: r.refused };
  }

  test("an allergy: beside the line when the news is too much, as it was told and when; nothing else in the present tense", async () => {
    const { kitto } = await marked("Kitto is allergic to walnuts.", "Allergic to walnuts.");
    await LONG();
    const lines = say("Has Kitto eaten?").trim().split("\n");
    expect(lines).toEqual([CARDS_NAMED_HEADER, `- ${LINE}`, expect.stringMatching(new RegExp(`^ {2}${WORTH}\\w{3} \\d{1,2} \\w{3} \\d{4}: Allergic to walnuts\\.$`, "u"))]);
    expect(start()).not.toContain("Kitto");
    // The same when what was told can't be shown.
    await night(everyone());
    expect(say("Has Kitto eaten?")).toContain("Allergic to walnuts.");
    const secret = await remember("Between us, and don't tell anyone: Kitto failed the harbour exam.");
    const held = say("Has Kitto eaten?");
    expect([held.includes(LINE), held.includes(WORTH), held.includes("exam"), held.includes("Plays")]).toEqual([true, true, false, false]);
    // The same after a night said something changes the card: were it missing, that would tell why.
    await night(everyone({ [kitto]: { changes: [{ id: secret, says: "something" }] } }));
    expect(say("Has Kitto eaten?")).toBe(held);
    expect(lines).toEqual(held.trim().split("\n"));
  }, 120_000);

  for (const [what, told] of [["a loss", "Kitto died on Tuesday."], ["a request", "Please don't bring Kitto up again."]] as const) {
    test(`under ${what} it isn't said`, async () => {
      await marked("Kitto is allergic to walnuts.", "Allergic to walnuts.");
      await LONG();
      expect(say("Has Kitto eaten?")).toContain(WORTH);
      await remember(told);
      expect(say("Has Kitto eaten?")).toBe("");
    }, 120_000);
  }

  test("on a full card it comes first when they're named, whatever was asked, with ordinary news too, and after a start that left it out", async () => {
    const { kitto } = await family();
    const more = await remember("Kitto collects ferry tickets, whittles spoons and swims before breakfast.");
    const ill = await remember("Kitto has epilepsy. In a seizure, lay him on his side and time it.");
    const safe = "Has epilepsy: in a seizure, lay him on his side and time it.";
    const r = await night(everyone({ [kitto]: { facts: [{ text: safe, from: [ill], safety: true }, { text: "Collects ferry tickets.", from: [more] }, { text: "Whittles spoons.", from: [more] }] } }));
    expect(r.refused).toEqual([]);
    const ask = "Has Kitto whittled more spoons, or found ferry tickets, or played his loud brass?";
    const first = `- Kitto: ${safe.slice(0, -1)}`;
    expect(say(ask)).toContain(first);
    // The start shows other facts of his; named after it, this one comes once.
    const s = session();
    const wake = w.start(s, { budget: 9_000 });
    const began = wake.slice(wake.indexOf(CARDS_START_HEADER));
    expect([began.includes("Kitto:"), began.includes("epilepsy")]).toEqual([true, false]);
    expect([w.say(s, "Has Kitto eaten?").includes(first), w.say(s, "And did Kitto sleep?").includes(CARDS_NAMED_HEADER)]).toEqual([true, false]);
    await remember("Kitto swapped the tuba for a violin.");
    const named = say(ask);
    expect(named).toContain(first);
    expect(named).toContain(TOLD_SINCE);
  }, 120_000);

  test("too little room for it and the news: it stays, and the line stands for the news", async () => {
    await marked("Kitto is allergic to walnuts.", "Allergic to walnuts.");
    await remember("Kitto swapped the tuba for a violin, and the school lent him a case and a stand to go with it.");
    let both = 0;
    let line = 0;
    for (let room = 900; room >= 0; room -= 10) {
      const out = namedCards(w.c, { text: "Has Kitto eaten?", session: session(), room, turn: 1 });
      expect(Buffer.byteLength(out)).toBeLessThanOrEqual(room);
      if (out.includes("violin")) {
        expect(out).toContain("Allergic to walnuts");
        both += 1;
      } else if (out.includes(WORTH)) line += 1;
    }
    expect(both).toBeGreaterThan(0);
    expect(line).toBeGreaterThan(0);
  }, 120_000);

  test("a condition others must act on is let through by the mark, when named and never at the start", async () => {
    const text = "Has epilepsy: in a seizure, lay him on his side and time it.";
    const { refused } = await marked("Kitto has epilepsy. In a seizure, lay him on his side and time it.", text);
    expect(refused).toEqual([]);
    expect(say("Has Kitto eaten?")).toContain("Has epilepsy");
    expect(start()).toContain("Kitto:");
    expect(start()).not.toContain("epilepsy");
    await LONG();
    expect(say("Has Kitto eaten?")).toContain(WORTH);
  }, 120_000);

  for (const [what, said, more] of [
    ["the counterpart said", "Kitto has epilepsy, as far as I could make out tonight.", { saidBy: "self" }],
    ["a guess", "Kitto seems to have epilepsy.", { saidBy: "inferred" }],
    ["somebody else said", "Tamsin says Kitto has epilepsy.", {}],
    ["told in confidence", "Between us, and don't tell anyone: Kitto has epilepsy.", {}],
  ] as const) {
    test(`${what}: the mark lets nothing through`, async () => {
      const { kitto, refused } = await marked(said, "Has epilepsy.", more);
      expect(refused.length).toBe(1);
      expect(cardRecord(w.c.store, kitto).facts.map((f) => w.c.store.row(f)?.body)).not.toContain("Has epilepsy.");
      await LONG();
      expect(say("Has Kitto eaten?")).not.toMatch(/epilepsy/u);
    }, 120_000);
  }

  test("told openly, and asked to be kept later: gone at once", async () => {
    await marked("Kitto has epilepsy, and his school knows about it.", "Has epilepsy.");
    await LONG();
    expect(say("Has Kitto eaten?")).toContain("epilepsy");
    await remember("Please don't tell anyone about Kitto's epilepsy.");
    expect(say("Has Kitto eaten?")).not.toContain("epilepsy");
  }, 120_000);

  test("an unmarked health fact is refused as before, a judgement of character marked or not; a fact on the card gets its mark by being given again", async () => {
    const { kitto } = await family();
    const id = await remember("Kitto has epilepsy, and is lazy about his boots.");
    const { refused } = await night(everyone({ [kitto]: { facts: [{ text: "Has epilepsy.", from: [id] }, { text: "Is lazy.", from: [id], safety: true }] } }));
    expect(refused).toEqual([expect.stringContaining("no illness"), expect.stringContaining("character")]);
    const nuts = await remember("Kitto is allergic to walnuts.");
    await night(everyone({ [kitto]: { facts: [{ text: "Allergic to walnuts.", from: [nuts] }] } }));
    const again = await remember("Kitto is allergic to walnuts, really allergic.");
    expect((await night(everyone({ [kitto]: { facts: [{ text: "Allergic to walnuts.", from: [again], safety: true }] } }))).refused).toEqual([]);
    expect(cardRecord(w.c.store, kitto).facts.filter((f) => w.c.store.row(f)?.body === "Allergic to walnuts.").length).toBe(1);
    await LONG();
    expect(say("Has Kitto eaten?")).toContain(WORTH);
  }, 120_000);

  test("under `named` the night isn't told of the mark, and it counts for nothing", async () => {
    const { kitto } = await family();
    w.c.store.setMeta(CARDS_SHOW_KEY, "named");
    const id = await remember("Kitto has epilepsy, and his school knows about it.");
    const r = await night(everyone({ [kitto]: { facts: [{ text: "Has epilepsy.", from: [id], safety: true }] } }));
    expect(r.prompt).not.toContain("safety");
    expect(r.refused.join()).toContain("no illness");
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

  test("what was told before the switch is read first: until then only the owner's is at the start, and naming is as `named` is", async () => {
    const { kitto } = await family();
    w.c.store.setMeta(CARDS_SHOW_KEY, "named");
    for (let i = 0; i < 9; i++) await remember(`Kitto and the ${["heron", "ladder", "kettle", "gate", "violin", "ferry", "lamp", "orchard", "bell"][i] as string}: ${`${["reeds", "rungs", "steam", "hinges", "strings", "ropes", "wicks", "pears", "chimes"][i] as string} again. `.repeat(230)}`);
    w.card(OWNER_CARD_ID, { facts: [{ text: "Swims before breakfast.", source: "In the lake again at six, cold as iron, and then porridge." }] });
    w.c.store.updateMeta("people.cards.start", () => null);
    w.c.store.setMeta(CARDS_SHOW_KEY, "named-and-start");
    expect(await cli()).toContain("Nobody but you is at the start of a chat yet");
    let nights = 0;
    while (cardsStart(w.c.store).ready === undefined && nights < 6) {
      expect(start()).toContain("Swims before breakfast.");
      expect(start()).not.toContain("Kitto");
      expect(say("Has Kitto eaten?")).toContain("Plays loud brass");
      await night(everyone());
      nights += 1;
    }
    expect(nights).toBeGreaterThan(1);
    expect(nights).toBeLessThan(6);
    expect(start()).toContain("Kitto: Plays loud brass");
    expect(kitto).toBeDefined();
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
