/**
 * A PERSON THE WRITER NAMES GETS A RECORD AT ONCE (2026-12-29,
 * `Schemas#namePerson`): `people` on MCP `remember` and on a `session_end`
 * entry. Through the real doors: memories by MCP, then a night run with a
 * scripted claude in the seat, whose cards child is shown the new person.
 *
 * Hermetic: a fresh temp data dir per test, removed after. Invented names.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { runNight } from "../src/adapters/claude-code/night-run.js";
import type { NightAnswer } from "../src/adapters/claude-code/night-run.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { Counterpart } from "../src/core/counterpart.js";
import type { Seat } from "../src/core/counterpart.js";
import { PEOPLE_FIELD } from "../src/core/counterpart-types.js";
import { setCardsWriting } from "../src/core/person-card.js";
import { readsAsWord } from "../src/core/schemas/names.js";
import { nightTagWork, TUNABLES as SCHEMAS } from "../src/core/schemas/index.js";
import { ownerRemoval } from "../src/adapters/cli/removal.js";

const SCOPE = "/proj/canal";
const DAY_MS = 86_400_000;
let root: string;
let dir: string;
let clock: number;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "counterparts-named-people-"));
  dir = join(root, "store");
  clock = Date.parse("2026-12-01T18:00:00Z");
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
async function call(tool: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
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
const remember = async (text: string, people?: string[]): Promise<Record<string, unknown>> => call("remember", { text, saidBy: "owner", ...(people === undefined ? {} : { [PEOPLE_FIELD]: people }) });
const idOf = (r: Record<string, unknown>): string => r["id"] as string;

interface Card {
  id: string;
  kind: string;
  subjectKind: string | null;
  exact: boolean;
}
/** The live card holding a name, as the store has it. */
function cardNamed(name: string): Card | null {
  return using((c) => {
    for (const id of c.store.list({ type: "schema", archived: false })) {
      const row = c.store.row(id);
      const meta = JSON.parse(row?.meta ?? "{}") as Record<string, unknown>;
      if (row !== undefined && meta["role"] === "entity" && meta["name"] === name) return { id, kind: row.kind, subjectKind: row.subject_kind, exact: meta["exact"] === true };
    }
    return null;
  });
}
const links = (memoryId: string): { subjectId: string; via: string }[] => using((c) => c.store.subjectLinksOf(memoryId).map((l) => ({ subjectId: l.subjectId, via: l.via })));
const linked = (memoryId: string, cardId: string): boolean => links(memoryId).some((l) => l.subjectId === cardId);

describe("the writer names a person beside a memory", () => {
  test("a handle in lower case gets a person's record at once, and looks back", async () => {
    const before = idOf(await remember("A long reply from mossfinch about how memories fade."));
    expect(cardNamed("mossfinch")).toBeNull();

    const said = await remember("mossfinch wrote again, this time about dreams.", ["mossfinch"]);
    const card = cardNamed("mossfinch");
    expect(card).not.toBeNull();
    expect(card?.kind).toBe("person");
    expect(card?.subjectKind).toBe("person");
    expect(card?.exact).toBe(false);
    expect(said[PEOPLE_FIELD]).toEqual([{ name: "mossfinch", record: "new" }]);
    // The memory that named them, by the ask; the older one, by its words.
    expect(links(idOf(said))).toContainEqual({ subjectId: card?.id as string, via: "named" });
    expect(links(before)).toContainEqual({ subjectId: card?.id as string, via: "birth" });
    // And one written after, with no field, as for any card.
    const after = idOf(await remember("I owe mossfinch an answer by the weekend."));
    expect(links(after)).toContainEqual({ subjectId: card?.id as string, via: "write" });
    // Named again: the same card, nothing new to say.
    const again = await remember("mossfinch sent a photo of the estuary.", ["mossfinch"]);
    expect(again[PEOPLE_FIELD]).toBeUndefined();
    expect(cardNamed("mossfinch")?.id).toBe(card?.id as string);
  });

  test("a name the memory's words don't say is linked all the same, and a rewrite of the words keeps it", async () => {
    const said = await remember("She says the tide tables were wrong all week.", ["Ilsabet"]);
    const card = cardNamed("Ilsabet");
    expect(card?.subjectKind).toBe("person");
    expect(linked(idOf(said), card?.id as string)).toBe(true);
    using((c) => c.store.revise(idOf(said), { body: "She says the tide tables were wrong all month.", reason: "test" }));
    expect(links(idOf(said))).toContainEqual({ subjectId: card?.id as string, via: "named" });
  });

  test("a name that is also a word links only where it is written as the name", async () => {
    const lower: string[] = [];
    for (const t of ["The ember of the fire was still warm.", "One ember landed on the rug.", "We watched each ember go out.", "An ember can travel a long way."]) lower.push(idOf(await remember(t)));
    const capital = idOf(await remember("I had a letter from Ember about the reading group."));
    expect(using((c) => readsAsWord(c.store.liveMemoryTexts(), "Ember", 0.25))).toBe(true);

    const said = await remember("Ember asked what I made of the last chapter.", ["Ember"]);
    const card = cardNamed("Ember");
    expect(card?.subjectKind).toBe("person");
    expect(card?.exact).toBe(true);
    expect(linked(idOf(said), card?.id as string)).toBe(true);
    expect(linked(capital, card?.id as string)).toBe(true);
    for (const id of lower) expect(linked(id, card?.id as string)).toBe(false);
    // Written after: the word does not name them, the name does, and so does the ask.
    expect(linked(idOf(await remember("A last ember glowed in the grate.")), card?.id as string)).toBe(false);
    expect(linked(idOf(await remember("I answered Ember this morning.")), card?.id as string)).toBe(true);
    expect(linked(idOf(await remember("They wrote back within the hour.", ["Ember"])), card?.id as string)).toBe(true);
  });

  test("a faded card for such a name comes back only at the name, and still exact", async () => {
    for (const t of ["The ember of the fire was still warm.", "One ember landed on the rug.", "We watched each ember go out."]) await remember(t);
    await remember("Ember asked what I made of the last chapter.", ["Ember"]);
    const first = cardNamed("Ember");
    expect(first?.exact).toBe(true);
    using((c) => c.store.archive(first?.id as string, SCHEMAS.FADE_REASON));
    const word = idOf(await remember("A last ember glowed in the grate."));
    expect(cardNamed("Ember")).toBeNull();
    const name = idOf(await remember("I answered Ember this morning."));
    const back = cardNamed("Ember");
    expect(back).not.toBeNull();
    expect(back?.id).not.toBe(first?.id as string);
    expect(back?.exact).toBe(true);
    expect(linked(name, back?.id as string)).toBe(true);
    expect(linked(word, back?.id as string)).toBe(false);
  });

  test("a name the store writes as a name is not exact", async () => {
    await remember("I met Corwen at the lock gates.");
    await remember("Then Corwen showed me the pump house.", ["Corwen"]);
    expect(cardNamed("Corwen")?.exact).toBe(false);
    expect(readsAsWord([{ title: null, body: "I met Corwen. Then corwen left." }], "Corwen", 0.25)).toBe(true);
    expect(readsAsWord([{ title: null, body: "I met Corwen." }, { title: "Corwen", body: "Runs `corwen/pump` at night." }], "Corwen", 0.25)).toBe(false);
    expect(readsAsWord([], "Corwen", 0.25)).toBe(false);
  });

  test("a card sorted as a topic, or not sorted, is re-filed as a person's; a place is not", async () => {
    const [topic, unsorted, place] = using((c) => {
      const mk = (name: string, kind: "entity" | "place"): string => c.store.put({ type: "schema", kind, title: name, body: name, meta: { role: "entity", name, aliases: [] } });
      const t = mk("Brindle", "entity");
      c.store.setSubjectKind(t, "topic");
      const p = mk("Saltmarsh", "place");
      c.store.setSubjectKind(p, "place");
      return [t, mk("Yarrow", "entity"), p];
    });
    const said = await remember("Brindle and Yarrow both wrote from Saltmarsh.", ["Brindle", "Yarrow", "Saltmarsh"]);
    expect(using((c) => c.store.row(topic as string)?.subject_kind)).toBe("person");
    expect(using((c) => c.store.row(unsorted as string)?.subject_kind)).toBe("person");
    expect(using((c) => c.store.row(place as string)?.subject_kind)).toBe("place");
    expect(said[PEOPLE_FIELD]).toEqual([
      { name: "Brindle", record: "now a person" },
      { name: "Yarrow", record: "now a person" },
      { name: "Saltmarsh", refused: "held-as-another-kind" },
    ]);
    // The tags phase's once-per-store repair leaves a kind somebody set.
    using((c) => nightTagWork(c.store, { day: c.store.livedDay(), budget: 50, apply: true }));
    expect(using((c) => c.store.row(topic as string)?.subject_kind)).toBe("person");
  });

  test("the gates stand: never a second self, no secret, and the memory is kept", async () => {
    const said = await remember("Tove talked about the crossing.", ["Tove", "Tove's", "Tove Lindqvist", "x", "sk-ant-api03-" + "a".repeat(40)]);
    expect(typeof said["id"]).toBe("string");
    const refused = Object.fromEntries((said[PEOPLE_FIELD] as { name: string; refused?: string }[]).map((p) => [p.name, p.refused]));
    // The possessive is read as the name, so "Tove's" is "Tove" said twice.
    expect(refused["Tove"]).toBe("second-self-refused");
    // A real person who shares the name is told why, truthfully.
    expect(refused["Tove Lindqvist"]).toBe("near-the-owners-name");
    expect(refused["x"]).toBe("name-empty");
    expect(Object.values(refused)).toContain("name-is-secret");
    expect(cardNamed("Tove Lindqvist")).toBeNull();
  });

  test("a pronoun, a role or \"none\" is nobody", async () => {
    for (const word of ["me", "You", "us", "they", "someone", "the user", "Owner", "assistant", "AI", "human"]) {
      const said = await remember(`A note about ${word} and the tide, ${word}.`, [word]);
      expect(said[PEOPLE_FIELD]).toEqual([{ name: word, refused: "not-a-name" }]);
      expect(cardNamed(word)).toBeNull();
    }
    const none = await remember("Nobody in particular came by.", ["none"]);
    expect(none[PEOPLE_FIELD]).toBeUndefined();
  });

  test("naming a removed person again starts a fresh record, from new memories only", async () => {
    const first = idOf(await remember("fernwick wrote about the weir.", ["fernwick"]));
    const byWord = idOf(await remember("fernwick wrote again about the sluice."));
    const byField = idOf(await remember("They sent a sketch of the lock gates.", ["fernwick"]));
    // Somebody else, in a memory the removed card had linked.
    const shared = idOf(await remember("fernwick and Orlaith walked the towpath."));
    const never = idOf(await remember("Orlaith keeps the lower sluice."));
    const old = cardNamed("fernwick");
    for (const id of [first, byWord, byField, shared]) expect(linked(id, old?.id as string)).toBe(true);
    using((c) => ownerRemoval(c.store, { targetId: old?.id as string, actor: "owner", reason: "no card", requestedAt: 0 }));
    expect(cardNamed("fernwick")).toBeNull();

    const said = await remember("fernwick sent a third letter.", ["fernwick"]);
    const fresh = cardNamed("fernwick");
    expect(said[PEOPLE_FIELD]).toEqual([{ name: "fernwick", record: "new" }]);
    expect(fresh?.id).not.toBe(old?.id as string);
    expect(linked(idOf(said), fresh?.id as string)).toBe(true);
    for (const id of [first, byWord, byField, shared]) expect(links(id)).toEqual([]);

    // A different person who shares one of those memories is named freely; the shared memory stays detached.
    const other = await remember("Orlaith rang about the flood boards.", ["Orlaith"]);
    const orlaith = cardNamed("Orlaith");
    expect(other[PEOPLE_FIELD]).toEqual([{ name: "Orlaith", record: "new" }]);
    expect(linked(idOf(other), orlaith?.id as string)).toBe(true);
    expect(linked(never, orlaith?.id as string)).toBe(true);
    expect(links(shared)).toEqual([]);

    // Nor does the night re-attach them: the tags phase and the births pass leave the old ones detached.
    nextDay();
    using((c) => c.schemas.birthsFromNames(c.store.livedDay()));
    for (const id of [first, byWord, byField, shared]) expect(links(id)).toEqual([]);

    // Nor a fade and a revival: the card that comes back at the next mention looks back, and leaves them out.
    using((c) => c.store.archive(fresh?.id as string, SCHEMAS.FADE_REASON));
    const later = idOf(await remember("fernwick turned up at the lock again."));
    const back = cardNamed("fernwick");
    expect(back).not.toBeNull();
    expect(back?.id).not.toBe(fresh?.id as string);
    expect(linked(later, back?.id as string)).toBe(true);
    expect(linked(idOf(said), back?.id as string)).toBe(true);
    for (const id of [first, byWord, byField, shared]) expect(links(id)).toEqual([]);
  });

  test("a card and its memories both removed: a new record with only the new memory", async () => {
    const a = idOf(await remember("thornapple wrote about the eel run.", ["thornapple"]));
    const b = idOf(await remember("thornapple counted nine herons."));
    const old = cardNamed("thornapple");
    using((c) => {
      for (const id of [old?.id as string, a, b]) ownerRemoval(c.store, { targetId: id, actor: "owner", reason: "gone", requestedAt: 0 });
    });
    const said = await remember("thornapple is back on the river.", ["thornapple"]);
    const fresh = cardNamed("thornapple");
    expect(said[PEOPLE_FIELD]).toEqual([{ name: "thornapple", record: "new" }]);
    expect(using((c) => c.store.memoriesNaming(fresh?.id as string))).toEqual([idOf(said)]);
  });

  test("the look-back finds a title written either way", async () => {
    const dotted = idOf(await remember("I saw Dr. Larkspur about the knee."));
    await remember("The surgery rang with the results.", ["Dr Larkspur"]);
    expect(linked(dotted, cardNamed("Dr Larkspur")?.id as string)).toBe(true);
  });

  test("a word the store says everywhere is linked only where the writer names the person", async () => {
    const before: string[] = [];
    for (let i = 0; i < 14; i += 1) before.push(idOf(await remember(`The lock ${["opens", "closes", "floods", "drains"][i % 4] as string} when the keeper will allow it, round ${String(i)}.`)));
    const said = await remember("A letter came from will, who keeps the lower lock.", ["will"]);
    const card = cardNamed("will");
    expect(card?.subjectKind).toBe("person");
    expect(said[PEOPLE_FIELD]).toEqual([{ name: "will", record: "new", linked: "only where named here" }]);
    expect(links(idOf(said))).toEqual([{ subjectId: card?.id as string, via: "named" }]);
    for (const id of before) expect(linked(id, card?.id as string)).toBe(false);
    expect(linked(idOf(await remember("Nobody will mind if the gate is late.")), card?.id as string)).toBe(false);
    expect(linked(idOf(await remember("He answered within the day.", ["will"])), card?.id as string)).toBe(true);
    // A correspondent a dozen memories say is under the bar: an ordinary card that looks back.
    for (let i = 0; i < 11; i += 1) await remember(`mossfinch wrote, letter ${String(i)}.`);
    const real = await remember("mossfinch wrote once more.", ["mossfinch"]);
    expect(real[PEOPLE_FIELD]).toEqual([{ name: "mossfinch", record: "new" }]);
    expect(using((c) => c.store.memoriesNaming(cardNamed("mossfinch")?.id as string).length)).toBe(12);
  });

  test("a handle's other form joins the card that holds it, either way round, and never re-files it", async () => {
    await remember("mossfinch wrote about the estuary.", ["mossfinch"]);
    const dotted = await remember("A post about fog on the water.", ["mossfinch.bsky.social"]);
    const card = cardNamed("mossfinch");
    expect(dotted[PEOPLE_FIELD]).toEqual([{ name: "mossfinch.bsky.social", joined: "mossfinch" }]);
    expect(links(idOf(dotted))).toEqual([{ subjectId: card?.id as string, via: "named" }]);
    expect(cardNamed("mossfinch.bsky.social")).toBeNull();
    expect((await remember("The heron stood on the mudflat all afternoon.", ["@mossfinch"]))[PEOPLE_FIELD]).toBeUndefined();
    expect((await remember("Somebody asked how deep the channel runs at neap tide.", ["u/mossfinch"]))[PEOPLE_FIELD]).toBeUndefined();

    await remember("A reply came overnight.", ["reedwarden.bsky.social"]);
    const bare = await remember("The same account, a week later.", ["reedwarden"]);
    expect(bare[PEOPLE_FIELD]).toEqual([{ name: "reedwarden", joined: "reedwarden.bsky.social" }]);
    expect(cardNamed("reedwarden")).toBeNull();
    // A later label is not the handle.
    for (const part of ["social", "bsky"]) {
      const said = await remember(`Something about ${part} in general.`, [part]);
      expect(said[PEOPLE_FIELD]).toEqual([{ name: part, refused: "collision-near", near: "reedwarden.bsky.social" }]);
      expect(links(idOf(said))).toEqual([]);
    }

    // A join says nothing of what the card is: a topic that is a handle's other form stays a topic.
    const topic = using((c) => {
      const id = c.store.put({ type: "schema", kind: "entity", title: "saltwort.example", body: "saltwort.example", meta: { role: "entity", name: "saltwort.example", aliases: [] } });
      c.store.setSubjectKind(id, "topic");
      return id;
    });
    const joined = await remember("saltwort posted the tide tables.", ["saltwort"]);
    expect(joined[PEOPLE_FIELD]).toEqual([{ name: "saltwort", joined: "saltwort.example" }]);
    expect(using((c) => c.store.row(topic)?.subject_kind)).toBe("topic");
  });

  test("any other near name is refused with the near card's name, and nothing is joined or re-filed", async () => {
    const labs = using((c) => {
      const id = c.store.put({ type: "schema", kind: "entity", title: "Ember Labs", body: "Ember Labs", meta: { role: "entity", name: "Ember Labs", aliases: [] } });
      c.store.setSubjectKind(id, "topic");
      return id;
    });
    const short = await remember("Ember wrote about the reading group.", ["Ember"]);
    expect(short[PEOPLE_FIELD]).toEqual([{ name: "Ember", refused: "collision-near", near: "Ember Labs" }]);
    expect(using((c) => c.store.row(labs)?.subject_kind)).toBe("topic");
    expect(linked(idOf(short), labs)).toBe(false);

    await remember("Sorrel Okafor runs the ferry.", ["Sorrel Okafor"]);
    expect((await remember("Sorrel was late today.", ["Sorrel"]))[PEOPLE_FIELD]).toEqual([{ name: "Sorrel", refused: "collision-near", near: "Sorrel Okafor" }]);
    await remember("Hadley mended the winch.", ["Hadley"]);
    expect((await remember("Hadley Voss signed the log.", ["Hadley Voss"]))[PEOPLE_FIELD]).toEqual([{ name: "Hadley Voss", refused: "collision-near", near: "Hadley" }]);
    expect(cardNamed("Hadley Voss")).toBeNull();
  });

  test("names past the fifth are not taken and said; a memory already stored names nobody and says so", async () => {
    const said = await remember("Six people came to the lock.", ["Ansel", "Birgit", "Caddo", "Dorrit", "Elka", "Fenna"]);
    expect((said[PEOPLE_FIELD] as Record<string, unknown>[]).at(-1)).toEqual({ name: "Fenna", refused: "too-many-names" });
    expect(cardNamed("Elka")).not.toBeNull();
    expect(cardNamed("Fenna")).toBeNull();
    const c = open();
    let twice: Record<string, unknown>;
    try {
      twice = (await new McpServer({ counterpart: c, session: "s-chat", scope: SCOPE, registryDir: dir, env: {} }).call("remember", { session: "s-chat", text: "Six people came to the lock.", saidBy: "owner", [PEOPLE_FIELD]: ["Fenna"] })).structuredContent;
    } finally {
      c.close();
    }
    expect(twice[PEOPLE_FIELD]).toEqual({ named: false, reason: "memory-not-stored" });
    expect(cardNamed("Fenna")).toBeNull();
  });

  test("what the owner types names an exact card in any case; a stored memory's link does not", async () => {
    for (const t of ["The ember of the fire was still warm.", "One ember landed on the rug.", "We watched each ember go out."]) await remember(t);
    await remember("Ember asked what I made of the last chapter.", ["Ember"]);
    const card = cardNamed("Ember");
    expect(card?.exact).toBe(true);
    expect(using((c) => c.schemas.subjectsIn("what did ember say about the chapter", { typed: true }))).toEqual([card?.id as string]);
    expect(using((c) => c.schemas.subjectsIn("what did ember say about the chapter"))).toEqual([]);
    // The look-back read the live memories only: one archived before the naming is not linked.
    const gone = idOf(await remember("The old minutes arrived from Ember by post."));
    using((c) => c.store.archive(gone, "test"));
    await remember("Quillon keeps the eel traps below the weir.");
    const old = idOf(await remember("The ledger says Quillon paid for the new rope in March."));
    using((c) => c.store.archive(old, "test"));
    await remember("Quillon wants the skiff back before the frost.", ["Quillon"]);
    expect(linked(old, cardNamed("Quillon")?.id as string)).toBe(false);
  });

  test("with no field nothing is named: the night's tally is the only door, as before", async () => {
    for (let i = 0; i < 4; i += 1) {
      await remember(`mossfinch wrote about the estuary, part ${String(i)}.`);
      nextDay();
    }
    using((c) => c.schemas.birthsFromNames(c.store.livedDay()));
    expect(cardNamed("mossfinch")).toBeNull();
  });
});

describe("through session_end, and on to the person cards' night", () => {
  test("a person named on an entry is someone the cards child is asked about", async () => {
    await remember("reedwarden answered my letter about the long dark.");
    nextDay();
    const ended = await call("session_end", {
      memories: [{ content: "reedwarden keeps a list of every book we have both read.", saidBy: "owner", [PEOPLE_FIELD]: ["reedwarden"] }],
    });
    expect(JSON.stringify(ended)).toContain('"record":"new"');
    const card = cardNamed("reedwarden");
    expect(card?.subjectKind).toBe("person");
    using((c) => setCardsWriting(c.store, "on"));

    let read = "";
    const seat: Seat<NightAnswer> = {
      name: "test",
      async answer(ask) {
        if (ask.act === "cards") {
          const c = open();
          try {
            const s = new McpServer({ counterpart: c, session: ask.session, scope: ask.scope, registryDir: dir, env: { COUNTERPARTS_NIGHT_CHILD: ask.act, COUNTERPARTS_NIGHT_RUN: ask.run } });
            read = String((await s.call("dream", { session: ask.session, phase: "cards" })).structuredContent["read"]);
          } finally {
            c.close();
          }
        }
        return { refused: null, started: true, code: 0, timedOut: false, error: null, ms: 1 };
      },
    };
    await runNight({ open, config: { dataDir: dir, injectionBudgetBytes: 9_000 }, run: "nrn_named1", session: "s-night-1", scope: SCOPE, kind: { kind: "night" }, seat, now: () => clock });
    expect(read).toContain(card?.id as string);
    expect(read).toContain("reedwarden");
    // The night's own sorting and its repair left the writer's word standing.
    expect(using((c) => c.store.row(card?.id as string)?.subject_kind)).toBe("person");
  });
});
