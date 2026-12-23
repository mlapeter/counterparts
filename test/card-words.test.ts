/** The words behind person cards (`core/card-words.ts`; PEOPLE-2, decisions 16 to 20). Everyone is made up. */
import { expect, test } from "bun:test";

import { asksToLeaveOut, heardFrom, namesPerson, pastTense, presentTense, saysDied, saysEnded, unfair, saysTogetherAgain } from "../src/core/card-words.js";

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
