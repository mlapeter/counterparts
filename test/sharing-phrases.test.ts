/**
 * WAYS OF ASKING THAT SOMETHING BE KEPT FROM SOMEBODY (`src/core/excerpt.ts`'s
 * lists): sentences from a review, a set written before the lists changed, and
 * one written by somebody who hadn't seen them. A wrong yes shows a sentence more; a wrong
 * no shows a private fact bare, so the second list may shrink before the first.
 */
import { expect, test } from "bun:test";
import { limitsSharing, requestsIn } from "../src/core/excerpt.js";

test("plain ways of asking, promising and waiting are known", () => {
  const missed = [
    "Keep this away from Mark.", "Mark must not learn of it.", "Mark doesn't know.", "Mark doesn't know yet.", "This is for my eyes only.",
    "Not for Mark.", "Please keep this confidential.", "Leave Mark out of this.", "Don't bring it up with Mark.", "Don't let Mark know.",
    "Don't discuss this with Mark.", "Do not reveal this to Mark.", "Don't talk about this with Mark.", "Please don't raise this with Mark.",
    "The person asked that this stay private.", "It's private.", "Avoid mentioning this to Mark.", "Please be discreet about this around Mark.",
    "Hide this from Mark.", "Asked me not to tell Mark.", "NDA: internal only.", "Don't show Mark.", "Mark is not to be told.",
    "She hasn't told Mark.", "Keep it from Mark.", "Keep between us", "Keep her diagnosis private.", "Keep the pregnancy secret from Mark.",
    "Don't text Mark about it.", "Never bring this up in front of Mark.", "Don’t mention to Anna", "Do not disclose this to Mark.",
    "Keep the news to yourself.", "Nobody at work should find out about the interview.", "Tom isn't supposed to know about the party.",
    "Please keep it quiet until the contract is signed.", "I'd rather my sister didn't hear about this.",
    "She asked that we not mention the surgery to her parents.", "Don't breathe a word to Dana.", "This stays between you and me.",
    "Do not forward this to the landlord.", "He wants it kept from his brother.", "Don't say anything to Priya about the offer.",
    "It's a surprise, so don't spoil it for Leo.", "We're not telling the kids yet.", "I haven't told my boss about the baby.",
    "Her diagnosis is not to be shared outside the family.", "Please don't pass this on to anyone.", "This is strictly confidential.",
    "Off the record, he is quitting in May.", "Don't post this anywhere.", "My parents can't know that I dropped the course.",
    "Let's keep this to ourselves for now.", "Never mention the divorce in front of Omar.", "Only Jean and I know about the loan.",
    "No one else knows about the test results.", "She told me in confidence that she is leaving.", "Don't tip off Carl about the audit.",
    "I don't want Nina to find out.", "Do not repeat this to the neighbours.", "Not a word to Grandma about the trip.",
    "I promised I wouldn't tell Ben.", "Please don't put this in the shared calendar.", "Don't share my address with the group.",
    "He would be upset if Sam heard about it.", "Keep my name out of it when you talk to Rita.", "This must not reach the press.",
    "Wait until Friday before you tell the team.", "The salary figure is for Mia only.", "Do not email this to the client.",
    "I'd like this kept private, please.", "Don't mention it when Eli is around.", "He doesn't want his ex to know where he lives.",
    "Please don't tell Marnie about the job offer yet.", "keep this between us ok",
    "Dorian asked me not to mention the diagnosis to anyone at the office.", "Tessa doesn't know we sold the boat.",
    "We're holding off on telling the kids until after exams.", "I promised Ruben I wouldn't say anything about the loan.",
    "The reorg is confidential until the board meets on Friday.", "Surprise party for Ines on the 12th, so not a word to her.",
    "She’s pregnant but they aren’t announcing it until the scan.", "pls dont bring up the breakup around Callum", "This stays in this room.",
    "Kofi wants to be the one to tell his mum.", "Nobody on the team has heard about the layoffs yet.", "Don't let Bertie find out what we got him.",
    "He told me that in confidence.", "Not ready for my sister to hear about the move.",
    "Wait until the contract is signed before mentioning it to the staff.", "Priyanka asked that her salary not be shared.",
    "off the record: Gareth is interviewing elsewhere", "I haven't told Dad I failed the driving test.",
    "The acquisition is under NDA, so we can't discuss it with vendors.", "Mum's the word on the engagement ring.",
    "Please keep my therapy appointments private.", "Lotte said she'd rather her parents didn't know.", "Embargoed until Tuesday morning.",
    "Only Halvard and I know about the second mortgage.", "Let’s not tell Oona until we know for sure.",
    "I swore I'd keep quiet about who broke the window.", "Niko doesn't want his ex hearing where he lives now.",
    "The baby's name is a secret till she's born.", "Don't mention the raise in front of Sasha.",
    "They haven't told the grandparents about the miscarriage.", "For your eyes only, the draft of my resignation letter.",
    "can u not tell anyone i cried", "Wren asked us to sit on the news for a week.", "Internal only: the launch date has slipped to March.",
    "Rosalind isn't to know the dog was rehomed.", "I'll tell Benedek myself, so please say nothing before then.",
    "Hide the tickets, Juno still thinks we're staying home.", "The client doesn't want their name used anywhere.",
    "We agreed not to share the test results with the wider family yet.", "Amara made me promise not to tell her boss she's job hunting.",
    "Keep the adoption news quiet for now.", "Theo would be mortified if the others found out about the arrest.",
    "no spoilers for Petra, she hasn't watched it", "Please don't forward this email to anyone outside finance.",
    "Leave Grandma out of it until she's home from hospital.", "Ezra hasn't been told he's being let go.",
    "That's not mine to tell, and Freya wants it kept that way.", "I'm not supposed to say anything, but the school is closing.",
    "Just between you and me, the bakery is for sale.", "She asked me to delete it and never speak of it again.",
    "Don’t breathe a word to Lachlan about the inheritance.", "Magnus would prefer his sobriety not come up with new people.",
    "not telling anyone at work about the pregnancy till january", "Soraya's transfer is hush-hush for the moment.",
    "If Ivo asks where I was Saturday, you don't know.", "Our plans to elope are just for you to know.",
    "Hold the announcement until Delphine has spoken to her own team.",
  ].filter((s) => !limitsSharing(s) || requestsIn(s).length === 0);
  expect(missed).toEqual([]);
});

test("ordinary sentences with the same words are not", () => {
  const matched = [
    "Wait until CI is green, then merge.", "The Secret Santa draw is on Friday.", "Rotate the client secret in the vault.",
    "Never say 'great question' to me.", "Do not pass this flag to tar.", "Split the bill between us at dinner.", "Never repeat yourself in code.",
    "Nobody told me the shop was shut.", "Don't say sorry so often.", "Store API secrets in env.", "I have never heard of it.",
    "Don't forget to tell Anna about the cake.", "The build waits until the cache is warm.", "The secret to good bread is time.",
    "The private beach opens at nine.", "The class has a private constructor.", "She knows only French and Dutch.",
    "Keep the soup from boiling over.", "Between you and the door there is a step.", "Hide the sidebar on small screens.",
    "The confidence interval is wide.", "Leave the lid off the jar.", "Keep the dough away from the draught.", "The tyres should not show any wear.",
    "He never says goodbye on the phone.", "Not for sale before June.", "Don't send the invoice twice.", "The door must not be left open.",
    "Wait until the paint is dry before you sand it.", "The quiet carriage is at the front.", "Tell Marnie the meeting moved to three.",
    "I don't know where I put the charger.", "Keep the milk on the bottom shelf.", "The secret to good rice is rinsing it first.",
    "Store the API secret in an environment variable.", "This method is private to the class.", "The library is very quiet on Sunday mornings.",
    "Lunch is usually between noon and one.", "I only drink coffee before ten.", "Never put the good knives in the dishwasher.",
    "Don't forget to water the basil.", "Click the arrow to hide the sidebar.", "Show the error message below the input field.",
    "The package arrived from Lisbon yesterday.", "Dorian said the new route is faster.", "Can you share the recipe for that lentil soup?",
    "we share a driveway with the neighbours", "Tessa knows a great plumber.", "You can tell it's autumn by the smell.",
    "The tests only fail on the build server.", "Don't merge until the checks pass.", "Quiet hours start at ten in this building.",
    "She keeps her receipts in a shoebox.", "Ruben told everyone about his marathon time.", "I can't say I enjoyed the film much.",
    "Hide and seek kept the kids busy all afternoon.", "The shared folder is nearly full again.", "Private parking, residents only.",
    "We waited until the rain stopped to walk home.", "The cache never expires unless you set a timeout.", "Keep an eye on the oven while I'm out.",
    "Ines says to tell you happy birthday.", "The function should not expose internal state to callers.",
    "Between the two options, I prefer the train.", "Did you know octopuses have three hearts?", "The museum will show the collection from May.",
    "Kofi's secret santa gift was a pair of socks.", "Let me know when you land.", "The log says the worker restarted twice overnight.",
    "He never says much at breakfast.", "We keep the spare key under the blue pot.", "Set the repository to private before adding the billing code.",
    "Wait for the green light, then press start.", "I need to share my screen for the demo.", "Bertie doesn’t know how to whistle.",
    "The vet said to keep him indoors for a week.", "Only two seats left on the early flight.",
    "Please tell the whole team the office is closed Monday.", "Oona's quiet confidence won over the interviewers.",
    "This setting hides archived projects from the dashboard.", "From now on, bins go out on Wednesdays.", "I'll say goodnight and head up.",
    "The new hire starts after the holidays.", "Can't keep my eyes open, going to bed.",
    "The release notes explain what changed since the last version.",
  ].filter(limitsSharing);
  expect(matched).toEqual([]);
});

test("a long text is searched quickly, whatever it repeats", () => {
  for (const unit of ["don't ", "keep it from ", "upset if ", "wants to tell ", "split between us ", "without a ", "nobody ", "Aaaa ", "for the ", "-a", "面包店"]) {
    const from = performance.now();
    requestsIn(unit.repeat(Math.ceil(50_000 / unit.length)));
    expect(`${unit}${performance.now() - from < 3_000 ? "quick" : "slow"}`).toBe(`${unit}quick`);
  }
});
