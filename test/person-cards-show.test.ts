/**
 * PERSON CARDS, SHOWN WHEN NAMED (PEOPLE-2; `core/person-cards-show.ts`), through
 * the doors: the real prompt hooks as child processes, the console, and MCP
 * recall. Hermetic: a fresh temp store per test, removed after. All invented.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import { run } from "../src/adapters/cli/commands.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { OWNER_CARD_ID } from "../src/core/person-card.js";
import { CARDS_NAMED_HEADER, CARDS_SHOW_KEY, CARD_LIMITS } from "../src/core/person-cards-show.js";
import { handBackPrompt, peerPrompt, taskNotification } from "./host-frames-fixture.js";
import { CardWorld, WRITER, still } from "./person-cards-fixture.js";

let w: CardWorld;
beforeEach(() => void (w = new CardWorld()));
afterEach(() => w.done());

const S1 = "aaaa1111-0000-4000-8000-000000000001";
const S2 = "aaaa1111-0000-4000-8000-000000000002";

/** The card block of a turn, or "". */
function block(out: string): string {
  const at = out.indexOf(CARDS_NAMED_HEADER);
  return at < 0 ? "" : out.slice(at).trimEnd();
}

// Without the name, so the turn's own recall doesn't bring them up by it.
const FACTS = ["Mends clocks in a shed by the canal.", "Allergic to walnuts.", "Grew up on a barge.", "Sings alto in the harbour choir."];
const TITLES = ["The clock that ran backwards", "The night of the flooded shed", "A long walk to the lock", "One too many"];

describe("the switch", () => {
  test("unset, off, or a word it doesn't know: the same bytes, nothing written", () => {
    const id = w.person("Odalys");
    const before = w.say(S1, "Odalys came by today.");
    w.card(id, { facts: FACTS, best: TITLES.slice(0, 3) });
    const outs = [undefined, "off", "Named", "on"].map((v, i) => {
      if (v !== undefined) w.c.store.setMeta(CARDS_SHOW_KEY, v);
      return still(w.say(`aaaa1111-0000-4000-8000-00000000010${String(i)}`, "Tell me what is new."));
    });
    expect(new Set(outs).size).toBe(1);
    expect(block(before)).toBe("");
    for (const v of ["off", "Named"]) {
      w.c.store.setMeta(CARDS_SHOW_KEY, v);
      expect(block(w.say(S2, "Odalys came by today."))).toBe("");
    }
    expect(w.shown()).toEqual([]);
    expect(w.rows("select 1 from gate_session where kind = 'card'")).toEqual([]);
  });

  test("the console reads it, sets it, puts it back, and refuses what it doesn't know", async () => {
    w.c.store.setMeta("x", "1");
    const say = async (...args: string[]): Promise<{ code: number; out: string }> => {
      const lines: string[] = [];
      const code = await run(["person-cards-show", ...args, "--dir", w.store], { io: { out: (l: string) => void lines.push(l), err: (l: string) => void lines.push(l) }, env: {} });
      return { code, out: lines.join("\n") };
    };
    expect((await say()).out).toContain("Person cards here: off.");
    expect((await say("named")).out).toContain("Person cards here: named.");
    expect((await say("named-and-start")).out).toContain("named-and-start.");
    expect((await say("sometimes")).code).not.toBe(0);
    expect((await say()).out).toContain("named-and-start.");
    expect((await say("default")).out).toContain("Person cards here: off.");
  });
});

describe("named", () => {
  test("three facts, the nearest to what was said first, three memories by title and id, inside its room, once a session", () => {
    const id = w.person("Odalys");
    const made = w.card(id, { facts: FACTS, best: TITLES.slice(0, 3) });
    w.show("named");
    // Enough else about walnuts that this turn's recall has no place left for the fact.
    for (let i = 0; i < 8; i++) w.memory(`Walnuts and more walnuts: what not to cook when anyone visits, page ${String(i)}, anything with walnuts.`, { title: `Walnuts to cook when anyone visits ${String(i)}` });
    const b = block(w.say(S1, "Is there anything with walnuts I should not cook when Odalys visits?"));
    const lines = b.split("\n");
    expect(lines[1]?.startsWith("- Odalys: Allergic to walnuts. ")).toBe(true);
    expect(FACTS.filter((f) => b.includes(f))).toHaveLength(CARD_LIMITS.FACTS);
    for (const [i, t] of TITLES.slice(0, 3).entries()) expect(b).toContain(`${t} [${made.best[i] as string}]`);
    expect(Buffer.byteLength(lines.slice(1).join("\n"))).toBeLessThanOrEqual(CARD_LIMITS.NAMED_BYTES);
    expect(block(w.say(S1, "Odalys again, about the walnuts."))).toBe("");
    expect(block(w.say(S2, "Odalys again, about the walnuts."))).not.toBe("");
    const rows = w.shown();
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ session: S1, via: "named", reason: "shown", people: [id], memories: made.best });
    expect(JSON.stringify(rows)).not.toContain("walnuts");
  });

  test("somebody else of that name, or a word like it, is not them", () => {
    w.card(w.person("Sam"), { facts: ["Keeps geese."] });
    w.card(w.person("Will"), { facts: ["Mends nets."] });
    w.show("named");
    expect(block(w.say(S1, "Have you heard Sam Vance's new record?"))).toBe("");
    expect(block(w.say(S1, "will this work on the old kettle?"))).toBe("");
    expect(block(w.say(S1, "Will this do?"))).toBe("");
    expect(block(w.say(S1, "Is Sam coming, and Will?"))).toContain("Keeps geese.");
  });

  test("with who said each fact and when, still inside its room", () => {
    w.whose = true;
    w.card(w.person("Odalys"), { facts: FACTS.map((text) => ({ text, saidBy: "owner" as const })), best: TITLES.slice(0, 3) });
    w.show("named");
    const b = block(w.say(S1, "What should I cook for Odalys, given the walnuts?"));
    expect(b).toMatch(/Allergic to walnuts \(you said, \p{L}+ \d{4}\)\./u);
    expect(Buffer.byteLength(b.split("\n").slice(1).join("\n"))).toBeLessThanOrEqual(CARD_LIMITS.NAMED_BYTES);
  });

  test("two people a turn, the first named first; the third at a later turn", () => {
    for (const n of ["Anselm", "Birgit", "Corwin"]) w.card(w.person(n), { facts: [`Keeps ${n === "Corwin" ? "bees" : n === "Anselm" ? "geese" : "goats"}.`] });
    w.show("named");
    const b = block(w.say(S1, "Corwin, Anselm and Birgit are all coming."));
    expect(b.split("\n").slice(1)).toEqual(["- Corwin: Keeps bees.", "- Anselm: Keeps geese."]);
    expect(block(w.say(S1, "Corwin, Anselm and Birgit then."))).toContain("- Birgit: Keeps goats.");
  });

  test("no facts: the memories alone; neither, or no card: nothing; an AI has a card", () => {
    w.card(w.person("Anselm"), { best: ["The kite in the elm"] });
    w.card(w.person("Birgit"), {});
    w.person("Corwin");
    w.card(w.person("Tomas"), { who: "ai", role: "friend", facts: ["An assistant at the library."] });
    w.show("named");
    expect(block(w.say(S1, "Anselm rang."))).toMatch(/^.*\n- Anselm\. Best remembered: The kite in the elm \[mem_[0-9a-f]+\]$/u);
    expect(block(w.say(S1, "Birgit and Corwin rang."))).toBe("");
    expect(block(w.say(S1, "Tomas wrote back."))).toContain("- Tomas, an AI friend: An assistant at the library.");
  });

  test("the owner's own card, by name", () => {
    w.c.self.ensureIdentityCore({ name: "Ottoline" });
    w.card(OWNER_CARD_ID, { facts: ["Swims before breakfast."] });
    w.show("named");
    expect(block(w.say(S1, "Write a note signed Ottoline."))).toContain("- Ottoline: Swims before breakfast.");
  });

  test("an inferred fact says so; one too long is passed over whole, never cut", () => {
    const long = `Once ${"walked and ".repeat(25)}did not stop.`;
    w.card(w.person("Odalys"), { facts: [long, { text: "May be moving house.", saidBy: "inferred" }] });
    w.show("named");
    const b = block(w.say(S1, "Odalys walked in."));
    expect(b).toContain("May be moving house (inferred).");
    expect(b).not.toContain("walked and");
  });

  test("a full turn: recall keeps every byte, the card waits and says so, and comes on a later turn", () => {
    w.card(w.person("Odalys"), { facts: FACTS.slice(0, 1) });
    for (let i = 0; i < 6; i++) w.memory(`Odalys and the lighthouse stairs, part ${String(i)}: ${"she counted the steps again. ".repeat(6)}`, { title: `Lighthouse stairs ${String(i)}` });
    const ask = "What did Odalys say about the lighthouse stairs?";
    const plain = still(w.say(S2, ask, { budget: 260 }));
    w.show("named");
    const full = still(w.say(S1, ask, { budget: 260 }));
    // The same recall, byte for byte.
    expect(block(full)).toBe("");
    expect(full).toBe(plain);
    expect(w.shown()).toMatchObject([{ reason: "no-room", people: [] }]);
    expect(block(w.say(S1, "And Odalys herself?", { budget: 4000 }))).toContain(FACTS[0] as string);
  });

  test("only a prompt a person typed: not a relayed message, an agent's report, a notification, or a session nobody attends", () => {
    w.card(w.person("Odalys"), { facts: FACTS });
    w.show("named");
    for (const p of [peerPrompt("Odalys says hello."), handBackPrompt("Odalys's shed is done."), taskNotification("Odalys task finished", "Odalys")]) expect(block(w.say(S1, p))).toBe("");
    expect(block(w.say(S1, "Odalys is here.", { env: { CLAUDE_CODE_SESSION_ATTENDED: "0" } }))).toBe("");
    expect(w.shown()).toEqual([]);
    expect(block(w.say(S1, "Odalys is here."))).not.toBe("");
  });

  test("Codex shows the same card", () => {
    w.card(w.person("Odalys"), { facts: FACTS.slice(0, 2) });
    w.show("named");
    w.start(S1, { codex: true });
    const b = block(w.say(S1, "Odalys is here.", { codex: true }));
    expect(b).toContain(`- Odalys: ${FACTS[0] as string}`);
    expect(block(w.say(S1, "Odalys again.", { codex: true }))).toBe("");
  });

  test("an observer shows none and writes none", () => {
    w.card(w.person("Odalys"), { facts: FACTS });
    w.show("named");
    w.scopes({ [w.here]: "observer" });
    expect(block(w.say(S1, "Odalys is here."))).toBe("");
    expect(w.shown()).toEqual([]);
  });
});

describe("what is said first, and what is new", () => {
  test("one line at the top, then the facts, then up to three newer notes, short and dated, then the best memories", () => {
    const id = w.person("Anselm");
    w.card(id, { facts: ["Keeps bees."], best: ["The kite in the elm"] });
    w.show("named");
    const day = w.c.store.today().slice(5);
    for (const t of ["Anselm bought a tuba.", "Anselm is leaving the bakery, but don't tell Birgit.", "Anselm rang about the hedge."]) {
      w.memory(t);
      Bun.sleepSync(3);
    }
    const last = w.memory(`Anselm died last night, ${"and nobody could say why, ".repeat(9)}they told us.`);
    const lines = block(w.say(S1, "How is Anselm?")).split("\n");
    expect(lines[1]).toBe(`- Anselm: May have died (${day}): check before speaking of them as living. Some of this was told in confidence.`);
    expect(lines[2]).toBe("  Keeps bees.");
    expect(lines[3]).toStartWith(`  Newer: ${day} "Anselm died last night, and nobody could say why`);
    expect(lines[3]).toContain(`[${last}]`);
    expect(lines[3]).toContain("don't tell Birgit");
    expect(lines[3]).not.toContain("tuba");
    expect(lines[4]).toContain("Best remembered: The kite in the elm");
  });

  test("who they are is always said, and first; what was said chooses the other two", () => {
    w.card(w.person("Anselm"), { facts: [{ text: "Ottoline's brother, the younger one.", who: true }, "Paints shop doors.", "Keeps bees on the roof.", "Grows prize leeks.", "Rows to the island for gull eggs."] });
    w.show("named");
    const out = block(w.say(S1, "Would Anselm sell me bees, or leeks?"));
    expect(out).toContain("- Anselm: Ottoline's brother, the younger one. ");
    expect(out).toContain("Keeps bees on the roof.");
    expect(out).toContain("Grows prize leeks.");
    expect(out).not.toContain("Paints shop doors.");
    expect(out).not.toContain("gull eggs");
  });

  test("somebody hidden isn't shown by way of another's card", () => {
    const birgit = w.person("Birgit");
    w.card(birgit, { facts: ["Runs the ferry kiosk."] });
    w.card(w.person("Anselm"), { facts: ["Shares a boat with Birgit.", "Keeps bees."], best: ["Birgit and the kite", "The long table"] });
    w.show("named");
    const all = block(w.say(S1, "How is Anselm?"));
    for (const x of ["Shares a boat with Birgit.", "Birgit and the kite"]) expect(all).toContain(x);
    w.c.store.setMeta("person.out", JSON.stringify({ [birgit]: { by: "command", at: 1 } }));
    const less = block(w.say(S2, "How is Anselm?"));
    expect(less).toContain("- Anselm: Keeps bees.");
    expect(less).toContain("The long table");
    expect(less).not.toContain("Birgit");
  });

  test("a note naming a crowd is news of none of them, and one titled with their name goes before one that mentions them", () => {
    const names = ["Anselm", "Birgit", "Corwin", "Odalys"];
    // The last as an ordinary mention leaves one: nobody has said yet that it is a person.
    const ids = names.map((n) => (n === "Odalys" ? w.c.store.put({ type: "schema", kind: "entity", title: n, body: n, meta: { role: "entity", name: n, aliases: [] } }) : w.person(n)));
    expect(w.c.store.row(ids[3] as string)).toMatchObject({ kind: "entity", subject_kind: null });
    for (const id of ids) w.card(id, { facts: ["Keeps bees."] });
    w.show("named");
    const tell = (text: string, title?: string): string => {
      Bun.sleepSync(3);
      const id = w.memory(text, title === undefined ? {} : { title });
      w.c.store.linkSubjects(names.flatMap((n, i) => (text.includes(n) ? [{ memoryId: id, subjectId: ids[i] as string }] : [])), "write");
      return id;
    };
    const titled = tell("Anselm bought a tuba and plays it at dawn.", "Anselm's tuba");
    const three = tell("Anselm, Birgit and Corwin rowed to the island.");
    const passing = ["The hedge is down, Anselm says.", "Rain again, and Anselm forgot his hat."].map((t) => tell(t));
    const crowd = tell("Went over the lists for Anselm, Birgit, Corwin and Odalys again.");
    const out = block(w.say(S1, "How is Anselm?"));
    for (const id of [titled, ...passing]) expect(out).toContain(`[${id}]`);
    expect(out).not.toContain(three);
    expect(out).not.toContain(crowd);
    expect(block(w.say(S1, "And Birgit?"))).toContain(`[${three}]`);
    const last = block(w.say(S1, "And Odalys?"));
    expect(last).toContain("- Odalys: Keeps bees.");
    expect(last).not.toContain("Newer:");
  });
});

describe("what never shows", () => {
  test("deleted, archived, its source deleted, or from a folder closed here", () => {
    const id = w.person("Anselm");
    const facts = ["Keeps bees.", "Paints doors.", "Rows on Sundays.", { text: "Owes the ledger club.", scope: w.there }, "Bakes rye."];
    const made = w.card(id, { facts });
    w.show("named");
    w.c.store.appendRemovalRecord({ memoryId: made.facts[0] as string, stage: "held", actor: "owner", reason: "t" });
    w.c.store.archive(made.facts[1] as string, "test");
    w.c.store.appendRemovalRecord({ memoryId: made.sources[2] as string, stage: "held", actor: "owner", reason: "t" });
    w.scopes({ [w.here]: "on", [w.there]: "off" });
    expect(block(w.say(S1, "Anselm rang."))).toBe(`${CARDS_NAMED_HEADER}\n- Anselm: Bakes rye.`);
  });
});

describe("showing is not using", () => {
  test("a card shown changes no memory's strength, nor does a reply that quotes it; opening one by id does", async () => {
    const made = w.card(w.person("Odalys"), { facts: FACTS.slice(0, 2), best: TITLES.slice(0, 1) });
    w.show("named");
    // The recall of the same turn may surface them; the numbers below are of rows only the card showed.
    const strengths = (): unknown => w.rows(`select id, uses, last_used_day, reinforced_days, pressure from memories where id in (${[...made.facts, ...made.best].map((i) => `'${i}'`).join(",")}) order by id`);
    const before = strengths();
    const out = w.say(S1, "Odalys is here.");
    expect(block(out)).toContain(FACTS[0] as string);
    expect(strengths()).toEqual(before);
    const cp = w.c;
    const surfaced = cp.store.gateRecords(S1, "surfaced").map((r) => r.ref);
    const onlyCard = made.facts.filter((f) => !surfaced.includes(f));
    expect(onlyCard.length).toBeGreaterThan(0);
    cp.creditReferences(S1, { assistantTurns: [onlyCard.map((f) => cp.store.row(f)?.body).join(" ")], expansions: [] });
    expect(strengths()).toEqual(before);
    // The id on the card opens at the memory door.
    const best = made.best[0] as string;
    const server = new McpServer({ counterpart: cp, session: S1, scope: w.here });
    expect(JSON.stringify(await server.call("recall", { ids: [best] }))).toContain("told at more length than its title");
    // Opening it is a use, as for any memory.
    cp.creditReferences(S1, { assistantTurns: [], expansions: [best] });
    expect(cp.store.row(best)?.uses).toBeGreaterThan((before as { id: string; uses: number }[]).find((r) => r.id === best)?.uses ?? 0);
  });
});

// Decision 8: a card fact is a stored memory, and no answer may hold it. Its originals are in every one.
describe("a card's facts are on the card and nowhere else", () => {
  const FACT = "Odalys is allergic to walnuts and pecans.";
  const ORIGIN = "At lunch Odalys said walnuts make her throat swell, pecans too.";
  const ASK = "Is Odalys allergic to walnuts or pecans?";
  const doors = async (session: string): Promise<Record<string, string>> => {
    const server = new McpServer({ counterpart: w.c, session: WRITER, scope: w.here });
    const ask = async (args: Record<string, unknown>): Promise<string> => JSON.stringify(await server.call("recall", args));
    return {
      facts: await ask({ question: ASK, mode: "facts" }),
      meaning: await ask({ question: "What has Odalys been to me, with the walnuts?", mode: "meaning" }),
      today: await ask({ question: "What did I learn about Odalys today?", mode: "facts" }),
      open: await ask({ handle: "still open" }),
      start: w.start(session),
      prompt: w.say(session, ASK),
    };
  };

  test("in every switch position, by every door; the original stays", async () => {
    const id = w.person("Odalys");
    const made = w.card(id, { facts: [{ text: FACT, source: ORIGIN }] });
    let n = 0;
    for (const mode of ["off", "named", "named-and-start"] as const) {
      w.show(mode);
      n += 1;
      const got = await doors(`eeee1111-0000-4000-8000-00000000000${String(n)}`);
      for (const [door, text] of Object.entries(got)) {
        const at = text.indexOf(CARDS_NAMED_HEADER);
        const ordinary = door === "prompt" && at >= 0 ? text.slice(0, at) : text;
        if (door !== "start" || mode !== "named-and-start") expect(`${mode} ${door} ${ordinary}`).not.toContain(FACT);
        expect(`${mode} ${door} ${ordinary}`).not.toContain(made.facts[0] as string);
      }
      for (const door of ["facts", "meaning", "prompt"]) expect(`${mode} ${door} ${got[door] as string}`).toContain(made.sources[0] as string);
      expect(block(got["prompt"] as string).includes(FACT)).toBe(mode !== "off");
    }
  }, 60_000);

  test("a search with no room to spare still gives the originals their places", () => {
    const id = w.person("Odalys");
    w.card(id, { facts: Array.from({ length: 30 }, (_, i) => ({ text: `Odalys walnuts ${String(i)}.`, source: `Shelf note ${String(i)} on another matter.` })) });
    const mine = w.memory("Odalys once mistook a bowl of walnuts for a bowl of pebbles and nobody laughed louder than she did.");
    const s = w.c.store;
    expect(s.search("Odalys walnuts", 3).some((h) => h.id === mine)).toBe(false);
    expect(s.search("Odalys walnuts", 3, undefined, { without: s.cardFactIds() })[0]?.id).toBe(mine);
  });
});
