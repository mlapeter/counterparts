/** Kinds of life-thread. `slots`: a settled detail [name, how people ask for it without naming it, values]. */
export interface Domain {
  readonly id: string;
  readonly work: boolean;
  readonly things: readonly string[];
  readonly nouns: readonly string[];
  readonly slots: readonly (readonly [string, readonly string[], readonly string[]])[];
}
const d = (id: string, work: boolean, things: string, nouns: string, slots: [string, string, string][]): Domain => ({
  id, work, things: things.split("|"), nouns: nouns.split("|"),
  slots: slots.map(([n, a, v]) => [n, a.split("|"), v.split("|")] as const),
});
export const DOMAINS: readonly Domain[] = [
  d("build", true, "kitchen refit|loft conversion|back extension|bathroom job|porch rebuild", "quote|invoice|drawings|plasterer|sockets|delivery|snag list|permit|site visit|worktop|skip|schedule", [
    ["paint colour", "what shade did we land on|which colour goes on the walls", "sage green|navy|off white|clay pink|pale grey"],
    ["worktop", "what are the counters made of again|which surface did they choose", "oak block|quartz|slate|laminate|birch ply"],
    ["finish date", "when did we promise to be done|what's our end date", "the 14th|the 28th|end of next month|the first Friday|mid month"],
    ["tile supplier", "who are we buying tiles from|where do the tiles come from", "Tarrowmill|Quenby Stone|Ostrel Tiles|the yard on Pell Road"],
    ["deposit", "how much did they pay up front|what have we had off them so far", "20 percent|a third|800 paid|1,500 paid|half up front"]]),
  d("software", true, "billing service|import tool|mobile app|admin panel|search rewrite|sync worker", "branch|tests|migration|deploy|logs|endpoint|config|error|review|queue|cache|release|schema", [
    ["database", "what are we storing it in|which db did we go with", "Postgres|SQLite|MySQL|a flat file store|Redis with a dump"],
    ["deploy day", "when do we ship|which day do releases go out", "Tuesdays|Thursdays|every other Monday|Friday mornings|on demand"],
    ["timeout", "how long before a request gives up|what limit did we set on slow calls", "5 seconds|12 seconds|30 seconds|90 seconds|2 minutes"],
    ["auth approach", "how do people log in|how are we handling sign in", "magic links|session cookies|signed tokens|single sign-on|passkeys"],
    ["flaky cause", "why does the build keep going red|what was behind the random failures", "a clock in the test|a shared port|a leaked temp folder|test order|a slow container"]]),
  d("shop", true, "spring range|market stall|online shop|wholesale order|window display", "stock|labels|supplier|order|invoice|photos|prices|packaging|returns|till|delivery|listing", [
    ["price point", "what are we charging|how much are they each", "18 each|24 each|32 each|45 a pair|12 each"],
    ["packaging", "what do we wrap them in|how are they being sent out", "kraft boxes|tissue and twine|padded mailers|cotton bags|recycled sleeves"],
    ["bestseller", "which one keeps selling out|what's moving fastest", "the small blue bowl|the tall mug|the linen apron|the beeswax candle|the walnut spoon"],
    ["courier", "who's doing our shipping|who picks up the parcels", "Brindle Post|Fennick Couriers|Osk Parcel|the depot run"]]),
  d("teaching", true, "year nine class|evening course|exam group|reading scheme|science club", "lesson|slides|marking|worksheet|homework|parents|timetable|quiz|seating|trip|report|grades", [
    ["set text", "what are they reading|which book is it this term", "the river stories|the island play|the letters collection|the desert novel"],
    ["trip place", "where are we taking them|what's the outing", "the tide mill|the glass museum|the botanic house|the old signal box"],
    ["test date", "when do they sit it|what day is the assessment", "the 9th|the 17th|the last Thursday|the Monday after half term"],
    ["struggling topic", "what do they keep getting stuck on|where are they weakest", "fractions|citing sources|balancing equations|past tenses|graph axes"]]),
  d("clinic", true, "front desk rota|new patient forms|recall letters|clinic move|supplies audit", "rota|appointments|forms|phone line|shift|training|cupboard|audit|cover|handover|leaflet|booking", [
    ["cover person", "who steps in when we're short|who's on standby", "Imbry|Tolla|Wendrel|Ashkin|Perrit"],
    ["opening hours", "when are we open now|what time do doors open", "8 to 4|9 to 6|half 7 to 3|10 to 7 on Wednesdays"],
    ["form length", "how long is the new paperwork|how many pages did we cut it to", "two pages|one page|four pages|a page and a half"]]),
  d("writing", true, "grant bid|newsletter|long essay|podcast script|annual report", "draft|outline|editor|deadline|sources|intro|section|title|cuts|interview|quote|references", [
    ["word limit", "how long can it be|what's the maximum length", "800 words|1,500 words|3,000 words|six pages|2,200 words"],
    ["angle", "what's the main argument|how are we framing it", "cost of waiting|who gets left out|small fixes first|what the numbers hide|lessons from the coast"],
    ["editor", "who signs it off|who do I send it to", "Marl Osterby|Jenna Quill|Dov Hartrey|Pim Lasker"],
    ["due date", "when does it have to be in|how long have I got", "the 5th|the 19th|end of the quarter|next Wednesday week"]]),
  d("farm", true, "lambing shed|orchard|veg boxes|hen house|top field", "feed|fence|water|delivery|weather|tractor|vet|market|seed|rows|crates|mud", [
    ["feed mix", "what are we giving them|what's in the ration", "barley and beans|oats and hay|layers pellets|silage and nuts"],
    ["box day", "which day do the boxes go|when's the round", "Wednesday|Friday|Saturday morning|Thursday evening"],
    ["problem spot", "where does it keep going wrong|which bit floods", "the north gate|the culvert|the far corner|the third row"]]),
  d("family", false, "school run|Mum's care|the twins' party|half term|Grandad's move", "lift|school|birthday|dinner|appointment|cake|bags|phone call|shoes|homework|visit|present", [
    ["allergy", "what can't they eat|what do we need to avoid", "peanuts|sesame|egg|kiwi|shellfish"],
    ["pickup time", "when do I need to be there|what time do they finish", "3:15|4:30|half five|noon on Fridays"],
    ["present idea", "what were we going to get|what did they ask for", "a telescope|roller skates|a sewing kit|a bird book|walkie talkies"],
    ["carer day", "when does the help come|which days is somebody in", "Mondays and Thursdays|every morning|Tuesdays|weekends only"]]),
  d("health", false, "knee rehab|sleep plan|running plan|back pain|diet change", "stretches|appointment|physio|walk|pain|tablets|shoes|miles|rest day|energy|weight|notes", [
    ["dose", "how much am I meant to take|what did they put me on", "10 mg at night|20 mg|one with breakfast|half a tablet|twice a day"],
    ["target", "what am I aiming for|what's the goal", "a 10k in spring|eight hours a night|stairs without pain|three walks a week"],
    ["trigger", "what sets it off|what makes it worse", "long drives|late coffee|the cold|sitting past an hour|hills"]]),
  d("travel", false, "coast trip|city break|walking holiday|wedding weekend|train tour", "tickets|hotel|bags|train|map|passport|booking|weather|route|dinner|budget|car", [
    ["hotel", "where are we staying|what's the place called", "the Marrow House|Pellan Lodge|the Harbour Rooms|Orchard End"],
    ["dates", "when do we go|which days are we away", "the 3rd to the 7th|the second weekend|the 20th to the 24th|Easter week"],
    ["budget", "how much can we spend|what's our limit", "600 all in|900|1,200|400 each"]]),
  d("home", false, "boiler|garden|spare room|car|damp wall|move", "plumber|leak|quote|shed|paint|boxes|key|meter|garage|tools|delivery|noise", [
    ["plumber", "who fixed it last time|who do we ring", "Hask Dorrin|Velda Pipeworks|Rennick and Son|Mossy Trine"],
    ["part needed", "what did we have to order|what's the bit that broke", "a pressure valve|a 22 mm elbow|a fan belt|a door seal|a thermostat"],
    ["reading", "what did the gauge say|what was the number last time", "1.4 bar|0.8 bar|42,300|61,050|18 degrees"]]),
  d("hobby", false, "allotment|choir|model railway|sourdough|chess club|quilt", "practice|pattern|class|kit|group|evening|supplies|photo|notes|swap|competition|club", [
    ["next piece", "what are we doing next|which one is up after this", "the river set|a star block|the slow movement|the station yard|a rye loaf"],
    ["meeting spot", "where do we meet|whose place is it at", "the hall on Dray Lane|Ottil's kitchen|the library back room|the pavilion"],
    ["ratio", "what proportions worked|what mix did I use", "one to two to two|70 percent water|three to one|equal parts"]]),
];
export const PREFS: readonly (readonly [string, string, readonly string[]])[] = [
  ["Emails kept short", "wants emails under five lines, no pleasantries", ["draft an email to {P} about the {n}", "write {P} a quick note on the {n}"]],
  ["Lists before prose", "would rather see a bulleted list than paragraphs", ["sum up where the {T} is", "give me an overview of the {n} for the {T}"]],
  ["No early calls", "never books anything before ten in the morning", ["find a slot with {P} for the {n}", "set up a call about the {T}"]],
  ["Round the numbers", "wants money rounded to the nearest ten when planning", ["cost up the {n} for the {T}", "what will the {n} come to"]],
  ["Ask before sending", "wants to read anything before it goes to someone else", ["get the {n} over to {P}", "message {P} that the {n} is late"]],
  ["Metric only", "measurements always in metric", ["work out the sizes for the {n}", "how big does the {n} need to be"]],
];
export const FILLER = "sounds good, go ahead|yes please|ok thanks|great, next one|hmm, not quite, try again|can you make that shorter|perfect|let me check and come back|no, the other one|do that|what do you think?|carry on|yep, fine by me|one sec|that works|undo that last bit|say it more simply|ok what's left?|looks right to me|and the rest?".split("|");
export const ONEOFF: readonly (readonly [string, string])[] = [
  ["how many ml in {k} cups", "Converted {k} cups to millilitres"], ["what's a word for someone who collects {w}", "Looked up a word for collecting {w}"],
  ["is it safe to put {w} in the freezer", "Checked freezing {w}"], ["fix the grammar in this: me and {P} was going to the {w} fair", "Fixed a sentence for {P} about a {w} fair"],
  ["what's {k} percent of 1{k}0", "Worked out a {k} percent sum"], ["give me a rhyme for {w}", "Found rhymes for {w}"],
  ["how do I get {w} out of a carpet", "Looked up getting {w} out of carpet"], ["which way does the {w} aisle go in a big store", "Talked about where {w} is shelved"],
  ["write a two line card for {P}, they like {w}", "Wrote {P} a card mentioning {w}"], ["convert this list to alphabetical: {w}, order, paint, key", "Sorted a list with {w} in it"],
];
export const WORDS = "honey|candles|stamps|yoghurt|varnish|coins|basil|ink|marbles|gravel|cheese|wool|beetroot|teapots|batteries|rhubarb|glitter|maps|soup|buttons|paint|labels|seed|shoes|cake|photos".split("|");
