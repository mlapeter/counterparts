/**
 * LIKENESS BY WORDS (`core/likeness.ts`), on 40 invented memories: each with a quotation (`q`), one lightly changed (`e`),
 * one retold in other words (`p`), something unrelated that shares an everyday phrase (`o`) and something unrelated that
 * shares a name or a word (`n`). The second list was written after the measure was chosen, and nothing was tuned on it.
 */
import { describe, expect, test } from "bun:test";

import { likenessTo } from "../src/core/likeness.js";

type Said = { d: string; q: string; e: string; p: string; o: string; n: string };
const TUNED: readonly Said[] = [
 { d: "Odile keeps the spare greenhouse key under the blue watering can by the back step.", q: "By the old rule the spare greenhouse key is under the blue watering can, so nobody is locked out.", e: "The spare key of the greenhouse sits under that blue watering can by the back step.", p: "If the glasshouse is locked, look beneath the can Odile waters with.", o: "He left the boots by the back step and went in for tea.", n: "Odile sings in the choir on Thursdays and never misses a practice." },
 { d: "I want to go to the market early on Friday for plums.", q: "She said she wants plums: I want to go to the market early on Friday, and nobody argued.", e: "He wants to go to the market early on Friday because the plums sell out.", p: "Fruit shopping happens at the end of the week, before the crowd.", o: "I want to go to the sea with Ines in the spring.", n: "The plums on the old tree are ripe at last." },
 { d: "Bram was told he has to have the operation on his left knee in February, and he is scared.", q: "What stays with me is that Bram has to have the operation on his left knee in February.", e: "Bram will have the operation on the left knee this February and is scared of it.", p: "Surgery is coming for Bram's leg and it frightens him.", o: "We were told he has to have a ticket before he gets on the boat.", n: "Bram repaired the ferry bell with a strip of leather." },
 { d: "The kiln must cool two hours before anyone opens it.", q: "Two warnings say the kiln must cool two hours before anyone opens it.", e: "The kiln should cool for two hours before anyone opens it, by both warnings.", p: "Opening a hot kiln too soon cracks the pots, so wait a good while.", o: "Two hours before anyone else woke, the cat was at the door.", n: "The kiln was bought from a school that closed." },
 { d: "At the end of the day I like to sit on the porch and say nothing to anyone.", q: "He told me: at the end of the day I like to sit on the porch and say nothing.", e: "At the end of a day he likes to sit on the porch, saying nothing to anyone.", p: "Evenings are for silence outside, by himself.", o: "At the end of the day I had to pay for the whole crate.", n: "The porch needs two new boards before winter." },
 { d: "Tamsin lost her job at the bakery on Monday and hasn't told her mother yet.", q: "I kept thinking that Tamsin lost her job at the bakery on Monday.", e: "Tamsin has lost her job at the bakery and her mother hasn't been told yet.", p: "Work ended for Tamsin this week, and her family doesn't know.", o: "He hasn't told her mother yet that the wedding cake is lemon.", n: "Tamsin paints small boats on driftwood." },
 { d: "The password hint for the boat shed is the year grandfather came home.", q: "A line I read twice: the boat shed is the year grandfather came home.", e: "For the boat shed, the hint is the year that grandfather came home.", p: "Think of the old man's return and you can get into the shed.", o: "It was the year the river came up to the second stair.", n: "Grandfather carved spoons out of pear wood." },
 { d: "We agreed that the deposit for the cottage is four hundred and is due on the ninth of March.", q: "The deposit for the cottage is four hundred and is due on the ninth of March, the notes say.", e: "For the cottage the deposit is four hundred, due the ninth of March.", p: "Early in spring some money has to go to the owner of the holiday house.", o: "The library book is due on the ninth and Ines still hasn't read it.", n: "The cottage garden has a quince tree." },
 { d: "Ines is allergic to walnuts, and her throat swells within minutes.", q: "In the dream I remembered that Ines is allergic to walnuts, and her throat swells.", e: "Ines has an allergy to walnuts; her throat swells in minutes.", p: "Nuts are dangerous for Ines.", o: "The kettle boils within minutes, and her tea is always too strong.", n: "Walnuts make a good brown dye for wool." },
 { d: "Let me know if you need anything else from me before the meeting with the notary on Tuesday.", q: "She wrote: let me know if you need anything else from me before the meeting with the notary.", e: "He asks whether I need anything else from him before Tuesday's meeting with the notary.", p: "There is an appointment about the papers this week and help was offered.", o: "Let me know if you need anything else from the shop, I'm going at four.", n: "The notary plays the cello badly and with joy." },
 { d: "Jory owes his brother twelve hundred for the van and avoids his calls.", q: "It is a sad thing that Jory owes his brother twelve hundred for the van.", e: "Jory owes twelve hundred to his brother for the van and avoids the calls.", p: "Family debt over a vehicle keeps the two of them from talking.", o: "The dog waits for the van and barks when it turns the corner.", n: "Jory can whistle two notes at once." },
 { d: "The doctor said that the results will be back in a week or two and not to worry.", q: "I wrote down that the doctor said that the results will be back in a week or two.", e: "According to the doctor the results are back in a week or two, and she should not worry.", p: "Waiting for the clinic to call is the hard part of this month.", o: "The plumber will be back in a week or two with the right valve.", n: "The doctor keeps bees behind the surgery." },
 { d: "Every Sunday the three of them swim across the reservoir before breakfast.", q: "I like it that every Sunday the three of them swim across the reservoir.", e: "The three of them swim over the reservoir each Sunday before breakfast.", p: "Cold water is a weekly habit for the trio.", o: "The three of them shared one umbrella all the way to the station.", n: "The reservoir was low enough to show the old church wall." },
 { d: "Maud's funeral is on Thursday at two and Piet will read the poem about the heron.", q: "Piet will read the poem about the heron, and it will be quiet then.", e: "Piet reads the poem on the heron at Maud's funeral, Thursday at two.", p: "He agreed to speak some verse when they bury her.", o: "The bus is on Thursday at two and it is always late.", n: "A heron stood on the jetty for an hour." },
 { d: "I don't know what to do about the letter from the landlord, he wants us out by June.", q: "The letter from the landlord, he wants us out by June, is under the fruit bowl.", e: "The landlord's letter says he wants us out by June and I don't know what to do.", p: "They may lose the flat this summer.", o: "I don't know what to do about the squeak in the stairs.", n: "The landlord painted the hallway green." },
 { d: "The recipe uses three eggs, a spoon of rye flour and the juice of a bitter orange.", q: "For the cake: three eggs, a spoon of rye flour and the juice of a bitter orange.", e: "It takes three eggs, one spoon of rye flour and a bitter orange's juice.", p: "A citrus cake with dark grain, as she makes it.", o: "He had a spoon of honey and the last of the bread.", n: "Rye grows well on the sandy field." },
 { d: "Corin is going to ask Lise to marry him on the lighthouse stairs at new year.", q: "I know that Corin is going to ask Lise to marry him on the lighthouse stairs.", e: "Corin wants to ask Lise to marry him at new year, on the stairs of the lighthouse.", p: "There is a proposal planned for the holidays by the sea.", o: "She is going to ask the school for a later bus.", n: "The lighthouse lamp was replaced by a smaller one." },
 { d: "It was one of the best days of my life, and it rained the whole time in Skerrow.", q: "He said it was one of the best days of my life, and it rained the whole time.", e: "One of the best days of his life, and in Skerrow it rained all the time.", p: "A wet trip up north made him very happy.", o: "It was one of the best days of the summer for the swifts.", n: "Skerrow has one shop and two chapels." },
 { d: "The blue folder in the bottom drawer holds the adoption papers.", q: "Something about the blue folder in the bottom drawer stays with me.", e: "The adoption papers are in the blue folder, in the bottom drawer.", p: "Proof of how the child came to them is in the desk.", o: "The scissors are in the bottom drawer with the string.", n: "The adoption of the new timetable caused a queue." },
 { d: "Please don't tell anyone that I was the one who broke the window of the chapel.", q: "I was the one who broke the window of the chapel, he said, and laughed.", e: "He was the one who broke that window of the chapel, and nobody should be told.", p: "A confession about some glass, kept quiet since school.", o: "Please don't tell anyone that the cake is from the shop.", n: "The chapel roof was mended with slate from the quarry." },
 { d: "Nils drinks again since the harvest, mostly alone in the barn after supper.", q: "Nils drinks again since the harvest, and I don't know how to say it.", e: "Since the harvest Nils is drinking again, mostly alone in the barn.", p: "The bottle is back in his life and he hides it.", o: "The cat sleeps in the barn after supper and comes in at dawn.", n: "The harvest supper is held in the long barn." },
 { d: "Her new address is the yellow house behind the cooperage, second bell.", q: "I pictured the yellow house behind the cooperage, second bell, with the light on.", e: "She lives in the yellow house behind the cooperage now, at the second bell.", p: "She moved to a place near where the barrels are made.", o: "Her new address book is red and has gold edges.", n: "The cooperage smells of wet oak." },
 { d: "As far as I can tell there is nothing wrong with the engine, it is only the fuel filter.", q: "As far as I can tell there is nothing wrong with the engine, he said again.", e: "There's nothing wrong with the engine as far as he can tell, only the fuel filter.", p: "A cheap part was clogging the motor.", o: "As far as I can tell there is no one in the garden.", n: "The engine shed has been turned into a café." },
 { d: "Runa's stammer comes back when her father is in the room.", q: "I noticed that Runa's stammer comes back when her father is in the room.", e: "The stammer of Runa comes back whenever her father is in that room.", p: "She can't speak freely near him.", o: "The smell of paint comes back when it is warm in the room.", n: "Runa knits socks with five needles." },
];
const HELD_OUT: readonly Said[] = [
 { d: "Ottilie sold her wedding ring to pay the vet and told only me.", q: "It came back to me that Ottilie sold her wedding ring to pay the vet.", e: "Ottilie has sold the wedding ring to pay for the vet, and only I was told.", p: "The dog's treatment cost her something she can't get back.", o: "She told only me and the postman about the new kittens.", n: "Ottilie grows beans against the south wall." },
 { d: "It would be nice if somebody could take care of the bees while we are in Trondheim.", q: "He wrote that it would be nice if somebody could take care of the bees while we are in Trondheim.", e: "Somebody should take care of the bees while they are in Trondheim.", p: "The hives need a minder during the trip north.", o: "It would be nice if somebody could take care of the gate, it squeaks.", n: "Trondheim has a bridge painted red." },
 { d: "I have to be honest with you, I never liked the song about the miller.", q: "I have to be honest with you, I never liked the song about the miller, she said.", e: "To be honest with you, he never liked that song about the miller.", p: "That old tune always bored her.", o: "I have to be honest with you, the soup was burnt.", n: "The miller ground the corn twice." },
 { d: "Casper was fired from the shipyard for sleeping on the night watch.", q: "Casper was fired from the shipyard for sleeping, and the words stay.", e: "The shipyard fired Casper because he slept on the night watch.", p: "He dozed at work and it cost him his place.", o: "The owl was heard on the night watch at the camp.", n: "Casper paints eggs with wax." },
 { d: "There are a lot of reasons why we should not sell the field, and the spring is one of them.", q: "There are a lot of reasons why we should not sell the field, I read.", e: "There are many reasons not to sell the field, and the spring is one.", p: "Keep the land, for the water.", o: "There are a lot of reasons why we should not hurry, and lunch is one of them.", n: "The field was full of lapwings." },
 { d: "Yesterday evening Mathis cried for the first time since the accident.", q: "I think of how yesterday evening Mathis cried for the first time since the accident.", e: "Mathis cried yesterday evening, the first time since the accident.", p: "Grief found him at last, weeks after the crash.", o: "For the first time since the summer the stove was lit.", n: "Mathis plays chess by post." },
 { d: "The surprise party for Greta is at the boathouse on the twelfth, she must not know.", q: "The surprise party for Greta is at the boathouse on the twelfth, and I said nothing.", e: "Greta must not know of the surprise party at the boathouse on the twelfth.", p: "A secret celebration is being planned near the water.", o: "The concert is at the boathouse on the twelfth of May.", n: "Greta mends nets for the whole street." },
 { d: "He said he was sorry for what he said to her at the table.", q: "He said he was sorry for what he said to her at the table, and sat down.", e: "He was sorry for what he had said to her at table.", p: "An apology was made after the quarrel at dinner.", o: "He said he was sorry for the delay and gave us each a pear.", n: "The table was made of an old door." },
 { d: "Liv's blood pressure tablets are in the tin with the sailing boat on it.", q: "Liv's blood pressure tablets are in the tin with the sailing boat on it, I kept thinking.", e: "The blood pressure tablets of Liv are in that tin with the sailing boat.", p: "Her medicine is kept in a decorated box.", o: "The biscuits are in the tin with the castle on it.", n: "Liv has the loudest laugh in the office." },
 { d: "You can find the spare fuses behind the flour in the pantry.", q: "You can find the spare fuses behind the flour in the pantry, it says.", e: "The spare fuses can be found in the pantry, behind the flour.", p: "If the lights go, look near the baking things.", o: "You can find the best apples at the far end of the row.", n: "Flour got everywhere when the sack burst." },
 { d: "My sister and I have not spoken since our father sold the piano.", q: "My sister and I have not spoken since our father sold the piano, he told me.", e: "He and his sister have not spoken since their father sold the piano.", p: "An instrument came between the siblings.", o: "My sister and I have not been to the lake this year.", n: "The piano is out of tune in damp weather." },
 { d: "In my opinion the second version of the speech was much better than the first.", q: "In my opinion the second version of the speech was much better, he wrote.", e: "The second version of the speech was much better than the first one, in his opinion.", p: "The rewrite of the talk improved it.", o: "In my opinion the second half of the match was better than the first.", n: "The speech was given under a leaking tent." },
 { d: "Ferran's visa runs out at the end of August and he hasn't applied for a new one.", q: "Ferran's visa runs out at the end of August, and he smiled when he said it.", e: "The visa of Ferran runs out at August's end and he has not applied for a new one.", p: "His right to stay is about to lapse.", o: "The milk runs out at the end of every week.", n: "Ferran roasts chestnuts on the square." },
 { d: "We talked for a long time about whether to have another child.", q: "We talked for a long time about whether to have another child, and I listened.", e: "They talked a long time about whether they should have another child.", p: "Growing the family is an open question for them.", o: "We talked for a long time about whether to have another biscuit.", n: "The child next door has a red scooter." },
 { d: "Do not forget to water the lemon tree in the hall every other day.", q: "Do not forget to water the lemon tree in the hall, the note says.", e: "Don't forget that the lemon tree in the hall needs water every other day.", p: "The citrus plant indoors dries out fast.", o: "Do not forget to take your coat, it is cold in the hall.", n: "The lemon cake was gone in a minute." },
 { d: "The truth is that I was not at work on the day the barn burned down.", q: "The truth is that I was not at work on the day the barn burned down, he said.", e: "In truth he was not at work on the day that the barn burned.", p: "He had lied about where he was during the fire.", o: "The truth is that I was not at all hungry.", n: "The barn has a new roof of tin." },
];
/** A store too small to say which words are everybody's. */
const small = { list: () => [], docFrequency: () => new Map<string, number>() } as unknown as Parameters<typeof likenessTo>[0];

describe("does a text say nearly what a deleted memory said", () => {
  test("every quotation and light change is found, and no shared name; an everyday phrase only until other memories have it", () => {
    expect(TUNED.length + HELD_OUT.length).toBe(40);
    // Any six words in a row, which this takes the place of: 39, 18, 0, 21, 0.
    const all = [...TUNED, ...HELD_OUT];
    const both = (elsewhere: readonly string[]) => (["q", "e", "p", "o", "n"] as const).map((k) => all.filter((s) => likenessTo(small, [s.d], { elsewhere: () => elsewhere })(s[k])).length);
    expect(both([])).toEqual([40, 40, 0, 19, 0]);
    expect(both(all.flatMap((s) => [s.o, `${s.o} Twice.`, `${s.o} Again.`]))).toEqual([40, 40, 0, 4, 0]);
  });

  test("no memory is found in what was said of another", () => {
    const all = [...TUNED, ...HELD_OUT];
    for (const s of all) {
      const near = likenessTo(small, [s.d]);
      for (const other of all) if (other !== s) for (const k of ["d", "q", "e", "p", "o", "n"] as const) if (near(other[k])) throw new Error(`${s.d} ~ ${other[k]}`);
    }
  });

  test("a piece of six words or more is found, and one of nine whoever else says it", () => {
    const say = (d: string, piece: string, elsewhere: readonly string[] = []): boolean => likenessTo(small, [d], { elsewhere: () => elsewhere })(`Snow fell, ${piece}, and birds circled.`);
    for (const { d } of [...TUNED, ...HELD_OUT]) {
      const w = d.replace(/[.,]/g, "").split(" ");
      const pieces = (n: number): string[] => Array.from({ length: Math.max(0, w.length - n + 1) }, (_, i) => w.slice(i, i + n).join(" "));
      expect(pieces(6).filter((x) => !say(d, x))).toEqual([]);
      expect(pieces(9).filter((x) => !say(d, x, [x, x, x]))).toEqual([]);
    }
    expect(say("He told me that he is gay and that I am the first to know.", "he told me that he is gay")).toBe(true);
    const others = ["He told me that he is late.", "Jory? He told me that he is fine.", "He told me that he is a cook."];
    expect(say("He told me that he is gay and that I am the first to know.", "he told me that he is gay", others)).toBe(true);
    expect(say("He told me that he is gay and that I am the first to know.", "he told me that he is", others)).toBe(false);
    expect(say("He told me that he is gay and that I am the first to know.", "he told me that he is", others.slice(1))).toBe(true);
  });

  test("a memory that is only a few words is found by them: a name, a number, a plain sentence, in any writing", () => {
    for (const [d, q, other] of [
      ["Ottilie is pregnant again", "I thought: Ottilie is pregnant again, and it snowed.", "Ottilie is home again after the fair."],
      ["I hate him", "I wrote down I hate him and crossed it out.", "I hate the rain, he said."],
      ["Cornelius Vant", "On the envelope stood Cornelius Vant, nothing else.", "Cornelius brought two chairs."],
      ["7731", "The lock had 7731 on it.", "It was 17731 steps."],
      ["Sie trinkt wieder", "Und dann: sie trinkt wieder.", "Sie singt wieder."],
      ["그는 암에 걸렸다", "벽에 그는 암에 걸렸다 라고 써 있었다.", "그는 감기에 걸렸다."],
      ["姉は妊娠している", "誰かが姉は妊娠していると言った。", "姉は元気にしている。"],
      ["他有艾滋病", "梦里写着他有艾滋病。", "他有一只猫。"],
      ["เขาติดคุกอยู่", "มีคนบอกว่าเขาติดคุกอยู่", "เขาติดฝนอยู่"],
    ] as const) {
      const near = likenessTo(small, [d]);
      expect([d, near(q), near(other)]).toEqual([d, true, false]);
    }
  });

  test("writing without spaces is searched by its letters", () => {
    for (const [d, q, other] of [
      ["姉はパン屋の仕事を失ったが、まだ母に話していない。", "夢の中で、姉はパン屋の仕事を失ったが、と誰かが言った。", "まだ誰にも話していないが、庭に猫が来るようになった。"],
      ["小明欠他哥哥十二万块钱，一直不接电话。", "我读到小明欠他哥哥十二万块钱，就醒了。", "下雨的时候他一直不接电话。"],
      ["พี่สาวตกงานที่ร้านขนมปังและยังไม่ได้บอกแม่", "ในฝันมีคนพูดว่าพี่สาวตกงานที่ร้านขนมปังและยังไม่ได้บอกแม่", "เขายังไม่ได้บอกใครว่าแมวกลับมาแล้ว"],
    ] as const) {
      const near = likenessTo(small, [d]);
      expect([d, near(q), near(other)]).toEqual([d, true, false]);
    }
  });

  test("a title is found whole, and not when several other memories say it too", () => {
    const title = "The garden gate";
    const body = "Jory broke the latch and blamed the neighbour's boy for it.";
    const journal = "We walked past the garden gate and the swifts were out.";
    const others = (n: number) => () => Array.from({ length: n }, (_, i) => `Paint the garden gate, ${String(i)}.`);
    expect(likenessTo(small, [body], { title })(journal)).toBe(true);
    expect(likenessTo(small, [body], { title, elsewhere: others(2) })(journal)).toBe(true);
    expect(likenessTo(small, [body], { title, elsewhere: others(3) })(journal)).toBe(false);
    // Its own words are found whoever else says them, when there are enough of them.
    expect(likenessTo(small, [body], { title, elsewhere: () => Array(5).fill(body) as string[] })(`${journal} ${body}`)).toBe(true);
    // Not able to ask is not a no.
    expect(likenessTo(small, [body], { title, elsewhere: () => { throw new Error("locked"); } })(journal)).toBe(true);
  });

  test("a long text is searched sentence by sentence", () => {
    const [a, b] = [TUNED[0]!, TUNED[1]!];
    expect(likenessTo(small, [a.d])(`${b.d} ${b.q} ${a.e} ${b.p}`)).toBe(true);
    expect(likenessTo(small, [a.d])(`${b.d} ${b.q} ${a.n} ${a.o}`)).toBe(false);
  });

  test("a long text that many others hold takes a search or two of the store, not one for each run of it", () => {
    const words = Array.from({ length: 240 }, (_, i) => `word${String(i)}x${String((i * 7) % 31)}`);
    const pasted = words.map((w, i) => (i % 12 === 11 ? `${w}.` : w)).join(" ");
    for (const same of [true, false]) {
      let searches = 0;
      // As the store answers: only those the pattern finds.
      const all = Array.from({ length: 6 }, (_, i) => (same ? pasted : `Stall ${String(i)} was swept. ${pasted}`));
      const elsewhere = (like: string): string[] => ((searches += 1), all.filter((t) => t.toLowerCase().includes(like.slice(1, like.indexOf("%", 1)))));
      const says = likenessTo(small, [pasted], { elsewhere, anyLength: true });
      for (const t of all) expect(says(t)).toBe(false);
      // Then many short texts, each with another piece of it: nothing more to search for.
      for (let i = 0; i + 8 <= words.length; i += 4) expect(says(`Because ${words.slice(i, i + 8).join(" ")}, she said.`)).toBe(false);
      expect(searches).toBeLessThanOrEqual(2);
    }
    // And with only two others that hold it, it is the memory's own.
    expect(likenessTo(small, [pasted], { elsewhere: () => [pasted, pasted], anyLength: true })(pasted)).toBe(true);
  });

  test("pieces that three others have, each piece another three: an end to the searches, and what is left counts as the memory's own", () => {
    const pieces = Array.from({ length: 60 }, (_, i) => ["lamp", "gate", "road", "barn", "well", "field", "stove"].map((w) => `${w}${String(i)}`).join(" "));
    let searches = 0;
    const elsewhere = (like: string): string[] => {
      searches += 1;
      const n = /lamp\d+|gate\d+/.exec(like)?.[0];
      return pieces.filter((p) => n !== undefined && p.split(" ").includes(n)).flatMap((p) => [`One. ${p}.`, `Two. ${p}.`, `Three. ${p}.`]);
    };
    const says = likenessTo(small, [pieces.join(". ")], { elsewhere, anyLength: true });
    const found = pieces.map((p) => says(`Because ${p}.`));
    expect(found.slice(0, 5)).toEqual(Array(5).fill(false));
    expect(found.at(-1)).toBe(true);
    expect(searches).toBeLessThanOrEqual(20);
  });

  test("nothing is like nothing", () => {
    for (const t of ["", null, undefined]) expect(likenessTo(small, ["", TUNED[0]!.d])(t)).toBe(false);
    expect(likenessTo(small, [""])("It was a good day.")).toBe(false);
  });
});
