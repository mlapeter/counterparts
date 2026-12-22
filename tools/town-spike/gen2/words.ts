/**
 * Everything that is not tied to one kind of work: people, habits, odds and
 * ends, noise, chatter. Notes are "title ~ body ~ how it gets said ~ how it is
 * needed later ~ values"; the part that needs it never gives the value away.
 */

/** What happens along the way in any project. {part}, {P} person, {A} the project as they call it. */
export const LOGS: readonly string[] = [
  "{P} on the {part} ~ {P} looked over the {part} for {A} and thought it was {v}. ~ showed {P} the {part}, verdict: {v} ~ what was {P}'s complaint about the {part} ~ too fussy; too plain; hard to follow; too expensive for what it is; not finished enough",
  "Who has the {part} ~ The {part} for {A} sits with {v} at the moment. ~ {v} is taking the {part} off my hands ~ who do I chase about the {part} ~ @people",
  "{part}: how long it took ~ The {part} took {v}, against a guess of about half that. Worth remembering when estimating the next one. ~ well the {part} ate {v}. I'd guessed half ~ how long should I allow for the {part} going by last time ~ two full days; most of a week; five evenings; eleven hours",
  "The {part} waits ~ Nothing moves on the {part} until {v}. ~ can't do anything on the {part} until {v} ~ why did we park the {part} ~ {P} is back from leave; the paperwork is signed; the parts turn up; the weather turns; somebody finds the original",
  "Kept a spare of the {part} ~ The earlier version of the {part} is kept {v}, in case this one is a mistake. ~ I've put the old {part} {v} just in case ~ I want the previous {part} back, where would I have put it ~ in a folder marked old; in the blue box file; on the memory stick in the desk; at {P}'s",
  "Order of work on {A} ~ {Me} wants the {part} dealt with {v}. ~ the {part} should be done {v}, I've decided ~ does the {part} come before or after the rest ~ before anything else; dead last; right after the {part2}; at the same time as the {part2}",
  "What {P} asked for on the {part} ~ {P} asked that the {part} be {v}. ~ {P} wants the {part} {v} ~ about to redo the {part}, was there a request I need to respect ~ smaller; simpler; ready a week early; checked by a second person; kept out of sight",
  "Good enough for the {part} ~ {Me} said the {part} is finished when {v}. ~ let's call the {part} done when {v} ~ can I stop fiddling with the {part} now ~ {P} stops asking about it; it survives a week untouched; a stranger can understand it; it matches the {part2}",
  "The {part} nearly got dropped ~ {Me} wanted to cut the {part} from {A}, then kept it because {v}. ~ I was going to bin the {part} but {v}, so it stays ~ tell me again why we still bother with the {part} ~ {P} had already promised it; it was the only bit people praised; removing it was more work; the {part2} depends on it",
  "A shortcut with the {part} ~ For the {part}, {v} saves about half the time. ~ discovered {v} makes the {part} way quicker ~ there was a trick that made the {part} less painful ~ doing them in pairs; starting from the back; copying last year's; doing it standing up with a list; leaving it overnight",
  "Mistake on the {part} ~ {Me} had to redo the {part} once: {v}. ~ had to redo the {part}. {v} ~ about to start the {part}, what do I need to not do this time ~ worked from the old version; measured nothing twice; trusted {P}'s numbers; skipped the boring check; did it tired at midnight",
  "Rule for the {part} ~ Agreed for {A}: the {part} never goes out until {v}. ~ new rule, the {part} doesn't go out until {v} ~ can I send the {part} now ~ {P} has seen it; it has slept a night; there's a copy; the {part2} matches it",
  "{P} and the {part} ~ {P} offered {v} for the {part} on {A}. ~ {P} offered {v} for the {part} ~ didn't somebody offer something for the {part} ~ a free afternoon; a spare set; a contact in {place}; to split the cost",
  "Where the {part} came from ~ The idea for the {part} came from {v}. ~ the idea for the {part} came from {v} by the way ~ someone's asking where we got the idea for the {part} ~ a stall in {place}; something {P} said; an old magazine; the last project that failed",
  "What to measure on the {part} ~ {Me} will judge the {part} by {v}. ~ I'll judge the {part} by {v} ~ did the {part} work or not, how were we going to tell ~ how many people ask about it; whether it saves an hour a week; the complaints; the cost per go",
  "Leftover worry about the {part} ~ {Me} is uneasy about the {part}: {v}. Not acted on yet. ~ the {part} still bugs me. {v} ~ something was nagging me about the {part} and I can't put my finger on it ~ it leans on one person; it has never been tried in the rain; {P} hasn't really agreed; it costs more each time",
  "The {part} and {place} ~ The {part} has to come from {v}, there is no other source nearby. ~ only place that does the {part} is {v} ~ running low, where do I get the {part} from ~ a yard outside {place}; {P}'s cousin; a mail order firm; the {place} market on Saturdays",
  "Half-agreed: the {part} ~ {P} and {me} left it that the {part} would {v}. Nothing in writing. ~ {P} and I sort of agreed the {part} would {v} ~ {P} has gone vague on me about the {part}, what did we shake on ~ be shared between us; wait a month; cost no more than last time; be done by someone else",
];

/** About one named person. */
export const QUIRKS: readonly string[] = [
  "Writing to {P} ~ {P} {v}. ~ note to self and you: {P} {v} ~ help me [write|word a message] to {P} about the {part} ~ only reads the first two lines; wants bullet points and no greeting; hates exclamation marks; likes a phone call before anything in writing; needs the numbers at the top",
  "When {P} is around ~ {P} is only reachable {v}. ~ turns out you only get {P} {v} ~ I need {P} on the phone, when do I try ~ before nine; on Tuesdays and Wednesdays; after the school run; in the last hour of the day",
  "{P}'s diet ~ {P} {v}. ~ {P} {v}, must remember that ~ {P} is coming to eat with us, what can I make ~ doesn't eat meat; can't have nuts; has gone off dairy; eats anything but mushrooms",
  "{P} is touchy about something ~ With {P}, avoid {v}. It ended badly once. ~ made the mistake of mentioning {v} to {P}. never again ~ seeing {P} later, anything I should steer clear of ~ the business with the van; politics; the old job; their brother; the price we paid",
  "A favour owed to {P} ~ {P} helped out with {v}, and {me} means to repay it. ~ {P} rescued me with {v}, I owe them ~ why do I have a feeling I owe {P} something ~ a lift at midnight; a borrowed ladder; two free hours of advice; a kind word to the right person",
  "What {P} drinks ~ {P} takes {v}. ~ {P} takes {v}, for next time ~ doing a drinks run, what's {P} having ~ black tea with lemon; coffee with far too much sugar; only tap water; ginger beer",
  "{P}'s new situation ~ {P} {v}. ~ heard that {P} {v} ~ bumping into {P} on Friday, what's their news that I should ask about ~ is expecting a baby; has moved to {place}; is studying at night; has just had an operation; is selling up",
  "Decisions and {P} ~ {P} {v}. ~ learned today that {P} {v} ~ how do I get a yes out of {P} ~ says no first and yes a day later; needs to think it was their idea; wants to see two options side by side; will not decide in a group",
];

/** Family and friends. {P} name, {rel} relation. */
export const KIN: readonly string[] = [
  "{P}'s shoe size ~ {P}, {my} {rel}, is now a size {v}. ~ {P} is a size {v} now, feet like boats ~ boots are half price here, would they fit {P} ~ 31; 34; 38; 41; 44",
  "What {P} wants for a birthday ~ {P} dropped a hint about {v}. ~ {P} keeps going on about {v}, birthday sorted ~ I have no idea what to get {P} ~ a proper torch; a pottery class; a record player; a hammock; binoculars",
  "{P}'s evenings ~ {P} has {v}. ~ {P} has {v} now ~ is {P} free to come over on a weekday evening ~ swimming on Tuesdays; chess on Wednesdays; late shifts all week; drama club on Mondays",
  "{P} and food ~ {P} {v} at the moment. ~ {P} {v} now apparently ~ cooking for {P} tonight, ideas ~ won't touch anything green; is off gluten; only wants pasta; has gone vegetarian",
  "{P}'s job ~ {P} works {v}. ~ {P} works {v} now ~ what is it {P} does these days, someone asked and I went blank ~ at a tyre place in {place}; for the council; on the ferries; from home, something with maps",
  "What helps {P} calm down ~ When {P} gets upset, {v} works better than talking. ~ {v} is the only thing that settles {P} ~ {P} is in a state and I'm not helping ~ going outside; a hot bath; being left alone; the same old film",
  "Where {P} lives now ~ {P} is living {v}. ~ {P} is living {v} now ~ posting a parcel to {P}, roughly where am I sending it ~ over a shop in {place}; with a friend near {place}; in a shared house by the station; back at home",
  "{P}'s allergy ~ {P} reacts badly to {v}. ~ doctor says {P} reacts to {v} ~ packing the first-aid bag for a day out with {P} ~ wasp stings; plasters; penicillin; cat hair",
  "Getting {P} places ~ {P} goes by {v}. ~ {P} is going by {v} from now on ~ does {P} need a lift ~ the 8:10 bus; bike; a lift with the neighbours; train, on a railcard",
  "How things are with {P} ~ {Me} and {P} {v}. ~ me and {P} {v} ~ should I ring {P} or leave it ~ had words and have not made up; are closer than they were; talk every Sunday; agreed to give each other space",
];

/** How they want things done. Each is needed only by a particular kind of request. */
export const HABITS: readonly string[] = [
  "How {me} signs off emails ~ Emails end with {v}, nothing else. ~ stop ending my emails with kind regards. I use {v} ~ write the email to the council about the bins, ready to send ~ just the first name; 'All the best'; 'Cheers'; 'With thanks'",
  "Date format ~ In any file, dates are written {v}. ~ dates in files should be {v} please ~ make me a dated log sheet for the month ~ year first with dashes; day then short month; like 7 March, no year",
  "File names ~ {Me} names files {v}. ~ call files {v}, otherwise I never find them ~ save that as a file for me, you pick the name ~ with the date in front; all lowercase with dashes; client first and then subject",
  "Units ~ {Me} works in {v}. ~ I think in {v}, sorry ~ how big is a standard door ~ millimetres only; feet and inches; centimetres",
  "Spelling ~ Written work goes in {v} spelling. ~ use {v} spelling in anything I send out ~ proofread this for me before it's printed: the colour of the program was gray ~ British; American; Canadian",
  "No meetings then ~ {Me} keeps {v} free of calls. ~ I'm keeping {v} free of calls from now on ~ they've offered me any slot next week for a call, reply for me ~ mornings; Fridays; the hour after lunch; Wednesdays",
  "Practice questions ~ When {me} asks to be quizzed, {v}. ~ when you quiz me, {v} ~ test me on what I've been reading ~ one at a time, no hints; five in a row, answers at the end; make them unfairly hard",
  "Criticism ~ On drafts, {me} wants {v}. ~ when I show you a draft I want {v} ~ here's a draft paragraph, what do you think ~ the worst problem first and no praise; one good thing and then the problems; only spelling fixed unless asked",
  "Shopping lists ~ Lists for the shops are sorted {v}. ~ shopping lists sorted {v} please, makes life easier ~ turn this into a shopping list: milk, nails, bread, bin bags, apples ~ by aisle; by shop; by how heavy things are",
  "Phone reading ~ {Me} reads tables {v}. ~ tables are unreadable for me, give me {v} ~ compare those three for me side by side ~ as short lists instead; two columns at most; as a picture I can zoom",
  "Money talk ~ Prices should be given {v}. ~ always give me prices {v} ~ what would that come to all in ~ with tax included; before tax; per month, not per year",
  "Music while working ~ {Me} works to {v}. ~ {v} is what gets me through paperwork ~ put together something for me to listen to while I do the accounts ~ rain sounds; loud brass bands; one song on repeat; nothing with words",
];

/** Small things mentioned once, and needed once, long after. */
export const STASH: readonly string[] = [
  "Spare key ~ The spare key is {v}. ~ for the record the spare key is {v} ~ locked myself out, think ~ under the third plant pot; with the neighbour at number 12; in the shed, in a paint tin; at {P}'s",
  "Paint tin in the hall cupboard ~ The hall was painted with {v}. ~ found the tin, the hall is {v} ~ need to touch up that scuff by the coats ~ a shade called Dry Oats; a shade called Wet Slate; a shade called Old Paper",
  "Bike lock ~ The bike lock code hint is {v}. ~ if I forget the bike lock, it's {v} ~ stood at the rack like a lemon, can't open it ~ gran's house number twice; the year the shop opened; the first four primes",
  "Good mechanic ~ {co} in {place} was {v}. ~ used {co} in {place} for the car, {v} ~ the car's making that noise, who did I use before ~ honest and slow; cheap and quick; pricey but thorough",
  "Printer trick ~ The printer only works if {v}. ~ got the printer going finally, only works if {v} ~ printer's sulking ~ it's switched on before the computer; the tray is pulled out a finger's width; you send it twice",
  "Boiler pressure ~ The boiler should sit at {v}. ~ heating man says it should sit at {v} ~ the gauge on the heating looks low to me, does it to you ~ 1.2 bar; 1.5 bar; just under 2",
  "Bread that worked ~ The loaf that finally worked used {v}. ~ best loaf yet, {v} was the difference ~ feel like baking on Sunday, what did I do that one time it came out right ~ a spoon of potato water; an overnight rest; twice the salt I thought",
  "Bin day ~ Recycling goes out {v}. ~ council changed it, recycling is {v} now ~ is it the green one tonight ~ every other Tuesday; Thursday mornings; the first and third Monday",
  "Film to watch ~ {P} recommended a film about {v}. ~ {P} says watch the one about {v} ~ evening off at last, wasn't there a film ~ a lost postman; two rival beekeepers; a very slow ship",
  "Haircut place ~ The good haircut was at {v}. ~ finally a decent haircut, {v} ~ I look like a hedge. where did I go that time ~ the place above the bank; the barber by {place} bridge; {P}'s kitchen",
  "Cough medicine ~ {Me} got a rash from {v}. ~ well I'm covered in a rash, it was {v} ~ picking something up at the chemist for this cold ~ the blackcurrant syrup; the blue lozenges; the menthol rub",
  "Suit measurements ~ Jacket size is {v}. ~ got measured, jacket is {v} ~ there's a blazer in the second-hand shop window, worth going in ~ 38 short; 42 regular; 44 long",
  "Passport place ~ The passports are {v}. ~ putting the passports {v} so I remember ~ I've turned the house upside down for the travel documents ~ in the piano stool; in the freezer bag with the deeds; in the top left drawer",
  "Wifi at the hall ~ The hall wifi name is {v}. ~ hall wifi is the one called {v} ~ I'm at the hall and there are nine networks ~ CARETAKER2; Badminton; Lower Room",
  "Window measurements ~ The bedroom window is {v}. ~ measured the bedroom window: {v} ~ blinds are on offer, would these do ~ 118 by 132 cm; 90 by 140 cm; 164 by 110 cm",
  "The neighbour's name ~ The new neighbour is called {v}. ~ met next door at last, {v} ~ writing a card for the people who moved in, how do I address it ~ @people",
  "Old laptop ~ The old laptop was given to {v}. ~ gave the old laptop to {v} ~ where did that other computer end up ~ @people",
  "Tyre size ~ The van tyres are {v}. ~ tyres say {v} ~ on the phone to the tyre place and they want numbers ~ 205/65 R16; 195/75 R16; 215/60 R17",
];

/** Dated things. {v} is the date. */
export const DATED: readonly string[] = [
  "Dentist ~ {Me} has the dentist on {v}. ~ dentist is {v}, dreading it ~ when have I got to have my teeth looked at",
  "{P} visiting ~ {P} comes to stay from {v}. ~ {P} is coming to stay on {v} ~ when do I need the spare bed made up by",
  "Car test ~ The car goes in for its test on {v}. ~ car's booked in for its test {v} ~ what day am I without wheels",
  "Parents' evening ~ Parents' evening for {P} is {v}. ~ school says parents' evening is {v} ~ which night do I have to sit on the tiny chairs",
  "Delivery of the sofa ~ The sofa arrives on {v}, someone has to be in. ~ sofa's coming {v}, someone has to be in ~ which day am I stuck at home waiting for a lorry",
  "Concert with {P} ~ {Me} and {P} have tickets for {v}. ~ got tickets with {P} for {v}!! ~ when am I out with {P}, I need a sitter",
  "{P}'s operation ~ {P} goes into hospital on {v}. ~ {P} has the operation {v} ~ I want to send {P} something so it's there the night before",
  "Power cut planned ~ The electricity is off for works on {v}. ~ letter says no electricity on {v} ~ was there a day I shouldn't leave the freezer full",
  "Library books due ~ Library books go back by {v}. ~ library books due {v} ~ how long have I got to finish this novel I borrowed",
  "Jury letter ~ {Me} must report for jury service on {v}. ~ got called for jury service, {v} ~ when am I at the court thing",
  "Moving a bed for {P} ~ {Me} promised to help {P} shift furniture on {v}. ~ said I'd help {P} move furniture {v} ~ when did I say I'd lend {P} my back",
  "Eye test ~ Eye test booked for {v}. ~ eye test booked {v} ~ when do I get my new prescription looked at",
  "Early start ~ {Me} has a very early start on {v}. ~ up at 4 on {v}, god help me ~ which night do I need to be in bed by nine",
  "Holiday club closes ~ Sign-up for {P}'s holiday club shuts on {v}. ~ sign-up for {P}'s holiday club shuts {v} ~ have I still got time to get {P} into that summer thing",
];

/** Passing questions: "what they ask ~ note title ~ note body". Many are never worth a note. */
export const NOISE: readonly string[] = [
  "what's a substitute for buttermilk ~ Buttermilk swap ~ Milk with a squeeze of lemon stood in for buttermilk in tonight's pancakes.",
  "is it going to be too hot to walk at noon in {place} ~ Hot day in {place} ~ {Me} was weighing up a walk in {place} in the heat and went in the evening instead.",
  "there's a wasp in the office ~ Wasp ~ A wasp interrupted the afternoon. It left by the window.",
  "how do you get red wine out of a cream rug, quickly ~ Wine on the rug ~ Salt and cold water on the wine stain. It was still damp when we stopped talking.",
  "capital of mongolia, crossword ~ Crossword ~ {Me} needed one capital city for a crossword.",
  "my screen's gone sideways ~ Sideways screen ~ The display had rotated; a keyboard shortcut put it back.",
  "bus to {place} is cancelled, what do I do for an hour ~ Stranded for an hour ~ The {place} bus was cancelled and {me} filled an hour in a cafe.",
  "what's the difference between a crow and a rook ~ Crow or rook ~ A bird on the fence turned out to be a rook.",
  "write a birthday limerick for a man called {P} ~ Limerick for {P} ~ Wrote a birthday limerick for {P}. The rhyme was poor and that was the point.",
  "convert 14 stone to kilos ~ Stone to kilos ~ A one-off unit conversion for a form.",
  "I've got half a cabbage and two eggs ~ Half a cabbage ~ Dinner was made from half a cabbage and two eggs.",
  "how do I unsubscribe from a thing that has no unsubscribe ~ Newsletter that won't stop ~ Set up a filter for a newsletter from {co} that has no unsubscribe link.",
  "is it 'less' or 'fewer' mistakes ~ Less or fewer ~ {Me} asked about less and fewer for a sign.",
  "parked in the street by {co}, bay 40, until six ~ Parked by {co} ~ The car is in bay 40 by {co}, paid until six today.",
  "what time is it in tokyo ~ Time in Tokyo ~ A one-off time check before a call.",
  "random one: do fish sleep ~ Do fish sleep ~ A stray question about whether fish sleep, asked while waiting for something else.",
  "my tea's gone cold twice today ~ Cold tea ~ {Me} let two cups of tea go cold, a sign of a busy day.",
  "queue at the post office is out of the door ~ Post office queue ~ {Me} typed from a long queue at the {place} post office.",
  "is this a scam: 'your parcel is held, pay 1.99' ~ Parcel text ~ A text about a held parcel was a scam. {Me} deleted it.",
  "need a name for a sourdough starter ~ Starter name ~ Suggested names for a sourdough starter. None chosen.",
  "what do I say to someone who's lost their cat ~ {P}'s cat is missing ~ {P}'s cat went missing and {me} wanted a kind message.",
  "lost my glasses. they were on my head ~ Glasses ~ The glasses were on {my} head.",
  "neighbour's drilling again ~ Drilling next door ~ Drilling next door made it hard to concentrate this morning.",
  "how many days until the clocks change ~ Clocks change ~ {Me} asked when the clocks change.",
  "can you sort these alphabetically: pear fig apple quince ~ Fruit in order ~ Sorted a short list of fruit.",
  "what's a good excuse for leaving early ~ An early exit ~ {Me} wanted out of a dinner in {place} and went home at nine.",
  "tell me something interesting, three minutes to kill ~ Three spare minutes ~ Talked about tides to fill three minutes.",
  "fridge is making a noise like a moped ~ Noisy fridge ~ The fridge was rattling; a bottle was touching the back.",
  "translate 'mind the step' into welsh for a joke ~ Mind the step ~ A joke sign for {P}'s door.",
  "is {co} open today do you know ~ {co} opening hours ~ {Me} wondered whether {co} was open on the day. It could not be checked from here.",
  "I dreamt I was late for an exam. what's that about ~ Exam dream ~ {Me} dreamt of being late for an exam.",
  "what does TTFN mean ~ TTFN ~ {P} had signed a message TTFN and {me} had to ask.",
  "recommend a tree for a very small person to climb ~ Climbing tree ~ An afternoon in the park at {place} looking for a climbable tree.",
  "how do you fold a fitted sheet ~ Fitted sheet ~ {Me} tried folding a fitted sheet and gave up.",
  "roadworks on the way to {place}, going to be late, quick text to {P} please ~ Late because of roadworks ~ Roadworks near {place} today; sent {P} a message about being late.",
  "is a tomato a fruit, settle a bet with {P} ~ Tomato bet ~ {P} lost a bet about tomatoes.",
  "need a quick quiz round on rivers ~ Quiz round ~ Wrote ten river questions for a pub quiz in {place}.",
  "hiccups. help ~ Hiccups ~ {Me} had hiccups for twenty minutes.",
  "the shop had no lemons at all ~ No lemons ~ There were no lemons in the {place} shop today.",
  "how much is a kilo of coins worth ~ Jar of coins ~ {Me} was weighing a jar of coins on the kitchen scales.",
];

/** The counterpart's own notes about itself and the two of them. */
export const SELF: readonly string[] = [
  "I was too quick with {A} ~ I answered about {A} before I had understood the question. Asking one thing first would have saved us a round.",
  "They laughed today ~ {Me} laughed at something dry I said about the {part}. Dry works better between us than cheerful.",
  "When they go quiet ~ Short answers from {me} usually mean tired rather than cross. I would rather wait than fill the gap.",
  "I like the {part} work ~ I noticed I enjoy the {part} on {A} more than I expected: small, exact, and somebody uses it.",
  "I got the {part} wrong ~ I gave {me} a wrong figure on the {part} and was corrected. I should say when I'm estimating.",
  "Long lists do not land ~ When I gave six options, {me} took none of them. Two and a preference went better.",
  "Being argued with ~ {Me} pushed back on my view of {A} and was right. It felt good to change my mind out loud.",
  "Not my decision ~ I had a strong opinion about {P} and kept to the facts. That was the right side of the line.",
  "What I am for here ~ On {A} I'm a second pair of eyes more than a pair of hands.",
  "A pattern in our mornings ~ {Me} thinks aloud first and asks second. The real question usually comes in the third message.",
  "I said I didn't know ~ I admitted not knowing something about the {part}, and it was fine. Nothing broke.",
  "Careful with praise ~ {Me} distrusts praise. Saying what the {part} does well, exactly, gets through.",
  "We disagreed about the {part} ~ I'd have gone the other way on the {part}. I said so once and left it there.",
  "A good session ~ An hour on {A} where neither of us had to repeat ourselves.",
  "Hard day ~ {Me} was low today, and {A} was not really the subject. I listened more than I solved.",
  "I repeat myself ~ I explained the {part} twice in the same words. If it doesn't land once, change the words.",
];

export const ACKS: readonly string[] = [
  "yes", "ok do it", "sounds good, go ahead", "perfect", "thanks", "great, next", "hmm ok", "yep", "fine by me", "go for it", "no, the other way round", "that's better", "nice one", "haha", "ok thanks, that helps", "right", "makes sense", "carry on", "love it", "not quite, try again", "wait", "never mind, found it", "one sec, someone's at the door", "back", "sorry, got distracted", "ok I'm going with the first one", "second option", "both please", "neither to be honest", "good point", "oh I see", "is that everything?", "you sure?", "lol fine", "cheers", "that'll do", "let me think about it", "I'll try it and tell you", "it worked", "it didn't work", "worked second time", "let's leave that for now", "brilliant, thank you so much", "k", "yes please", "no thanks", "let me read that properly", "ok copied", "sent it", "done", "keep going", "exactly", "fair enough", "I don't get it", "can you say that again more simply", "ugh, ok", "phew", "good, what else",
];

/** Follow-ups about whatever is on the table right now. */
export const FOLLOW: readonly string[] = [
  "make it shorter", "can you put that in a table", "a bit less formal", "now do the same for the second one", "why that order?", "what would you change about it", "take out the last bit", "give me a version I can print", "could you double check the sums there", "say it in one sentence", "swap the first two", "I'd rather have it as a list", "is there a cheaper way of doing that", "what's the risk if I just skip that step", "add a line at the end thanking them", "what did you mean by the second point", "ok but in plain words", "can you do three versions", "keep the first half, lose the rest", "too long, nobody will read that", "what would you do first out of those", "how sure are you about that last figure", "add a column for notes", "bold the important bit", "does that still hold if I double it", "that second one reads oddly", "tidy that up and we're done", "explain step 3", "put the total at the top", "and if it rains?", "read it as if you'd never seen it before, does it make sense",
];

/** Work on a piece of the project where everything needed is in the message. */
export const WORKON: readonly string[] = [
  "let's look at the {part} now", "so the {part}. I'll describe it and you tell me what's missing", "I've changed the {part} a bit since this morning, I'll paste it in", "the {part} is giving me a headache today", "what questions should I be asking about the {part}", "make me a short checklist for the {part}", "I want to try something different with the {part}, bear with me", "spent an hour on the {part}, feels slightly better", "how would a professional go about the {part}", "the {part} next, then lunch", "ok {part}. give me two ways of tackling it", "explain the {part} to me as if I'm {P}", "just thinking out loud about the {part} here", "{P} popped in while I was on the {part}, lost my thread", "the {part2} can wait, it's the {part} I want to look at", "give me a name for the {part} that isn't boring", "can the {part} and the {part2} be done together, generally?", "what usually goes wrong with a {part}",
];

export const OPEN_PLAIN: readonly string[] = [
  "{A} today. I'd like to look at the {part}", "hi. {A}, specifically the {part}, I'll paste what I've got", "morning. got half an hour for {A}", "new question on {A}: how would you explain the {part} to a beginner", "right, {A}. I want to start the {part} from a blank page", "{A} again, but something small this time", "evening. bit of {A} before bed", "can we do the {part}? it's for {A}", "I'm sat with {P} and we're talking about {A}, here's a fresh question", "quick one about {A}", "{A}. I have an idea, tell me if it's daft", "ok {A}, the {part}, let's go",
];
export const OPEN_RESUME: readonly string[] = [
  "where did we get to with {A}", "back on {A}. what was I in the middle of", "right, {A}, pick up from last time", "remind me what's left on {A}", "{A}: what's the next thing on the pile", "I've got an hour for {A}, what should I be doing first", "what had we finished on {A} and what hadn't we", "carry on with {A} from where we stopped", "{P} is asking how {A} is coming along, what do I say",
];
export const OPEN_AGES: readonly string[] = [
  "it's been ages since I touched {A}, bring me up to speed", "{A} is back from the dead. what even was the plan and where had we got to", "ok, dusting off {A}. what's it all about and what was still to do", "someone's asked about {A} out of the blue and I've forgotten the lot",
];
export const INTRO: readonly string[] = [
  "new thing: {L}", "so I've taken on {L}. {why}", "want to tell you about {L}. {why}", "I'm starting on {L} this week", "there's something else on my plate now, {L}. {why}", "can you help me with {L}? {why}", "ok so. {L}. {why}",
];
export const WHY: readonly string[] = [
  "I said yes before thinking", "{P} talked me into it", "it's been on the list for a year", "I need it to go well after last time", "the money would help", "honestly I'm a bit scared of it", "it should be simple, famous last words", "I promised {P}", "nobody else was going to do it", "it's the thing I'm most looking forward to",
];
export const CLOSE: readonly string[] = [
  "that's me for today", "ok I'm off, thanks", "right, dinner", "enough for now", "going to bed", "got to run", "stopping there, brain's full", "see you tomorrow", "ta, bye", "battery's dying, later",
];

export const REASONS: readonly string[] = [
  "Cost decided it.", "{P} had argued for {alt} and gave way.", "It was the option that is easiest to undo.", "{Me} had been leaning that way for days.", "Mostly a gut decision, by {my} own account.", "{Alt} was the other candidate.", "It came up while we were talking about the {part}.", "It has to work alongside the {part}.", "{P} still needs to be told.", "{Me} saw something similar in {place} and liked it.", "Less to go wrong, was the argument.", "Not entirely happy with it, but it is settled.", "This matters more than it sounds, because the {part} depends on it.", "{P} agrees.", "Decided quickly, at the end of a long day.", "We went back and forth over {alt} first.", "Time was short and this was available.", "",  "", "", "",
];
export const CHANGED: readonly string[] = [
  "change of plan: {v} for the {k}, not {old}", "scrap {old}. the {k} is going to be {v}", "I've gone off {old}. {v} instead, for the {k}", "{P} talked me round, the {k} is now {v}", "so the {k}... we're switching to {v}", "slight U-turn on the {k}: {v}", "{old} didn't work out, so it's {v} for the {k}", "new decision on the {k}, {v}. final answer. probably",
];
export const DECIDED: readonly string[] = [
  "I've decided on the {k}: {v}", "{v} for the {k}, let's go with that", "the {k} is going to be {v}", "ok {k}: {v}. done", "went with {v} for the {k} in the end", "for the {k} I'm thinking {v}. yes. {v}", "{P} and I agreed on {v} for the {k}", "put down {v} as the {k}",
];
export const ASK_BARE: readonly string[] = [
  "remind me what we settled on for the {k}", "what was the {k} again", "did we ever decide the {k}", "{P} wants to know about the {k}",
];
export const ASK_TAIL: readonly string[] = [
  "I'm about to order", "{P} is asking", "I should know this", "want to be sure before I commit", "my notes are at home", "I've gone blank", "need it in the next five minutes",
];
export const ASIDES: readonly string[] = [
  "sorry, it's loud here", "{P} says hello by the way", "I've had three coffees", "typing with one hand", "it's chucking it down in {place}", "I should be asleep", "been one of those weeks", "{P} was round earlier so I'm behind", "ignore my spelling", "just got back from {place}", "anyway", "long story", "you know how it is", "I'm on the train",
];

/** Working chatter with many shapes, so months of it do not loop. {n} a small number, {m} a bigger one. */
export const GRAM: readonly string[] = [
  "[make|get] the {part} bit [shorter|clearer|friendlier|less stiff|punchier|half the length]", "what's {n} times {m}, [quickly|I can't find my calculator|roughly]", "{m} divided by {n}, and [round it|leave the decimals]", "take {n} percent off {m}", "give me {n} [ideas|options|names|questions|headings] for the {part}, [short ones|don't be clever|the first that come to mind|one line each]",
  "[write|draft|knock up] a [note|two-liner|text] saying the {part} will be [late|ready|a bit different] and [sorry|thanks for waiting|not to worry]", "what's another word for [ready|careful|cheap|simple|awkward|busy|ordinary|sturdy]", "is there a [quicker|cheaper|calmer|tidier] way to do a {part} in general", "I've got {n} [minutes|hours] and the {part} in front of me. [talk me through it|where would anyone start|go]",
  "here's what I have on the {part}: {n} [good|finished|usable], {n2} not. [is that bad|what do I do with the rest|say something encouraging]", "[explain|define|unpack] [the first one|that word|the bit about risk|what you just said|the last line] [again|for a child|without jargon|in ten words]", "if I [halve|double|skip|delay] the {part} what [breaks|happens|would you expect], in general", "rank those [by effort|by cost|by how annoying they are|worst first]",
  "[cut|drop|lose] number {n} and [renumber|keep the rest|put something better there]", "turn that into [{n} bullets|a paragraph|a question|a checklist|something I can read aloud]", "[start|end] it with [a question|the price|the date|something warmer|the bad news]", "that's [closer|worse|too polite|too long|nearly it|not me at all]. [again|once more|try the opposite]", "[compare|weigh up] [doing it now|doing it later] and [doing half|not doing it] for the {part}", "how would you [test|check|photograph|describe|label|pack|price] a {part}",
  "I [timed|counted|measured|weighed] it: {m}. [normal?|is that a lot|hm]", "add {n} percent for [waste|luck|tax|mistakes] to {m}", "[what|which] [part|bit] of that would you [cut|do first|worry about|ask someone else to do]", "pretend you're [a customer|a stranger|my worst critic|in a hurry] and [read that|ask me something|find the hole in it]", "the [second|third|last|middle] one, but [with less in it|warmer|for someone older|in capitals]", "I typed {m} and meant {n}. [redo it|does it matter|fix the total]",
  "{n} of one and {n2} of the other, [what's the ratio|is that enough|how much altogether]", "[can you|please] [spot|fix|mark] the [typos|gaps|repeats] in what I just [sent|wrote|pasted]", "how [long|big|heavy|dear] is a [typical|decent|cheap] one of those", "[good|ok|right], now [the boring version|a version with numbers|one for the wall|one without the joke]",
];
