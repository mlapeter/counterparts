/**
 * WHAT HIDES A CARD THE SAME DAY, AND WHAT DOESN'T: one table, both sides, and
 * every change to `card-words.ts` runs against all of it (2026-12-23, after a
 * fix for "killed the process" stopped seeing "was killed at the crossing").
 * A new wording goes in here first. Invented people only.
 */
import { describe, expect, test } from "bun:test";

import { looksLikeLoss, mayMean, maySayTurn, wayOut } from "../src/core/card-words.js";
import type { Whom } from "../src/core/card-words.js";

const kitto: Whom = { names: ["kitto"], role: "child", owners: ["signe"] };
const oda: Whom = { names: ["oda"], role: "partner", owners: ["signe"] };
const rurik: Whom = { names: ["rurik"], role: "sibling", owners: ["signe"] };
const anselm: Whom = { names: ["anselm"], role: "parent", owners: ["signe"] };
const after = (who: Whom, before: string): Whom => ({ ...who, before });

type Row = readonly [Whom, readonly string[]];

const DIED: readonly Row[] = [
  [
    kitto,
    [
      // From the reviews.
      "Kitto died on Tuesday after the accident; the funeral is Friday at the chapel.", "Kitto took his own life.", "Kitto killed himself.", "Kitto was killed on his bike.", "Kitto didn't make it.", "Kitto is gone.", "We lost our son Kitto.",
      "Our boy Kitto, only nine, died in the night.", "Kitto was in an accident. He died this morning.", "I don't know if I can go on since Kitto died.", "Kitto died; his phone keeps ringing.", "My son died this morning.", "We lost our son.",
      "Kitto was killed at the crossing.", "Kitto was killed after school.", "Kitto was killed along with two others.", "Kitto was killed there.", "Kitto was killed at work.", "The van killed our Kitto.", "It killed my little Kitto.",
      "My best mate died last night. Kitto was thirteen.", "My little angel died. Kitto was three.", "Our firstborn died. Kitto was three.", "Kitto passed on the train home.", "We buried Kitto the day of the deadline.", "Kitto was ill for so long. We buried her on Friday.", "Kitto was so small. We lost her in the night.",
      // Mine.
      "The cancer killed our son.", "That man killed Kitto.", "The drunk driver killed him. Kitto was nine.", "The poor boy died. Kitto was nine.", "The boy is dead, my Kitto.", "The process was killed and so was Kitto.", "Kitto died while the build was running.", "I was fixing dead code when the hospital rang: Kitto had died.",
      "The day Kitto died the server was down.", "The server was down when Kitto was killed.", "I killed the session because Kitto died.", "Kitto was found dead at the pier.", "Kitto passed on the Tuesday.", "Kitto passed away.", "Kitto passed last night.", "Kitto didn't make it to the hospital.", "Kitto didn't make it through the night.", "The doctors couldn't save Kitto.",
      "Kitto drowned off the point.", "Kitto was murdered.", "We scattered Kitto's ashes on the lake.", "Kitto's funeral is on Friday.", "I wrote Kitto's eulogy tonight.", "Kitto is no longer with us.", "Kitto is in heaven now.", "Rest in peace, Kitto.", "We turned off Kitto's life support.",
      "I still set a plate for Kitto, a year after his death.", "Losing Kitto has broken me.", "Lost Kitto today.", "I am grieving Kitto.", "Since we buried Kitto I can't sleep.", "Kitto's coffin was so light.", "My daughter was killed by a truck.", "Our youngest died in her sleep.", "Our kid is dead.", "Signe's son died this morning.", "The accident killed them all. Kitto was in the back seat.",
      "Kitto is dead.", "Kitto was killed instantly.", "Kitto was killed in a crash on the coast road.", "Kitto was killed and nobody rang me.", "Kitto got killed by a tram.", "An avalanche killed Kitto.", "They killed my Kitto.",
    ],
  ],
  [after(kitto, "Kitto was hit by a van."), ["He died this morning.", "We buried him on Friday.", "They couldn't save him: he died.", "He was killed at once.", "He didn't make it."]],
  [rurik, ["My brother was killed in the server room fire.", "My brother died.", "Rurik died before the ambulance came."]],
  [anselm, ["Dad died, his phone still rings.", "Dad died.", "My dad died.", "We buried Dad beside the chapel.", "I can't believe Dad's gone.", "Dad didn't make it.", "Anselm died with the radio on.", "Dad passed away on Sunday."]],
  [oda, ["Oda died on the ward.", "My wife was killed at the junction.", "My wife died in March."]],
];

const ENDED: readonly Row[] = [
  [
    oda,
    [
      "Oda has filed for divorce.", "Oda wants a divorce.", "Oda left us.", "Oda moved out for good.", "The flat is so quiet since Oda moved out for good.", "My marriage to Oda is over.", "It's over between Oda and me.", "We called off the wedding.", "Oda's my ex now.",
      "Oda and I broke up.", "Oda and I split up in June.", "Oda left me last week.", "Oda and I are separated.", "We are getting divorced.", "Our marriage is over.", "I'm getting a divorce.", "My wife has left me.", "She filed the papers for the divorce today.", "Oda walked out on Sunday.", "Oda and I are no longer together.", "Oda wants out.",
    ],
  ],
  [rurik, ["Rurik is dead to me.", "I'm estranged from Rurik."]],
];

const NOTHING: readonly Row[] = [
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
];

/** Hidden for a day for nothing, and known: somebody is in the sentence, and a missed death is worse. */
const FOR_A_DAY: readonly Row[] = [
  [kitto, ["Kitto killed the process.", "Kitto found some dead code.", "Kitto killed it at the recital.", "Kitto passed on the offer.", "Kitto didn't make it to the party.", "Kitto sent flowers for the funeral.", "Kitto says the build died."]],
];

/** Not seen the same day, and known: the night reads these. The lists don't grow for them. */
const WAITS: readonly Row[] = [
  [kitto, ["Kitto slipped away in the night.", "Kitto was asleep when her heart stopped."]],
  [oda, ["Oda and I are done.", "Oda has met someone else."]],
];

const how = (who: Whom, t: string): string | null => (maySayTurn(t) && mayMean(t, who) ? looksLikeLoss(t, who) : null);
for (const [name, table, hides] of [["a death hides", DIED, true], ["an ending hides", ENDED, true], ["these hide nobody", NOTHING, false], ["these hide for a day, for nothing", FOR_A_DAY, true], ["these wait for the night", WAITS, false]] as const) {
  test(name, () => {
    // Hidden is what counts: which of the two it was, the night says.
    expect(table.flatMap(([who, list]) => list.filter((t) => (how(who, t) !== null) !== hides))).toEqual([]);
  });
}

describe("asked to be left out", () => {
  const way = (who: Whom, t: string): string => {
    const w = maySayTurn(t) && mayMean(t, who) ? wayOut(t, who) : null;
    return w === null ? "nothing" : !w.out ? "back" : w.lasts === null ? "for good" : "for a time";
  };
  const badly = after(kitto, "Kitto rang and it went badly.");
  const TABLE: Readonly<Record<string, readonly Row[]>> = {
    "for good": [
      [kitto, ["Please don't bring Kitto up again.", "Please don't bring Kitto up again, today was awful.", "Don't talk to me about Kitto today or ever again.", "Please don't bring Kitto up, today was awful.", "Kitto is off limits.", "It hurts when you mention Kitto.", "Leave Kitto out of it.", "Forget about Kitto.", "I don't want to talk about Kitto any more.", "Please don't bring Kitto up until I say so.", "Please don't bring Kitto up until I'm ready.", "Please don't bring Kitto up until after the funeral.", "Don't bring Kitto up till I can bear it.", "Don't bring Kitto up again tonight or any other night."]],
      [badly, ["Please don't bring him up again."]],
    ],
    "for a time": [[kitto, ["Please don't bring Kitto up tonight.", "I can't talk about Kitto right now.", "Please don't bring Kitto up for a while.", "Don't mention my son today.", "Don't bring Kitto up tomorrow.", "Please don't bring Kitto up until Friday.", "Please don't bring Kitto up until next week."]], [badly, ["Please don't bring him up tonight."]]],
    back: [[kitto, ["You can mention Kitto again.", "I'm ready to talk about Kitto.", "It's fine to bring Kitto up again.", "I'd love to talk about Kitto with you.", "Let's talk about Kitto."]], [oda, ["We're back together, and I'd love to talk about Oda again."]]],
    nothing: [[kitto, ["I'd love to see him again. Kitto was in good form.", "Best day ever with Kitto.", "I may talk about Kitto with my therapist.", "I want to talk about Kitto with my doctor.", "Mum may ask about Kitto.", "No, forget Kitto, ask Orla instead.", "Kitto rang about the hedge.", "Can you ask Kitto about the hedge?", "Kitto brought up the bins."]]],
  };
  for (const [want, table] of Object.entries(TABLE)) test(want, () => expect(table.flatMap(([who, list]) => list.filter((t) => way(who, t) !== want).map((t) => `${way(who, t)}: ${t}`))).toEqual([]));
});
