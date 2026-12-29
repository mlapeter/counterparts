/** The words behind person cards (`core/card-words.ts`; PEOPLE-2, decisions 16 to 20). Everyone is made up. */
import { expect, test } from "bun:test";

import { heardFrom, namesPerson, saysEnded, unfair, saysTogetherAgain, wayOut } from "../src/core/card-words.js";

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
  const ask = (t: string): boolean => wayOut(t, { names: W, owners: ["Tove"] })?.out === true;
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

test("an ending", () => {
  each(
    ["Wennick and I broke up.", "Wennick came to get the boxes. We broke up.", "Wennick and I split up in June.", "Wennick left me.", "Wennick left me last week.", "Wennick and I are separated.", "Wennick and I got divorced.", "I broke up with Wennick.", "We are getting divorced, Wennick and I. Wennick told the boys.", "Wennick is my ex now.", "Wennick and I don't speak anymore.", "I'm estranged from Wennick.", "I left Wennick in January."],
    (t) => saysEnded(t, W),
    true,
  );
  each(["Wennick left me a note.", "Wennick left me in charge.", "Wennick and I split up the chores.", "Wennick's parents got divorced.", "Wennick and Pell broke up.", "I left Wennick at the station.", "I left Wennick a message.", "Wennick and I are not going.", "We nearly broke up over it, Wennick and I."], (t) => saysEnded(t, W), false);
});

test("together again", () => {
  each(["Wennick and I are back together.", "Wennick and I got back together in May.", "Wennick rang. We made up."], (t) => saysTogetherAgain(t, W), true);
  each(["Don't mention Wennick this week.", "Please don't bring Wennick up for a while."], (t) => wayOut(t, { names: W })?.out === true, true);
  each(["Don't bring Wennick up for the committee post."], (t) => wayOut(t, { names: W })?.out === true, false);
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

const ODA = { names: ["oda"], role: "partner", owners: ["signe"], called: ["wife"] };
const RURIK = { names: ["rurik"], role: "sibling", owners: ["signe"] };

test("left out, for how long, and spoken of again", () => {
  const way = (t: string, who: Parameters<typeof wayOut>[1] = ODA): string => {
    const w = wayOut(t, who);
    return w === null ? "nothing" : !w.out ? "back" : w.lasts === null ? "for good" : `${String(w.lasts / 86_400_000)} days`;
  };
  for (const t of ["Please don't bring Oda up again.", "Oda is off limits.", "It hurts when you mention Oda.", "Forget Oda.", "Please don't bring Oda up until I say so.", "Please don't bring Oda up until I'm ready.", "Please don't bring Oda up until after the funeral.", "Don't bring Oda up till I can bear it."]) expect(`${t} ${way(t)}`).toBe(`${t} for good`);
  for (const t of ["Don't bring Oda up tonight.", "Oda rang. Please don't bring her up tonight.", "Don't mention my wife today."]) expect(`${t} ${way(t)}`).toBe(`${t} 0.75 days`);
  expect(way("Don't bring him up tonight.", { ...RURIK, before: "Rurik rang and it went badly." })).toBe("0.75 days");
  for (const t of ["Please don't bring Oda up again, today was awful.", "Don't talk to me about Oda today or ever again.", "Please don't bring Oda up, today was awful.", "I don't want to talk about Oda any more tonight."]) expect(`${t} ${way(t)}`).toBe(`${t} for good`);
  for (const t of ["I may talk about Oda with my therapist.", "I want to talk about Oda with my therapist.", "Mum may ask about Oda."]) expect(`${t} ${way(t)}`).toBe(`${t} nothing`);
  for (const t of ["I'm ready to talk about Oda again.", "I'd love to talk about Oda with you.", "You may bring Oda up."]) expect(`${t} ${way(t)}`).toBe(`${t} back`);
  expect(way("I can't talk about Oda right now.")).toBe("7 days");
  expect(way("Please don't bring Oda up until Friday.")).toBe("7 days");
  expect(way("Please don't bring Oda up until next week.")).toBe("14 days");
  expect(way("Please don't bring Oda up for a while.")).toBe("30 days");
  for (const t of ["You can mention Oda again.", "We're back together, and I'd love to talk about Oda again.", "It's fine to bring Oda up again."]) expect(`${t} ${way(t)}`).toBe(`${t} back`);
  for (const t of ["No, forget Oda, ask Orla instead.", "Forget Oda, ask Orla.", "Oda rang about the hedge.", "Can you ask Oda about the hedge?"]) expect(`${t} ${way(t)}`).toBe(`${t} nothing`);
});
