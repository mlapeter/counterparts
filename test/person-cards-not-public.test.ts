/**
 * PERSONAL IS NOT SECRET (2026-12-31). A memory that says it is private or not for the public, and keeps nothing
 * from anyone by name, may be a fact on a person's card, and the fact keeps the note. "Don't tell Brannoch" stays
 * off the card, as before, and so does whatever can't be told from it. Through the real door: MCP `remember`, a
 * whole night whose cards child answers through the dream tool, then the card as a session is shown it.
 * Hermetic; every name and word is made up.
 */
import { afterEach, beforeEach, expect, test } from "bun:test";

import { runNight } from "../src/adapters/claude-code/night-run.js";
import type { NightAnswer } from "../src/adapters/claude-code/night-run.js";
import { peopleView } from "../src/adapters/dashboard/web/views/people.js";
import { McpServer } from "../src/adapters/mcp/index.js";
import { Counterpart } from "../src/core/counterpart.js";
import type { Seat } from "../src/core/counterpart.js";
import { PEOPLE_FIELD } from "../src/core/counterpart-types.js";
import { NOT_PUBLIC_NOTE } from "../src/core/dream/cards.js";
import { readPersonCard, setCardsWriting } from "../src/core/person-card.js";
import { CARDS_NAMED_HEADER, CARDS_START_HEADER } from "../src/core/person-cards-show.js";
import { CardWorld } from "./person-cards-fixture.js";

let w: CardWorld;
beforeEach(() => void (w = new CardWorld()));
afterEach(() => w.done());

const TALK = "aaaa1111-0000-4000-8000-000000000401";
let runs = 0;

const door = async (args: Record<string, unknown>): Promise<Record<string, unknown>> => {
  const s = new McpServer({ counterpart: w.c, session: TALK, scope: w.here, registryDir: w.store, env: {} });
  return (await s.call("remember", { session: TALK, saidBy: "owner", ...args })).structuredContent;
};
const remember = async (text: string): Promise<string> => (await door({ text }))["id"] as string;

/** A whole night, whose cards child answers with these. What the ask showed it comes back. */
async function night(people: readonly Record<string, unknown>[], confided: readonly string[] = []): Promise<string> {
  const open = (): Counterpart => Counterpart.open({ dir: w.store, timeZone: "UTC", budgetBytes: 9_000 });
  let asked = "";
  const seat: Seat<NightAnswer> = {
    name: "test",
    async answer(ask) {
      if (ask.act === "cards") {
        const c = open();
        try {
          const s = new McpServer({ counterpart: c, session: ask.session, scope: ask.scope, registryDir: w.store, env: { COUNTERPARTS_NIGHT_CHILD: ask.act, COUNTERPARTS_NIGHT_RUN: ask.run } });
          asked = JSON.stringify(await s.call("dream", { session: ask.session, phase: "cards" }));
          await s.call("dream", { session: ask.session, phase: "cards", people, confided });
        } finally {
          c.close();
        }
      }
      return { refused: null, started: true, code: 0, timedOut: false, error: null, ms: 1 };
    },
  };
  runs += 1;
  await runNight({ open, config: { dataDir: w.store, injectionBudgetBytes: 9_000 }, run: `nrn_np${String(runs)}`, session: `s-night-np${String(runs)}`, scope: w.here, kind: { kind: "night" }, seat });
  return asked;
}
const facts = (id: string): string[] => (readPersonCard(w.c.store, id)?.facts ?? []).map((f) => f.text);

test("through remember and a night: the personal fact is on the card with its note; \"don't tell Brannoch\" is not there in any form", async () => {
  const ottoline = w.person("Ottoline");
  w.person("Brannoch");
  setCardsWriting(w.c.store, "on");
  const sister = await remember("Ottoline is my sister and she restores church organs.");
  const boat = await remember("Ottoline is saving for a narrowboat. That's private.");
  const shed = await remember("Ottoline is selling the clock shed, but don't tell Brannoch.");

  const asked = await night([
    { id: ottoline, kind: "person", relation: "sibling", relationFrom: [sister], facts: [{ text: "Restores church organs.", from: [sister], who: true }, { text: "Putting money by for a narrowboat.", from: [boat] }, { text: "Selling the clock shed.", from: [shed] }] },
  ]);
  // The night is shown the personal memory and never the secret.
  expect(asked).toContain("narrowboat");
  expect(asked).not.toContain("clock shed");
  expect(asked).not.toContain(shed);

  // Stored: the fact's own words end with the note.
  expect(facts(ottoline)).toEqual(["Restores church organs.", `Putting money by for a narrowboat. ${NOT_PUBLIC_NOTE}`]);
  const card = readPersonCard(w.c.store, ottoline);
  // The line at the top is for a confidence, and nothing on this card is one.
  expect(card?.signs.confided).toBe(false);

  // As a session sees it: named, and at a start.
  w.whose = true;
  w.show("named");
  const said = w.say(TALK, "Ottoline rang about Sunday.");
  const named = said.slice(said.indexOf(CARDS_NAMED_HEADER));
  expect(named).toContain("Putting money by for a narrowboat. Not for public sharing (you said,");
  expect(named).not.toContain("shed");
  expect(named).not.toContain("Brannoch");
  w.show("named-and-start");
  const start = w.start("aaaa1111-0000-4000-8000-000000000402", { budget: 9_000 });
  const at = start.slice(start.indexOf(CARDS_START_HEADER)).split("\n\n")[0] as string;
  expect(at).toContain("Putting money by for a narrowboat. Not for public sharing");
  expect(at).not.toContain("shed");

  // The dashboard's People page, and the fact opened as a memory.
  const page = JSON.stringify(peopleView({ store: w.c.store } as unknown as Parameters<typeof peopleView>[0]));
  expect(page).toContain(`Putting money by for a narrowboat. ${NOT_PUBLIC_NOTE}`);
  expect(page).not.toContain("shed");
  const fid = card?.facts[1]?.id as string;
  expect(w.c.store.row(fid)?.body).toBe(`Putting money by for a narrowboat. ${NOT_PUBLIC_NOTE}`);

  // Said again by a later night, with the note, without it, or with it put another way: one fact, one note.
  const again = ["Putting money by for a narrowboat.", `Putting money by for a narrowboat. ${NOT_PUBLIC_NOTE}`, "Putting money by for a narrowboat. Not for public sharing", "Putting money by for a narrowboat (not for public sharing)."];
  await night([{ id: ottoline, kind: "person", facts: again.map((text) => ({ text, from: [boat] })) }]);
  expect(facts(ottoline).filter((t) => t.includes("narrowboat"))).toEqual([`Putting money by for a narrowboat. ${NOT_PUBLIC_NOTE}`]);
}, 120_000);

test("unsure stays off: personal words in somebody else's telling, with a secret beside them, in a newer version of a secret, or that the night calls a confidence", async () => {
  const ottoline = w.person("Ottoline");
  w.person("Brannoch");
  setCardsWriting(w.c.store, "on");
  const plain = await remember("Ottoline keeps bees behind the harbour.");
  const heard = await remember("Brannoch told me Ottoline is moving to the coast. That's private.");
  const both = await remember("Ottoline is leaving the choir. That's private, and Brannoch doesn't know yet.");
  const first = await remember("Ottoline has bought the mill, but don't tell Brannoch.");
  const newer = ((await door({ text: "Ottoline has bought the mill and the yard. That's private.", updates: first }))["id"] as string) ?? "";
  const judged = await remember("Ottoline is learning the oboe. That's private.");

  const asked = await night(
    [{ id: ottoline, kind: "person", facts: [{ text: "Keeps bees behind the harbour.", from: [plain] }, { text: "Brannoch says she is moving to the coast.", from: [heard] }, { text: "Leaving the choir.", from: [both] }, { text: "Bought the mill.", from: [newer] }, { text: "Learning the oboe.", from: [judged] }] }],
    [judged],
  );
  expect(asked).not.toContain("choir");
  expect(asked).not.toContain("mill");
  expect(facts(ottoline)).toEqual(["Keeps bees behind the harbour."]);
}, 120_000);

test("written in a session: a personal memory goes on the card in its own words, note and all; a secret is saved and stays off", async () => {
  const ottoline = w.person("Ottoline");
  w.person("Brannoch");
  setCardsWriting(w.c.store, "on");
  const on = await door({ text: "Ottoline is saving for a narrowboat. That's private.", saidBy: "self", kind: "person", [PEOPLE_FIELD]: ["Ottoline"] });
  const off = await door({ text: "Ottoline is selling the clock shed, but don't tell Brannoch.", saidBy: "self", kind: "person", [PEOPLE_FIELD]: ["Ottoline"] });
  expect(typeof off["id"]).toBe("string");
  expect(facts(ottoline)).toEqual(["Ottoline is saving for a narrowboat. That's private."]);
  expect(on["id"]).toBe(readPersonCard(w.c.store, ottoline)?.facts[0]?.id);

  // A newer version that drops the note would put it on the card bare: it is saved, and the card says nothing of it.
  const bare = await door({ text: "Ottoline is saving for a wide-beam boat.", saidBy: "self", kind: "person", [PEOPLE_FIELD]: ["Ottoline"], updates: on["id"] });
  expect(typeof bare["id"]).toBe("string");
  expect(facts(ottoline).filter((t) => !t.includes("private"))).toEqual([]);
}, 120_000);

test("a correction over a night's fact that carries the note doesn't take its place without one", async () => {
  const ottoline = w.person("Ottoline");
  setCardsWriting(w.c.store, "on");
  const plain = await remember("Ottoline keeps bees behind the harbour.");
  const boat = await remember("Ottoline is saving for a narrowboat. That's private.");
  await night([{ id: ottoline, kind: "person", facts: [{ text: "Keeps bees behind the harbour.", from: [plain] }, { text: "Putting money by for a narrowboat.", from: [boat] }] }]);
  const fid = readPersonCard(w.c.store, ottoline)?.facts.find((f) => f.text.includes("narrowboat"))?.id as string;
  await door({ text: "Ottoline is putting money by for a wide-beam boat.", saidBy: "self", updates: fid });
  expect(facts(ottoline).filter((t) => t.includes("boat") && !t.endsWith(NOT_PUBLIC_NOTE))).toEqual([]);
}, 120_000);

/** Each reads as private and is a secret all the same: somebody is named, or it waits for a day. With an EMPTY `confided` answer, code is the only gate. */
const SECRETS = [
  "Ottoline is selling the clock shed. Don't tell Brannoch or share it online.",
  "Ottoline is expecting a baby. It's not public yet.",
  "Ottoline has taken the post at the cannery. It isn't yet public.",
  "Ottoline is moving to the lighthouse. It's not public until Friday.",
  "Ottoline has bought a loom. That's private, even from Brannoch.",
  "Ottoline is learning the oboe. That's private. Brannoch doesn't know.",
  "Ottoline sold the dinghy. That's private from Brannoch.",
  "Ottoline is writing a novel. Not for sharing with Brannoch.",
  "Ottoline won the allotment prize. Don't share it online or with her mum.",
  "Ottoline has a new greenhouse. It's private between her and Brannoch.",
  "Ottoline is closing the bindery. It's not public and under embargo.",
];
const MARKS = /clock shed|baby|cannery|lighthouse|loom|oboe|dinghy|novel|allotment|greenhouse|bindery/u;

test("a secret that reads as private stays off: shown to no night, cited by none, with the night answering an empty confided list", async () => {
  const ottoline = w.person("Ottoline");
  w.person("Brannoch");
  setCardsWriting(w.c.store, "on");
  const plain = await remember("Ottoline keeps bees behind the harbour.");
  await remember("Ottoline restores church organs in the winter.");
  await remember("Ottoline plays the cello on Thursdays with two neighbours.");
  const ids: string[] = [];
  for (const text of SECRETS) ids.push(await remember(text));
  const asked = await night([{ id: ottoline, kind: "person", facts: [{ text: "Keeps bees behind the harbour.", from: [plain] }, ...ids.slice(0, 2).map((id, i) => ({ text: i === 0 ? "Selling the clock shed." : "Expecting a baby.", from: [id] }))] }]);
  expect(asked).not.toMatch(MARKS);
  for (const id of ids) expect(asked).not.toContain(id);
  expect(facts(ottoline)).toEqual(["Keeps bees behind the harbour."]);
  w.show("named");
  const said = w.say(TALK, "Ottoline rang about Sunday.");
  // Told since the night they'd be notes; this was all told before it, and none is on the card.
  expect(said.slice(said.indexOf(CARDS_NAMED_HEADER)).split("Newer:")[0]).not.toMatch(MARKS);
}, 120_000);

test("written in a session: the same secrets are saved and never go on the card", async () => {
  const ottoline = w.person("Ottoline");
  w.person("Brannoch");
  setCardsWriting(w.c.store, "on");
  for (const text of SECRETS) expect(typeof (await door({ text, saidBy: "self", kind: "person", [PEOPLE_FIELD]: ["Ottoline"] }))["id"]).toBe("string");
  expect(facts(ottoline)).toEqual([]);
}, 120_000);

test("a relation is not read from a personal memory: it would carry no note", async () => {
  const ottoline = w.person("Ottoline");
  setCardsWriting(w.c.store, "on");
  const sister = await remember("Ottoline is my sister. That's private.");
  await remember("Ottoline restores church organs in the winter.");
  await remember("Ottoline plays the cello on Thursdays with two neighbours.");
  const bees = await remember("Ottoline keeps bees behind the harbour.");
  await night([{ id: ottoline, kind: "person", relation: "sibling", relationFrom: [sister], facts: [{ text: "Keeps bees behind the harbour.", from: [bees] }] }]);
  expect(facts(ottoline)).toEqual(["Keeps bees behind the harbour."]);
  expect(readPersonCard(w.c.store, ottoline)?.role).toBeNull();
  // Said plainly, it is read.
  const plainly = await remember("Ottoline is my sister, the younger of us two.");
  await night([{ id: ottoline, kind: "person", relation: "sibling", relationFrom: [plainly] }]);
  expect(readPersonCard(w.c.store, ottoline)?.role).toBe("sibling");
}, 120_000);

test("the note never costs a fact its place on a session's card, and is never cut off it", async () => {
  const ottoline = w.person("Ottoline");
  setCardsWriting(w.c.store, "on");
  const boat = await remember("Ottoline is saving for a narrowboat with a green roof and brass lamps. That's private.");
  await remember("Ottoline restores church organs in the winter.");
  await remember("Ottoline plays the cello on Thursdays with two neighbours.");
  const long = "Putting money by, a little every month since the spring before last, for a narrowboat with a green roof, brass lamps, a coal stove, a rope fender and room for the organ pipes she mends.";
  expect(Buffer.byteLength(long)).toBeLessThanOrEqual(200);
  expect(Buffer.byteLength(`${long} ${NOT_PUBLIC_NOTE}`)).toBeGreaterThan(200);
  await night([{ id: ottoline, kind: "person", facts: [{ text: long, from: [boat] }] }]);
  expect(facts(ottoline)).toEqual([`${long} ${NOT_PUBLIC_NOTE}`]);
  w.show("named");
  const said = w.say(TALK, "Ottoline rang about Sunday.");
  expect(said.slice(said.indexOf(CARDS_NAMED_HEADER))).toContain(`${long} Not for public sharing`);
}, 120_000);
