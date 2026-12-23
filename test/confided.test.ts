/**
 * Told in confidence, or with a condition on who may hear it (`core/confided.ts`).
 * A miss here puts someone's secret on a card, so the list of ways to say it is
 * long, and the ordinary sentences beside it say the check still lets a card
 * have something on it.
 */
import { describe, expect, test } from "bun:test";

import { statesRelation } from "../src/core/dream/cards.js";
import { givesAway, heldWords, soundsConfided, tellingWords } from "../src/core/confided.js";

const CONFIDED = [
  "Wennick is leaving the bakery in spring, and I don't want to tell Pell.",
  "Wennick has been seeing a doctor about his heart, which I do not want to say to my mother.",
  "Pell told me in confidence that she is changing jobs.",
  "Between us, Pell is not happy at the school.",
  "Pell is expecting, but nobody knows yet.",
  "Please keep this to yourself: Wennick sold the boat.",
  "Wennick failed the exam. Don’t mention it to his brother.",
  "Pell is moving north, though she hasn't told her sister.",
  "He would rather Pell never found out about the loan.",
  "You can tell Pell, but no one else, that the offer came.",
  "We are planning a surprise party for Wennick.",
  "Wennick asked me not to say where he was on Friday.",
  "Pell made me promise to keep quiet about the ring.",
  "Only Wennick and I know about the second mortgage.",
  "The house is for sale, off the record.",
  "Pell doesn't know that the dog was ill.",
  "I'd tell Pell only once it is signed.",
  "Wennick lost the job; Pell shouldn't hear it from us.",
  "It's a secret that Pell writes poems.",
  "Wennick is applying abroad. This stays here.",
  "Wennick leaving the bakery is not something I want Pell to hear.",
  "Wennick swore me to secrecy about the baby's name.",
  "Pell would be hurt if she knew that Wennick sold her painting.",
  "Not a word to Pell about the new kitchen.",
  "Say nothing to Wennick about the test results.",
  "Wennick is ill again; don't let Pell see this.",
  "Pell has no clue that Wennick is coming home.",
  "Wennick isn't aware that Pell applied for the post.",
  "Pell is not to know about the hospital.",
  "I want it kept from Wennick that the shop is closing.",
];

const ORDINARY = [
  "Wennick is allergic to walnuts.",
  "Pell works at the harbour school and walks there most days.",
  "Wennick's birthday is on the ninth of May.",
  "Pell takes her coffee black and never eats breakfast.",
  "Wennick is my brother and lives by the canal.",
  "Pell plays the cello on Thursdays with two neighbours.",
  "Wennick usually calls on Sunday evenings.",
  "Wennick can't wait to hear the new organ.",
  "Pell is training for a half marathon in June.",
];

describe("soundsConfided", () => {
  for (const text of CONFIDED) test(`held: ${text}`, () => expect(soundsConfided(text)).toBe(true));
  for (const text of ORDINARY) test(`ordinary: ${text}`, () => expect(soundsConfided(text)).toBe(false));
  test("nothing is not confided", () => {
    expect(soundsConfided(null)).toBe(false);
    expect(soundsConfided("")).toBe(false);
  });
});

test("givesAway: the same thing without its condition is still the same thing", () => {
  const names = new Set(["wennick", "pell"]);
  const held = heldWords("Wennick is leaving the bakery in spring, and I don't want to tell Pell.");
  expect(givesAway(tellingWords("Wennick is leaving the bakery.", names), held, true)).toBe(true);
  expect(givesAway(tellingWords("Wennick leaves his bakery this spring.", names), held, false)).toBe(true);
  expect(givesAway(tellingWords("Wennick is allergic to walnuts.", names), held, true)).toBe(false);
  // A long one doesn't hold every short fact that shares words with it here and there.
  const long = heldWords("Wennick rang about the garden. The tablets are upstairs. Pell is allergic to cats. We ate walnuts by the fire. He sold the boat, don't tell Pell.");
  expect(givesAway(tellingWords("Wennick takes tablets because walnuts make him ill.", names), long, true)).toBe(false);
  expect(givesAway(tellingWords("Wennick sold his boat.", names), long, true)).toBe(true);
});

test("statesRelation: said of them, as somebody's, in one sentence", () => {
  const who = new Set(["wennick"]);
  const owners = new Set(["tove"]);
  const says = (t: string, is: string): boolean => statesRelation(t, is, who, owners);
  for (const [t, is] of [
    ["My brother Wennick came by.", "sibling"],
    ["Wennick is my youngest son.", "child"],
    ["Wennick, Tove's husband, cooks.", "partner"],
    ["Tove is married to Wennick.", "partner"],
    ["Wennick is a friend from the choir.", "friend"],
    ["Lunch with Wennick, our neighbour.", "neighbour"],
  ] as const) expect([t, says(t, is)]).toEqual([t, true]);
  for (const [t, is] of [
    ["Wennick picks up the children on Mondays.", "child"],
    ["Pell's brother Wennick came by.", "sibling"],
    ["Wennick came by. My brother was out.", "sibling"],
    ["Wennick is my brother.", "friend"],
  ] as const) expect([t, says(t, is)]).toEqual([t, false]);
});
