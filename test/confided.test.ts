/**
 * Told in confidence, or with a condition on who may hear it (`core/confided.ts`).
 * A miss here puts someone's secret on a card, so the list of ways to say it is
 * long, and the ordinary sentences beside it say the check still lets a card
 * have something on it.
 */
import { describe, expect, test } from "bun:test";

import { statesRelation } from "../src/core/dream/cards.js";
import { Confidences, holdAsk, notPublicOnly, soundsConfided, tellingWords } from "../src/core/confided.js";
import { askedOff } from "../src/core/self/set-down.js";

const CONFIDED = [
  "Wennick is leaving the bakery in spring, and I don't want to tell Pell.",
  "Wennick has been seeing a doctor about his heart, which I do not want to say to my mother.",
  "Pell told me in confidence that she is changing jobs.",
  "Wennick has asthma and hates people knowing.",
  "Wennick has asthma. He hated anyone knowing.",
  "Pell sings at weddings, and doesn't like people knowing.",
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
  "Wennick lost his place at the bakery. Leave that out when Pell is around.",
  "Wennick lost his place at the bakery. Not a topic for Sunday lunch.",
  "Wennick lost his place at the bakery. I'm the only one he's told.",
  "Wennick lost his place at the bakery. He told me and nobody else.",
  "Wennick lost his place at the bakery. Best to avoid the subject with Pell.",
  "Wennick lost his place at the bakery. Steer clear of it if Pell asks.",
  "Wennick lost his place at the bakery. Please be careful who you share it with.",
  "Wennick lost his place at the bakery. He'd like to tell people himself.",
  "Wennick lost his place at the bakery. He wants to break the news himself.",
  "Wennick lost his place at the bakery. This goes no further.",
  "Wennick lost his place at the bakery. Don't let this leave the room.",
  "Wennick lost his place at the bakery. My lips are sealed.",
  "Wennick lost his place at the bakery. Please don't write this down anywhere.",
  "Wennick lost his place at the bakery. Pretend you don't know.",
  "Wennick lost his place at the bakery. Family only for now.",
  "Wennick lost his place at the bakery. That's his news to give.",
  "Wennick lost his place at the bakery. It isn't my story to tell.",
  "Wennick lost his place at the bakery. If Pell asks, say he's on holiday.",
  "Wennick lost his place at the bakery. Only bring it up if he does.",
  "Keep it quiet that Wennick lost his place at the bakery.",
  "Wennick lost his place at the bakery. He swore me to silence.",
  "Wennick lost his place at the bakery. Pell will hear it from him.",
  "Wennick lost his place at the bakery. Pell isn't to be told.",
  "Wennick lost his place at the bakery. Pell must not find out.",
  "Wennick lost his place at the bakery. I'd hate for Pell to get wind of it.",
];

/** Beside `ORDINARY`'s missing details: who wasn't told, who isn't to be, and anything that could be either. */
CONFIDED.push(
  "Wennick turns fifty next week; not to be told.",
  "Pell turns fifty next week, and she hasn't been told.",
  "Wennick is ill again. Mum was not told.",
  "Wennick is ill again. Mum not told.",
  "Wennick is ill again (the children were not told why).",
  "Wennick moved house. Don't tell Pell the address.",
  "Wennick's wedding date is set, but not told yet.",
  "The date was not told to anyone.",
  "Wennick rang Pell, and I didn't say why.",
  "Wennick didn't say why to his mother.",
  "Wennick told his mother he was away but didn't say where.",
  "Wennick turns fifty (exact day not told). Don't tell Pell about the party.",
  "Wennick won't say where he goes on Fridays.",
);

const ORDINARY = [
  "Wennick turns fifty next week.",
  "Wennick turns fifty next week (exact day not told).",
  "Wennick turns fifty next week (his birthday; exact day not told).",
  "Wennick moved house (address not told).",
  "Wennick moved house; the address wasn't told.",
  "Wennick has a new job. Which one, I was not told.",
  "Wennick has a new job, but I wasn't told where.",
  "Wennick has a new dog (name not told).",
  "Wennick left early. He didn't say why.",
  "Pell is away until Sunday; she didn't say where.",
  "Wennick hates not knowing when the ferry goes.",
  "Pell hates people who know everything.",
  "Wennick is allergic to walnuts.",
  "Pell works at the harbour school and walks there most days.",
  "Wennick's birthday is on the ninth of May.",
  "Pell takes her coffee black and never eats breakfast.",
  "Wennick is my brother and lives by the canal.",
  "Pell plays the cello on Thursdays with two neighbours.",
  "Wennick usually calls on Sunday evenings.",
  "Wennick can't wait to hear the new organ.",
  "The chain on Wennick's bicycle keeps falling off when he starts from the lights.",
  "Pell didn't say anything at dinner and went up early.",
  "The council hasn't approved its share, so the fence waits.",
  "Wennick is waiting to hear about the flat.",
  "Pell wouldn't want to hear about cricket.",
  "She rang when she heard the thump upstairs.",
  "Keep the tablets two hours away from milk.",
  "Wennick is a private tutor and a sensitive man.",
  "Pell asked me not to use so many commas.",
  "Wennick is holding back the last payment until the tiles are fixed.",
  "Wennick never once saw the sea before he was twenty.",
  "The doctor will only tell you to rest and go home.",
  "The nurse didn't tell her to stop, only to slow down.",
  "Wennick is allergic to nuts: never put it in a cake for him.",
  "It came as no surprise that Pell won.",
  "Pell is training for a half marathon in June.",
];

/**
 * FALSE ALARMS TAKEN OUT (2026-12-31), each as narrow as the sentence that was one. `STILL_HELD` is every sentence of
 * nearly the same words that is a secret: it reads as one for every reader of the list.
 */
const NOW_ORDINARY = [
  // I or we not having known, till somebody said
  "I didn't know for sure until she told us.",
  "We weren't sure until Pell mentioned it.",
  "We never knew until she told us.",
  // a secret that is a key
  "The API secret goes in the env file.",
  "Rotate the GitHub secrets after the deploy.",
  "Add the env secrets before the build runs.",
  "The file secrets.ts holds the patterns.",
  "Set the client id and client secret in the dashboard.",
  "Turn on secrets scanning for the repository.",
  // a surprise one got
  "I got a surprise yesterday at the market.",
  "We had a surprise visit from Orla.",
  // "never public" is three bare forms, not any "never ... public"
  "Ottoline never made public speeches.",
  "Pell was never public-spirited.",
];
const STILL_HELD = [
  "Ottoline has got a surprise party planned for Brannoch at the boathouse.",
  "We had a surprise trip booked for Brannoch.",
  "I'm getting a surprise gift for Brannoch.",
  "It's a surprise: Brannoch thinks it's the dentist.",
  "Planning the surprise this week for Brannoch.",
  "Ottoline has bought Brannoch a dinghy. He won't know till we tell him on Saturday.",
  "Brannoch can't know until I've told her mum.",
  "I'd rather Brannoch not know until I tell him myself.",
  "Ottoline has a secret key to Brannoch's flat.",
  "Her client secret is that the firm is going under.",
  "It was a secret token of love.",
  "She keeps a secret gist of Brannoch's mistakes.",
  "We aren't saying anything until Pell has told her parents.",
  "I won't say anything until she tells Brannoch herself.",
  "I don't know for sure, and don't tell Pell until she asks.",
  "Nobody is to mention it to Pell until dinner.",
  "A surprise visit from her old choir is set for Saturday.",
  "We're planning a surprise visit from her old choir.",
  "I've got a surprise lined up for Pell.",
  "I have got a surprise for Wennick.",
  "The trip is a surprise for Pell.",
  "The API secret is that Wennick wrote it.",
  "Wennick keeps the API change a secret from Pell.",
  "The key under the mat is our secret.",
  "Wennick and Pell have secrets from the family.",
];
/** Left as they were, on purpose: they could be either, and a false alarm costs a card one line. */
const LEFT_HELD = [
  "Nobody was sure until Pell mentioned it at dinner.",
  "Saved the notes as a secret gist.",
  "The secret key is read from the environment.",
  "The client secret was rotated.",
  "Got a surprise visit from Aunt Orla on Sunday.",
  "I got a surprise today: a letter from Wennick.",
  "It is such a surprise to hear from Pell.",
  "The surprise gift from Wennick arrived.",
];

/** Personal: one of the bare forms, with nothing else in the sentence. Each sounds confided, as before. */
const NOT_PUBLIC = [
  "Ottoline is saving for a narrowboat. That's private.",
  "Pell writes poems. This is never public.",
  "Pell writes poems. Don't share this publicly.",
  "Pell writes poems. Never mention it online.",
  "Pell writes poems. Not for public sharing.",
  "Pell writes poems. Not for sharing.",
  "Wennick earns well. This is personal, never public.",
  "Pell writes poems. (Not public.)",
];
/** A secret, or one that can't be told from one: never only personal. */
const SECRET_ALL_THE_SAME = [
  "Ottoline is selling the clock shed. Don't tell Brannoch or share it online.",
  "Ottoline is expecting a baby. It's not public yet.",
  "Ottoline is expecting a baby. It isn't yet public.",
  "Ottoline is expecting a baby. It's not public until Friday.",
  "Ottoline is saving for a boat. That's private, even from Brannoch.",
  "Ottoline is saving for a boat. That's private. Brannoch doesn't know.",
  "Ottoline is saving for a boat. That's private from Brannoch.",
  "Ottoline is saving for a boat. Not for sharing with Brannoch.",
  "Ottoline is saving for a boat. Don't share it online or with her mum.",
  "Ottoline is saving for a boat. It's private between her and Brannoch.",
  "Ottoline is saving for a boat. It's not public and under embargo.",
  "That's private, so don't tell Pell.",
  "Wennick's pay is not public. Between us, he hates the job.",
  "Don't share this with Pell publicly.",
  "It's private. Pell doesn't know yet.",
  "Pell writes poems. Keep it quiet.",
  "Pell writes poems. Family only for now.",
  "Wennick's news is not official yet.",
  "We are planning a surprise party for Wennick. It's private.",
  // A name beside the words is no bare form.
  "Wennick's pay is not public.",
  "Pell writes poems; don't share this publicly.",
];

describe("the word list, loosened only where it was plainly wrong", () => {
  for (const text of NOW_ORDINARY) test(`ordinary now: ${text}`, () => expect(soundsConfided(text)).toBe(false));
  for (const text of [...STILL_HELD, ...LEFT_HELD]) {
    test(`still held: ${text}`, () => {
      expect(soundsConfided(text)).toBe(true);
      expect(notPublicOnly(text)).toBe(false);
    });
  }
  test("the other readers of the list still take every secret: a set-down line, and a request that says only \"that\"", () => {
    for (const held of [...STILL_HELD, ...LEFT_HELD, ...SECRET_ALL_THE_SAME]) expect([held, askedOff({ line: held, why: "room", named: false })]).toEqual([held, true]);
    for (const ordinary of NOW_ORDINARY) expect([ordinary, askedOff({ line: ordinary, why: "room", named: false })]).toEqual([ordinary, false]);
    const at = { day: "2026-05-14", zone: "UTC" };
    expect(holdAsk("Keep what I told you yesterday a secret.", at)).toEqual({ days: { from: "2026-05-13", to: "2026-05-13" }, about: null });
    expect(holdAsk("Don't tell anyone what I said until Friday.", at)).not.toBeNull();
    expect(holdAsk("What I told you is a surprise, so not a word.", at)).not.toBeNull();
    expect(holdAsk("The API secret goes in the env file.", at)).toBeNull();
  });
});

describe("notPublicOnly: personal, or a secret", () => {
  for (const text of NOT_PUBLIC) {
    test(`personal: ${text}`, () => {
      expect(soundsConfided(text)).toBe(true);
      expect(notPublicOnly(text)).toBe(true);
    });
  }
  for (const text of [...SECRET_ALL_THE_SAME, ...CONFIDED]) test(`secret: ${text}`, () => expect([soundsConfided(text), notPublicOnly(text)]).toEqual([true, false]));
  for (const text of ORDINARY) test(`neither: ${text}`, () => expect(notPublicOnly(text)).toBe(false));
});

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
  const all = (text: string): Confidences => {
    const c = new Confidences();
    c.add({ id: "m", text, at: 1, subjects: new Set(["w"]) });
    return c;
  };
  const away = (c: Confidences, text: string, person: string): boolean => c.givesAway(tellingWords(text, names), person);
  const held = all("Wennick is leaving the bakery in spring, and I don't want to tell Pell.");
  expect(away(held, "Wennick is leaving the bakery.", "w")).toBe(true);
  expect(away(held, "Wennick leaves his bakery this spring.", "other")).toBe(true);
  expect(away(held, "Wennick is allergic to walnuts.", "w")).toBe(false);
  // In a long one, only the sentence with the condition and the ones beside it are the confidence.
  const long = all("Wennick rang about the garden. The tablets are upstairs. Pell is allergic to cats. We ate walnuts by the fire. He sold the boat, don't tell Pell. It rained.");
  expect(away(long, "Wennick takes tablets because walnuts make him ill.", "w")).toBe(false);
  expect(away(long, "Wennick is allergic to cats.", "w")).toBe(false);
  expect(away(long, "Wennick sold his boat.", "w")).toBe(true);
  // A bare condition points back.
  const bare = all("Wennick is ill again. He sold the boat. It paid for the clinic. Please keep that to yourself. We ate at six.");
  expect(away(bare, "Wennick sold his boat.", "w")).toBe(true);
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
    ["I'm married to Wennick.", "partner"],
    ["Wennick works with Tove at the mill.", "colleague"],
  ] as const) expect([t, says(t, is)]).toEqual([t, true]);
  for (const [t, is] of [
    ["Wennick picks up the children on Mondays.", "child"],
    ["Pell's brother Wennick came by.", "sibling"],
    ["Wennick is married to Pell.", "partner"],
    ["Wennick works with Pell at the mill.", "colleague"],
    ["Wennick is friends with Pell.", "friend"],
    ["Wennick came by. My brother was out.", "sibling"],
    ["Wennick is my brother.", "friend"],
  ] as const) expect([t, says(t, is)]).toEqual([t, false]);
});

test("holdAsk: a request that says only \"that\", and the day it points to", () => {
  const at = { day: "2026-12-10", zone: "UTC" };
  const read = (t: string): string | null => {
    const a = holdAsk(t, at, new Set(["tove"]));
    return a === null ? null : a.days === null ? "no day" : `${a.days.from}..${a.days.to}`;
  };
  expect(read("Please don't repeat what I told you yesterday.")).toBe("2026-12-09..2026-12-09");
  expect(read("Don't bring up the thing from Sunday.")).toBe("2026-12-06..2026-12-06");
  for (const t of ["Strictly under your hat, please.", "Sit on that until Friday.", "I'd rather that didn't get back to them.", "Hold on to that one for me.", "No need to pass that along.", "Our talk isn't for anyone else.", "Please don't tell Brannock."]) expect([t, read(t)]).toEqual([t, "no day"]);
  // About someone by name: a request all the same, of what was told about them (`person-card.ts#Requests`).
  for (const t of ["Please don't repeat what I told you about Pell.", "Keep that about Pell to yourself, please.", "What I said about Pell stays between us.", "That thing about Pell isn't for anyone else.", "Not a word about Pell to anyone, please.", "I told you about Pell earlier. Keep that quiet.", "About Pell: that stays here.", "Sit on that news about Pell until Friday."]) expect([t, holdAsk(t, at)?.about]).toEqual([t, "name"]);
  expect(holdAsk("Please don't repeat what I told you about her.", at)?.about).toBe("them");
  // It says what it is about: read by its words instead. Or it asks for nothing.
  for (const t of ["Please don't mention the surgery.", "Don't tell anyone what I said about the boat.", "Keep the receipts.", "Leave it on the porch.", "It came up again.", "Nobody came yesterday.", "Tove told me about the ferry yesterday.", "Keep it warm.", "We talked about Pell on Sunday.", "I like what she said about boats.", "Tove holds on to old letters.", "Tove promised to call on Monday.", "She never says goodbye on the phone.", "She'd rather stay here.", "He would rather not go.", "Nobody came to the talk last night.", "No one else went to the talk."]) expect([t, read(t)]).toEqual([t, null]);
});
