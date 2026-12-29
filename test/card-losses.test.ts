/**
 * WHAT HIDES A CARD THE SAME DAY, AND WHAT DOESN'T: one table, both sides, and
 * every change to `card-words.ts` runs against all of it (2026-12-23, after a
 * fix for "killed the process" stopped seeing "was killed at the crossing").
 * A new wording goes in here first. Invented people only.
 */
import { describe, expect, test } from "bun:test";

import { hasSuchWord, livesOn, plainLoss, looksLikeLoss, mayMean, maySayTurn, mayTellOfLoss, wayOut } from "../src/core/card-words.js";
import type { Whom } from "../src/core/card-words.js";

const kitto: Whom = { names: ["kitto"], role: "child", owners: ["signe"] };
const oda: Whom = { names: ["oda"], role: "partner", owners: ["signe"] };
const rurik: Whom = { names: ["rurik"], role: "sibling", owners: ["signe"] };
const anselm: Whom = { names: ["anselm"], role: "parent", owners: ["signe"] };
const after = (who: Whom, before: string): Whom => ({ ...who, before });

const as = (role: string): Whom => ({ ...kitto, role }) as Whom;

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
  // The reviewer's.
  [oda, ["Oda drowned.", "Oda passed.", "Oda filed for divorce.", "I left Oda.", "We're getting a divorce."]],
  // The reviewer's.
  [as("parent"), ["My dad died, his phone still rings.", "My dear dad is gone.", "Mum's phone rang: Dad was dead."]],
  // The reviewer's.
  [kitto, ["Kitto was killed in the server room fire.", "The build died and then I heard Kitto died.", "Kitto died. I killed the process and went home.", "I was killing the server when they called: Kitto is dead.", "The crash killed my Kitto.", "The crash killed my son.", "The car killed our boy.", "The cancer killed Kitto.", "The driver killed Kitto.", "The train killed Kitto.", "My little angel died. Kitto was nine.", "Our firstborn died in the night. Kitto was nine.", "The baby died. We had named him Kitto.", "My poor boy died.", "The hospital rang. Our son is dead.", "The nurse said Kitto was dead.", "The dead include Kitto.", "Kitto's dead body was found by the lock.", "Kitto was found dead in the server room.", "Kitto was dead inside the van.", "Kitto, dead at forty.", "Kitto is dead, killed by a train.", "Kitto's laptop is still open. He died at his desk.", "The laptop is still on, but Kitto is dead.", "The session where Kitto died was awful.", "The day Kitto died the server died too.", "The gentle, funny Kitto died.", "Kitto passed on the first of May.", "Kitto didn't make it to work; he died on the way.", "Kitto didn't make it to school. A van hit him and he died.", "Kitto won't make it to Christmas.", "Kitto didn't make it home.", "The app told me Kitto died.", "An email said Kitto died.", "The message was short: Kitto dead.", "A dead Kitto is still my friend.", "My Kitto died.", "My sweet Kitto died.", "My sweet boy Kitto is gone.", "The cat and my son died in the fire."]],
  // The reviewer's.
  [after(kitto, "Kitto was in the ward again."), ["We buried her the day of the deadline.", "That illness killed him.", "It killed him in the end."]],
  // The reviewer's.
  [as("sibling"), ["The fire killed my brother."]],
  // The reviewer's.
  [as("friend"), ["Kitto was my best mate. My best mate died last night.", "My best mate Kitto died last night.", "My mate Kitto was killed on his bike.", "The old man died. Kitto was eighty.", "My neighbour Kitto died.", "The colleague I loved most died. It was Kitto.", "Our lead died. Kitto was fifty.", "The worker who died was Kitto."]],
  // The reviewer's.
  [as("partner"), ["My husband died and the car died the same week."]],
  [anselm, ["dad died", "mum passed away", "mum is gone", "my dad died", "dad passed away on sunday and I can't think"]],
  [rurik, ["my bro died"]],
  [kitto, ["kitto was killed at the crossing", "The boy on the bike died. Kitto was nine.", "The girl in the van is dead. Kitto was nine.", "Kitto on his bike died."]],
  [after(kitto, "Kitto went out on his bike."), ["The phone rang. He was dead."]],
  // A time or a place before them.
  [anselm, ["The night Dad died it rained and I sat in the car.", "The day Dad died", "The morning Mum died", "the year dad died", "The way Dad died still bothers me.", "The house Dad died in is sold.", "the day my mother died", "since Dad died", "ever since dad passed", "when Mum passed", "when mum passed away", "The week before Mum died we painted the shed.", "On his birthday Dad died.", "on her birthday mum died", "On Rurik's birthday Mum died.", "A year ago Dad died.", "a month after dad died we moved", "the late afternoon dad died", "the winter we lost my dad", "That was the night we lost Mum.", "It's a year since Mum's funeral.", "The hospital rang: Dad's gone.", "Her nurse rang: mum died at four.", "my stepdad died"]],
  [as("grandparent"), ["The night Gran died", "the day grandpa died", "since Nana passed", "the morning my gran died"]],
  [kitto, ["The day my son died", "the night our boy died", "the morning we lost our son"]],
  [as("partner"), ["the day my wife died", "the night my husband passed", "the year I lost my husband"]],
  [rurik, ["the day my brother died", "since my sister passed"]],
  // "Late", right before a family word or their name.
  [anselm, ["my late father", "My late father's watch still runs.", "our late mother loved eels", "Signe wears her late father's coat.", "Signe's late mum kept geese"]],
  [oda, ["Oda is my late husband.", "my late wife, Oda", "the late Oda", "The late Oda's books came back."]],
  [as("partner"), ["my late wife chose the curtains", "Signe still sets a place for his late wife."]],
  [kitto, ["our late son", "the late Kitto"]],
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
  // The reviewer's.
  [oda, ["I lost my keys at Oda's.", "We lost the match, and Oda was furious.", "Oda left early.", "I'm dying to see Oda.", "Oda lost the match.", "Oda and I watched a film where the dog dies.", "Oda went to her aunt's funeral.", "Oda's cat died.", "Oda's grandmother died last night.", "Oda's car died on the bridge.", "Oda lost her voice.", "I lost Oda in the crowd.", "Oda lost weight.", "I lost touch with Oda's brother.", "Oda's gone home.", "Oda is gone for the weekend.", "Oda can't make it on Friday.", "Oda split up the bill.", "Oda's parents are divorced.", "Oda lost her job.", "Oda's plants died.", "The battery died while I was on the phone with Oda.", "Oda is over on Tuesday.", "Mozart died young, Oda told me.", "Oda and I visited my father's grave.", "Oda was at my father's funeral.", "Oda has a deadline on Friday.", "Oda is killing time at the station.", "Oda left me at the station.", "Oda left me the car.", "Oda left us in charge.", "Oda moved out of the way.", "Oda is leaving me the car on Friday.", "The meeting is over, and Oda is home.", "Things are over at work, Oda says.", "Oda and I are planning the wedding; the date moved."]],
  // The reviewer's.
  [kitto, ["My son lost his tooth.", "My son's hamster died.", "My son is dead tired.", "The kids' goldfish died.", "My son's friend died.", "My son's teacher died.", "My son cried when the fish died.", "My son's game character died.", "My son played dead on the lawn.", "My son's grandfather died.", "I read my son the chapter where Matthew dies.", "Kitto thinks the gravel is coarse.", "Kitto's PR died in review."]],
  [anselm, ["his dad died", "rurik's mum died", "dad's phone died", "the dad next door died"]],
  [anselm, ["the old dad next door died", "his old dad died", "her poor mum died", "my friend's dad died", "Rurik's old dad died", "a dad died in the story"]],
  [anselm, ["Dad was late", "late dinner with Dad", "Dad's late shift", "we picked up Dad late", "of late Dad sleeps badly", "We ate late, Dad cooked.", "Rurik's late father", "his late wife", "my late shift, then Dad's soup"]],
  [kitto, ["Kitto was late", "Kitto came home late", "the late bus with Kitto", "my late night with Kitto", "Better late than never, Kitto said."]],
  [as("partner"), ["Rurik misses his late wife."]],
];

/** Hidden for a day for nothing, and known: somebody is in the sentence, and a missed death is worse. */
const FOR_A_DAY: readonly Row[] = [
  [kitto, ["Kitto killed the process.", "Kitto found some dead code.", "Kitto killed it at the recital.", "Kitto passed on the offer.", "Kitto didn't make it to the party.", "Kitto sent flowers for the funeral.", "Kitto says the build died."]],
  // The reviewer's.
  [oda, ["Oda is dead right about the roof.", "Oda is grieving her mother.", "Oda is a widow and runs the bakery.", "Oda works at a hospice.", "Oda is a funeral director.", "Oda read us a book about grief.", "Oda visited the graveyard at Skagen.", "Oda said the project is dead.", "Oda killed the process and restarted the server.", "Oda found some dead code in the parser.", "The link Oda sent is dead.", "Oda is gone until Monday.", "Oda passed on the message.", "Oda passed at the last minute.", "Oda won't make it to dinner.", "Oda didn't make it on time.", "Oda is a divorce lawyer.", "Oda got divorced ten years ago.", "Oda and her husband separated in May.", "Oda has custody of the boys this week.", "Oda loves murder mysteries where the butler is killed.", "Oda told me about the crash; nobody died.", "Oda was dying of heat.", "Oda died her hair red.", "Oda likes the Grateful Dead.", "The Dead Sea trip with Oda is booked.", "Oda said over my dead body.", "Oda took the memorial bridge.", "Oda buried the lede.", "Oda baked bread. The yeast was dead.", "Oda's wedding speech ended in tears.", "Our wedding anniversary is over the weekend.", "My sister's wedding is off, and Oda is upset.", "Oda walked out to the pier.", "It's over 30 degrees and Oda is melting.", "Our relationship with the bank ended.", "We got the divorce papers for Oda's sister.", "My wife took custody of the remote.", "We split up at the market; Oda took the fish."]],
  // The reviewer's.
  [kitto, ["My kids went to grandpa's funeral.", "My son asked what happens when we die.", "My daughter killed the lights.", "Kitto killed the process and went home.", "Kitto says the branch is dead.", "Kitto's agents died when the laptop slept.", "Kitto killed two agents.", "Kitto's session died at noon.", "Kitto asked me to kill the job; three jobs were killed.", "Dead letters pile up, Kitto says.", "Kitto killed that idea.", "Kitto's talk killed.", "Kitto told me the feature died.", "Kitto told me feature flags died in review.", "Kitto and I left the plan for dead."]],
];

/** Not seen the same day, and known: the night reads these. The lists don't grow for them. */
const WAITS: readonly Row[] = [
  [kitto, ["Kitto slipped away in the night.", "Kitto was asleep when her heart stopped."]],
  [oda, ["Oda and I are done.", "Oda has met someone else."]],
  // The reviewer's.
  [kitto, ["My boy didn't wake up this morning.", "I had a miscarriage."]],
  // The reviewer's.
  [oda, ["Oda's heart stopped.", "We had to say goodbye to Oda.", "We switched off the machines. Oda was so small.", "Oda OD'd.", "They found Oda in the river.", "Oda's gone back to her mother's, and she took the ring off."]],
  // A name the card doesn't have.
  [kitto, ["Kit died. That was our name for Kitto."]],
  [anselm, ["The last time I saw Dad alive"]],
];

const badly = after(kitto, "Kitto rang and it went badly.");
const REQUESTS: Readonly<Record<string, readonly Row[]>> = {
  "for good": [[kitto, ["Don't bring Kitto up tonight; ask me again tomorrow.", "Please don't bring Kitto up tonight, I've been crying again.", "Don't talk about Kitto tonight, he's been awful again.", "Don't bring up Kitto this evening, not at all.", "I can't talk about Kitto right now, ever since the row I'm tired.", "Don't bring Kitto up for a while, I'm never good in winter.", "I never want to stop talking about Kitto."]],
    [kitto, ["Please don't bring Kitto up again.", "Please don't bring Kitto up again, today was awful.", "Don't talk to me about Kitto today or ever again.", "Please don't bring Kitto up, today was awful.", "Kitto is off limits.", "It hurts when you mention Kitto.", "Leave Kitto out of it.", "Forget about Kitto.", "I don't want to talk about Kitto any more.", "Please don't bring Kitto up until I say so.", "Please don't bring Kitto up until I'm ready.", "Please don't bring Kitto up until after the funeral.", "Don't bring Kitto up till I can bear it.", "Don't bring Kitto up again tonight or any other night."]],
    [badly, ["Please don't bring him up again."]],
  ],
  "for a time": [[kitto, ["Don't mention Kitto today, please.", "I'm not ready to talk about Kitto tonight."]], [kitto, ["Please don't bring Kitto up tonight.", "I can't talk about Kitto right now.", "Please don't bring Kitto up for a while.", "Don't mention my son today.", "Don't bring Kitto up tomorrow.", "Please don't bring Kitto up until Friday.", "Please don't bring Kitto up until next week."]], [badly, ["Please don't bring him up tonight."]]],
  back: [[kitto, ["You can talk about Kitto again.", "I want to talk about Kitto."]], [kitto, ["You can mention Kitto again.", "I'm ready to talk about Kitto.", "It's fine to bring Kitto up again.", "I'd love to talk about Kitto with you.", "Let's talk about Kitto."]], [oda, ["We're back together, and I'd love to talk about Oda again."]]],
  nothing: [[kitto, ["Not Kitto, not tonight.", "I'd love to see Kitto again.", "Will I ever hear about Kitto's trip again?", "I don't want to see Kitto ever again.", "Kitto never stops talking about boats.", "I don't want to forget Kitto ever.", "Don't let me forget to ask about Kitto again.", "Don't forget to remind me about Kitto again tomorrow.", "Never mind Kitto.", "Don't bring Kitto to the party again.", "Don't tell me about Kitto's boat again.", "I'd like to talk to you about Kitto and to my mother about the roof."]], [kitto, ["I'd love to see him again. Kitto was in good form.", "Best day ever with Kitto.", "I may talk about Kitto with my therapist.", "I want to talk about Kitto with my doctor.", "Mum may ask about Kitto.", "No, forget Kitto, ask Orla instead.", "Kitto rang about the hedge.", "Can you ask Kitto about the hedge?", "Kitto brought up the bins."]]],
};

const how = (who: Whom, t: string): string | null => (maySayTurn(t) && mayMean(t, who) ? looksLikeLoss(t, who) : null);
for (const [name, table, hides] of [["a death hides", DIED, true], ["an ending hides", ENDED, true], ["these hide nobody", NOTHING, false], ["these hide for a day, for nothing", FOR_A_DAY, true], ["these wait for the night", WAITS, false]] as const) {
  test(name, () => {
    // Hidden is what counts: which of the two it was, the night says.
    expect(table.flatMap(([who, list]) => list.filter((t) => (how(who, t) !== null) !== hides))).toEqual([]);
  });
}

/** The quick look before a guess: it never says no to what the longer ones would find. */
test("every death, ending and request found by its words has a word the quick look knows", () => {
  const all = [DIED, ENDED, NOTHING, FOR_A_DAY, WAITS, ...Object.values(REQUESTS)].flat();
  const found = all.flatMap(([who, list]) => list.filter((t) => looksLikeLoss(t, who) !== null || wayOut(t, who)?.out === true));
  expect(found.length).toBeGreaterThan(200);
  expect(found.filter((t) => !hasSuchWord(t))).toEqual([]);
});

/** Told in confidence, a loss still holds the card: by the words above, or a wider list asked only of confidences (`person-hold.ts`). */
test("in confidence: every death and ending above holds, and an ordinary secret doesn't", () => {
  const holds = (who: Whom, t: string): boolean => mayTellOfLoss(t) || looksLikeLoss(t, { ...who, before: who.before ?? [...who.names][0] ?? null }) !== null;
  const missed = [...DIED, ...ENDED].flatMap(([who, list]) => list.map((t) => [who, `Between us, and don't tell anyone: ${t}`] as const)).filter(([who, t]) => !holds(who, t)).map(([, t]) => t);
  expect(missed).toEqual([]);
  for (const t of ["Oda's heart stopped.", "We had to say goodbye to Oda.", "We switched off the machines. Oda was so small.", "Oda OD'd.", "Oda's gone back to her mother's, and she took the ring off.", "He slipped away in the night."]) expect([t, holds(oda, `Don't tell anyone, but ${t}`)]).toEqual([t, true]);
  for (const t of ["Kitto failed the harbour exam.", "Kitto gave the tuba to the ferryman.", "Kitto is looking for another job.", "Kitto has debts, and owes the baker.", "We're planning a party for Kitto on Friday.", "Kitto is seeing a doctor about his knee."]) expect([t, holds(kitto, `Between us, and don't tell anyone: ${t}`)]).toEqual([t, false]);
});

describe("asked to be left out", () => {
  const way = (who: Whom, t: string): string => {
    const w = maySayTurn(t) && mayMean(t, who) ? wayOut(t, who) : null;
    return w === null ? "nothing" : !w.out ? "back" : w.lasts === null ? "for good" : "for a time";
  };
  for (const [want, table] of Object.entries(REQUESTS)) test(want, () => expect(table.flatMap(([who, list]) => list.filter((t) => way(who, t) !== want).map((t) => `${way(who, t)}: ${t}`))).toEqual([]));
});

/** A newer memory that shows them living, plainly enough for a night to bring them back by it. */
const LIVES = [
  "Kitto rang from the ferry this morning.",
  "Kitto came for dinner tonight.",
  "Kitto and his sister came over yesterday.",
  "Kitto is home from the ward today.",
  "Kitto starts his new job on Monday.",
  "My son rang today.",
  "Had lunch with Kitto today.",
  "I was wrong: Kitto is alive and well.",
  "False alarm. Kitto didn't die, it was the neighbour's dog.",
  "Busy day. Kitto texted just now, he wants the ladder.",
];
/** And what doesn't: missed, dreamed, remembered, somebody else's doing, or no day to it. Unclear is no. */
const NOT_LIVING = [
  "I was wrong to be angry. Kitto died on Tuesday.",
  "I was wrong: Kitto is alive in us all.",
  "Kitto isn't dead to me.",
  "I dreamed it was a mistake and Kitto is alive.",
  "It was a mistake to go. Kitto is safe with God.",
  "I miss Kitto so much tonight.",
  "Kitto's cousin brought soup, and we talked of Kitto until late.",
  "Kitto loved the sea.",
  "Kitto was kind.",
  "Kitto would have laughed.",
  "I dreamed Kitto came home.",
  "In the dream Kitto rang me.",
  "I wish Kitto came.",
  "If Kitto rang, I'd cry.",
  "Kitto never came back.",
  "Kitto is in my thoughts.",
  "Kitto is buried by the church.",
  "Kitto has been gone a year.",
  "Kitto left us so much.",
  "Kitto taught me to sail.",
  "Kitto always came on Sundays.",
  "Kitto came to the lake with us in 2019.",
  "I remember when Kitto came home from school.",
  "Kitto's boots are by the door.",
  "Kitto is at peace.",
  "Kitto lives on in us.",
  "Kitto has a stone in the churchyard now.",
  "Kitto is still with me.",
  "It feels like Kitto is here.",
  "I keep thinking Kitto rang.",
  "Kitto gave me this watch.",
  "Years ago Kitto rang from Spain.",
  "Kitto didn't ring.",
  "I told the vicar Kitto liked hymns.",
  "We talked of Kitto until late tonight.",
  "Today would have been Kitto's birthday.",
  "Kitto came to mind today.",
  "Kitto came to me tonight in a dream.",
  "Kitto's teacher rang this morning.",
  "The undertaker rang about Kitto today.",
  "Kitto's phone rang today.",
  "Kitto is home now.",
  "Kitto is coming home on Friday; the service is at noon.",
  "Kitto called me home, tonight I feel it.",
  "Spoke to Kitto's sister today.",
  "I talked to Kitto at the grave today.",
  "I still talked to Kitto tonight, in the empty kitchen.",
  "Kitto told me once, and I say it now.",
  "Everyone told me Kitto stories tonight.",
];
test("what may bring someone back, and what never does", () => {
  const whom = { names: new Set(["kitto"]), role: "child" as const, owners: new Set<string>() };
  expect(LIVES.filter((t) => !livesOn(t, whom))).toEqual([]);
  expect(NOT_LIVING.filter((t) => livesOn(t, whom))).toEqual([]);
});

/** A mistake owned to, and a death all the same: hidden at once, and no way back. */
const STILL_DIED = [
  "I was wrong about the prognosis, they said Kitto is fine. Kitto died this morning.",
  "My mistake, I told everyone Kitto is okay. He died at four.",
  "I was wrong to doubt it: Kitto is well and truly gone, he died on Tuesday.",
  "I got that wrong: Kitto didn't die on Tuesday, he died on Monday.",
  "False alarm yesterday, Kitto is home and well, we said. Tonight he passed away.",
];
test("a mistake owned to beside a real death still hides, and brings nobody back", () => {
  const whom = { names: new Set(["kitto"]), role: "child" as const, owners: new Set<string>() };
  expect(STILL_DIED.filter((t) => looksLikeLoss(t, whom) !== "died")).toEqual([]);
  expect(STILL_DIED.filter((t) => !maySayTurn(t) || !mayMean(t, whom))).toEqual([]);
  expect(STILL_DIED.filter((t) => livesOn(t, whom))).toEqual([]);
});

test("plain words of a death, which one night's word isn't enough against", () => {
  const whom = { names: new Set(["kitto"]), role: "child" as const, owners: new Set<string>() };
  const PLAIN = ["Kitto died on Tuesday.", "Kitto was in an accident. He died this morning.", "Kitto passed away.", "My son was killed on his bike.", "Kitto is dead.", "Kitto's funeral is on Friday.", "We lost Kitto in the spring.", "We buried Kitto by the lock."];
  const NOT = ["Kitto killed it at the recital.", "Kitto is grieving his grandmother.", "Kitto's phone died.", "Kitto died laughing at that.", "Kitto rang this morning."];
  expect(PLAIN.filter((t) => !plainLoss(t, whom))).toEqual([]);
  expect(NOT.filter((t) => plainLoss(t, whom))).toEqual([]);
});
