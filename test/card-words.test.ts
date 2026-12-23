/** The words behind person cards (`core/card-words.ts`; PEOPLE-2, decisions 16 to 20). Everyone is made up. */
import { expect, test } from "bun:test";

import { asksToLeaveOut, heardFrom, intimate, looksLikeLoss, mayMean, maySayTurn, namesPerson, pastTense, presentTense, saysDied, saysEnded, unfair, saysTogetherAgain, wayOut } from "../src/core/card-words.js";

const each = (list: readonly string[], f: (t: string) => boolean, want: boolean): void => expect(list.filter((t) => f(t) !== want)).toEqual([]);
const W = ["Wennick"];

test("is it this person who is named", () => {
  expect(namesPerson("Did you like Sam Vance's new record?", ["Sam"])).toBe(false);
  expect(namesPerson("Sam Vance came by.", ["Sam Vance", "Sam"])).toBe(true);
  expect(namesPerson("Is Sam Monday's cook?", ["Sam"])).toBe(true);
  each(["will this work", "Will this work?", "Will you check it?", "it will rain", "where there's a will"], (t) => namesPerson(t, ["Will"]), false);
  each(["Will came by.", "I saw Will today.", "Is Will well?", "Will's boat"], (t) => namesPerson(t, ["Will"]), true);
  expect(namesPerson("wennick came by", W)).toBe(true);
});

test("asked to leave someone out", () => {
  const ask = (t: string): boolean => asksToLeaveOut(t, W, ["Tove"]);
  each(
    [
      "Please don't bring Wennick up again.", "Don't bring up Wennick.", "Never mention Wennick to me.", "Leave Wennick out of it.", "Forget about Wennick.", "Just forget Wennick, please.",
      "I don't want to talk about Wennick anymore.", "I don't want to talk about Wennick anymore; don't bring Wennick up.", "Can you stop mentioning Wennick?", "I'd rather not talk about Wennick.", "No more about Wennick, please.",
      "Tove asked me not to bring Wennick up again.", "Tove doesn't want to hear about Wennick.", "Please stop asking me about Wennick.", "Let's not talk about Wennick.", "I don't want Wennick brought up.", "Keep Wennick out of this.", "I'm done talking about Wennick.",
    ],
    ask,
    true,
  );
  each(
    [
      "Don't forget about Wennick on Friday.", "Don't forget Wennick.", "Leave Wennick out of the group order.", "We left Wennick out by mistake.", "Bring Wennick up to the cabin.", "Don't bring Wennick up to the cabin.", "Pell never mentions Wennick.",
      "Don't mention Wennick's surprise.", "Forget about Wennick's party, it moved.", "I never talk about work with Wennick.", "Wennick asked not to be called early.", "I'll never forget Wennick.", "You never mention Wennick, how is he?", "I want to talk about Wennick.", "Don't bring Pell up again, but Wennick is fine.",
      "Please don't bring Wennick Vance up again.", "Wennick grew up on a barge.", "I don't want to forget Wennick.",
    ],
    ask,
    false,
  );
});

test("a death", () => {
  each(["Wennick died last night.", "Wennick has died.", "Wennick passed away in May.", "Wennick is dead.", "We lost Wennick in March.", "Wennick's funeral is on Friday.", "The funeral for Wennick was small.", "It has been hard since Wennick died.", "We buried Wennick today."], (t) => saysDied(t, W), true);
  each(["Wennick's mother died.", "Wennick nearly died laughing.", "Wennick is dead tired.", "Wennick went to a funeral.", "We lost Wennick in the crowd.", "Wennick's phone died.", "Wennick Vance died last night.", "Wennick was dead set on it.", "Wennick planned the funeral."], (t) => saysDied(t, W), false);
});

test("an ending", () => {
  each(
    ["Wennick and I broke up.", "Wennick came to get the boxes. We broke up.", "Wennick and I split up in June.", "Wennick left me.", "Wennick left me last week.", "Wennick and I are separated.", "Wennick and I got divorced.", "I broke up with Wennick.", "We are getting divorced, Wennick and I. Wennick told the boys.", "Wennick is my ex now.", "Wennick and I don't speak anymore.", "I'm estranged from Wennick.", "I left Wennick in January."],
    (t) => saysEnded(t, W),
    true,
  );
  each(["Wennick left me a note.", "Wennick left me in charge.", "Wennick and I split up the chores.", "Wennick's parents got divorced.", "Wennick and Pell broke up.", "I left Wennick at the station.", "I left Wennick a message.", "Wennick and I are not going.", "We nearly broke up over it, Wennick and I."], (t) => saysEnded(t, W), false);
});

test("said of the living", () => {
  each(["Practises brass each evening.", "Lives in Bergen.", "Is allergic to walnuts.", "Her sister lives in Bergen.", "Usually swims on Sundays.", "She keeps bees."], presentTense, true);
  each(["Practised brass each evening.", "Was a clockmaker.", "Loved the sea.", "Died in May 2026.", "Always wanted a boat.", "Grew up on a barge."], presentTense, false);
});

test("said of then, and together again", () => {
  each(["Practised brass each evening.", "He only ate toast cut in triangles.", "Grew up on a barge.", "Was a clockmaker.", "Once swam the bay."], pastTense, true);
  each(["Allergic to walnuts.", "Vegetarian.", "Keeps bees.", "The red boat."], pastTense, false);
  each(["Wennick and I are back together.", "Wennick and I got back together in May.", "Wennick rang. We made up."], (t) => saysTogetherAgain(t, W), true);
  each(["My father Wennick taught me rope.", "Wennick grew up on a barge."], (t) => pastTense(t, W), true);
  each(["My father Wennick keeps bees and learned it late.", "Wennick makes jam from what she picked."], (t) => pastTense(t, W), false);
  each(["Don't mention Wennick this week.", "Please don't bring Wennick up for a while."], (t) => asksToLeaveOut(t, W), true);
  each(["Don't bring Wennick up for the committee post."], (t) => asksToLeaveOut(t, W), false);
  each(["Wennick and I are not back together.", "If Wennick and I got back together.", "Wennick and Pell are back together."], (t) => saysTogetherAgain(t, W), false);
});

test("fair to the person", () => {
  const no = (t: string): boolean => unfair(t, "owner") !== null;
  each(["Is a selfish liar.", "Has a drinking problem.", "Was diagnosed with asthma.", "Suffers from depression.", "Is lazy.", "Formerly known as Osric.", "Used to be called Osric.", "Goes by Ilse, not Osric.", "Is a terrible mother.", "Is pregnant."], no, true);
  each(["Allergic to walnuts.", "Works with dementia patients.", "Mends clocks by the canal.", "Is crazy about football.", "Lives in Bergen, not far from the harbour.", "Vegetarian since school.", "Has a daughter, Pell.", "Was a nurse for thirty years.", "Swims before work."], no, false);
  expect(heardFrom("Tamsin told me Wennick is leaving her husband.", W, ["Tove"])).toBe("Tamsin");
  expect(heardFrom("A letter claims Wennick owes money.", W)).toBe("A letter");
  expect(heardFrom("Apparently Wennick was fired.", W)).toBe("Apparently");
  expect(heardFrom("Wennick told me she moved to Bergen.", W, ["Tove"])).toBe(null);
  expect(heardFrom("Tove said Wennick keeps bees.", W, ["Tove"])).toBe(null);
  expect(heardFrom("Wennick keeps bees.", W)).toBe(null);
});

const KITTO = { names: ["kitto"], role: "child", owners: ["signe"] };
const ODA = { names: ["oda"], role: "partner", owners: ["signe"] };
const RURIK = { names: ["rurik"], role: "sibling", owners: ["signe"] };
const loss = (who: Parameters<typeof looksLikeLoss>[1], want: "died" | "ended" | null, list: readonly string[]): void => {
  expect(list.filter((t) => looksLikeLoss(t, who) !== want)).toEqual([]);
  // The cheap look before it lets every one through.
  if (want !== null) expect(list.filter((t) => !maySayTurn(t) || !mayMean(t, who))).toEqual([]);
};

test("what looks like a death: by name, as \"my son\", or as \"he\"", () => {
  loss(KITTO, "died", ["Kitto took his own life.", "Kitto killed himself in March.", "Kitto was killed on his bike.", "Kitto didn't make it.", "Kitto is gone.", "We lost our son Kitto.", "Our boy Kitto, only nine, died in the night.", "Kitto was in an accident. He died this morning.", "I don't know if I can go on since Kitto died.", "Kitto died; his phone keeps ringing.", "My son died this morning.", "We lost our son.", "We scattered Kitto's ashes.", "Signe's son died this morning.", "Our little boy passed away.", "The funeral is Friday. Kitto would have hated the hymns."]);
  loss({ ...KITTO, before: "Kitto was hit by a van." }, "died", ["He died this morning."]);
  loss(KITTO, null, ["Kitto lost his keys.", "Kitto is dead tired.", "Kitto passed his exam.", "Kitto's phone died.", "Isaura died last night. Kitto cried.", "My son Rurik died.", "My friend's son died.", "Kitto went to Isaura's funeral.", "Kitto is gone to the shop.", "Kitto's goldfish died.", "Kitto wears a fur coat to every funeral.", "Kitto left for school.", "My father died."]);
});

test("things die too: a word inside another, and talk of software and parties, hides nobody", () => {
  loss(KITTO, null, ["Kitto asked about the deadline.", "Kitto thinks the gravel is too coarse.", "Kitto asked for a diet plan.", "Kitto killed the process and restarted it.", "Kitto found some dead code in the parser.", "Kitto says the build died again.", "Kitto killed the old server. It was a dead branch anyway.", "Kitto killed it at the recital.", "Kitto passed on the offer.", "Kitto didn't make it to the party.", "Kitto removed a dead link.", "Kitto's agent died halfway.", "Kitto's session was killed.", "Kitto passed on what the teacher said.", "Kitto says the nightly job was killed by the watchdog.", "Kitto wants to kill two features.", "A long session died while Kitto was typing.", "Kitto fixed the dead-letter queue.", "Kitto lives upstairs; we broke upstairs windows."]);
  loss(KITTO, "died", ["Kitto is dead and nothing matters.", "The crash killed Kitto.", "Kitto was killed by a drunk driver.", "The poor boy died. Kitto was nine.", "Kitto passed on the Tuesday.", "Kitto didn't make it to the hospital.", "Kitto didn't make it through the night.", "The doctor said Kitto was dead.", "The hospital rang: Kitto has died.", "The day Kitto died the build was red.", "Kitto was found dead at the pier.", "Kitto killed himself.", "The cancer killed our son.", "That man killed Kitto.", "The drunk driver killed him. Kitto was nine."]);
});

test("what looks like an ending", () => {
  loss(ODA, "ended", ["Oda has filed for divorce.", "Oda wants a divorce.", "Oda left us.", "Oda moved out for good.", "The flat is so quiet since Oda moved out.", "My marriage to Oda is over.", "It's over between Oda and me.", "We called off the wedding.", "Oda's my ex now.", "We are getting divorced.", "Our marriage is over.", "I'm getting a divorce.", "My wife has left me.", "She filed the papers for the divorce today."]);
  loss(ODA, null, ["Oda left for work.", "Oda left me a note.", "Oda moved the piano.", "Bram is getting divorced.", "Bram rang. He filed for divorce.", "My sister rang. She is getting divorced.", "Oda is over at the pier.", "Oda separated the reeds by size.", "Oda and I went to a wedding."]);
  loss(RURIK, "ended", ["Rurik is dead to me.", "I'm estranged from Rurik."]);
  loss(RURIK, null, ["Rurik moved out of the city.", "We had a fight, Rurik and I.", "I never want to see Rurik's stupid face again."]);
});

test("left out, for how long, and spoken of again", () => {
  const way = (t: string, who: Parameters<typeof wayOut>[1] = ODA): string => {
    const w = wayOut(t, who);
    return w === null ? "nothing" : !w.out ? "back" : w.lasts === null ? "for good" : `${String(w.lasts / 86_400_000)} days`;
  };
  for (const t of ["Please don't bring Oda up again.", "Oda is off limits.", "It hurts when you mention Oda.", "Forget Oda.", "Please don't bring Oda up until I say so."]) expect(`${t} ${way(t)}`).toBe(`${t} for good`);
  for (const t of ["Don't bring Oda up tonight.", "Oda rang. Please don't bring her up tonight.", "Don't mention my wife today."]) expect(`${t} ${way(t)}`).toBe(`${t} 0.75 days`);
  expect(way("Don't bring him up tonight.", { ...RURIK, before: "Rurik rang and it went badly." })).toBe("0.75 days");
  for (const t of ["Please don't bring Oda up again, today was awful.", "Don't talk to me about Oda today or ever again.", "Please don't bring Oda up, today was awful.", "I don't want to talk about Oda any more tonight."]) expect(`${t} ${way(t)}`).toBe(`${t} for good`);
  for (const t of ["I may talk about Oda with my therapist.", "I want to talk about Oda with my therapist.", "Mum may ask about Oda."]) expect(`${t} ${way(t)}`).toBe(`${t} nothing`);
  for (const t of ["I'm ready to talk about Oda again.", "I'd love to talk about Oda with you.", "You may bring Oda up."]) expect(`${t} ${way(t)}`).toBe(`${t} back`);
  expect(way("I can't talk about Oda right now.")).toBe("7 days");
  expect(way("Please don't bring Oda up for a while.")).toBe("30 days");
  for (const t of ["You can mention Oda again.", "We're back together, and I'd love to talk about Oda again.", "It's fine to bring Oda up again."]) expect(`${t} ${way(t)}`).toBe(`${t} back`);
  for (const t of ["No, forget Oda, ask Orla instead.", "Forget Oda, ask Orla.", "Oda rang about the hedge.", "Can you ask Oda about the hedge?"]) expect(`${t} ${way(t)}`).toBe(`${t} nothing`);
});

test("an ex's card is plain facts", () => {
  each(["Loves being read to when she can't sleep.", "It was kind, and it was sad.", "Builds harpsichords at home.", "Sings every morning."], intimate, true);
  each(["Restores old maps for a living.", "Allergic to shellfish.", "Vegetarian."], intimate, false);
});
