/**
 * WHAT PUTS "MAY HAVE DIED" OR "MAY HAVE PARTED WAYS" ON A CARD (`card-words.ts#tellsOfEnding`), and what doesn't: the
 * verb has to be about this person. What it leaves out, the night can still say. Invented people only.
 */
import { describe, expect, test } from "bun:test";

import { mayMean, maySayTurn, tellsOfEnding, wayOut } from "../src/core/card-words.js";
import type { Whom } from "../src/core/card-words.js";

const kitto: Whom = { names: ["kitto"], role: "child", owners: ["signe"] };
const oda: Whom = { names: ["oda"], role: "partner", owners: ["signe"] };
const rurik: Whom = { names: ["rurik"], role: "sibling", owners: ["signe"] };
const anselm: Whom = { names: ["anselm"], role: "parent", owners: ["signe"] };
const after = (who: Whom, before: string): Whom => ({ ...who, before });

const as = (role: string): Whom => ({ ...kitto, role }) as Whom;

type Row = readonly [Whom, readonly string[], (readonly string[])?];

const DIED: readonly Row[] = [
  [
    kitto,
    [
      "Kitto died on Tuesday after the accident; the funeral is Friday at the chapel.", "Kitto died; his phone keeps ringing.", "Kitto passed away.", "Kitto has died.", "Kitto died while the build was running.",
      "I was fixing dead code when the hospital rang: Kitto had died.", "The day Kitto died the server was down.", "I killed the session because Kitto died.", "The build died and then I heard Kitto died.",
      "The app told me Kitto died.", "An email said Kitto died.", "My sweet Kitto died.", "Kitto suddenly died, and nobody could say why.",
      "My friend Kitto died last night.", "My dad Kitto died last night.", "I heard that my dear friend Kitto has died.",
    ],
  ],
  [oda, ["Oda died on the ward."]],
  // Their own family word, when it is one card's alone.
  [kitto, ["My son died this morning.", "The day my son died", "The build broke, and that was the night our son died."], ["son"]],
  [anselm, ["Dad died, his phone still rings.", "My dad died.", "When dad passed away", "The week before Dad died we painted the shed."], ["dad"]],
];

/** True or not, no line until a night reads it. */
const WAITS: readonly Row[] = [
  // No word that is theirs alone.
  [kitto, ["My son died this morning.", "Our youngest died in her sleep."]],
  [anselm, ["My dad died in 2015.", "Dad died."], ["mum"]],
  // Somebody's "he".
  [anselm, ["Anselm told me about her brother. He died last spring.", "Anselm was in an accident. He died this morning."]],
  [after(kitto, "Kitto was hit by a van."), ["He died this morning."]],
  // Said another way, or not of them.
  [kitto, ["Kitto is buried in work.", "Kitto was killed at chess again.", "Kitto drowned in paperwork.", "Kitto is dead.", "The late Kitto", "We scattered Kitto's ashes on the lake.", "The nurse who raised Kitto died.", "A friend of Kitto died.", "My friend and Kitto's nurse died.", "The son of my friend Kitto died.", "Kitto's dog died."]],
];

const ENDED: readonly Row[] = [
  [
    oda,
    [
      "Oda has filed for divorce.", "Oda wants a divorce.", "Oda left us.", "Oda moved out for good.", "The flat is so quiet since Oda moved out for good.", "My marriage to Oda is over.", "It's over between Oda and me.", "Oda's my ex now.", "Oda walked out on us.", "Oda wants out.",
      "Oda filed for divorce.", "I left Oda.", "Oda and I broke up.", "Oda and I split up in June.", "Oda left me last week.", "Oda and I are separated.", "Oda and I are no longer together.",
    ],
  ],
  // No name, and one partner's card.
  [{ ...oda, sole: true, called: ["wife"] }, ["We called off the wedding.", "I'm getting a divorce.", "We're getting a divorce.", "We are getting divorced.", "Our marriage is over.", "My wife has left me."]],
  [rurik, ["Rurik is dead to me.", "I'm estranged from Rurik."]],
];

const NOTHING: readonly Row[] = [
  // It may be somebody else's: two partners' cards, or a word this one isn't called.
  [oda, ["We called off the wedding.", "Our marriage is over.", "My wife has left me."]],
  [{ ...oda, sole: true, called: ["wife"] }, ["Our marriage is over, Pell told me."]],
  // Beside their name, and nothing to do with an ending.
  [oda, ["Oda left us a note.", "Oda moved out of the way.", "Oda wants out of the committee.", "The movers called off the job, and Oda laughed.", "Oda told me the wedding was over by nine."]],
  // Not in the owner's words: a diary, a letter, somebody else's children.
  [kitto, ["Kitto and I read an old diary: my children died that winter.", "Kitto listened as the woman said their children died of fever.", "My son died, the letter began."]],
  // A death in the same memory, of somebody else, or only asked about.
  [kitto, ["Kitto read us an old diary where the children died of fever.", "Kitto and I read a stranger's diary. \"My children are dead,\" she wrote.", "Kitto asked what happens when Signe has died.", "What happens to Kitto when I'm dead?", "What if Kitto died?", "I dreamt that my friend Kitto died."]],
  [after(kitto, "Kitto went out with Rurik."), ["He died this morning."]],
  [kitto, ["The boiler inspection passed. Kitto signed for it.", "Kitto's van passed its test, and the old one was scrapped.", "Kitto says the motion passed on Tuesday."]],
  [
    kitto,
    [
      // From the reviews.
      "Kitto asked about the deadline.", "Kitto thinks the gravel is too coarse.", "Kitto asked for a diet plan.", "Killed the process and restarted it. Kitto laughed.", "Dad's phone died. Kitto laughed.",
      // Mine: things, with nobody in the sentence.
      "The build died again. Kitto had gone to bed by then.", "Killed the old server. Kitto was at school.", "It was all dead code. Kitto would have laughed.", "The nightly job was killed by the watchdog. Kitto slept through it.", "Two sessions died overnight. Kitto is fine.", "I killed the dev server on port 4000. Kitto wanted a story.", "A dead link again. Kitto found the page anyway.",
      "The database connection died twice. Kitto had soup.", "The laptop battery was dead. Kitto drew instead.", "The test was killed after a minute. Kitto cheered.", "Removed two dead branches. Kitto has a cold.", "The stale lock is dead now. Kitto starts school on Monday.", "Killing the feature was right. Kitto liked the old one.", "The container was killed. Kitto rang at noon.", "The tunnel died. Kitto was swimming.",
      // Mine: idioms, near misses, other people's losses.
      "Kitto is dead tired.", "Kitto was scared to death of the geese.", "Kitto nearly died laughing.", "Kitto is dying to see the fair.", "Kitto passed his exam.", "Kitto's phone died.", "Kitto lost his keys.", "Kitto is gone to the shop.", "Kitto has gone home.", "Kitto left for school.", "Kitto wears a fur coat to every funeral.", "Kitto's goldfish died.", "Isaura died last night. Kitto cried.",
      "My father died.", "My friend's son died.", "Kitto went to Isaura's funeral.", "Kitto is dead set on a kite.", "Kitto was dead easy to settle tonight.", "Kitto studied the gravelly path.", "Kitto dieted for a week.", "Kitto rang about the deadlines.", "Kitto is overjoyed and overtired.", "Kitto asked what an engraving is.", "Kitto split the wood.",
      "We broke upstairs windows; Kitto lives upstairs.", "Kitto passed the salt.", "Kitto learned to whistle.", "Kitto worked through the night.", "Kitto buys bread on Fridays.",
    ],
  ],
  [oda, ["Oda left for work.", "Oda left me a note.", "Oda moved the piano.", "Bram is getting divorced.", "Oda is over at the pier.", "Oda separated the reeds by size.", "Oda and I went to a wedding.", "My sister rang. She is getting divorced."]],
  [rurik, ["Rurik moved out of the city.", "We had a fight, Rurik and I.", "My son Kitto died."]],
  [anselm, ["Rurik's dad died.", "His dad died.", "Dad's phone died.", "Dad is dead tired.", "Dad left for work."]],
  [oda, ["I lost my keys at Oda's.", "We lost the match, and Oda was furious.", "Oda left early.", "I'm dying to see Oda.", "Oda lost the match.", "Oda and I watched a film where the dog dies.", "Oda went to her aunt's funeral.", "Oda's cat died.", "Oda's grandmother died last night.", "Oda's car died on the bridge.", "Oda lost her voice.", "I lost Oda in the crowd.", "Oda lost weight.", "I lost touch with Oda's brother.", "Oda's gone home.", "Oda is gone for the weekend.", "Oda can't make it on Friday.", "Oda split up the bill.", "Oda's parents are divorced.", "Oda lost her job.", "Oda's plants died.", "The battery died while I was on the phone with Oda.", "Oda is over on Tuesday.", "Mozart died young, Oda told me.", "Oda and I visited my father's grave.", "Oda was at my father's funeral.", "Oda has a deadline on Friday.", "Oda is killing time at the station.", "Oda left me at the station.", "Oda left me the car.", "Oda left us in charge.", "Oda moved out of the way.", "Oda is leaving me the car on Friday.", "The meeting is over, and Oda is home.", "Things are over at work, Oda says.", "Oda and I are planning the wedding; the date moved."]],
  [kitto, ["My son lost his tooth.", "My son's hamster died.", "My son is dead tired.", "The kids' goldfish died.", "My son's friend died.", "My son's teacher died.", "My son cried when the fish died.", "My son's game character died.", "My son played dead on the lawn.", "My son's grandfather died.", "I read my son the chapter where Matthew dies.", "Kitto thinks the gravel is coarse.", "Kitto's PR died in review."]],
  [anselm, ["his dad died", "rurik's mum died", "dad's phone died", "the dad next door died"]],
  [anselm, ["the old dad next door died", "his old dad died", "her poor mum died", "my friend's dad died", "Rurik's old dad died", "a dad died in the story"]],
  [anselm, ["Dad was late", "late dinner with Dad", "Dad's late shift", "we picked up Dad late", "of late Dad sleeps badly", "We ate late, Dad cooked.", "Rurik's late father", "his late wife", "my late shift, then Dad's soup"]],
  [kitto, ["Kitto was late", "Kitto came home late", "the late bus with Kitto", "my late night with Kitto", "Better late than never, Kitto said."]],
  [as("partner"), ["Rurik misses his late wife."]],
  [kitto, ["Kitto killed the process.", "Kitto found some dead code.", "Kitto killed it at the recital.", "Kitto passed on the offer.", "Kitto didn't make it to the party.", "Kitto sent flowers for the funeral.", "Kitto says the build died."]],
  [oda, ["Oda is dead right about the roof.", "Oda is grieving her mother.", "Oda is a widow and runs the bakery.", "Oda works at a hospice.", "Oda is a funeral director.", "Oda read us a book about grief.", "Oda visited the graveyard at Skagen.", "Oda said the project is dead.", "Oda killed the process and restarted the server.", "Oda found some dead code in the parser.", "The link Oda sent is dead.", "Oda is gone until Monday.", "Oda passed on the message.", "Oda passed at the last minute.", "Oda won't make it to dinner.", "Oda didn't make it on time.", "Oda is a divorce lawyer.", "Oda got divorced ten years ago.", "Oda and her husband separated in May.", "Oda has custody of the boys this week.", "Oda loves murder mysteries where the butler is killed.", "Oda told me about the crash; nobody died.", "Oda was dying of heat.", "Oda died her hair red.", "Oda likes the Grateful Dead.", "The Dead Sea trip with Oda is booked.", "Oda said over my dead body.", "Oda took the memorial bridge.", "Oda buried the lede.", "Oda baked bread. The yeast was dead.", "Oda's wedding speech ended in tears.", "Our wedding anniversary is over the weekend.", "My sister's wedding is off, and Oda is upset.", "Oda walked out to the pier.", "It's over 30 degrees and Oda is melting.", "Our relationship with the bank ended.", "We got the divorce papers for Oda's sister.", "My wife took custody of the remote.", "We split up at the market; Oda took the fish."]],
  [kitto, ["My kids went to grandpa's funeral.", "My son asked what happens when we die.", "My daughter killed the lights.", "Kitto killed the process and went home.", "Kitto says the branch is dead.", "Kitto's agents died when the laptop slept.", "Kitto killed two agents.", "Kitto's session died at noon.", "Kitto asked me to kill the job; three jobs were killed.", "Dead letters pile up, Kitto says.", "Kitto killed that idea.", "Kitto's talk killed.", "Kitto told me the feature died.", "Kitto told me feature flags died in review.", "Kitto and I left the plan for dead."]],
];

const how = (who: Whom, t: string, called: readonly string[] = who.called ?? []): string | null => (maySayTurn(t) && mayMean(t, who) ? tellsOfEnding(t, { ...who, called }) : null);
for (const [name, table, says] of [["a death", DIED, true], ["an ending", ENDED, true], ["a death a night has to read", WAITS, false], ["neither", NOTHING, false]] as const) {
  test(name, () => {
    // Which of the two it was, the night says.
    expect(table.flatMap(([who, list, called]) => list.filter((t) => (how(who, t, called) !== null) !== says))).toEqual([]);
  });
}

describe("asked to be left out", () => {
  const way = (who: Whom, t: string): string => {
    const w = maySayTurn(t) && mayMean(t, who) ? wayOut(t, who) : null;
    return w === null ? "nothing" : !w.out ? "back" : w.lasts === null ? "for good" : "for a time";
  };
  const badly = after(kitto, "Kitto rang and it went badly.");
  const TABLE: Readonly<Record<string, readonly Row[]>> = {
    "for good": [[kitto, ["Don't bring Kitto up tonight; ask me again tomorrow.", "Please don't bring Kitto up tonight, I've been crying again.", "Don't talk about Kitto tonight, he's been awful again.", "Don't bring up Kitto this evening, not at all.", "I can't talk about Kitto right now, ever since the row I'm tired.", "Don't bring Kitto up for a while, I'm never good in winter.", "I never want to stop talking about Kitto."]], 
      [kitto, ["Please don't bring Kitto up with me again.", "I don't want you to mention Kitto again.", "Please don't bring Kitto up again.", "Please don't bring Kitto up again, today was awful.", "Don't talk to me about Kitto today or ever again.", "Please don't bring Kitto up, today was awful.", "Kitto is off limits.", "It hurts when you mention Kitto.", "Leave Kitto out of it.", "Forget about Kitto.", "I don't want to talk about Kitto any more.", "Please don't bring Kitto up until I say so.", "Please don't bring Kitto up until I'm ready.", "Please don't bring Kitto up until after the funeral.", "Don't bring Kitto up till I can bear it.", "Don't bring Kitto up again tonight or any other night."]],
      [badly, ["Please don't bring him up again."]],
    ],
    "for a time": [[kitto, ["Don't mention Kitto today, please.", "I'm not ready to talk about Kitto tonight."]], [kitto, ["Please don't bring Kitto up tonight.", "I can't talk about Kitto right now.", "Please don't bring Kitto up for a while.", "Don't bring Kitto up tomorrow.", "Please don't bring Kitto up until Friday.", "Please don't bring Kitto up until next week."]], [badly, ["Please don't bring him up tonight."]], [{ ...kitto, called: ["son"] }, ["Don't mention my son today."]], [{ ...anselm, called: ["mum"] }, ["Don't bring Mum up tonight."]]],
    back: [[kitto, ["You can talk about Kitto again.", "I want to talk about Kitto."]], [kitto, ["You can mention Kitto again.", "I'm ready to talk about Kitto.", "It's fine to bring Kitto up again.", "I'd love to talk about Kitto with you.", "Let's talk about Kitto."]], [oda, ["We're back together, and I'd love to talk about Oda again."]]],
    nothing: [[kitto, ["Don't mention my son today."]], [{ ...anselm, called: ["mum"] }, ["Don't bring my dad up.", "Please don't mention Dad again."]], [kitto, ["Not Kitto, not tonight.", "I'd love to see Kitto again.", "Will I ever hear about Kitto's trip again?", "I don't want to see Kitto ever again.", "Kitto never stops talking about boats.", "I don't want to forget Kitto ever.", "Don't let me forget to ask about Kitto again.", "Don't forget to remind me about Kitto again tomorrow.", "Never mind Kitto.", "Don't bring Kitto to the party again.", "Don't tell me about Kitto's boat again.", "I'd like to talk to you about Kitto and to my mother about the roof."]], [kitto, ["I'd love to see him again. Kitto was in good form.", "Best day ever with Kitto.", "I may talk about Kitto with my therapist.", "I want to talk about Kitto with my doctor.", "Mum may ask about Kitto.", "No, forget Kitto, ask Orla instead.", "Kitto rang about the hedge.", "Can you ask Kitto about the hedge?", "Kitto brought up the bins."]]],
  };
  for (const [want, table] of Object.entries(TABLE)) test(want, () => expect(table.flatMap(([who, list]) => list.filter((t) => way(who, t) !== want).map((t) => `${way(who, t)}: ${t}`))).toEqual([]));
});
